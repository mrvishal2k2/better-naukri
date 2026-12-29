const test = require('node:test');
const assert = require('node:assert/strict');
const { fixture, card, flush, wait } = require('./fixture');

const first = '123456789012';
const second = '223456789012';
const details = `<section><div class="jd-stats">
  <label>Applicants:</label><span class="app">100+</span>
  <label>Posted:</label><span class="when">1 day ago</span>
</div></section>`;
const path = '/job-listings-dev-' + first;

test('blocking a company matches its full name, ignoring case and whitespace', async t => {
  const html = card(first, 'Target') + card(second, 'On Target Solutions') + card('3', ' TARGET ');
  const { query, window } = await fixture(t, { html });
  query('.naukri-block-comp-btn').click();
  await flush();
  const hidden = [...window.document.querySelectorAll('.naukri-blocked-card')];
  assert.deepEqual(hidden.map(el => el.dataset.jobId), [first, '3']);
  query('.naukri-toast-action').click();
  await flush();
  assert.equal(query('.naukri-blocked-card'), null);
});

test('Only show recognizes Delhi / NCR without combining unrelated cities', async t => {
  const html = card(first, 'One', 'Dev', 'Delhi / NCR, Pune') + card(second, 'Two', 'Dev', 'Pune');
  const settings = { targetLocations: ['Delhi / NCR'], blockedLocations: ['Pune'] };
  const { query } = await fixture(t, { html, settings });
  assert.equal(query('.naukri-blocked-card').dataset.jobId, second);
});

test('title boundaries, city aliases and Hide precedence still work', async t => {
  const html = card(first, 'One', 'JavaScript Developer', 'Bengaluru, Hyderabad')
    + card(second, 'Two', 'Java Developer', 'Work from home');
  const settings = { targetLocations: ['Bangalore', 'Remote'], blockedLocations: ['Hyderabad'], blockedTitles: ['Java'] };
  const { query } = await fixture(t, { html, settings });
  assert.equal(query('.naukri-blocked-card').dataset.jobId, second);
  assert.equal(query('.naukri-blocked-card').dataset.blockedLocationFlag, 'false');
});

test('reused cards lose old filters, stats and posting dates', async t => {
  const settings = { blockedTitles: ['Java'], blockedLocations: ['Pune'], maxAgeFilterEnabled: true };
  const { query, respond } = await fixture(t, { html: card(first, 'One'), settings });
  await respond('/search/jobs', { jobs: [{ jobId: first, applyCount: 751, createdDate: Date.now() - 45 * 86400000 }] });
  assert.match(query('.naukri-card-stats').textContent, /751/);
  assert.equal(query('.naukri-blocked-card').dataset.blockedAgeFlag, 'true');
  query('.srp-jobtuple-wrapper').dataset.jobId = second;
  query('.title').textContent = 'React Developer';
  query('.comp-name').textContent = 'Two';
  query('.loc').textContent = 'Delhi';
  await wait(350);
  assert.equal(query('.naukri-blocked-card'), null);
  assert.equal(query('.naukri-card-stats'), null);
  assert.equal(query('.job-post-day').textContent, '1 Day Ago');
  assert.match(query('.naukri-block-comp-btn').title, /Two/);
});

test('card actions use current values even before a debounced scan', async t => {
  const { query, saved } = await fixture(t, { html: card(first, 'One') });
  query('.comp-name').textContent = 'Two';
  query('.title').textContent = 'React Engineer';
  query('.loc').textContent = 'Delhi';
  query('.naukri-block-comp-btn').click();
  await flush();
  assert.deepEqual(saved.blockedCompanies, ['Two']);
  query('.naukri-block-loc-btn').click();
  await flush();
  assert.deepEqual(saved.blockedLocations, ['Delhi']);
  query('.naukri-block-title-btn').click();
  assert.equal(query('.naukri-loc-chip').textContent, 'React');
});

test('link-derived IDs are refreshed when only the href changes', async t => {
  const html = card(first, 'One').replace(/data-job-id="\d+"/, '');
  const { query, respond } = await fixture(t, { html });
  await respond('/search/jobs', { jobs: [{ jobId: first, applyCount: 34 }, { jobId: second, applyCount: 97 }] });
  assert.match(query('.naukri-card-stats').textContent, /34/);
  query('.title').href = '/job-listings-dev-' + second;
  await wait(350);
  assert.match(query('.naukri-card-stats').textContent, /97/);
});

