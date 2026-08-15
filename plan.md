# AI-Driven Learning Path Reconciliation System for Hybrid Educational Platforms

# AI-Driven Learning Path Reconciliation System for Hybrid Educational Platforms

Title:
AI-Driven Learning Path Reconciliation System for Hybrid Educational Platforms

Background:
Educational technology platforms increasingly rely on AI to personalize learning experiences, adapting content based on learner behavior, performance, and engagement. However, in hybrid environments—where learners access content across multiple systems (e.g., mobile apps, web portals, in-classroom devices), data inconsistencies frequently arise due to asynchronous updates, overlapping user sessions, and conflicting performance signals. As an AI model trainer and ed-tech developer, you’ve worked with real-time feedback loops and AI evaluation workflows. This problem challenges you to build a system that reconciles conflicting, delayed, or duplicate learning data from multiple sources into a single, coherent, and auditable learning path for each student—without relying on a centralized authoritative source.

Problem Statement:
You are tasked with building a reconciliation engine that processes asynchronous learning events from multiple AI-driven educational platforms (e.g., chatbot interactions, quiz submissions, voice sessions) and resolves conflicts in learning path progression. Learners may generate overlapping or contradictory signals—such as completing a quiz via mobile while simultaneously engaging with a chatbot that recommends a different skill path. Your system must determine the correct learning path progression, update the learner’s profile accordingly, and maintain a deterministic, replayable audit trail of all decisions.

Scope:
This system operates at the intersection of AI-driven learning and data reconciliation. It must process learning events from multiple sources, detect and resolve conflicts, and produce a unified, up-to-date learning path for each user. The system must support replay of events to reproduce decisions and handle edge cases such as duplicates, late events, and conflicting transitions.

MVP Scope:
The MVP must implement the following core components:  
1. **Event Ingestion & Normalization Layer** – Accepts JSON-formatted learning events from multiple sources (e.g., chatbot, quiz, voice session) with fields like `userId`, `activityType`, `timestamp`, `skillId`, `confidenceScore`, `progressStatus`, and `sourceId`.  
2. **Conflict Resolution Engine** – Detects and resolves conflicts between events based on:  
   - **Temporal ordering** (older vs. newer events)  
   - **Source reliability** (e.g., mobile app > chatbot)  
   - **Skill dependency** (e.g., cannot complete "Advanced Algebra" before "Basic Algebra")  
   - **Progress state** (e.g., "completed" vs. "in progress")  
3. **Stateful Learning Path Reconstructor** – Maintains a versioned learning path for each user, updating it only when a conflict resolution is triggered. Must support replay of events to reproduce decisions.  
4. **Deterministic Audit Trail** – Logs every decision made, including inputs, resolution logic, and final state changes.

Advanced/Bonus Scope:
- Integrate a simulated AI chatbot that generates dynamic feedback events based on user input.  
- Add support for real-time event replay with time-travel debugging.  
- Build a dashboard to visualize learning path changes and conflict resolutions.  
- Support event deduplication across sources using fingerprinting.

Functional Requirements:
- The system must accept POST /events with a JSON body containing:  
  ```json
  {
    "userId": "string",
    "activityType": "chatbot|quiz|voice",
    "timestamp": "ISO 8601 string",
    "skillId": "string",
    "confidenceScore": "float (0–1)",
    "progressStatus": "in_progress|completed|failed",
    "sourceId": "string"
  }
  ```  
  Return 200 if accepted, 400 if malformed, 409 if conflict detected but resolved.  
- The system must detect and resolve conflicts using the following rules:  
  - If two events for the same skill from different sources conflict:  
    - Prefer the source with higher `sourceReliability` (e.g., "mobile_app" > "web_chatbot")  
    - If equal reliability, prefer the event with higher `confidenceScore`  
    - If still tied, prefer the event with the latest timestamp  
  - If a user attempts to complete a skill without completing prerequisites:  
    - Flag as conflict and resolve by deferring to prerequisite completion  
  - If duplicate events are received:  
    - Only process the first; log duplicates as idempotent  
- The system must maintain a MySQL database with tables:  
  - `users` (userId, createdAt)  
  - `learning_paths` (userId, skillId, status, version, lastUpdated)  
  - `events` (eventId, userId, activityType, timestamp, skillId, confidenceScore, progressStatus, sourceId, processedAt, conflictId)  
  - `conflicts` (conflictId, eventA, eventB, resolution, timestamp)  
- The system must generate an audit log for every decision, including:  
  - Input events  
  - Conflict resolution logic  
  - Final state update  
  - Timestamp of decision  
- The system must support replay of events to reproduce decisions.

Non-Functional Requirements:
- All decisions must be deterministic: same input → same output  
- Audit trail must be replayable and traceable  
- Event processing must be idempotent: duplicate events must not cause state changes  
- The system must handle out-of-order events (e.g., events arriving with timestamps in the past)  
- Memory usage must be bounded (no memory leaks)  
- The system must be testable locally with fixtures

Constraints:
- Use only Java, Python, HTML5, CSS3, JavaScript, MySQL, Git, GitHub  
- Do not use distributed systems, Kafka, Kubernetes, or cloud infrastructure  
- Do not use ML models or external APIs  
- Do not use third-party event queues or message brokers  
- Do not use external AI APIs for decision-making

Deliverables:
1. Submission — Public GitHub repository URL (required)  
2. Repository contents —  
   - Backend code (Java/Python) handling event ingestion, conflict resolution, and state updates  
   - Sample fixture files (JSON) covering ≥5 interacting edge cases  
   - Audit log output for each conflict resolution  
   - MySQL schema and initialization script  
   - CLI/API to simulate event ingestion (POST /events)  
3. Test Suite — Automated tests covering all edge cases and replay scenarios  
4. Documentation — README with setup instructions, fixture explanation, and audit output location
