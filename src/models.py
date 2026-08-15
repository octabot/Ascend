import datetime
from sqlalchemy import Column, String, Float, Integer, DateTime, Text, ForeignKey, UniqueConstraint
from src.database import Base

def utc_now():
    return datetime.datetime.now(datetime.timezone.utc)

class User(Base):
    __tablename__ = "users"

    userId = Column(String(64), primary_key=True, index=True)
    createdAt = Column(DateTime(timezone=True), default=utc_now)

class LearningPath(Base):
    __tablename__ = "learning_paths"

    id = Column(Integer, primary_key=True, autoincrement=True)
    userId = Column(String(64), ForeignKey("users.userId"), index=True, nullable=False)
    skillId = Column(String(64), index=True, nullable=False)
    status = Column(String(32), nullable=False, default="not_started") # not_started, in_progress, completed, failed
    version = Column(Integer, nullable=False, default=1)
    lastUpdated = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)

    __table_args__ = (
        UniqueConstraint("userId", "skillId", name="uix_user_skill"),
    )

class Event(Base):
    __tablename__ = "events"

    eventId = Column(String(64), primary_key=True, index=True)
    userId = Column(String(64), ForeignKey("users.userId"), index=True, nullable=False)
    activityType = Column(String(32), nullable=False) # chatbot, quiz, voice, classroom
    timestamp = Column(DateTime(timezone=True), nullable=False, index=True)
    skillId = Column(String(64), nullable=False, index=True)
    confidenceScore = Column(Float, nullable=False)
    progressStatus = Column(String(32), nullable=False) # in_progress, completed, failed
    sourceId = Column(String(64), nullable=False)
    fingerprint = Column(String(64), index=True, nullable=False)
    processedAt = Column(DateTime(timezone=True), default=utc_now)
    conflictId = Column(String(64), nullable=True)

class Conflict(Base):
    __tablename__ = "conflicts"

    conflictId = Column(String(64), primary_key=True, index=True)
    eventA = Column(Text, nullable=False)
    eventB = Column(Text, nullable=True)
    resolution = Column(Text, nullable=False)
    conflictType = Column(String(64), nullable=False)
    timestamp = Column(DateTime(timezone=True), default=utc_now)

class AuditLog(Base):
    __tablename__ = "audit_logs"

    logId = Column(String(64), primary_key=True, index=True)
    userId = Column(String(64), nullable=False, index=True)
    skillId = Column(String(64), nullable=False, index=True)
    decisionType = Column(String(64), nullable=False) # ACCEPTED, CONFLICT_RESOLVED, DEFERRED_PREREQUISITE, IDEMPOTENT_IGNORED, REJECTED
    inputEvent = Column(Text, nullable=False)
    resolutionRule = Column(Text, nullable=False)
    beforeState = Column(Text, nullable=True)
    afterState = Column(Text, nullable=True)
    timestamp = Column(DateTime(timezone=True), default=utc_now)

class SkillPrerequisite(Base):
    __tablename__ = "skill_prerequisites"

    id = Column(Integer, primary_key=True, autoincrement=True)
    skillId = Column(String(64), nullable=False, index=True)
    prerequisiteId = Column(String(64), nullable=True, index=True)
    skillName = Column(String(128), nullable=False)
    category = Column(String(64), nullable=False, default="General")
