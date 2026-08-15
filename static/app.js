let currentUserId = "student_101";
let allSkills = [];
let allAuditLogs = [];
let activeLogFilter = "ALL";

// Preset fixture events for instant interactive testing in UI
const FIXTURE_SCENARIOS = {
  normal: [
    { userId: "student_101", skillId: "MATH_01", sourceId: "mobile_app", activityType: "quiz", progressStatus: "completed", confidenceScore: 0.95 },
    { userId: "student_101", skillId: "MATH_02", sourceId: "mobile_app", activityType: "quiz", progressStatus: "completed", confidenceScore: 0.92 },
    { userId: "student_101", skillId: "MATH_03", sourceId: "in_classroom", activityType: "classroom", progressStatus: "completed", confidenceScore: 0.88 }
  ],
  source_conflict: [
    { userId: "student_101", skillId: "CS_01", sourceId: "mobile_app", activityType: "quiz", progressStatus: "completed", confidenceScore: 0.95 },
    { userId: "student_101", skillId: "CS_01", sourceId: "web_chatbot", activityType: "chatbot", progressStatus: "failed", confidenceScore: 0.70 },
    { userId: "student_101", skillId: "CS_01", sourceId: "in_classroom", activityType: "classroom", progressStatus: "completed", confidenceScore: 0.99 }
  ],
  tiebreaker: [
    { userId: "student_101", skillId: "CS_01", sourceId: "web_chatbot", activityType: "chatbot", progressStatus: "in_progress", confidenceScore: 0.60 },
    { userId: "student_101", skillId: "CS_01", sourceId: "web_chatbot", activityType: "chatbot", progressStatus: "completed", confidenceScore: 0.95 }
  ],
  prereq_violation: [
    { userId: "student_101", skillId: "MATH_03", sourceId: "mobile_app", activityType: "quiz", progressStatus: "completed", confidenceScore: 0.90 }
  ],
  duplicate: [
    { userId: "student_101", skillId: "CS_01", sourceId: "mobile_app", activityType: "quiz", progressStatus: "completed", confidenceScore: 0.95 },
    { userId: "student_101", skillId: "CS_01", sourceId: "mobile_app", activityType: "quiz", progressStatus: "completed", confidenceScore: 0.95 }
  ],
  late_arrival: [
    { userId: "student_101", skillId: "CS_01", sourceId: "in_classroom", activityType: "classroom", progressStatus: "completed", confidenceScore: 0.98 },
    { userId: "student_101", skillId: "CS_01", sourceId: "voice_session", activityType: "voice", progressStatus: "in_progress", confidenceScore: 0.65 }
  ]
};

document.addEventListener("DOMContentLoaded", () => {
  initApp();
  setupEventListeners();
});

async function initApp() {
  await fetchSkills();
  await refreshUserData();
  await refreshMetrics();
  await fetchAuditLogs();
}

function setupEventListeners() {
  const form = document.getElementById("eventForm");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      userId: document.getElementById("inpUserId").value.trim(),
      skillId: document.getElementById("inpSkillId").value,
      sourceId: document.getElementById("inpSourceId").value,
      activityType: document.getElementById("inpActivityType").value,
      progressStatus: document.getElementById("inpProgressStatus").value,
      confidenceScore: parseFloat(document.getElementById("inpConfidence").value),
      timestamp: new Date().toISOString()
    };
    currentUserId = payload.userId;
    document.getElementById("currentUserLabel").innerText = currentUserId;

    await submitEventPayload(payload);
  });

  document.getElementById("btnReplayAll").addEventListener("click", triggerReplay);
  document.getElementById("btnSendChat").addEventListener("click", sendChatbotMessage);
  document.getElementById("chatInput").addEventListener("keypress", (e) => {
    if (e.key === "Enter") sendChatbotMessage();
  });
}

async function fetchSkills() {
  try {
    const res = await fetch("/skills");
    allSkills = await res.json();
    const select = document.getElementById("inpSkillId");
    select.innerHTML = "";
    allSkills.forEach(s => {
      const opt = document.createElement("option");
      opt.value = s.skillId;
      opt.innerText = `${s.skillId}: ${s.skillName} (${s.category})`;
      select.appendChild(opt);
    });
    document.getElementById("metricSkills").innerText = allSkills.length;
  } catch (err) {
    console.error("Error loading skills:", err);
  }
}

async function refreshUserData() {
  const userId = document.getElementById("inpUserId").value.trim() || currentUserId;
  document.getElementById("currentUserLabel").innerText = userId;

  try {
    const res = await fetch(`/learning-path/${userId}`);
    const data = await res.json();
    renderDAG(data.learningPath || []);
  } catch (err) {
    console.error("Error refreshing learning path:", err);
  }
}

function renderDAG(userPaths) {
  const container = document.getElementById("dagContainer");
  container.innerHTML = "";

  const pathMap = {};
  userPaths.forEach(p => { pathMap[p.skillId] = p; });

  allSkills.forEach(skill => {
    const userStatus = pathMap[skill.skillId]?.status || "not_started";
    const version = pathMap[skill.skillId]?.version || 0;
    const prereq = skill.prerequisiteId ? `Prereq: ${skill.prerequisiteId}` : "Root Skill";

    const node = document.createElement("div");
    node.className = `dag-node ${userStatus}`;
    node.innerHTML = `
      <div class="dag-node-header">
        <span class="dag-skill-id">${skill.skillId}</span>
        <span class="status-tag ${userStatus}">${userStatus.replace('_', ' ')}</span>
      </div>
      <div class="dag-skill-name">${skill.skillName}</div>
      <div class="dag-meta">
        <span class="prereq-badge">${prereq}</span>
        <span>v${version}</span>
      </div>
    `;
    container.appendChild(node);
  });
}

