const EMPLOYEE_FORM_STORAGE_KEY = "employeeFormData";
const FEEDBACK_FORM_STORAGE_KEY = "employeeFeedbackData";
const DEFAULT_EMPLOYEE_DATA = {
  employeeName: "Roshan Varghese",
  department: "Engineering",
  baseSalary: 50000,
  focusScore: 88,
  projectsCompleted: 5,
  tasksCompleted: 22,
  attendance: 96,
  overtimeHours: 10
};
const DEFAULT_FEEDBACK_DATA = {
  personalProblems: "",
  healthIssues: "",
  jobRoleChangeNeeded: "No",
  promotionStatus: "Not Requested",
  jobRoleDetails: "",
  promotionDetails: ""
};

document.addEventListener("DOMContentLoaded", async () => {
  setupNavigationViews();
  await initializeEmployeeDataUI();
  await initializeFeedbackUI();
  await refreshLeaderboard();

  const calendarBtn = document.getElementById("calendarBtn");
  if (calendarBtn) {
    calendarBtn.addEventListener("click", openAttendanceCalendar);
  }

  const closeCalendarBtn = document.getElementById("closeCalendarBtn");
  if (closeCalendarBtn) {
    closeCalendarBtn.addEventListener("click", closeAttendanceCalendar);
  }

  const calendarOverlay = document.getElementById("attendanceCalendarOverlay");
  if (calendarOverlay) {
    calendarOverlay.addEventListener("click", (event) => {
      if (event.target === calendarOverlay) {
        closeAttendanceCalendar();
      }
    });
  }

  const myEmployeeBtn = document.getElementById("myEmployeeBtn");
  if (myEmployeeBtn) {
    myEmployeeBtn.addEventListener("click", handleMyEmployeeClick);
  }

  const leaderboardBtn = document.getElementById("leaderboardBtn");
  if (leaderboardBtn) {
    leaderboardBtn.addEventListener("click", handleLeaderboardClick);
  }

  const closeBtn = document.getElementById("closePayslipBtn");
  if (closeBtn) {
    closeBtn.addEventListener("click", () => {
      const overlay = document.getElementById("paySlipOverlay");
      if (overlay) overlay.style.display = "none";
    });
  }

  setInterval(() => {
    refreshLeaderboard().catch(() => {
      // Ignore periodic refresh failures.
    });
  }, 3000);
});

function setupNavigationViews() {
  const navItems = Array.from(document.querySelectorAll(".nav-item[data-view]"));
  const views = Array.from(document.querySelectorAll(".portal-view"));

  if (!navItems.length || !views.length) {
    return;
  }

  const showView = (viewId) => {
    navItems.forEach((item) => {
      item.classList.toggle("active", item.dataset.view === viewId);
    });

    views.forEach((view) => {
      view.classList.toggle("active-view", view.id === viewId);
    });

    if (viewId === "formsView") {
      const formData = readEmployeeFormDataFromInputs();
      if (formData) {
        renderEmployeeAnalysis(formData);
      }
    }
  };

  navItems.forEach((item) => {
    item.addEventListener("click", () => {
      showView(item.dataset.view || "dashboardView");
    });
  });
}

async function initializeEmployeeDataUI() {
  const stored = await getStoredEmployeeData();
  const data = sanitizeEmployeeData(stored || DEFAULT_EMPLOYEE_DATA);
  const saveBtn = document.getElementById("saveEmployeeFormBtn");
  const resetBtn = document.getElementById("resetEmployeeFormBtn");

  populateEmployeeForm(data);
  updateIdentityLabels(data.employeeName);
  renderEmployeeAnalysis(data);

  saveBtn?.addEventListener("click", async () => {
    const latest = readEmployeeFormDataFromInputs();
    if (!latest) {
      setEmployeeFormMessage("Please fill all required employee fields.", "warn");
      return;
    }

    await saveEmployeeData(latest);
    updateIdentityLabels(latest.employeeName);
    renderEmployeeAnalysis(latest);
    setEmployeeFormMessage("Employee form saved. Analysis updated.", "ok");
  });

  resetBtn?.addEventListener("click", async () => {
    const fresh = sanitizeEmployeeData(DEFAULT_EMPLOYEE_DATA);
    populateEmployeeForm(fresh);
    await saveEmployeeData(fresh);
    updateIdentityLabels(fresh.employeeName);
    renderEmployeeAnalysis(fresh);
    setEmployeeFormMessage("Employee form reset to default values.", "ok");
  });
}

