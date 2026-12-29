// Controller for Naukri Job Blocker Popup / Options page

// Read the version from the manifest so the footer and exports never drift
const APP_VERSION = (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getManifest === 'function')
  ? chrome.runtime.getManifest().version
  : '1.3.6';

// Synchronously apply cached theme before DOMContentLoaded to avoid dark-to-light flash
try {
  const cachedTheme = localStorage.getItem('bn_theme');
  if (cachedTheme) {
    const parsedTheme = (cachedTheme === 'light' || cachedTheme === 'dark') ? cachedTheme : JSON.parse(cachedTheme);
    if (parsedTheme === 'light' || parsedTheme === 'dark') {
      document.documentElement.setAttribute('data-theme', parsedTheme);
    }
  }
} catch (e) {}

document.addEventListener('DOMContentLoaded', () => {
  // Elements
  const appVersionEl = document.getElementById('app-version');
  if (appVersionEl) appVersionEl.textContent = APP_VERSION;
  const itemInput = document.getElementById('item-input') || document.getElementById('company-input');
  const addForm = document.getElementById('add-form');
  const btnAddText = document.getElementById('btn-add-text');
  const sectionHeading = document.getElementById('section-heading');
  const searchInput = document.getElementById('search-input');
  const container = document.getElementById('blocklist-container');
  
  const tabCompanies = document.getElementById('tab-companies');
  const tabLocations = document.getElementById('tab-locations');
  const tabTitles = document.getElementById('tab-titles');
  const tabSettings = document.getElementById('tab-settings');
  
  const tabCountCompanies = document.getElementById('tab-count-companies');
  const tabCountLocations = document.getElementById('tab-count-locations');
  const tabCountTitles = document.getElementById('tab-count-titles');

  // Panels
  const controlPanel = document.querySelector('.control-panel');
  const listSection = document.querySelector('.list-section');
  const settingsSection = document.getElementById('settings-section');

  // Settings Controls
  const maxAgeToggle = document.getElementById('max-age-toggle');
  const maxAgeDaysInput = document.getElementById('max-age-days-input');
  const clearTargetSelect = document.getElementById('clear-target-select');
  const btnClearTarget = document.getElementById('btn-clear-target');

  // Location Sub-nav Elements
  const locSubnav = document.getElementById('loc-subnav');
  const locSubTarget = document.getElementById('loc-sub-target');
  const locSubExcluded = document.getElementById('loc-sub-excluded');
  const subCountTarget = document.getElementById('sub-count-target');
  const subCountExcluded = document.getElementById('sub-count-excluded');
  const targetQuickChips = document.getElementById('target-quick-chips');

  // Title Sub-nav Elements
  const titleSubnav = document.getElementById('title-subnav');
  const titleSubTarget = document.getElementById('title-sub-target');
  const titleSubExcluded = document.getElementById('title-sub-excluded');
  const subCountTitleTarget = document.getElementById('sub-count-title-target');
  const subCountTitleExcluded = document.getElementById('sub-count-title-excluded');
  const targetTitleQuickChips = document.getElementById('target-title-quick-chips');
  const filterModeHint = document.getElementById('filter-mode-hint');

  // Footer Counters
  const companiesCountEl = document.getElementById('companies-count');
  const targetLocationsCountEl = document.getElementById('target-locations-count');
  const locationsCountEl = document.getElementById('locations-count');
  const targetTitlesCountEl = document.getElementById('target-titles-count');
  const titlesCountEl = document.getElementById('titles-count');

  // Master Toggle Elements
  const filterToggle = document.getElementById('filter-toggle');
  const toggleStatus = document.getElementById('toggle-status');
  const disabledBanner = document.getElementById('disabled-banner');
  const btnResumeBanner = document.getElementById('btn-resume-banner');
  const themeToggleBtn = document.getElementById('theme-toggle-btn');

  // Rating Prompt Elements
  const ratePromptEl = document.getElementById('rate-prompt');
  const ratePromptCountEl = document.getElementById('rate-prompt-count');
  const btnRateNow = document.getElementById('btn-rate-now');
  const btnRateLater = document.getElementById('btn-rate-later');
  const btnRateDismiss = document.getElementById('btn-rate-dismiss');
  const linkRateFooter = document.getElementById('link-rate');

  const RATE_MIN_AGE_MS = 3 * 24 * 60 * 60 * 1000;
  const RATE_MIN_JOBS = 10;
  const RATE_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;
  const RATE_MAX_SNOOZES = 2;
  const RATE_DISPLAY_CAP = 500;
  let ratePromptSaving = false;

  // State
  let currentTheme = 'dark';
  let currentTab = 'companies'; // 'companies' | 'locations' | 'titles' | 'settings'
  let locSubTab = 'excluded'; // 'target' is Only show. 'excluded' is Hide. Hide is the default.
  let titleSubTab = 'excluded';
  let filterEnabled = true;
  let blockedCompanies = [];
  let blockedLocations = [];
  let blockedTitles = [];
  let targetLocations = [];
  let targetTitles = [];
  let maxAgeFilterEnabled = false;
  let maxJobAgeDays = 30;
  let firstSeenAt = null;
  let filteredJobsCount = 0;
  let ratePrompt = { status: 'pending', snoozedUntil: null, snoozeCount: 0 };

  const local = globalThis.chrome?.storage?.local;
  let settingsLoaded = false;
  const storage = {
    get(defaults, done) {
      const failed = () => showPopupToast('Could not load your filters. Reopen settings to retry.', 'error');
      if (local) {
        local.get(defaults, result => {
          if (chrome.runtime.lastError || !result) return failed();
          done(result);
        });
        return;
      }
      const result = { ...defaults };
      try {
        for (const key of Object.keys(defaults)) {
          const item = localStorage.getItem('bn_' + key);
          if (item !== null) result[key] = JSON.parse(item);
        }
      } catch (e) {
        return failed();
      }
      done(result);
    },
    set(data, done, options = {}) {
      const failed = () => {
        if (!options.silent) {
          updateToggleUI();
          updateMaxAgeUI();
          updateRatePromptUI();
          showPopupToast(settingsLoaded ? 'Could not save your filters. Try again.'
            : 'Filters have not loaded. Reopen settings to retry.', 'error');
        }
        options.onComplete?.(false);
      };
      if (!settingsLoaded) return failed();
      if (local) {
        local.set(data, () => {
          if (chrome.runtime.lastError) return failed();
          done();
          options.onComplete?.(true);
        });
        return;
      }
      try {
        for (const [key, value] of Object.entries(data)) {
          localStorage.setItem('bn_' + key, JSON.stringify(value));
        }
      } catch (e) {
        return failed();
      }
      done();
      options.onComplete?.(true);
    }
  };

  // Master Toggle handlers
  if (filterToggle) {
    filterToggle.addEventListener('change', () => {
      setFilterEnabled(filterToggle.checked);
    });
  }

  if (btnResumeBanner) {
    btnResumeBanner.addEventListener('click', () => {
      setFilterEnabled(true);
    });
  }

  function setFilterEnabled(enabled) {
    storage.set({ filterEnabled: enabled }, () => {
      filterEnabled = enabled;
      updateToggleUI();
      updateRatePromptUI();
    });
  }

  function updateToggleUI() {
    if (filterToggle) {
      filterToggle.checked = filterEnabled;
    }
    if (toggleStatus) {
      toggleStatus.textContent = filterEnabled ? 'Active' : 'Paused';
      if (filterEnabled) {
        toggleStatus.classList.remove('paused');
      } else {
        toggleStatus.classList.add('paused');
      }
    }
    if (disabledBanner) {
      if (filterEnabled) {
        disabledBanner.classList.add('hidden');
      } else {
        disabledBanner.classList.remove('hidden');
      }
    }
  }

  // Tab switching
  if (tabCompanies) tabCompanies.addEventListener('click', () => switchTab('companies'));
  if (tabLocations) tabLocations.addEventListener('click', () => switchTab('locations'));
  if (tabTitles) tabTitles.addEventListener('click', () => switchTab('titles'));
  if (tabSettings) tabSettings.addEventListener('click', () => switchTab('settings'));

  // Location Sub-tab switching
  if (locSubTarget) locSubTarget.addEventListener('click', () => switchLocSubTab('target'));
  if (locSubExcluded) locSubExcluded.addEventListener('click', () => switchLocSubTab('excluded'));

  // Title Sub-tab switching
  if (titleSubTarget) titleSubTarget.addEventListener('click', () => switchTitleSubTab('target'));
  if (titleSubExcluded) titleSubExcluded.addEventListener('click', () => switchTitleSubTab('excluded'));

  // Quick suggestion chips for locations
  document.querySelectorAll('.chip-btn:not(.chip-title-btn)').forEach(btn => {
    btn.addEventListener('click', () => {
      const loc = btn.dataset.loc;
      if (loc) {
        currentTab = 'locations';
        locSubTab = 'target';
        switchTab('locations');
        addItem(loc);
      }
    });
  });

  // Quick suggestion chips for titles
  document.querySelectorAll('.chip-title-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const title = btn.dataset.title;
      if (title) {
        currentTab = 'titles';
        titleSubTab = 'target';
        switchTab('titles');
        addItem(title);
      }
    });
  });

  function switchTab(tab) {
    currentTab = tab;

    // Reset tab active classes
    [tabCompanies, tabLocations, tabTitles, tabSettings].forEach(t => {
      if (t) t.classList.remove('active');
    });

    if (currentTab === 'settings') {
      if (tabSettings) tabSettings.classList.add('active');
      if (locSubnav) locSubnav.style.display = 'none';
      if (targetQuickChips) targetQuickChips.style.display = 'none';
      if (titleSubnav) titleSubnav.style.display = 'none';
      if (targetTitleQuickChips) targetTitleQuickChips.style.display = 'none';
      if (filterModeHint) filterModeHint.style.display = 'none';
      if (controlPanel) controlPanel.style.display = 'none';
      if (listSection) listSection.style.display = 'none';
      if (settingsSection) settingsSection.style.display = 'flex';
      return;
    }

    // List tabs (companies, locations, titles)
    if (controlPanel) controlPanel.style.display = 'block';
    if (listSection) listSection.style.display = 'flex';
    if (settingsSection) settingsSection.style.display = 'none';

    if (currentTab === 'companies') {
      if (tabCompanies) tabCompanies.classList.add('active');
      if (locSubnav) locSubnav.style.display = 'none';
      if (targetQuickChips) targetQuickChips.style.display = 'none';
      if (titleSubnav) titleSubnav.style.display = 'none';
      if (targetTitleQuickChips) targetTitleQuickChips.style.display = 'none';
      itemInput.placeholder = 'Company name, as shown on the card';
      if (btnAddText) btnAddText.textContent = 'Block';
      if (sectionHeading) sectionHeading.textContent = 'Blocked companies';
      searchInput.placeholder = 'Search...';
      updateModeHint();
    } else if (currentTab === 'locations') {
      if (tabLocations) tabLocations.classList.add('active');
      if (titleSubnav) titleSubnav.style.display = 'none';
      if (targetTitleQuickChips) targetTitleQuickChips.style.display = 'none';
      if (locSubnav) locSubnav.style.display = 'flex';
      updateLocSubUI();
    } else if (currentTab === 'titles') {
      if (tabTitles) tabTitles.classList.add('active');
      if (locSubnav) locSubnav.style.display = 'none';
      if (targetQuickChips) targetQuickChips.style.display = 'none';
      if (titleSubnav) titleSubnav.style.display = 'flex';
      updateTitleSubUI();
    }

    itemInput.value = '';
    searchInput.value = '';
    renderList();
  }

  function switchLocSubTab(sub) {
    if (locSubTab === sub) return;
    locSubTab = sub;
    updateLocSubUI();
    itemInput.value = '';
    searchInput.value = '';
    renderList();
  }

  function updateLocSubUI() {
    if (!locSubTarget || !locSubExcluded) return;
    if (locSubTab === 'target') {
      locSubTarget.classList.add('active');
      locSubExcluded.classList.remove('active');
      if (targetQuickChips) targetQuickChips.style.display = 'flex';
      itemInput.placeholder = 'City, such as Bangalore or Remote';
      if (btnAddText) btnAddText.textContent = 'Only show';
      if (sectionHeading) sectionHeading.textContent = 'Only these cities';
      searchInput.placeholder = 'Search...';
    } else {
      locSubExcluded.classList.add('active');
      locSubTarget.classList.remove('active');
      if (targetQuickChips) targetQuickChips.style.display = 'none';
      itemInput.placeholder = 'City to hide, such as Noida';
      if (btnAddText) btnAddText.textContent = 'Hide';
      if (sectionHeading) sectionHeading.textContent = 'Cities to hide';
      searchInput.placeholder = 'Search...';
    }
    updateModeHint();
  }

  function switchTitleSubTab(sub) {
    if (titleSubTab === sub) return;
    titleSubTab = sub;
    updateTitleSubUI();
    itemInput.value = '';
    searchInput.value = '';
    renderList();
  }

  function updateTitleSubUI() {
    if (!titleSubTarget || !titleSubExcluded) return;
    if (titleSubTab === 'target') {
      titleSubTarget.classList.add('active');
      titleSubExcluded.classList.remove('active');
      if (targetTitleQuickChips) targetTitleQuickChips.style.display = 'flex';
      itemInput.placeholder = 'Title word, such as Java';
      if (btnAddText) btnAddText.textContent = 'Only show';
      if (sectionHeading) sectionHeading.textContent = 'Only these title words';
      searchInput.placeholder = 'Search...';
    } else {
      titleSubExcluded.classList.add('active');
      titleSubTarget.classList.remove('active');
      if (targetTitleQuickChips) targetTitleQuickChips.style.display = 'none';
      itemInput.placeholder = 'Word to hide, such as Intern';
      if (btnAddText) btnAddText.textContent = 'Hide';
      if (sectionHeading) sectionHeading.textContent = 'Title words to hide';
      searchInput.placeholder = 'Search...';
    }
    updateModeHint();
  }

  function setHint(kind, text, note) {
    if (!filterModeHint) return;
    filterModeHint.style.display = 'flex';
    filterModeHint.className = 'mode-hint-banner' + (kind ? ' ' + kind : '');
    filterModeHint.replaceChildren();

    const bodyEl = document.createElement('div');
    bodyEl.textContent = text;
    filterModeHint.appendChild(bodyEl);

    if (note) {
      const noteEl = document.createElement('div');
      noteEl.className = 'hint-foot';
      noteEl.textContent = note;
      filterModeHint.appendChild(noteEl);
    }
  }

  function updateModeHint() {
    if (!filterModeHint) return;
    if (currentTab === 'settings') {
      filterModeHint.style.display = 'none';
      return;
    }

    if (currentTab === 'companies') {
      setHint('', 'Jobs from these companies are hidden.');
      return;
    }

    const isLoc = currentTab === 'locations';
    const subTab = isLoc ? locSubTab : titleSubTab;
    const onlyCount = isLoc ? targetLocations.length : targetTitles.length;
    const note = isLoc
      ? 'Bangalore also matches Bengaluru. Remote also matches work from home.'
      : 'Java does not hide JavaScript.';

    if (subTab === 'target') {
      if (onlyCount > 0) {
        setHint(
          'hint-strong',
          isLoc
            ? 'You will only see jobs in these cities. A job that lists several cities stays if one of them is here.'
            : 'You will only see titles with these words. A word you hid is still removed.',
          note
        );
      } else {
        setHint(
          '',
          isLoc
            ? 'Leave this empty to keep seeing every city except the ones you hid.'
            : 'Leave this empty to keep seeing every title except the words you hid.',
          note
        );
      }
      return;
    }

    if (onlyCount > 0) {
      setHint(
        'hint-strong',
        isLoc
          ? 'Jobs in these cities are hidden. A job that also lists a city in Only show still shows.'
          : 'Jobs with these words in the title are hidden. Only show is on, so the title must also match a word there.',
        note
      );
      return;
    }

    setHint(
      '',
      isLoc
        ? 'Jobs that mention these cities are hidden, even if they list another city too.'
        : 'Jobs with these words in the title are hidden.',
      note
    );
  }

  // Handle form submission
  addForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const value = itemInput.value.trim();
    if (!value) return;

    addItem(value);
  });

  // Handle live search input
  searchInput.addEventListener('input', () => {
    renderList(searchInput.value.trim());
  });

  let themeTransitionTimer = null;
  function applyTheme(theme, animate = false) {
    const normalized = theme === 'light' ? 'light' : 'dark';
    currentTheme = normalized;
    if (animate) {
      document.documentElement.classList.add('theme-transition');
      if (themeTransitionTimer) clearTimeout(themeTransitionTimer);
      themeTransitionTimer = setTimeout(() => {
        document.documentElement.classList.remove('theme-transition');
      }, 240);
    }
    document.documentElement.setAttribute('data-theme', normalized);
    try {
      localStorage.setItem('bn_theme', JSON.stringify(normalized));
    } catch (e) {}
    if (themeToggleBtn) {
      const label = normalized === 'light' ? 'Switch to Night Mode' : 'Switch to Day Mode';
      themeToggleBtn.title = label;
      themeToggleBtn.setAttribute('aria-label', label);
      themeToggleBtn.setAttribute('aria-pressed', normalized === 'light' ? 'true' : 'false');
    }
  }

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      const nextTheme = currentTheme === 'light' ? 'dark' : 'light';
      storage.set({ theme: nextTheme }, () => applyTheme(nextTheme, true));
    });
  }

  function normalizeRatePrompt(raw) {
    if (!raw || typeof raw !== 'object') {
      return { status: 'pending', snoozedUntil: null, snoozeCount: 0 };
    }
    const status = ['pending', 'snoozed', 'rated', 'dismissed'].includes(raw.status) ? raw.status : 'pending';
    const snoozedUntil = Number.isFinite(raw.snoozedUntil) ? raw.snoozedUntil : null;
    const snoozeCount = Number.isFinite(raw.snoozeCount) && raw.snoozeCount >= 0 ? Math.trunc(raw.snoozeCount) : 0;
    return { status, snoozedUntil, snoozeCount };
  }

  function normalizeFilteredCount(raw) {
    return Number.isFinite(raw) && raw >= 0 ? Math.trunc(raw) : 0;
  }

  function shouldShowRatePrompt(now = Date.now()) {
    if (!settingsLoaded || !filterEnabled) return false;
    if (!Number.isFinite(firstSeenAt) || firstSeenAt <= 0 || now - firstSeenAt < RATE_MIN_AGE_MS) return false;
    if (filteredJobsCount < RATE_MIN_JOBS) return false;
    if (ratePrompt.status === 'rated' || ratePrompt.status === 'dismissed') return false;
    if (ratePrompt.status === 'snoozed') {
      return Number.isFinite(ratePrompt.snoozedUntil) && now >= ratePrompt.snoozedUntil;
    }
    return true;
  }

  function setRatePromptBusy(busy) {
    if (btnRateLater) btnRateLater.disabled = busy;
    if (btnRateDismiss) btnRateDismiss.disabled = busy;
    if (btnRateNow) {
      if (busy) btnRateNow.setAttribute('aria-disabled', 'true');
      else btnRateNow.removeAttribute('aria-disabled');
    }
  }

  function updateRatePromptUI() {
    if (!ratePromptEl) return;
    const visible = shouldShowRatePrompt();
    ratePromptEl.hidden = !visible;
    if (visible && ratePromptCountEl) {
      ratePromptCountEl.textContent = filteredJobsCount > RATE_DISPLAY_CAP
        ? `${RATE_DISPLAY_CAP}+`
        : filteredJobsCount.toLocaleString();
    }
  }

  function saveRatePrompt(nextState, { silent = false, toast = null, onComplete = null } = {}) {
    if (ratePromptSaving) return;
    ratePromptSaving = true;
    setRatePromptBusy(true);
    storage.set({ ratePrompt: nextState }, () => {
      ratePrompt = nextState;
      updateRatePromptUI();
      if (toast) showPopupToast(toast);
    }, {
      silent,
      onComplete: (ok) => {
        ratePromptSaving = false;
        setRatePromptBusy(false);
        onComplete?.(ok);
      }
    });
  }

  function bindRateLink(linkEl) {
    if (!linkEl) return;
    linkEl.addEventListener('click', (e) => {
      const url = linkEl.href;
      const canOpenTab = typeof globalThis.chrome?.tabs?.create === 'function';
      if (canOpenTab) e.preventDefault();
      if (ratePromptSaving) return;
      const openTab = () => {
        if (!canOpenTab) return;
        globalThis.chrome.tabs.create({ url }, () => {
          void globalThis.chrome.runtime?.lastError;
        });
      };
      if (!settingsLoaded || ratePrompt.status === 'rated') {
        openTab();
        return;
      }
      saveRatePrompt(
        { status: 'rated', snoozedUntil: null, snoozeCount: ratePrompt.snoozeCount },
        { silent: true, onComplete: openTab }
      );
    });
    linkEl.addEventListener('auxclick', (e) => {
      if (e.button !== 1 || !settingsLoaded || ratePromptSaving || ratePrompt.status === 'rated') return;
      saveRatePrompt(
        { status: 'rated', snoozedUntil: null, snoozeCount: ratePrompt.snoozeCount },
        { silent: true }
      );
    });
  }

  bindRateLink(btnRateNow);
  bindRateLink(linkRateFooter);

  if (btnRateLater) {
    btnRateLater.addEventListener('click', () => {
      if (ratePromptSaving) return;
      const nextSnoozeCount = ratePrompt.snoozeCount + 1;
      const nextState = nextSnoozeCount >= RATE_MAX_SNOOZES
        ? { status: 'dismissed', snoozedUntil: null, snoozeCount: nextSnoozeCount }
        : { status: 'snoozed', snoozedUntil: Date.now() + RATE_SNOOZE_MS, snoozeCount: nextSnoozeCount };
      const message = nextState.status === 'dismissed'
        ? "Got it, we won't ask again"
        : "We'll remind you in 14 days";
      saveRatePrompt(nextState, { toast: message });
    });
  }

  if (btnRateDismiss) {
    btnRateDismiss.addEventListener('click', () => {
      if (ratePromptSaving) return;
      saveRatePrompt(
        { status: 'dismissed', snoozedUntil: null, snoozeCount: ratePrompt.snoozeCount },
        { toast: "Got it, we won't ask again" }
      );
    });
  }

  // Load from storage
  function loadAll() {
    storage.get({
      blockedCompanies: [],
      blockedLocations: [],
      blockedTitles: [],
      targetLocations: [],
      targetTitles: [],
      filterEnabled: true,
      maxAgeFilterEnabled: false,
      maxJobAgeDays: 30,
      theme: 'dark',
      firstSeenAt: null,
      filteredJobsCount: 0,
      ratePrompt: null
    }, (result) => {
      settingsLoaded = true;
      blockedCompanies = result.blockedCompanies || [];
      blockedLocations = result.blockedLocations || [];
      blockedTitles = result.blockedTitles || [];
      targetLocations = result.targetLocations || [];
      targetTitles = result.targetTitles || [];
      filterEnabled = result.filterEnabled !== false;
      maxAgeFilterEnabled = !!result.maxAgeFilterEnabled;
      maxJobAgeDays = clampAge(Number(result.maxJobAgeDays) || 30);
      currentTheme = result.theme === 'light' ? 'light' : 'dark';
      filteredJobsCount = normalizeFilteredCount(result.filteredJobsCount);
      ratePrompt = normalizeRatePrompt(result.ratePrompt);
      if (Number.isFinite(result.firstSeenAt) && result.firstSeenAt > 0) {
        firstSeenAt = result.firstSeenAt;
      } else {
        firstSeenAt = Date.now();
        storage.set({ firstSeenAt }, () => {}, { silent: true });
      }
      applyTheme(currentTheme);

      updateToggleUI();
      updateBadges();
      updateMaxAgeUI();
      updateRatePromptUI();
      renderList();
    });
  }

  function clampAge(days) {
    return Math.min(365, Math.max(1, Math.trunc(days) || 1));
  }

  function updateMaxAgeUI() {
    if (maxAgeToggle) maxAgeToggle.checked = maxAgeFilterEnabled;
    if (maxAgeDaysInput) maxAgeDaysInput.value = maxJobAgeDays;
    const maxAgeBody = document.getElementById('max-age-body');
    if (maxAgeBody) {
      if (maxAgeFilterEnabled) {
        maxAgeBody.classList.remove('disabled');
      } else {
        maxAgeBody.classList.add('disabled');
      }
    }
  }

  // React to storage changes from page widget or other tabs
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local') {
        if (changes.theme !== undefined) {
          applyTheme(changes.theme.newValue, true);
        }
        if (changes.filterEnabled !== undefined) {
          filterEnabled = changes.filterEnabled.newValue !== false;
          updateToggleUI();
          updateRatePromptUI();
        }
        if (changes.firstSeenAt !== undefined) {
          firstSeenAt = Number.isFinite(changes.firstSeenAt.newValue) && changes.firstSeenAt.newValue > 0
            ? changes.firstSeenAt.newValue
            : null;
          updateRatePromptUI();
        }
        if (changes.filteredJobsCount !== undefined) {
          filteredJobsCount = normalizeFilteredCount(changes.filteredJobsCount.newValue);
          updateRatePromptUI();
        }
        if (changes.ratePrompt !== undefined) {
          ratePrompt = normalizeRatePrompt(changes.ratePrompt.newValue);
          updateRatePromptUI();
        }
        if (changes.maxAgeFilterEnabled !== undefined) {
          maxAgeFilterEnabled = !!changes.maxAgeFilterEnabled.newValue;
          updateMaxAgeUI();
        }
        if (changes.maxJobAgeDays !== undefined) {
          maxJobAgeDays = clampAge(Number(changes.maxJobAgeDays.newValue) || 30);
          updateMaxAgeUI();
        }
      if (changes.blockedCompanies) {
        blockedCompanies = changes.blockedCompanies.newValue || [];
        updateBadges();
        if (currentTab === 'companies') renderList(searchInput.value.trim());
      }
      if (changes.blockedLocations) {
        blockedLocations = changes.blockedLocations.newValue || [];
        updateBadges();
        if (currentTab === 'locations' && locSubTab === 'excluded') renderList(searchInput.value.trim());
      }
      if (changes.targetLocations) {
        targetLocations = changes.targetLocations.newValue || [];
        updateBadges();
        if (currentTab === 'locations' && locSubTab === 'target') renderList(searchInput.value.trim());
      }
      if (changes.targetTitles) {
        targetTitles = changes.targetTitles.newValue || [];
        updateBadges();
        if (currentTab === 'titles' && titleSubTab === 'target') renderList(searchInput.value.trim());
      }
      if (changes.blockedTitles) {
        blockedTitles = changes.blockedTitles.newValue || [];
        updateBadges();
        if (currentTab === 'titles' && titleSubTab === 'excluded') renderList(searchInput.value.trim());
      }
    }
  });
}

  // Save current active list to storage
  function saveCurrent(items, onSaved) {
    let key;
    if (currentTab === 'companies') key = 'blockedCompanies';
    else if (currentTab === 'titles') key = titleSubTab === 'target' ? 'targetTitles' : 'blockedTitles';
    else key = locSubTab === 'target' ? 'targetLocations' : 'blockedLocations';

    // Chrome notifies open popups via onChanged. The standalone preview has no such event.
    storage.set({ [key]: items }, () => {
      if (!local) loadAll();
      onSaved();
    });
  }

  // Update counts in badges and footer
  function updateBadges() {
    if (tabCountCompanies) tabCountCompanies.textContent = blockedCompanies.length;

    if (subCountTarget) subCountTarget.textContent = targetLocations.length;
    if (subCountExcluded) subCountExcluded.textContent = blockedLocations.length;

    if (subCountTitleTarget) subCountTitleTarget.textContent = targetTitles.length;
    if (subCountTitleExcluded) subCountTitleExcluded.textContent = blockedTitles.length;

    if (tabCountLocations) {
      if (targetLocations.length > 0) {
        tabCountLocations.textContent = targetLocations.length;
        tabCountLocations.className = 'tab-badge target';
        tabCountLocations.title = `${targetLocations.length} cities in Only show`;
      } else if (blockedLocations.length > 0) {
        tabCountLocations.textContent = blockedLocations.length;
        tabCountLocations.className = 'tab-badge';
        tabCountLocations.title = `${blockedLocations.length} cities to hide`;
      } else {
        tabCountLocations.textContent = '0';
        tabCountLocations.className = 'tab-badge';
        tabCountLocations.title = 'No place filters';
      }
    }

    if (tabCountTitles) {
      if (targetTitles.length > 0) {
        tabCountTitles.textContent = targetTitles.length;
        tabCountTitles.className = 'tab-badge target';
        tabCountTitles.title = `${targetTitles.length} title words in Only show`;
      } else if (blockedTitles.length > 0) {
        tabCountTitles.textContent = blockedTitles.length;
        tabCountTitles.className = 'tab-badge';
        tabCountTitles.title = `${blockedTitles.length} title words to hide`;
      } else {
        tabCountTitles.textContent = '0';
        tabCountTitles.className = 'tab-badge';
        tabCountTitles.title = 'No title filters';
      }
    }

    if (companiesCountEl) companiesCountEl.textContent = blockedCompanies.length;
    if (targetLocationsCountEl) targetLocationsCountEl.textContent = `only ${targetLocations.length}`;
    if (locationsCountEl) locationsCountEl.textContent = `hide ${blockedLocations.length}`;
    if (targetTitlesCountEl) targetTitlesCountEl.textContent = `only ${targetTitles.length}`;
    if (titlesCountEl) titlesCountEl.textContent = `hide ${blockedTitles.length}`;
    updateModeHint();
  }

  // Get active list array reference
  function getActiveList() {
    if (currentTab === 'companies') return blockedCompanies;
    if (currentTab === 'titles') return titleSubTab === 'target' ? targetTitles : blockedTitles;
    if (locSubTab === 'target') return targetLocations;
    return blockedLocations;
  }

  let toastTimeout = null;
  function showPopupToast(message, type = 'normal') {
    let toast = document.getElementById('popup-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'popup-toast';
      document.body.appendChild(toast);
    }
    toast.className = `popup-toast ${type}`;
    toast.textContent = message;

    if (toastTimeout) clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      toast.classList.add('hidden');
    }, 2500);
  }

  // Add an item to the current list (supports single item or comma/newline separated bulk values)
  function addItem(name) {
    const rawParts = name.split(/[,;\n]+/).map(p => p.trim()).filter(Boolean);
    if (rawParts.length === 0) return;

    const targetList = [...getActiveList()];

    if (rawParts.length > 1) {
      let addedCount = 0;
      for (const part of rawParts) {
        const exists = targetList.some(item => item.toLowerCase() === part.toLowerCase());
        if (!exists) {
          targetList.push(part);
          addedCount++;
        }
      }
      if (addedCount > 0) {
        const onOnly = (currentTab === 'titles' && titleSubTab === 'target') || (currentTab === 'locations' && locSubTab === 'target');
        const message = onOnly
          ? `Only showing ${addedCount}. Other jobs are hidden.`
          : currentTab === 'companies'
            ? `Blocking ${addedCount}.`
            : `Hid ${addedCount}.`;
        saveCurrent(targetList, () => {
          itemInput.value = '';
          showPopupToast(message, 'success');
        });
      } else {
        showPopupToast('All items are already in your list', 'error');
      }
      return;
    }

    const singleName = rawParts[0];
    const exists = targetList.some(item => item.toLowerCase() === singleName.toLowerCase());

    if (exists) {
      itemInput.style.borderColor = 'var(--danger)';
      setTimeout(() => {
        itemInput.style.borderColor = '';
      }, 1000);

      let label = 'item';
      if (currentTab === 'companies') label = 'blocked companies';
      else if (currentTab === 'titles') label = titleSubTab === 'target' ? 'Only show' : 'Hide';
      else if (locSubTab === 'target') label = 'Only show';
      else label = 'Hide';

      showPopupToast(`"${singleName}" is already in your ${label} list`, 'error');
      return;
    }

    targetList.push(singleName);
    const onOnly = (currentTab === 'titles' && titleSubTab === 'target') || (currentTab === 'locations' && locSubTab === 'target');
    const message = onOnly
      ? `Only showing "${singleName}". Other jobs are hidden.`
      : currentTab === 'companies' ? `Blocking "${singleName}".` : `Hid "${singleName}".`;
    saveCurrent(targetList, () => {
      itemInput.value = '';
      showPopupToast(message, 'success');
    });
  }

  // Delete an item from the current list by value (avoids index-shift race conditions)
  function deleteItem(name) {
    const remaining = getActiveList().filter(item => item !== name);
    saveCurrent(remaining, () => showPopupToast(`Removed "${name}"`));
  }

  // Render the active list with safe DOM methods
  function renderList(filterQuery = '') {
    container.innerHTML = '';
    updateBadges();

    const targetList = getActiveList();

    // Sort alphabetically
    const sortedList = [...targetList].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));

    const query = filterQuery.toLowerCase();
    const filteredList = sortedList.filter(name => name.toLowerCase().includes(query));

    if (targetList.length === 0) {
      if (currentTab === 'companies') {
        showEmptyState(
          "No companies blocked yet.",
          "Type a company name, or use Block on a Naukri card. Only that company's jobs are hidden."
        );
      } else if (currentTab === 'locations' && locSubTab === 'target') {
        showEmptyState(
          "Nothing here yet.",
          "Leave this empty unless you only want some cities. To remove a few, use Hide."
        );
      } else if (currentTab === 'locations' && locSubTab === 'excluded') {
        showEmptyState(
          "No cities hidden yet.",
          "Add a city, or use Hide place on a Naukri card."
        );
      } else if (currentTab === 'titles' && titleSubTab === 'target') {
        showEmptyState(
          "Nothing here yet.",
          "Leave this empty unless you only want some titles. To remove words like Intern, use Hide."
        );
      } else {
        showEmptyState(
          "No title words hidden yet.",
          "Add a word such as Intern, or use Hide word on a Naukri card."
        );
      }
      return;
    }

    if (filteredList.length === 0) {
      showEmptyState("No matches found.", "Try searching for a different term or clear the search query.");
      return;
    }

    filteredList.forEach(name => {
      const itemEl = document.createElement('div');
      itemEl.className = 'blocked-item';

      const contentDiv = document.createElement('div');
      contentDiv.style.cssText = 'display:flex;align-items:center;overflow:hidden;flex:1;';

      let iconSvg = '';
      let isTargetBadge = false;
      if (currentTab === 'companies') {
        iconSvg = `<svg viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="2" fill="none" style="flex-shrink:0;opacity:0.6;margin-right:6px;"><rect x="4" y="2" width="16" height="20" rx="2" ry="2"/><line x1="9" y1="22" x2="9" y2="18"/><line x1="15" y1="22" x2="15" y2="18"/></svg>`;
      } else if (currentTab === 'locations' && locSubTab === 'target') {
        iconSvg = `<svg viewBox="0 0 24 24" width="13" height="13" stroke="#10b981" stroke-width="2.5" fill="none" style="flex-shrink:0;margin-right:6px;"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/></svg>`;
        isTargetBadge = true;
      } else if (currentTab === 'locations' && locSubTab === 'excluded') {
        iconSvg = `<svg viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="2" fill="none" style="flex-shrink:0;opacity:0.6;margin-right:6px;"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>`;
      } else if (currentTab === 'titles' && titleSubTab === 'target') {
        iconSvg = `<svg viewBox="0 0 24 24" width="13" height="13" stroke="#10b981" stroke-width="2.5" fill="none" style="flex-shrink:0;margin-right:6px;"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/></svg>`;
        isTargetBadge = true;
      } else {
        iconSvg = `<svg viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="2" fill="none" style="flex-shrink:0;opacity:0.6;margin-right:6px;"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>`;
      }

      contentDiv.innerHTML = iconSvg;

      const nameSpan = document.createElement('span');
      nameSpan.className = 'company-name-text';
      nameSpan.title = name;
      nameSpan.textContent = name; // Safe against XSS
      contentDiv.appendChild(nameSpan);

      if (isTargetBadge) {
        const badgeSpan = document.createElement('span');
        badgeSpan.className = 'item-only-badge';
        badgeSpan.textContent = 'ONLY';
        contentDiv.appendChild(badgeSpan);
      }

      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'btn-delete';
      deleteBtn.title = `Remove ${name}`;
      deleteBtn.setAttribute('aria-label', `Remove ${name}`);
      deleteBtn.type = 'button';
      deleteBtn.innerHTML = `
        <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2.5" fill="none">
          <polyline points="3 6 5 6 21 6"/>
          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          <line x1="10" y1="11" x2="10" y2="17"/>
          <line x1="14" y1="11" x2="14" y2="17"/>
        </svg>
      `;

      deleteBtn.addEventListener('click', () => {
        deleteItem(name);
      });

      itemEl.appendChild(contentDiv);
      itemEl.appendChild(deleteBtn);
      container.appendChild(itemEl);
    });
  }

  // Settings: Filter Stale Jobs by Age
  if (maxAgeToggle) {
    maxAgeToggle.addEventListener('change', (e) => {
      const enabled = e.target.checked;
      storage.set({ maxAgeFilterEnabled: enabled }, () => {
        maxAgeFilterEnabled = enabled;
        updateMaxAgeUI();
        showPopupToast(maxAgeFilterEnabled ? `Stale job filter active (${maxJobAgeDays}d)` : 'Stale job filter disabled');
      });
    });
  }

  if (maxAgeDaysInput) {
    maxAgeDaysInput.addEventListener('change', (e) => {
      const days = clampAge(Number(e.target.value));
      storage.set({ maxJobAgeDays: days }, () => {
        maxJobAgeDays = days;
        updateMaxAgeUI();
        showPopupToast(`Max job age set to ${days} days`);
      });
    });
  }

  // Utilities: Export, Import, Clear
  const btnExport = document.getElementById('btn-export');
  const btnImport = document.getElementById('btn-import');
  const importFileInput = document.getElementById('import-file');
  const btnClearTab = document.getElementById('btn-clear-tab');

  if (btnExport) {
    btnExport.addEventListener('click', () => {
      storage.get({
        blockedCompanies: [],
        blockedLocations: [],
        blockedTitles: [],
        targetLocations: [],
        targetTitles: [],
        filterEnabled: true,
        maxAgeFilterEnabled: false,
        maxJobAgeDays: 30
      }, (data) => {
        const backup = {
          version: APP_VERSION,
          exportedAt: new Date().toISOString(),
          ...data
        };
        const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `better-naukri-backup-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showPopupToast('Backup exported successfully!', 'success');
      });
    });
  }

  if (btnImport && importFileInput) {
    btnImport.addEventListener('click', () => {
      importFileInput.value = '';
      importFileInput.click();
    });

    importFileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const imported = JSON.parse(event.target.result);
          if (!imported || typeof imported !== 'object') {
            throw new Error('Invalid JSON format');
          }

          const lists = { blockedCompanies, blockedLocations, blockedTitles, targetLocations, targetTitles };
          const payload = {};
          for (const [key, existing] of Object.entries(lists)) {
            if (!(key in imported)) continue;
            const incoming = imported[key];
            if (!Array.isArray(incoming) || incoming.some(item => typeof item !== 'string' || !item.trim())) {
              throw new Error('Invalid filter list');
            }
            const merged = new Map();
            for (const value of [...existing, ...incoming]) {
              const label = value.trim().replace(/\s+/g, ' ');
              const normalized = label.toLowerCase();
              if (!merged.has(normalized)) merged.set(normalized, label);
            }
            payload[key] = [...merged.values()];
          }
          if (typeof imported.filterEnabled === 'boolean') payload.filterEnabled = imported.filterEnabled;
          if (typeof imported.maxAgeFilterEnabled === 'boolean') {
            payload.maxAgeFilterEnabled = imported.maxAgeFilterEnabled;
          }
          if (Number.isFinite(imported.maxJobAgeDays)) {
            payload.maxJobAgeDays = clampAge(imported.maxJobAgeDays);
          }

          if (Object.keys(payload).length === 0) {
            showPopupToast('No valid Better Naukri lists found in file', 'error');
            return;
          }

          storage.set(payload, () => {
            loadAll();
            showPopupToast('Backup imported and merged successfully!', 'success');
          });
        } catch (err) {
          showPopupToast('Failed to import backup: invalid file', 'error');
        }
      };
      reader.onerror = () => showPopupToast('Could not read the backup file.', 'error');
      reader.readAsText(file);
    });
  }

  if (btnClearTarget && clearTargetSelect) {
    btnClearTarget.addEventListener('click', () => {
      const target = clearTargetSelect.value;
      let label = 'selected list';
      let payload = null;

      if (target === 'companies') {
        if (blockedCompanies.length === 0) {
          showPopupToast('Blocked companies list is already empty');
          return;
        }
        label = `all blocked companies (${blockedCompanies.length} items)`;
        payload = { blockedCompanies: [] };
      } else if (target === 'targetLocations') {
        if (targetLocations.length === 0) {
          showPopupToast('Cities to only show is already empty');
          return;
        }
        label = `all cities in Only show (${targetLocations.length} items)`;
        payload = { targetLocations: [] };
      } else if (target === 'blockedLocations') {
        if (blockedLocations.length === 0) {
          showPopupToast('Cities to hide is already empty');
          return;
        }
        label = `all hidden cities (${blockedLocations.length} items)`;
        payload = { blockedLocations: [] };
      } else if (target === 'targetTitles') {
        if (targetTitles.length === 0) {
          showPopupToast('Title words to only show is already empty');
          return;
        }
        label = `all title words in Only show (${targetTitles.length} items)`;
        payload = { targetTitles: [] };
      } else if (target === 'blockedTitles') {
        if (blockedTitles.length === 0) {
          showPopupToast('Title words to hide is already empty');
          return;
        }
        label = `all hidden title words (${blockedTitles.length} items)`;
        payload = { blockedTitles: [] };
      } else if (target === 'all') {
        const total = blockedCompanies.length + targetLocations.length + blockedLocations.length + targetTitles.length + blockedTitles.length;
        if (total === 0) {
          showPopupToast('All lists are already empty');
          return;
        }
        label = `ALL filter lists (${total} items total)`;
        payload = {
          blockedCompanies: [],
          targetLocations: [],
          blockedLocations: [],
          targetTitles: [],
          blockedTitles: []
        };
      }

      if (confirm(`Are you sure you want to clear ${label}?`)) {
        storage.set(payload, () => {
          loadAll();
          showPopupToast('List cleared successfully');
        });
      }
    });
  }

  loadAll();

  // Display empty state template
  function showEmptyState(title, description) {
    container.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 24 24" width="36" height="36" stroke="currentColor" stroke-width="1.5" fill="none">
          <circle cx="12" cy="12" r="10"/>
          <line x1="8" y1="12" x2="16" y2="12"/>
        </svg>
        <div style="font-weight: 600; font-size: 13px; color: var(--text-main); margin-top: 4px;">${title}</div>
        <p>${description}</p>
      </div>
    `;
  }
});
