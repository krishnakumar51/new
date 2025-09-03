Nice — I made a complete, production-ready backend folder layout + the key files you’ll need (FastAPI app, Motor + PyMongo for workers, Celery + RabbitMQ/Redis combo, task wiring, example schemas, and run configs). Copy/paste these into your `backend/` folder and fill in your AI logic inside `ai_processor.py`.

---

# Folder tree (create this under `backend/`)

```
backend/
├─ __init__.py
├─ api/
│  ├─ __init__.py
│  └─ main.py
├─ routers/
│  ├─ __init__.py
│  └─ user_router.py
├─ database/
│  ├─ __init__.py
│  └─ mongo.py
├─ models/
│  ├─ __init__.py
│  └─ session_model.py
├─ schemas/
│  ├─ __init__.py
│  ├─ session.py
│  └─ user.py
├─ settings/
│  ├─ __init__.py
│  └─ config.py
├─ utils/
│  ├─ __init__.py
│  ├─ logger.py
│  └─ security.py
├─ celery_app.py
├─ tasks.py
├─ ai_processor.py
├─ Dockerfile
├─ docker-compose.yml
├─ requirements.txt
├─ .env.example
└─ .gitignore
```

---

# Key files (copy these into the matching paths)

### `backend/settings/config.py`

```python
# backend/settings/config.py
from pydantic import BaseSettings

class Settings(BaseSettings):
    APP_NAME: str = "ai-backend"
    DEBUG: bool = False

    # Mongo
    MONGO_URI: str = "mongodb://mongo:27017"
    MONGO_DB: str = "appdb"

    # Celery broker & backend
    RABBITMQ_URL: str = "amqp://user:password@rabbitmq:5672//"
    REDIS_URL: str = "redis://redis:6379/0"

    # Security / other
    JWT_SECRET: str = "replace-me"
    ALLOWED_HOSTS: str = "*"

    class Config:
        env_file = ".env"

settings = Settings()
```

---

### `backend/database/mongo.py`

```python
# backend/database/mongo.py
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import MongoClient
from typing import Tuple
from backend.settings.config import settings

# Async client for FastAPI
_async_client: AsyncIOMotorClient = None

def get_async_client() -> AsyncIOMotorClient:
    global _async_client
    if _async_client is None:
        _async_client = AsyncIOMotorClient(settings.MONGO_URI)
    return _async_client

def get_db():
    return get_async_client()[settings.MONGO_DB]

# Sync PyMongo client for Celery workers (used in tasks.py)
_sync_client: MongoClient = None
def get_sync_client() -> MongoClient:
    global _sync_client
    if _sync_client is None:
        _sync_client = MongoClient(settings.MONGO_URI)
    return _sync_client

def get_sync_db():
    return get_sync_client()[settings.MONGO_DB]
```

---

### `backend/api/main.py`

```python
# backend/api/main.py
from fastapi import FastAPI
from backend.routers import user_router
from backend.settings.config import settings

app = FastAPI(title=settings.APP_NAME, debug=settings.DEBUG)

# include your routers
app.include_router(user_router.router, prefix="/api/v1")

@app.get("/")
async def root():
    return {"message": "ai-backend up"}
```

---

### `backend/routers/user_router.py`

```python
# backend/routers/user_router.py
from fastapi import APIRouter, Depends, HTTPException
from uuid import uuid4
from backend.database.mongo import get_db
from backend.schemas.session import CreateSessionRequest, SessionResponse
from backend.settings.config import settings

# Celery task import (ensure Python path includes backend/)
from backend.tasks import process_session_task

router = APIRouter(tags=["sessions"])

# placeholder dependency - adapt to your auth
async def get_current_user():
    return {"_id": "demo_user_id", "username": "demo"}

@router.post("/create-session", response_model=SessionResponse)
async def create_session(payload: CreateSessionRequest, user: dict = Depends(get_current_user)):
    db = get_db()
    sessions = db.get_collection("sessions")

    session_id = str(uuid4())
    doc = {
        "session_id": session_id,
        "user_id": str(user["_id"]),
        "chats": [{"role": "user", "content": payload.message}],
        "status": "queued"
    }
    await sessions.insert_one(doc)

    # enqueue celery job
    task = process_session_task.apply_async(args=(session_id, str(user["_id"])))

    return {
        "session_id": session_id,
        "task_id": task.id,
        "status": "queued"
    }
```

---

### `backend/schemas/session.py`

```python
# backend/schemas/session.py
from pydantic import BaseModel

class CreateSessionRequest(BaseModel):
    message: str

class SessionResponse(BaseModel):
    session_id: str
    task_id: str
    status: str
```

### `backend/schemas/user.py`

```python
# backend/schemas/user.py
from pydantic import BaseModel

class User(BaseModel):
    id: str
    username: str
```

---

### `backend/celery_app.py`

```python
# backend/celery_app.py
from celery import Celery
from backend.settings.config import settings

celery = Celery("ai_tasks", broker=settings.RABBITMQ_URL, backend=settings.REDIS_URL)

celery.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    result_expires=3600,
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    broker_heartbeat=30,
    broker_connection_retry=True,
)
```

---

### `backend/tasks.py`

