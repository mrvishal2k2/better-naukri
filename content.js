// Selectors for Naukri's job card containers
// Verified against live Naukri DOM (October 2026)
// IMPORTANT: Use only outermost wrappers — no nested pairs — so processCard runs once per job.
// .srp-jobtuple-wrapper wraps .cust-job-tuple, so we only use the outer one.
// [data-job-id] is only on the outer wrapper and acts as the authoritative fallback.
const CARD_SELECTORS = [
  'div.srp-jobtuple-wrapper',   // Primary SRP card wrapper (confirmed working)
  'div[data-job-id]',           // Attribute-based fallback — only on outer wrapper
  'div[class*="srp-jobtuple"]', // CSS-module variant of wrapper
  'article.jobTuple',           // Legacy selector (kept for compatibility)
];

let filterEnabled = true;
let blockedCompanies = [];
let blockedLocations = [];
let blockedTitles = [];
let targetLocations = [];
let targetTitles = [];
let maxAgeFilterEnabled = false;
let maxJobAgeDays = 30;
const sessionRevealedItems = new Set();

const EYE_OPEN_SVG = `<svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2" fill="none"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
const EYE_OFF_SVG = `<svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2" fill="none"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;

function isCardSessionRevealed(card) {
  const compBlocked = card.dataset.blockedCompanyFlag === "true";
  const locBlocked = card.dataset.blockedLocationFlag === "true";
  const titleBlocked = card.dataset.blockedTitleFlag === "true";
  const ageBlocked = card.dataset.blockedAgeFlag === "true";

  const comp = card.dataset.companyName;
  const loc = card.dataset.jobLocation;
  const titleReason = card.dataset.blockedTitleReason;

  if (compBlocked && comp && sessionRevealedItems.has(`company:${comp}`)) {
    return `🏢 ${comp}`;
  }
  if (locBlocked && loc && sessionRevealedItems.has(`loc:${loc}`)) {
    return `📍 ${loc}`;
  }
  if (titleBlocked && titleReason && sessionRevealedItems.has(`title:${titleReason}`)) {
    return titleReason;
  }
  if (ageBlocked && sessionRevealedItems.has('age:stale')) {
    return `📅 Stale`;
  }
  return null;
}

function updateCardRevealStates() {
  const blockedCards = document.querySelectorAll('.naukri-blocked-card');
  blockedCards.forEach(card => {
    const revealTag = isCardSessionRevealed(card);
    if (revealTag) {
      card.classList.add('naukri-item-revealed');
      card.setAttribute('data-revealed-badge', `👁️ ${revealTag} • Revealed`);
    } else {
      card.classList.remove('naukri-item-revealed');
      card.removeAttribute('data-revealed-badge');
    }
  });
}

function toggleSessionReveal(key) {
  if (sessionRevealedItems.has(key)) {
    sessionRevealedItems.delete(key);
  } else {
    sessionRevealedItems.add(key);
  }
  updateCardRevealStates();
  createOrUpdateWidget();
}

let activeToast = null;
let widgetElement = null;
let scanTimeout = null;
let activePopoverCleanup = null;

function closeActivePopover() {
  if (activePopoverCleanup) {
    try {
      activePopoverCleanup();
    } catch (e) {}
    activePopoverCleanup = null;
  }
}

let latestActiveJobStats = null;
const jobStatsMap = new Map();

function syncFromDomBridge() {
  const el = document.getElementById('better-naukri-data');
  if (el && el.textContent) {
    try {
      const data = JSON.parse(el.textContent);
      if (data._activeJob) {
        latestActiveJobStats = data._activeJob;
        if (data._activeJob.jobId) {
          jobStatsMap.set(data._activeJob.jobId, data._activeJob);
        }
      }
      for (const [id, val] of Object.entries(data)) {
        if (id !== '_activeJob') {
          jobStatsMap.set(id, val);
        }
      }
    } catch (e) {}
  }
}

window.addEventListener('better-naukri-job-stats', (e) => {
  const stats = e.detail;
  if (!stats) {
    syncFromDomBridge();
    return;
  }

  if (stats._activeJob) {
    latestActiveJobStats = stats._activeJob;
    if (stats._activeJob.jobId) {
      jobStatsMap.set(stats._activeJob.jobId, stats._activeJob);
    }
  }

  for (const [id, data] of Object.entries(stats)) {
    if (id !== '_activeJob') {
      jobStatsMap.set(id, data);
    }
  }

  scanPage();
  updateJobDetailsPage();
  updateJobCardDates();
});

// Common Indian city & work-mode synonyms for smart matching
const LOCATION_ALIASES = {
  'bangalore': ['bengaluru', 'bangalore rural', 'bangalore urban'],
  'bengaluru': ['bangalore', 'bengaluru rural', 'bengaluru urban'],
  'remote': ['work from home', 'wfh', 'anywhere in india', 'pan india', 'remote in india'],
  'work from home': ['remote', 'wfh'],
  'wfh': ['remote', 'work from home'],
  'hybrid': ['hybrid work', 'hybrid - bengaluru', 'hybrid - bangalore'],
  'gurgaon': ['gurugram'],
  'gurugram': ['gurgaon'],
  'mumbai': ['bombay', 'navi mumbai'],
  'bombay': ['mumbai'],
  'kolkata': ['calcutta'],
  'calcutta': ['kolkata'],
  'chennai': ['madras'],
  'madras': ['chennai'],
  'delhi': ['delhi / ncr', 'delhi ncr', 'new delhi'],
  'ncr': ['delhi / ncr', 'delhi ncr']
};

// Common filler words to ignore when extracting quick title keyword chips
const TITLE_STOP_WORDS = new Set([
  'and', 'for', 'with', 'the', 'yrs', 'years', 'exp', 'hiring', 'urgent', 'urgently',
  'opening', 'immediate', 'joiner', 'required', 'requirement', 'looking',
  'top', 'mnc', 'remote', 'hybrid', 'all', 'areas', 'day', 'days', 'shift',
  'male', 'female', 'only', 'fresher', 'freshers',
  'in', 'to', 'of', 'at', 'by', 'or', 'a', 'an', 'is', 'as', 'on',
  'walk-in', 'walkin', 'interview', 'notice', 'period', 'lpa', 'ctc', 'salary',
  'job', 'jobs', 'role', 'roles', 'profile', 'work'
]);

// Clean and extract company name from the card element
function getCompanyName(cardElement) {
  const selectors = [
    'a.comp-name',
    'a.subTitle',
    '.companyInfo a.subTitle',
    '[class*="comp-name"]',
    '[class*="company-name"]',
    'a[href*="/careers"]',
    '.company-name'
  ];

  for (const selector of selectors) {
    const el = cardElement.querySelector(selector);
    if (el) {
      const titleAttr = el.getAttribute('title');
      if (titleAttr && titleAttr.trim()) {
        let name = titleAttr.trim();
        name = name.replace(/\s*Reviews\s*$/i, '').trim();
        name = name.replace(/\s+/g, ' ');
        if (name) return name;
      }

      const clone = el.cloneNode(true);
      const ratings = clone.querySelectorAll('.rating, .starRating, .reviews, [class*="rating"], [class*="review"], [class*="star"], i, em, svg');
      ratings.forEach(r => r.remove());
      
      let name = clone.textContent.trim();
      name = name.replace(/\s*Reviews\s*$/i, '').trim();
      name = name.replace(/\s+/g, ' ');

      if (name) return name;
    }
  }

  const compInfo = cardElement.querySelector('.companyInfo');
  if (compInfo) {
    const clone = compInfo.cloneNode(true);
    const toRemove = clone.querySelectorAll('.rating, .starRating, .reviews, [class*="rating"], [class*="review"], [class*="star"], i, em, svg');
    toRemove.forEach(r => r.remove());
    let text = clone.textContent.trim();
    text = text.replace(/\d+(\.\d+)?\s*Reviews.*$/i, '').trim();
    text = text.replace(/\s+/g, ' ');
    if (text) return text;
  }

  return null;
}

