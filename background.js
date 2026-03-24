importScripts("state.js", "tracker.js", "analyzer.js", "interventions.js", "focus-challenge.js");

const ANALYZE_EVERY_MIN = 5;
const CHAOS_STREAK_FOR_CALM = 2;
const GROUP_COOLDOWN_MS = 15 * 60 * 1000;
const INTERVENTION_COOLDOWN_MS = 3 * 60 * 1000;
const UI_EFFECT_COOLDOWN_MS = 3 * 60 * 1000;
const MAX_FOCUS_SEGMENT_MS = 10 * 60 * 1000;
const HISTORY_LIMIT = 1200;
const PERSIST_DEBOUNCE_MS = 2000;
const SESSION_IDLE_RESET_MS = 7 * 60 * 1000;
const PROFILE_ALPHA = 0.15;
const FOCUS_CHALLENGE_SECONDS = 60;
const FOCUS_SCORE_MIN = 0;
const FOCUS_SCORE_MAX = 100;
const DEFAULT_FOCUS_SCORE = 100;
const FOCUS_REWARD_COOLDOWN_MS = 60 * 1000;
const FOCUS_REWARD_MIN_TAB_SEC = 60;
const FOCUS_REWARD_MAX_SWITCHES_10M = 10;
const FOCUS_REWARD_POINTS = 2;
const MIXED_PATTERN_PENALTY_COOLDOWN_MS = 2 * 60 * 1000;
const MIXED_PATTERN_PENALTY_POINTS = 1;
const SALARY_SCORE_MIN = 0;
const SALARY_SCORE_MAX = 200;
const DEFAULT_SALARY_SCORE = 100;
const SALARY_PENALTY_FAIL = 2;
const SALARY_PENALTY_REPEAT_FAIL = 5;
const SALARY_REWARD_SUCCESS = 3;
const FATIGUE_DISPLAY_HOLD_MS = 15000;
const MONTHLY_TOP_BONUS = 12;
const LEADERBOARD_COMPETITORS = [
  { id: "alex", name: "Alex", base: 103 },
  { id: "mira", name: "Mira", base: 107 },
  { id: "jason", name: "Jason", base: 100 }
];
const HISTORY_RETENTION_MS = 60 * 60 * 1000;
const ABSOLUTE_CHAOS_SWITCHES_10M = 25;

let stateLoaded = false;
let tabHistory = [];
let currentFocus = null;
let sessionStart = Date.now();
let lastActivityAt = Date.now();
let tabCreates = 0;
let tabCloses = 0;
let salaryScore = DEFAULT_SALARY_SCORE;
let leaderboard = {
  monthKey: getMonthKey(Date.now()),
  entries: [],
  lastResult: null
};
let persistTimeout = null;
let stateQueue = Promise.resolve();
let focusScore = DEFAULT_FOCUS_SCORE;
let focusChallenge = {
  active: false,
  tabId: null,
  windowId: null,
  startedAt: 0,
  deadlineAt: 0,
  source: "",
  failureStreak: 0
};
let userProfile = {
  baselineSwitches10m: 10,
  baselineAvgTimeSec10m: 60,
  baselineUniqueDomains10m: 4,
  sampleCount: 0
};
let settings = {
  autoInterventionsEnabled: true,
  allowUiEffects: false,
  allowAutoGrouping: false,
  allowSpeech: false
};
let behavior = {
  mode: "normal",
  reason: "Collecting data",
  chaosStreak: 0,
  stableStreak: 0,
  fatigueHoldUntil: 0,
  lastFocusRewardAt: 0,
  lastMixedPenaltyAt: 0,
  lastAnalysisAt: 0,
  lastInterventionAt: 0,
  lastUiEffectAt: 0,
  lastGroupingAt: 0,
  metrics: {
    switches10m: 0,
    avgTimeSec10m: 0,
    uniqueDomains10m: 0,
    consistency10m: 0,
    sessionMinutes: 0
  }
};

chrome.runtime.onInstalled.addListener(async () => {
  await initializeEngine();
  await queueStateTask(async () => {
    focusScore = DEFAULT_FOCUS_SCORE;
    await persistCriticalState();
  });
});

chrome.runtime.onStartup.addListener(async () => {
  await initializeEngine();
});

