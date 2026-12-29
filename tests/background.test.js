const test = require('node:test');
const assert = require('node:assert/strict');
const { runInNewContext } = require('node:vm');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const worker = readFileSync(join(__dirname, '..', 'background.js'), 'utf8');

function bootWorker(initial = {}, { failGetCount = 0, failSetCount = 0, asyncStorage = false } = {}) {
  const saved = structuredClone(initial);
  let onInstall, onChange, onMessage, badge;
  let getsLeft = failGetCount;
  let setsLeft = failSetCount;
  const runtime = {
    onInstalled: { addListener: fn => { onInstall = fn; } },
    onMessage: { addListener: fn => { onMessage = fn; } }
  };
  const deliver = fn => asyncStorage ? setImmediate(fn) : fn();
  const chrome = {
    runtime,
    storage: {
      local: {
        get(defaults, done) {
          deliver(() => {
            if (getsLeft > 0) {
              getsLeft -= 1;
              runtime.lastError = { message: 'Unavailable' };
              try { done(); } finally { delete runtime.lastError; }
              return;
            }
            const res = { ...defaults };
            for (const key of Object.keys(defaults)) if (key in saved) res[key] = saved[key];
            done(structuredClone(res));
          });
        },
        set(values, done) {
          const copy = structuredClone(values);
          deliver(() => {
            if (setsLeft > 0) {
              setsLeft -= 1;
              runtime.lastError = { message: 'Write failed' };
              try { done?.(); } finally { delete runtime.lastError; }
              return;
            }
            Object.assign(saved, copy);
            done?.();
          });
        }
      },
      onChanged: { addListener: fn => { onChange = fn; } }
    },
    action: { setBadgeText: ({ text }) => { badge = text; }, setBadgeBackgroundColor() {} }
  };
  runInNewContext(worker, { chrome });
  const send = msg => new Promise(resolve => {
    const keepOpen = onMessage(msg, {}, res => resolve(structuredClone(res)));
    if (!keepOpen) resolve(undefined);
  });
  return { saved, send, onInstall: () => onInstall(), onChange: (c, a) => onChange(c, a), getBadge: () => badge };
}

test('a storage read error on startup leaves the badge alone and permits recovery', () => {
  const w = bootWorker({}, { failGetCount: 2 });
  w.onInstall();
  assert.equal(w.getBadge(), undefined);
  w.onChange({ filterEnabled: { newValue: false } }, 'local');
  assert.equal(w.getBadge(), 'OFF');
});

test('firstSeenAt is set once when missing, repaired when invalid, and never overwritten when valid', () => {
  const fresh = bootWorker();
  assert.ok(Number.isFinite(fresh.saved.firstSeenAt) && fresh.saved.firstSeenAt > 0);

  const existing = bootWorker({ firstSeenAt: 1700000000000 });
  existing.onInstall();
  assert.equal(existing.saved.firstSeenAt, 1700000000000);

  const corrupted = bootWorker({ firstSeenAt: -5 });
  assert.ok(corrupted.saved.firstSeenAt > 0);

  const recovered = bootWorker({}, { failGetCount: 1 });
  assert.equal(recovered.saved.firstSeenAt, undefined);
  recovered.onInstall();
  assert.ok(Number.isFinite(recovered.saved.firstSeenAt) && recovered.saved.firstSeenAt > 0);
});

test('record_filtered_jobs serializes concurrent tabs, dedupes overlaps, and caps recentFilteredIds at 500', async () => {
  const w = bootWorker({}, { asyncStorage: true });
  const [a, b] = await Promise.all([
    w.send({ action: 'record_filtered_jobs', ids: ['1', '2', '3'] }),
    w.send({ action: 'record_filtered_jobs', ids: ['3', '4', '5'] })
  ]);
  assert.deepEqual(a, { ok: true });
  assert.deepEqual(b, { ok: true });
  assert.equal(w.saved.filteredJobsCount, 5);
  assert.deepEqual(w.saved.recentFilteredIds, ['1', '2', '3', '4', '5']);

  const prior = Array.from({ length: 500 }, (_, i) => String(1000 + i));
  const capped = bootWorker({ filteredJobsCount: 500, recentFilteredIds: prior }, { asyncStorage: true });
  await capped.send({ action: 'record_filtered_jobs', ids: ['9001', '9002'] });
  assert.equal(capped.saved.filteredJobsCount, 502);
  assert.equal(capped.saved.recentFilteredIds.length, 500);
  assert.equal(capped.saved.recentFilteredIds[0], '1002');
});

test('record_filtered_jobs short-circuits settled prompts and recovers from failures without poisoning the queue', async () => {
  const settled = bootWorker({ filteredJobsCount: 12, ratePrompt: { status: 'rated' } });
  const res = await settled.send({ action: 'record_filtered_jobs', ids: ['99'] });
  assert.deepEqual(res, { ok: true, settled: true });
  assert.equal(settled.saved.filteredJobsCount, 12);

  const flaky = bootWorker(
    { firstSeenAt: 1700000000000, filteredJobsCount: 'bad', recentFilteredIds: 'nope' },
    { failSetCount: 1, asyncStorage: true }
  );
  assert.deepEqual(await flaky.send({ action: 'record_filtered_jobs', ids: ['1'] }), { ok: false });
  assert.deepEqual(await flaky.send({ action: 'record_filtered_jobs', ids: ['1', '2'] }), { ok: true });
  assert.equal(flaky.saved.filteredJobsCount, 2);
  assert.deepEqual(flaky.saved.recentFilteredIds, ['1', '2']);
});