// Clean and extract job location from the card element
function getJobLocation(cardElement) {
  const selectors = [
    'span.loc-wrap span.loc',
    'span.loc-wrap span.locWdth',
    'span.loc-wrap',
    'span.locWdth',
    'span.loc',
    '[class*="locWdth"]',
    'span[class*="location"]',
    'li.location span.loc',
    'li.location',
    '.location',
    'a[href*="/jobs-in-"]',
    '[class*="location-wrap"]'
  ];

  for (const selector of selectors) {
    const el = cardElement.querySelector(selector);
    if (el) {
      const titleAttr = el.getAttribute('title');
      if (titleAttr && titleAttr.trim()) {
        return titleAttr.trim();
      }

      const clone = el.cloneNode(true);
      const toRemove = clone.querySelectorAll('i, svg, em, span.icon, [class*="icon"]');
      toRemove.forEach(r => r.remove());

      let loc = clone.textContent.trim();
      loc = loc.replace(/\s+/g, ' ');
      if (loc) return loc;
    }
  }

  const locIcon = cardElement.querySelector('i.ni-job-tuple-icon-srp-location, [class*="icon-srp-location"]');
  if (locIcon && locIcon.parentElement) {
    const clone = locIcon.parentElement.cloneNode(true);
    const toRemove = clone.querySelectorAll('i, svg, em');
    toRemove.forEach(r => r.remove());
    const text = clone.textContent.trim();
    if (text) return text.replace(/\s+/g, ' ');
  }

  return null;
}

// Clean and extract job title from the card element
function getJobTitle(cardElement) {
  const selectors = [
    'a.title',
    'a[class*="title"]',
    '.job-title',
    '.title',
    'h2 a',
    'a[href*="/job-listings-"]'
  ];

  for (const selector of selectors) {
    const el = cardElement.querySelector(selector);
    if (el) {
      const titleAttr = el.getAttribute('title');
      if (titleAttr && titleAttr.trim()) {
        return titleAttr.trim();
      }

      const clone = el.cloneNode(true);
      const toRemove = clone.querySelectorAll('i, svg, em, span.icon, [class*="icon"]');
      toRemove.forEach(r => r.remove());

      let title = clone.textContent.trim();
      title = title.replace(/\s+/g, ' ');
      if (title) return title;
    }
  }

  return null;
}

// Boundary-aware matching (prevents "Java" matching "JavaScript", "React" matching "Reactive", etc.)
function matchesTerm(haystack, term) {
  if (!haystack || !term) return false;
  const h = haystack.toLowerCase().trim();
  const t = term.toLowerCase().trim();
  if (h === t) return true;

  try {
    const escaped = t.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    const regex = new RegExp('(^|[^a-zA-Z0-9+#])' + escaped + '([^a-zA-Z0-9+#]|$)', 'i');
    return regex.test(h);
  } catch (e) {
    return h.includes(t);
  }
}

// Check if a company name is on the blocklist
function isBlocked(companyName) {
  if (!companyName || blockedCompanies.length === 0) return false;
  const lowerName = companyName.toLowerCase().trim();
  
  return blockedCompanies.some(blocked => {
    if (!blocked) return false;
    return matchesTerm(lowerName, blocked);
  });
}

// React matches ReactJS and React.js. Front End matches Frontend.
// Java still does not match JavaScript. The extra letters must be js or jsx.
function matchesTitleTerm(haystack, term) {
  if (matchesTerm(haystack, term)) return true;
  const compact = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9+#]+/g, '');
  const wanted = compact(term);
  if (!wanted) return false;
  const words = String(haystack || '').toLowerCase().match(/[a-z0-9+#]+/g) || [];
  const pieces = [];
  for (let i = 0; i < words.length; i++) {
    pieces.push(words[i]);
    if (i + 1 < words.length) pieces.push(words[i] + words[i + 1]);
  }
  return pieces.some(piece => {
    if (piece === wanted) return true;
    const rest = piece.startsWith(wanted) ? piece.slice(wanted.length) : '';
    return rest === 'js' || rest === 'jsx';
  });
}

function termMatchesText(text, term, aliases, looseTitle) {
  if (!text || !term) return false;
  if (looseTitle ? matchesTitleTerm(text, term) : matchesTerm(text, term)) return true;
  if (!aliases) return false;
  const list = aliases[String(term).toLowerCase().trim()];
  return !!(list && list.some(alias => matchesTerm(text, alias)));
}

function workModeParts(cardElement) {
  if (!cardElement || typeof cardElement.querySelectorAll !== 'function') return [];
  const modes = [];
  const modeEls = cardElement.querySelectorAll('[class*="work-mode"], [class*="workMode"], [class*="wfh"], [class*="mode"], .ni-job-tuple-icon-srp-wfh');
  modeEls.forEach(el => {
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (text) modes.push(text);
  });
  return modes;
}

function splitPlaceParts(text) {
  const raw = (text || '').trim();
  if (!raw) return [];
  const parts = raw.split(/\s*[/|,]\s*/).map(part => part.trim()).filter(Boolean);
  return parts.length ? parts : [raw];
}

// Titles: Only show limits the list, then Hide still removes a match.
// Cities with Only show set: a posting that lists several cities stays when one of them is in Only show.
// Cities with Only show empty: any hidden city removes the job.
function fieldShouldHide(rawText, onlyShowTerms, hideTerms, options) {
  const opts = options || {};
  const aliases = opts.aliases || null;
  const chunks = [(rawText || '').trim()];
  (opts.extraParts || []).forEach(extra => {
    const clean = (extra || '').trim();
    if (clean) chunks.push(clean);
  });
  const haystack = chunks.filter(Boolean).join(' ');

  const onlyShow = (onlyShowTerms || []).filter(Boolean);
  const hideList = (hideTerms || []).filter(Boolean);
  const matchedHide = (text) => hideList.find(term => termMatchesText(text, term, aliases, opts.looseTitle));
  const matchesOnly = (text) => onlyShow.some(term => termMatchesText(text, term, aliases, opts.looseTitle));

  if (!haystack) {
    if (onlyShow.length > 0) {
      return { hide: true, reason: opts.missReason || 'Not in Only show' };
    }
    return { hide: false, reason: '' };
  }

  if (opts.splitPlaces && onlyShow.length > 0) {
    const parts = splitPlaceParts(rawText);
    (opts.extraParts || []).forEach(extra => {
      const clean = (extra || '').trim();
      if (clean) parts.push(clean);
    });
    const wanted = parts.filter(part => matchesOnly(part));
    if (wanted.length === 0) {
      return { hide: true, reason: opts.missReason || 'Not in Only show' };
    }
    if (wanted.some(part => !matchedHide(part))) {
      return { hide: false, reason: '' };
    }
    const matched = matchedHide(wanted.join(' '));
    return { hide: true, reason: opts.hideReason ? opts.hideReason(matched || '') : `Hidden: ${matched || ''}` };
  }

  if (onlyShow.length > 0 && !matchesOnly(haystack)) {
    return { hide: true, reason: opts.missReason || 'Not in Only show' };
  }

  const matched = matchedHide(haystack);
  if (matched) {
    return { hide: true, reason: opts.hideReason ? opts.hideReason(matched) : `Hidden: ${matched}` };
  }
  return { hide: false, reason: '' };
}

// Inject the Block button next to the company name in the card
function injectBlockButton(card, companyName) {
  if (card.querySelector('.naukri-block-comp-btn')) return;

  const selectors = [
    'a.comp-name',
    'a.subTitle',
    '.companyInfo a.subTitle',
    '[class*="comp-name"]',
    '[class*="company-name"]',
    'a[href*="/careers"]',
    '.company-name'
  ];

  let compEl = null;
  for (const selector of selectors) {
    compEl = card.querySelector(selector);
    if (compEl) break;
  }

  if (!compEl) return;

  const btn = document.createElement('button');
  btn.className = 'naukri-block-btn naukri-block-comp-btn';
  btn.title = `Block all postings from ${companyName}`;
  btn.type = 'button';
  btn.innerHTML = `
    <svg viewBox="0 0 24 24" width="10" height="10" stroke="currentColor" stroke-width="2.5" fill="none" class="naukri-block-icon">
      <circle cx="12" cy="12" r="10"/>
      <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
    </svg>
    <span>Block</span>
  `;

  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    addCompanyToBlocklist(companyName);
  });

  compEl.parentNode.insertBefore(btn, compEl.nextSibling);
}

