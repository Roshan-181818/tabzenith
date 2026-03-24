const STYLE_ID = "tabzen-style";
const BANNER_ID = "tabzen-banner";
const OVERLAY_ID = "tabzen-overlay";
const BLOCKED_PATTERNS = [
  /(^|\.)youtube\.com$/,
  /(^|\.)netflix\.com$/,
  /(^|\.)meet\.google\.com$/
];
const MIN_UI_GAP = 15000;
const DISMISS_GRACE_MS = 30000;
const CONTENT_STATE_KEY = "contentUiState";
const isBlockedHost = BLOCKED_PATTERNS.some((pattern) => pattern.test(location.hostname));

let bannerTimerId = null;
let dimTimerId = null;
let overlayTimerId = null;
let countdownIntervalId = null;
let lastDismissedAt = 0;
let dismissGraceUntil = 0;
let speechPreferenceEnabled = false;

const hostCategory = classifyHostCategory(location.hostname);
const isProductiveHost = hostCategory === "productive";

chrome.storage.local.get(["settings"], (data) => {
  speechPreferenceEnabled = Boolean(data?.settings?.allowSpeech);
});

chrome.storage.local.get([CONTENT_STATE_KEY], (data) => {
  const persisted = data?.[CONTENT_STATE_KEY] || {};
  if (Number.isFinite(persisted.lastDismissedAt)) {
    lastDismissedAt = persisted.lastDismissedAt;
  }
  if (Number.isFinite(persisted.dismissGraceUntil)) {
    dismissGraceUntil = persisted.dismissGraceUntil;
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || !changes.settings) {
    return;
  }
  speechPreferenceEnabled = Boolean(changes.settings.newValue?.allowSpeech);
});

ensureStyle();

window.addEventListener("beforeunload", () => {
  resetUI({ keepDim: false });
});

chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || !msg.action) {
    return;
  }

  const forceDisplay = Boolean(msg.force);
  const manualDemoAction = msg.action === "forceChaosDemo";
  const clearAction = msg.action === "clearInterventions";

  if (isBlockedHost && !forceDisplay && !manualDemoAction && !clearAction) {
    return;
  }

  if (msg.action === "showInsight") {
    if (!forceDisplay && !shouldShowUI()) {
      return;
    }
    clearBanner();
    const text =
      msg.text ||
      (isProductiveHost
        ? "You are switching quickly in a productive context. Pick one task for 60 seconds."
        : "Tab activity is getting chaotic. Let's focus.");
    showBanner(text, 8000, "normal");
  }

  if (msg.action === "focusMode") {
    if (!forceDisplay && !shouldShowUI()) {
      return;
    }
    clearBanner();
    setFocusMode(
      msg.text || "Pick one tab. Stay for 60 seconds.",
      9000,
      Boolean(msg.withDim) && !isProductiveHost
    );
  }

  if (msg.action === "dimMode") {
    if (!forceDisplay && !shouldShowUI()) {
      return;
    }
    if (isProductiveHost) {
      return;
    }
    setSoftDim(Number.isFinite(msg.durationMs) ? msg.durationMs : 12000);
  }

  if (msg.action === "fatigueMode") {
    if (!forceDisplay && !shouldShowUI()) {
      return;
    }
    clearBanner();
    clearOverlay();
    setFatigueMode(
      msg.text || "You have been active for a long stretch. Take a short break.",
      Number.isFinite(msg.durationMs) ? msg.durationMs : 12000,
      Boolean(msg.speak)
    );
  }

  if (msg.action === "calmMode") {
    if (!forceDisplay && !shouldShowUI()) {
      return;
    }
    clearBanner();
    clearOverlay();
    setCalmMode(
      msg.text || "Take 10 seconds. Close your eyes. Breathe.",
      Number.isFinite(msg.durationMs) ? msg.durationMs : 10000,
      Boolean(msg.speak),
      Boolean(msg.speechEnabled)
    );
  }

  if (msg.action === "clearInterventions") {
    resetUI({ keepDim: false });
  }

  if (msg.action === "forceChaosDemo") {
    // Explicit demo path should bypass anti-spam gating so popup simulation is reliable.
    dismissGraceUntil = 0;
    lastDismissedAt = 0;
    clearBanner();
    clearOverlay();
    const shouldSpeak = Boolean(msg.speak) || Boolean(msg.speechEnabled) || Boolean(speechPreferenceEnabled);
    setOverlay(
      msg.text || "Demo mode: chaotic behavior detected. Stay on this tab for 60 seconds.",
      "Focus challenge started.",
      Number.isFinite(msg.durationMs) ? msg.durationMs : 10000,
      shouldSpeak,
      shouldSpeak,
      { countdownSeconds: 60 }
    );
  }
});

