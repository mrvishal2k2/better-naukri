const test = require('node:test');
const assert = require('node:assert/strict');
const { runInNewContext } = require('node:vm');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

test('a storage read error on startup leaves the badge alone and permits recovery', () => {
  const worker = readFileSync(join(__dirname, '..', 'background.js'), 'utf8');
  let onInstall, onChange, badge;
  const runtime = {
    onInstalled: { addListener: fn => { onInstall = fn; } },
    onMessage: { addListener() {} }
  };
  const chrome = {
    runtime,
    storage: {
      local: { get(_, done) {
        runtime.lastError = { message: 'Unavailable' };
        try { done(); } finally { delete runtime.lastError; }
      } },
      onChanged: { addListener: fn => { onChange = fn; } }
    },
    action: { setBadgeText: ({ text }) => { badge = text; }, setBadgeBackgroundColor() {} }
  };
  runInNewContext(worker, { chrome });
  onInstall();
  assert.equal(badge, undefined);
  onChange({ filterEnabled: { newValue: false } }, 'local');
  assert.equal(badge, 'OFF');
});