async function initializeFeedbackUI() {
  const stored = await getStoredFeedbackData();
  const data = sanitizeFeedbackData(stored || DEFAULT_FEEDBACK_DATA);
  const saveBtn = document.getElementById("saveFeedbackBtn");
  const clearBtn = document.getElementById("clearFeedbackBtn");

  populateFeedbackForm(data);

  saveBtn?.addEventListener("click", async () => {
    const latest = readFeedbackFormDataFromInputs();
    await saveFeedbackData(latest);
    setFeedbackMessage("Feedback submitted successfully. HR can review this update.", "ok");
  });

  clearBtn?.addEventListener("click", async () => {
    populateFeedbackForm(DEFAULT_FEEDBACK_DATA);
    await saveFeedbackData(DEFAULT_FEEDBACK_DATA);
    setFeedbackMessage("Feedback form cleared.", "ok");
  });
}

function populateEmployeeForm(data) {
  setInputValue("employeeNameInput", data.employeeName);
  setInputValue("departmentInput", data.department);
  setInputValue("baseSalaryInput", data.baseSalary);
  setInputValue("focusScoreInput", data.focusScore);
  setInputValue("projectsInput", data.projectsCompleted);
  setInputValue("tasksInput", data.tasksCompleted);
  setInputValue("attendanceInput", data.attendance);
  setInputValue("overtimeInput", data.overtimeHours);
}

function readEmployeeFormDataFromInputs() {
  const employeeName = String(getInputValue("employeeNameInput") || "").trim();
  if (!employeeName) {
    return null;
  }

  return sanitizeEmployeeData({
    employeeName,
    department: String(getInputValue("departmentInput") || "Engineering"),
    baseSalary: Number(getInputValue("baseSalaryInput")),
    focusScore: Number(getInputValue("focusScoreInput")),
    projectsCompleted: Number(getInputValue("projectsInput")),
    tasksCompleted: Number(getInputValue("tasksInput")),
    attendance: Number(getInputValue("attendanceInput")),
    overtimeHours: Number(getInputValue("overtimeInput"))
  });
}

function populateFeedbackForm(data) {
  setInputValue("personalProblemsInput", data.personalProblems);
  setInputValue("healthIssuesInput", data.healthIssues);
  setInputValue("jobRoleChangeSelect", data.jobRoleChangeNeeded);
  setInputValue("promotionStatusSelect", data.promotionStatus);
  setInputValue("jobRoleDetailsInput", data.jobRoleDetails);
  setInputValue("promotionDetailsInput", data.promotionDetails);
}

function readFeedbackFormDataFromInputs() {
  return sanitizeFeedbackData({
    personalProblems: getInputValue("personalProblemsInput"),
    healthIssues: getInputValue("healthIssuesInput"),
    jobRoleChangeNeeded: getInputValue("jobRoleChangeSelect"),
    promotionStatus: getInputValue("promotionStatusSelect"),
    jobRoleDetails: getInputValue("jobRoleDetailsInput"),
    promotionDetails: getInputValue("promotionDetailsInput")
  });
}

function sanitizeFeedbackData(input) {
  const source = input || DEFAULT_FEEDBACK_DATA;
  const cleanText = (value, max) => String(value || "").trim().slice(0, max);
  const roleChange = String(source.jobRoleChangeNeeded || "No") === "Yes" ? "Yes" : "No";
  const promotionAllowed = ["Not Requested", "Requested", "In Review"];
  const promotionStatus = promotionAllowed.includes(String(source.promotionStatus))
    ? String(source.promotionStatus)
    : "Not Requested";

  return {
    personalProblems: cleanText(source.personalProblems, 800),
    healthIssues: cleanText(source.healthIssues, 800),
    jobRoleChangeNeeded: roleChange,
    promotionStatus,
    jobRoleDetails: cleanText(source.jobRoleDetails, 800),
    promotionDetails: cleanText(source.promotionDetails, 800)
  };
}

