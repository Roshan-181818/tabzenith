self.TabZenInterventions = {
  async interveneChaos(ctx, withCalm) {
    const { settings, behavior, constants } = ctx;
    if (!settings.autoInterventionsEnabled) {
      return;
    }

    const now = Date.now();
    if (now - behavior.lastInterventionAt < constants.interventionCooldownMs) {
      return;
    }

    await this.setAttentionBadge("!");

    const activeTab = await ctx.getActiveTab();
    if (activeTab?.id) {
      if (settings.allowSpeech && typeof ctx.speakText === "function") {
        await ctx.speakText("Chaotic behavior detected. Slow down and stay on one tab for sixty seconds.");
      }

      if (behavior.chaosStreak <= 1) {
        await ctx.sendMessageSafe(activeTab.id, {
          action: "showInsight",
          force: true,
          text: `Frequent context switching detected (${behavior.metrics.switches10m} switches/10m). Pick one tab and stay for 60 seconds.`
        });
        behavior.lastInterventionAt = now;
        return;
      }

      if (settings.allowUiEffects && now - behavior.lastUiEffectAt >= constants.uiEffectCooldownMs) {
        await this.dimNonFocusTabs(ctx, activeTab.id, activeTab.windowId, 15000);
        behavior.lastUiEffectAt = now;
      }

      await ctx.sendMessageSafe(activeTab.id, {
        action: "showInsight",
        force: true,
        text: `You switched ${behavior.metrics.switches10m} times in 10 minutes. Finish your current task before switching.`
      });
      await ctx.sendMessageSafe(activeTab.id, {
        action: "focusMode",
        force: true,
        text: "Pick ONE tab. Stay focused for 60 seconds.",
        withDim: false
      });
      await ctx.startFocusChallenge(activeTab, constants.focusChallengeSeconds, "chaos-focus");

      if (withCalm) {
        await ctx.sendMessageSafe(activeTab.id, {
          action: "calmMode",
          force: true,
          text: "You are scanning, not working. Pause for 10 seconds, then continue this tab.",
          speak: Boolean(settings.allowSpeech),
          speechEnabled: Boolean(settings.allowSpeech)
        });
      }
    }

    const shouldGroup =
      settings.allowAutoGrouping && now - behavior.lastGroupingAt >= constants.groupCooldownMs;
    if (shouldGroup) {
      await this.groupTabsByCategory(ctx);
      behavior.lastGroupingAt = now;
    }

    behavior.lastInterventionAt = now;
  },

  async interveneFatigue(ctx) {
    const { settings, behavior, constants } = ctx;
    if (!settings.autoInterventionsEnabled) {
      return;
    }

    const now = Date.now();
    if (now - behavior.lastInterventionAt < constants.interventionCooldownMs) {
      return;
    }

    await this.setAttentionBadge("zz");
    const activeTab = await ctx.getActiveTab();
    if (activeTab?.id) {
      await ctx.sendMessageSafe(activeTab.id, {
        action: "showInsight",
        force: true,
        text: `You've been active for ${Math.round(behavior.metrics.sessionMinutes / 60)}+ hours. Take a short break before continuing.`
      });
      await ctx.sendMessageSafe(activeTab.id, {
        action: "fatigueMode",
        force: true,
        text: "Take a 2-minute break. Return and finish one task before switching tabs.",
        speak: false,
        speechEnabled: false,
        durationMs: 12000
      });
    }

    behavior.lastInterventionAt = now;
  },

  async clearInterventions(ctx) {
    await chrome.action.setBadgeText({ text: "" });
    const tabs = await chrome.tabs.query({ currentWindow: true });
    await Promise.all(
      tabs
        .filter((tab) => Number.isFinite(tab.id) && this.canMessageTab(tab.url))
        .map((tab) => ctx.sendMessageSafe(tab.id, { action: "clearInterventions" }))
    );
  },

  async dimNonFocusTabs(ctx, activeTabId, windowId, durationMs) {
    const tabs = await chrome.tabs.query({ windowId });
    await Promise.all(
      tabs
        .filter((tab) => Number.isFinite(tab.id) && this.canMessageTab(tab.url))
        .map((tab) => {
          if (tab.id === activeTabId) {
            return ctx.sendMessageSafe(tab.id, { action: "clearInterventions" });
          }
          return ctx.sendMessageSafe(tab.id, { action: "dimMode", durationMs });
        })
    );
  },

  async setAttentionBadge(text) {
    await chrome.action.setBadgeBackgroundColor({ color: "#d14545" });
    await chrome.action.setBadgeText({ text });
  },

  async groupTabsByCategory(ctx) {
    const tabs = await chrome.tabs.query({ currentWindow: true });
    const byCategory = {
      Work: [],
      Emails: [],
      Others: []
    };

    for (const tab of tabs) {
      if (!Number.isFinite(tab.id) || !tab.url) {
        continue;
      }
      if (!/^https?:/i.test(tab.url)) {
        continue;
      }
      if (tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE) {
        continue;
      }
      const category = this.categorizeTab(tab.url);
      byCategory[category].push(tab.id);
    }

    for (const [name, tabIds] of Object.entries(byCategory)) {
      if (tabIds.length < 2) {
        continue;
      }
      try {
        const groupId = await chrome.tabs.group({ tabIds });
        const groupTitle = name === "Work" ? "Work (Jira + Slack)" : name;
        await chrome.tabGroups.update(groupId, { title: groupTitle, color: this.pickGroupColor(name) });
      } catch (_error) {
        // Ignore grouping failures for tabs that changed during grouping.
      }
    }
  },

  categorizeTab(url) {
    const host = this.extractDomain(url);
    const intent = this.classifyDomainIntent(host);
    if (intent === "work" || intent === "communication" || intent === "research") {
      return "Work";
    }
    if (intent === "email") {
      return "Emails";
    }
    return "Others";
  },

  classifyDomainIntent(domain) {
    const host = (domain || "").toLowerCase();
    if (!host || host === "unknown" || host === "internal") {
      return "unknown";
    }

    if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0)/i.test(host)) {
      return "work";
    }
    if (/(jira|atlassian|notion|github|gitlab|trello|asana|linear|figma|miro|confluence|vercel|netlify)/i.test(host)) {
      return "work";
    }
    if (/(slack|teams|discord|meet|zoom)/i.test(host)) {
      return "communication";
    }
    if (/(gmail|outlook|mail|yahoo|proton)/i.test(host)) {
      return "email";
    }
    if (/(developer\.mozilla|stackoverflow|stackexchange|w3schools|developer|docs|readthedocs|medium|wikipedia)/i.test(host)) {
      return "research";
    }
    if (/(youtube|netflix|primevideo|twitch|instagram|facebook|x\.com|twitter|reddit|pinterest|tiktok)/i.test(host)) {
      return "entertainment";
    }
    if (/(amazon|flipkart|ebay|walmart|shop|store)/i.test(host)) {
      return "shopping";
    }

    return "unknown";
  },

  pickGroupColor(name) {
    switch (name) {
      case "Work":
        return "blue";
      case "Emails":
        return "yellow";
      default:
        return "grey";
    }
  },

  extractDomain(url) {
    if (typeof url !== "string") {
      return "unknown";
    }

    const normalized = url.trim().toLowerCase();
    if (!normalized) {
      return "unknown";
    }

    if (normalized.startsWith("chrome://")) {
      return "chrome";
    }
    if (normalized.startsWith("edge://")) {
      return "edge";
    }
    if (normalized.startsWith("file://")) {
      return "file";
    }
    if (normalized === "about:blank" || normalized.startsWith("about:")) {
      return "about";
    }

    try {
      if (!/^https?:/i.test(normalized)) {
        return "internal";
      }
      return new URL(normalized).hostname.replace(/^www\./i, "").toLowerCase();
    } catch (_error) {
      return "unknown";
    }
  },

  canMessageTab(url) {
    return typeof url === "string" && /^https?:/i.test(url);
  }
};
