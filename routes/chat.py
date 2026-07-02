"""
routes/chat.py - Chat Blueprint
Handles: Chat UI, New Chat, Load Chat, Send Message (Groq streaming),
         Rename, Delete, Delete All, Search
"""

import json
from bson import ObjectId
from datetime import datetime
from flask import (
    Blueprint, render_template, request, redirect,
    url_for, session, jsonify, current_app, Response, stream_with_context
)
from groq import Groq
from models.chat import ChatModel
from routes.auth import login_required
from config import Config

chat_bp = Blueprint("chat", __name__, template_folder="../templates")


# ------------------------------------------------------------------
# Helpers
# ------------------------------------------------------------------
def get_chat_model() -> ChatModel:
    return ChatModel(current_app.db)


def get_groq_client() -> Groq:
    return Groq(api_key=current_app.config["GROQ_API_KEY"])


def serialize_chat(chat: dict) -> dict:
    """Convert ObjectId fields to strings for JSON serialization."""
    chat["_id"] = str(chat["_id"])
    if "created_at" in chat:
        chat["created_at"] = chat["created_at"].isoformat() if hasattr(chat["created_at"], "isoformat") else str(chat["created_at"])
    if "updated_at" in chat:
        chat["updated_at"] = chat["updated_at"].isoformat() if hasattr(chat["updated_at"], "isoformat") else str(chat["updated_at"])
    return chat


def auto_title(first_message: str, max_len: int = 40) -> str:
    """
    Generate a short title from the first user message.
    Truncates and adds ellipsis if needed.
    """
    title = first_message.strip().replace("\n", " ")
    return title[:max_len] + ("…" if len(title) > max_len else "")


# ==================================================================
# MAIN CHAT PAGE
# ==================================================================
@chat_bp.route("/chat")
@login_required
def chat_page():
    """Render the main chat interface with the user's chat list."""
    user_id = session["user_id"]
    chat_model = get_chat_model()
    chats = chat_model.get_by_user(user_id)

    # Serialize for template context
    chats_serialized = [serialize_chat(c) for c in chats]

    return render_template(
        "chat/chat.html",
        chats=chats_serialized,
        user_email=session.get("user_email", ""),
    )


# ==================================================================
# NEW CHAT
# ==================================================================
@chat_bp.route("/chat/new", methods=["POST"])
@login_required
def new_chat():
    """Create a new chat document and return its ID."""
    user_id = session["user_id"]
    chat_model = get_chat_model()
    chat = chat_model.create(user_id=user_id)
    return jsonify({"chat_id": str(chat["_id"]), "title": chat["title"]})


# ==================================================================
# LOAD CHAT MESSAGES
# ==================================================================
@chat_bp.route("/chat/<chat_id>", methods=["GET"])
@login_required
def load_chat(chat_id):
    """Return full message history for a specific chat."""
    user_id = session["user_id"]
    chat_model = get_chat_model()
    chat = chat_model.get_by_id(chat_id, user_id)

    if not chat:
        return jsonify({"error": "Chat not found"}), 404

    chat = serialize_chat(chat)
    return jsonify(chat)


