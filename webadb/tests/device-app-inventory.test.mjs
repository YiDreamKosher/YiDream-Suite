import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDeviceApps, inventoryVideoBlocked, appReactivationState, mountDeviceAppInventory } from '../src/device-app-inventory.js';
import { deviceAppsCopy } from '../src/device-app-inventory-copy.js';

const id = '20000000-0000-4000-8000-000000000001';
const other = '20000000-0000-4000-8000-000000000002';
const app = (name = 'com.example.music', changes = {}) => ({ package_name: name, label: 'Music', hidden: true,
  enabled: true, system: false, manageable: true, video_capable: false, ...changes });
const report = (apps = [app()], changes = {}) => ({ device_id: id, reported_at: '2026-12-02T17:00:00+00:00',
  policy_revision: 7, current_revision: 7,
  inventory: { schema_version: 1, total_installed: apps.length, truncated: false, apps }, ...changes });
const policy = (changes = {}) => ({ revision: 7, device_profile: 'mp3', video_blocked: true,
  video_exceptions: [], video_denials: [], video_capable_packages: [], ...changes });
const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

test('inventory reports are bounded, scoped to the device, and copy only recognized fields', () => {
  const source = report([app('com.example.a', { label: '<img src=x onerror=alert(1)>', secret: 'discard' })]);
  source.token = 'discard'; source.inventory.debug = 'discard';
  const parsed = parseDeviceApps(source, id);
  assert.equal(parsed.inventory.apps[0].label, source.inventory.apps[0].label);
  assert.equal(parsed.inventory.apps[0].secret, undefined);
  assert.equal(parsed.token, undefined);
  assert.equal(parsed.inventory.debug, undefined);
  const never = parseDeviceApps({ device_id: id, current_revision: 3, reported_at: null, policy_revision: null, inventory: null }, id);
  assert.equal(never.inventory, null);
  for (const bad of [
    null, [], report([], { device_id: other }), report([], { current_revision: '7' }),
    report([], { policy_revision: 8 }), report([], { reported_at: '<script>' }),
    report([app('bad;command')]), report([app('com.example.a'), app('com.example.a')]),
    report([app('com.1invalid.app')]), report([app('com._invalid.app')]),
    report([app('com.example.a', { label: 'x'.repeat(121) })]), report([app('com.example.a', { label: 'a\nb' })]),
    report([app('com.example.a', { hidden: 'false' })]), report([app('com.example.a', { enabled: 1 })]),
    report([app('com.example.a', { manageable: 'true' })]),
    report(Array.from({ length: 501 }, (_, i) => app(`com.example.a${i}`))),
    report([], { inventory: { schema_version: 2, total_installed: 0, truncated: false, apps: [] } }),
    report([], { inventory: { schema_version: 1, total_installed: 10_001, truncated: true, apps: [] } }),
    report([], { inventory: { schema_version: 1, total_installed: 1, truncated: false, apps: [] } }),
    report([], { inventory: { schema_version: 1, total_installed: 0, truncated: true, apps: [] } }),
    { device_id: id, current_revision: 3, reported_at: null, policy_revision: 1, inventory: null }
  ]) assert.throws(() => parseDeviceApps(bad, id), /INVALID_APP_INVENTORY/);
  const partial = report([app()]); partial.inventory.total_installed = 620; partial.inventory.truncated = true;
  assert.equal(parseDeviceApps(partial, id).inventory.total_installed, 620);
});

test('phone-detected video capability requires a separate video exception and ordinary app grants do not override it', () => {
  const video = app('com.example.dynamicvideo', { video_capable: true });
  assert.equal(inventoryVideoBlocked(video, policy()), true);
  assert.equal(inventoryVideoBlocked(video, policy({ app_overrides: { [video.package_name]: true } })), true);
  assert.equal(inventoryVideoBlocked(video, policy({ video_exceptions: [video.package_name] })), false);
  assert.equal(inventoryVideoBlocked(video, policy({ video_exceptions: [video.package_name], video_denials: [video.package_name] })), true);
  assert.equal(inventoryVideoBlocked(app(), policy()), false);
  assert.equal(inventoryVideoBlocked(video, null), true);
});

