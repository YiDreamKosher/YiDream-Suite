import test from 'node:test';
import assert from 'node:assert/strict';
import {
  devicePolicyFailureReasons, renderDevicePolicyStatus, startDevicePolicyStatusRefresh,
  mountDeviceControls
} from '../src/device-controls.js';
import { deviceCopy } from '../src/device-control-copy.js';

const failureCodes = [
  'not_device_owner', 'critical_package_conflict', 'installation_channel_conflict',
  'unmanaged_package_conflict', 'visibility_state_failed', 'hide_refused', 'restore_refused',
  'permission_identity_rejected', 'permission_state_unavailable', 'permission_grant_refused',
  'local_cache_failed', 'debugging_not_blocked', 'unknown_sources_not_blocked',
  'app_updates_blocked', 'maintenance_key_missing', 'security_state_unavailable'
];
const failedPolicy = failures => ({
  revision: 9, applied_revision: 9, last_sync_at: '2026-12-01T10:00:00Z', apply_failed: true,
  apply_diagnostics: { app_version: 'v6.7.1', app_version_code: 29, android_sdk: 33, failures }
});
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

test('every supported device failure has an actionable translation in all four languages', () => {
  for (const language of ['fr', 'en', 'he', 'yi']) {
    const reasons = failureCodes.flatMap(code => devicePolicyFailureReasons(failedPolicy([{ code }]), language));
    assert.equal(reasons.length, failureCodes.length, language);
    for (let i = 0; i < reasons.length; i++) {
      assert.equal(reasons[i], deviceCopy(language, 'applyFailure_' + failureCodes[i]));
      assert.ok(reasons[i].length > 30);
      assert.ok(!reasons[i].startsWith('applyFailure_'));
    }
  }
  const reason = { code: 'permission_grant_refused', package_name: 'com.yidream.mdm', permission: 'android.permission.POST_NOTIFICATIONS' };
  const [text] = devicePolicyFailureReasons(failedPolicy([reason, reason]), 'fr');
  assert.match(text, /com\.yidream\.mdm; android\.permission\.POST_NOTIFICATIONS/);
  assert.equal(devicePolicyFailureReasons(failedPolicy([reason, reason]), 'fr').length, 1);
});

test('untrusted reports allow only bounded known reasons and Android identifiers', () => {
  for (const diagnostics of [null, true, [], {}, { failures: 'hide_refused' }]) {
    assert.deepEqual(devicePolicyFailureReasons({ apply_failed: true, apply_diagnostics: diagnostics }, 'en'), []);
  }
  const untrusted = [
    null, [], 'hide_refused', { code: 'toString' }, { code: '__proto__' },
    { code: '<img src=x onerror=alert(1)>' },
    { code: 'hide_refused', package_name: '<img src=x onerror=alert(1)>' },
    { code: 'hide_refused', permission: 'android.permission.CAMERA\nsecret' },
    { code: 'hide_refused', package_name: 'com.' + 'x'.repeat(197) },
    { code: 'hide_refused', package_name: 'com.1invalid' },
    { code: 'hide_refused', permission: { toString: () => 'android.permission.CAMERA' } },
    { code: 'hide_refused', package_name: 'com.example.app', error: '<script>secret</script>' }
  ];
  const policy = failedPolicy(untrusted);
  policy.apply_diagnostics.app_version = '<img src=x onerror=alert(1)>';
  const reasons = devicePolicyFailureReasons(policy, 'en');
  assert.equal(reasons.length, 1);
  assert.match(reasons[0], /com\.example\.app/);
  assert.doesNotMatch(reasons.join(''), /<|secret|onerror/);
  const many = Array.from({ length: 1_000 }, (_, i) => ({ code: 'hide_refused', package_name: `com.example.app${i}` }));
  assert.equal(devicePolicyFailureReasons(failedPolicy(many), 'en').length, 12);
  assert.deepEqual(devicePolicyFailureReasons({ ...failedPolicy(many), apply_failed: false }, 'en'), []);
});