function sanitizeEmployeeData(input) {
  const source = input || DEFAULT_EMPLOYEE_DATA;
  const sanitizeNumber = (value, fallback, min, max) => {
    const n = Number.isFinite(Number(value)) ? Number(value) : fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };

  return {
    employeeName: String(source.employeeName || DEFAULT_EMPLOYEE_DATA.employeeName).slice(0, 60),
    department: String(source.department || DEFAULT_EMPLOYEE_DATA.department),
    baseSalary: sanitizeNumber(source.baseSalary, DEFAULT_EMPLOYEE_DATA.baseSalary, 10000, 1000000),
    focusScore: sanitizeNumber(source.focusScore, DEFAULT_EMPLOYEE_DATA.focusScore, 0, 100),
    projectsCompleted: sanitizeNumber(source.projectsCompleted, DEFAULT_EMPLOYEE_DATA.projectsCompleted, 0, 20),
    tasksCompleted: sanitizeNumber(source.tasksCompleted, DEFAULT_EMPLOYEE_DATA.tasksCompleted, 0, 50),
    attendance: sanitizeNumber(source.attendance, DEFAULT_EMPLOYEE_DATA.attendance, 0, 100),
    overtimeHours: sanitizeNumber(source.overtimeHours, DEFAULT_EMPLOYEE_DATA.overtimeHours, 0, 100)
  };
}

function updateIdentityLabels(employeeName) {
  const cleanName = String(employeeName || "Employee").trim() || "Employee";
  const navUserName = document.getElementById("navUserName");
  const dashboardWelcome = document.getElementById("dashboardWelcomeText");

  if (navUserName) {
    navUserName.textContent = `${cleanName} >`;
  }

  if (dashboardWelcome) {
    dashboardWelcome.textContent = `Welcome back, ${cleanName}`;
  }
}

function renderEmployeeAnalysis(data) {
  const analysis = buildEmployeeAnalysis(data);
  renderEmployeeInsightCards(analysis);
  renderEmployeeRecommendations(analysis);
  renderEmployeeBarGraph(analysis);
  renderEmployeeTrendGraph(analysis);
}

function buildEmployeeAnalysis(data) {
  const clamp = (value, min, max) => Math.max(min, Math.min(max, Math.round(value)));
  const productivity = clamp(
    (data.tasksCompleted / 50) * 35 +
      (data.projectsCompleted / 20) * 25 +
      (data.focusScore / 100) * 25 +
      (data.attendance / 100) * 15,
    0,
    100
  );
  const reliability = clamp(data.attendance * 0.7 + data.focusScore * 0.3, 0, 100);
  const workloadBalance = clamp(100 - Math.max(0, (data.overtimeHours - 12) * 4), 0, 100);
  const growthScore = clamp((data.projectsCompleted / 20) * 45 + (data.tasksCompleted / 50) * 35 + (data.attendance / 100) * 20, 0, 100);
  const projectedPayout = Math.max(0, data.baseSalary + (productivity - 60) * 120 + data.overtimeHours * 250);

  const trendSeed = productivity - 8 + (reliability - 70) / 8;
  const trendPoints = Array.from({ length: 6 }, (_item, index) => {
    const wave = index % 2 === 0 ? 3 : -2;
    return clamp(trendSeed + index * 2 + wave, 20, 100);
  });

  const riskBand = reliability < 60 || workloadBalance < 45 ? "High" : reliability < 78 ? "Moderate" : "Low";

  const bars = [
    { label: "Focus", value: data.focusScore, color: "#008cc9" },
    { label: "Attendance", value: data.attendance, color: "#1f9d55" },
    { label: "Productivity", value: productivity, color: "#f69322" },
    { label: "Reliability", value: reliability, color: "#7f8c8d" },
    { label: "Workload", value: workloadBalance, color: "#e67e22" },
    { label: "Growth", value: growthScore, color: "#16a085" }
  ];

  return {
    ...data,
    productivity,
    reliability,
    workloadBalance,
    growthScore,
    projectedPayout: Math.round(projectedPayout),
    riskBand,
    trendPoints,
    bars
  };
}

