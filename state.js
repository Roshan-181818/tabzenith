self.TabZenState = {
  storageKeys: [
    "tabHistory",
    "currentFocus",
    "sessionStart",
    "lastActivityAt",
    "tabCreates",
    "tabCloses",
    "salaryScore",
    "leaderboard",
    "focusScore",
    "focusChallenge",
    "userProfile",
    "settings",
    "behavior"
  ],

  snapshot(source) {
    return {
      tabHistory: source.tabHistory,
      currentFocus: source.currentFocus,
      sessionStart: source.sessionStart,
      lastActivityAt: source.lastActivityAt,
      tabCreates: source.tabCreates,
      tabCloses: source.tabCloses,
      salaryScore: source.salaryScore,
      leaderboard: source.leaderboard,
      focusScore: source.focusScore,
      focusChallenge: source.focusChallenge,
      userProfile: source.userProfile,
      settings: source.settings,
      behavior: source.behavior
    };
  },

  hydrate(stored, defaults) {
    return {
      tabHistory: Array.isArray(stored.tabHistory) ? stored.tabHistory : [],
      currentFocus: stored.currentFocus || null,
      sessionStart: Number.isFinite(stored.sessionStart) ? stored.sessionStart : Date.now(),
      lastActivityAt: Number.isFinite(stored.lastActivityAt)
        ? stored.lastActivityAt
        : Number.isFinite(stored.sessionStart)
          ? stored.sessionStart
          : Date.now(),
      tabCreates: Number.isFinite(stored.tabCreates) ? stored.tabCreates : 0,
      tabCloses: Number.isFinite(stored.tabCloses) ? stored.tabCloses : 0,
      salaryScore: Number.isFinite(stored.salaryScore)
        ? Math.max(defaults.salaryScoreMin, Math.min(defaults.salaryScoreMax, stored.salaryScore))
        : defaults.defaultSalaryScore,
      leaderboard: stored.leaderboard
        ? {
            ...defaults.leaderboard,
            ...stored.leaderboard,
            entries: Array.isArray(stored.leaderboard.entries)
              ? stored.leaderboard.entries
              : Array.isArray(defaults.leaderboard.entries)
                ? defaults.leaderboard.entries
                : []
          }
        : {
            ...defaults.leaderboard,
            entries: Array.isArray(defaults.leaderboard.entries) ? defaults.leaderboard.entries : []
          },
      focusScore: Number.isFinite(stored.focusScore)
        ? Math.max(defaults.focusScoreMin, Math.min(defaults.focusScoreMax, stored.focusScore))
        : defaults.defaultFocusScore,
      focusChallenge: stored.focusChallenge
        ? { ...defaults.focusChallenge, ...stored.focusChallenge }
        : { ...defaults.focusChallenge },
      userProfile: stored.userProfile
        ? { ...defaults.userProfile, ...stored.userProfile }
        : { ...defaults.userProfile },
      settings: stored.settings
        ? { ...defaults.settings, ...stored.settings }
        : { ...defaults.settings },
      behavior: stored.behavior
        ? {
            ...defaults.behavior,
            ...stored.behavior,
            metrics: {
              ...defaults.behavior.metrics,
              ...(stored.behavior.metrics || {})
            }
          }
        : {
            ...defaults.behavior,
            metrics: { ...defaults.behavior.metrics }
          }
    };
  }
};