chrome.runtime.onSuspend.addListener(() => {
  // Best-effort flush before worker is suspended.
  if (currentFocus && Number.isFinite(currentFocus.start)) {
    finalizeCurrentFocus(Date.now(), "suspend");
    currentFocus = null;
  }

  chrome.storage.local.set(TabZenState.snapshot({
    tabHistory,
    currentFocus,
    sessionStart,
    lastActivityAt,
    tabCreates,
    tabCloses,
    salaryScore,
    leaderboard,
    focusScore,
    focusChallenge,
    userProfile,
    settings,
    behavior
  }));
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  await queueStateTask(async () => {
    if (alarm.name === "tabzen-focus-check") {
      await validateFocusChallengeDeadline();
      schedulePersist();
      return;
    }

    if (alarm.name === "tabzen-analysis") {
      await analyzeAndAct("alarm");
      schedulePersist();
    }
  });
});

TabZenTracker.register({
  onActivated: async (activeInfo) => {
    await queueStateTask(async () => {
      const now = Date.now();
      maybeResetSessionOnIdle(now);
      markActivity(now);
      await handleFocusChallengeOnSwitch(activeInfo.tabId, now);
      finalizeCurrentFocus(now, "switch");
      await persistCriticalState();

      const tab = await safeGetTab(activeInfo.tabId);
      currentFocus = {
        tabId: activeInfo.tabId,
        windowId: activeInfo.windowId,
        domain: TabZenInterventions.extractDomain(tab?.url),
        start: now
      };

      schedulePersist();
    });
  },
  onUpdated: async (tabId, changeInfo, tab) => {
    if (!changeInfo.url && changeInfo.status !== "complete") {
      return;
    }

    await queueStateTask(async () => {
      const now = Date.now();
      maybeResetSessionOnIdle(now);
      markActivity(now);

      if (!tab.active || !currentFocus || currentFocus.tabId !== tabId) {
        return;
      }

      const nextDomain = TabZenInterventions.extractDomain(changeInfo.url || tab.url);
      if (nextDomain === currentFocus.domain) {
        return;
      }

      finalizeCurrentFocus(now, "navigate");
      await persistCriticalState();
      currentFocus = {
        tabId,
        windowId: tab.windowId,
        domain: nextDomain,
        start: now
      };
      schedulePersist();
    });
  },
  onCreated: async () => {
    await queueStateTask(async () => {
      const now = Date.now();
      maybeResetSessionOnIdle(now);
      markActivity(now);
      tabCreates += 1;
      schedulePersist();
    });
  },
  onRemoved: async (tabId) => {
    await queueStateTask(async () => {
      const now = Date.now();
      maybeResetSessionOnIdle(now);
      markActivity(now);
      if (focusChallenge.active && focusChallenge.tabId === tabId) {
        await failFocusChallenge("focus tab was closed");
      }
      tabCloses += 1;
      if (currentFocus && currentFocus.tabId === tabId) {
        finalizeCurrentFocus(now, "close");
        await persistCriticalState();
        currentFocus = null;
      }
      schedulePersist();
    });
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.action === "getStatus") {
    queueStateTask(async () => {
      await analyzeAndAct("popup");
      schedulePersist();
      sendResponse(buildStatusPayload());
    }).catch(() => sendResponse(buildStatusPayload()));
    return true;
  }

  if (message?.action === "updateSettings") {
    queueStateTask(async () => {
      settings = {
        ...settings,
        ...(message.settings || {})
      };

      if (!settings.autoInterventionsEnabled) {
        await stopFocusChallenge();
      }

      await persist();
      sendResponse({ ok: true, settings });
    }).catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message?.action === "resetSession") {
    queueStateTask(async () => {
      resetSession();
      await clearInterventions();
      await persist();
      sendResponse({ ok: true });
    }).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message?.action === "forceChaos") {
    queueStateTask(async () => {
      behavior.mode = "chaotic";
      behavior.reason = "Manual chaos simulation";
      behavior.chaosStreak = Math.max(behavior.chaosStreak, 2);
      behavior.lastInterventionAt = Date.now();
      const challengeDurationMs = FOCUS_CHALLENGE_SECONDS * 1000;

      await TabZenInterventions.setAttentionBadge("!");
      const activeTab = await getActiveTab();
      if (activeTab?.id) {
        const delivered = await sendMessageSafe(activeTab.id, {
          action: "forceChaosDemo",
          text: "Demo mode: chaotic behavior detected. Stay on this tab for 60 seconds.",
          speak: Boolean(settings.allowSpeech),
          speechEnabled: Boolean(settings.allowSpeech),
          durationMs: challengeDurationMs
        });

        if (!delivered) {
          await injectChaosDemoOverlay(activeTab.id, challengeDurationMs);
        }

        if (settings.allowSpeech) {
          await speakText("Chaotic behavior detected. Stay on this tab for 60 seconds.");
        }
        await startFocusChallenge(activeTab, FOCUS_CHALLENGE_SECONDS, "manual-demo");
      }

      await persist();
      sendResponse({ ok: true, delivered: Boolean(activeTab?.id) });
    }).catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message?.action === "forceFatigue") {
    queueStateTask(async () => {
      await stopFocusChallenge();
      behavior.mode = "fatigue";
      behavior.reason = "Manual fatigue simulation";
      behavior.lastInterventionAt = Date.now();
      behavior.fatigueHoldUntil = Date.now() + FATIGUE_DISPLAY_HOLD_MS;

      await TabZenInterventions.setAttentionBadge("zz");
      const activeTab = await getActiveTab();
      if (activeTab?.id) {
        await sendMessageSafe(activeTab.id, {
          action: "fatigueMode",
          force: true,
          text: "Demo mode: fatigue detected. Take a short break, then continue one task.",
          speak: Boolean(settings.allowSpeech),
          speechEnabled: Boolean(settings.allowSpeech),
          durationMs: 12000
        });

        if (settings.allowSpeech) {
          await speakText("Fatigue detected. Take a short break, then continue one task.");
        }
      }

      await persist();
      sendResponse({ ok: true, delivered: Boolean(activeTab?.id) });
    }).catch(() => sendResponse({ ok: false }));
    return true;
  }

  return false;
});