function renderEmployeeInsightCards(analysis) {
  const holder = document.getElementById("employeeInsightCards");
  if (!holder) {
    return;
  }

  holder.innerHTML = `
    <div class="insight-card">
      <div class="label">Department</div>
      <div class="value" style="font-size:18px;">${escapeHtml(analysis.department)}</div>
    </div>
    <div class="insight-card">
      <div class="label">Productivity Index</div>
      <div class="value">${analysis.productivity}%</div>
    </div>
    <div class="insight-card">
      <div class="label">Reliability</div>
      <div class="value">${analysis.reliability}%</div>
    </div>
    <div class="insight-card">
      <div class="label">Growth Potential</div>
      <div class="value">${analysis.growthScore}%</div>
    </div>
    <div class="insight-card">
      <div class="label">Risk Band</div>
      <div class="value" style="font-size:18px;">${analysis.riskBand}</div>
    </div>
    <div class="insight-card">
      <div class="label">Projected Monthly Payout</div>
      <div class="value" style="font-size:18px;">₹${analysis.projectedPayout.toLocaleString()}</div>
    </div>
  `;
}

function renderEmployeeRecommendations(analysis) {
  const list = document.getElementById("employeeRecommendationList");
  if (!list) {
    return;
  }

  const notes = [];
  if (analysis.focusScore < 70) {
    notes.push("Focus score is below 70. Reduce context switching and block distraction windows during deep work.");
  }
  if (analysis.attendance < 90) {
    notes.push("Attendance dropped below 90%. Plan leave calendars early to protect delivery commitments.");
  }
  if (analysis.overtimeHours > 20) {
    notes.push("Overtime is high. Redistribute task load to avoid fatigue and quality regressions.");
  }
  if (analysis.projectsCompleted < 3) {
    notes.push("Project completion is low this cycle. Break current initiatives into weekly measurable milestones.");
  }
  if (!notes.length) {
    notes.push("Performance is stable. Continue current rhythm and target one strategic upskilling milestone this month.");
  }

  notes.push(`Current risk band is ${analysis.riskBand}. Use this score with manager reviews for compensation planning.`);

  list.innerHTML = notes.map((note) => `<li>${escapeHtml(note)}</li>`).join("");
}

function renderEmployeeBarGraph(analysis) {
  const canvas = document.getElementById("employeeBarGraph");
  if (!(canvas instanceof HTMLCanvasElement)) {
    return;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }

  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  const padding = { top: 20, right: 18, bottom: 36, left: 40 };
  const graphW = width - padding.left - padding.right;
  const graphH = height - padding.top - padding.bottom;

  ctx.strokeStyle = "#dfe5ea";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 5; i += 1) {
    const y = padding.top + (graphH / 5) * i;
    ctx.beginPath();
    ctx.moveTo(padding.left, y);
    ctx.lineTo(width - padding.right, y);
    ctx.stroke();
  }

  const barGap = 16;
  const totalGap = barGap * (analysis.bars.length - 1);
  const barWidth = (graphW - totalGap) / analysis.bars.length;

  analysis.bars.forEach((bar, index) => {
    const x = padding.left + index * (barWidth + barGap);
    const h = (bar.value / 100) * graphH;
    const y = padding.top + graphH - h;

    ctx.fillStyle = bar.color;
    ctx.fillRect(x, y, barWidth, h);

    ctx.fillStyle = "#2f3b45";
    ctx.font = "12px Open Sans";
    ctx.textAlign = "center";
    ctx.fillText(String(bar.value), x + barWidth / 2, y - 6);
    ctx.fillText(bar.label, x + barWidth / 2, height - 12);
  });
}

