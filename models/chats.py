from flask import current_app
from bson import ObjectId

def create_chat(user_id):
    result = current_app.db.chats.insert_one({
        "user_id": user_id,
        "messages": []
    })
    return str(result.inserted_id)

def get_user_chats(user_id):
    return list(current_app.db.chats.find({"user_id": user_id}))

def get_chat(chat_id):
    return current_app.db.chats.find_one({"_id": ObjectId(chat_id)})

def add_message(chat_id, role, content):
    current_app.db.chats.update_one(
        {"_id": ObjectId(chat_id)},
        {"$push": {"messages": {"role": role, "content": content}}}
    )

def delete_chat(chat_id):
    current_app.db.chats.delete_one({"_id": ObjectId(chat_id)})