// Inject the Exclude Loc button next to the location in the card
function injectLocationBlockButton(card, locationStr) {
  if (card.querySelector('.naukri-block-loc-btn')) return;

  const selectors = [
    'span.loc-wrap',
    'span.locWdth',
    'span.loc',
    '[class*="locWdth"]',
    'span[class*="location"]',
    'li.location',
    '.location'
  ];

  let locEl = null;
  for (const selector of selectors) {
    locEl = card.querySelector(selector);
    if (locEl) break;
  }

  if (!locEl) return;

  const btn = document.createElement('button');
  btn.className = 'naukri-block-btn naukri-block-loc-btn';
  btn.title = `Hide jobs that mention this city`;
  btn.type = 'button';
  btn.innerHTML = `
    <svg viewBox="0 0 24 24" width="10" height="10" stroke="currentColor" stroke-width="2.5" fill="none" class="naukri-block-icon">
      <path d="M12 2a8 8 0 0 0-8 8c0 5.25 8 12 8 12s8-6.75 8-12a8 8 0 0 0-8-8z"/>
      <circle cx="12" cy="10" r="3"/>
      <line x1="4" y1="4" x2="20" y2="20"/>
    </svg>
    <span>Hide place</span>
  `;

  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    handleLocationBlockClick(locationStr, btn);
  });

  locEl.parentNode.insertBefore(btn, locEl.nextSibling);
}

// Handle clicking the Exclude Location button
function handleLocationBlockClick(locationText, btn) {
  closeActivePopover();

  const rawParts = locationText.split(/[,/|]/).map(part => part.trim().replace(/^(hybrid|remote|work from home|wfh)\s*[-–—:]\s*/i, '').trim()).filter(part => part.length > 1);
  const cities = [...new Set(rawParts)];

  if (cities.length <= 1) {
    addLocationToBlocklist(cities[0] || locationText);
    return;
  }

  const popover = document.createElement('div');
  popover.className = 'naukri-loc-popover';

  const title = document.createElement('div');
  title.className = 'naukri-loc-popover-title';
  title.textContent = 'Hide which place?';
  popover.appendChild(title);

  const chipsContainer = document.createElement('div');
  chipsContainer.className = 'naukri-loc-popover-chips';

  cities.forEach(city => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'naukri-loc-chip';
    chip.textContent = city;
    chip.addEventListener('click', (e) => {
      e.stopPropagation();
      closeActivePopover();
      addLocationToBlocklist(city);
    });
    chipsContainer.appendChild(chip);
  });

  const allChip = document.createElement('button');
  allChip.type = 'button';
  allChip.className = 'naukri-loc-chip all';
  allChip.textContent = 'Hide all';
  allChip.addEventListener('click', (e) => {
    e.stopPropagation();
    closeActivePopover();
    chrome.storage.local.get({ blockedLocations: [] }, (result) => {
      const list = result.blockedLocations || [];
      const additions = cities.filter(city => !list.some(loc => loc.toLowerCase() === city.toLowerCase()));
      chrome.storage.local.set({ blockedLocations: [...list, ...additions] });
    });
    showToast(`Hid all ${cities.length} cities`);
    scanPage();
  });
  chipsContainer.appendChild(allChip);

  popover.appendChild(chipsContainer);

  const rect = btn.getBoundingClientRect();
  popover.style.top = `${window.scrollY + rect.bottom + 4}px`;
  popover.style.left = `${window.scrollX + rect.left}px`;

  document.body.appendChild(popover);

  const dismissHandler = (e) => {
    if (!popover.contains(e.target) && e.target !== btn) {
      closeActivePopover();
    }
  };

  activePopoverCleanup = () => {
    popover.remove();
    document.removeEventListener('click', dismissHandler);
  };

  setTimeout(() => {
    document.addEventListener('click', dismissHandler);
  }, 10);
}

// Inject Exclude Title button next to job title in the card
function injectTitleBlockButton(card, titleStr) {
  if (card.querySelector('.naukri-block-title-btn')) return;

  const selectors = [
    'a.title',
    'a[class*="title"]',
    '.job-title',
    '.title',
    'h2 a',
    'a[href*="/job-listings-"]'
  ];

  let titleEl = null;
  for (const selector of selectors) {
    titleEl = card.querySelector(selector);
    if (titleEl) break;
  }

  if (!titleEl) return;

  const btn = document.createElement('button');
  btn.className = 'naukri-block-btn naukri-block-title-btn';
  btn.title = `Hide jobs whose title has this word. Java does not hide JavaScript.`;
  btn.type = 'button';
  btn.innerHTML = `
    <svg viewBox="0 0 24 24" width="10" height="10" stroke="currentColor" stroke-width="2.5" fill="none" class="naukri-block-icon">
      <rect x="2" y="7" width="20" height="14" rx="2" ry="2"/>
      <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>
    </svg>
    <span>Hide word</span>
  `;

  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    handleTitleBlockClick(titleStr, btn);
  });

  titleEl.parentNode.insertBefore(btn, titleEl.nextSibling);
}

// Handle clicking Exclude Title button
function handleTitleBlockClick(titleText, btn) {
  closeActivePopover();

  const tokens = titleText.match(/C\+\+|C#|\.NET|[a-zA-Z0-9]+(?:\.[a-zA-Z0-9]+)*/gi) || [];
  const rawWords = tokens
    .map(w => w.trim())
    .filter(w => (w.length >= 2 || w === 'C' || w === 'R') && !TITLE_STOP_WORDS.has(w.toLowerCase()));

  const seen = new Set();
  const keywords = [];
  for (const word of rawWords) {
    const lower = word.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      keywords.push(word);
    }
  }

  if (keywords.length === 0) {
    keywords.push(titleText);
  }

  const popover = document.createElement('div');
  popover.className = 'naukri-loc-popover';

  const titleEl = document.createElement('div');
  titleEl.className = 'naukri-loc-popover-title';
  titleEl.textContent = 'Hide which word?';
  popover.appendChild(titleEl);

  const chipsContainer = document.createElement('div');
  chipsContainer.className = 'naukri-loc-popover-chips';

  keywords.slice(0, 8).forEach(kw => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'naukri-loc-chip title';
    chip.textContent = kw;
    chip.addEventListener('click', (e) => {
      e.stopPropagation();
      closeActivePopover();
      addTitleToBlocklist(kw);
    });
    chipsContainer.appendChild(chip);
  });

  popover.appendChild(chipsContainer);

  // Quick Target Option
  const targetDivider = document.createElement('div');
  targetDivider.className = 'naukri-loc-popover-title';
  targetDivider.style.marginTop = '6px';
  targetDivider.textContent = 'Or only show this word:';
  popover.appendChild(targetDivider);

  const targetChipsContainer = document.createElement('div');
  targetChipsContainer.className = 'naukri-loc-popover-chips';

  keywords.slice(0, 4).forEach(kw => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'naukri-loc-chip';
    chip.style.borderColor = 'rgba(16, 185, 129, 0.3)';
    chip.style.backgroundColor = 'rgba(16, 185, 129, 0.15)';
    chip.style.color = '#6ee7b7';
    chip.textContent = `Only show "${kw}"`;
    chip.addEventListener('click', (e) => {
      e.stopPropagation();
      closeActivePopover();
      addTitleToTarget(kw);
    });
    targetChipsContainer.appendChild(chip);
  });

  popover.appendChild(targetChipsContainer);

  const rect = btn.getBoundingClientRect();
  popover.style.top = `${window.scrollY + rect.bottom + 4}px`;
  popover.style.left = `${window.scrollX + rect.left}px`;

  document.body.appendChild(popover);

  const dismissHandler = (e) => {
    if (!popover.contains(e.target) && e.target !== btn) {
      closeActivePopover();
    }
  };

  activePopoverCleanup = () => {
    popover.remove();
    document.removeEventListener('click', dismissHandler);
  };

  setTimeout(() => {
    document.addEventListener('click', dismissHandler);
  }, 10);
}

