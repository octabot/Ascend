/* Ascend Learning Path Reconciler - Frontend Engine */
let currentLearner = "student_101";
let selectedCategory = "ALL";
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
let cachedUserPaths = [];
let cachedAuditLogs = [];
let activeLogFilter = "ALL";

const SCENARIOS = {
  normal: [
    { skillId: "MATH_01", sourceId: "mobile_app", activityType: "quiz", progressStatus: "completed", confidenceScore: 0.95 },
    { skillId: "MATH_02", sourceId: "mobile_app", activityType: "quiz", progressStatus: "completed", confidenceScore: 0.92 },
    { skillId: "MATH_03", sourceId: "in_classroom", activityType: "classroom", progressStatus: "completed", confidenceScore: 0.88 }
  ],
  source_conflict: [
    { skillId: "CS_01", sourceId: "mobile_app", activityType: "quiz", progressStatus: "completed", confidenceScore: 0.95 },
    { skillId: "CS_01", sourceId: "web_chatbot", activityType: "chatbot", progressStatus: "failed", confidenceScore: 0.70 },
    { skillId: "CS_01", sourceId: "in_classroom", activityType: "classroom", progressStatus: "completed", confidenceScore: 0.99 }
  ],
  tiebreaker: [
    { skillId: "CS_01", sourceId: "web_chatbot", activityType: "chatbot", progressStatus: "in_progress", confidenceScore: 0.60 },
    { skillId: "CS_01", sourceId: "web_chatbot", activityType: "chatbot", progressStatus: "completed", confidenceScore: 0.95 }
  ],
  prereq_violation: [
    { skillId: "MATH_03", sourceId: "mobile_app", activityType: "quiz", progressStatus: "completed", confidenceScore: 0.90 }
  ],
  duplicate: [
    { skillId: "CS_01", sourceId: "mobile_app", activityType: "quiz", progressStatus: "completed", confidenceScore: 0.95 },
    { skillId: "CS_01", sourceId: "mobile_app", activityType: "quiz", progressStatus: "completed", confidenceScore: 0.95 }
  ],
  late_arrival: [
    { skillId: "CS_01", sourceId: "in_classroom", activityType: "classroom", progressStatus: "completed", confidenceScore: 0.98 },
    { skillId: "CS_01", sourceId: "voice_session", activityType: "voice", progressStatus: "in_progress", confidenceScore: 0.65 }
  ]
};

document.addEventListener("DOMContentLoaded", async () => {
  renderDAGCards([]);
  await fetchCurriculum();
  await loadUserData();
  await fetchAuditLogs();
  await refreshStats();
  bindEventHandlers();
});

function bindEventHandlers() {
  // Ingest form
  const form = document.getElementById("ingestForm");
  if (form) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        userId: document.getElementById("fUser").value.trim() || currentLearner,
        skillId: document.getElementById("fSkill").value,
        sourceId: document.getElementById("fSource").value,
        activityType: document.getElementById("fActivity").value,
        progressStatus: document.getElementById("fStatus").value,
        confidenceScore: parseFloat(document.getElementById("fConfidence").value),
        timestamp: new Date().toISOString()
      };
      currentLearner = payload.userId;
      updateActiveUserBadges();
      await submitLearningEvent(payload);
    });
  }

  // Learner selector dropdown
  const userSel = document.getElementById("userSelector");
  if (userSel) {
    userSel.addEventListener("change", (e) => {
      currentLearner = e.target.value;
      updateActiveUserBadges();
      loadUserData();
    });
  }

  // Replay button
  const replayBtn = document.getElementById("btnReplayStream");
  if (replayBtn) {
    replayBtn.addEventListener("click", triggerReplay);
  }

  // Chat send
  const chatBtn = document.getElementById("btnChatSend");
  if (chatBtn) chatBtn.addEventListener("click", handleChatSend);

  const chatInput = document.getElementById("chatInput");
  if (chatInput) {
    chatInput.addEventListener("keypress", (e) => {
      if (e.key === "Enter") handleChatSend();
    });
  }
}

function updateActiveUserBadges() {
  const fUser = document.getElementById("fUser");
  if (fUser) fUser.value = currentLearner;

  const badge = document.getElementById("activeUserBadge");
  if (badge) badge.innerText = currentLearner;

  const sel = document.getElementById("userSelector");
  if (sel && sel.value !== currentLearner) {
    sel.value = currentLearner;
  }
}

async function fetchCurriculum() {
  try {
    const res = await fetch("/skills");
    if (res.ok) {
      const data = await res.json();
      if (data && data.length > 0) {
        curriculumSkills = data;
      }
    }
  } catch (err) {
    console.log("Using default fallback curriculum");
  }

  const select = document.getElementById("fSkill");
  if (select) {
    select.innerHTML = "";
    curriculumSkills.forEach(s => {
      const opt = document.createElement("option");
      opt.value = s.skillId;
      opt.innerText = `${s.skillId} - ${s.skillName}`;
      select.appendChild(opt);
    });
  }
  const statEl = document.getElementById("statNodes");
  if (statEl) statEl.innerText = curriculumSkills.length;
}