async function initializeEngine() {
  await withState(async () => {
    chrome.alarms.create("tabzen-analysis", { periodInMinutes: ANALYZE_EVERY_MIN });
    await ensureCurrentFocus();
    await restoreFocusChallengeAlarm();
    schedulePersist();
  });
}

async function withState(callback) {
  if (!stateLoaded) {
    await hydrate();
  }
  return callback();
}

function queueStateTask(task) {
  const run = stateQueue.then(() => withState(task));
  stateQueue = run.catch(() => {
    // Keep queue alive after failures.
  });
  return run;
}

async function hydrate() {
  const stored = await chrome.storage.local.get(TabZenState.storageKeys);
  const hydrated = TabZenState.hydrate(stored, {
    salaryScoreMin: SALARY_SCORE_MIN,
    salaryScoreMax: SALARY_SCORE_MAX,
    defaultSalaryScore: DEFAULT_SALARY_SCORE,
    leaderboard: {
      monthKey: getMonthKey(Date.now()),
      entries: [],
      lastResult: null
    },
    focusScoreMin: FOCUS_SCORE_MIN,
    focusScoreMax: FOCUS_SCORE_MAX,
    defaultFocusScore: DEFAULT_FOCUS_SCORE,
    focusChallenge,
    userProfile,
    settings,
    behavior
  });

  tabHistory = hydrated.tabHistory;
  currentFocus = hydrated.currentFocus;
  sessionStart = hydrated.sessionStart;
  lastActivityAt = hydrated.lastActivityAt;
  tabCreates = hydrated.tabCreates;
  tabCloses = hydrated.tabCloses;
  salaryScore = hydrated.salaryScore;
  leaderboard = hydrated.leaderboard;
  focusScore = hydrated.focusScore;
  focusChallenge = hydrated.focusChallenge;
  userProfile = hydrated.userProfile;
  settings = hydrated.settings;
  behavior = hydrated.behavior;
  stateLoaded = true;
}

async function persist() {
  await chrome.storage.local.set(TabZenState.snapshot({
    tabHistory,
    currentFocus,
    sessionStart,
    lastActivityAt,
    tabCreates,
    tabCloses,
    salaryScore,
    leaderboard,
    focusScore,
    focusChallenge,
    userProfile,
    settings,
    behavior
  }));
}