// Extract job ID from card element
function getJobId(card) {
  if (card.dataset.jobId) return card.dataset.jobId;
  const link = card.querySelector('a[href*="/job-listings-"], a.title');
  if (link && link.href) {
    const m = link.href.match(/-(\d{8,14})(?:\?|$)/) || link.href.match(/jobId=(\d+)/) || link.href.match(/-(\d+)(?:\?|$)/);
    if (m) {
      card.dataset.jobId = m[1];
      return m[1];
    }
  }
  if (card.id) {
    const m = card.id.match(/\d{8,14}/);
    if (m) {
      card.dataset.jobId = m[0];
      return m[0];
    }
  }
  const custId = card.getAttribute('cust-id');
  if (custId) {
    card.dataset.jobId = custId;
    return custId;
  }
  return null;
}

// Inject exact applicant count, openings, and views badge
function injectCardStats(card, stats) {
  let statsEl = card.querySelector('.naukri-card-stats');
  if (!statsEl) {
    statsEl = document.createElement('div');
    statsEl.className = 'naukri-card-stats';
    const targetParent = card.querySelector('.job-desc, .row3, .row2, .companyInfo') || card;
    if (targetParent !== card && targetParent.parentNode) {
      targetParent.parentNode.insertBefore(statsEl, targetParent.nextSibling);
    } else {
      card.appendChild(statsEl);
    }
  }

  const parts = [];
  if (stats.applyCount !== undefined) {
    parts.push(`<span class="naukri-stat-badge applicants" title="Exact Applicants from Naukri API">👥 <strong>${Number(stats.applyCount).toLocaleString()}</strong> applicants</span>`);
  }
  if (stats.vacancy !== undefined && stats.vacancy > 0) {
    parts.push(`<span class="naukri-stat-badge openings" title="Openings">🎯 <strong>${stats.vacancy}</strong> opening${stats.vacancy > 1 ? 's' : ''}</span>`);
  }
  if (stats.views) {
    parts.push(`<span class="naukri-stat-badge views" title="Total Views">👁️ ${Number(stats.views).toLocaleString()} views</span>`);
  }

  statsEl.innerHTML = parts.join('');
}

// Helper to parse and format exact job posting dates with time and age warnings
function formatJobDate(rawDate) {
  if (!rawDate) return null;
  let d;
  if (typeof rawDate === 'number' || /^\d+$/.test(rawDate)) {
    let num = Number(rawDate);
    if (num < 10000000000) {
      num *= 1000; // Convert unix seconds timestamp to milliseconds
    }
    d = new Date(num);
  } else if (typeof rawDate === 'string') {
    const s = rawDate.trim();
    if (!s.includes('Z') && !/[+-]\d{2}:?\d{2}$/.test(s)) {
      d = new Date(s.replace(' ', 'T') + '+05:30');
    } else {
      d = new Date(s);
    }
  } else {
    d = new Date(rawDate);
  }
  if (isNaN(d.getTime())) return null;

  const now = new Date();
  const diffMs = Math.max(0, now.getTime() - d.getTime());
  const diffMins = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const timeStr = `${hours}:${minutes} ${ampm}`;
  const formattedDate = `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}, ${timeStr}`;

  let ageStr = '';
  if (diffMins < 1) {
    ageStr = '(just now)';
  } else if (diffMins < 60) {
    ageStr = `(${diffMins} min${diffMins === 1 ? '' : 's'} ago)`;
  } else if (diffHours < 24) {
    ageStr = `(${diffHours} hour${diffHours === 1 ? '' : 's'} ago)`;
  } else if (diffDays === 1) {
    ageStr = '(1 day ago)';
  } else if (diffDays > 1 && diffDays <= 30) {
    ageStr = `(${diffDays} days ago)`;
  } else if (diffDays > 30) {
    ageStr = `(⚠️ ${diffDays} days ago)`;
  }

  return { formattedDate, ageStr, diffDays };
}

// Update individual job card / recommended card dates using each card's specific createdDate
function updateJobCardDates() {
  syncFromDomBridge();
  const cards = document.querySelectorAll(CARD_SELECTORS.join(', '));
  for (const card of cards) {
    const jobId = card.getAttribute('data-job-id') || getJobId(card);
    if (!jobId || !jobStatsMap.has(jobId)) continue;

    const stats = jobStatsMap.get(jobId);
    if (!stats || !stats.createdDate) continue;

    const dateInfo = formatJobDate(stats.createdDate);
    if (!dateInfo) continue;

    let valueSpan = card.querySelector('.job-post-day, [class*="job-post-day"], [class*="posted-date"] span, [class*="postedDate"] span');
    if (!valueSpan) {
      const postedLabel = [...card.querySelectorAll('label, span')].find(el => /^Posted\s*:?$/i.test(el.textContent.trim()));
      if (postedLabel) {
        valueSpan = postedLabel.nextElementSibling || postedLabel.querySelector('span');
      }
    }

    if (valueSpan && (!valueSpan.dataset.bnFormatted || valueSpan.dataset.bnJobId !== jobId)) {
      valueSpan.dataset.bnFormatted = "true";
      valueSpan.dataset.bnJobId = jobId;
      valueSpan.textContent = `${dateInfo.formattedDate} ${dateInfo.ageStr}`.trim();
      if (dateInfo.diffDays > 60) {
        valueSpan.style.color = '#ef4444';
        valueSpan.style.fontWeight = '600';
      } else if (dateInfo.diffDays > 30) {
        valueSpan.style.color = '#f59e0b';
        valueSpan.style.fontWeight = '600';
      } else {
        valueSpan.style.color = '';
        valueSpan.style.fontWeight = '';
      }
    }
  }
}