async function loadUserData() {
  updateActiveUserBadges();
  try {
    const res = await fetch(`/learning-path/${currentLearner}`);
    if (res.ok) {
      const data = await res.json();
      cachedUserPaths = data.learningPath || [];
      renderDAGCards(cachedUserPaths);
    }
  } catch (err) {
    console.error("Error loading user path:", err);
  }
}

function renderDAGCards(userPaths) {
  const container = document.getElementById("dagNodesContainer");
  if (!container) return;
  container.innerHTML = "";

  const pathMap = {};
  userPaths.forEach(p => { pathMap[p.skillId] = p; });

  const filteredSkills = selectedCategory === "ALL"
    ? curriculumSkills
    : curriculumSkills.filter(s => s.category === selectedCategory);

  filteredSkills.forEach(skill => {
    const lp = pathMap[skill.skillId];
    const status = lp?.status || "not_started";
    const version = lp?.version || 0;
    const prereq = skill.prerequisiteId ? `Prereq: ${skill.prerequisiteId}` : "Root Skill (No Prereq)";

    const card = document.createElement("div");
    card.className = `dag-node-card ${status}`;
    card.innerHTML = `
      <div class="dag-node-header">
        <span class="dag-skill-code">${skill.skillId}</span>
        <span class="status-chip ${status}">${status.replace('_', ' ')}</span>
      </div>
      <div>
        <div class="dag-skill-title">${skill.skillName}</div>
        <div class="dag-skill-cat">${skill.category}</div>
      </div>
      <div class="dag-node-footer">
        <span class="prereq-pill">${prereq}</span>
        <span class="ver-pill">v${version}</span>
      </div>
    `;
    container.appendChild(card);
  });
}

function filterCurriculum(catName) {
  selectedCategory = catName;
  document.getElementById("currTabAll").classList.toggle("active", catName === "ALL");
  document.getElementById("currTabMath").classList.toggle("active", catName === "Mathematics");
  document.getElementById("currTabCS").classList.toggle("active", catName === "Computer Science");
  document.getElementById("currTabAI").classList.toggle("active", catName === "AI & Data Science");
  renderDAGCards(cachedUserPaths);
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
        spawnToast("? Idempotent Duplicate: Event recognized without state mutation.", "purple");
      } else {
        spawnToast(`? Event Accepted: Skill marked '${data.effectiveStatus}'`, "emerald");
      }
    } else if (res.status === 409) {
      spawnToast(`?? Conflict Resolved: ${data.resolution || 'Arbitrated'}`, "amber");
    } else {
      spawnToast(`? Error: ${data.message || 'Processing failed'}`, "red");
    }

    await loadUserData();
    await fetchAuditLogs();
    await refreshStats();
  } catch (err) {
    spawnToast(`Network Exception: ${err.message}`, "red");
  }
}

async function runScenario(scenarioKey) {
  const events = SCENARIOS[scenarioKey];
  if (!events) return;

  spawnToast(`?? Running Scenario: ${scenarioKey.toUpperCase().replace('_', ' ')} (${events.length} events)...`, "cyan");
  for (const ev of events) {
    const payload = {
      ...ev,
      userId: currentLearner,
      timestamp: new Date().toISOString()
    };
    await submitLearningEvent(payload);
    await new Promise(r => setTimeout(r, 140));
  }
}

async function fetchAuditLogs() {
  try {
    const res = await fetch("/audit-logs?limit=40");
    if (res.ok) {
      cachedAuditLogs = await res.json();
      renderAuditLogs();
    }
  } catch (err) {
    console.error("Error fetching audits:", err);
  }
}

function renderAuditLogs() {
  const list = document.getElementById("auditList");
  if (!list) return;

  const filtered = activeLogFilter === "CONFLICTS"
    ? cachedAuditLogs.filter(l => l.decisionType === "CONFLICT_RESOLVED")
    : cachedAuditLogs;

  if (!filtered.length) {
    list.innerHTML = `<div style="text-align: center; padding: 40px; color: var(--text-dim); font-size: 12px;">No audit records matching active filter.</div>`;
    return;
  }

  list.innerHTML = filtered.map(l => {
    const isConflict = l.decisionType === "CONFLICT_RESOLVED";
    const time = l.timestamp ? new Date(l.timestamp).toLocaleTimeString() : "";
    const bStatus = l.beforeState?.status || "not_started";
    const aStatus = l.afterState?.status || "none";
    const aVer = l.afterState?.version ? `(v${l.afterState.version})` : "";

    return `
      <div class="audit-item-card ${isConflict ? 'conflict' : ''}">
        <div class="audit-top-bar">
          <span class="decision-badge ${l.decisionType}">${l.decisionType}</span>
          <span class="audit-meta-text">Learner: <strong>${l.userId}</strong> | Skill: <strong style="color: #c084fc;">${l.skillId}</strong> | ${time}</span>
        </div>
        <div class="audit-rule-text">${l.resolutionRule}</div>
        <div class="audit-state-diff">
          <span>Before: <strong style="color: #fff;">${bStatus}</strong></span>
          <span>?</span>
          <span>After: <strong style="color: #38bdf8;">${aStatus}</strong> ${aVer}</span>
        </div>
      </div>
    `;
  }).join("");
}