async function persistCriticalState() {
  if (persistTimeout) {
    clearTimeout(persistTimeout);
    persistTimeout = null;
  }
  await persist();
}

function schedulePersist() {
  if (persistTimeout) {
    clearTimeout(persistTimeout);
  }

  persistTimeout = setTimeout(() => {
    persist().catch(() => {
      // Ignore transient storage write failures.
    });
  }, PERSIST_DEBOUNCE_MS);
}

function finalizeCurrentFocus(now, endReason) {
  if (!currentFocus || !Number.isFinite(currentFocus.start)) {
    return;
  }
  const rawDurationMs = Math.max(0, now - currentFocus.start);
  const durationMs = Math.min(rawDurationMs, MAX_FOCUS_SEGMENT_MS);
  tabHistory.push({
    tabId: currentFocus.tabId,
    domain: currentFocus.domain || "unknown",
    start: currentFocus.start,
    end: now,
    durationMs,
    endReason
  });

  const retentionStart = now - HISTORY_RETENTION_MS;
  tabHistory = tabHistory.filter((entry) => Number.isFinite(entry.end) && entry.end >= retentionStart);

  if (tabHistory.length > HISTORY_LIMIT) {
    tabHistory = tabHistory.slice(-HISTORY_LIMIT);
  }

  persistCriticalState().catch(() => {
    // Ignore transient storage write failures.
  });
}

async function ensureCurrentFocus() {
  if (currentFocus && Number.isFinite(currentFocus.start)) {
    return;
  }

  const active = await getActiveTab();
  if (!active?.id) {
    return;
  }

  currentFocus = {
    tabId: active.id,
    windowId: active.windowId,
    domain: TabZenInterventions.extractDomain(active.url),
    start: Date.now()
  };
}

async function analyzeAndAct(source) {
  await TabZenAnalyzer.analyzeAndAct({
    source,
    behavior,
    userProfile,
    tabHistory,
    currentFocus,
    sessionStart,
    lastActivityAt,
    constants: {
      sessionIdleResetMs: SESSION_IDLE_RESET_MS,
      maxFocusSegmentMs: MAX_FOCUS_SEGMENT_MS,
      profileAlpha: PROFILE_ALPHA,
      absoluteChaosSwitches10m: ABSOLUTE_CHAOS_SWITCHES_10M,
      chaosRiskThreshold: 0.62,
      minChaosSwitches: 8,
      chaosStreakForCalm: CHAOS_STREAK_FOR_CALM,
      focusRewardCooldownMs: FOCUS_REWARD_COOLDOWN_MS,
      focusRewardMinCurrentTabSec: FOCUS_REWARD_MIN_TAB_SEC,
      focusRewardMaxSwitches10m: FOCUS_REWARD_MAX_SWITCHES_10M,
      mixedPenaltyCooldownMs: MIXED_PATTERN_PENALTY_COOLDOWN_MS
    },
    classifyDomainIntent: TabZenInterventions.classifyDomainIntent,
    onFatigue: async () => {
      await interveneFatigue();
    },
    onChaos: async (withCalm) => {
      await interveneChaos(withCalm);
    },
    onStable: async () => {
      await clearInterventions();
    },
    onFocusReward: async () => {
      focusScore = Math.min(FOCUS_SCORE_MAX, focusScore + FOCUS_REWARD_POINTS);
    },
    onMixedPattern: async () => {
      focusScore = Math.max(FOCUS_SCORE_MIN, focusScore - MIXED_PATTERN_PENALTY_POINTS);
    }
  });
}

function markActivity(now) {
  lastActivityAt = now;
}

function maybeResetSessionOnIdle(now) {
  if (now - lastActivityAt <= SESSION_IDLE_RESET_MS) {
    return;
  }

  if (currentFocus && Number.isFinite(currentFocus.start)) {
    finalizeCurrentFocus(now, "idle-reset");
    currentFocus = null;
  }

  sessionStart = now;
  behavior.stableStreak = 0;
  behavior.chaosStreak = 0;
  behavior.lastInterventionAt = 0;
  behavior.fatigueHoldUntil = 0;
  behavior.lastMixedPenaltyAt = 0;
  behavior.lastUiEffectAt = 0;
  behavior.mode = "normal";
  behavior.reason = "New session after idle";
}