function renderEmployeeTrendGraph(analysis) {
  const canvas = document.getElementById("employeeTrendGraph");
  if (!(canvas instanceof HTMLCanvasElement)) {
    return;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }

  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  const padding = { top: 18, right: 20, bottom: 34, left: 42 };
  const graphW = width - padding.left - padding.right;
  const graphH = height - padding.top - padding.bottom;

  ctx.strokeStyle = "#dfe5ea";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 5; i += 1) {
    const y = padding.top + (graphH / 5) * i;
    ctx.beginPath();
    ctx.moveTo(padding.left, y);
    ctx.lineTo(width - padding.right, y);
    ctx.stroke();
  }

  const stepX = graphW / (analysis.trendPoints.length - 1);
  ctx.strokeStyle = "#008cc9";
  ctx.lineWidth = 3;
  ctx.beginPath();

  analysis.trendPoints.forEach((value, index) => {
    const x = padding.left + stepX * index;
    const y = padding.top + graphH - (value / 100) * graphH;
    if (index === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  });

  ctx.stroke();

  analysis.trendPoints.forEach((value, index) => {
    const x = padding.left + stepX * index;
    const y = padding.top + graphH - (value / 100) * graphH;

    ctx.fillStyle = "#008cc9";
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#2f3b45";
    ctx.font = "12px Open Sans";
    ctx.textAlign = "center";
    ctx.fillText(String(value), x, y - 8);
    ctx.fillText(`M${index + 1}`, x, height - 12);
  });
}

function setEmployeeFormMessage(text, tone) {
  const el = document.getElementById("formSaveMessage");
  if (!el) {
    return;
  }

  el.textContent = text;
  el.style.color = tone === "warn" ? "#c0392b" : "#27ae60";
}

function setFeedbackMessage(text, tone) {
  const el = document.getElementById("feedbackStatus");
  if (!el) {
    return;
  }

  el.textContent = text;
  el.style.color = tone === "warn" ? "#c0392b" : "#27ae60";
}

async function getStoredEmployeeData() {
  try {
    const data = await chrome.storage.local.get([EMPLOYEE_FORM_STORAGE_KEY]);
    return data?.[EMPLOYEE_FORM_STORAGE_KEY] || null;
  } catch (_error) {
    return null;
  }
}

async function getStoredFeedbackData() {
  try {
    const data = await chrome.storage.local.get([FEEDBACK_FORM_STORAGE_KEY]);
    return data?.[FEEDBACK_FORM_STORAGE_KEY] || null;
  } catch (_error) {
    return null;
  }
}

async function saveEmployeeData(data) {
  try {
    await chrome.storage.local.set({ [EMPLOYEE_FORM_STORAGE_KEY]: sanitizeEmployeeData(data) });
  } catch (_error) {
    // Ignore storage write errors and keep UI state in-memory.
  }
}

async function saveFeedbackData(data) {
  try {
    await chrome.storage.local.set({ [FEEDBACK_FORM_STORAGE_KEY]: sanitizeFeedbackData(data) });
  } catch (_error) {
    // Ignore storage write errors and keep UI state in-memory.
  }
}

function setInputValue(id, value) {
  const input = document.getElementById(id);
  if (input) {
    input.value = String(value ?? "");
  }
}

function getInputValue(id) {
  const input = document.getElementById(id);
  return input ? input.value : "";
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function openAttendanceCalendar() {
  const overlay = document.getElementById("attendanceCalendarOverlay");
  if (!overlay) {
    return;
  }

  const employeeData = sanitizeEmployeeData((await getStoredEmployeeData()) || DEFAULT_EMPLOYEE_DATA);
  const monthInfo = resolveCalendarMonth();
  renderAttendanceCalendar(monthInfo.year, monthInfo.monthIndex, employeeData.attendance);
  overlay.style.display = "flex";
}

function closeAttendanceCalendar() {
  const overlay = document.getElementById("attendanceCalendarOverlay");
  if (overlay) {
    overlay.style.display = "none";
  }
}

function resolveCalendarMonth() {
  const monthKeyEl = document.getElementById("monthKey");
  const value = String(monthKeyEl?.textContent || "").trim();
  const match = /^(\d{4})-(\d{2})$/.exec(value);

  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (Number.isFinite(year) && Number.isFinite(month) && month >= 1 && month <= 12) {
      return { year, monthIndex: month - 1 };
    }
  }

  const now = new Date();
  return { year: now.getFullYear(), monthIndex: now.getMonth() };
}

