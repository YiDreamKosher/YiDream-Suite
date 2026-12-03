import { deviceAppsCopy } from './device-app-inventory-copy.js';

const packageId = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const revision = value => Number.isSafeInteger(value) && value >= 0;
const timestamp = value => typeof value === 'string' && value.length <= 40 &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));

/** Validate the whole bounded report before rendering any of its untrusted data. */
export function parseDeviceApps(value, deviceId) {
  if (!record(value) || !uuid.test(deviceId) || value.device_id !== deviceId || !revision(value.current_revision)) {
    throw new Error('INVALID_APP_INVENTORY');
  }
  if (value.inventory === null) {
    if (value.reported_at !== null || value.policy_revision !== null) throw new Error('INVALID_APP_INVENTORY');
    return { device_id: deviceId, current_revision: value.current_revision, reported_at: null, policy_revision: null, inventory: null };
  }
  const source = value.inventory;
  if (!timestamp(value.reported_at) || !revision(value.policy_revision) || value.policy_revision > value.current_revision ||
      !record(source) || source.schema_version !== 1 || !Array.isArray(source.apps) || source.apps.length > 500 ||
      !Number.isSafeInteger(source.total_installed) || source.total_installed < source.apps.length || source.total_installed > 10_000 ||
      typeof source.truncated !== 'boolean' || source.truncated !== (source.total_installed > source.apps.length)) throw new Error('INVALID_APP_INVENTORY');
  const seen = new Set();
  const apps = source.apps.map(app => {
    if (!record(app) || typeof app.package_name !== 'string' || app.package_name.length > 200 || !packageId.test(app.package_name) ||
        seen.has(app.package_name) || typeof app.label !== 'string' || [...app.label].length > 120 || !app.label.trim() ||
        /[\u0000-\u001f\u007f-\u009f]/.test(app.label) || ![true, false, null].includes(app.hidden) ||
        ['enabled', 'system', 'manageable', 'video_capable'].some(key => typeof app[key] !== 'boolean')) {
      throw new Error('INVALID_APP_INVENTORY');
    }
    seen.add(app.package_name);
    return { package_name: app.package_name, label: app.label, hidden: app.hidden, enabled: app.enabled,
      system: app.system, manageable: app.manageable, video_capable: app.video_capable };
  });
  return { device_id: deviceId, current_revision: value.current_revision, policy_revision: value.policy_revision,
    reported_at: value.reported_at, inventory: { schema_version: 1, total_installed: source.total_installed,
      truncated: source.truncated, apps } };
}

export function inventoryVideoBlocked(app, policy) {
  if (!policy) return true;
  const capable = app.video_capable || policy.video_capable_packages?.includes(app.package_name);
  const blocks = typeof policy.video_blocked === 'boolean' ? policy.video_blocked : policy.device_profile === 'mp3';
  return Boolean(capable && (policy.video_denials?.includes(app.package_name) ||
    (blocks && !policy.video_exceptions?.includes(app.package_name))));
}

/** A rule request is acknowledged only by a later, sufficiently recent phone report. */
export function appReactivationState(report, app, requestedRevision) {
  if (!revision(requestedRevision) || !report?.inventory || !revision(report.policy_revision) ||
      report.policy_revision < requestedRevision || !app) return 'pending';
  if (app.hidden === false && app.enabled === true) return 'confirmed';
  return app.hidden === true ? 'stillHidden' : 'pending';
}

const emptyController = { setPolicy() {}, setBusy() {}, refresh() {}, dispose() {} };

