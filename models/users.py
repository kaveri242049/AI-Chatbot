from flask import current_app
from werkzeug.security import generate_password_hash, check_password_hash

def create_user(email, password):
    hashed = generate_password_hash(password)
    current_app.db.users.insert_one({
        "email": email,
        "password": hashed
    })

def verify_user(email, password):
    user = current_app.db.users.find_one({"email": email})
    if user and check_password_hash(user["password"], password):
        return user
    return None