function element(document) {
  return {
    ownerDocument: document, dataset: {}, children: [], hidden: false, textContent: '', value: '', checked: false,
    set innerHTML(value) { throw new Error('Dynamic status content must use textContent'); },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    setAttribute(name, value) { this[name] = value; },
    removeAttribute(name) { delete this[name]; },
    addEventListener(name, callback) { this['on' + name] = callback; },
    click() { return this.onclick?.(); },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };
}
function statusFixture() {
  const document = { documentElement: {}, createElement: tag => ({ ...element(document), tagName: tag }) };
  return { status: element(document), syncStatus: element(document), diagnostics: element(document) };
}

test('diagnostics use text nodes and cannot turn a failed or pending policy green', () => {
  const nodes = statusFixture();
  const failure = { code: 'permission_grant_refused', package_name: 'com.yidream.mdm', permission: 'android.permission.CAMERA' };
  renderDevicePolicyStatus(nodes, failedPolicy([failure]), 'fr');
  assert.equal(nodes.status.dataset.state, 'rulesFailed');
  assert.equal(nodes.status.textContent, deviceCopy('fr', 'rulesFailed'));
  assert.equal(nodes.diagnostics.hidden, false);
  assert.equal(nodes.diagnostics.children.length, 1);
  assert.match(nodes.diagnostics.children[0].textContent, /com\.yidream\.mdm; android\.permission\.CAMERA/);
  renderDevicePolicyStatus(nodes, failedPolicy([{ code: 'unknown' }]), 'fr');
  assert.equal(nodes.status.dataset.state, 'rulesFailed');
  assert.equal(nodes.diagnostics.hidden, true);
  assert.deepEqual(nodes.diagnostics.children, []);
  const legacy = failedPolicy([]); delete legacy.apply_diagnostics;
  renderDevicePolicyStatus(nodes, legacy, 'fr');
  assert.equal(nodes.status.dataset.state, 'rulesFailed');
  renderDevicePolicyStatus(nodes, { ...legacy, apply_failed: false, revision: 10 }, 'fr');
  assert.equal(nodes.status.dataset.state, 'rulesPending');
  renderDevicePolicyStatus(nodes, { ...legacy, apply_failed: false }, 'fr');
  assert.equal(nodes.status.dataset.state, 'rulesApplied');
  assert.equal(nodes.diagnostics.hidden, true);
});

function fakeClock(t) {
  let nextId = 0;
  const timers = new Map();
  const observers = [];
  t.mock.method(globalThis, 'setTimeout', (callback, milliseconds) => {
    const id = ++nextId; timers.set(id, { callback, milliseconds }); return id;
  });
  t.mock.method(globalThis, 'clearTimeout', id => { timers.delete(id); });
  const originalObserver = Object.getOwnPropertyDescriptor(globalThis, 'MutationObserver');
  globalThis.MutationObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe() {}
    disconnect() { this.disconnected = true; }
  };
  t.after(() => {
    if (originalObserver) Object.defineProperty(globalThis, 'MutationObserver', originalObserver);
    else delete globalThis.MutationObserver;
  });
  return {
    timers, observers,
    tick() {
      assert.equal(timers.size, 1);
      const [id, timer] = timers.entries().next().value;
      assert.equal(timer.milliseconds, 25_000);
      timers.delete(id);
      return timer.callback();
    }
  };
}

