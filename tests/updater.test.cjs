const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadUpdater({ version = '1.3.8', release = null, status = 200, stored = {} } = {}) {
  const storage = { ...stored };
  const badges = [];
  const notifications = [];
  let fetchCalls = 0;

  const chrome = {
    runtime: {
      getManifest: () => ({ version }),
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onMessage: { addListener() {} },
    },
    storage: {
      local: {
        async get(keys) {
          if (!keys) return { ...storage };
          const list = Array.isArray(keys) ? keys : [keys];
          const out = {};
          for (const k of list) if (k in storage) out[k] = storage[k];
          return out;
        },
        async set(values) { Object.assign(storage, values); },
      },
    },
    action: {
      async setBadgeText({ text }) { badges.push(text); },
      async setBadgeBackgroundColor() {},
    },
    notifications: {
      async getPermissionLevel() { return 'granted'; },
      async create(id, opts) { notifications.push({ id, ...opts }); return id; },
      onClicked: { addListener() {} },
    },
    alarms: { create() {}, onAlarm: { addListener() {} } },
    tabs: { create() {} },
  };

  const fetch = async () => {
    fetchCalls++;
    return {
      ok: status >= 200 && status < 300,
      status,
      async json() { return release; },
    };
  };

  const ctx = vm.createContext({ chrome, fetch, URL, console, Date });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../updater.js'), 'utf8'), ctx);
  return { api: ctx.FlowUpdater, storage, badges, notifications, get fetchCalls() { return fetchCalls; } };
}

test('SemVer comparison handles v-prefix, patch/minor/major and prereleases', () => {
  const { api } = loadUpdater();
  assert.equal(api.compareSemver('v1.3.9', '1.3.8'), 1);
  assert.equal(api.compareSemver('1.4.0', '1.3.99'), 1);
  assert.equal(api.compareSemver('2.0.0', '1.9.9'), 1);
  assert.equal(api.compareSemver('1.3.8', 'v1.3.8'), 0);
  assert.equal(api.compareSemver('1.3.8-beta.1', '1.3.8'), -1);
  assert.equal(api.parseSemver('not-a-version'), null);
});

test('parseRelease extracts direct zip asset, safe URLs, and clean changelog highlights', () => {
  const { api } = loadUpdater();
  const parsed = api.parseRelease({
    tag_name: 'v1.4.0',
    name: 'auto_flow v1.4.0',
    published_at: '2026-12-12T10:00:00Z',
    html_url: 'https://github.com/dotrangtuan/auto_flow/releases/tag/v1.4.0',
    body: '## Changes\n- **Fixed** `Z9cAtf` RPC tracking\n- Added [update checker](https://github.com/dotrangtuan/auto_flow)\n',
    assets: [{ name: 'auto_flow-1.4.0.zip', browser_download_url: 'https://github.com/dotrangtuan/auto_flow/releases/download/v1.4.0/auto_flow-1.4.0.zip' }],
  }, '1.3.8', 1000);

  assert.equal(parsed.hasUpdate, true);
  assert.equal(parsed.currentVersion, '1.3.8');
  assert.equal(parsed.latestVersion, '1.4.0');
  assert.equal(parsed.hasDirectZip, true);
  assert.match(parsed.downloadUrl, /auto_flow-1\.4\.0\.zip$/);
  assert.deepEqual([...parsed.highlights], ['Fixed Z9cAtf RPC tracking', 'Added update checker']);
});

test('checkForUpdates notifies once, sets NEW badge, caches, and respects dismiss', async () => {
  const env = loadUpdater({
    version: '1.3.8',
    release: {
      tag_name: 'v1.3.9',
      name: 'auto_flow v1.3.9',
      published_at: '2026-12-15T00:00:00Z',
      html_url: 'https://github.com/dotrangtuan/auto_flow/releases/tag/v1.3.9',
      body: '- Fix Flow download naming',
      assets: [],
    },
  });

  const first = await env.api.checkForUpdates({ force: true });
  assert.equal(first.ok, true);
  assert.equal(first.hasUpdate, true);
  assert.equal(first.dismissed, false);
  assert.equal(env.notifications.length, 1);
  assert.equal(env.badges.at(-1), 'NEW');

  const second = await env.api.checkForUpdates({ force: false });
  assert.equal(second.cached, true);
  assert.equal(env.fetchCalls, 1);

  await env.api.dismissUpdate('1.3.9');
  assert.equal(env.badges.at(-1), '');
  const third = await env.api.checkForUpdates({ force: true });
  assert.equal(third.dismissed, true);
  assert.equal(env.notifications.length, 1);
});