function ensureStyle() {
    if (document.getElementById(STYLE_ID)) {
      return;
    }

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
    html.tabzen-dim body::after {
      content: "";
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.08);
      pointer-events: none;
      z-index: 2147483645;
    }
    #${BANNER_ID} {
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
      animation: tabzenFadeIn 0.2s ease;
    }
    #${BANNER_ID}.tabzen-strong {
      border-color: #d67844;
      background: #2a1a13;
    }
    #${OVERLAY_ID} {
      position: fixed;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 2147483647;
      background: rgba(8, 20, 31, 0.25);
      backdrop-filter: blur(2px);
      animation: tabzenFadeIn 0.2s ease;
    }
    #${OVERLAY_ID} .tabzen-card {
      max-width: min(90vw, 520px);
      padding: 22px 20px;
      border-radius: 16px;
      border: 1px solid #5ca3d5;
      color: #f4fbff;
      background: linear-gradient(160deg, #163a55, #0f2538);
      box-shadow: 0 18px 40px rgba(3, 10, 20, 0.45);
      text-align: center;
      font: 600 18px/1.5 -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif;
      animation: tabzenPopIn 0.22s ease;
    }
    #${OVERLAY_ID} .tabzen-note {
      display: block;
      margin-top: 8px;
      font-size: 13px;
      opacity: 0.85;
      font-weight: 500;
    }
    #${OVERLAY_ID} .tabzen-close {
      margin-top: 12px;
      border: none;
      border-radius: 8px;
      background: #5ca3d5;
      color: #082031;
      padding: 8px 12px;
      cursor: pointer;
      font: 600 13px/1 -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif;
    }
    @keyframes tabzenFadeIn {
      from { opacity: 0; transform: translate(-50%, -10px); }
      to { opacity: 1; transform: translate(-50%, 0); }
    }
    @keyframes tabzenPopIn {
      from { opacity: 0; transform: translateY(8px) scale(0.98); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
  `;
    document.documentElement.appendChild(style);
  }

function showBanner(text, durationMs, tone = "normal") {
    ensureStyle();
    clearBanner();

    const banner = document.createElement("div");
    banner.id = BANNER_ID;
    if (tone === "strong") {
      banner.classList.add("tabzen-strong");
    }
    banner.textContent = text;
    document.documentElement.appendChild(banner);

    bannerTimerId = setTimeout(() => {
      clearBanner();
      markDismissed();
    }, durationMs);
  }

function setFocusMode(text, durationMs, withDim = false) {
    showBanner(text, durationMs, "strong");
    if (withDim) {
      setSoftDim(durationMs);
    }
  }

function setSoftDim(durationMs) {
    clearTimeoutSafe("dim");
    document.documentElement.classList.add("tabzen-dim");
    dimTimerId = setTimeout(() => {
      document.documentElement.classList.remove("tabzen-dim");
      dimTimerId = null;
    }, durationMs);
  }

function setFatigueMode(text, durationMs, speak) {
    setOverlay(text, "Take a short break before switching again.", durationMs, speak, false, {
      countdownSeconds: 0
    });
  }

function setCalmMode(text, durationMs, speak, speechEnabled) {
    setOverlay(text, "Pick one tab and stay on it for 60 seconds.", durationMs, speak, speechEnabled, {
      countdownSeconds: 60
    });
  }

function setOverlay(text, note, durationMs, speak, speechEnabled, options = {}) {
    ensureStyle();
    clearOverlay();

    const countdownSeconds = Number.isFinite(options.countdownSeconds)
      ? Math.max(0, Math.floor(options.countdownSeconds))
      : 0;
    const effectiveDurationMs = Math.max(
      Number.isFinite(durationMs) ? durationMs : 0,
      countdownSeconds > 0 ? countdownSeconds * 1000 + 800 : 0
    );
    const countdownHtml =
      countdownSeconds > 0
        ? `<span class="tabzen-note"><strong>Stay on this tab:</strong> <span id="tabzen-countdown">${countdownSeconds}s</span></span>`
        : "";

    const overlay = document.createElement("div");
    overlay.id = OVERLAY_ID;
    overlay.innerHTML = `<div class="tabzen-card">${escapeHtml(text)}<span class="tabzen-note">${escapeHtml(
      note
    )}</span>${countdownHtml}<button class="tabzen-close" id="tabzen-close" type="button">OK</button></div>`;
    document.documentElement.appendChild(overlay);
    setSoftDim(durationMs);

    const closeButton = overlay.querySelector("#tabzen-close");
    if (closeButton) {
      closeButton.onclick = () => {
        markDismissed();
        clearOverlay();
      };
    }

    overlay.onclick = (event) => {
      if (event.target === overlay) {
        markDismissed();
        clearOverlay();
      }
    };

    if (countdownSeconds > 0) {
      startCountdown(countdownSeconds);
    }

    const canSpeak = Boolean(speechEnabled) || speechPreferenceEnabled;
    if (speak && canSpeak && typeof speechSynthesis !== "undefined") {
      try {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 0.95;
        speechSynthesis.cancel();
        speechSynthesis.speak(utterance);
      } catch (_error) {
        // Ignore speech failures.
      }
    }

    clearTimeoutSafe("overlay");
    overlayTimerId = setTimeout(() => {
      clearOverlay();
      markDismissed();
    }, effectiveDurationMs);
  }

function resetUI({ keepDim = false } = {}) {
    clearBanner();
    clearOverlay();
    if (!keepDim) {
      document.documentElement.classList.remove("tabzen-dim");
      clearTimeoutSafe("dim");
    }
    if (typeof speechSynthesis !== "undefined") {
      try {
        speechSynthesis.cancel();
      } catch (_error) {
        // Ignore speech cancellation failures.
      }
    }
  }

function clearInterventions() {
    resetUI({ keepDim: false });
  }

function clearBanner() {
    clearTimeoutSafe("banner");
    const banner = document.getElementById(BANNER_ID);
    if (banner) {
      banner.remove();
    }
  }

function clearOverlay() {
    clearTimeoutSafe("overlay");
    clearTimeoutSafe("countdown");
    const overlay = document.getElementById(OVERLAY_ID);
    if (overlay) {
      overlay.remove();
    }
  }

function clearTimeoutSafe(kind) {
    if (kind === "banner" && bannerTimerId) {
      clearTimeout(bannerTimerId);
      bannerTimerId = null;
    }
    if (kind === "overlay" && overlayTimerId) {
      clearTimeout(overlayTimerId);
      overlayTimerId = null;
    }
    if (kind === "dim" && dimTimerId) {
      clearTimeout(dimTimerId);
      dimTimerId = null;
    }
    if (kind === "countdown" && countdownIntervalId) {
      clearInterval(countdownIntervalId);
      countdownIntervalId = null;
    }
  }

function shouldShowUI() {
    const now = Date.now();
    if (now < dismissGraceUntil) {
      return false;
    }
    return now - lastDismissedAt > MIN_UI_GAP;
  }

function markDismissed() {
    const now = Date.now();
    lastDismissedAt = now;
    dismissGraceUntil = now + DISMISS_GRACE_MS;
    persistContentState();
  }

function startCountdown(seconds) {
    clearTimeoutSafe("countdown");
    let remaining = seconds;
    const update = () => {
      const countdownEl = document.getElementById("tabzen-countdown");
      if (!countdownEl) {
        clearTimeoutSafe("countdown");
        return;
      }
      countdownEl.textContent = `${Math.max(0, remaining)}s`;
      remaining -= 1;
      if (remaining < 0) {
        clearTimeoutSafe("countdown");
      }
    };

    update();
    countdownIntervalId = setInterval(update, 1000);
  }

function persistContentState() {
    chrome.storage.local.set({
      [CONTENT_STATE_KEY]: {
        lastDismissedAt,
        dismissGraceUntil
      }
    });
  }

function classifyHostCategory(hostname) {
    const host = String(hostname || "").toLowerCase();
    if (/(github|gitlab|stackoverflow|stackexchange|developer|docs|readthedocs|notion|jira|atlassian|confluence)/i.test(host)) {
      return "productive";
    }
    if (/(youtube|netflix|instagram|facebook|x\.com|twitter|reddit|tiktok|twitch)/i.test(host)) {
      return "entertainment";
    }
    return "neutral";
  }

function escapeHtml(text) {
    return String(text)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }
