import os
import json
import datetime
from typing import Optional, List, Dict, Any
from fastapi import FastAPI, Depends, HTTPException, status, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from src.database import get_db, init_db
from src.models import User, Event, LearningPath, Conflict, AuditLog, SkillPrerequisite
from src.engine import ReconciliationEngine, SOURCE_RELIABILITY

app = FastAPI(
    title="Ascend | AI-Driven Learning Path Reconciliation System",
    description="Deterministic conflict resolution engine and auditable learning path reconciler for hybrid educational platforms.",
    version="1.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("startup")
def on_startup():
    init_db()

class EventInput(BaseModel):
    userId: str = Field(..., example="student_101")
    activityType: str = Field(..., example="quiz")
    timestamp: str = Field(..., example="2026-08-15T12:00:00Z")
    skillId: str = Field(..., example="MATH_01")
    confidenceScore: float = Field(..., ge=0.0, le=1.0, example=0.95)
    progressStatus: str = Field(..., example="completed")
    sourceId: str = Field(..., example="mobile_app")

class ReplayRequest(BaseModel):
    userId: Optional[str] = None

class ChatbotSimulationRequest(BaseModel):
    userId: str = Field(default="student_101")
    message: str = Field(..., example="I just finished basic algebra with high accuracy!")
    targetSkillId: Optional[str] = "MATH_02"

@app.post("/events", summary="Ingest learning event and reconcile conflicts")
def ingest_event(event_data: EventInput, response: Response, db: Session = Depends(get_db)):
    engine = ReconciliationEngine(db)
    status_code, result = engine.process_event(event_data.model_dump())
    response.status_code = status_code
    return result

@app.get("/learning-path/{user_id}", summary="Get reconstructed learning path for user")
def get_learning_path(user_id: str, db: Session = Depends(get_db)):
    paths = db.query(LearningPath).filter(LearningPath.userId == user_id).all()
    skills = db.query(SkillPrerequisite).all()
    skill_map = {s.skillId: {"name": s.skillName, "category": s.category, "prereq": s.prerequisiteId} for s in skills}
    
    result = []
    for p in paths:
        meta = skill_map.get(p.skillId, {"name": p.skillId, "category": "General", "prereq": None})
        result.append({
            "skillId": p.skillId,
            "skillName": meta["name"],
            "category": meta["category"],
            "prerequisiteId": meta["prereq"],
            "status": p.status,
            "version": p.version,
            "lastUpdated": p.lastUpdated.isoformat() if p.lastUpdated else None
        })
    return {
        "userId": user_id,
        "totalSkillsTracked": len(result),
        "learningPath": result
    }

@app.get("/audit-logs", summary="Get deterministic audit logs")
def get_audit_logs(
    user_id: Optional[str] = None, 
    skill_id: Optional[str] = None, 
    limit: int = 50, 
    db: Session = Depends(get_db)
):
    query = db.query(AuditLog)
    if user_id:
        query = query.filter(AuditLog.userId == user_id)
    if skill_id:
        query = query.filter(AuditLog.skillId == skill_id)
    logs = query.order_by(AuditLog.timestamp.desc()).limit(limit).all()
    
    return [
        {
            "logId": l.logId,
            "userId": l.userId,
            "skillId": l.skillId,
            "decisionType": l.decisionType,
            "inputEvent": json.loads(l.inputEvent) if l.inputEvent else {},
            "resolutionRule": l.resolutionRule,
            "beforeState": json.loads(l.beforeState) if l.beforeState else None,
            "afterState": json.loads(l.afterState) if l.afterState else None,
            "timestamp": l.timestamp.isoformat() if l.timestamp else None
        }
        for l in logs
    ]

@app.get("/conflicts", summary="Get all detected conflicts and resolution records")
def get_conflicts(limit: int = 50, db: Session = Depends(get_db)):
    conflicts = db.query(Conflict).order_by(Conflict.timestamp.desc()).limit(limit).all()
    return [
        {
            "conflictId": c.conflictId,
            "conflictType": c.conflictType,
            "eventA": json.loads(c.eventA) if c.eventA else {},
            "eventB": json.loads(c.eventB) if c.eventB else {},
            "resolution": c.resolution,
            "timestamp": c.timestamp.isoformat() if c.timestamp else None
        }
        for c in conflicts
    ]

@app.post("/replay", summary="Trigger deterministic event replay")
def replay_events(req: ReplayRequest, db: Session = Depends(get_db)):
    engine = ReconciliationEngine(db)
    result = engine.replay_user_events(req.userId)
    return result

@app.get("/skills", summary="Get skill tree and dependency graph")
def get_skills(db: Session = Depends(get_db)):
    skills = db.query(SkillPrerequisite).all()
    return [
        {
            "skillId": s.skillId,
            "skillName": s.skillName,
            "prerequisiteId": s.prerequisiteId,
            "category": s.category
        }
        for s in skills
    ]

@app.get("/source-weights", summary="Get system source reliability weights")
def get_source_weights():
    return SOURCE_RELIABILITY

@app.get("/stats", summary="Get system overview metrics")
def get_stats(db: Session = Depends(get_db)):
    unique_users = db.query(User).count()
    events_count = db.query(Event).count()
    conflicts_count = db.query(Conflict).count()
    audits_count = db.query(AuditLog).count()
    return {
        "users": max(unique_users, 1),
        "events": events_count,
        "conflicts": conflicts_count,
        "audits": audits_count
    }

@app.post("/simulate/chatbot", summary="Simulate AI Chatbot conversation emitting an event")
def simulate_chatbot(req: ChatbotSimulationRequest, response: Response, db: Session = Depends(get_db)):
    msg_lower = req.message.lower()
    
    if "fail" in msg_lower or "stuck" in msg_lower or "hard" in msg_lower or "couldn't" in msg_lower or "wrong" in msg_lower:
        progress = "failed"
        conf = 0.85
    elif "finish" in msg_lower or "completed" in msg_lower or "done" in msg_lower or "passed" in msg_lower or "solved" in msg_lower:
        progress = "completed"
        conf = 0.92
    else:
        progress = "in_progress"
        conf = 0.75

    event_payload = {
        "userId": req.userId,
        "activityType": "chatbot",
        "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "skillId": req.targetSkillId or "MATH_02",
        "confidenceScore": conf,
        "progressStatus": progress,
        "sourceId": "web_chatbot"
    }

    engine = ReconciliationEngine(db)
    status_code, result = engine.process_event(event_payload)
    response.status_code = status_code
    return {
        "chatbotReply": f"Got it! I analyzed your input: \"{req.message}\". Reconciled with skill {req.targetSkillId} -> status: '{progress}' (confidence: {conf}).",
        "generatedEvent": event_payload,
        "reconciliationResult": result
    }

# Mount static folder
if os.path.exists("static"):
    app.mount("/static", StaticFiles(directory="static"), name="static")

@app.get("/styles.css")
def get_css():
    return FileResponse("static/styles.css")

@app.get("/app.js")
def get_js():
    return FileResponse("static/app.js")

@app.get("/")
def root():
    if os.path.exists("static/index.html"):
        return FileResponse("static/index.html")
    return {"message": "AI-Driven Learning Path Reconciliation System"}