function renderAttendanceCalendar(year, monthIndex, attendancePercent) {
  const title = document.getElementById("attendanceCalendarTitle");
  const grid = document.getElementById("attendanceCalendarGrid");
  const summary = document.getElementById("attendanceCalendarSummary");

  if (!title || !grid || !summary) {
    return;
  }

  const monthDate = new Date(year, monthIndex, 1);
  const monthName = monthDate.toLocaleString("en-US", { month: "long" });
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const firstWeekday = monthDate.getDay();
  const presentTarget = Math.round((Math.max(0, Math.min(100, attendancePercent)) / 100) * daysInMonth);
  const absentTarget = Math.max(0, daysInMonth - presentTarget);

  const absentDays = buildAbsentDaySet(daysInMonth, absentTarget, year, monthIndex);

  title.textContent = `Attendance Calendar - ${monthName} ${year}`;
  grid.innerHTML = "";

  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  weekdays.forEach((day) => {
    const weekdayEl = document.createElement("div");
    weekdayEl.className = "calendar-weekday";
    weekdayEl.textContent = day;
    grid.appendChild(weekdayEl);
  });

  for (let i = 0; i < firstWeekday; i += 1) {
    const empty = document.createElement("div");
    empty.className = "calendar-day outside";
    empty.textContent = "";
    grid.appendChild(empty);
  }

  let presentCount = 0;
  let absentCount = 0;

  for (let day = 1; day <= daysInMonth; day += 1) {
    const cell = document.createElement("div");
    const isAbsent = absentDays.has(day);
    cell.className = `calendar-day ${isAbsent ? "absent" : "present"}`;
    cell.textContent = String(day);
    grid.appendChild(cell);

    if (isAbsent) {
      absentCount += 1;
    } else {
      presentCount += 1;
    }
  }

  const usedCells = firstWeekday + daysInMonth;
  const trailing = usedCells % 7 === 0 ? 0 : 7 - (usedCells % 7);
  for (let i = 0; i < trailing; i += 1) {
    const empty = document.createElement("div");
    empty.className = "calendar-day outside";
    empty.textContent = "";
    grid.appendChild(empty);
  }

  summary.textContent = `Present days: ${presentCount} | Absent days: ${absentCount} | Attendance: ${Math.round(attendancePercent)}%`;
}

function buildAbsentDaySet(daysInMonth, absentTarget, year, monthIndex) {
  const set = new Set();
  if (absentTarget <= 0 || daysInMonth <= 0) {
    return set;
  }

  const seed = Math.abs((year * 37 + (monthIndex + 1) * 17 + daysInMonth * 13) % 997);
  let cursor = (seed % daysInMonth) + 1;
  let step = ((seed % 5) + 2);

  while (set.size < absentTarget) {
    set.add(cursor);
    cursor += step;
    while (cursor > daysInMonth) {
      cursor -= daysInMonth;
    }

    if (set.has(cursor)) {
      step += 1;
      if (step > 7) {
        step = 2;
      }
    }
  }

  return set;
}