// Update rounded applicant text, exact date, views, and badges on job details page
function updateJobDetailsPage() {
  syncFromDomBridge();
  const urlMatch = window.location.pathname.match(/-(\d{8,14})(?:\?|$)/) || window.location.href.match(/jobId=(\d+)/);
  const currentUrlJobId = urlMatch ? urlMatch[1] : null;

  let stats = null;
  if (currentUrlJobId && jobStatsMap.has(currentUrlJobId)) {
    stats = jobStatsMap.get(currentUrlJobId);
  } else if (latestActiveJobStats && (!currentUrlJobId || !latestActiveJobStats.jobId || latestActiveJobStats.jobId === currentUrlJobId)) {
    stats = latestActiveJobStats;
  }
  if (!stats) return;

  // 1. Exact applicant count (if applyCount is present)
  if (stats.applyCount !== undefined) {
    const formatted = Number(stats.applyCount).toLocaleString();
    const statsContainer = document.querySelector('[class*="jd-stats"]');
    let updated = false;

    if (statsContainer) {
      const applLabel = [...statsContainer.querySelectorAll('label')].find(el => /applicant/i.test(el.textContent.trim()));
      if (applLabel) {
        const valSpan = applLabel.nextElementSibling;
        if (valSpan && valSpan.tagName === 'SPAN' && !valSpan.classList.contains('better-naukri-views')) {
          valSpan.dataset.bnFormatted = "true";
          valSpan.dataset.bnJobId = stats.jobId || "";
          if (valSpan.textContent !== formatted) valSpan.textContent = formatted;
          updated = true;
        }
      }
    }

    if (!updated) {
      // Scoped search within main header or container, strictly ignoring any other job cards/sidebars
      const headerContainer = document.querySelector('[class*="jd-header"], [class*="jhc"], [class*="top-header"], [class*="jd-container"]') || document.body;
      const walker = document.createTreeWalker(headerContainer, NodeFilter.SHOW_TEXT, null, false);
      let node;
      while ((node = walker.nextNode())) {
        const parent = node.parentElement;
        if (!parent || parent.closest('article, [class*="card"], [class*="tuple"], [data-job-id], [class*="similar"], [class*="recom"], [class*="rec-"], aside, .better-naukri-views')) {
          continue;
        }

        const text = node.nodeValue;
        if (!text || text.length < 2) continue;

        if (/(?:\d+\+|Less than \d+)\s*Applicants/i.test(text)) {
          node.nodeValue = text.replace(/(?:\d+\+|Less than \d+)\s*Applicants/gi, `${formatted} Applicants`);
        } else if (/Applicants\s*:\s*(?:\d+\+|Less than \d+)/i.test(text)) {
          node.nodeValue = text.replace(/Applicants\s*:\s*(?:\d+\+|Less than \d+)/gi, `Applicants: ${formatted}`);
        } else if (/^\s*(?:\d+\+|Less than \d+)\s*$/i.test(text)) {
          const container = parent.closest('[class*="stat"], [class*="appl"], [class*="jhc"]') || parent.parentElement;
          const containerText = container ? container.textContent : parent.textContent;
          const prevText = parent.previousElementSibling?.textContent || '';
          if (/applicant/i.test(containerText) || /applicant/i.test(prevText)) {
            node.nodeValue = node.nodeValue.replace(/(?:\d+\+|Less than \d+)/i, formatted);
          }
        }
      }
    }
  }

  // 2. Exact Posted Date & Stale Job Detection (if createdDate is present)
  if (stats.createdDate) {
    const dateInfo = formatJobDate(stats.createdDate);
    if (dateInfo) {
      const statsContainer = document.querySelector('[class*="jd-stats"]');
      let targetLabel = null;
      if (statsContainer) {
        targetLabel = [...statsContainer.querySelectorAll('label')].find(el => /^Posted\s*:?$/i.test(el.textContent.trim()));
      }

      if (!targetLabel) {
        const header = document.querySelector('[class*="jd-header"], [class*="jhc"], [class*="top-header"]');
        if (header) {
          targetLabel = [...header.querySelectorAll('label')].find(el =>
            /^Posted\s*:?$/i.test(el.textContent.trim()) &&
            !el.closest('article, [class*="card"], [class*="tuple"], [data-job-id], [class*="similar"], [class*="recom"], [class*="rec-"], aside, .better-naukri-views')
          );
        }
      }

      if (targetLabel) {
        const valueSpan = targetLabel.nextElementSibling;
        if (valueSpan && valueSpan.tagName === 'SPAN' && !valueSpan.classList.contains('better-naukri-views')) {
          if (!valueSpan.dataset.bnFormatted || valueSpan.dataset.bnJobId !== stats.jobId) {
            valueSpan.dataset.bnFormatted = "true";
            valueSpan.dataset.bnJobId = stats.jobId || "";
            valueSpan.textContent = `${dateInfo.formattedDate} ${dateInfo.ageStr}`.trim();
            if (dateInfo.diffDays > 60) {
              valueSpan.style.color = '#ef4444';
              valueSpan.style.fontWeight = '600';
            } else if (dateInfo.diffDays > 30) {
              valueSpan.style.color = '#f59e0b';
              valueSpan.style.fontWeight = '600';
            } else {
              valueSpan.style.color = '';
              valueSpan.style.fontWeight = '';
            }
          }
        }
      }
    }
  }

  // 3. Stats container updates: Views & Meta Badges (Direct/Agency, KYC)
  const statsContainer = document.querySelector('[class*="jd-stats"]');
  if (statsContainer) {
    // Views
    if (stats.views) {
      let viewStat = statsContainer.querySelector('.better-naukri-views');
      if (!viewStat) {
        viewStat = document.createElement('span');
        viewStat.className = 'styles_jhc__stat__PgY67 better-naukri-views';
        statsContainer.appendChild(viewStat);
      }
      viewStat.innerHTML = `<label>Views: </label><span>${Number(stats.views).toLocaleString()}</span>`;
    }

    // Direct / Agency & KYC Badges
    const hasConsultant = stats.consultant !== null && stats.consultant !== undefined;
    const hasKyc = stats.isKycSuccessful !== null && stats.isKycSuccessful !== undefined;

    if (hasConsultant || hasKyc) {
      let badgesContainer = statsContainer.parentElement?.querySelector('.better-naukri-meta-badges');
      if (!badgesContainer) {
        badgesContainer = document.createElement('div');
        badgesContainer.className = 'better-naukri-meta-badges';
        statsContainer.parentNode.insertBefore(badgesContainer, statsContainer.nextSibling);
      }

      badgesContainer.innerHTML = '';

      if (stats.consultant === true) {
        const agencyBadge = document.createElement('span');
        agencyBadge.className = 'better-naukri-badge agency';
        agencyBadge.title = 'Third-Party Placement Agency / Staffing Firm';
        const clientText = stats.hiringFor ? ` • Hiring for: ${stats.hiringFor}` : '';
        agencyBadge.textContent = `💼 Recruitment Agency${clientText}`;
        badgesContainer.appendChild(agencyBadge);
      } else if (stats.consultant === false) {
        const directBadge = document.createElement('span');
        directBadge.className = 'better-naukri-badge direct';
        directBadge.title = 'Direct Company / Employer Posting';
        directBadge.textContent = '🏢 Direct Employer';
        badgesContainer.appendChild(directBadge);
      }

      if (stats.isKycSuccessful === true) {
        const kycBadge = document.createElement('span');
        kycBadge.className = 'better-naukri-badge kyc-verified';
        kycBadge.title = 'Company KYC is verified on Naukri';
        kycBadge.textContent = '✅ KYC Verified';
        badgesContainer.appendChild(kycBadge);
      } else if (stats.isKycSuccessful === false) {
        const unverifiedBadge = document.createElement('span');
        unverifiedBadge.className = 'better-naukri-badge kyc-unverified';
        unverifiedBadge.title = 'Recruiter has not completed KYC verification on Naukri';
        unverifiedBadge.textContent = '⚠️ Unverified Recruiter';
        badgesContainer.appendChild(unverifiedBadge);
      }
    }
  }
}

