import json
import hashlib
import uuid
import datetime
from typing import Dict, Any, Tuple, Optional, List
from sqlalchemy.orm import Session
from src.models import User, Event, LearningPath, Conflict, AuditLog, SkillPrerequisite

# Default Source Reliability Hierarchy (0.0 to 1.0)
SOURCE_RELIABILITY: Dict[str, float] = {
    "in_classroom": 1.0,
    "classroom_device": 1.0,
    "proctored_exam": 1.0,
    "mobile_app": 0.9,
    "mobile": 0.9,
    "web_portal": 0.8,
    "web": 0.8,
    "chatbot": 0.7,
    "web_chatbot": 0.7,
    "ai_tutor": 0.7,
    "voice_session": 0.6,
    "voice": 0.6,
    "external_api": 0.5
}

def utc_now() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)

def get_source_reliability(source_id: str) -> float:
    normalized = source_id.lower().strip()
    return SOURCE_RELIABILITY.get(normalized, 0.5)

def compute_event_fingerprint(event_data: Dict[str, Any]) -> str:
    """Generates a deterministic SHA-256 fingerprint for deduplication."""
    canonical_str = f"{event_data.get('userId')}|{event_data.get('skillId')}|{event_data.get('activityType')}|{event_data.get('timestamp')}|{event_data.get('progressStatus')}|{event_data.get('sourceId')}"
    return hashlib.sha256(canonical_str.encode("utf-8")).hexdigest()

def parse_iso_datetime(dt_str: Any) -> datetime.datetime:
    if isinstance(dt_str, datetime.datetime):
        if dt_str.tzinfo is None:
            return dt_str.replace(tzinfo=datetime.timezone.utc)
        return dt_str
    cleaned = str(dt_str).replace("Z", "+00:00")
    dt = datetime.datetime.fromisoformat(cleaned)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=datetime.timezone.utc)
    return dt

