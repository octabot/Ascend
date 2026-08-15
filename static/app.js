let currentLearner = "student_101";
let curriculumSkills = [
  { skillId: "MATH_01", skillName: "Basic Arithmetic", category: "Mathematics", prerequisiteId: null },
  { skillId: "MATH_02", skillName: "Basic Algebra", category: "Mathematics", prerequisiteId: "MATH_01" },
  { skillId: "MATH_03", skillName: "Advanced Algebra", category: "Mathematics", prerequisiteId: "MATH_02" },
  { skillId: "MATH_04", skillName: "Calculus & Optimization", category: "Mathematics", prerequisiteId: "MATH_03" },
  { skillId: "CS_01", skillName: "Python Fundamentals", category: "Computer Science", prerequisiteId: null },
  { skillId: "CS_02", skillName: "Data Structures", category: "Computer Science", prerequisiteId: "CS_01" },
  { skillId: "CS_03", skillName: "Algorithms & Complexity", category: "Computer Science", prerequisiteId: "CS_02" },
  { skillId: "AI_01", skillName: "Linear Algebra for ML", category: "AI & Data Science", prerequisiteId: "MATH_03" },
  { skillId: "AI_02", skillName: "Machine Learning Foundations", category: "AI & Data Science", prerequisiteId: "CS_02" },
  { skillId: "AI_03", skillName: "Deep Learning & NLP", category: "AI & Data Science", prerequisiteId: "AI_02" }
];
let cachedAuditLogs = [];
let currentLogFilter = "ALL";

const SCENARIOS = {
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

document.addEventListener("DOMContentLoaded", async () => {
  await fetchCurriculum();
  await loadUserData();
  await fetchAuditLogs();
  await refreshStats();
  bindFormHandlers();
});

function bindFormHandlers() {
  const form = document.getElementById("ingestForm");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      userId: document.getElementById("fUser").value.trim(),
      skillId: document.getElementById("fSkill").value,
      sourceId: document.getElementById("fSource").value,
      activityType: document.getElementById("fActivity").value,
      progressStatus: document.getElementById("fStatus").value,
      confidenceScore: parseFloat(document.getElementById("fConfidence").value),
      timestamp: new Date().toISOString()
    };
    currentLearner = payload.userId;
    document.getElementById("activeUserBadge").innerText = currentLearner;
    await submitLearningEvent(payload);
  });

  const userSel = document.getElementById("userSelector");
  if (userSel) {
    userSel.addEventListener("change", (e) => {
      currentLearner = e.target.value;
      const fUser = document.getElementById("fUser");
      if (fUser) fUser.value = currentLearner;
      const userBadge = document.getElementById("activeUserBadge");
      if (userBadge) userBadge.innerText = currentLearner;
      loadUserData();
    });
  }

  document.getElementById("btnReplayStream").addEventListener("click", triggerReplay);
  document.getElementById("btnChatSend").addEventListener("click", handleChatSend);
  document.getElementById("chatInput").addEventListener("keypress", (e) => {
    if (e.key === "Enter") handleChatSend();
  });
}

async function fetchCurriculum() {
  try {
    const res = await fetch("/skills");
    curriculumSkills = await res.json();
    const select = document.getElementById("fSkill");
    select.innerHTML = "";
    curriculumSkills.forEach(s => {
      const opt = document.createElement("option");
      opt.value = s.skillId;
      opt.innerText = `${s.skillId} - ${s.skillName} (${s.category})`;
      select.appendChild(opt);
    });
    document.getElementById("statNodes").innerText = curriculumSkills.length;
  } catch (err) {
    console.error("Failed to load skills:", err);
  }
}

async function loadUserData() {
  const userId = document.getElementById("fUser").value.trim() || currentLearner;
  currentLearner = userId;
  document.getElementById("activeUserBadge").innerText = currentLearner;

  try {
    const res = await fetch(`/learning-path/${userId}`);
    const data = await res.json();
    renderDAGNodes(data.learningPath || []);
  } catch (err) {
    console.error("Error refreshing DAG:", err);
  }
}