test('a rule is not confirmed by a stale, incomplete, disabled or still-hidden phone report', () => {
  assert.equal(appReactivationState(report(), app(), 8), 'pending');
  assert.equal(appReactivationState(report([], { current_revision: 8, policy_revision: 8 }), null, 8), 'pending');
  assert.equal(appReactivationState(report([], { current_revision: 8, policy_revision: 8 }), app(), 8), 'stillHidden');
  assert.equal(appReactivationState(report([], { current_revision: 8, policy_revision: 8 }), app('com.example.music', { hidden: false, enabled: false }), 8), 'pending');
  assert.equal(appReactivationState(report([], { current_revision: 8, policy_revision: 8 }), app('com.example.music', { hidden: false }), 8), 'confirmed');
  assert.equal(appReactivationState(report([], { current_revision: 8, policy_revision: null }), app('com.example.music', { hidden: false }), 8), 'pending');
});

function node(tag = 'div') {
  return { tagName: tag, children: [], textContent: '', hidden: false, disabled: false, value: '', attributes: {},
    append(...values) { this.children.push(...values); }, replaceChildren(...values) { this.children = values; },
    setAttribute(key, value) { this.attributes[key] = value; }, addEventListener(name, callback) { this['on' + name] = callback; }
  };
}
const text = element => element.textContent + element.children.map(text).join(' ');
const descendants = element => [element, ...element.children.flatMap(descendants)];
const button = (f, label = 'Réactiver') => descendants(f.list).find(element => element.tagName === 'button' && element.textContent === label);
function fixture(t, { load, allow, openVideoSettings } = {}) {
  const document = { createElement: node };
  const nodes = new Map(['root', 'search', 'filter', 'refresh', 'report', 'error', 'partial', 'pending', 'confirmed', 'list']
    .map(key => [key, node()]));
  nodes.get('filter').value = 'hidden';
  for (const key of ['error', 'partial', 'pending', 'confirmed']) nodes.get(key).hidden = true;
  const selectors = new Map([
    ['[data-app-inventory-root]', 'root'], ['[data-app-search]', 'search'], ['[data-app-filter]', 'filter'],
    ['[data-app-refresh]', 'refresh'], ['[data-app-report]', 'report'], ['[data-app-error]', 'error'],
    ['[data-app-partial]', 'partial'], ['[data-app-pending]', 'pending'], ['[data-app-confirmed]', 'confirmed'], ['[data-phone-apps]', 'list']
  ]);
  const host = { isConnected: true, innerHTML: '', ownerDocument: document,
    querySelector(selector) { return nodes.get(selectors.get(selector)); } };
  const calls = [];
  const controller = mountDeviceAppInventory(host, { deviceId: id, language: 'fr',
    api: { async loadDeviceApps(device) { calls.push(['load', device]); return load ? load() : report(); } },
    applyAllow: async name => { calls.push(['allow', name]); return allow ? allow(name) : policy({ revision: 8 }); }, openVideoSettings });
  t.after(() => controller.dispose());
  controller.setPolicy(policy());
  return { host, controller, nodes, list: nodes.get('list'), calls };
}

test('reactivation stays pending until a sufficiently recent phone report confirms visible state', async t => {
  let latest = report();
  const f = fixture(t, { load: () => latest });
  await flush();
  assert.match(text(f.list), /Music/);
  await button(f).onclick(); await flush();
  assert.deepEqual(f.calls.filter(call => call[0] === 'allow'), [['allow', 'com.example.music']]);
  assert.match(text(f.list), /en attente du téléphone/);
  assert.equal(f.nodes.get('confirmed').hidden, true);
  latest = report([app()], { current_revision: 8, policy_revision: 8 });
  await f.controller.refresh();
  assert.match(text(f.list), /encore cette application comme masquée/);
  latest = report([app('com.example.music', { hidden: false })], { current_revision: 8, policy_revision: 7 });
  await f.controller.refresh();
  assert.equal(f.nodes.get('confirmed').hidden, true);
  assert.match(text(f.list), /en attente du téléphone/);
  latest = report([app('com.example.music', { hidden: false })], { current_revision: 8, policy_revision: 8 });
  await f.controller.refresh();
  assert.match(f.nodes.get('confirmed').textContent, /Réactivation confirmée.*Music/);
  assert.equal(f.nodes.get('pending').hidden, true);
  assert.doesNotMatch(text(f.list), /Music/);
});

test('video actions open the explicit exception form without sending an ordinary allowance', async t => {
  const opened = [];
  const video = app('com.example.video', { video_capable: true });
  const f = fixture(t, { load: () => report([video]), openVideoSettings: name => opened.push(name) });
  await flush();
  assert.equal(button(f), undefined);
  await button(f, 'Gérer l’exception vidéo').onclick();
  assert.deepEqual(opened, [video.package_name]);
  assert.equal(f.calls.some(call => call[0] === 'allow'), false);
  f.controller.setPolicy(policy({ video_exceptions: [video.package_name] }));
  assert.ok(button(f));
  f.controller.setPolicy(policy({ video_exceptions: [video.package_name], video_denials: [video.package_name] }));
  assert.equal(button(f), undefined);
});