export function mountDeviceAppInventory(host, { deviceId, language, api, applyAllow, openVideoSettings }) {
  if (!host) return emptyController;
  const copy = key => deviceAppsCopy(language, key);
  host.innerHTML = `<details class="device-control-section device-app-inventory" data-app-inventory-root>
    <summary>${copy('title')}</summary><div class="device-section-content">
      <div class="device-app-inventory-toolbar">
        <label>${copy('search')}<input type="search" data-app-search autocomplete="off" maxlength="200"></label>
        <label>${copy('filter')}<select data-app-filter><option value="hidden">${copy('hidden')}</option><option value="all">${copy('all')}</option></select></label>
        <button type="button" class="button" data-app-refresh>${copy('refresh')}</button>
      </div>
      <p data-app-report role="status" aria-live="polite"></p>
      <p data-app-error role="alert" hidden></p><p class="device-app-report-note" data-app-partial hidden>${copy('truncated')}</p>
      <p class="device-app-report-note" data-app-pending hidden>${copy('pendingHint')}</p>
      <p data-app-confirmed role="status" hidden></p><div class="device-phone-app-list" data-phone-apps></div>
    </div></details>`;
  const root = host.querySelector('[data-app-inventory-root]');
  const search = host.querySelector('[data-app-search]'), filter = host.querySelector('[data-app-filter]');
  const refreshButton = host.querySelector('[data-app-refresh]'), reportStatus = host.querySelector('[data-app-report]');
  const error = host.querySelector('[data-app-error]'), partial = host.querySelector('[data-app-partial]');
  const pendingNote = host.querySelector('[data-app-pending]'), confirmation = host.querySelector('[data-app-confirmed]');
  const list = host.querySelector('[data-phone-apps]');
  const document = host.ownerDocument;
  let disposed = false, loading = false, requestVersion = 0, policy = null, report = null;
  let timer, observer, mutating = null, parentBusy = false;
  let actionError = '', reportError = '';
  const pending = new Map();
  const active = () => !disposed && host.isConnected && host.querySelector('[data-app-inventory-root]') === root;
  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  function setError(message, source = 'report') {
    if (source === 'action') actionError = message; else reportError = message;
    error.textContent = actionError || reportError;
    error.hidden = !error.textContent;
  }
  function reconcile() {
    const confirmed = [];
    for (const [name, command] of pending) {
      const app = report?.inventory?.apps.find(item => item.package_name === name);
      if (appReactivationState(report, app, command.revision) === 'confirmed') {
        pending.delete(name);
        confirmed.push(command.label);
      }
    }
    if (confirmed.length) {
      confirmation.textContent = copy('confirmed') + ' : ' + confirmed.join(', ');
      confirmation.hidden = false;
    }
    pendingNote.hidden = !pending.size;
  }
  function renderRows() {
    list.replaceChildren();
    if (!report?.inventory) return;
    const query = search.value.trim().toLocaleLowerCase();
    const apps = report.inventory.apps.filter(app => (filter.value === 'all' || app.hidden === true || pending.has(app.package_name)) &&
      (!query || (app.label + ' ' + app.package_name).toLocaleLowerCase().includes(query)));
    if (!apps.length) { list.append(element('p', copy('noMatches'), 'device-app-report-note')); return; }
    for (const app of apps) {
      const row = element('div', null, 'device-phone-app');
      const identity = element('div', null, 'device-phone-app-identity');
      identity.append(element('strong', app.label));
      const packageName = element('code', app.package_name); packageName.dir = 'ltr'; identity.append(packageName);
      const state = element('p', copy(app.hidden === true ? 'hiddenState' : app.hidden === false ? 'visible' : 'unknown'));
      identity.append(state); row.append(identity);
      const action = element('div', null, 'device-phone-app-action');
      const command = pending.get(app.package_name);
      if (command) {
        action.append(element('span', copy(appReactivationState(report, app, command.revision))));
      } else if (!app.enabled) action.append(element('span', copy('disabled')));
      else if (!app.manageable) action.append(element('span', copy('protected')));
      else if (app.hidden === true) {
        if (!policy) action.append(element('span', copy('policyLoading')));
        else if (inventoryVideoBlocked(app, policy)) {
          action.append(element('span', copy('videoRequired')));
          if (openVideoSettings) {
            const button = element('button', copy('videoManage'), 'button'); button.type = 'button';
            button.disabled = Boolean(mutating) || parentBusy;
            button.onclick = () => { if (active() && !mutating && !parentBusy) openVideoSettings(app.package_name); };
            action.append(button);
          }
        } else {
          const button = element('button', copy('reactivate'), 'button'); button.type = 'button';
          button.disabled = Boolean(mutating) || parentBusy;
          button.setAttribute('aria-label', copy('reactivate') + ' ' + app.label + ' (' + app.package_name + ')');
          button.onclick = () => reactivate(app);
          action.append(button);
        }
      }
      row.append(action); list.append(row);
    }
  }
  async function reactivate(app) {
    app = report?.inventory?.apps.find(item => item.package_name === app.package_name);
    if (!active() || !app || mutating || parentBusy || !policy || pending.has(app.package_name) ||
        app.hidden !== true || !app.enabled || !app.manageable || inventoryVideoBlocked(app, policy)) return;
    mutating = app.package_name;
    requestVersion++;
    setError('', 'action'); renderRows();
    try {
      const result = applyAllow ? await applyAllow(app.package_name) : await api.setDeviceRule(deviceId, 'app', app.package_name, true);
      if (!active()) return;
      if (!result || !revision(result.revision)) throw new Error('INVALID_POLICY');
      pending.set(app.package_name, { revision: result.revision, label: app.label });
      policy = result;
      confirmation.hidden = true;
      reconcile();
    } catch {
      if (active()) setError(copy('requestFailed'), 'action');
    } finally {
      mutating = null;
      if (active()) { renderRows(); void refresh(); }
    }
  }
  async function refresh() {
    if (!active() || loading || mutating) return;
    loading = true;
    const version = requestVersion;
    refreshButton.disabled = true;
    if (!report) reportStatus.textContent = copy('loading');
    try {
      const result = parseDeviceApps(await api.loadDeviceApps(deviceId), deviceId);
      if (!active() || version !== requestVersion || mutating) return;
      if (!report || result.current_revision >= report.current_revision) report = result;
      setError('');
      if (report.inventory) {
        reportStatus.textContent = copy('lastReport') + ' : ' + new Date(report.reported_at).toLocaleString(language) +
          ' · ' + report.inventory.apps.length + ' ' + copy('received');
      } else reportStatus.textContent = copy('never');
      partial.hidden = !report.inventory?.truncated;
      reconcile(); renderRows();
    } catch (problem) {
      if (!active() || version !== requestVersion) return;
      if (!report) reportStatus.textContent = '';
      setError(copy(problem?.code === 'PGRST202' ? 'missing' : 'error'));
    } finally {
      loading = false;
      if (active()) refreshButton.disabled = false;
    }
  }
  function schedule() {
    clearTimeout(timer);
    if (!active()) { dispose(); return; }
    timer = setTimeout(async () => { await refresh(); schedule(); }, 25_000);
  }
  function dispose() {
    disposed = true; requestVersion++; clearTimeout(timer); observer?.disconnect();
  }
  search.addEventListener('input', renderRows); filter.addEventListener('change', renderRows);
  refreshButton.onclick = refresh;
  if (globalThis.MutationObserver && document?.documentElement) {
    observer = new MutationObserver(() => { if (!active()) dispose(); });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
  void refresh(); schedule();
  return { refresh, dispose,
    setPolicy(value) { if (active()) { policy = value; renderRows(); } },
    setBusy(value) { if (active()) { parentBusy = value === true; renderRows(); } }
  };
}