class ReconciliationEngine:
    def __init__(self, db: Session):
        self.db = db

    def get_or_create_user(self, user_id: str) -> User:
        user = self.db.query(User).filter(User.userId == user_id).first()
        if not user:
            user = User(userId=user_id, createdAt=utc_now())
            self.db.add(user)
            self.db.flush()
        return user

    def get_unmet_prerequisites(self, user_id: str, skill_id: str) -> List[str]:
        """Checks if all prerequisite skills are marked as 'completed' in user's learning path."""
        prereqs = self.db.query(SkillPrerequisite).filter(
            SkillPrerequisite.skillId == skill_id,
            SkillPrerequisite.prerequisiteId.isnot(None)
        ).all()
        
        unmet = []
        for p in prereqs:
            lp = self.db.query(LearningPath).filter(
                LearningPath.userId == user_id,
                LearningPath.skillId == p.prerequisiteId
            ).first()
            if not lp or lp.status != "completed":
                unmet.append(p.prerequisiteId)
        return unmet

    def process_event(self, raw_event: Dict[str, Any]) -> Tuple[int, Dict[str, Any]]:
        """
        Main entry point for processing and reconciling a learning event.
        Returns (http_status_code, response_payload).
        """
        user_id = str(raw_event.get("userId", "")).strip()
        skill_id = str(raw_event.get("skillId", "")).strip()
        activity_type = str(raw_event.get("activityType", "")).strip()
        progress_status = str(raw_event.get("progressStatus", "")).strip().lower()
        source_id = str(raw_event.get("sourceId", "")).strip()
        
        try:
            confidence_score = float(raw_event.get("confidenceScore", 0.0))
            event_time = parse_iso_datetime(raw_event.get("timestamp"))
        except Exception as e:
            return 400, {
                "status": "error",
                "message": f"Malformed timestamp or confidenceScore: {str(e)}"
            }

        # 1. Validation check
        if not user_id or not skill_id or not activity_type or not source_id:
            return 400, {"status": "error", "message": "Missing required event fields"}
        
        if progress_status not in ["in_progress", "completed", "failed"]:
            return 400, {"status": "error", "message": f"Invalid progressStatus: {progress_status}"}

        if not (0.0 <= confidence_score <= 1.0):
            return 400, {"status": "error", "message": "confidenceScore must be between 0.0 and 1.0"}

        self.get_or_create_user(user_id)
        fingerprint = compute_event_fingerprint(raw_event)

        # 2. Idempotency / Duplicate Check
        existing_duplicate = self.db.query(Event).filter(Event.fingerprint == fingerprint).first()
        if existing_duplicate:
            audit = AuditLog(
                logId=str(uuid.uuid4()),
                userId=user_id,
                skillId=skill_id,
                decisionType="IDEMPOTENT_IGNORED",
                inputEvent=json.dumps(raw_event, default=str),
                resolutionRule="Duplicate event detected matching fingerprint. Idempotent processing; state unchanged.",
                beforeState=None,
                afterState=None,
                timestamp=utc_now()
            )
            self.db.add(audit)
            self.db.commit()
            return 200, {
                "status": "accepted_idempotent",
                "message": "Duplicate event detected and acknowledged without state modification",
                "fingerprint": fingerprint,
                "eventId": existing_duplicate.eventId
            }

        # 3. Retrieve current user learning path state for this skill
        current_lp = self.db.query(LearningPath).filter(
            LearningPath.userId == user_id,
            LearningPath.skillId == skill_id
        ).first()

        before_state = {
            "status": current_lp.status if current_lp else "not_started",
            "version": current_lp.version if current_lp else 0
        }

        # 4. Prerequisite Dependency Check
        unmet_prereqs = []
        if progress_status == "completed":
            unmet_prereqs = self.get_unmet_prerequisites(user_id, skill_id)

        conflict_detected = False
        conflict_record = None
        resolution_notes = ""
        effective_status = progress_status

        if unmet_prereqs:
            conflict_detected = True
            conflict_id = f"conf_{uuid.uuid4().hex[:12]}"
            resolution_notes = f"Prerequisite violation: user has not completed prerequisite(s) {unmet_prereqs}. Status deferred to 'in_progress'."
            effective_status = "in_progress"
            
            conflict_record = Conflict(
                conflictId=conflict_id,
                eventA=json.dumps(raw_event, default=str),
                eventB=json.dumps({"unmetPrerequisites": unmet_prereqs}),
                resolution=resolution_notes,
                conflictType="prerequisite_violation",
                timestamp=utc_now()
            )
            self.db.add(conflict_record)

        # 5. Check conflict against previous events on same skill
        last_event = self.db.query(Event).filter(
            Event.userId == user_id,
            Event.skillId == skill_id
        ).order_by(Event.processedAt.desc()).first()

        if last_event and not conflict_detected:
            if last_event.progressStatus != progress_status:
                conflict_detected = True
                conflict_id = f"conf_{uuid.uuid4().hex[:12]}"
                
                curr_rel = get_source_reliability(source_id)
                prev_rel = get_source_reliability(last_event.sourceId)

                # Rule A: Source reliability
                if curr_rel > prev_rel:
                    resolution_notes = f"Resolved via Source Reliability: incoming source '{source_id}' ({curr_rel}) supercedes previous '{last_event.sourceId}' ({prev_rel})."
                    effective_status = progress_status
                elif curr_rel < prev_rel:
                    resolution_notes = f"Resolved via Source Reliability: preserved previous source '{last_event.sourceId}' ({prev_rel}) over incoming '{source_id}' ({curr_rel})."
                    effective_status = last_event.progressStatus
                else:
                    # Rule B: Confidence Score tiebreaker
                    if confidence_score > last_event.confidenceScore:
                        resolution_notes = f"Resolved via Confidence Score: incoming ({confidence_score}) > previous ({last_event.confidenceScore})."
                        effective_status = progress_status
                    elif confidence_score < last_event.confidenceScore:
                        resolution_notes = f"Resolved via Confidence Score: previous ({last_event.confidenceScore}) > incoming ({confidence_score})."
                        effective_status = last_event.progressStatus
                    else:
                        # Rule C: Latest Timestamp tiebreaker
                        prev_time = last_event.timestamp
                        if prev_time.tzinfo is None:
                            prev_time = prev_time.replace(tzinfo=datetime.timezone.utc)
                        if event_time >= prev_time:
                            resolution_notes = f"Resolved via Latest Timestamp: incoming ({event_time}) >= previous ({prev_time})."
                            effective_status = progress_status
                        else:
                            resolution_notes = f"Resolved via Latest Timestamp: previous ({prev_time}) > incoming ({event_time})."
                            effective_status = last_event.progressStatus

                conflict_record = Conflict(
                    conflictId=conflict_id,
                    eventA=json.dumps(raw_event, default=str),
                    eventB=json.dumps({
                        "eventId": last_event.eventId,
                        "sourceId": last_event.sourceId,
                        "progressStatus": last_event.progressStatus,
                        "confidenceScore": last_event.confidenceScore,
                        "timestamp": last_event.timestamp.isoformat()
                    }, default=str),
                    resolution=resolution_notes,
                    conflictType="source_signal_conflict",
                    timestamp=utc_now()
                )
                self.db.add(conflict_record)

        # 6. Apply State Transition
        new_event_id = str(uuid.uuid4())
        ev = Event(
            eventId=new_event_id,
            userId=user_id,
            activityType=activity_type,
            timestamp=event_time,
            skillId=skill_id,
            confidenceScore=confidence_score,
            progressStatus=progress_status,
            sourceId=source_id,
            fingerprint=fingerprint,
            processedAt=utc_now(),
            conflictId=conflict_record.conflictId if conflict_record else None
        )
        self.db.add(ev)

        # Update or create LearningPath
        if not current_lp:
            current_lp = LearningPath(
                userId=user_id,
                skillId=skill_id,
                status=effective_status,
                version=1,
                lastUpdated=utc_now()
            )
            self.db.add(current_lp)
        else:
            if current_lp.status != effective_status:
                current_lp.status = effective_status
                current_lp.version += 1
                current_lp.lastUpdated = utc_now()

        after_state = {
            "status": effective_status,
            "version": current_lp.version
        }

        # 7. Write Audit Trail
        decision_type = "CONFLICT_RESOLVED" if conflict_detected else "ACCEPTED"
        if not resolution_notes:
            resolution_notes = f"Accepted normal event progression to '{effective_status}'"

        audit_entry = AuditLog(
            logId=str(uuid.uuid4()),
            userId=user_id,
            skillId=skill_id,
            decisionType=decision_type,
            inputEvent=json.dumps(raw_event, default=str),
            resolutionRule=resolution_notes,
            beforeState=json.dumps(before_state),
            afterState=json.dumps(after_state),
            timestamp=utc_now()
        )
        self.db.add(audit_entry)
        self.db.commit()

        response_payload = {
            "status": "conflict_resolved" if conflict_detected else "accepted",
            "eventId": new_event_id,
            "userId": user_id,
            "skillId": skill_id,
            "effectiveStatus": effective_status,
            "version": current_lp.version,
            "conflictDetected": conflict_detected,
            "resolution": resolution_notes if conflict_detected else None,
            "auditLogId": audit_entry.logId
        }

        return (409 if conflict_detected else 200), response_payload

    def replay_user_events(self, user_id: Optional[str] = None) -> Dict[str, Any]:
        """
        Deterministic event replay.
        Clears learning paths for target user (or all users) and re-executes all events
        sorted chronologically by event timestamp to prove determinism.
        """
        query = self.db.query(Event)
        if user_id:
            query = query.filter(Event.userId == user_id)
        events = query.order_by(Event.timestamp.asc(), Event.processedAt.asc()).all()

        if user_id:
            self.db.query(LearningPath).filter(LearningPath.userId == user_id).delete()
        else:
            self.db.query(LearningPath).delete()
        self.db.commit()

        replay_count = 0
        replayed_events = []

        for e in events:
            raw_event = {
                "userId": e.userId,
                "activityType": e.activityType,
                "timestamp": e.timestamp.isoformat(),
                "skillId": e.skillId,
                "confidenceScore": e.confidenceScore,
                "progressStatus": e.progressStatus,
                "sourceId": e.sourceId
            }
            self.process_event(raw_event)
            replay_count += 1
            replayed_events.append({
                "eventId": e.eventId,
                "skillId": e.skillId,
                "timestamp": e.timestamp.isoformat()
            })

        lp_query = self.db.query(LearningPath)
        if user_id:
            lp_query = lp_query.filter(LearningPath.userId == user_id)
        current_paths = [
            {
                "userId": p.userId,
                "skillId": p.skillId,
                "status": p.status,
                "version": p.version,
                "lastUpdated": p.lastUpdated.isoformat() if p.lastUpdated else None
            }
            for p in lp_query.all()
        ]

        return {
            "replayedCount": replay_count,
            "user": user_id or "ALL",
            "currentLearningPaths": current_paths,
            "message": "Deterministic replay completed successfully."
        }
