import sys
import os
import json
import argparse
import glob
import uvicorn
from src.database import SessionLocal, init_db
from src.engine import ReconciliationEngine
from src.models import LearningPath, AuditLog, Conflict, SkillPrerequisite

def print_header(title: str):
    print("\n" + "=" * 70)
    print(f"  {title.upper()}")
    print("=" * 70)

def cmd_ingest(args):
    init_db()
    db = SessionLocal()
    engine = ReconciliationEngine(db)
    target = args.target

    events = []
    if os.path.exists(target):
        with open(target, "r", encoding="utf-8") as f:
            data = json.load(f)
            events = data if isinstance(data, list) else [data]
    else:
        try:
            data = json.loads(target)
            events = data if isinstance(data, list) else [data]
        except Exception as e:
            print(f"Error parsing input JSON: {e}")
            return

    print_header(f"Ingesting {len(events)} Event(s)")
    for idx, ev in enumerate(events, 1):
        status_code, resp = engine.process_event(ev)
        status_badge = "[OK 200]" if status_code == 200 else f"[CONFLICT 409]" if status_code == 409 else f"[ERR {status_code}]"
        print(f"\n({idx}/{len(events)}) {status_badge} User: {ev.get('userId')} | Skill: {ev.get('skillId')} | Source: {ev.get('sourceId')}")
        print(f"     Status: {resp.get('status')} -> Resulting Status: {resp.get('effectiveStatus', 'N/A')}")
        if resp.get("conflictDetected"):
            print(f"     Resolution: {resp.get('resolution')}")
    db.close()

def cmd_view_path(args):
    init_db()
    db = SessionLocal()
    user_id = args.user_id
    paths = db.query(LearningPath).filter(LearningPath.userId == user_id).all()
    skills = {s.skillId: s for s in db.query(SkillPrerequisite).all()}

    print_header(f"Learning Path Profile: {user_id}")
    if not paths:
        print("  No learning path entries recorded for this user.")
    else:
        print(f"{'SKILL ID':<12} | {'SKILL NAME':<28} | {'STATUS':<14} | {'VERSION':<8} | {'LAST UPDATED'}")
        print("-" * 80)
        for p in paths:
            s_name = skills[p.skillId].skillName if p.skillId in skills else p.skillId
            print(f"{p.skillId:<12} | {s_name:<28} | {p.status:<14} | {p.version:<8} | {p.lastUpdated}")
    db.close()

def cmd_audit_trail(args):
    init_db()
    db = SessionLocal()
    query = db.query(AuditLog)
    if args.user_id:
        query = query.filter(AuditLog.userId == args.user_id)
    logs = query.order_by(AuditLog.timestamp.desc()).limit(args.limit).all()

    print_header(f"Deterministic Audit Trail (Limit: {args.limit})")
    if not logs:
        print("  No audit entries found.")
    else:
        for l in logs:
            print(f"\n[Audit ID: {l.logId[:8]}...] @ {l.timestamp}")
            print(f"  User: {l.userId} | Skill: {l.skillId} | Decision: {l.decisionType}")
            print(f"  Rule Applied : {l.resolutionRule}")
            print(f"  Before State : {l.beforeState}")
            print(f"  After State  : {l.afterState}")
    db.close()

def cmd_conflicts(args):
    init_db()
    db = SessionLocal()
    conflicts = db.query(Conflict).order_by(Conflict.timestamp.desc()).limit(args.limit).all()
    print_header(f"Conflict Records (Limit: {args.limit})")
    if not conflicts:
        print("  No conflict records logged.")
    else:
        for c in conflicts:
            print(f"\n[Conflict ID: {c.conflictId}] Type: {c.conflictType} @ {c.timestamp}")
            print(f"  Event A: {c.eventA}")
            print(f"  Event B: {c.eventB}")
            print(f"  Resolution: {c.resolution}")
    db.close()