```python
# backend/tasks.py
from backend.celery_app import celery
from backend.ai_processor import ai_processing
from backend.database.mongo import get_sync_db
from datetime import datetime

@celery.task(bind=True, name="ai.process_session", soft_time_limit=1800, autoretry_for=(Exception,), retry_backoff=True, retry_kwargs={"max_retries":3})
def process_session_task(self, session_id: str, user_id: str):
    db = get_sync_db()
    sessions = db.get_collection("sessions")
    session = sessions.find_one({"session_id": session_id})
    if not session:
        return {"status": "error", "message": "session not found"}

    messages = session.get("chats", [])

    # call your heavy AI logic
    result = ai_processing(session_id=session_id, user_id=user_id, messages=messages)

    assistant_text = result.get("assistant_message", "")
    meta = result.get("meta", {})

    sessions.update_one(
        {"session_id": session_id},
        {"$push": {"chats": {"role": "assistant", "content": assistant_text}},
         "$set": {"status": "completed", "last_processed_at": datetime.utcnow(), "last_result_meta": meta}}
    )

    return {"status": "success", "assistant_message": assistant_text}
```

---

### `backend/ai_processor.py`

```python
# backend/ai_processor.py
from typing import List, Dict, Any

def ai_processing(session_id: str, user_id: str, messages: List[Dict[str, Any]], **kwargs) -> Dict[str, Any]:
    """
    IMPLEMENT your multi-agent orchestration here.

    Return format:
    {
      "assistant_message": "...",
      "meta": {"sources": [], "latency_ms": 1234}
    }
    """
    # === START: example stub. Replace with your agent calls ===
    assistant_text = "Placeholder response. Replace ai_processing with your multi-agent orchestration."
    meta = {"note": "implement agents here"}
    # === END stub ===
    return {"assistant_message": assistant_text, "meta": meta}
```

---

### `backend/models/session_model.py` (optional helper)

```python
# backend/models/session_model.py
from dataclasses import dataclass
from typing import List, Dict

@dataclass
class ChatMessage:
    role: str
    content: str

@dataclass
class SessionModel:
    session_id: str
    user_id: str
    chats: List[ChatMessage]
```

---

### `backend/utils/logger.py`

```python
# backend/utils/logger.py
import logging
def get_logger(name=__name__):
    logger = logging.getLogger(name)
    if not logger.handlers:
        handler = logging.StreamHandler()
        fmt = logging.Formatter("%(asctime)s - %(levelname)s - %(name)s - %(message)s")
        handler.setFormatter(fmt)
        logger.addHandler(handler)
        logger.setLevel(logging.INFO)
    return logger
```

---

### `backend/.env.example`

```
APP_NAME=ai-backend
DEBUG=False
MONGO_URI=mongodb://mongo:27017
MONGO_DB=appdb
RABBITMQ_URL=amqp://user:password@rabbitmq:5672//
REDIS_URL=redis://redis:6379/0
JWT_SECRET=change_this
```

---

### `backend/requirements.txt`

```
fastapi==0.95.2
uvicorn[standard]==0.23.1
motor==3.1.1
pymongo==4.4.0
pydantic==1.10.9
celery==5.3.1
redis==4.5.1
python-dotenv==1.0.0
```

(Adjust versions to your project policy; pin exact versions in production.)

---

### `backend/.gitignore`

```
__pycache__/
*.pyc
.env
.env.*
.venv/
venv/
.DS_Store
*.log
node_modules/
dist/
*.sqlite3
```

---

### `backend/Dockerfile` (basic)

```dockerfile
# backend/Dockerfile
FROM python:3.11-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . /app

ENV PYTHONUNBUFFERED=1
CMD ["uvicorn", "backend.api.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

---

### `backend/docker-compose.yml` (dev/prod skeleton — scale workers)

```yaml
version: "3.8"
services:
  rabbitmq:
    image: rabbitmq:3.11-management
    environment:
      RABBITMQ_DEFAULT_USER: user
      RABBITMQ_DEFAULT_PASS: password
    ports:
      - "5672:5672"
      - "15672:15672"

  redis:
    image: redis:7
    ports:
      - "6379:6379"

  mongo:
    image: mongo:6
    ports:
      - "27017:27017"

  web:
    build: .
    command: uvicorn backend.api.main:app --host 0.0.0.0 --port 8000 --reload
    environment:
      - RABBITMQ_URL=amqp://user:password@rabbitmq:5672//
      - REDIS_URL=redis://redis:6379/0
      - MONGO_URI=mongodb://mongo:27017
    ports:
      - "8000:8000"
    depends_on:
      - rabbitmq
      - redis
      - mongo

  worker:
    build: .
    command: >
      celery -A backend.celery_app.celery worker --loglevel=info --concurrency=${CELERY_CONCURRENCY:-2}
    environment:
      - RABBITMQ_URL=amqp://user:password@rabbitmq:5672//
      - REDIS_URL=redis://redis:6379/0
      - MONGO_URI=mongodb://mongo:27017
    depends_on:
      - rabbitmq
      - redis
      - mongo
```

To scale to e.g. 5 workers:

```
docker compose up --scale worker=5
```

---

# Quick notes / next steps

* Put your real AI orchestration inside `backend/ai_processor.py`. Keep it synchronous or wrap async libs with `asyncio.run(...)` when running in Celery (which is sync).
* Use `task_acks_late=True` and `worker_prefetch_multiplier=1` (already set) so long-running AI jobs don't get lost on worker crashes.
* Persist final responses into Mongo (already done by `tasks.py`). Also consider storing task results in your primary DB for audit and search.
* For production, secure RabbitMQ & Redis with TLS and credentials, run them in private networks/VPCs, and use Kubernetes to autoscale workers.
* If you want, I can now:

  * generate the full repo files (all files populated) in a zip, or
  * produce Kubernetes manifests (Deployments/Services/HPA) for the same stack,
  * or convert this into a ready-to-run GitHub repo structure with CI.

Which of those would you like me to produce next?