async function handleFocusChallengeOnSwitch(newTabId, now) {
  await TabZenFocusChallenge.handleSwitch(buildFocusChallengeContext(), newTabId, now);
}

async function restoreFocusChallengeAlarm() {
  await TabZenFocusChallenge.restoreAlarm(buildFocusChallengeContext());
}

async function startFocusChallenge(activeTab, seconds, source) {
  await TabZenFocusChallenge.start(buildFocusChallengeContext(), activeTab, seconds, source);
}

async function validateFocusChallengeDeadline() {
  await TabZenFocusChallenge.validateDeadline(buildFocusChallengeContext());
}

async function succeedFocusChallenge() {
  await TabZenFocusChallenge.succeed(buildFocusChallengeContext());
}

async function failFocusChallenge(reason) {
  await TabZenFocusChallenge.fail(buildFocusChallengeContext(), reason);
}

async function stopFocusChallenge() {
  await TabZenFocusChallenge.stop(buildFocusChallengeContext());
}

async function interveneChaos(withCalm) {
  await TabZenInterventions.interveneChaos(buildInterventionContext(), withCalm);
}

async function interveneFatigue() {
  await TabZenInterventions.interveneFatigue(buildInterventionContext());
  behavior.fatigueHoldUntil = Date.now() + FATIGUE_DISPLAY_HOLD_MS;
}

async function clearInterventions() {
  await TabZenInterventions.clearInterventions(buildInterventionContext());
}

function buildInterventionContext() {
  return {
    settings,
    behavior,
    constants: {
      interventionCooldownMs: INTERVENTION_COOLDOWN_MS,
      uiEffectCooldownMs: UI_EFFECT_COOLDOWN_MS,
      groupCooldownMs: GROUP_COOLDOWN_MS,
      focusChallengeSeconds: FOCUS_CHALLENGE_SECONDS
    },
    getActiveTab,
    sendMessageSafe,
    startFocusChallenge,
    speakText
  };
}

function buildFocusChallengeContext() {
  return {
    getState: () => ({ focusScore, salaryScore, focusChallenge }),
    setFocusScore: (nextScore) => {
      focusScore = nextScore;
    },
    setSalaryScore: (nextScore) => {
      salaryScore = nextScore;
    },
    setFocusChallenge: (nextChallenge) => {
      focusChallenge = nextChallenge;
    },
    markFocusRecovery: () => {
      behavior.mode = "normal";
      behavior.reason = "Recovered focus by staying on one tab";
      behavior.chaosStreak = 0;
      behavior.stableStreak = Math.max(behavior.stableStreak, 1);
    },
    getSettings: () => settings,
    speakText,
    constants: {
      focusScoreMin: FOCUS_SCORE_MIN,
      focusScoreMax: FOCUS_SCORE_MAX,
      salaryScoreMin: SALARY_SCORE_MIN,
      salaryScoreMax: SALARY_SCORE_MAX,
      salaryPenaltyFail: SALARY_PENALTY_FAIL,
      salaryPenaltyRepeatFail: SALARY_PENALTY_REPEAT_FAIL,
      salaryRewardSuccess: SALARY_REWARD_SUCCESS
    },
    persistCriticalState,
    getActiveTab,
    safeGetTab,
    sendMessageSafe
  };
}

async function sendMessageSafe(tabId, payload) {
  try {
    await chrome.tabs.sendMessage(tabId, payload);
    return true;
  } catch (_error) {
    // Fallback to script-injected visual UI when content messaging is unavailable.
    return injectInterventionFallback(tabId, payload);
  }
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] || null;
}

async function safeGetTab(tabId) {
  try {
    return await chrome.tabs.get(tabId);
  } catch (_error) {
    return null;
  }
}

