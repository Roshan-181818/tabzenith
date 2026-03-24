self.TabZenFocusChallenge = {
  async handleSwitch(ctx, newTabId, now) {
    const state = ctx.getState();
    if (!state.focusChallenge.active) {
      return;
    }

    if (newTabId !== state.focusChallenge.tabId && now < state.focusChallenge.deadlineAt) {
      await this.fail(ctx, "switched tabs before countdown completed");
    }
  },

  async restoreAlarm(ctx) {
    const state = ctx.getState();
    if (!state.focusChallenge.active) {
      await chrome.alarms.clear("tabzen-focus-check");
      return;
    }

    if (
      !Number.isFinite(state.focusChallenge.deadlineAt) ||
      !Number.isFinite(state.focusChallenge.tabId) ||
      !Number.isFinite(state.focusChallenge.windowId)
    ) {
      await this.stop(ctx);
      return;
    }

    const now = Date.now();
    if (now >= state.focusChallenge.deadlineAt) {
      await this.validateDeadline(ctx);
      return;
    }

    chrome.alarms.create("tabzen-focus-check", { when: state.focusChallenge.deadlineAt + 200 });
  },

  async start(ctx, activeTab, seconds, source) {
    if (!activeTab?.id || !Number.isFinite(activeTab.windowId)) {
      return;
    }

    const state = ctx.getState();
    const now = Date.now();
    const focusChallenge = {
      active: true,
      tabId: activeTab.id,
      windowId: activeTab.windowId,
      startedAt: now,
      deadlineAt: now + seconds * 1000,
      source,
      failureStreak: state.focusChallenge.failureStreak || 0
    };

    ctx.setFocusChallenge(focusChallenge);
    chrome.alarms.create("tabzen-focus-check", { when: focusChallenge.deadlineAt + 200 });
    await ctx.persistCriticalState();
  },

  async validateDeadline(ctx) {
    const state = ctx.getState();
    if (!state.focusChallenge.active) {
      return;
    }

    const now = Date.now();
    if (now < state.focusChallenge.deadlineAt) {
      chrome.alarms.create("tabzen-focus-check", { when: state.focusChallenge.deadlineAt + 200 });
      return;
    }

    const targetTab = await ctx.safeGetTab(state.focusChallenge.tabId);
    if (!targetTab?.id) {
      await this.fail(ctx, "target tab no longer exists");
      return;
    }

    if (Number.isFinite(targetTab.windowId) && targetTab.windowId !== state.focusChallenge.windowId) {
      ctx.setFocusChallenge({
        ...state.focusChallenge,
        windowId: targetTab.windowId
      });
    }

    const latest = ctx.getState();
    const activeTabs = await chrome.tabs.query({ active: true, windowId: latest.focusChallenge.windowId });
    const currentActive = activeTabs[0] || null;
    if (!currentActive?.id) {
      await this.fail(ctx, "target window has no active tab");
      return;
    }

    if (currentActive.id === latest.focusChallenge.tabId) {
      await this.succeed(ctx);
      return;
    }

    await this.fail(ctx, "did not stay on the target tab");
  },

  async succeed(ctx) {
    const state = ctx.getState();
    await chrome.alarms.clear("tabzen-focus-check");

    if (typeof ctx.markFocusRecovery === "function") {
      ctx.markFocusRecovery();
    }

    const nextScore = this.clamp(
      state.focusScore + 5,
      ctx.constants.focusScoreMin,
      ctx.constants.focusScoreMax
    );
    const nextSalaryScore = this.clamp(
      state.salaryScore + ctx.constants.salaryRewardSuccess,
      ctx.constants.salaryScoreMin,
      ctx.constants.salaryScoreMax
    );
    ctx.setFocusScore(nextScore);
    ctx.setSalaryScore(nextSalaryScore);
    ctx.setFocusChallenge({
      ...state.focusChallenge,
      active: false,
      failureStreak: 0
    });
    await ctx.persistCriticalState();

    const activeTab = await ctx.getActiveTab();
    if (activeTab?.id) {
      await ctx.sendMessageSafe(activeTab.id, {
        action: "showInsight",
        force: true,
        text: `Good. You stayed on one tab for 60 seconds. Salary score +${ctx.constants.salaryRewardSuccess} (${nextSalaryScore}).`
      });
    }
  },

  async fail(ctx, reason) {
    const state = ctx.getState();
    await chrome.alarms.clear("tabzen-focus-check");

    const nextScore = this.clamp(
      state.focusScore - 8,
      ctx.constants.focusScoreMin,
      ctx.constants.focusScoreMax
    );
    const nextFailureStreak = (state.focusChallenge.failureStreak || 0) + 1;
    const penalty =
      nextFailureStreak >= 2
        ? ctx.constants.salaryPenaltyRepeatFail
        : ctx.constants.salaryPenaltyFail;
    const nextSalaryScore = this.clamp(
      state.salaryScore - penalty,
      ctx.constants.salaryScoreMin,
      ctx.constants.salaryScoreMax
    );
    ctx.setFocusScore(nextScore);
    ctx.setSalaryScore(nextSalaryScore);
    ctx.setFocusChallenge({
      ...state.focusChallenge,
      active: false,
      failureStreak: nextFailureStreak
    });
    await ctx.persistCriticalState();

    const settings = ctx.getSettings();
    if (settings.allowSpeech && typeof ctx.speakText === "function") {
      const spokenGuide =
        nextFailureStreak >= 2
          ? "Pause now. Inhale for four seconds, hold for four, exhale for six. Keep one tab only and focus for sixty seconds."
          : "Slow down. Take one deep breath and stay on this tab for sixty seconds to reset focus.";
      await ctx.speakText(spokenGuide);
    }

    const activeTab = await ctx.getActiveTab();
    if (!activeTab?.id) {
      return;
    }

    await ctx.sendMessageSafe(activeTab.id, {
      action: "calmMode",
      force: true,
      text: `Focus countdown failed (${reason}). Salary score -${penalty} (${nextSalaryScore}). Reset: stay on one tab for 60 seconds.`,
      speak: Boolean(settings.allowSpeech),
      speechEnabled: Boolean(settings.allowSpeech),
      durationMs: 12000
    });
  },

  async stop(ctx) {
    const state = ctx.getState();
    await chrome.alarms.clear("tabzen-focus-check");
    ctx.setFocusChallenge({
      ...state.focusChallenge,
      active: false,
      tabId: null,
      windowId: null,
      startedAt: 0,
      deadlineAt: 0,
      source: ""
    });
  },

  clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }
};
