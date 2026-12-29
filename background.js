// Background service worker for Naukri Job Blocker extension

let globalFilterEnabled = true;

function updateGlobalBadge(enabled) {
  globalFilterEnabled = enabled;
  if (!enabled) {
    chrome.action.setBadgeText({ text: 'OFF' });
    chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
}

const RECENT_FILTERED_IDS_LIMIT = 500;
let filteredCountQueue = Promise.resolve();

function recordFilteredJobs(rawIds) {
  const ids = Array.isArray(rawIds)
    ? [...new Set(rawIds.map(id => id == null ? '' : String(id).trim()).filter(Boolean))]
    : [];
  if (ids.length === 0) return Promise.resolve({ ok: true });

  const task = filteredCountQueue.then(() => new Promise(resolve => {
    try {
      chrome.storage.local.get(
        { filteredJobsCount: 0, recentFilteredIds: [], ratePrompt: null },
        result => {
          if (chrome.runtime.lastError || !result) {
            resolve({ ok: false });
            return;
          }
          const status = result.ratePrompt?.status;
          if (status === 'rated' || status === 'dismissed') {
            resolve({ ok: true, settled: true });
            return;
          }

          const existingIds = Array.isArray(result.recentFilteredIds)
            ? result.recentFilteredIds.map(String)
            : [];
          const seen = new Set(existingIds);
          const fresh = ids.filter(id => !seen.has(id));
          if (fresh.length === 0) {
            resolve({ ok: true });
            return;
          }

          const baseCount = Number.isFinite(result.filteredJobsCount) && result.filteredJobsCount >= 0
            ? Math.trunc(result.filteredJobsCount)
            : 0;
          const nextRecent = [...existingIds, ...fresh].slice(-RECENT_FILTERED_IDS_LIMIT);

          chrome.storage.local.set({
            filteredJobsCount: baseCount + fresh.length,
            recentFilteredIds: nextRecent
          }, () => {
            if (chrome.runtime.lastError) {
              resolve({ ok: false });
              return;
            }
            resolve({ ok: true });
          });
        }
      );
    } catch (e) {
      resolve({ ok: false });
    }
  }));
  // Keep the queue alive even if a single task ever rejects unexpectedly.
  filteredCountQueue = task.catch(() => {});
  return task;
}

function loadBadge() {
  chrome.storage.local.get({ filterEnabled: true, firstSeenAt: null }, result => {
    if (chrome.runtime.lastError || !result) return;
    updateGlobalBadge(result.filterEnabled !== false);
    if (!Number.isFinite(result.firstSeenAt) || result.firstSeenAt <= 0) {
      chrome.storage.local.set({ firstSeenAt: Date.now() }, () => {
        void chrome.runtime.lastError;
      });
    }
  });
}

chrome.runtime.onInstalled.addListener(loadBadge);
loadBadge();

// React to filter toggle changes
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes.filterEnabled !== undefined) {
    updateGlobalBadge(changes.filterEnabled.newValue !== false);
  }
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "open_options") {
    // Opens the extension popup inside a full tab as the Options/Settings UI
    chrome.runtime.openOptionsPage(() => {
      if (chrome.runtime.lastError) {
        console.error("Error opening options page:", chrome.runtime.lastError);
        sendResponse({ success: false, error: chrome.runtime.lastError.message });
      } else {
        sendResponse({ success: true });
      }
    });
    return true; // Keep message port open for async response
  }

  if (request.action === "record_filtered_jobs") {
    recordFilteredJobs(request.ids)
      .then(res => sendResponse(res))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (request.action === "update_tab_badge") {
    if (!(request.filterEnabled ?? globalFilterEnabled)) {
      chrome.action.setBadgeText({ text: 'OFF', tabId: sender.tab?.id });
      chrome.action.setBadgeBackgroundColor({ color: '#ef4444', tabId: sender.tab?.id });
    } else if (sender.tab && sender.tab.id) {
      const count = Number(request.count) || 0;
      if (count > 0) {
        chrome.action.setBadgeText({ text: String(count), tabId: sender.tab.id });
        chrome.action.setBadgeBackgroundColor({ color: '#6366f1', tabId: sender.tab.id });
      } else {
        chrome.action.setBadgeText({ text: '', tabId: sender.tab.id });
      }
    }
    sendResponse({ success: true });
    return false;
  }
});