async function handleMyEmployeeClick() {
  const statusEl = document.getElementById("payslipMiniStatus");
  const overlay = document.getElementById("paySlipOverlay");
  const paySlipContent = document.getElementById("paySlipContent");
  const button = document.getElementById("myEmployeeBtn");

  if (button) {
    button.disabled = true;
    button.style.opacity = "0.65";
  }

  if (statusEl) {
    statusEl.textContent = "Checking...";
  }

  try {
    // Rely on getStatus which works reliably, instead of adjustEmployeeSalary which may timeout
    const status = await sendRuntimeMessage({ action: "getStatus" });
    if (!status) {
      if (statusEl) statusEl.textContent = "Failed. Retry.";
      return;
    }

    const employeeData = sanitizeEmployeeData((await getStoredEmployeeData()) || DEFAULT_EMPLOYEE_DATA);
    const score = status.focusScore ?? employeeData.focusScore ?? 0;
    const baseSalary = employeeData.baseSalary;
    const employeeName = escapeHtml(employeeData.employeeName);
    let adjustment = 0;
    let verdict = "Standard processing.";

    if (score > 90) {
      adjustment = 3000;
      verdict = "Great focus (> 90), extra incentive applied!";
    } else if (score < 50) {
      adjustment = -1000;
      verdict = "Low focus (< 50), decrement applied.";
    }

    const newSalary = baseSalary + adjustment;

    if (statusEl) {
      statusEl.textContent = "Ready";
    }

    if (overlay && paySlipContent) {
      overlay.style.display = "flex";
      paySlipContent.innerHTML = `
        <div style="display:flex; justify-content:space-between; margin-bottom:12px; font-size:14px; border-bottom:1px solid #eee; padding-bottom:8px;"><span>Employee:</span> <strong>${employeeName}</strong></div>
        <div style="display:flex; justify-content:space-between; margin-bottom:8px;"><span>Validation:</span> <strong>${verdict}</strong></div>
        <div style="display:flex; justify-content:space-between; margin-bottom:8px;"><span>Focus Score:</span> <strong>${score}</strong></div>
        <div style="display:flex; justify-content:space-between; margin-bottom:8px;"><span>Base Salary:</span> <strong>₹${baseSalary.toLocaleString()}</strong></div>
        <div style="display:flex; justify-content:space-between; margin-bottom:12px;"><span>Incentive / Adj:</span> <strong>${adjustment >= 0 ? "+" : ""}₹${adjustment.toLocaleString()}</strong></div>
        <div style="display:flex; justify-content:space-between; margin-bottom:8px; border-top:2px solid #ddd; padding-top:12px; font-size:15px;"><span>Net Salary:</span> <strong style="color:#008cc9;">₹${newSalary.toLocaleString()}</strong></div>
        <div style="display:flex; justify-content:space-between; margin-top:16px; font-size:11px; color:#888;"><span>Date Issued:</span> <span>${new Date().toLocaleString()}</span></div>
      `;
    }
  } catch (err) {
    if (statusEl) statusEl.textContent = "Failed. Retry.";
  } finally {
    if (button) {
      button.disabled = false;
      button.style.opacity = "1";
    }
  }
}

function handleLeaderboardClick() {
  setStatus("Leaderboard refreshed.", "ok");
  refreshLeaderboard().catch(() => {
    setStatus("Failed to refresh leaderboard.", "warn");
  });
}

async function refreshLeaderboard() {
  const status = await sendRuntimeMessage({ action: "getStatus" });
  if (!status) {
    setStatus("Could not load leaderboard data from background.", "warn");
    return;
  }

  const salaryScore = Number.isFinite(status.salaryScore) ? status.salaryScore : 100;
  const leaderboard = status.leaderboard || {};
  let entries = Array.isArray(leaderboard.entries) ? leaderboard.entries : [];
  
  if (entries.length <= 1) {
    entries = [
      ...entries,
      { id: "alex", name: "Alex Demo", score: 154 },
      { id: "mira", name: "Mira Smith", score: 142 },
      { id: "sarah", name: "Sarah J.", score: 135 },
      { id: "david", name: "David Kim", score: 128 },
      { id: "emily", name: "Emily R.", score: 110 },
      { id: "jason", name: "Jason D.", score: 95 },
      { id: "tom", name: "Thomas M.", score: 65 },
      { id: "lisa", name: "Lisa Wong", score: 58 },
      { id: "peter", name: "Peter P.", score: 45 }
    ];
  }

  document.getElementById("salaryScore").textContent = String(Math.round(salaryScore));
  document.getElementById("monthKey").textContent = String(leaderboard.monthKey || "----");
  document.getElementById("monthBonus").textContent = `+${Number.isFinite(leaderboard.topBonus) ? leaderboard.topBonus : 0}`;

  const employeeStatus = document.getElementById("employeeSalaryStatus");
  if (employeeStatus) {
    const empSalaryResp = await sendRuntimeMessage({ action: "getEmployeeSalary" });
    if (empSalaryResp && empSalaryResp.ok) {
      employeeStatus.textContent = `My Employee Salary: ₹${Number(empSalaryResp.employeeSalary).toLocaleString()}`;
    }
  }

  renderRows(entries);
  renderMonthResult(leaderboard.lastResult);
}

