# from fastapi import APIRouter, Response, Depends, HTTPException, Body
# from model.user_model import UserPublic
# from schemas.user_schema import UserUpdate
# from datetime import datetime
# from database.db_connect import users, sessions
# from utils.security import RoleGuard, get_current_user, hash_password
# from settings.settings import settings
# from schemas.user_schema import MessageSchema
# from model.session_model import SessionModel
# from bson import ObjectId

# # celery
# from tasks import process_session_task
# from uuid import uuid4
# from datetime import datetime

# users_router = APIRouter(prefix="/api/users", tags=["users"])

# @users_router.get("/me")
# async def get_me(user: dict = Depends(get_current_user)):

#     sessions_data = sessions.find({"_id": {"$in": user["sessions"]}})
#     sessions_data = await sessions_data.to_list(length=len(user["sessions"]))
#     sessions_data = [
#         {**doc, "_id": str(doc["_id"])} if "_id" in doc else doc
#         for doc in sessions_data
#     ]

#     return {
#         "id": str(user["_id"]),
#         "role": user["role"],
#         "name": user["name"],
#         "email": user["email"],
#         "sessions": sessions_data
#     }

# @users_router.patch("/me", response_model=UserPublic)
# async def update_me(payload: UserUpdate, user: dict = Depends(get_current_user)):
#     update_doc = {"updated_at": datetime.utcnow()}
#     if payload.name is not None:
#         update_doc["name"] = payload.name # type: ignore
#     if payload.password is not None:
#         update_doc["password"] = hash_password(payload.password) # type: ignore

#     await users.update_one({"_id": user["_id"]}, {"$set": update_doc})
#     updated = await users.find_one({"_id": user["_id"]})

#     return UserPublic(
#         id=str(updated["_id"]), # type: ignore
#         email=updated["email"], # type: ignore
#         name=updated["name"], # type: ignore
#         role=updated.get("role", "user"), # type: ignore
#         created_at=updated["created_at"], # type: ignore
#         updated_at=updated["updated_at"], # type: ignore
#     )

# @users_router.get("/get-session/{session_id}")
# async def get_session(session_id: str, user: dict = Depends(get_current_user)):
    
#     print(session_id)
#     sessions_data = await sessions.find_one({"id": session_id})
#     print(sessions_data)
#     # sessions_data = await sessions_data.to_list(length=len(user["sessions"]))
#     sessions_data["_id"] = str(sessions_data["_id"]) # type: ignore

#     return sessions_data

# @users_router.patch("/update-session/{session_id}")
# async def update_session(
#     session_id: str, 
#     data: dict = Body(...), 
#     user: dict = Depends(get_current_user)
# ):

#     result = await sessions.find_one_and_update(
#         {"id": session_id},
#         {"$push": {"chats": {"role": data['role'], "content": data["content"]}}}
#     )

#     updated = await sessions.find_one({"id": session_id})

#     return updated["chats"] # type: ignore

# @users_router.post("/create-session")
# async def create_session(data: dict, user: dict = Depends(get_current_user)):

#     new_session = await sessions.insert_one({"chats": [], "id": data["session_id"]})
#     new_session_id = ObjectId(new_session.inserted_id)

#     await sessions.find_one_and_update(
#         {"_id": new_session_id},
#         {"$push": {"chats": {"role": "user", "content": data["message"]}}}
#     )

#     result = await users.update_one(
#         {"_id": user["_id"]},
#         {"$push": {"sessions": new_session.inserted_id}}
#     )

#     if result.matched_count == 0:
#         raise HTTPException(status_code=404, detail="User not found")

#     return {"message": "new session created successfully"}

# @users_router.delete("/me")
# async def delete_me(response: Response, user: dict = Depends(get_current_user)):
#     await users.delete_one({"_id": user["_id"]})
#     # Clear cookie after account deletion
#     response.delete_cookie(key=settings.COOKIE_NAME, domain=settings.COOKIE_DOMAIN, path="/")
#     return {"message": "Account deleted"}

# #######################
# # Example: Admin only #
# #######################

# @users_router.get("/admin/peek", dependencies=[Depends(RoleGuard("admin"))])
# async def admin_peek():
#     # Minimal example: list totals
#     total = await users.estimated_document_count()
#     return {"total_users": total}



from fastapi import APIRouter, Response, Depends, HTTPException, Body
from model.user_model import UserPublic
from schemas.user_schema import UserUpdate
from datetime import datetime
from database.db_connect import users, sessions
from utils.security import RoleGuard, get_current_user, hash_password
from settings.settings import settings
from bson import ObjectId

# Celery
from tasks import process_session_task
from uuid import uuid4

users_router = APIRouter(prefix="/api/users", tags=["users"])


@users_router.get("/me")
async def get_me(user: dict = Depends(get_current_user)):
    """
    Return current user info including session documents.
    `user["sessions"]` is expected to be a list of ObjectId session references.
    """
    sessions_cursor = sessions.find({"_id": {"$in": user.get("sessions", [])}})
    sessions_data = await sessions_cursor.to_list(length=len(user.get("sessions", [])))
    sessions_data = [
        {**doc, "_id": str(doc["_id"])} if "_id" in doc else doc for doc in sessions_data
    ]

    return {
        "id": str(user["_id"]),
        "role": user.get("role", "user"),
        "name": user.get("name"),
        "email": user.get("email"),
        "sessions": sessions_data,
    }