function renderDAGNodes(userNodes) {
  const container = document.getElementById("dagNodesContainer");
  container.innerHTML = "";

  const userPathMap = {};
  userNodes.forEach(n => { userPathMap[n.skillId] = n; });

  curriculumSkills.forEach(skill => {
    const userStatus = userPathMap[skill.skillId]?.status || "not_started";
    const version = userPathMap[skill.skillId]?.version || 0;
    const prereq = skill.prerequisiteId ? `Prereq: ${skill.prerequisiteId}` : "Root Skill (No Prereqs)";

    const nodeEl = document.createElement("div");
    nodeEl.className = `dag-item ${userStatus}`;
    nodeEl.innerHTML = `
      <div class="dag-top">
        <span class="dag-id">${skill.skillId}</span>
        <span class="status-pill ${userStatus}">${userStatus.replace('_', ' ')}</span>
      </div>
      <div class="dag-title">${skill.skillName}</div>
      <div class="dag-footer">
        <span class="prereq-link">${prereq}</span>
        <span class="version-tag">v${version}</span>
      </div>
    `;
    container.appendChild(nodeEl);
  });
}

async function submitLearningEvent(payload) {
  try {
    const res = await fetch("/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();

    if (res.status === 200) {
      if (data.status === "accepted_idempotent") {
        spawnToast(`⚡ Idempotent Duplicate: Event recognized without state mutation.`);
      } else {
        spawnToast(`✅ Event Accepted: Skill marked '${data.effectiveStatus}'`);
      }
    } else if (res.status === 409) {
      spawnToast(`⚠️ Conflict Resolved: ${data.resolution || 'Resolved by Engine'}`);
    } else {
      spawnToast(`❌ Error (${res.status}): ${data.message}`);
    }

    await loadUserData();
    await fetchAuditLogs();
    await refreshStats();
  } catch (err) {
    spawnToast(`Network Exception: ${err.message}`);
  }
}

async function runScenario(scenarioKey) {
  const events = SCENARIOS[scenarioKey];
  if (!events) return;

  spawnToast(`🚀 Running Scenario: ${scenarioKey.toUpperCase().replace('_', ' ')} (${events.length} events)...`);
  for (const ev of events) {
    const payload = {
      ...ev,
      userId: currentLearner,
      timestamp: new Date().toISOString()
    };
    await submitLearningEvent(payload);
    await new Promise(r => setTimeout(r, 150));
  }
}

async function fetchAuditLogs() {
  try {
    const res = await fetch("/audit-logs?limit=40");
    cachedAuditLogs = await res.json();
    renderAuditLogs();
  } catch (err) {
    console.error("Error fetching audits:", err);
  }
}

function renderAuditLogs() {
  const list = document.getElementById("auditList");
  const filtered = currentLogFilter === "CONFLICTS"
    ? cachedAuditLogs.filter(l => l.decisionType === "CONFLICT_RESOLVED")
    : cachedAuditLogs;

  if (!filtered.length) {
    list.innerHTML = `<div class="empty-placeholder">No audit logs found matching filter.</div>`;
    return;
  }

  list.innerHTML = filtered.map(l => {
    const isConflict = l.decisionType === "CONFLICT_RESOLVED";
    const timeStr = l.timestamp ? new Date(l.timestamp).toLocaleTimeString() : "";
    const bStatus = l.beforeState?.status || "not_started";
    const aStatus = l.afterState?.status || "none";
    const aVersion = l.afterState?.version ? `(v${l.afterState.version})` : "";

    return `
      <div class="audit-entry ${isConflict ? 'conflict' : ''}">
        <div class="audit-entry-top">
          <span class="audit-type-badge ${l.decisionType}">${l.decisionType}</span>
          <span class="audit-meta-info">User: <strong>${l.userId}</strong> | Skill: <strong>${l.skillId}</strong> | ${timeStr}</span>
        </div>
        <div class="audit-rationale">${l.resolutionRule}</div>
        <div class="audit-diff-strip">
          <span>Before: <strong>${bStatus}</strong></span>
          <span>➜</span>
          <span>After: <strong>${aStatus}</strong> ${aVersion}</span>
        </div>
      </div>
    `;
  }).join("");
}

function setLogFilter(filterType) {
  currentLogFilter = filterType;
  document.getElementById("tabAll").classList.toggle("active", filterType === "ALL");
  document.getElementById("tabConflicts").classList.toggle("active", filterType === "CONFLICTS");
  renderAuditLogs();
}

async function refreshStats() {
  try {
    const res = await fetch("/stats");
    const stats = await res.json();
    document.getElementById("statLearners").innerText = stats.users;
    document.getElementById("statConflicts").innerText = stats.conflicts;
    document.getElementById("statAudits").innerText = stats.audits;
  } catch (err) {
    console.error("Error refreshing stats:", err);
  }
}

async function triggerReplay() {
  const userId = document.getElementById("fUser").value.trim() || null;
  try {
    const res = await fetch("/replay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: userId })
    });
    const data = await res.json();
    spawnToast(`↺ Replayed ${data.replayedCount} events deterministically for ${data.user}!`);
    await loadUserData();
    await fetchAuditLogs();
    await refreshStats();
  } catch (err) {
    spawnToast(`Replay error: ${err.message}`);
  }
}

