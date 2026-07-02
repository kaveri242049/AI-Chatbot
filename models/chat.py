"""
models/chat.py
Chat model - wraps the MongoDB 'chats' collection.
"""

from datetime import datetime, timezone
from bson import ObjectId


class ChatModel:
    """Data access layer for the 'chats' collection."""

    def __init__(self, db):
        self.collection = db["chats"]

        # Index for fast per-user queries, sorted by update time
        self.collection.create_index([("user_id", 1), ("updated_at", -1)])

    # ------------------------------------------------------------------
    # Create a new empty chat for the given user
    # ------------------------------------------------------------------
    def create(self, user_id: str, title: str = "New Chat") -> dict:
        """Insert a new chat document and return it."""
        now = datetime.now(timezone.utc)
        chat_doc = {
            "user_id": user_id,
            "title": title,
            "messages": [],          # Empty conversation to start
            "created_at": now,
            "updated_at": now,
        }
        result = self.collection.insert_one(chat_doc)
        chat_doc["_id"] = result.inserted_id
        return chat_doc

    # ------------------------------------------------------------------
    # Retrieve all chats for a user (newest first)
    # ------------------------------------------------------------------
    def get_by_user(self, user_id: str) -> list[dict]:
        """Return list of chat documents for the user, sorted by updated_at."""
        cursor = self.collection.find(
            {"user_id": user_id},
            {"messages": 0}           # Exclude messages for list view — keep it light
        ).sort("updated_at", -1)
        return list(cursor)

    # ------------------------------------------------------------------
    # Get a single chat by ID (with ownership check)
    # ------------------------------------------------------------------
    def get_by_id(self, chat_id: str, user_id: str) -> dict | None:
        """Return chat document if it belongs to the user, else None."""
        try:
            return self.collection.find_one({
                "_id": ObjectId(chat_id),
                "user_id": user_id,
            })
        except Exception:
            return None

    # ------------------------------------------------------------------
    # Append a message to a chat's messages array
    # ------------------------------------------------------------------
    def add_message(self, chat_id: str, role: str, content: str) -> bool:
        """
        Push a new message dict onto the messages array.
        Also updates the updated_at timestamp.
        """
        message = {
            "role": role,            # "user" or "assistant"
            "content": content,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
        result = self.collection.update_one(
            {"_id": ObjectId(chat_id)},
            {
                "$push": {"messages": message},
                "$set": {"updated_at": datetime.now(timezone.utc)},
            }
        )
        return result.modified_count > 0

    # ------------------------------------------------------------------
    # Auto-generate a title from the first user message
    # ------------------------------------------------------------------
    def update_title(self, chat_id: str, title: str) -> bool:
        """Set the chat title (used after first message to auto-title)."""
        result = self.collection.update_one(
            {"_id": ObjectId(chat_id)},
            {"$set": {"title": title}}
        )
        return result.modified_count > 0

    # ------------------------------------------------------------------
    # Rename a chat (user-initiated)
    # ------------------------------------------------------------------
    def rename(self, chat_id: str, user_id: str, new_title: str) -> bool:
        """Rename a chat, enforcing ownership."""
        result = self.collection.update_one(
            {"_id": ObjectId(chat_id), "user_id": user_id},
            {"$set": {"title": new_title, "updated_at": datetime.now(timezone.utc)}}
        )
        return result.modified_count > 0

    # ------------------------------------------------------------------
    # Delete a single chat
    # ------------------------------------------------------------------
    def delete(self, chat_id: str, user_id: str) -> bool:
        """Delete a specific chat, enforcing ownership."""
        result = self.collection.delete_one({
            "_id": ObjectId(chat_id),
            "user_id": user_id,
        })
        return result.deleted_count > 0

    # ------------------------------------------------------------------
    # Delete all chats for a user
    # ------------------------------------------------------------------
    def delete_all(self, user_id: str) -> int:
        """Delete all chats belonging to the user. Returns count deleted."""
        result = self.collection.delete_many({"user_id": user_id})
        return result.deleted_count

    # ------------------------------------------------------------------
    # Search chats by title (case-insensitive)
    # ------------------------------------------------------------------
    def search(self, user_id: str, query: str) -> list[dict]:
        """Return chats where the title contains the query string."""
        cursor = self.collection.find(
            {
                "user_id": user_id,
                "title": {"$regex": query, "$options": "i"},  # case-insensitive
            },
            {"messages": 0}   # Exclude full messages for search results
        ).sort("updated_at", -1)
        return list(cursor)