test('background status refresh keeps failures on network errors and stops on removal', async t => {
  const clock = fakeClock(t);
  const nodes = statusFixture();
  const host = { isConnected: true, ownerDocument: nodes.status.ownerDocument };
  let calls = 0;
  let reject = true;
  renderDevicePolicyStatus(nodes, failedPolicy([]), 'en');
  startDevicePolicyStatusRefresh(host, {
    loadPolicy: async () => { calls++; if (reject) throw new Error('offline'); return { ...failedPolicy([]), apply_failed: false }; },
    renderStatus: policy => renderDevicePolicyStatus(nodes, policy, 'en')
  });
  await clock.tick();
  assert.equal(nodes.status.dataset.state, 'rulesFailed');
  reject = false;
  await clock.tick();
  assert.equal(nodes.status.dataset.state, 'rulesApplied');
  assert.equal(calls, 2);
  host.isConnected = false;
  clock.observers[0].callback();
  assert.equal(clock.timers.size, 0);
  assert.equal(clock.observers[0].disconnected, true);
});

test('polling skips busy forms and discards replies superseded by a save or unmount', async t => {
  const clock = fakeClock(t);
  const nodes = statusFixture();
  const host = { isConnected: true, ownerDocument: nodes.status.ownerDocument };
  let busy = true, version = 0, current = true, calls = 0, renders = 0, resolve;
  const refresh = startDevicePolicyStatusRefresh(host, {
    loadPolicy: () => { calls++; return new Promise(done => { resolve = done; }); },
    renderStatus: () => { renders++; }, isBusy: () => busy,
    getVersion: () => version, isCurrent: () => current
  });
  await clock.tick();
  assert.equal(calls, 0);
  busy = false;
  const beforeSave = clock.tick();
  version++;
  resolve(failedPolicy([]));
  await beforeSave;
  assert.equal(renders, 0);
  const beforeUnmount = clock.tick();
  current = false;
  clock.observers[0].callback();
  resolve(failedPolicy([]));
  await beforeUnmount;
  assert.equal(renders, 0);
  assert.equal(clock.timers.size, 0);
  assert.equal(clock.observers[0].disconnected, true);
  refresh.dispose();
});

function mountedControlsFixture({ inventory = false } = {}) {
  const nodes = statusFixture();
  const document = nodes.status.ownerDocument;
  const make = () => element(document);
  const settings = make();
  settings.elements = { profile: make(), appRequests: make(), siteRequests: make() };
  const openProfile = make();
  settings.elements.profile.querySelector = selector => selector === '[data-open-profile-option]' ? openProfile : null;
  const settingsNote = make();
  settings.querySelector = () => settingsNote;
  const form = make();
  form.elements = { kind: make(), target: make(), action: make(), expires: make() };
  form.elements.kind.value = 'site'; form.elements.action.value = 'allow';
  const siteOption = make(), temporaryOption = make();
  form.elements.kind.querySelector = () => siteOption;
  form.elements.action.querySelector = () => temporaryOption;
  form.querySelector = () => make();
  const sections = make(), sectionWeb = make(), sectionStore = make(), sectionHint = make();
  sections.querySelector = selector => selector === '[data-web-enabled]' ? sectionWeb
    : selector === '[data-store-enabled]' ? sectionStore : sectionHint;
  const clientForm = make(); clientForm.elements = { name: make(), group: make() };
  const clientHost = { isConnected: true, classList: { add() {} }, innerHTML: '',
    querySelector: () => clientForm, querySelectorAll: () => [],
    replaceChildren() { this.innerHTML = ''; } };
  const inventoryNodes = new Map(['root', 'search', 'filter', 'refresh', 'report', 'error', 'partial', 'pending', 'confirmed', 'list']
    .map(key => [key, make()]));
  inventoryNodes.get('filter').value = 'hidden';
  for (const key of ['error', 'partial', 'pending', 'confirmed']) inventoryNodes.get(key).hidden = true;
  const inventorySelectors = new Map([
    ['[data-app-inventory-root]', 'root'], ['[data-app-search]', 'search'], ['[data-app-filter]', 'filter'],
    ['[data-app-refresh]', 'refresh'], ['[data-app-report]', 'report'], ['[data-app-error]', 'error'],
    ['[data-app-partial]', 'partial'], ['[data-app-pending]', 'pending'], ['[data-app-confirmed]', 'confirmed'], ['[data-phone-apps]', 'list']
  ]);
  const inventoryHost = { isConnected: true, innerHTML: '', ownerDocument: document,
    querySelector: selector => inventoryNodes.get(inventorySelectors.get(selector)) };
  const rules = make();
  const children = new Map([
    ['[data-policy-status]', nodes.status], ['[data-policy-sync]', nodes.syncStatus],
    ['[data-policy-diagnostics]', nodes.diagnostics], ['[data-policy-error]', make()],
    ['[data-rule-list]', make()], ['[data-rule-form]', form], ['[data-refresh-policy]', make()],
    ['[data-device-settings]', settings], ['[data-device-settings-status]', make()],
    ['[data-device-sections]', sections], ['[data-web-enabled]', sectionWeb],
    ['[data-store-enabled]', sectionStore], ['[data-sections-status]', make()], ['[data-rule-count]', make()]
  ]);
  rules.querySelector = selector => children.get(selector) || null;
  if (inventory) children.set('[data-device-app-inventory]', inventoryHost);
  const host = { isConnected: true, ownerDocument: document, innerHTML: '', querySelector: selector =>
    selector === '[data-client-assignment-host]' ? clientHost : selector === '[data-rules]' ? rules : null };
  return { host, nodes, settings, form, sections, children, inventoryNodes, openProfile };
}

