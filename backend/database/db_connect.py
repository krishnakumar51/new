# from motor.motor_asyncio import AsyncIOMotorClient
# from settings.settings import settings

# client = AsyncIOMotorClient(settings.MONGO_URI)
# db = client[settings.MONGO_DB]
# users = db["users"]
# sessions = db["sessions"]

# async def ensure_indexes():
#     await users.create_index("email", unique=True)




"""

Provides:
- Async Motor client + commonly used collection handles for FastAPI async usage.
- Lazy, sync pymongo client + getter for Celery (sync) workers.
- ensure_indexes() to create required indexes (async).
- helpers to close clients if needed.
"""

from typing import Optional

from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import MongoClient

from settings.settings import settings

# -----------------------
# Async client (FastAPI)
# -----------------------
_async_client: AsyncIOMotorClient = AsyncIOMotorClient(settings.MONGO_URI)
db = _async_client[settings.MONGO_DB]

# Exported collections used by the async code
users = db["users"]
sessions = db["sessions"]

# -----------------------
# Sync client (Celery)
# -----------------------
_sync_client: Optional[MongoClient] = None


def get_sync_client() -> MongoClient:
    """Return a singleton pymongo MongoClient for synchronous contexts (Celery workers)."""
    global _sync_client
    if _sync_client is None:
        _sync_client = MongoClient(settings.MONGO_URI)
    return _sync_client


def get_sync_db():
    """Return the sync database handle for synchronous code."""
    return get_sync_client()[settings.MONGO_DB]


# -----------------------
# Indexes & utilities
# -----------------------
async def ensure_indexes() -> None:
    """
    Ensure required indexes exist. Call this at FastAPI startup (once).
    Keeps index creation in async context using Motor.
    """
    # unique index on user email
    await users.create_index("email", unique=True)
    # unique index on session_id so Celery tasks can look up sessions reliably
    await sessions.create_index("session_id", unique=True)


def close_sync_client() -> None:
    """Close the sync pymongo client (if created)."""
    global _sync_client
    if _sync_client is not None:
        _sync_client.close()
        _sync_client = None


def close_async_client() -> None:
    """Close the async motor client."""
    _async_client.close()