test('job navigation clears previous verification, employer, views and counts', async t => {
  const { query, window, respond } = await fixture(t, { html: details, path });
  await respond('/job/' + first, { applyCount: 175, viewCount: 930, consultant: false, isKycSuccessful: true });
  assert.ok(query('.kyc-verified'));
  assert.match(query('.better-naukri-views').textContent, /930/);
  window.history.pushState({}, '', '/job-listings-dev-' + second);
  query('.app').textContent = '500+';
  await respond('/job/' + second, { viewCount: 0 });
  assert.equal(query('.better-naukri-meta-badges'), null);
  assert.doesNotMatch(query('.jd-stats').textContent, /930/);
  assert.equal(query('.app').textContent, '500+');
});

test('a job with no response does not inherit details from the previous URL', async t => {
  const { query, window, respond } = await fixture(t, { html: details, path });
  await respond('/job/' + first, { applyCount: 175, createdDate: Date.now(), isKycSuccessful: true });
  window.history.pushState({}, '', '/job-listings-dev-' + second);
  window.dispatchEvent(new window.PopStateEvent('popstate'));
  await wait(350);
  assert.equal(query('.kyc-verified'), null);
  assert.equal(query('.app').textContent, '100+');
  assert.equal(query('.when').textContent, '1 day ago');
});

test('a response for another job in the API query cannot replace the active job', async t => {
  const { query, respond } = await fixture(t, { html: details, path });
  await respond('/job/' + first, { applyCount: 150, isKycSuccessful: false });
  await respond('/jobapi/details?jobId=' + second, { applyCount: 800, isKycSuccessful: true });
  assert.equal(query('.app').textContent, '150');
  assert.equal(query('.kyc-verified'), null);
});

test('a late ID-less response stays on the page that requested it', async t => {
  const { query, window, respond } = await fixture(t, { html: details, path: '/job/one' });
  const pending = respond('/jobapi/details', { applyCount: 180, isKycSuccessful: true });
  window.history.pushState({}, '', '/job/two');
  await pending;
  assert.equal(query('.app').textContent, '100+');
  assert.equal(query('.kyc-verified'), null);
});

test('job data in the DOM does not retain query parameters from prior pages', async t => {
  const { query, respond } = await fixture(t, { html: details, path: path + '?source=local-test' });
  await respond('/jobapi/details', { applyCount: 450 });
  assert.equal(query('.app').textContent, '450');
  assert.doesNotMatch(query('#better-naukri-data').textContent, /local-test/);
});

test('a partial search result preserves known details for the same job', async t => {
  const { query, respond } = await fixture(t, { html: details, path });
  await respond('/job/' + first, { applyCount: 175, isKycSuccessful: true });
  await respond('/search/jobs', { jobs: [{ jobId: first, vacancy: 2 }] });
  query('.app').textContent = '100+';
  await wait(350);
  assert.equal(query('.app').textContent, '175');
  assert.ok(query('.kyc-verified'));
});

test('ID-less dates render once and settle without idle DOM updates', async t => {
  const { window, query, respond } = await fixture(t, { html: details, path: '/job/no-id' });
  await respond('/jobapi/details', { createdDate: Date.now() });
  assert.match(query('.when').textContent, /just now/);
  await wait(350);
  const observer = new window.MutationObserver(() => { writes++; });
  let writes = 0;
  observer.observe(window.document.body, { childList: true, subtree: true, characterData: true });
  await wait(380);
  observer.disconnect();
  assert.equal(writes, 0);
});

test('unrelated page changes leave the widget alone, new results still get scanned', async t => {
  const settings = { blockedTitles: ['Java'] };
  const { query, window } = await fixture(t, { html: card(first, 'One'), settings });
  const eye = query('.naukri-item-eye-btn');
  eye.focus();
  window.document.body.insertAdjacentHTML('beforeend', '<footer>Updated</footer>');
  await wait(300);
  assert.equal(window.document.activeElement, eye);
  window.document.body.insertAdjacentHTML('beforeend', card(second, 'Two'));
  await wait(300);
  assert.equal(query('#naukri-widget-count').textContent, '2 jobs filtered');
});

test('out-of-range age limits saved by older versions use the same bounds as the popup', async t => {
  const settings = { maxAgeFilterEnabled: true, maxJobAgeDays: 999 };
  const html = card(first, 'One').replace('1 Day Ago', '400 Days Ago');
  const { query } = await fixture(t, { html, settings });
  assert.ok(query('.naukri-blocked-card'));
  assert.match(query('.naukri-item-name').textContent, /365/);
});

test('pausing an age-only filter leaves a visible resume control', async t => {
  const html = card(first, 'One').replace('1 Day Ago', '30+ Days Ago');
  const { query } = await fixture(t, { html, settings: { maxAgeFilterEnabled: true } });
  assert.ok(query('.naukri-blocked-card'));
  query('#naukri-widget-pause').click();
  await flush();
  assert.equal(query('.naukri-blocked-card'), null);
  assert.equal(query('#naukri-filter-widget').classList.contains('empty'), false);
  query('#naukri-widget-quick-resume').click();
  await flush();
  assert.ok(query('.naukri-blocked-card'));
});