// Process a single job card element
function processCard(card) {
  const company = card.dataset.companyName || getCompanyName(card);
  const location = card.dataset.jobLocation || getJobLocation(card);
  const title = card.dataset.jobTitle || getJobTitle(card);

  card.dataset.naukriFiltered = "true";

  if (company) {
    card.dataset.companyName = company;
    injectBlockButton(card, company);
  }

  if (location) {
    card.dataset.jobLocation = location;
    injectLocationBlockButton(card, location);
  }

  if (title) {
    card.dataset.jobTitle = title;
    injectTitleBlockButton(card, title);
  }

  const jobId = getJobId(card);
  let cardStats = null;
  if (jobId && jobStatsMap.has(jobId)) {
    cardStats = jobStatsMap.get(jobId);
    injectCardStats(card, cardStats);
  }

  const companyBlocked = isBlocked(company);

  const locationDecision = fieldShouldHide(location, targetLocations, blockedLocations, {
    aliases: LOCATION_ALIASES,
    extraParts: workModeParts(card),
    splitPlaces: true,
    missReason: '📍 Not in Only show',
    hideReason: (term) => `📍 Hidden city: ${term}`
  });
  const locationBlocked = locationDecision.hide;
  const locationReason = locationDecision.reason;

  const titleDecision = fieldShouldHide(title, targetTitles, blockedTitles, {
    looseTitle: true,
    missReason: '💼 Not in Only show',
    hideReason: (term) => `💼 Hidden word: ${term}`
  });
  const titleBlocked = titleDecision.hide;
  const titleReason = titleDecision.reason;

  let ageBlocked = false;
  let ageReason = "";
  let jobAgeDays = null;

  if (maxAgeFilterEnabled && maxJobAgeDays > 0) {
    if (cardStats && cardStats.createdDate) {
      const dateInfo = formatJobDate(cardStats.createdDate);
      if (dateInfo && typeof dateInfo.diffDays === 'number') {
        jobAgeDays = dateInfo.diffDays;
      }
    }

    if (jobAgeDays === null) {
      const dateEl = card.querySelector('.job-post-day, [class*="job-post-day"], [class*="posted-date"] span, [class*="postedDate"] span');
      if (dateEl) {
        const text = dateEl.textContent || '';
        const dayMatch = text.match(/(\d+)(\+?)\s*Days?\s*Ago/i);
        const weekMatch = text.match(/(\d+)\+?\s*Weeks?\s*Ago/i);
        const monthMatch = text.match(/(\d+)\+?\s*Months?\s*Ago/i);
        if (dayMatch) {
          jobAgeDays = parseInt(dayMatch[1], 10) + (dayMatch[2] ? 1 : 0);
        } else if (weekMatch) {
          jobAgeDays = parseInt(weekMatch[1], 10) * 7;
        } else if (monthMatch) {
          jobAgeDays = parseInt(monthMatch[1], 10) * 30;
        } else if (/30\+\s*Days/i.test(text)) {
          jobAgeDays = 31;
        }
      }
    }

    if (typeof jobAgeDays === 'number' && jobAgeDays > maxJobAgeDays) {
      ageBlocked = true;
      ageReason = `📅 Older than ${maxJobAgeDays} days (${jobAgeDays}d old)`;
    }
  }

  if (filterEnabled && (companyBlocked || locationBlocked || titleBlocked || ageBlocked)) {
    card.classList.add('naukri-blocked-card');

    const reasons = [];
    if (companyBlocked) reasons.push(`🏢 ${company}`);
    if (locationBlocked) reasons.push(locationReason);
    if (titleBlocked) reasons.push(titleReason);
    if (ageBlocked) reasons.push(ageReason);

    card.setAttribute('data-blocked-badge', `🚫 ${reasons.join(' • ')}`);
    card.dataset.blockedCompanyFlag = companyBlocked ? "true" : "false";
    card.dataset.blockedLocationFlag = locationBlocked ? "true" : "false";
    card.dataset.blockedTitleFlag = titleBlocked ? "true" : "false";
    card.dataset.blockedTitleReason = titleReason || "";
    card.dataset.blockedAgeFlag = ageBlocked ? "true" : "false";
    card.dataset.blockedAgeReason = ageReason || "";
  } else {
    card.classList.remove('naukri-blocked-card');
    card.removeAttribute('data-blocked-badge');
    delete card.dataset.blockedCompanyFlag;
    delete card.dataset.blockedLocationFlag;
    delete card.dataset.blockedTitleFlag;
    delete card.dataset.blockedTitleReason;
    delete card.dataset.blockedAgeFlag;
    delete card.dataset.blockedAgeReason;
  }
}

// Scan all matching elements in the DOM
function scanPage() {
  syncFromDomBridge();
  const selector = CARD_SELECTORS.join(', ');
  const cards = document.querySelectorAll(selector);
  cards.forEach(processCard);
  updateCardRevealStates();
  createOrUpdateWidget();
}

// Create or update the floating stats widget in the bottom-right
function createOrUpdateWidget() {
  const totalSavedRules = blockedCompanies.length + blockedLocations.length + blockedTitles.length + targetLocations.length + targetTitles.length;

  if (!widgetElement) {
    widgetElement = document.createElement('div');
    widgetElement.id = 'naukri-filter-widget';
    widgetElement.className = 'naukri-filter-widget';
    
    widgetElement.innerHTML = `
      <div class="naukri-widget-header" id="naukri-widget-header">
        <div class="naukri-widget-title">
          <span class="naukri-widget-icon" id="naukri-widget-icon">🚫</span>
          <span class="naukri-widget-count" id="naukri-widget-count">0 jobs filtered</span>
        </div>
        <div class="naukri-widget-header-right">
          <button id="naukri-widget-quick-resume" class="naukri-header-resume-btn" type="button" style="display:none;" title="Click to resume filtering">Resume</button>
          <span class="naukri-widget-arrow" id="naukri-widget-arrow">▲</span>
        </div>
      </div>
      <div class="naukri-widget-body" id="naukri-widget-body">
        <div class="naukri-widget-label" id="naukri-widget-label">Filtered on this page:</div>
        <div class="naukri-widget-list" id="naukri-widget-list"></div>
        <div class="naukri-widget-actions">
          <button id="naukri-widget-toggle" class="naukri-widget-btn secondary">Show Blocked</button>
          <button id="naukri-widget-pause" class="naukri-widget-btn pause">Pause</button>
          <button id="naukri-widget-settings" class="naukri-widget-btn primary">Manage</button>
        </div>
      </div>
    `;
    
    document.body.appendChild(widgetElement);

    const header = widgetElement.querySelector('#naukri-widget-header');
    header.addEventListener('click', (e) => {
      if (e.target.closest('#naukri-widget-quick-resume')) return;
      widgetElement.classList.toggle('expanded');
    });

    const quickResumeBtn = widgetElement.querySelector('#naukri-widget-quick-resume');
    quickResumeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      chrome.storage.local.set({ filterEnabled: true }, () => {
        showToast('Filtering resumed');
      });
    });

    const toggleBtn = widgetElement.querySelector('#naukri-widget-toggle');
    toggleBtn.addEventListener('click', () => {
      const isShowing = document.body.classList.toggle('naukri-show-blocked-cards');
      toggleBtn.textContent = isShowing ? 'Hide Blocked' : 'Show Blocked';
      toggleBtn.classList.toggle('active', isShowing);
    });

    const pauseBtn = widgetElement.querySelector('#naukri-widget-pause');
    pauseBtn.addEventListener('click', () => {
      const nextState = !filterEnabled;
      chrome.storage.local.set({ filterEnabled: nextState }, () => {
        if (nextState) {
          showToast('Filtering resumed');
        } else {
          showToast('Filtering paused. All jobs visible.', 'Resume', () => {
            chrome.storage.local.set({ filterEnabled: true });
          });
        }
      });
    });

    const settingsBtn = widgetElement.querySelector('#naukri-widget-settings');
    settingsBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ action: "open_options" });
    });
  }

  const countEl = widgetElement.querySelector('#naukri-widget-count');
  const iconEl = widgetElement.querySelector('#naukri-widget-icon');
  const quickResumeBtn = widgetElement.querySelector('#naukri-widget-quick-resume');
  const pauseBtn = widgetElement.querySelector('#naukri-widget-pause');
  const toggleBtn = widgetElement.querySelector('#naukri-widget-toggle');
  const labelEl = widgetElement.querySelector('#naukri-widget-label');
  const listEl = widgetElement.querySelector('#naukri-widget-list');

  // Handle paused filter state
  if (!filterEnabled) {
    try {
      chrome.runtime.sendMessage({ action: "update_tab_badge", count: 0, filterEnabled }, () => {
        if (chrome.runtime.lastError) {}
      });
    } catch (e) {}
    widgetElement.classList.add('paused');
    iconEl.textContent = '⏸️';
    countEl.textContent = 'Filter Paused';
    quickResumeBtn.style.display = 'inline-flex';
    pauseBtn.textContent = 'Resume Filter';
    pauseBtn.className = 'naukri-widget-btn resume';
    toggleBtn.style.display = 'none';

    labelEl.textContent = 'Status:';
    listEl.innerHTML = `
      <div class="naukri-widget-paused-info">
        <p><strong>Filtering is paused.</strong> All jobs are visible.</p>
        <p style="margin-top: 6px; font-size: 11px; opacity: 0.85;">${totalSavedRules} saved rule${totalSavedRules === 1 ? '' : 's'}. Nothing is hidden while this is paused.</p>
      </div>
    `;

    if (totalSavedRules === 0) {
      widgetElement.classList.add('empty');
    } else {
      widgetElement.classList.remove('empty');
    }
    return;
  }

  // Active filter state
  widgetElement.classList.remove('paused');
  iconEl.textContent = '🚫';
  quickResumeBtn.style.display = 'none';
  pauseBtn.textContent = 'Pause';
  pauseBtn.className = 'naukri-widget-btn pause';
  toggleBtn.style.display = 'inline-flex';
  labelEl.textContent = 'Filtered on this page:';

  const blockedCards = document.querySelectorAll('.naukri-blocked-card');
  const count = blockedCards.length;

  countEl.textContent = `${count} job${count === 1 ? '' : 's'} filtered`;

  try {
    chrome.runtime.sendMessage({ action: "update_tab_badge", count, filterEnabled }, () => {
      if (chrome.runtime.lastError) {} // Ignore if background service worker is inactive
    });
  } catch (e) {}

  if (count === 0) {
    widgetElement.classList.add('empty');
  } else {
    widgetElement.classList.remove('empty');
  }

  // Group counts for summary list
  const companyCounts = {};
  const locationCounts = {};
  const titleCounts = {};
  let ageCount = 0;

  blockedCards.forEach(card => {
    const compBlocked = card.dataset.blockedCompanyFlag === "true";
    const locBlocked = card.dataset.blockedLocationFlag === "true";
    const titleBlocked = card.dataset.blockedTitleFlag === "true";
    const ageBlocked = card.dataset.blockedAgeFlag === "true";
    const titleReason = card.dataset.blockedTitleReason;

    const comp = card.dataset.companyName;
    const loc = card.dataset.jobLocation;

    if (compBlocked && comp) {
      companyCounts[comp] = (companyCounts[comp] || 0) + 1;
    }
    if (locBlocked && loc) {
      locationCounts[loc] = (locationCounts[loc] || 0) + 1;
    }
    if (titleBlocked && titleReason) {
      titleCounts[titleReason] = (titleCounts[titleReason] || 0) + 1;
    }
    if (ageBlocked) {
      ageCount++;
    }
  });

  listEl.innerHTML = '';
  const sortedCompanies = Object.entries(companyCounts).sort((a, b) => b[1] - a[1]);
  const sortedLocations = Object.entries(locationCounts).sort((a, b) => b[1] - a[1]);
  const sortedTitles = Object.entries(titleCounts).sort((a, b) => b[1] - a[1]);

  function renderWidgetItem(label, count, typeClass, revealKey, titleText) {
    const item = document.createElement('div');
    item.className = 'naukri-widget-list-item';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'naukri-item-name';
    nameSpan.title = titleText || label;
    nameSpan.textContent = label;

    const rightWrap = document.createElement('div');
    rightWrap.className = 'naukri-item-actions';

    const countSpan = document.createElement('span');
    countSpan.className = `naukri-item-count ${typeClass}`.trim();
    countSpan.textContent = String(count);

    const isRevealed = sessionRevealedItems.has(revealKey);
    const eyeBtn = document.createElement('button');
    eyeBtn.type = 'button';
    eyeBtn.className = 'naukri-item-eye-btn' + (isRevealed ? ' active' : '');
    eyeBtn.title = isRevealed ? `Re-hide ${label}` : `Show ${label} on this page`;
    eyeBtn.innerHTML = isRevealed ? EYE_OPEN_SVG : EYE_OFF_SVG;
    eyeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleSessionReveal(revealKey);
    });

    rightWrap.appendChild(countSpan);
    rightWrap.appendChild(eyeBtn);

    item.appendChild(nameSpan);
    item.appendChild(rightWrap);
    listEl.appendChild(item);
  }

  if (sortedCompanies.length === 0 && sortedLocations.length === 0 && sortedTitles.length === 0 && ageCount === 0) {
    const emptyMsg = document.createElement('div');
    emptyMsg.className = 'naukri-empty-list-msg';
    emptyMsg.textContent = 'No blocked jobs visible on this page.';
    listEl.appendChild(emptyMsg);
  } else {
    sortedCompanies.forEach(([company, num]) => {
      renderWidgetItem(`🏢 ${company}`, num, '', `company:${company}`, `Company: ${company}`);
    });

    sortedLocations.forEach(([loc, num]) => {
      renderWidgetItem(`📍 ${loc}`, num, 'loc', `loc:${loc}`, `Location: ${loc}`);
    });

    sortedTitles.forEach(([reason, num]) => {
      renderWidgetItem(reason, num, 'title', `title:${reason}`, reason);
    });

    if (ageCount > 0) {
      renderWidgetItem(`📅 Stale (> ${maxJobAgeDays}d)`, ageCount, 'age', 'age:stale', `Stale postings older than ${maxJobAgeDays} days`);
    }
  }
}