# ==================================================================
# SEND MESSAGE & STREAM AI RESPONSE
# ==================================================================
@chat_bp.route("/chat/<chat_id>/send", methods=["POST"])
@login_required
def send_message(chat_id):
    """
    1. Save the user's message to MongoDB.
    2. Build conversation history with system prompt.
    3. Stream the Groq response back to the client (SSE).
    4. Save the complete AI response to MongoDB.
    """
    user_id = session["user_id"]
    data = request.get_json()
    user_message = (data or {}).get("message", "").strip()

    if not user_message:
        return jsonify({"error": "Empty message"}), 400

    chat_model = get_chat_model()

    # Verify ownership
    chat = chat_model.get_by_id(chat_id, user_id)
    if not chat:
        return jsonify({"error": "Chat not found"}), 404

    # Append user message to DB
    chat_model.add_message(chat_id, "user", user_message)

    # Auto-title on first message
    if not chat.get("messages"):  # Chat was empty (just created)
        title = auto_title(user_message)
        chat_model.update_title(chat_id, title)

    # Re-fetch full history to build LLM context
    chat = chat_model.get_by_id(chat_id, user_id)
    history = chat.get("messages", [])

    # Build Groq message list with system prompt at the top
    groq_messages = [{"role": "system", "content": Config.SYSTEM_PROMPT}]
    for msg in history:
        groq_messages.append({
            "role": msg["role"],
            "content": msg["content"],
        })

    # ------------------------------------------------------------------
    # Streaming generator — yields SSE events
    # ------------------------------------------------------------------
    def generate():
        groq_client = get_groq_client()
        full_response = []

        try:
            stream = groq_client.chat.completions.create(
                model=Config.GROQ_MODEL,
                messages=groq_messages,
                stream=True,
                max_tokens=4096,
                temperature=0.7,
            )

            for chunk in stream:
                delta = chunk.choices[0].delta
                token = getattr(delta, "content", None)
                if token:
                    full_response.append(token)
                    # Send token as SSE data
                    yield f"data: {json.dumps({'token': token})}\n\n"

            # Signal completion to the client
            yield f"data: {json.dumps({'done': True})}\n\n"

            # Save complete AI response to DB
            complete_text = "".join(full_response)
            chat_model.add_message(chat_id, "assistant", complete_text)

        except Exception as e:
            error_str = str(e)
            current_app.logger.error(f"[Groq] Streaming error: {error_str}")

            # Surface a clean, user-friendly message based on error type
            if "decommissioned" in error_str or "not supported" in error_str:
                user_msg = "The AI model is unavailable. Please contact support."
            elif "authentication" in error_str.lower() or "api_key" in error_str.lower():
                user_msg = "Invalid API key. Please check your GROQ_API_KEY."
            elif "rate_limit" in error_str.lower():
                user_msg = "Rate limit reached. Please wait a moment and try again."
            else:
                user_msg = "AI service error. Please try again."

            yield f"data: {json.dumps({'error': user_msg})}\n\n"

    return Response(
        stream_with_context(generate()),
        mimetype="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",    # Disable nginx buffering
        },
    )


# ==================================================================
# RENAME CHAT
# ==================================================================
@chat_bp.route("/chat/<chat_id>/rename", methods=["PUT"])
@login_required
def rename_chat(chat_id):
    user_id = session["user_id"]
    data = request.get_json()
    new_title = (data or {}).get("title", "").strip()

    if not new_title:
        return jsonify({"error": "Title cannot be empty"}), 400

    chat_model = get_chat_model()
    success = chat_model.rename(chat_id, user_id, new_title)

    if not success:
        return jsonify({"error": "Chat not found or not authorized"}), 404

    return jsonify({"success": True, "title": new_title})


# ==================================================================
# DELETE SINGLE CHAT
# ==================================================================
@chat_bp.route("/chat/<chat_id>/delete", methods=["DELETE"])
@login_required
def delete_chat(chat_id):
    user_id = session["user_id"]
    chat_model = get_chat_model()
    success = chat_model.delete(chat_id, user_id)

    if not success:
        return jsonify({"error": "Chat not found or not authorized"}), 404

    return jsonify({"success": True})


# ==================================================================
# DELETE ALL CHATS
# ==================================================================
@chat_bp.route("/chat/all/delete", methods=["DELETE"])
@login_required
def delete_all_chats():
    user_id = session["user_id"]
    chat_model = get_chat_model()
    count = chat_model.delete_all(user_id)
    return jsonify({"success": True, "deleted": count})


# ==================================================================
# SEARCH CHATS
# ==================================================================
@chat_bp.route("/chat/search", methods=["GET"])
@login_required
def search_chats():
    user_id = session["user_id"]
    query = request.args.get("q", "").strip()

    if not query:
        # Return all chats if no query
        chat_model = get_chat_model()
        chats = chat_model.get_by_user(user_id)
    else:
        chat_model = get_chat_model()
        chats = chat_model.search(user_id, query)

    return jsonify([serialize_chat(c) for c in chats])