async function handleChatSend() {
  const input = document.getElementById("chatInput");
  const msg = input.value.trim();
  if (!msg) return;

  const thread = document.getElementById("chatThread");
  thread.innerHTML += `
    <div class="chat-msg user">
      <div class="msg-bubble">${msg}</div>
    </div>
  `;
  input.value = "";
  thread.scrollTop = thread.scrollHeight;

  const targetSkill = document.getElementById("fSkill").value;
  const userId = document.getElementById("fUser").value.trim() || currentLearner;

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
    thread.innerHTML += `
      <div class="chat-msg bot">
        <i class="fa-solid fa-robot"></i>
        <div class="msg-bubble">${data.chatbotReply}</div>
      </div>
    `;
    thread.scrollTop = thread.scrollHeight;

    await loadUserData();
    await fetchAuditLogs();
    await refreshStats();
  } catch (err) {
    thread.innerHTML += `
      <div class="chat-msg bot">
        <i class="fa-solid fa-triangle-exclamation"></i>
        <div class="msg-bubble">Error communicating with reconciliation engine.</div>
      </div>
    `;
  }
}

function spawnToast(msg) {
  const container = document.getElementById("toastContainer");
  const toast = document.createElement("div");
  toast.className = "toast-item";
  toast.innerHTML = `<i class="fa-solid fa-bell text-cyan"></i> <span>${msg}</span>`;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(10px)";
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

// User Guide Modal Functions
function openGuideModal() {
  const modal = document.getElementById("guideModal");
  if (modal) {
    modal.style.display = "flex";
  }
}

function closeGuideModal() {
  const modal = document.getElementById("guideModal");
  if (modal) {
    modal.style.display = "none";
  }
}

function showGuideTab(tabKey) {
  document.getElementById("guideSectionAbout").style.display = tabKey === 'about' ? 'block' : 'none';
  document.getElementById("guideSectionHowTo").style.display = tabKey === 'howTo' ? 'block' : 'none';
  document.getElementById("guideSectionRules").style.display = tabKey === 'rules' ? 'block' : 'none';

  document.getElementById("gTabAbout").className = tabKey === 'about' ? 'btn btn-chip active' : 'btn btn-chip';
  document.getElementById("gTabHowTo").className = tabKey === 'howTo' ? 'btn btn-chip active' : 'btn btn-chip';
  document.getElementById("gTabRules").className = tabKey === 'rules' ? 'btn btn-chip active' : 'btn btn-chip';
}

