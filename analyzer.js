self.TabZenAnalyzer = {
  async analyzeAndAct(ctx) {
    const now = Date.now();
    const {
      source,
      behavior,
      userProfile,
      tabHistory,
      currentFocus,
      sessionStart,
      lastActivityAt,
      constants,
      classifyDomainIntent,
      onFatigue,
      onChaos,
      onStable,
      onFocusReward,
      onMixedPattern
    } = ctx;

    if (now - lastActivityAt > constants.sessionIdleResetMs) {
      behavior.lastAnalysisAt = now;
      behavior.mode = "normal";
      behavior.reason = "Idle";
      return;
    }

    const canAnalyze =
      now - behavior.lastAnalysisAt >= 45 * 1000 || source === "popup" || source === "alarm";
    if (!canAnalyze) {
      return;
    }

    const view10m = this.buildWindow(tabHistory, currentFocus, now, 10, constants.maxFocusSegmentMs);
    const view5m = this.buildWindow(tabHistory, currentFocus, now, 5, constants.maxFocusSegmentMs);
    const prev5m = this.buildWindow(tabHistory, currentFocus, now - 5 * 60 * 1000, 5, constants.maxFocusSegmentMs);

    if (!view10m.length) {
      behavior.lastAnalysisAt = now;
      return;
    }

    const switches10m = view10m.filter((e) => e.endReason === "switch").length;
    const avgTimeSec10m = this.average(view10m.map((e) => e.durationMs)) / 1000;
    const domains10m = view10m.map((e) => e.domain || "unknown");
    const uniqueDomains10m = new Set(domains10m).size;
    const consistency10m = this.domainConsistency(domains10m);
    const intents10m = domains10m.map((domain) => classifyDomainIntent(domain));
    const productiveIntents = new Set(["work", "communication", "email", "research"]);
    const productiveCount = intents10m.filter((intent) => productiveIntents.has(intent)).length;
    const productiveRatio10m = intents10m.length ? productiveCount / intents10m.length : 0;
    const intentDiversity10m = new Set(intents10m).size;
    const sessionMinutes = (now - sessionStart) / 60000;
    const switchRate5m = view5m.length;
    const switchRatePrev5m = prev5m.length;
    const increasingFrequency = switchRate5m >= Math.max(8, Math.ceil(switchRatePrev5m * 1.2));
    const currentFocusDurationSec =
      currentFocus && Number.isFinite(currentFocus.start)
        ? Math.max(0, (now - currentFocus.start) / 1000)
        : 0;

    this.updateUserProfile(userProfile, constants.profileAlpha, {
      switches10m,
      avgTimeSec10m,
      uniqueDomains10m
    });

    behavior.metrics = {
      switches10m,
      avgTimeSec10m: Number(avgTimeSec10m.toFixed(1)),
      uniqueDomains10m,
      consistency10m: Number(consistency10m.toFixed(2)),
      sessionMinutes: Math.round(sessionMinutes)
    };

    const chaosRisk = this.computeChaosRisk(userProfile, {
      switches10m,
      avgTimeSec10m,
      uniqueDomains10m,
      consistency10m,
      switchRate5m,
      increasingFrequency,
      intentDiversity10m,
      productiveRatio10m
    });

    const absoluteChaos = switches10m >= constants.absoluteChaosSwitches10m;
    const effectiveChaosRisk = absoluteChaos ? 1 : chaosRisk;
    const isChaos = absoluteChaos || (effectiveChaosRisk >= constants.chaosRiskThreshold && switches10m >= constants.minChaosSwitches);

    const isFatigue =
      sessionMinutes >= 120 &&
      switches10m >= 18 &&
      avgTimeSec10m <= 75 &&
      increasingFrequency;

    const isStructured =
      switches10m <= 10 &&
      avgTimeSec10m >= 60 &&
      uniqueDomains10m <= 5 &&
      consistency10m >= 0.4 &&
      productiveRatio10m >= 0.55;

    if (isFatigue) {
      behavior.mode = "fatigue";
      behavior.reason = "Long session and increasing switching frequency";
      behavior.chaosStreak += 1;
      behavior.stableStreak = 0;
      await onFatigue();
    } else if (isChaos) {
      behavior.mode = "chaotic";
      behavior.reason = absoluteChaos
        ? "Absolute chaos threshold reached"
        : "Frequent short switches across unrelated domains";
      behavior.chaosStreak += 1;
      behavior.stableStreak = 0;
      await onChaos(behavior.chaosStreak >= constants.chaosStreakForCalm);
    } else if (isStructured) {
      behavior.mode = "normal";
      behavior.reason = "Switching pattern appears structured";
      behavior.stableStreak += 1;
      behavior.chaosStreak = 0;
      if (behavior.stableStreak >= 2) {
        await onStable();
      }
    } else {
      behavior.mode = "normal";
      behavior.reason = "Mixed switching pattern";
      behavior.stableStreak = 0;

      const shouldPenaltyMixed =
        now - (behavior.lastMixedPenaltyAt || 0) >= constants.mixedPenaltyCooldownMs;
      if (shouldPenaltyMixed && typeof onMixedPattern === "function") {
        await onMixedPattern();
        behavior.lastMixedPenaltyAt = now;
      }
    }

    const shouldRewardFocus =
      behavior.mode === "normal" &&
      currentFocusDurationSec >= constants.focusRewardMinCurrentTabSec &&
      now - (behavior.lastFocusRewardAt || 0) >= constants.focusRewardCooldownMs &&
      switches10m <= constants.focusRewardMaxSwitches10m;

    if (shouldRewardFocus && typeof onFocusReward === "function") {
      await onFocusReward();
      behavior.lastFocusRewardAt = now;
    }

    behavior.lastAnalysisAt = now;
  },

  buildWindow(tabHistory, currentFocus, now, minutes, maxFocusSegmentMs) {
    const start = now - minutes * 60 * 1000;
    const entries = tabHistory.filter((e) => Number.isFinite(e.end) && e.end >= start && e.end <= now);

    if (currentFocus && Number.isFinite(currentFocus.start)) {
      const clippedStart = Math.max(currentFocus.start, start);
      if (now > clippedStart) {
        const rawDurationMs = now - clippedStart;
        entries.push({
          tabId: currentFocus.tabId,
          domain: currentFocus.domain || "unknown",
          start: clippedStart,
          end: now,
          durationMs: Math.min(rawDurationMs, maxFocusSegmentMs),
          endReason: "in-progress"
        });
      }
    }

    return entries;
  },

  domainConsistency(domains) {
    const cleanDomains = domains.filter((domain) => domain && domain !== "unknown" && domain !== "internal");
    if (!cleanDomains.length) {
      return 0;
    }

    const countMap = new Map();
    for (const domain of cleanDomains) {
      countMap.set(domain, (countMap.get(domain) || 0) + 1);
    }

    let concentration = 0;
    for (const count of countMap.values()) {
      const p = count / cleanDomains.length;
      concentration += p * p;
    }
    return concentration;
  },

  average(values) {
    if (!values.length) {
      return 0;
    }
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  },

  updateUserProfile(userProfile, profileAlpha, metrics) {
    if (!metrics) {
      return;
    }

    const alpha = profileAlpha;
    if (userProfile.sampleCount <= 0) {
      userProfile.baselineSwitches10m = metrics.switches10m;
      userProfile.baselineAvgTimeSec10m = metrics.avgTimeSec10m;
      userProfile.baselineUniqueDomains10m = metrics.uniqueDomains10m;
      userProfile.sampleCount = 1;
      return;
    }

    userProfile.baselineSwitches10m =
      userProfile.baselineSwitches10m * (1 - alpha) + metrics.switches10m * alpha;
    userProfile.baselineAvgTimeSec10m =
      userProfile.baselineAvgTimeSec10m * (1 - alpha) + metrics.avgTimeSec10m * alpha;
    userProfile.baselineUniqueDomains10m =
      userProfile.baselineUniqueDomains10m * (1 - alpha) + metrics.uniqueDomains10m * alpha;
    userProfile.sampleCount += 1;
  },

  computeChaosRisk(userProfile, input) {
    const baselineSwitches = Math.max(4, userProfile.baselineSwitches10m || 10);
    const baselineAvg = Math.max(20, userProfile.baselineAvgTimeSec10m || 60);
    const baselineDomains = Math.max(2, userProfile.baselineUniqueDomains10m || 4);

    const switchPressure = this.normalizeHigh(input.switches10m, baselineSwitches * 0.85, baselineSwitches * 1.6);
    const speedPressure = this.normalizeHigh(Math.max(0, baselineAvg - input.avgTimeSec10m), 8, 45);
    const domainPressure = this.normalizeHigh(input.uniqueDomains10m, baselineDomains * 1.1, baselineDomains * 2);
    const consistencyPressure = this.normalizeHigh(1 - input.consistency10m, 0.45, 0.75);
    const trendPressure = this.normalizeHigh(input.switchRate5m, Math.max(4, baselineSwitches * 0.4), Math.max(9, baselineSwitches * 0.9));
    const intentPressure = this.normalizeHigh(input.intentDiversity10m, 2, 5);
    const productiveOffset = this.normalizeHigh(input.productiveRatio10m, 0.65, 0.9);

    let risk =
      0.25 * switchPressure +
      0.2 * speedPressure +
      0.16 * domainPressure +
      0.14 * consistencyPressure +
      0.15 * trendPressure +
      0.1 * intentPressure;

    if (input.increasingFrequency) {
      risk += 0.08;
    }

    risk -= 0.2 * productiveOffset;
    return this.clamp01(risk);
  },

  normalizeHigh(value, low, high) {
    if (high <= low) {
      return value > low ? 1 : 0;
    }
    return this.clamp01((value - low) / (high - low));
  },

  clamp01(value) {
    return Math.max(0, Math.min(1, value));
  }
};
