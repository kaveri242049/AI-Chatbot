"""
routes/auth.py - Authentication Blueprint
Handles: Register, Login, Logout, Google OAuth
"""

import requests
from urllib.parse import urlencode
from functools import wraps
from flask import (
    Blueprint, render_template, request, redirect,
    url_for, session, flash, current_app
)
from models.user import UserModel
from config import Config

auth_bp = Blueprint("auth", __name__, template_folder="../templates")


# ------------------------------------------------------------------
# Startup guard: warn loudly if Google credentials are placeholders
# ------------------------------------------------------------------
def _check_google_credentials():
    """Return (ok, error_message) — validates credentials are real."""
    cid = Config.GOOGLE_CLIENT_ID
    csec = Config.GOOGLE_CLIENT_SECRET
    if not cid or cid in ("your-google-client-id.apps.googleusercontent.com", ""):
        return False, "GOOGLE_CLIENT_ID is not configured in .env"
    if not csec or csec in ("your-google-client-secret", ""):
        return False, "GOOGLE_CLIENT_SECRET is not configured in .env"
    if not cid.endswith(".apps.googleusercontent.com"):
        return False, "GOOGLE_CLIENT_ID must end with .apps.googleusercontent.com (use the Web Client ID, not Android)"
    return True, None


# ------------------------------------------------------------------
# Login-required decorator (used in chat routes too)
# ------------------------------------------------------------------
def login_required(f):
    """Redirect to login if the user is not in session."""
    @wraps(f)
    def decorated(*args, **kwargs):
        if not session.get("user_id"):
            return redirect(url_for("auth.login"))
        return f(*args, **kwargs)
    return decorated


# ------------------------------------------------------------------
# Helper: get a UserModel instance bound to this request's DB
# ------------------------------------------------------------------
def get_user_model():
    return UserModel(current_app.db)


# ==================================================================
# REGISTER
# ==================================================================
@auth_bp.route("/register", methods=["GET", "POST"])
def register():
    # Already logged in → send to chat
    if session.get("user_id"):
        return redirect(url_for("chat.chat_page"))

    if request.method == "POST":
        email = request.form.get("email", "").strip().lower()
        password = request.form.get("password", "")
        confirm = request.form.get("confirm_password", "")

        # --- Basic validation ---
        if not email or not password:
            flash("Email and password are required.", "error")
            return render_template("auth/register.html")

        if password != confirm:
            flash("Passwords do not match.", "error")
            return render_template("auth/register.html")

        if len(password) < 8:
            flash("Password must be at least 8 characters.", "error")
            return render_template("auth/register.html")

        # --- Create user ---
        user_model = get_user_model()
        user = user_model.create(email, password)

        if user is None:
            flash("An account with that email already exists.", "error")
            return render_template("auth/register.html")

        # Auto-login after registration
        session["user_id"] = str(user["_id"])
        session["user_email"] = user["email"]
        return redirect(url_for("chat.chat_page"))

    return render_template("auth/register.html")


# ==================================================================
# LOGIN
# ==================================================================
@auth_bp.route("/login", methods=["GET", "POST"])
def login():
    if session.get("user_id"):
        return redirect(url_for("chat.chat_page"))

    if request.method == "POST":
        email = request.form.get("email", "").strip().lower()
        password = request.form.get("password", "")

        user_model = get_user_model()
        user = user_model.find_by_email(email)

        if not user or not user_model.verify_password(user, password):
            flash("Invalid email or password.", "error")
            return render_template("auth/login.html")

        # Set session
        session["user_id"] = str(user["_id"])
        session["user_email"] = user["email"]
        return redirect(url_for("chat.chat_page"))

    return render_template("auth/login.html")


# ==================================================================
# LOGOUT
# ==================================================================
@auth_bp.route("/logout")
def logout():
    session.clear()
    return redirect(url_for("auth.login"))


