const test = require('node:test');
const assert = require('node:assert/strict');
const { fixture, flush } = require('./fixture');

test('imports deduplicate all lists while preserving the first spelling', async t => {
  const settings = { blockedCompanies: ['Acme'], targetTitles: ['React'] };
  const { saved, importBackup } = await fixture(t, { popup: true, settings });
  await importBackup({
    blockedCompanies: ['ACME', ' Acme ', '  New Co  '], targetTitles: [' react '],
    blockedTitles: ['Intern', 'intern'], blockedLocations: ['Mumbai', ' Mumbai '],
    targetLocations: ['Bengaluru', 'bengaluru']
  });
  const { firstSeenAt, ...lists } = saved;
  assert.ok(Number.isFinite(firstSeenAt) && firstSeenAt > 0);
  assert.deepEqual(lists, {
    blockedCompanies: ['Acme', 'New Co'], targetTitles: ['React'], blockedTitles: ['Intern'],
    blockedLocations: ['Mumbai'], targetLocations: ['Bengaluru']
  });
});

test('restore respects the age input bounds and the exported pause state', async t => {
  const { saved, query, importBackup } = await fixture(t, { popup: true });
  await importBackup({ maxJobAgeDays: 999, maxAgeFilterEnabled: true, filterEnabled: false });
  assert.equal(saved.maxJobAgeDays, 365);
  assert.equal(query('#max-age-days-input').value, '365');
  assert.equal(query('#filter-toggle').checked, false);
});

test('rejecting a malformed import leaves saved settings intact', async t => {
  const { saved, importBackup, query } = await fixture(t, { popup: true });
  const before = structuredClone(saved);
  await importBackup({ blockedCompanies: ['Acme'], blockedTitles: [null] });
  assert.deepEqual(saved, before);
  assert.ok(query('#popup-toast.error'));
});

test('failed adds do not appear in the list or leak into the next save', async t => {
  const { query, saved, failNext } = await fixture(t, { popup: true });
  const submit = async name => {
    query('#item-input').value = name;
    query('#btn-add-submit').click();
    await flush();
  };
  failNext('set');
  await submit('One');
  assert.ok(query('#popup-toast.error'));
  assert.equal(query('.blocked-item'), null);
  await submit('Two');
  assert.deepEqual(saved.blockedCompanies, ['Two']);
});

test('failed deletes and toggles preserve the stored UI state', async t => {
  const settings = { blockedCompanies: ['One'], maxJobAgeDays: 12 };
  const { query, window, failNext } = await fixture(t, { popup: true, settings });
  for (const selector of ['.btn-delete', '#filter-toggle', '#max-age-toggle', '#theme-toggle-btn']) {
    failNext('set');
    query(selector).click();
    await flush();
    assert.ok(query('#popup-toast.error'), selector);
  }
  assert.equal(query('.company-name-text').textContent, 'One');
  assert.equal(query('#filter-toggle').checked, true);
  assert.equal(query('#max-age-toggle').checked, false);
  assert.equal(window.document.documentElement.dataset.theme, 'dark');
  failNext('set');
  query('#max-age-days-input').value = '60';
  query('#max-age-days-input').dispatchEvent(new window.Event('change'));
  await flush();
  assert.equal(query('#max-age-days-input').value, '12');
});

test('failed imports cannot report success', async t => {
  const { failNext, query, importBackup } = await fixture(t, { popup: true });
  failNext('set');
  await importBackup({ blockedCompanies: ['One'] });
  assert.ok(query('#popup-toast.error'));
});

test('failed initial reads prevent overwriting existing lists', async t => {
  const settings = { blockedCompanies: ['One'] };
  const { query, saved } = await fixture(t, { popup: true, settings, failRead: true });
  query('#item-input').value = 'Two';
  query('#btn-add-submit').click();
  await flush();
  assert.deepEqual(saved.blockedCompanies, ['One']);
  assert.ok(query('#popup-toast.error'));
});

test('failed storage reads during export show an error', async t => {
  const { query, saved, failNext } = await fixture(t, { popup: true, settings: { blockedCompanies: ['One'] } });
  failNext('get');
  query('#btn-export').click();
  await flush();
  assert.ok(query('#popup-toast.error'));
  assert.deepEqual(saved.blockedCompanies, ['One']);
});

const DAY_MS = 24 * 60 * 60 * 1000;
const EARNED = { firstSeenAt: Date.now() - 3 * DAY_MS - 1000, filteredJobsCount: 10 };

test('rating prompt stays hidden until 3 days and 10 unique filtered jobs are reached', async t => {
  const tooSoon = await fixture(t, {
    popup: true,
    settings: { firstSeenAt: Date.now() - (3 * DAY_MS - 60000), filteredJobsCount: 25 }
  });
  assert.equal(tooSoon.query('#rate-prompt').hidden, true);

  const tooFew = await fixture(t, {
    popup: true,
    settings: { firstSeenAt: Date.now() - 10 * DAY_MS, filteredJobsCount: 9 }
  });
  assert.equal(tooFew.query('#rate-prompt').hidden, true);

  const earned = await fixture(t, { popup: true, settings: { ...EARNED, filteredJobsCount: 1250 } });
  assert.equal(earned.query('#rate-prompt').hidden, false);
  assert.equal(earned.query('#rate-prompt-count').textContent, '500+');
});

