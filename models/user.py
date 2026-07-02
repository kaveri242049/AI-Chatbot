"""
models/user.py
User model - wraps the MongoDB 'users' collection.
"""

from datetime import datetime, timezone
from bson import ObjectId
from werkzeug.security import generate_password_hash, check_password_hash


class UserModel:
    """Data access layer for the 'users' collection."""

    def __init__(self, db):
        # db is a pymongo Database instance passed from the app
        self.collection = db["users"]

        # Ensure unique index on email for fast lookups
        self.collection.create_index("email", unique=True)

    # ------------------------------------------------------------------
    # Create a new user with hashed password (email/password registration)
    # ------------------------------------------------------------------
    def create(self, email: str, password: str) -> dict | None:
        """
        Hash the password and insert a new user document.
        Returns the inserted document or None if email already exists.
        """
        if self.find_by_email(email):
            return None  # Duplicate — email already registered

        password_hash = generate_password_hash(password)
        user_doc = {
            "email": email,
            "password_hash": password_hash,
            "created_at": datetime.now(timezone.utc),
            "oauth_provider": None,  # None for email/password users
        }
        result = self.collection.insert_one(user_doc)
        user_doc["_id"] = result.inserted_id
        return user_doc

    # ------------------------------------------------------------------
    # Create / upsert a user via OAuth (Google Login)
    # ------------------------------------------------------------------
    def create_oauth_user(self, email: str, provider: str) -> dict:
        """
        Find an existing user by email or create a new OAuth user.
        Returns the user document.
        """
        existing = self.find_by_email(email)
        if existing:
            return existing

        user_doc = {
            "email": email,
            "password_hash": None,       # OAuth users have no password
            "created_at": datetime.now(timezone.utc),
            "oauth_provider": provider,  # e.g. "google"
        }
        result = self.collection.insert_one(user_doc)
        user_doc["_id"] = result.inserted_id
        return user_doc

    # ------------------------------------------------------------------
    # Lookup helpers
    # ------------------------------------------------------------------
    def find_by_email(self, email: str) -> dict | None:
        """Return user document by email, or None."""
        return self.collection.find_one({"email": email})

    def find_by_id(self, user_id: str) -> dict | None:
        """Return user document by string _id, or None."""
        try:
            return self.collection.find_one({"_id": ObjectId(user_id)})
        except Exception:
            return None

    # ------------------------------------------------------------------
    # Password verification for login
    # ------------------------------------------------------------------
    def verify_password(self, user: dict, password: str) -> bool:
        """Return True if the supplied password matches the stored hash."""
        if not user or not user.get("password_hash"):
            return False
        return check_password_hash(user["password_hash"], password)
