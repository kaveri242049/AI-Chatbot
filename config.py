"""
config.py - Application Configuration
Loads all environment variables and exposes them as a Config class.
"""

import os
from dotenv import load_dotenv

# Load .env file variables into the environment
load_dotenv()


class Config:
    # -------------------------------------------------------
    # Core Flask settings
    # -------------------------------------------------------
    SECRET_KEY = os.environ.get("SECRET_KEY", "fallback-dev-secret-key")
    # Sessions use Flask's default signed-cookie backend (secure & zero-config).
    # No SESSION_TYPE needed — that requires the optional flask-session package.
    SESSION_PERMANENT = False

    # -------------------------------------------------------
    # MongoDB
    # -------------------------------------------------------
    MONGO_URI = os.environ.get("MONGO_URI", "mongodb://localhost:27017")
    DB_NAME = "aichat"

    # -------------------------------------------------------
    # Groq LLM
    # -------------------------------------------------------
    GROQ_API_KEY = os.environ.get("GROQ_API_KEY", "")
    GROQ_MODEL = "llama-3.3-70b-versatile"  # Current supported Groq model

    # -------------------------------------------------------
    # Google OAuth
    # -------------------------------------------------------
    GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "")
    GOOGLE_CLIENT_SECRET = os.environ.get("GOOGLE_CLIENT_SECRET", "")
    GOOGLE_DISCOVERY_URL = (
        "https://accounts.google.com/.well-known/openid-configuration"
    )

    # -------------------------------------------------------
    # AI Personality - System Prompt
    # -------------------------------------------------------
    SYSTEM_PROMPT = (
        "You are a highly intelligent, professional, and "
        "articulate AI assistant. You provide clear, structured, and accurate "
        "answers across technical, academic, and real-world topics. "
        "Your tone is confident yet approachable — never condescending, never "
        "overly casual. You use markdown formatting (headings, bullet points, "
        "code blocks) to make your responses easy to read. "
        "When you don't know something, you say so honestly rather than "
        "guessing."
    )