test('an installed Open profile can save request settings, with new Open enrolment only over USB', async t => {
  const f = mountedControlsFixture();
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = f.host.ownerDocument;
  t.after(() => {
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else delete globalThis.document;
  });
  let policy = { ...failedPolicy([]), device_profile: 'open', app_requests_enabled: false,
    site_requests_enabled: false, web_enabled: true, app_store_enabled: true };
  const saves = [];
  const controller = mountDeviceControls(f.host, {
    device: { id: 'phone', platform: 'Android', configuration_status: 'configured', user_id: 'admin' },
    clients: [], language: 'fr', packages: [], api: {
      loadDevicePolicy: async () => policy,
      saveDeviceControls: async (...args) => { saves.push(args); return policy; }
    }
  });
  t.after(() => controller.dispose());
  await flush();
  assert.equal(f.settings.elements.profile.value, 'open');
  assert.equal(f.openProfile.hidden, false);
  f.settings.elements.siteRequests.checked = true;
  await f.settings.onsubmit({ preventDefault() {} });
  assert.deepEqual(saves, [['phone', 'open', false, true]]);

  policy = { ...policy, device_profile: 'qin' };
  await f.children.get('[data-refresh-policy]').onclick();
  assert.equal(f.openProfile.disabled, true);
  assert.equal(f.openProfile.hidden, true);
  f.settings.elements.profile.value = 'open';
  await f.settings.onsubmit({ preventDefault() {} });
  assert.equal(saves.length, 1);
});