// Storage helpers for companies
function addCompanyToBlocklist(companyName) {
  const cleanName = companyName.trim();
  if (!cleanName) return;

  chrome.storage.local.get({ blockedCompanies: [] }, (result) => {
    const list = result.blockedCompanies || [];
    const exists = list.some(c => c.toLowerCase() === cleanName.toLowerCase());
    
    if (!exists) {
      list.push(cleanName);
      chrome.storage.local.set({ blockedCompanies: list }, () => {
        blockedCompanies = list.map(c => c.toLowerCase().trim());
        showToast(`Blocked company: ${cleanName}`, 'Undo', () => {
          removeCompanyFromBlocklist(cleanName);
        });
        scanPage();
      });
    } else {
      showToast(`"${cleanName}" is already blocked`);
    }
  });
}

function removeCompanyFromBlocklist(companyName) {
  const cleanName = companyName.trim();
  chrome.storage.local.get({ blockedCompanies: [] }, (result) => {
    const list = (result.blockedCompanies || []).filter(c => c.toLowerCase() !== cleanName.toLowerCase());
    chrome.storage.local.set({ blockedCompanies: list }, () => {
      blockedCompanies = list.map(c => c.toLowerCase().trim());
      showToast(`Unblocked company: ${cleanName}`);
      
      const cards = document.querySelectorAll('[data-naukri-filtered]');
      cards.forEach(card => card.removeAttribute('data-naukri-filtered'));
      scanPage();
    });
  });
}

// Storage helpers for locations
function addLocationToBlocklist(locationName, triggerScan = true) {
  const cleanName = locationName.trim();
  if (!cleanName) return;

  chrome.storage.local.get({ blockedLocations: [] }, (result) => {
    const list = result.blockedLocations || [];
    const exists = list.some(l => l.toLowerCase() === cleanName.toLowerCase());

    if (!exists) {
      list.push(cleanName);
      chrome.storage.local.set({ blockedLocations: list }, () => {
        blockedLocations = list.map(l => l.toLowerCase().trim());
        if (triggerScan) {
          showToast(`Hid ${cleanName}`, 'Undo', () => {
            removeLocationFromBlocklist(cleanName);
          });
          scanPage();
        }
      });
    } else if (triggerScan) {
      showToast(`${cleanName} is already hidden`);
    }
  });
}

function removeLocationFromBlocklist(locationName) {
  const cleanName = locationName.trim();
  chrome.storage.local.get({ blockedLocations: [] }, (result) => {
    const list = (result.blockedLocations || []).filter(l => l.toLowerCase() !== cleanName.toLowerCase());
    chrome.storage.local.set({ blockedLocations: list }, () => {
      blockedLocations = list.map(l => l.toLowerCase().trim());
      showToast(`Showing ${cleanName} again`);

      const cards = document.querySelectorAll('[data-naukri-filtered]');
      cards.forEach(card => card.removeAttribute('data-naukri-filtered'));
      scanPage();
    });
  });
}