@users_router.patch("/me", response_model=UserPublic)
async def update_me(payload: UserUpdate, user: dict = Depends(get_current_user)):
    update_doc = {"updated_at": datetime.utcnow()}
    if payload.name is not None:
        update_doc["name"] = payload.name  # type: ignore
    if payload.password is not None:
        update_doc["password"] = hash_password(payload.password)  # type: ignore

    await users.update_one({"_id": user["_id"]}, {"$set": update_doc})
    updated = await users.find_one({"_id": user["_id"]})

    return UserPublic(
        id=str(updated["_id"]),  # type: ignore
        email=updated["email"],  # type: ignore
        name=updated["name"],  # type: ignore
        role=updated.get("role", "user"),  # type: ignore
        created_at=updated["created_at"],  # type: ignore
        updated_at=updated["updated_at"],  # type: ignore
    )


@users_router.get("/get-session/{session_id}")
async def get_session(session_id: str, user: dict = Depends(get_current_user)):
    """
    Return a single session by its external `id` field.
    Ensures the session belongs to the current user.
    """
    session_doc = await sessions.find_one({"id": session_id})
    if not session_doc:
        raise HTTPException(status_code=404, detail="Session not found")

    # Verify ownership
    if session_doc.get("user_id") != user["_id"]:
        raise HTTPException(status_code=403, detail="Not authorized to access this session")

    session_doc["_id"] = str(session_doc["_id"])  # type: ignore
    return session_doc


@users_router.patch("/update-session/{session_id}")
async def update_session(
    session_id: str, data: dict = Body(...), user: dict = Depends(get_current_user)
):
    """
    Push a new chat entry into the session's chats array.
    `data` should contain "role" and "content".
    """
    # Ensure session exists and belongs to user
    session_doc = await sessions.find_one({"id": session_id})
    if not session_doc:
        raise HTTPException(status_code=404, detail="Session not found")

    if session_doc.get("user_id") != user["_id"]:
        raise HTTPException(status_code=403, detail="Not authorized to update this session")

    await sessions.find_one_and_update(
        {"id": session_id},
        {"$push": {"chats": {"role": data["role"], "content": data["content"]}}},
    )

    updated = await sessions.find_one({"id": session_id})
    return updated.get("chats", [])


@users_router.post("/create-session")
async def create_session(data: dict = Body(...), user: dict = Depends(get_current_user)):
    """
    Create a new session. Expects `data` to contain:
      - "session_id" (optional) or a generated one will be used
      - "message" (optional) initial message to push as the first chat
    """
    session_id = data.get("session_id") or str(uuid4())
    message = data.get("message")

    session_doc = {"chats": [], "id": session_id, "user_id": user["_id"], "status": "created", "created_at": datetime.utcnow()}
    new_session = await sessions.insert_one(session_doc)
    new_session_obj_id = new_session.inserted_id

    # If there is an initial user message, push it into chats
    if message:
        await sessions.find_one_and_update(
            {"_id": new_session_obj_id},
            {"$push": {"chats": {"role": "user", "content": message}}},
        )

    # Add session reference to user's sessions array
    result = await users.update_one(
        {"_id": user["_id"]},
        {"$push": {"sessions": new_session_obj_id}}
    )

    if result.matched_count == 0:
        # Cleanup the created session if user update failed
        await sessions.delete_one({"_id": new_session_obj_id})
        raise HTTPException(status_code=404, detail="User not found")

    return {"message": "new session created successfully", "session_id": session_id}


@users_router.delete("/me")
async def delete_me(response: Response, user: dict = Depends(get_current_user)):
    await users.delete_one({"_id": user["_id"]})
    # Clear cookie after account deletion
    response.delete_cookie(key=settings.COOKIE_NAME, domain=settings.COOKIE_DOMAIN, path="/")
    return {"message": "Account deleted"}


#######################
# Example: Admin only #
#######################
@users_router.get("/admin/peek", dependencies=[Depends(RoleGuard("admin"))])
async def admin_peek():
    total = await users.estimated_document_count()
    return {"total_users": total}


# ---------------------------
# Async processing endpoints
# ---------------------------
@users_router.post("/process-chat-async")
async def process_chat_async(
    message: str = Body(...), current_user: dict = Depends(get_current_user)
):
    """
    Create a session and queue a Celery task to process it asynchronously.
    The session `id` field is used as the external session identifier.
    """
    session_id = str(uuid4())

    session_doc = {
        "id": session_id,
        "user_id": current_user["_id"],
        "chats": [{"role": "user", "content": message}],
        "status": "queued",
        "created_at": datetime.utcnow(),
    }

    new_session = await sessions.insert_one(session_doc)
    # push ObjectId reference to user's sessions
    await users.update_one({"_id": current_user["_id"]}, {"$push": {"sessions": new_session.inserted_id}})

    # Queue Celery task (task should look up session by 'id')
    task = process_session_task.apply_async(args=(session_id, str(current_user["_id"])))

    return {
        "session_id": session_id,
        "task_id": task.id,
        "status": "queued",
        "message": "Processing started",
    }


@users_router.get("/session-status/{session_id}")
async def get_session_status(
    session_id: str, current_user: dict = Depends(get_current_user)
):
    """
    Return session status, chats and meta. Ensures session belongs to current user.
    """
    session_doc = await sessions.find_one({"id": session_id, "user_id": current_user["_id"]})
    if not session_doc:
        raise HTTPException(status_code=404, detail="Session not found")

    return {
        "session_id": session_id,
        "status": session_doc.get("status", "unknown"),
        "chats": session_doc.get("chats", []),
        "meta": session_doc.get("meta", {}),
    }