# ==================================================================
# GOOGLE OAUTH - Step 1: Redirect to Google
# ==================================================================
@auth_bp.route("/google")
def google_login():
    """Build the Google OAuth authorization URL and redirect."""
    # Validate credentials before attempting OAuth
    ok, err = _check_google_credentials()
    if not ok:
        flash(f"Google Sign-In is not configured: {err}. Please set real credentials in your .env file.", "error")
        return redirect(url_for("auth.login"))

    callback_uri = url_for("auth.google_callback", _external=True)
    current_app.logger.info(f"[Google OAuth] Redirect URI: {callback_uri}")

    google_auth_url = "https://accounts.google.com/o/oauth2/v2/auth"
    params = {
        "client_id": Config.GOOGLE_CLIENT_ID,
        "redirect_uri": callback_uri,
        "response_type": "code",
        "scope": "openid email profile",
        "access_type": "offline",
        "prompt": "select_account",
    }
    # Use urlencode for proper percent-encoding of all values
    return redirect(f"{google_auth_url}?{urlencode(params)}")


# ==================================================================
# GOOGLE OAUTH - Step 2: Handle callback
# ==================================================================
@auth_bp.route("/google/callback")
def google_callback():
    """Exchange authorization code for tokens and log the user in."""
    # Check for error param (user denied, etc.)
    error = request.args.get("error")
    if error:
        flash(f"Google Sign-In was cancelled or denied: {error}", "error")
        return redirect(url_for("auth.login"))

    code = request.args.get("code")
    if not code:
        flash("Google login failed — no authorization code received.", "error")
        return redirect(url_for("auth.login"))

    # The redirect_uri sent here MUST exactly match what was sent in step 1
    # and what is registered in Google Cloud Console
    callback_uri = url_for("auth.google_callback", _external=True)
    current_app.logger.info(f"[Google OAuth] Callback URI used for token exchange: {callback_uri}")

    # Exchange code for access token
    token_url = "https://oauth2.googleapis.com/token"
    token_data = {
        "code": code,
        "client_id": Config.GOOGLE_CLIENT_ID,
        "client_secret": Config.GOOGLE_CLIENT_SECRET,
        "redirect_uri": callback_uri,
        "grant_type": "authorization_code",
    }
    try:
        token_resp = requests.post(token_url, data=token_data, timeout=10)
        token_resp.raise_for_status()
        token_json = token_resp.json()
    except requests.RequestException as exc:
        current_app.logger.error(f"[Google OAuth] Token exchange network error: {exc}")
        flash("Network error during Google Sign-In. Please try again.", "error")
        return redirect(url_for("auth.login"))

    if "error" in token_json:
        err_desc = token_json.get("error_description", token_json["error"])
        current_app.logger.error(f"[Google OAuth] Token error: {token_json}")
        flash(f"Google Sign-In failed: {err_desc}", "error")
        return redirect(url_for("auth.login"))

    # Fetch user info using the access token
    access_token = token_json.get("access_token")
    if not access_token:
        flash("Google Sign-In failed — no access token returned.", "error")
        return redirect(url_for("auth.login"))

    try:
        userinfo_resp = requests.get(
            "https://www.googleapis.com/oauth2/v3/userinfo",
            headers={"Authorization": f"Bearer {access_token}"},
            timeout=10,
        )
        userinfo_resp.raise_for_status()
        userinfo = userinfo_resp.json()
    except requests.RequestException as exc:
        current_app.logger.error(f"[Google OAuth] Userinfo fetch error: {exc}")
        flash("Could not retrieve your Google account info. Please try again.", "error")
        return redirect(url_for("auth.login"))

    email = userinfo.get("email")
    if not email:
        flash("Could not retrieve your email from Google. Ensure your account has an email.", "error")
        return redirect(url_for("auth.login"))

    if not userinfo.get("email_verified", True):
        flash("Your Google email is not verified. Please verify it first.", "error")
        return redirect(url_for("auth.login"))

    # Upsert user into MongoDB
    user_model = get_user_model()
    user = user_model.create_oauth_user(
        email=email,
        provider="google",
    )

    session["user_id"] = str(user["_id"])
    session["user_email"] = user["email"]
    current_app.logger.info(f"[Google OAuth] Login success for {email}")
    return redirect(url_for("chat.chat_page"))