test('popup seeds firstSeenAt once when missing without showing the prompt early', async t => {
  const { query, saved } = await fixture(t, { popup: true, settings: { filteredJobsCount: 50 } });
  assert.equal(query('#rate-prompt').hidden, true);
  assert.ok(Number.isFinite(saved.firstSeenAt) && saved.firstSeenAt > 0);
});

test('rating prompt hides while filtering is paused and reappears when resumed', async t => {
  const { query } = await fixture(t, { popup: true, settings: { ...EARNED, filterEnabled: false } });
  assert.equal(query('#rate-prompt').hidden, true);
  query('#btn-resume-banner').click();
  await flush();
  assert.equal(query('#rate-prompt').hidden, false);
  query('#filter-toggle').click();
  await flush();
  assert.equal(query('#rate-prompt').hidden, true);
});

test('Later snoozes 14 days once, ignores rapid double-clicks, and dismisses on the second Later', async t => {
  const first = await fixture(t, { popup: true, settings: EARNED });
  assert.equal(first.query('#rate-prompt').hidden, false);
  const before = Date.now();
  first.query('#btn-rate-later').click();
  first.query('#btn-rate-later').click();
  await flush();
  assert.equal(first.query('#rate-prompt').hidden, true);
  assert.equal(first.saved.ratePrompt.status, 'snoozed');
  assert.equal(first.saved.ratePrompt.snoozeCount, 1);
  assert.ok(first.saved.ratePrompt.snoozedUntil >= before + 14 * DAY_MS - 1000);
  assert.ok(first.saved.ratePrompt.snoozedUntil <= Date.now() + 14 * DAY_MS + 1000);

  const stillSnoozed = await fixture(t, {
    popup: true,
    settings: { ...EARNED, ratePrompt: { status: 'snoozed', snoozedUntil: Date.now() + 60000, snoozeCount: 1 } }
  });
  assert.equal(stillSnoozed.query('#rate-prompt').hidden, true);

  const dueAgain = await fixture(t, {
    popup: true,
    settings: { ...EARNED, ratePrompt: { status: 'snoozed', snoozedUntil: Date.now() - 1000, snoozeCount: 1 } }
  });
  assert.equal(dueAgain.query('#rate-prompt').hidden, false);
  dueAgain.query('#btn-rate-later').click();
  await flush();
  assert.equal(dueAgain.query('#rate-prompt').hidden, true);
  assert.equal(dueAgain.saved.ratePrompt.status, 'dismissed');
  assert.equal(dueAgain.saved.ratePrompt.snoozeCount, 2);

  const staysDismissed = await fixture(t, {
    popup: true,
    settings: { firstSeenAt: Date.now() - 365 * DAY_MS, filteredJobsCount: 9999, ratePrompt: dueAgain.saved.ratePrompt }
  });
  assert.equal(staysDismissed.query('#rate-prompt').hidden, true);
});

test('dismiss button permanently hides the rating prompt', async t => {
  const { query, saved } = await fixture(t, { popup: true, settings: EARNED });
  query('#btn-rate-dismiss').click();
  await flush();
  assert.equal(query('#rate-prompt').hidden, true);
  assert.equal(saved.ratePrompt.status, 'dismissed');
});

test('Rate CTA and footer Rate link persist rated, handle middle-click, and still open reviews if saving fails', async t => {
  const reviewsUrl = 'https://chromewebstore.google.com/detail/jjccoeididefmdaimbkaampngcpdhdai/reviews';
  const opened = [];
  const cta = await fixture(t, { popup: true, settings: EARNED });
  cta.window.chrome.tabs = { create: ({ url }, done) => { opened.push(url); done?.(); } };
  const rateBtn = cta.query('#btn-rate-now');
  assert.equal(rateBtn.getAttribute('href'), reviewsUrl);
  cta.failNext('set');
  rateBtn.click();
  await flush();
  assert.deepEqual(opened, [reviewsUrl]);
  assert.equal(cta.saved.ratePrompt, undefined);

  rateBtn.click();
  await flush();
  assert.equal(cta.saved.ratePrompt.status, 'rated');
  assert.equal(cta.query('#rate-prompt').hidden, true);

  const footer = await fixture(t, { popup: true, settings: EARNED });
  footer.query('#link-rate').dispatchEvent(new footer.window.MouseEvent('auxclick', { button: 1, bubbles: true }));
  await flush();
  assert.equal(footer.saved.ratePrompt.status, 'rated');
  assert.equal(footer.query('#rate-prompt').hidden, true);
});