test('mounted controls refresh only status and preserve unsaved profile, permission and rule fields', async t => {
  const clock = fakeClock(t);
  const fixture = mountedControlsFixture();
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = fixture.host.ownerDocument;
  t.after(() => {
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else delete globalThis.document;
  });
  let policy = { ...failedPolicy([{ code: 'local_cache_failed' }]), device_profile: 'qin',
    app_requests_enabled: false, site_requests_enabled: false, web_enabled: true, app_store_enabled: true };
  const controller = mountDeviceControls(fixture.host, {
    device: { id: 'phone', platform: 'Android', configuration_status: 'configured', user_id: 'admin' },
    clients: [], language: 'fr', packages: [], api: {
      loadDevicePolicy: async () => policy,
      saveDeviceSections: async () => { throw new Error('offline'); }
    }
  });
  await flush();
  assert.equal(fixture.nodes.status.dataset.state, 'rulesFailed');
  assert.equal(fixture.settings.elements.profile.value, 'qin');
  fixture.settings.elements.profile.value = 'mp3';
  fixture.settings.elements.appRequests.checked = true;
  fixture.settings.elements.siteRequests.checked = true;
  fixture.form.elements.target.value = 'unfinished.example';
  fixture.form.elements.action.value = 'temporary';
  fixture.form.elements.expires.value = '2026-12-12T12:00';
  fixture.children.get('[data-web-enabled]').checked = false;
  policy = { ...policy, apply_failed: false, apply_diagnostics: null };
  await clock.tick();
  assert.equal(fixture.nodes.status.dataset.state, 'rulesApplied');
  assert.equal(fixture.nodes.diagnostics.hidden, true);
  assert.equal(fixture.settings.elements.profile.value, 'mp3');
  assert.equal(fixture.settings.elements.appRequests.checked, true);
  assert.equal(fixture.settings.elements.siteRequests.checked, true);
  assert.equal(fixture.form.elements.target.value, 'unfinished.example');
  assert.equal(fixture.form.elements.action.value, 'temporary');
  assert.equal(fixture.form.elements.expires.value, '2026-12-12T12:00');
  assert.equal(fixture.children.get('[data-web-enabled]').checked, false);
  await fixture.children.get('[data-web-enabled]').onchange();
  assert.equal(fixture.nodes.status.dataset.state, 'rulesApplied');
  controller.dispose();
  assert.equal(clock.timers.size, 0);
});

test('phone-app reactivation uses the device rule API, updates the main policy status and waits for inventory confirmation', async t => {
  const f = mountedControlsFixture({ inventory: true });
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = f.host.ownerDocument;
  let controller;
  t.after(() => {
    controller?.dispose();
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else delete globalThis.document;
  });
  const id = '20000000-0000-4000-8000-000000000001';
  const name = 'com.example.music';
  let policy = { revision: 7, applied_revision: 7, apply_failed: false, last_sync_at: '2026-12-02T17:00:00Z',
    apps: {}, app_overrides: {}, sites: {}, device_profile: 'mp3', video_blocked: false, video_exceptions: [],
    app_requests_enabled: false, site_requests_enabled: false, web_enabled: false, app_store_enabled: false };
  const app = { package_name: name, label: 'Music', hidden: true, enabled: true, system: false, manageable: true, video_capable: false };
  let inventory = { device_id: id, policy_revision: 7, current_revision: 7, reported_at: '2026-12-02T17:00:00Z',
    inventory: { schema_version: 1, total_installed: 1, truncated: false, apps: [app] } };
  const calls = [];
  controller = mountDeviceControls(f.host, {
    device: { id, platform: 'Android', configuration_status: 'configured', user_id: 'admin' },
    clients: [], language: 'fr', packages: [], api: {
      loadDevicePolicy: async () => policy,
      loadDeviceApps: async device => { assert.equal(device, id); return inventory; },
      setDeviceRule: async (...args) => {
        calls.push(args);
        policy = { ...policy, revision: 8, apps: { [name]: true }, app_overrides: { [name]: true } };
        inventory = { ...inventory, current_revision: 8 };
        return policy;
      }
    }
  });
  for (let i = 0; i < 8; i++) await Promise.resolve();
  const walk = node => [node, ...node.children.flatMap(walk)];
  const action = walk(f.inventoryNodes.get('list')).find(node => node.tagName === 'button' && node.textContent === 'Réactiver');
  assert.ok(action);
  await action.onclick();
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.deepEqual(calls, [[id, 'app', name, true]]);
  assert.equal(f.nodes.status.dataset.state, 'rulesPending');
  assert.equal(f.inventoryNodes.get('confirmed').hidden, true);
  inventory = { ...inventory, policy_revision: 8, inventory: { ...inventory.inventory, apps: [{ ...app, hidden: false }] } };
  await f.inventoryNodes.get('refresh').onclick();
  assert.match(f.inventoryNodes.get('confirmed').textContent, /Réactivation confirmée.*Music/);
});
