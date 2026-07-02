"""
app.py - Application Factory
Creates and configures the Flask app, registers blueprints, and
connects to MongoDB.
"""

from flask import Flask, redirect, url_for, session
from pymongo import MongoClient
from config import Config

# ------------------------------------------------------------------
# Application factory function
# ------------------------------------------------------------------
def create_app():
    app = Flask(__name__)
    app.config.from_object(Config)

    # ---------------------------------------------------------------
    # MongoDB connection — stored on app for blueprint access
    # ---------------------------------------------------------------
    client = MongoClient(app.config["MONGO_URI"])
    db = client[app.config["DB_NAME"]]
    app.db = db  # Attach to app so blueprints can use current_app.db

    # ---------------------------------------------------------------
    # Register Blueprints
    # ---------------------------------------------------------------
    from routes.auth import auth_bp
    from routes.chat import chat_bp

    app.register_blueprint(auth_bp, url_prefix="/auth")
    app.register_blueprint(chat_bp)             # Chat routes at root

    # ---------------------------------------------------------------
    # Root redirect — send to chat if logged in, else login page
    # ---------------------------------------------------------------
    @app.route("/")
    def index():
        if session.get("user_id"):
            return redirect(url_for("chat.chat_page"))
        return redirect(url_for("auth.login"))

    # ---------------------------------------------------------------
    # Global error handlers
    # ---------------------------------------------------------------
    @app.errorhandler(404)
    def not_found(e):
        return {"error": "Not found"}, 404

    @app.errorhandler(500)
    def server_error(e):
        return {"error": "Internal server error"}, 500

    return app


# ------------------------------------------------------------------
# Entry point
# ------------------------------------------------------------------
if __name__ == "__main__":
    app = create_app()
    # use_reloader=False prevents the WinError 10038 Windows socket bug
    # that occurs with werkzeug's watchdog reloader on Python 3.13+.
    # Remove this flag (or set to True) if you switch to Linux/Mac.
    app.run(debug=True, host="0.0.0.0", port=5000, use_reloader=False)