// Storage helpers for title keywords
function addTitleToBlocklist(keyword, triggerScan = true) {
  const cleanKeyword = keyword.trim();
  if (!cleanKeyword) return;

  chrome.storage.local.get({ blockedTitles: [] }, (result) => {
    const list = result.blockedTitles || [];
    const exists = list.some(k => k.toLowerCase() === cleanKeyword.toLowerCase());

    if (!exists) {
      list.push(cleanKeyword);
      chrome.storage.local.set({ blockedTitles: list }, () => {
        blockedTitles = list.map(k => k.toLowerCase().trim());
        if (triggerScan) {
          showToast(`Hid the word ${cleanKeyword}`, 'Undo', () => {
            removeTitleFromBlocklist(cleanKeyword);
          });
          scanPage();
        }
      });
    } else if (triggerScan) {
      showToast(`${cleanKeyword} is already hidden`);
    }
  });
}

function removeTitleFromBlocklist(keyword) {
  const cleanKeyword = keyword.trim();
  chrome.storage.local.get({ blockedTitles: [] }, (result) => {
    const list = (result.blockedTitles || []).filter(k => k.toLowerCase() !== cleanKeyword.toLowerCase());
    chrome.storage.local.set({ blockedTitles: list }, () => {
      blockedTitles = list.map(k => k.toLowerCase().trim());
      showToast(`Showing titles with ${cleanKeyword} again`);

      const cards = document.querySelectorAll('[data-naukri-filtered]');
      cards.forEach(card => card.removeAttribute('data-naukri-filtered'));
      scanPage();
    });
  });
}

// Storage helpers for target titles (allowlist)
function addTitleToTarget(keyword, triggerScan = true) {
  const cleanKeyword = keyword.trim();
  if (!cleanKeyword) return;

  chrome.storage.local.get({ targetTitles: [] }, (result) => {
    const list = result.targetTitles || [];
    const exists = list.some(k => k.toLowerCase() === cleanKeyword.toLowerCase());

    if (!exists) {
      list.push(cleanKeyword);
      chrome.storage.local.set({ targetTitles: list }, () => {
        targetTitles = list.map(k => k.toLowerCase().trim());
        if (triggerScan) {
          showToast(`Only showing titles with ${cleanKeyword}. Other titles are hidden.`, 'Undo', () => {
            removeTitleFromTarget(cleanKeyword);
          });
          scanPage();
        }
      });
    } else if (triggerScan) {
      showToast(`${cleanKeyword} is already in Only show`);
    }
  });
}

function removeTitleFromTarget(keyword) {
  const cleanKeyword = keyword.trim();
  chrome.storage.local.get({ targetTitles: [] }, (result) => {
    const list = (result.targetTitles || []).filter(k => k.toLowerCase() !== cleanKeyword.toLowerCase());
    chrome.storage.local.set({ targetTitles: list }, () => {
      targetTitles = list.map(k => k.toLowerCase().trim());
      showToast(`Removed ${cleanKeyword} from Only show`);

      const cards = document.querySelectorAll('[data-naukri-filtered]');
      cards.forEach(card => card.removeAttribute('data-naukri-filtered'));
      scanPage();
    });
  });
}

// Show a clean Toast UI notification
function showToast(message, actionText = null, actionCallback = null) {
  if (activeToast) {
    activeToast.remove();
  }

  const toast = document.createElement('div');
  toast.className = 'naukri-toast';
  
  const textEl = document.createElement('span');
  textEl.textContent = message;
  toast.appendChild(textEl);

  if (actionText && actionCallback) {
    const actionEl = document.createElement('button');
    actionEl.className = 'naukri-toast-action';
    actionEl.textContent = actionText;
    actionEl.addEventListener('click', () => {
      actionCallback();
      toast.remove();
    });
    toast.appendChild(actionEl);
  }

  document.body.appendChild(toast);
  activeToast = toast;

  setTimeout(() => {
    if (toast.parentNode) {
      toast.classList.add('fading');
      setTimeout(() => {
        if (toast.parentNode) toast.remove();
      }, 300);
    }
  }, 4500);
}

// Initialize
function init() {
  chrome.storage.local.get({
    blockedCompanies: [],
    blockedLocations: [],
    blockedTitles: [],
    targetLocations: [],
    targetTitles: [],
    filterEnabled: true,
    maxAgeFilterEnabled: false,
    maxJobAgeDays: 30
  }, (result) => {
    filterEnabled = result.filterEnabled !== false;
    blockedCompanies = (result.blockedCompanies || []).map(c => c.toLowerCase().trim());
    blockedLocations = (result.blockedLocations || []).map(l => l.toLowerCase().trim());
    blockedTitles = (result.blockedTitles || []).map(t => t.toLowerCase().trim());
    targetLocations = (result.targetLocations || []).map(l => l.toLowerCase().trim());
    targetTitles = (result.targetTitles || []).map(t => t.toLowerCase().trim());
    maxAgeFilterEnabled = !!result.maxAgeFilterEnabled;
    maxJobAgeDays = Number(result.maxJobAgeDays) || 30;
    
    scanPage();
    updateJobDetailsPage();
    updateJobCardDates();
    
    const observer = new MutationObserver((mutations) => {
      // Ignore mutations originating entirely from the extension's own UI elements
      const hasExternal = mutations.some(m => {
        const target = m.target;
        if (!target) return true;
        if (target.nodeType === Node.ELEMENT_NODE) {
          if (target.closest && (
            target.closest('#naukri-filter-widget') ||
            target.closest('.naukri-toast') ||
            target.closest('.naukri-loc-popover') ||
            target.closest('.better-naukri-meta-badges') ||
            target.closest('.naukri-card-stats, .better-naukri-views') ||
            target.id === 'better-naukri-data'
          )) {
            return false;
          }
        } else if (target.parentElement && target.parentElement.closest) {
          if (
            target.parentElement.closest('#naukri-filter-widget') ||
            target.parentElement.closest('.naukri-toast') ||
            target.parentElement.closest('.naukri-loc-popover') ||
            target.parentElement.closest('.better-naukri-meta-badges') ||
            target.parentElement.closest('.naukri-card-stats, .better-naukri-views') ||
            target.parentElement.id === 'better-naukri-data'
          ) {
            return false;
          }
        }
        return true;
      });
      if (!hasExternal) return;

      if (scanTimeout) clearTimeout(scanTimeout);
      scanTimeout = setTimeout(() => {
        scanPage();
        updateJobDetailsPage();
        updateJobCardDates();
      }, 150);
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });

    window.addEventListener('popstate', () => {
      setTimeout(() => {
        scanPage();
        updateJobDetailsPage();
        updateJobCardDates();
      }, 200);
    });
  });
}

// React to storage changes from the extension popup
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local') {
    let changed = false;
    if (changes.filterEnabled !== undefined) {
      filterEnabled = changes.filterEnabled.newValue !== false;
      changed = true;
    }
    if (changes.maxAgeFilterEnabled !== undefined) {
      maxAgeFilterEnabled = !!changes.maxAgeFilterEnabled.newValue;
      changed = true;
    }
    if (changes.maxJobAgeDays !== undefined) {
      maxJobAgeDays = Number(changes.maxJobAgeDays.newValue) || 30;
      changed = true;
    }
    if (changes.blockedCompanies) {
      blockedCompanies = (changes.blockedCompanies.newValue || []).map(c => c.toLowerCase().trim());
      changed = true;
    }
    if (changes.blockedLocations) {
      blockedLocations = (changes.blockedLocations.newValue || []).map(l => l.toLowerCase().trim());
      changed = true;
    }
    if (changes.targetLocations) {
      targetLocations = (changes.targetLocations.newValue || []).map(l => l.toLowerCase().trim());
      changed = true;
    }
    if (changes.targetTitles) {
      targetTitles = (changes.targetTitles.newValue || []).map(t => t.toLowerCase().trim());
      changed = true;
    }
    if (changes.blockedTitles) {
      blockedTitles = (changes.blockedTitles.newValue || []).map(t => t.toLowerCase().trim());
      changed = true;
    }

    if (changed) {
      const cards = document.querySelectorAll('[data-naukri-filtered]');
      cards.forEach(card => card.removeAttribute('data-naukri-filtered'));
      scanPage();
    }
  }
});

// Run
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
