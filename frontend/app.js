const API_BASE = "http://127.0.0.1:8000";

let dashboardData = {
  kpis: { progress_pct: 0, done: 0, pending: 0, hours_logged: 0, hours_target: 6 },
  tasks: [],
  exams: [],
  habits: [],
  notes: "",
};
let activeView = "dashboard";

const MCQ_BANK = [
  {
    q: "Which rule predicts regioselectivity in HX addition to unsymmetrical alkenes?",
    options: ["Zaitsev's rule", "Markovnikov's rule", "Hückel's rule"],
    answer: 1,
  },
  {
    q: "In ACID transactions, what guarantees committed changes survive crashes?",
    options: ["Atomicity", "Isolation", "Durability"],
    answer: 2,
  },
];

function showBanner(msg) {
  const el = document.getElementById("status-banner");
  el.textContent = msg;
  el.classList.remove("hidden");
}

function clearBanner() {
  document.getElementById("status-banner").classList.add("hidden");
}

function formatCountdown(targetIso) {
  const diff = Math.max(0, new Date(targetIso).getTime() - Date.now());
  const d = Math.floor(diff / 86400000);
  const h = Math.floor((diff % 86400000) / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  return `${String(d).padStart(2, "0")}d ${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
}

async function fetchDashboard() {
  try {
    const res = await fetch(`${API_BASE}/dashboard`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    dashboardData = await res.json();
    clearBanner();
    renderAll();
  } catch (err) {
    showBanner(`Cannot reach FastAPI at ${API_BASE}. Start uvicorn first (${err.message}).`);
  }
}

function renderKpisAndTimers() {
  const { kpis, exams } = dashboardData;
  document.getElementById("kpi-progress").textContent = `${kpis.progress_pct}%`;
  document.getElementById("kpi-progress-bar").style.width = `${kpis.progress_pct}%`;
  document.getElementById("kpi-done").textContent = kpis.done;
  document.getElementById("kpi-pending").textContent = kpis.pending;
  document.getElementById("kpi-hours").textContent = Number(kpis.hours_logged).toFixed(1);
  document.getElementById("kpi-target").textContent = Number(kpis.hours_target).toFixed(1);

  if (exams.length) {
    document.getElementById("next-exam-name").textContent = exams[0].title;
    document.getElementById("next-exam-countdown").textContent = formatCountdown(exams[0].exam_date);
  } else {
    document.getElementById("next-exam-name").textContent = "No exams scheduled";
    document.getElementById("next-exam-countdown").textContent = "--d --h --m --s";
  }

  const examMarkup = exams
    .map((e) => {
      const label = new Date(e.exam_date).toLocaleDateString(undefined, { month: "short", day: "numeric" });
      return `
        <div class="exam-row">
          <div>
            <div class="task-title">${e.title}</div>
            <div class="task-meta">${label}</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px">
            <span class="exam-timer">${formatCountdown(e.exam_date)}</span>
            <button class="icon-btn" onclick="deleteExam(${e.id})" title="Delete">✕</button>
          </div>
        </div>`;
    })
    .join("");

  document.getElementById("upcoming-exams-list").innerHTML = examMarkup || `<p class="task-meta">No upcoming exams.</p>`;
  document.getElementById("calendar-exams-list").innerHTML = examMarkup || `<p class="task-meta">No upcoming exams.</p>`;
}

function renderAll() {
  renderKpisAndTimers();

  document.getElementById("study-plan-list").innerHTML = dashboardData.tasks
    .map(
      (t) => `
      <div class="task-row">
        <div class="task-left">
          <input type="checkbox" ${t.done ? "checked" : ""} onchange="toggleTask(${t.id}, ${!t.done})" />
          <div>
            <div class="task-title">${t.title}</div>
            <div class="task-meta">${t.subject} · ${t.time} · ${t.hours}h</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px">
          <span class="badge ${t.done ? "done" : "pending"}">${t.done ? "Done" : "Pending"}</span>
          <button class="icon-btn" onclick="deleteTask(${t.id})" title="Delete">✕</button>
        </div>
      </div>`
    )
    .join("");

  document.getElementById("habits-list").innerHTML = dashboardData.habits
    .map(
      (h) => `
      <div class="habit-row">
        <span>${h.name}</span>
        <input type="checkbox" ${h.done ? "checked" : ""} onchange="toggleHabit(${h.id}, ${!h.done})" />
      </div>`
    )
    .join("");

  document.getElementById("journal-notes").value = dashboardData.notes || "";
  renderMcq();
  renderGenericView();
}

function renderMcq() {
  const el = document.getElementById("mcq-container");
  el.innerHTML = MCQ_BANK.map(
    (item, idx) => `
      <div class="task-row" style="flex-direction:column;align-items:flex-start;margin-bottom:10px">
        <div class="task-title">${idx + 1}. ${item.q}</div>
        <div class="topbar-actions" style="margin-top:8px">
          ${item.options
            .map(
              (opt, oIdx) =>
                `<button class="btn-secondary" onclick="checkMcq(${idx}, ${oIdx}, this)">${opt}</button>`
            )
            .join("")}
        </div>
      </div>`
  ).join("");
}

window.checkMcq = async (qIdx, choice, btn) => {
  const correct = MCQ_BANK[qIdx].answer === choice;
  btn.textContent = correct ? `${btn.textContent} ✓` : `${btn.textContent} ✕`;
  if (correct) {
    await logStudyHours(0.5);
  }
};

function renderGenericView() {
  if (activeView === "dashboard" || activeView === "calendar" || activeView === "notes" || activeView === "mcq") return;
  const titleEl = document.getElementById("generic-title");
  const bodyEl = document.getElementById("generic-body");
  titleEl.textContent = activeView.replace("-", " ").toUpperCase();

  if (activeView === "subjects" || activeView === "report") {
    const grouped = {};
    dashboardData.tasks.forEach((t) => {
      grouped[t.subject] = grouped[t.subject] || { total: 0, done: 0, hours: 0 };
      grouped[t.subject].total += 1;
      grouped[t.subject].hours += Number(t.hours || 0);
      if (t.done) grouped[t.subject].done += 1;
    });
    bodyEl.innerHTML = Object.entries(grouped)
      .map(
        ([subj, g]) =>
          `<div class="task-row"><strong>${subj}</strong><span class="task-meta">${g.done}/${g.total} tasks · ${g.hours.toFixed(1)}h</span></div>`
      )
      .join("");
  } else {
    bodyEl.innerHTML = dashboardData.tasks
      .map((t) => `<div class="task-row"><span>${t.time} — <strong>${t.title}</strong> (${t.subject})</span><span class="badge ${t.done ? "done" : "pending"}">${t.done ? "Done" : "Pending"}</span></div>`)
      .join("");
  }
}

function switchView(viewName) {
  activeView = viewName;
  document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === viewName));
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  const target = document.getElementById(`view-${viewName}`);
  if (target) {
    target.classList.add("active");
  } else {
    document.getElementById("view-generic").classList.add("active");
    renderGenericView();
  }
}

window.toggleTask = async (id, done) => {
  await fetch(`${API_BASE}/tasks/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ done }),
  });
  fetchDashboard();
};