async function injectChaosDemoOverlay(tabId, durationMs) {
  if (!chrome.scripting || typeof chrome.scripting.executeScript !== "function") {
    return;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (rawDurationMs) => {
        const overlayId = "tabzen-fallback-overlay";
        const styleId = "tabzen-fallback-style";
        const countdownId = "tabzen-fallback-countdown";

        const existing = document.getElementById(overlayId);
        if (existing) {
          existing.remove();
        }

        if (!document.getElementById(styleId)) {
          const style = document.createElement("style");
          style.id = styleId;
          style.textContent = `
            #${overlayId} {
              position: fixed;
              inset: 0;
              z-index: 2147483647;
              display: flex;
              align-items: center;
              justify-content: center;
              background: rgba(8, 20, 31, 0.25);
              backdrop-filter: blur(2px);
            }
            #${overlayId} .card {
              max-width: min(90vw, 520px);
              padding: 22px 20px;
              border-radius: 16px;
              border: 1px solid #5ca3d5;
              color: #f4fbff;
              background: linear-gradient(160deg, #163a55, #0f2538);
              box-shadow: 0 18px 40px rgba(3, 10, 20, 0.45);
              text-align: center;
              font: 600 18px/1.5 -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif;
            }
            #${overlayId} .note {
              display: block;
              margin-top: 8px;
              font-size: 13px;
              opacity: 0.9;
              font-weight: 500;
            }
          `;
          document.documentElement.appendChild(style);
        }

        const overlay = document.createElement("div");
        overlay.id = overlayId;
        overlay.innerHTML = `<div class="card">Demo mode: chaotic behavior detected. Stay on this tab for 60 seconds.<span class="note">Focus challenge started.</span><span class="note"><strong>Stay on this tab:</strong> <span id="${countdownId}">60s</span></span></div>`;
        document.documentElement.appendChild(overlay);

        let remaining = 60;
        const countdownTick = () => {
          const el = document.getElementById(countdownId);
          if (!el) {
            return false;
          }
          el.textContent = `${Math.max(0, remaining)}s`;
          remaining -= 1;
          return remaining >= -1;
        };

        countdownTick();
        const intervalId = setInterval(() => {
          const keepGoing = countdownTick();
          if (!keepGoing) {
            clearInterval(intervalId);
          }
        }, 1000);

        const timeoutMs = Number.isFinite(rawDurationMs) ? Math.max(8000, rawDurationMs) : 60800;
        setTimeout(() => {
          clearInterval(intervalId);
          const node = document.getElementById(overlayId);
          if (node) {
            node.remove();
          }
        }, timeoutMs);
      },
      args: [durationMs]
    });
  } catch (_error) {
    // Ignore pages where script injection is not allowed.
  }
}