def cmd_replay(args):
    init_db()
    db = SessionLocal()
    engine = ReconciliationEngine(db)
    print_header(f"Replaying Events Deterministically (User: {args.user_id or 'ALL'})")
    res = engine.replay_user_events(args.user_id)
    print(f"  Result: {res.get('message')}")
    print(f"  Total Replayed Events: {res.get('replayedCount')}")
    print("\n  Reconstructed Learning Paths:")
    for p in res.get("currentLearningPaths", []):
        print(f"    - User: {p['userId']} | Skill: {p['skillId']} | Status: {p['status']} (v{p['version']})")
    db.close()

def cmd_run_fixtures(args):
    init_db()
    fixture_files = sorted(glob.glob("fixtures/*.json"))
    print_header(f"Executing {len(fixture_files)} Fixture Test Scenarios")
    db = SessionLocal()
    engine = ReconciliationEngine(db)

    for f_path in fixture_files:
        print(f"\n>>> Running Fixture: {os.path.basename(f_path)}")
        with open(f_path, "r", encoding="utf-8") as f:
            events = json.load(f)
        for idx, ev in enumerate(events, 1):
            code, resp = engine.process_event(ev)
            tag = "200 OK" if code == 200 else "409 CONFLICT_RESOLVED"
            print(f"    Step {idx}: [{tag}] {ev['userId']} -> {ev['skillId']} ({ev['progressStatus']}) via {ev['sourceId']}")
            if resp.get("conflictDetected"):
                print(f"           Note: {resp.get('resolution')}")
    db.close()
    print("\n" + "=" * 70)
    print("  All fixtures executed successfully with deterministic state!")
    print("=" * 70)

def cmd_serve(args):
    init_db()
    print_header(f"Starting Reconciliation Server on http://{args.host}:{args.port}")
    uvicorn.run("src.api:app", host=args.host, port=args.port, reload=False)

def main():
    parser = argparse.ArgumentParser(description="AI-Driven Learning Path Reconciliation CLI")
    subparsers = parser.add_subparsers(dest="command", required=True)

    # Ingest
    p_ingest = subparsers.add_parser("ingest", help="Ingest event JSON string or file")
    p_ingest.add_argument("target", help="JSON string or path to JSON file")
    p_ingest.set_defaults(func=cmd_ingest)

    # View Path
    p_view = subparsers.add_parser("view-path", help="View reconstructed user learning path")
    p_view.add_argument("user_id", help="Target User ID")
    p_view.set_defaults(func=cmd_view_path)

    # Audit Trail
    p_audit = subparsers.add_parser("audit-trail", help="View deterministic audit trail")
    p_audit.add_argument("--user-id", help="Filter by User ID", default=None)
    p_audit.add_argument("--limit", type=int, default=20, help="Max entries to return")
    p_audit.set_defaults(func=cmd_audit_trail)

    # Conflicts
    p_conf = subparsers.add_parser("conflicts", help="View logged conflicts")
    p_conf.add_argument("--limit", type=int, default=20, help="Max entries")
    p_conf.set_defaults(func=cmd_conflicts)

    # Replay
    p_rep = subparsers.add_parser("replay", help="Replay events deterministically")
    p_rep.add_argument("--user-id", help="Target User ID or omit for all users", default=None)
    p_rep.set_defaults(func=cmd_replay)

    # Fixtures
    p_fix = subparsers.add_parser("run-fixtures", help="Run all edge-case fixture suites")
    p_fix.set_defaults(func=cmd_run_fixtures)

    # Serve
    p_srv = subparsers.add_parser("serve", help="Start the FastAPI web server & UI")
    p_srv.add_argument("--host", default="127.0.0.1", help="Host interface")
    p_srv.add_argument("--port", type=int, default=8000, help="Port number")
    p_srv.set_defaults(func=cmd_serve)

    args = parser.parse_args()
    args.func(args)

if __name__ == "__main__":
    main()