test('failed writes keep the rating prompt visible and preserve saved state', async t => {
  const { query, saved, failNext } = await fixture(t, { popup: true, settings: EARNED });
  failNext('set');
  query('#btn-rate-later').click();
  await flush();
  assert.ok(query('#popup-toast.error'));
  assert.equal(query('#rate-prompt').hidden, false);
  assert.equal(saved.ratePrompt, undefined);

  failNext('set');
  query('#btn-rate-dismiss').click();
  await flush();
  assert.ok(query('#popup-toast.error'));
  assert.equal(query('#rate-prompt').hidden, false);
  assert.equal(saved.ratePrompt, undefined);
});

test('failed initial read hides the rating prompt and never resets stored rating metadata', async t => {
  const settings = { ...EARNED, ratePrompt: { status: 'rated', snoozedUntil: null, snoozeCount: 1 } };
  const { query, saved } = await fixture(t, { popup: true, settings, failRead: true });
  assert.equal(query('#rate-prompt').hidden, true);
  assert.deepEqual(saved, settings);
});

test('storage.onChanged updates rating prompt visibility in real time', async t => {
  const { query, window } = await fixture(t, {
    popup: true,
    settings: { firstSeenAt: Date.now() - 4 * DAY_MS, filteredJobsCount: 9 }
  });
  assert.equal(query('#rate-prompt').hidden, true);
  await new Promise(resolve => window.chrome.storage.local.set({ filteredJobsCount: 10 }, resolve));
  await flush();
  assert.equal(query('#rate-prompt').hidden, false);
  await new Promise(resolve => window.chrome.storage.local.set({ ratePrompt: { status: 'dismissed', snoozedUntil: null, snoozeCount: 0 } }, resolve));
  await flush();
  assert.equal(query('#rate-prompt').hidden, true);
});

test('clearing filter lists and importing backups do not overwrite or spoof rating metadata', async t => {
  const originalPrompt = { status: 'dismissed', snoozedUntil: null, snoozeCount: 2 };
  const settings = {
    blockedCompanies: ['Acme'],
    firstSeenAt: Date.now() - 10 * DAY_MS,
    filteredJobsCount: 42,
    recentFilteredIds: ['123'],
    ratePrompt: originalPrompt
  };
  const { query, saved, importBackup } = await fixture(t, { popup: true, settings });
  await importBackup({
    blockedCompanies: ['Beta'],
    firstSeenAt: 1,
    filteredJobsCount: 0,
    ratePrompt: { status: 'pending', snoozedUntil: null, snoozeCount: 0 }
  });
  assert.equal(saved.firstSeenAt, settings.firstSeenAt);
  assert.equal(saved.filteredJobsCount, 42);
  assert.deepEqual(saved.recentFilteredIds, ['123']);
  assert.deepEqual(saved.ratePrompt, originalPrompt);

  query('#clear-target-select').value = 'all';
  query('#btn-clear-target').click();
  await flush();
  assert.deepEqual(saved.blockedCompanies, []);
  assert.equal(saved.firstSeenAt, settings.firstSeenAt);
  assert.equal(saved.filteredJobsCount, 42);
  assert.deepEqual(saved.recentFilteredIds, ['123']);
  assert.deepEqual(saved.ratePrompt, originalPrompt);
});

test('corrupted ratePrompt state and snoozed without timestamp fail safely', async t => {
  const badSnooze = await fixture(t, {
    popup: true,
    settings: { ...EARNED, ratePrompt: { status: 'snoozed', snoozedUntil: null, snoozeCount: 1 } }
  });
  assert.equal(badSnooze.query('#rate-prompt').hidden, true);

  const badStatus = await fixture(t, {
    popup: true,
    settings: { ...EARNED, ratePrompt: { status: 'mystery', snoozedUntil: 'nope', snoozeCount: -3 } }
  });
  assert.equal(badStatus.query('#rate-prompt').hidden, false);
  badStatus.query('#btn-rate-later').click();
  await flush();
  assert.equal(badStatus.saved.ratePrompt.status, 'snoozed');
  assert.equal(badStatus.saved.ratePrompt.snoozeCount, 1);
});

test('export excludes internal rating metadata', async t => {
  const { query, window } = await fixture(t, {
    popup: true,
    settings: { ...EARNED, recentFilteredIds: ['123'], ratePrompt: { status: 'pending', snoozedUntil: null, snoozeCount: 0 } }
  });
  let exportedText = '';
  const origBlob = window.Blob;
  window.Blob = class extends origBlob {
    constructor(parts, opts) {
      super(parts, opts);
      exportedText = parts.join('');
    }
  };
  window.URL.createObjectURL = () => 'blob:mock';
  window.URL.revokeObjectURL = () => {};
  query('#btn-export').click();
  await flush();
  const parsed = JSON.parse(exportedText);
  assert.equal('firstSeenAt' in parsed, false);
  assert.equal('filteredJobsCount' in parsed, false);
  assert.equal('recentFilteredIds' in parsed, false);
  assert.equal('ratePrompt' in parsed, false);
});