async function injectInterventionFallback(tabId, payload) {
  if (!chrome.scripting || typeof chrome.scripting.executeScript !== "function") {
    return false;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (incoming) => {
        const action = String(incoming?.action || "");
        const text = String(incoming?.text || "");
        const durationMs = Number.isFinite(incoming?.durationMs) ? Math.max(1000, incoming.durationMs) : 10000;

        const styleId = "tabzen-generic-fallback-style";
        const bannerId = "tabzen-generic-fallback-banner";
        const overlayId = "tabzen-generic-fallback-overlay";
        const dimClass = "tabzen-generic-fallback-dim";
        const countdownId = "tabzen-generic-fallback-countdown";

        const removeNode = (id) => {
          const node = document.getElementById(id);
          if (node) {
            node.remove();
          }
        };

        if (!document.getElementById(styleId)) {
          const style = document.createElement("style");
          style.id = styleId;
          style.textContent = `
            html.${dimClass} body::after {
              content: "";
              position: fixed;
              inset: 0;
              background: rgba(0, 0, 0, 0.08);
              pointer-events: none;
              z-index: 2147483644;
            }
            #${bannerId} {
              position: fixed;
              top: 16px;
              left: 50%;
              transform: translateX(-50%);
              z-index: 2147483646;
              background: #0f2538;
              color: #f4fbff;
              border: 1px solid #4f8bb5;
              border-radius: 12px;
              padding: 10px 14px;
              font: 600 14px/1.4 -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif;
              box-shadow: 0 10px 30px rgba(5, 16, 28, 0.35);
              max-width: min(90vw, 560px);
              text-align: center;
            }
            #${overlayId} {
              position: fixed;
              inset: 0;
              display: flex;
              align-items: center;
              justify-content: center;
              z-index: 2147483647;
              background: rgba(8, 20, 31, 0.25);
              backdrop-filter: blur(2px);
            }
            #${overlayId} .card {
              max-width: min(90vw, 520px);
              padding: 22px 20px;
              border-radius: 16px;
              border: 1px solid #5ca3d5;
              color: #f4fbff;
              background: linear-gradient(160deg, #163a55, #0f2538);
              box-shadow: 0 18px 40px rgba(3, 10, 20, 0.45);
              text-align: center;
              font: 600 18px/1.5 -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif;
            }
            #${overlayId} .note {
              display: block;
              margin-top: 8px;
              font-size: 13px;
              opacity: 0.9;
              font-weight: 500;
            }
          `;
          document.documentElement.appendChild(style);
        }

        const clearAll = () => {
          removeNode(bannerId);
          removeNode(overlayId);
          document.documentElement.classList.remove(dimClass);
        };

        if (action === "clearInterventions") {
          clearAll();
          return;
        }

        if (action === "dimMode") {
          document.documentElement.classList.add(dimClass);
          setTimeout(() => {
            document.documentElement.classList.remove(dimClass);
          }, durationMs);
          return;
        }

        if (action === "showInsight" || action === "focusMode") {
          removeNode(bannerId);
          const banner = document.createElement("div");
          banner.id = bannerId;
          banner.textContent = text || "Focus and continue on one task.";
          document.documentElement.appendChild(banner);
          setTimeout(() => removeNode(bannerId), durationMs);
          return;
        }

        if (action === "calmMode" || action === "fatigueMode" || action === "forceChaosDemo") {
          removeNode(overlayId);
          const overlay = document.createElement("div");
          overlay.id = overlayId;
          const isCountdown = action === "calmMode" || action === "forceChaosDemo";
          const countdownSeconds = isCountdown ? 60 : 0;
          const note = action === "fatigueMode"
            ? "Take a short break and return with one clear next step."
            : "Pick one tab and stay focused.";
          overlay.innerHTML = `<div class="card">${text || "Stay focused."}<span class="note">${note}</span>${countdownSeconds > 0 ? `<span class="note"><strong>Stay on this tab:</strong> <span id="${countdownId}">${countdownSeconds}s</span></span>` : ""}</div>`;
          document.documentElement.appendChild(overlay);

          if (countdownSeconds > 0) {
            let remaining = countdownSeconds;
            const tick = () => {
              const el = document.getElementById(countdownId);
              if (!el) {
                return false;
              }
              el.textContent = `${Math.max(0, remaining)}s`;
              remaining -= 1;
              return remaining >= -1;
            };
            tick();
            const intervalId = setInterval(() => {
              if (!tick()) {
                clearInterval(intervalId);
              }
            }, 1000);
            setTimeout(() => clearInterval(intervalId), countdownSeconds * 1000 + 1000);
          }

          const overlayDurationMs = countdownSeconds > 0 ? Math.max(durationMs, countdownSeconds * 1000 + 800) : durationMs;
          setTimeout(() => removeNode(overlayId), overlayDurationMs);
        }
      },
      args: [payload]
    });
    return true;
  } catch (_error) {
    return false;
  }
}

async function speakText(text) {
  if (!chrome.tts || typeof chrome.tts.speak !== "function") {
    return;
  }

  try {
    await new Promise((resolve) => {
      chrome.tts.stop(() => resolve());
    });
  } catch (_error) {
    // Ignore stop failures.
  }

  await new Promise((resolve) => {
    chrome.tts.speak(String(text || ""), {
      rate: 0.95,
      enqueue: false,
      onEvent: (event) => {
        if (!event || event.type === "end" || event.type === "interrupted" || event.type === "cancelled" || event.type === "error") {
          resolve();
        }
      }
    });
  });
}

function buildStatusPayload() {
  ensureLeaderboardCurrentMonth();
  const now = Date.now();

  const challengeSource = String(focusChallenge?.source || "");
  const chaosChallengeActive =
    Boolean(focusChallenge?.active) &&
    (challengeSource === "chaos-focus" || challengeSource === "manual-demo");
  const fatigueInterventionActive = now < (behavior.fatigueHoldUntil || 0);
  const displayMode = fatigueInterventionActive
    ? "fatigue"
    : chaosChallengeActive
      ? "chaotic"
      : behavior.mode;
  const displayReason = fatigueInterventionActive
    ? "Fatigue mode in progress"
    : chaosChallengeActive
      ? "Chaotic behavior detected: focus challenge in progress"
      : behavior.reason;

  return {
    mode: displayMode,
    reason: displayReason,
    metrics: behavior.metrics,
    settings,
    userProfile,
    salaryScore,
    leaderboard: {
      monthKey: leaderboard.monthKey,
      topBonus: MONTHLY_TOP_BONUS,
      entries: getRankedLeaderboardEntries(),
      lastResult: leaderboard.lastResult || null
    },
    focusScore,
    focusChallenge,
    tabCreates,
    tabCloses,
    historyCount: tabHistory.length
  };
}

