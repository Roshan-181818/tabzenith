document.addEventListener("DOMContentLoaded", async () => {
  const statsDiv = document.getElementById("stats");
  const resetButton = document.getElementById("reset");
  const simulateBtn = document.getElementById("simulateChaos");
  const simulateFatigueBtn = document.getElementById("simulateFatigue");
  const leaderboardSiteBtn = document.getElementById("openLeaderboardSite");

  const controls = {
    toggleAutoInterventions: document.getElementById("toggleAutoInterventions"),
    toggleUiEffects: document.getElementById("toggleUiEffects"),
    toggleAutoGrouping: document.getElementById("toggleAutoGrouping"),
    toggleAllowSpeech: document.getElementById("toggleAllowSpeech")
  };

  await safeRefresh(statsDiv, controls);
  bindSettingsHandlers({ statsDiv, ...controls });

  // RESET
  resetButton?.addEventListener("click", async () => {
    await sendRuntimeMessage({ action: "resetSession" });
    await safeRefresh(statsDiv, controls);
  });

  // ⚡ DEMO BUTTON
  simulateBtn?.addEventListener("click", async () => {
    await sendRuntimeMessage({ action: "forceChaos" });
    await safeRefresh(statsDiv, controls);
  });

  // 😴 FATIGUE DEMO BUTTON
  simulateFatigueBtn?.addEventListener("click", async () => {
    await sendRuntimeMessage({ action: "forceFatigue" });
    await safeRefresh(statsDiv, controls);
  });

  // 🏆 LEADERBOARD WEBSITE BUTTON
  leaderboardSiteBtn?.addEventListener("click", async () => {
    try {
      await chrome.tabs.create({ url: chrome.runtime.getURL("leaderboard.html") });
    } catch (err) {
      console.error("Failed to open leaderboard page:", err);
    }
  });
});


// ================= SAFE REFRESH =================
async function safeRefresh(statsDiv, controls) {
  try {
    await refreshStatus(statsDiv, controls);
  } catch (err) {
    console.error("Refresh error:", err);
    statsDiv.textContent = "⚠️ Background not ready. Reopen popup.";
  }
}


// ================= MAIN STATUS =================
async function refreshStatus(statsDiv, controls) {
  let status = await sendRuntimeMessage({ action: "getStatus" });

  if (!status) {
    status = await getStatusFallbackFromStorage();
    if (!status) {
      statsDiv.textContent = "⚠️ No data available.";
      return;
    }
  }

  updateUI(status);
  applySettingsToControls(status.settings, controls);
}


// ================= UI UPDATE =================
function updateUI(status) {
  if (!status) return;

  const modeEl = document.getElementById("mode");
  const reasonEl = document.getElementById("reason");
  const focusScoreEl = document.getElementById("focusScore");
  const scoreBar = document.getElementById("scoreBar");
  const statsDiv = document.getElementById("stats");

  // SAFE DATA EXTRACTION
  const mode = status?.mode || "normal";
  const score = status?.focusScore ?? 100;
  const m = status?.metrics || {};

  // MODE LABEL
  const modeMap = {
    chaotic: "⚠️ Chaotic",
    fatigue: "😴 Fatigue",
    normal: "✅ Normal"
  };

  modeEl.textContent = modeMap[mode] || "Normal";
  reasonEl.textContent = status?.reason || "Monitoring";

  // BACKGROUND COLOR (soft UI feedback)
  const body = document.body;
  if (mode === "chaotic") body.style.background = "#ffe5e5";
  else if (mode === "fatigue") body.style.background = "#fff7d1";
  else body.style.background = "#e8f5e9";

  // FOCUS SCORE
  focusScoreEl.textContent = score;
  scoreBar.style.width = `${score}%`;

  // 🔥 COLOR LOGIC (IMPORTANT FIX)
  if (mode === "chaotic") {
    scoreBar.style.background = "#ff4d4d";
  } else if (mode === "fatigue") {
    scoreBar.style.background = "#ffb84d";
  } else {
    scoreBar.style.background = "#4caf50";
  }

  // STATS DISPLAY
  statsDiv.innerHTML = `
    <div class="stat">Switches: ${m.switches10m ?? 0}</div>
    <div class="stat">Avg time: ${Math.round(m.avgTimeSec10m ?? 0)}s</div>
    <div class="stat">Domains: ${m.uniqueDomains10m ?? 0}</div>
    <div class="stat">Session: ${m.sessionMinutes ?? 0} min</div>
  `;
}


// ================= MESSAGE HANDLING =================
async function sendRuntimeMessage(payload, retry = 1) {
  const res = await sendOnce(payload);
  if (res !== null) return res;

  if (retry <= 0) return null;

  await delay(120);
  return sendRuntimeMessage(payload, retry - 1);
}

function sendOnce(payload) {
  return new Promise((resolve) => {
    try {
      if (!chrome?.runtime?.id) return resolve(null);

      chrome.runtime.sendMessage(payload, (res) => {
        if (chrome.runtime.lastError) {
          console.warn("Runtime error:", chrome.runtime.lastError.message);
          return resolve(null);
        }
        resolve(res ?? null);
      });
    } catch (err) {
      console.error("Send error:", err);
      resolve(null);
    }
  });
}


// ================= STORAGE FALLBACK =================
async function getStatusFallbackFromStorage() {
  try {
    const data = await chrome.storage.local.get(["behavior", "settings", "focusScore", "salaryScore", "leaderboard"]);

    if (!data?.behavior) return null;

    return {
      mode: data.behavior?.mode || "normal",
      reason: data.behavior?.reason || "Monitoring",
      focusScore: data?.focusScore ?? 100,
      salaryScore: data?.salaryScore ?? 100,
      settings: data?.settings || {},
      metrics: data.behavior?.metrics || {},
      leaderboard: data?.leaderboard || null
    };
  } catch (err) {
    console.error("Storage fallback error:", err);
    return null;
  }
}


// ================= SETTINGS =================
function bindSettingsHandlers({
  statsDiv,
  toggleAutoInterventions,
  toggleUiEffects,
  toggleAutoGrouping,
  toggleAllowSpeech
}) {
  const persist = async () => {
    const settings = {
      autoInterventionsEnabled: !!toggleAutoInterventions?.checked,
      allowUiEffects: !!toggleUiEffects?.checked,
      allowAutoGrouping: !!toggleAutoGrouping?.checked,
      allowSpeech: !!toggleAllowSpeech?.checked
    };

    await sendRuntimeMessage({ action: "updateSettings", settings });

    await safeRefresh(statsDiv, {
      toggleAutoInterventions,
      toggleUiEffects,
      toggleAutoGrouping,
      toggleAllowSpeech
    });
  };

  toggleAutoInterventions?.addEventListener("change", persist);
  toggleUiEffects?.addEventListener("change", persist);
  toggleAutoGrouping?.addEventListener("change", persist);
  toggleAllowSpeech?.addEventListener("change", persist);
}


// ================= APPLY SETTINGS =================
function applySettingsToControls(settings, controls) {
  const s = {
    autoInterventionsEnabled: true,
    allowUiEffects: false,
    allowAutoGrouping: false,
    allowSpeech: false,
    ...(settings || {})
  };

  controls.toggleAutoInterventions.checked = !!s.autoInterventionsEnabled;
  controls.toggleUiEffects.checked = !!s.allowUiEffects;
  controls.toggleAutoGrouping.checked = !!s.allowAutoGrouping;
  controls.toggleAllowSpeech.checked = !!s.allowSpeech;
}


// ================= UTIL =================
function delay(ms) {
  return new Promise((res) => setTimeout(res, ms));
}