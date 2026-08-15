import pytest
import datetime
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from src.database import Base
import src.models as models
from src.engine import ReconciliationEngine, compute_event_fingerprint

@pytest.fixture
def db_session():
    engine = create_engine("sqlite:///:memory:", echo=False)
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    session = Session()

    # Seed skill prerequisites
    skills = [
        models.SkillPrerequisite(skillId="MATH_01", prerequisiteId=None, skillName="Basic Arithmetic", category="Math"),
        models.SkillPrerequisite(skillId="MATH_02", prerequisiteId="MATH_01", skillName="Basic Algebra", category="Math"),
        models.SkillPrerequisite(skillId="MATH_03", prerequisiteId="MATH_02", skillName="Advanced Algebra", category="Math"),
        models.SkillPrerequisite(skillId="CS_01", prerequisiteId=None, skillName="Python Basics", category="CS"),
        models.SkillPrerequisite(skillId="CS_02", prerequisiteId="CS_01", skillName="Data Structures", category="CS"),
    ]
    session.add_all(skills)
    session.commit()
    yield session
    session.close()

def test_normal_progression(db_session):
    engine = ReconciliationEngine(db_session)
    event = {
        "userId": "student_1",
        "activityType": "quiz",
        "timestamp": "2026-08-15T10:00:00Z",
        "skillId": "MATH_01",
        "confidenceScore": 0.95,
        "progressStatus": "completed",
        "sourceId": "mobile_app"
    }
    code, resp = engine.process_event(event)
    assert code == 200
    assert resp["status"] == "accepted"
    assert resp["effectiveStatus"] == "completed"
    assert resp["version"] == 1

def test_source_reliability_conflict(db_session):
    engine = ReconciliationEngine(db_session)
    # Event 1: Web chatbot says failed (weight: 0.7)
    ev1 = {
        "userId": "student_2",
        "activityType": "chatbot",
        "timestamp": "2026-08-15T10:00:00Z",
        "skillId": "CS_01",
        "confidenceScore": 0.8,
        "progressStatus": "failed",
        "sourceId": "web_chatbot"
    }
    code1, resp1 = engine.process_event(ev1)
    assert code1 == 200
    assert resp1["effectiveStatus"] == "failed"

    # Event 2: Mobile app says completed (weight: 0.9)
    ev2 = {
        "userId": "student_2",
        "activityType": "quiz",
        "timestamp": "2026-08-15T10:05:00Z",
        "skillId": "CS_01",
        "confidenceScore": 0.9,
        "progressStatus": "completed",
        "sourceId": "mobile_app"
    }
    code2, resp2 = engine.process_event(ev2)
    assert code2 == 409
    assert resp2["conflictDetected"] is True
    assert resp2["effectiveStatus"] == "completed" # mobile_app overrides web_chatbot

def test_confidence_tiebreaker(db_session):
    engine = ReconciliationEngine(db_session)
    # Both from same source 'web_chatbot'
    ev1 = {
        "userId": "student_3",
        "activityType": "chatbot",
        "timestamp": "2026-08-15T10:00:00Z",
        "skillId": "CS_01",
        "confidenceScore": 0.60,
        "progressStatus": "failed",
        "sourceId": "web_chatbot"
    }
    engine.process_event(ev1)

    ev2 = {
        "userId": "student_3",
        "activityType": "chatbot",
        "timestamp": "2026-08-15T10:02:00Z",
        "skillId": "CS_01",
        "confidenceScore": 0.92,
        "progressStatus": "completed",
        "sourceId": "web_chatbot"
    }
    code2, resp2 = engine.process_event(ev2)
    assert code2 == 409
    assert resp2["effectiveStatus"] == "completed" # higher confidence score wins

def test_prerequisite_violation_deferred(db_session):
    engine = ReconciliationEngine(db_session)
    # User attempts to complete MATH_02 without completing MATH_01
    event = {
        "userId": "student_4",
        "activityType": "quiz",
        "timestamp": "2026-08-15T11:00:00Z",
        "skillId": "MATH_02",
        "confidenceScore": 0.95,
        "progressStatus": "completed",
        "sourceId": "mobile_app"
    }
    code, resp = engine.process_event(event)
    assert code == 409
    assert resp["conflictDetected"] is True
    assert "Prerequisite violation" in resp["resolution"]
    assert resp["effectiveStatus"] == "in_progress" # Deferred

def test_duplicate_event_idempotency(db_session):
    engine = ReconciliationEngine(db_session)
    event = {
        "userId": "student_5",
        "activityType": "quiz",
        "timestamp": "2026-08-15T12:00:00Z",
        "skillId": "CS_01",
        "confidenceScore": 0.90,
        "progressStatus": "completed",
        "sourceId": "mobile_app"
    }
    code1, resp1 = engine.process_event(event)
    assert code1 == 200
    assert resp1["status"] == "accepted"

    # Duplicate call with exact same content
    code2, resp2 = engine.process_event(event)
    assert code2 == 200
    assert resp2["status"] == "accepted_idempotent"

def test_deterministic_replay(db_session):
    engine = ReconciliationEngine(db_session)
    events = [
        {"userId": "student_6", "activityType": "quiz", "timestamp": "2026-08-15T09:00:00Z", "skillId": "MATH_01", "confidenceScore": 0.95, "progressStatus": "completed", "sourceId": "mobile_app"},
        {"userId": "student_6", "activityType": "quiz", "timestamp": "2026-08-15T09:30:00Z", "skillId": "MATH_02", "confidenceScore": 0.90, "progressStatus": "completed", "sourceId": "mobile_app"},
    ]
    for ev in events:
        engine.process_event(ev)

    # Verify initial state
    lp_before = db_session.query(models.LearningPath).filter_by(userId="student_6", skillId="MATH_02").first()
    assert lp_before.status == "completed"

    # Execute deterministic replay
    replay_result = engine.replay_user_events("student_6")
    assert replay_result["replayedCount"] == 2
    
    lp_after = db_session.query(models.LearningPath).filter_by(userId="student_6", skillId="MATH_02").first()
    assert lp_after.status == "completed"