function resetSession() {
  tabHistory = [];
  currentFocus = null;
  sessionStart = Date.now();
  lastActivityAt = sessionStart;
  tabCreates = 0;
  tabCloses = 0;
  salaryScore = DEFAULT_SALARY_SCORE;
  leaderboard = buildFreshLeaderboard(getMonthKey(Date.now()), salaryScore, leaderboard.lastResult || null);
  chrome.alarms.clear("tabzen-focus-check");
  focusChallenge = {
    active: false,
    tabId: null,
    windowId: null,
    startedAt: 0,
    deadlineAt: 0,
    source: "",
    failureStreak: 0
  };
  focusScore = DEFAULT_FOCUS_SCORE;
  behavior = {
    mode: "normal",
    reason: "Session reset",
    chaosStreak: 0,
    stableStreak: 0,
    fatigueHoldUntil: 0,
    lastFocusRewardAt: 0,
    lastMixedPenaltyAt: 0,
    lastAnalysisAt: 0,
    lastInterventionAt: 0,
    lastUiEffectAt: 0,
    lastGroupingAt: 0,
    metrics: {
      switches10m: 0,
      avgTimeSec10m: 0,
      uniqueDomains10m: 0,
      consistency10m: 0,
      sessionMinutes: 0
    }
  };
}

function getMonthKey(timestamp) {
  const d = new Date(timestamp);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function buildFreshLeaderboard(monthKey, currentSalaryScore, lastResult = null) {
  const botEntries = LEADERBOARD_COMPETITORS.map((bot, idx) => {
    const monthOffset = Number(monthKey.slice(-2));
    const seasonal = ((monthOffset + idx * 3) % 7) - 3;
    return {
      id: bot.id,
      name: bot.name,
      score: bot.base + seasonal
    };
  });

  return {
    monthKey,
    entries: [
      {
        id: "you",
        name: "You",
        score: currentSalaryScore
      },
      ...botEntries
    ],
    lastResult: lastResult || null
  };
}

function ensureLeaderboardCurrentMonth() {
  const nowMonth = getMonthKey(Date.now());

  if (!leaderboard || !Array.isArray(leaderboard.entries) || !leaderboard.monthKey) {
    leaderboard = buildFreshLeaderboard(nowMonth, salaryScore, null);
  }

  if (leaderboard.monthKey !== nowMonth) {
    const rankedPrevious = getRankedLeaderboardEntries();
    const top = rankedPrevious[0] || { id: "", name: "None", score: 0 };
    const bonusApplied = top.id === "you";
    if (bonusApplied) {
      salaryScore = clamp(salaryScore + MONTHLY_TOP_BONUS, SALARY_SCORE_MIN, SALARY_SCORE_MAX);
    }

    leaderboard = buildFreshLeaderboard(nowMonth, salaryScore, {
      monthKey: leaderboard.monthKey,
      winnerId: top.id,
      winnerName: top.name,
      winnerScore: top.score,
      bonusApplied,
      bonusValue: bonusApplied ? MONTHLY_TOP_BONUS : 0,
      settledAt: Date.now()
    });
  }

  const youIndex = leaderboard.entries.findIndex((entry) => entry.id === "you");
  if (youIndex >= 0) {
    leaderboard.entries[youIndex] = {
      ...leaderboard.entries[youIndex],
      score: salaryScore
    };
  } else {
    leaderboard.entries.push({ id: "you", name: "You", score: salaryScore });
  }
}

function getRankedLeaderboardEntries() {
  if (!Array.isArray(leaderboard.entries)) {
    return [];
  }
  return [...leaderboard.entries].sort((a, b) => (b.score || 0) - (a.score || 0));
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}


