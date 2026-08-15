# AI-Driven Learning Path Reconciliation System

An enterprise-grade, deterministic, conflict-resolving learning path reconstruction engine for hybrid educational platforms.

Built with **Python**, **FastAPI**, **SQLAlchemy**, **MySQL / SQLite**, and an interactive **HTML5/CSS3/JavaScript Glassmorphism Visual Dashboard**.

---

## 🌟 Overview & Problem Solved

Educational platforms operating in hybrid environments (mobile apps, web portals, in-classroom devices, voice assistants, and AI chatbots) regularly experience data inconsistencies caused by:
1. **Asynchronous updates & network latency**
2. **Overlapping / simultaneous user sessions**
3. **Contradictory progress signals** (e.g. mobile quiz passed vs web chatbot failure)
4. **Out-of-order event arrivals**
5. **Prerequisite dependency violations** (e.g. attempting to jump directly to Advanced Calculus without passing Basic Algebra)

This system provides a **deterministic, replayable reconciliation engine** that accepts asynchronous learning events from multiple sources, resolves conflicts without central human intervention, maintains a versioned learning path for each student, and generates an auditable, replayable trace of every decision.

---

## 📐 Architecture & Conflict Resolution Rules

```
                      +--------------------------------------------------------+
                      |               Client / Sources / UI                    |
                      | (Mobile App, Web Portal, Chatbot, Voice, Class Device) |
                      +---------------------------+----------------------------+
                                                  | POST /events
                                                  v
                      +--------------------------------------------------------+
                      |       Event Ingestion & Normalization Layer            |
                      |  - Payload validation (Pydantic / ISO 8601)            |
                      |  - SHA-256 Fingerprinting & Deduplication              |
                      +---------------------------+----------------------------+
                                                  |
                                                  v
                      +--------------------------------------------------------+
                      |            Conflict Resolution Engine                  |
                      |  1. Prerequisite & DAG Dependency Validation          |
                      |  2. Source Reliability Hierarchy Arbitration           |
                      |  3. Confidence Score Tiebreaker                        |
                      |  4. Latest Timestamp Tiebreaker                        |
                      +---------------------------+----------------------------+
                                                  |
                                                  v
                      +--------------------------------------------------------+
                      |         Learning Path State Reconstructor              |
                      |  - Versioned monotonic user progress profile           |
                      |  - Full deterministic chronological event replay       |
                      +---------------+--------------------------+-------------+
                                      |                          |
                                      v                          v
                      +-------------------------------+ +----------------------+
                      | Storage Layer (MySQL/SQLite)  | | Audit Trail Engine   |
                      | - users, events, learning_paths| | - Deterministic logs |
                      | - conflicts, prerequisites    | | - State diffs        |
                      +-------------------------------+ +----------------------+
```

### Conflict Resolution Arbitration Hierarchy:
1. **Deduplication / Idempotency**:
   - Every event is hashed via SHA-256 fingerprint (`userId|skillId|activityType|timestamp|progressStatus|sourceId`).
   - Duplicate events are acknowledged idempotently with HTTP `200` without state mutation.
2. **Prerequisite Validation**:
   - If an event attempts to mark a skill as `completed` when prerequisites in the curriculum DAG are unmet, the system flags a `prerequisite_violation` conflict and defers status to `in_progress`.
3. **Source Reliability Hierarchy**:
   When contradictory signals are reported for the same skill, the higher reliability source takes precedence:
   - `in_classroom` / `classroom_device` / `proctored_exam`: **1.0**
   - `mobile_app` / `mobile`: **0.9**
   - `web_portal` / `web`: **0.8**
   - `web_chatbot` / `chatbot` / `ai_tutor`: **0.7**
   - `voice_session` / `voice`: **0.6**
   - `external_api`: **0.5**
4. **Confidence Score Tiebreaker**:
   - If source reliability is equal, the event with higher `confidenceScore` (0.0 to 1.0) wins.
5. **Timestamp Tiebreaker**:
   - If still tied, the event with the latest ISO 8601 timestamp prevails.

---

## 🚀 Quick Start

### 1. Requirements
- Python 3.10+ (tested on Python 3.14)
- (Optional) MySQL 8.0+ or built-in SQLite

### 2. Install Dependencies
```bash
py -m pip install -r requirements.txt
```
*(Or `py -m pip install fastapi uvicorn sqlalchemy pydantic pytest requests`)*

### 3. Initialize & Run Automated Test Suite
```bash
py -m pytest tests/ -v
```

