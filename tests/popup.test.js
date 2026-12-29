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
  assert.deepEqual(saved, {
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
  await importBackup({ blockedCompanies: ['Acme'], blockedTitles: [null] });
  assert.deepEqual(saved, {});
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
