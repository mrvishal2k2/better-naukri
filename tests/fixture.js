const { JSDOM } = require('jsdom');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { setImmediate: flush, setTimeout: wait } = require('node:timers/promises');
const assert = require('node:assert/strict');

const read = file => readFileSync(join(__dirname, '..', file), 'utf8');
const manifest = JSON.parse(read('manifest.json'));

function card(id, company, title = 'Java Engineer', location = 'Pune') {
  return `<div class="srp-jobtuple-wrapper" data-job-id="${id}">
    <a class="title" href="/job-listings-dev-${id}">${title}</a>
    <a class="comp-name">${company}</a>
    <span class="loc">${location}</span>
    <span class="job-post-day">1 Day Ago</span>
  </div>`;
}

async function fixture(t, { html, path = '/search', settings = {}, popup = false, failRead = false, onMessage = null } = {}) {
  const { window } = new JSDOM(popup ? read('popup.html') : html, {
    url: 'https://www.naukri.com' + path, runScripts: 'outside-only'
  });
  const errors = [];
  window.addEventListener('error', e => errors.push(e.message));
  t.after(() => {
    window.close();
    assert.deepEqual(errors, []);
  });
  const query = selector => window.document.querySelector(selector);
  const saved = structuredClone(settings);
  const listeners = [];
  let failure = failRead ? 'get' : null;
  const runtime = {
    getManifest: () => manifest,
    sendMessage: (msg, done) => (onMessage ? onMessage(msg, done, runtime) : done?.({ ok: true }))
  };

  // Chrome copies stored values and only exposes lastError during the callback.
  function complete(action, done) {
    queueMicrotask(() => {
      if (failure === action) {
        failure = null;
        runtime.lastError = { message: 'Storage unavailable' };
        try { done(); } finally { delete runtime.lastError; }
      } else {
        done();
      }
    });
  }

  const local = {
    get(defaults, done) {
      complete('get', () => {
        if (runtime.lastError) return done();
        const result = { ...defaults };
        for (const key of Object.keys(defaults)) if (key in saved) result[key] = saved[key];
        done(structuredClone(result));
      });
    },
    set(values, done) {
      const copy = structuredClone(values);
      complete('set', () => {
        if (runtime.lastError) return done?.();
        const changes = {};
        for (const [key, value] of Object.entries(copy)) {
          if (JSON.stringify(saved[key]) === JSON.stringify(value)) continue;
          changes[key] = { oldValue: saved[key], newValue: value };
          saved[key] = value;
        }
        done?.();
        if (Object.keys(changes).length) listeners.forEach(fn => fn(structuredClone(changes), 'local'));
      });
    }
  };
  window.chrome = { runtime, storage: { local, onChanged: { addListener: fn => listeners.push(fn) } } };
  window.confirm = () => true;
  let response;
  window.fetch = async () => new Response(JSON.stringify(response));
  if (popup) {
    window.eval(read('popup.js'));
  } else {
    for (const script of manifest.content_scripts) {
      for (const file of script.js) window.eval(read(file));
    }
  }
  await flush();

  return {
    window, query, saved, failNext: action => { failure = action; },
    async respond(url, data) {
      response = data;
      await window.fetch(url);
      await flush();
    },
    async importBackup(data) {
      const input = query('#import-file');
      const file = new window.File([JSON.stringify(data)], 'filters.json');
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      input.dispatchEvent(new window.Event('change'));
      for (let i = 0; i < 50 && !query('#popup-toast'); i++) await wait(10);
      assert.ok(query('#popup-toast'), 'Import should report its outcome');
    }
  };
}

module.exports = { fixture, card, flush, wait };
