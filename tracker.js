self.TabZenTracker = {
  register(handlers) {
    if (typeof handlers?.onActivated === "function") {
      chrome.tabs.onActivated.addListener((activeInfo) => {
        handlers.onActivated(activeInfo);
      });
    }

    if (typeof handlers?.onUpdated === "function") {
      chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
        handlers.onUpdated(tabId, changeInfo, tab);
      });
    }

    if (typeof handlers?.onCreated === "function") {
      chrome.tabs.onCreated.addListener((tab) => {
        handlers.onCreated(tab);
      });
    }

    if (typeof handlers?.onRemoved === "function") {
      chrome.tabs.onRemoved.addListener((tabId, removeInfo) => {
        handlers.onRemoved(tabId, removeInfo);
      });
    }
  }
};