async function submitEventPayload(payload) {
  try {
    const res = await fetch("/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();

    if (res.status === 200) {
      showToast(`Event Accepted: ${data.effectiveStatus || 'processed'}`);
    } else if (res.status === 409) {
      showToast(`Conflict Resolved: ${data.resolution || 'Resolved'}`);
    } else {
      showToast(`Error (${res.status}): ${data.message || 'Failed'}`);
    }

    await refreshUserData();
    await fetchAuditLogs();
    await refreshMetrics();
  } catch (err) {
    showToast(`Network Error: ${err.message}`);
  }
}

async function loadFixture(scenarioKey) {
  const scenario = FIXTURE_SCENARIOS[scenarioKey];
  if (!scenario) return;

  showToast(`Injecting scenario: ${scenarioKey.replace('_', ' ')}...`);
  for (const ev of scenario) {
    ev.timestamp = new Date().toISOString();
    await submitEventPayload(ev);
  }
}

async function fetchAuditLogs() {
  try {
    const res = await fetch("/audit-logs?limit=40");
    allAuditLogs = await res.json();
    renderAuditLogs();
    document.getElementById("metricAudits").innerText = allAuditLogs.length;
  } catch (err) {
    console.error("Error fetching audit logs:", err);
  }
}

function renderAuditLogs() {
  const container = document.getElementById("auditStream");
  const filtered = activeLogFilter === "CONFLICTS" 
    ? allAuditLogs.filter(l => l.decisionType === "CONFLICT_RESOLVED")
    : allAuditLogs;

  if (!filtered.length) {
    container.innerHTML = `<div class="empty-state">No matching audit records found.</div>`;
    return;
  }

  container.innerHTML = filtered.map(l => {
    const isConflict = l.decisionType === "CONFLICT_RESOLVED";
    const dateStr = l.timestamp ? new Date(l.timestamp).toLocaleTimeString() : "";
    const beforeSt = l.beforeState?.status || "none";
    const afterSt = l.afterState?.status || "none";
    const afterVer = l.afterState?.version ? `(v${l.afterState.version})` : "";

    return `
      <div class="audit-card ${isConflict ? 'conflict' : ''}">
        <div class="audit-header">
          <span class="audit-badge ${l.decisionType}">${l.decisionType}</span>
          <span class="audit-time">${dateStr} | User: <strong>${l.userId}</strong> | Skill: <strong>${l.skillId}</strong></span>
        </div>
        <div class="audit-rule">${l.resolutionRule}</div>
        <div class="audit-diff">
          <span>Before: <strong>${beforeSt}</strong></span>
          <span>➜</span>
          <span>After: <strong>${afterSt}</strong> ${afterVer}</span>
        </div>
      </div>
    `;
  }).join("");
}

function filterLogs(filterType) {
  activeLogFilter = filterType;
  document.getElementById("btnFilterAll").classList.toggle("active", filterType === "ALL");
  document.getElementById("btnFilterConflicts").classList.toggle("active", filterType === "CONFLICTS");
  renderAuditLogs();
}

async function refreshMetrics() {
  try {
    const resConf = await fetch("/conflicts");
    const conflicts = await resConf.json();
    document.getElementById("metricConflicts").innerText = conflicts.length;
    document.getElementById("metricUsers").innerText = "1+";
  } catch (err) {
    console.error("Error fetching metrics:", err);
  }
}

async function triggerReplay() {
  const userId = document.getElementById("inpUserId").value.trim() || null;
  try {
    const res = await fetch("/replay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: userId })
    });
    const data = await res.json();
    showToast(`Replayed ${data.replayedCount} events deterministically!`);
    await refreshUserData();
    await fetchAuditLogs();
  } catch (err) {
    showToast(`Replay error: ${err.message}`);
  }
}

async function sendChatbotMessage() {
  const input = document.getElementById("chatInput");
  const msg = input.value.trim();
  if (!msg) return;

  const chatBox = document.getElementById("chatBox");
  chatBox.innerHTML += `<div class="chat-bubble user">${msg}</div>`;
  input.value = "";
  chatBox.scrollTop = chatBox.scrollHeight;

  const targetSkill = document.getElementById("inpSkillId").value;
  const userId = document.getElementById("inpUserId").value.trim() || currentUserId;

  try {
    const res = await fetch("/simulate/chatbot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: userId,
        message: msg,
        targetSkillId: targetSkill
      })
    });
    const data = await res.json();
    chatBox.innerHTML += `<div class="chat-bubble ai">${data.chatbotReply}</div>`;
    chatBox.scrollTop = chatBox.scrollHeight;

    await refreshUserData();
    await fetchAuditLogs();
    await refreshMetrics();
  } catch (err) {
    chatBox.innerHTML += `<div class="chat-bubble ai">Error connecting to reconciliation engine.</div>`;
  }
}

function showToast(msg) {
  const toast = document.getElementById("toast");
  toast.innerText = msg;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 3500);
}