function setLogFilter(filterType) {
  activeLogFilter = filterType;
  document.getElementById("tabAll").classList.toggle("active", filterType === "ALL");
  document.getElementById("tabConflicts").classList.toggle("active", filterType === "CONFLICTS");
  renderAuditLogs();
}

async function refreshStats() {
  try {
    const res = await fetch("/stats");
    if (res.ok) {
      const stats = await res.json();
      const stL = document.getElementById("statLearners");
      const stC = document.getElementById("statConflicts");
      const stA = document.getElementById("statAudits");
      if (stL) stL.innerText = stats.users;
      if (stC) stC.innerText = stats.conflicts;
      if (stA) stA.innerText = stats.audits;
    }
  } catch (err) {
    console.error("Error refreshing stats:", err);
  }
}

async function triggerReplay() {
  try {
    const res = await fetch("/replay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: currentLearner })
    });
    const data = await res.json();
    spawnToast(`? Replayed ${data.replayedCount} events deterministically for ${data.user}!`, "cyan");
    await loadUserData();
    await fetchAuditLogs();
    await refreshStats();
  } catch (err) {
    spawnToast(`Replay error: ${err.message}`, "red");
  }
}

async function handleChatSend() {
  const input = document.getElementById("chatInput");
  const msg = input.value.trim();
  if (!msg) return;

  const thread = document.getElementById("chatThread");
  thread.innerHTML += `
    <div class="chat-bubble-row user">
      <div class="chat-avatar user"><i class="fa-solid fa-user"></i></div>
      <div class="chat-bubble user">${msg}</div>
    </div>
  `;
  input.value = "";
  thread.scrollTop = thread.scrollHeight;

  const skill = document.getElementById("fSkill").value;
  try {
    const res = await fetch("/simulate/chatbot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: currentLearner,
        message: msg,
        targetSkillId: skill
      })
    });
    const data = await res.json();
    thread.innerHTML += `
      <div class="chat-bubble-row bot">
        <div class="chat-avatar bot"><i class="fa-solid fa-robot"></i></div>
        <div class="chat-bubble bot">${data.chatbotReply}</div>
      </div>
    `;
    thread.scrollTop = thread.scrollHeight;

    await loadUserData();
    await fetchAuditLogs();
    await refreshStats();
  } catch (err) {
    thread.innerHTML += `
      <div class="chat-bubble-row bot">
        <div class="chat-avatar bot"><i class="fa-solid fa-triangle-exclamation"></i></div>
        <div class="chat-bubble bot">Reconciliation Engine connection error.</div>
      </div>
    `;
  }
}

function spawnToast(msg, type="cyan") {
  const container = document.getElementById("toastContainer");
  if (!container) return;
  const toast = document.createElement("div");
  toast.className = "toast-item";
  
  let icon = '<i class="fa-solid fa-circle-info text-cyan"></i>';
  if (type === "emerald") icon = '<i class="fa-solid fa-circle-check text-emerald"></i>';
  if (type === "amber") icon = '<i class="fa-solid fa-triangle-exclamation text-amber"></i>';
  if (type === "red") icon = '<i class="fa-solid fa-circle-xmark text-red"></i>';
  if (type === "purple") icon = '<i class="fa-solid fa-bolt text-purple"></i>';

  toast.innerHTML = `${icon} <span>${msg}</span>`;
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
  if (modal) modal.style.display = "flex";
}

function closeGuideModal() {
  const modal = document.getElementById("guideModal");
  if (modal) modal.style.display = "none";
}

function showGuideTab(tabKey) {
  document.getElementById("guideSectionAbout").style.display = tabKey === 'about' ? 'block' : 'none';
  document.getElementById("guideSectionHowTo").style.display = tabKey === 'howTo' ? 'block' : 'none';
  document.getElementById("guideSectionRules").style.display = tabKey === 'rules' ? 'block' : 'none';

  document.getElementById("gTabAbout").classList.toggle("active", tabKey === 'about');
  document.getElementById("gTabHowTo").classList.toggle("active", tabKey === 'howTo');
  document.getElementById("gTabRules").classList.toggle("active", tabKey === 'rules');
}