window.deleteTask = async (id) => {
  await fetch(`${API_BASE}/tasks/${id}`, { method: "DELETE" });
  fetchDashboard();
};

window.deleteExam = async (id) => {
  await fetch(`${API_BASE}/exams/${id}`, { method: "DELETE" });
  fetchDashboard();
};

window.toggleHabit = async (id, done) => {
  await fetch(`${API_BASE}/habits/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ done }),
  });
  fetchDashboard();
};

async function logStudyHours(delta) {
  const nextVal = Number((dashboardData.kpis.hours_logged + delta).toFixed(1));
  await fetch(`${API_BASE}/meta`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ hours_logged: nextVal }),
  });
  fetchDashboard();
}

document.getElementById("log-half-hour").addEventListener("click", () => logStudyHours(0.5));
document.getElementById("nav-list").addEventListener("click", (e) => {
  const btn = e.target.closest(".nav-item");
  if (btn) switchView(btn.dataset.view);
});
document.querySelectorAll("[data-jump-view]").forEach((el) => {
  el.addEventListener("click", () => switchView(el.dataset.jumpView));
});

const modal = document.getElementById("task-modal");
document.getElementById("open-task-modal").addEventListener("click", () => modal.classList.remove("hidden"));
document.getElementById("close-task-modal").addEventListener("click", () => modal.classList.add("hidden"));

document.getElementById("task-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  await fetch(`${API_BASE}/tasks`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: document.getElementById("task-title").value.trim(),
      subject: document.getElementById("task-subject").value.trim(),
      time: document.getElementById("task-time").value.trim(),
      hours: Number(document.getElementById("task-hours").value || 1),
    }),
  });
  e.target.reset();
  modal.classList.add("hidden");
  fetchDashboard();
});

document.getElementById("exam-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  await fetch(`${API_BASE}/exams`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: document.getElementById("exam-title").value.trim(),
      exam_date: document.getElementById("exam-date").value,
    }),
  });
  e.target.reset();
  fetchDashboard();
});

document.getElementById("save-notes").addEventListener("click", async () => {
  await fetch(`${API_BASE}/meta`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ notes: document.getElementById("journal-notes").value }),
  });
  document.getElementById("notes-status").textContent = "Saved to SQLite";
  fetchDashboard();
});

document.getElementById("today-date").textContent = new Date()
  .toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })
  .toUpperCase();

fetchDashboard();
setInterval(renderKpisAndTimers, 1000);