test('Hide all reports failed writes and leaves the saved list unchanged', async t => {
  const { query, failNext, saved } = await fixture(t, { html: card(first, 'One', 'Dev', 'Pune, Chennai') });
  query('.naukri-block-loc-btn').click();
  failNext('set');
  query('.naukri-loc-chip.all').click();
  await flush();
  assert.match(query('.naukri-toast').textContent, /unable|could not|failed/i);
  assert.equal(saved.blockedLocations, undefined);
});

test('failed on-page writes report failure without hiding the job', async t => {
  const { query, failNext } = await fixture(t, { html: card(first, 'One') });
  failNext('set');
  query('.naukri-block-comp-btn').click();
  await flush();
  assert.match(query('.naukri-toast').textContent, /unable|could not|failed/i);
  assert.equal(query('.naukri-blocked-card'), null);
});

test('batches unique filtered job IDs once and ignores unblocked, ID-less, paused, and reblocked cards', async t => {
  const sent = [];
  const onMessage = (msg, done) => {
    if (msg.action === 'record_filtered_jobs') sent.push([...msg.ids]);
    done?.({ ok: true });
  };
  const idless = card('9', 'Blocked Co').replace('data-job-id="9"', '').replace('/job-listings-dev-9', '/no-id');
  const html = idless + card(first, 'Blocked Co') + card(second, 'Target');
  const { query, window } = await fixture(t, {
    html,
    settings: { blockedCompanies: ['Blocked Co'], filterEnabled: false },
    onMessage
  });
  await wait(380);
  assert.deepEqual(sent, []);

  query('#naukri-widget-quick-resume').click();
  await wait(380);
  assert.deepEqual(sent, [[first]]);

  window.document.body.insertAdjacentHTML('beforeend', card('323456789012', 'Allowed Co'));
  await wait(550);
  assert.deepEqual(sent, [[first]]);

  // Block Target -> counts second once; unblock & reblock does not resend
  query(`[data-job-id="${second}"] .naukri-block-comp-btn`).click();
  await wait(380);
  query('.naukri-toast-action').click();
  await wait(380);
  query(`[data-job-id="${second}"] .naukri-block-comp-btn`).click();
  await wait(380);
  assert.deepEqual(sent, [[first], [second]]);
});

test('backs off silently on failed count messages and stops after settled response or ratePrompt change', async t => {
  const sent = [];
  let fail = true;
  const onMessage = (msg, done) => {
    if (msg.action === 'record_filtered_jobs') {
      sent.push(msg.ids);
      done?.(fail ? { ok: false } : { ok: true, settled: true });
      return;
    }
    done?.({ ok: true });
  };
  const { query, window } = await fixture(t, {
    html: card(first, 'Blocked Co'),
    settings: { blockedCompanies: ['Blocked Co'] },
    onMessage
  });
  await wait(380);
  assert.equal(sent.length, 1);
  assert.equal(query('.naukri-toast'), null);

  // Should NOT hammer every 300ms while backing off (2s base delay)
  await wait(650);
  assert.equal(sent.length, 1);

  fail = false;
  await wait(1600);
  assert.equal(sent.length, 2);

  // After settled: true, new blocked cards send nothing and ratePrompt changes do not rescan DOM
  window.document.body.insertAdjacentHTML('beforeend', card(second, 'Blocked Co'));
  await wait(550);
  assert.equal(sent.length, 2);
});

test('ratePrompt storage updates stop tracking without triggering redundant DOM scans', async t => {
  const sent = [];
  const onMessage = (msg, done) => {
    if (msg.action === 'record_filtered_jobs') sent.push([...msg.ids]);
    done?.({ ok: true });
  };
  const { window } = await fixture(t, { html: card(first, 'Blocked Co'), settings: { blockedCompanies: ['Blocked Co'] }, onMessage });
  await wait(380);
  assert.equal(sent.length, 1);
  let writes = 0;
  const observer = new window.MutationObserver(() => { writes++; });
  observer.observe(window.document.body, { childList: true, subtree: true, characterData: true });
  await new Promise(resolve => window.chrome.storage.local.set({
    ratePrompt: { status: 'dismissed', snoozedUntil: null, snoozeCount: 1 }
  }, resolve));
  await wait(300);
  observer.disconnect();
  assert.equal(writes, 0);
  window.document.body.insertAdjacentHTML('beforeend', card(second, 'Blocked Co'));
  await wait(550);
  assert.equal(sent.length, 1);
});