test('protected, Android-disabled and unknown-visibility apps never show reactivation buttons', async t => {
  const f = fixture(t, { load: () => report([
    app('com.example.core', { manageable: false }), app('com.example.disabled', { enabled: false }),
    app('com.example.unknown', { hidden: null })
  ]) });
  await flush();
  assert.equal(button(f), undefined);
  assert.match(text(f.list), /Composant Android protégé/);
  assert.match(text(f.list), /Désactivée dans Android/);
  f.nodes.get('filter').value = 'all'; f.nodes.get('filter').onchange();
  assert.match(text(f.list), /Visibilité non confirmée/);
  assert.equal(button(f), undefined);
});

test('never-received and failed reads do not invent zero application counts; labels remain text', async t => {
  let latest = { device_id: id, current_revision: 0, reported_at: null, policy_revision: null, inventory: null };
  const f = fixture(t, { load: () => { if (latest === 'error') throw new Error('offline'); return latest; } });
  await flush();
  assert.match(f.nodes.get('report').textContent, /Aucun inventaire reçu/);
  assert.doesNotMatch(f.nodes.get('report').textContent, /0 applications/);
  latest = 'error'; await f.controller.refresh();
  assert.equal(f.nodes.get('error').hidden, false);
  assert.equal(f.list.children.length, 0);
  const label = '<img src=x onerror=alert(1)>';
  latest = report([app('com.example.safe', { label })]);
  latest.inventory.truncated = true; latest.inventory.total_installed = 800;
  await f.controller.refresh();
  assert.equal(f.nodes.get('partial').hidden, false);
  assert.ok(descendants(f.list).some(element => element.tagName === 'strong' && element.textContent === label));
  assert.equal(descendants(f.list).some(element => element.tagName === 'img'), false);
});

test('refresh preserves searches and filters, and stale buttons cannot restore a newly protected app', async t => {
  let latest = report();
  const f = fixture(t, { load: () => latest });
  await flush();
  const staleButton = button(f);
  f.nodes.get('search').value = 'com.example'; f.nodes.get('search').oninput();
  f.nodes.get('filter').value = 'all'; f.nodes.get('filter').onchange();
  latest = report([app('com.example.music', { manageable: false })]);
  await f.controller.refresh();
  assert.equal(f.nodes.get('search').value, 'com.example');
  assert.equal(f.nodes.get('filter').value, 'all');
  await staleButton.onclick();
  assert.equal(f.calls.some(call => call[0] === 'allow'), false);
});

test('dispose cancels automatic refreshes and ignores late inventory responses', async t => {
  const timers = new Map(); let next = 0;
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => { const key = ++next; timers.set(key, { fn, ms }); return key; });
  t.mock.method(globalThis, 'clearTimeout', key => { timers.delete(key); });
  let resolve;
  const f = fixture(t, { load: () => new Promise(done => { resolve = done; }) });
  assert.equal([...timers.values()][0].ms, 25_000);
  f.controller.dispose();
  assert.equal(timers.size, 0);
  resolve(report()); await flush();
  assert.equal(f.list.children.length, 0);
});

test('request failures remain unconfirmed and parent busy state prevents duplicate mutations', async t => {
  const f = fixture(t, { allow: async () => { throw new Error('offline'); } });
  await flush();
  const action = button(f);
  f.controller.setBusy(true);
  assert.equal(button(f).disabled, true);
  await action.onclick();
  assert.equal(f.calls.some(call => call[0] === 'allow'), false);
  f.controller.setBusy(false);
  await button(f).onclick(); await flush();
  assert.equal(f.nodes.get('confirmed').hidden, true);
  assert.match(f.nodes.get('error').textContent, /Impossible d’enregistrer la demande/);
  assert.equal(f.calls.filter(call => call[0] === 'allow').length, 1);
});

test('all inventory workflow messages are translated in every supported language', () => {
  for (const language of ['fr', 'en', 'he', 'yi']) for (const key of ['title', 'search', 'filter', 'hidden', 'all',
    'refresh', 'loading', 'never', 'error', 'missing', 'lastReport', 'received', 'unknown', 'visible', 'hiddenState',
    'protected', 'disabled', 'reactivate', 'videoRequired', 'videoManage', 'policyLoading', 'pending', 'stillHidden',
    'confirmed', 'truncated', 'noMatches', 'requestFailed', 'pendingHint']) {
    assert.notEqual(deviceAppsCopy(language, key), key, language + ':' + key);
  }
});