### 4. Execute Edge-Case Fixture Scenarios via CLI
```bash
py cli.py run-fixtures
```

### 5. Launch Web Server & Interactive Dashboard
```bash
py cli.py serve --port 8000
```
Open **http://127.0.0.1:8000** in your browser to interact with the UI, view the DAG, and test edge cases.

---

## 🧪 Edge-Case Fixtures (`fixtures/`)

The repository includes 6 test fixtures covering all key conflict scenarios:

| Fixture File | Scenario Tested | Resolution Outcome |
| :--- | :--- | :--- |
| `fixture_01_normal_progression.json` | Sequential curriculum completion | `200 ACCEPTED`, version increments to v1 per skill. |
| `fixture_02_source_reliability_conflict.json` | Mobile App (0.9) vs Chatbot (0.7) vs Classroom (1.0) | `409 CONFLICT_RESOLVED`, higher source weight wins. |
| `fixture_03_confidence_tiebreaker.json` | Equal source reliability, differing confidence | `409 CONFLICT_RESOLVED`, higher confidence (0.95 vs 0.6) wins. |
| `fixture_04_prerequisite_violation.json` | Completing Advanced Algebra before Basic Algebra | `409 CONFLICT_RESOLVED`, deferred to `in_progress`. |
| `fixture_05_duplicate_idempotency.json` | Immediate duplicate submission | `200 ACCEPTED_IDEMPOTENT`, no state corruption. |
| `fixture_06_out_of_order_late_arrival.json` | Older voice event arriving after classroom exam | `409 CONFLICT_RESOLVED`, preserves classroom state. |

---

## 📡 REST API Reference

### `POST /events`
Ingest learning event and reconcile conflicts.
**Payload**:
```json
{
  "userId": "student_101",
  "activityType": "quiz",
  "timestamp": "2026-08-15T12:00:00Z",
  "skillId": "MATH_01",
  "confidenceScore": 0.95,
  "progressStatus": "completed",
  "sourceId": "mobile_app"
}
```
**Response (200 / 409)**:
```json
{
  "status": "accepted",
  "eventId": "3c7f...",
  "userId": "student_101",
  "skillId": "MATH_01",
  "effectiveStatus": "completed",
  "version": 1,
  "conflictDetected": false,
  "resolution": null,
  "auditLogId": "a1b2..."
}
```

### `GET /learning-path/{userId}`
Fetches user reconstructed learning path with prerequisite linkages.

### `GET /audit-logs`
Retrieves chronological audit trail records detailing rules applied and before/after state diffs.

### `GET /conflicts`
Fetches detected conflict records with conflicting events and resolution rationale.

### `POST /replay`
Triggers deterministic event replay from scratch.
```json
{ "userId": "student_101" }
```

### `POST /simulate/chatbot`
Simulates an AI chatbot conversational event generator.

---

## 💻 CLI Commands

```bash
# Ingest single event or batch fixture file
py cli.py ingest fixtures/fixture_01_normal_progression.json

# View user reconstructed learning path
py cli.py view-path student_101

# Inspect audit logs
py cli.py audit-trail --limit 10

# Inspect conflict resolutions
py cli.py conflicts --limit 5

# Deterministically replay user event stream
py cli.py replay --user-id student_101

# Run all fixture suites
py cli.py run-fixtures
```

---

## 🗄️ MySQL Database Setup

To use an external MySQL instance instead of the default SQLite:
1. Initialize the database schema:
   ```powershell
   Get-Content schema.sql | mysql -u root -p
   ```
2. Set the environment variable:
   ```powershell
   $env:DATABASE_URL="mysql+pymysql://root:password@localhost:3306/ascend_db"
   ```
3. Run the application as usual.

---

## 📬 Contact Us & Support

For queries, contributions, or technical support regarding the Ascend Reconciliation System:

- **Repository**: [https://github.com/octabot/Ascend](https://github.com/octabot/Ascend)
- **Issue Tracker**: [https://github.com/octabot/Ascend/issues](https://github.com/octabot/Ascend/issues)
- **Project Lead / Team**: Ascend Ed-Tech Development Team
- **Email**: `support@ascend-edtech.org` / `contact@ascend.io`

---

## 📄 License & Legal Notice

© 2026 **Ascend Ed-Tech Systems**. All Rights Reserved.

*Unauthorized copying, modification, distribution, or commercial exploitation of this software and associated documentation files without express written permission is strictly prohibited.*