function renderRows(entries) {
  const topBody = document.getElementById("topLeaderboardBody");
  const redBody = document.getElementById("redLeaderboardBody");
  
  if (topBody) topBody.innerHTML = "";
  if (redBody) redBody.innerHTML = "";

  // Sort descending by score
  const sorted = [...entries].sort((a, b) => b.score - a.score);
  
  let topCount = sorted.length;
  let redList = [];
  
  if (sorted.length > 5) {
    topCount = sorted.length - 3;
    redList = sorted.slice(topCount);
  } else {
    redList = sorted.filter(e => e.score < 80);
    topCount = sorted.length - redList.length;
  }
  
  const topList = sorted.slice(0, topCount);

  const buildRow = (entry, index, isTop) => {
    const tr = document.createElement("tr");

    // Rank
    const rankTd = document.createElement("td");
    const rankNum = isTop ? index + 1 : topCount + index + 1;
    rankTd.innerHTML = `<strong>#${rankNum}</strong>`;
    tr.appendChild(rankTd);

    // Name
    const nameTd = document.createElement("td");
    nameTd.textContent = entry.name || "Unknown";
    if (entry.id === "you") {
      nameTd.innerHTML += ` <span class="pill ${isTop ? 'pill-orange' : 'pill-red'}" style="font-size:9px; padding:2px 6px; margin-left:6px;">You</span>`;
      if (!isTop) tr.style.backgroundColor = "#fff0f0";
    }
    tr.appendChild(nameTd);

    // Score
    const scoreTd = document.createElement("td");
    scoreTd.textContent = Math.round(Number.isFinite(entry.score) ? entry.score : 0);
    tr.appendChild(scoreTd);

    // Status
    const statusTd = document.createElement("td");
    if (isTop) {
      statusTd.innerHTML = `<span class="pill pill-orange">Awaiting Approval</span>`;
    } else {
      statusTd.innerHTML = `<span class="pill pill-red">Red List</span>`;
    }
    tr.appendChild(statusTd);

    // Progress
    const progressTd = document.createElement("td");
    progressTd.className = "progress-text";
    if (isTop) {
      progressTd.innerHTML = `Review awaiting approval by <span class="text-green">${entry.name || "Manager"}</span>`;
    } else {
      progressTd.innerHTML = `Review failing for <span class="text-red">${entry.name || "User"}</span>`;
    }
    tr.appendChild(progressTd);

    return tr;
  };

  // Render Top
  topList.forEach((entry, index) => {
    if (topBody) topBody.appendChild(buildRow(entry, index, true));
  });

  // Render Red List
  redList.forEach((entry, index) => {
    if (redBody) redBody.appendChild(buildRow(entry, index, false));
  });

  // Handle empty states safely
  if (redList.length === 0 && redBody) {
    redBody.innerHTML = `<tr><td colspan="5" style="text-align:center; color: var(--text-muted); font-size: 13px;">No one in the red zone! 🎉</td></tr>`;
  }
  if (topList.length === 0 && topBody) {
    topBody.innerHTML = `<tr><td colspan="5" style="text-align:center; color: var(--text-muted); font-size: 13px;">No data yet.</td></tr>`;
  }
}

function renderMonthResult(lastResult) {
  if (!lastResult) {
    setStatus("No previous month settlement yet.", "");
    return;
  }

  const winnerName = String(lastResult.winnerName || "Unknown");
  if (lastResult.bonusApplied) {
    setStatus(`Last month winner: ${winnerName}. You received +${lastResult.bonusValue} salary score.`, "ok");
    return;
  }

  setStatus(`Last month winner: ${winnerName}. Keep pushing for rank #1 this month.`, "");
}

function setStatus(text, tone) {
  const el = document.getElementById("monthResult");
  el.textContent = text;
  el.classList.remove("ok", "warn");
  if (tone) {
    el.classList.add(tone);
  }
}

function sendRuntimeMessage(payload) {
  return new Promise((resolve) => {
    try {
      if (!chrome?.runtime?.id) {
        resolve(null);
        return;
      }

      chrome.runtime.sendMessage(payload, (res) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(res ?? null);
      });
    } catch (_error) {
      resolve(null);
    }
  });
}
