import { deviceCopy } from './device-control-copy.js';
import { mountDeviceVideoControls, mediaCopy, visibleAppRules, videoClosesApp } from './device-video-controls.js';
import { mountDeviceClient } from './device-client.js';
import { mountDeviceAppInventory } from './device-app-inventory.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);
const packageName = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/;
const hostname = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const applyFailureCodes = new Set([
  'not_device_owner', 'critical_package_conflict', 'installation_channel_conflict',
  'unmanaged_package_conflict', 'visibility_state_failed', 'hide_refused', 'restore_refused',
  'permission_identity_rejected', 'permission_state_unavailable', 'permission_grant_refused',
  'local_cache_failed', 'debugging_not_blocked', 'unknown_sources_not_blocked',
  'app_updates_blocked', 'maintenance_key_missing', 'security_state_unavailable'
]);
const diagnosticIdentifier = value => typeof value === 'string' && value.length <= 200 &&
  /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(value);

/** Device reports are untrusted; only bounded, known reasons reach the status panel. */
export function devicePolicyFailureReasons(policy, language) {
  if (!policy?.apply_failed || !Array.isArray(policy.apply_diagnostics?.failures)) return [];
  const reasons = new Set();
  for (const failure of policy.apply_diagnostics.failures.slice(0, 12)) {
    if (!failure || typeof failure !== 'object' || Array.isArray(failure) || !applyFailureCodes.has(failure.code)) continue;
    const identifiers = [];
    let invalid = false;
    for (const key of ['package_name', 'permission']) {
      const value = failure[key];
      if (value == null) continue;
      if (!diagnosticIdentifier(value)) { invalid = true; break; }
      identifiers.push(value);
    }
    if (invalid) continue;
    const reason = deviceCopy(language, 'applyFailure_' + failure.code);
    reasons.add(reason + (identifiers.length ? ' (' + identifiers.join('; ') + ')' : ''));
  }
  return [...reasons];
}

/** Status refreshes deliberately do not touch editable device settings or rules. */
export function renderDevicePolicyStatus({ status, syncStatus, diagnostics }, policy, language) {
  const synchronized = Date.parse(policy.last_sync_at);
  let state = 'neverSynced';
  if (policy.apply_failed) state = 'rulesFailed';
  else if (Number(policy.revision) > Number(policy.applied_revision)) state = 'rulesPending';
  else if (Number.isFinite(synchronized)) state = 'rulesApplied';
  status.textContent = deviceCopy(language, state);
  status.dataset.state = state;
  syncStatus.textContent = Number.isFinite(synchronized)
    ? deviceCopy(language, 'lastSync') + ' ' + new Date(synchronized).toLocaleString(language) : '';
  const reasons = devicePolicyFailureReasons(policy, language);
  diagnostics.replaceChildren();
  diagnostics.hidden = !reasons.length;
  for (const reason of reasons) {
    const item = diagnostics.ownerDocument.createElement('li');
    item.textContent = reason;
    diagnostics.append(item);
  }
}

export function startDevicePolicyStatusRefresh(host, {
  loadPolicy, renderStatus, isBusy = () => false, getVersion = () => 0, isCurrent = () => true
}) {
  let disposed = false;
  let timer;
  let observer;
  const active = () => !disposed && host.isConnected && isCurrent();
  const dispose = () => {
    disposed = true;
    clearTimeout(timer);
    observer?.disconnect();
  };
  const schedule = () => {
    if (active()) timer = setTimeout(refresh, 25_000);
    else dispose();
  };
  async function refresh() {
    if (!active()) { dispose(); return; }
    const version = getVersion();
    try {
      if (!isBusy()) {
        const policy = await loadPolicy();
        if (active() && !isBusy() && getVersion() === version && policy &&
            Number.isSafeInteger(Number(policy.revision))) renderStatus(policy);
      }
    } catch {
      // Keep the last reported status when a background refresh cannot reach the service.
    } finally {
      schedule();
    }
  }
  if (globalThis.MutationObserver && host.ownerDocument?.documentElement) {
    observer = new MutationObserver(() => { if (!active()) dispose(); });
    observer.observe(host.ownerDocument.documentElement, { childList: true, subtree: true });
  }
  schedule();
  return { dispose };
}

export function normalizeRuleTarget(kind, input) {
  const value = input.trim();
  if (kind === 'app') return packageName.test(value) && value.length <= 255 ? value : null;
  if (kind !== 'site' || !value || value.includes('\\') || value.startsWith('/')) return null;
  try {
    const url = new URL(value.includes('://') ? value : 'https://' + value);
    const host = url.hostname.replace(/\.$/, '').toLowerCase();
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        host.length > 253 || !hostname.test(host)) return null;
    return host;
  } catch {
    return null;
  }
}

export function normalizeSiteExpiry(localDateTime, now = Date.now()) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(localDateTime);
  if (!match) return null;
  const date = new Date(localDateTime);
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const timestamp = date.getTime();
  if (!(timestamp > now && timestamp <= now + 365 * 86_400_000) ||
      date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day ||
      date.getHours() !== hour || date.getMinutes() !== minute) return null;
  return date.toISOString();
}

/** Profile defaults remain closed for MP3 until a boolean server exception arrives. */
export function deviceSections(policy) {
  const fallback = policy.device_profile !== 'mp3';
  return {
    webEnabled: typeof policy.web_enabled === 'boolean' ? policy.web_enabled : fallback,
    appStoreEnabled: typeof policy.app_store_enabled === 'boolean' ? policy.app_store_enabled : fallback
  };
}

export function mountDeviceControls(host, options) {
  const { device, devices = [], clients = [], language, packages, api } = options;
  const copy = key => deviceCopy(language, key);
  const eligibleClients = clients.filter(client => client.user_id === device.user_id);
  const controlsAvailable = device.platform === 'Android' && device.configuration_status === 'configured';
  const peers = devices.filter(candidate => candidate.platform === 'Android' &&
    candidate.configuration_status === 'configured' && candidate.user_id === device.user_id);
  const permissionOptions = `<option value="">${copy('keepPermission')}</option>
    <option value="on">${copy('enablePermission')}</option><option value="off">${copy('disablePermission')}</option>`;
  const assignedClient = eligibleClients.find(client => client.id === device.client_id);
  const clientFormMarkup = '<div data-client-assignment-host></div>';
  host.innerHTML = `${controlsAvailable ? `<section class="device-rules" data-rules>
    <div class="device-rules-heading"><h3>${copy('deviceManager')}</h3>
      <button type="button" class="button" data-refresh-policy>${copy('refresh')}</button></div>
    <div class="device-policy-feedback">
      <p data-policy-status role="status" aria-live="polite"></p>
      <ul data-policy-diagnostics hidden></ul>
      <small data-policy-sync></small>
    </div>
    <p data-policy-error role="alert" hidden></p>
    <form class="device-manager-settings" data-device-settings hidden>
      <label class="device-profile-field">${copy('deviceProfile')}<select name="profile">
        <option value="">${copy('unclassified')}</option><option value="mp3">MP3</option><option value="qin">Qin</option>
        <option value="open" data-open-profile-option disabled hidden>${copy('openProfileName')}</option>
      </select></label>
      <fieldset>
        <legend>${copy('requestPermissions')}</legend>
        <label class="device-check"><input name="appRequests" type="checkbox"> ${copy('appRequestsEnabled')}</label>
        <label class="device-check"><input name="siteRequests" type="checkbox"> ${copy('siteRequestsEnabled')}</label>
        <p class="device-profile-note" data-mp3-web hidden>${copy('webSectionDisabled')}</p>
      </fieldset>
      <div class="device-settings-footer">
        <button class="button primary" type="submit">${copy('saveDeviceSettings')}</button>
        <p data-device-settings-status role="status" aria-live="polite"></p>
      </div>
    </form>
    <fieldset class="device-section-settings" data-device-sections hidden>
      <legend>${copy('visibleSections')}</legend>
      <label class="device-check"><input type="checkbox" data-web-enabled> ${copy('webSection')}</label>
      <label class="device-check"><input type="checkbox" data-store-enabled> ${copy('storeSection')}</label>
      <p class="device-section-hint">${copy('sectionsHint')}</p>
      <p class="device-section-hint">${copy('sectionsVersion')}</p>
      <p class="device-section-hint" data-sections-profile-hint hidden>${copy('saveProfileFirst')}</p>
      <p data-sections-status role="status" aria-live="polite"></p>
    </fieldset>
    <section data-device-app-inventory></section>
    <details class="device-control-section" data-rules-section>
      <summary><span>${copy('rulesSection')}</span><span class="device-section-meta" data-rule-count></span></summary>
      <div class="device-section-content">
        <p class="device-section-hint">${copy('rulesHint')}</p>
        <div data-rule-list></div>
        <details class="device-rule-editor" data-rule-editor>
          <summary>${copy('addRuleSection')}</summary>
          <form data-rule-form class="device-rule-form" hidden>
            <label><span class="device-visually-hidden">${copy('target')}</span><select name="kind">
              <option value="site">${copy('site')}</option><option value="app">${copy('app')}</option>
            </select></label>
            <label><span class="device-visually-hidden">${copy('target')}</span>
              <input name="target" placeholder="example.org" autocomplete="off" autocapitalize="off"
                spellcheck="false" maxlength="2048" required></label>
            <datalist id="device-app-packages">${packages.map(([label, name]) =>
              `<option value="${escape(name)}" label="${escape(label)}"></option>`).join('')}</datalist>
            <label><span class="device-visually-hidden">${copy('addRule')}</span><select name="action">
              <option value="allow">${copy('allow')}</option><option value="temporary">${copy('temporaryAllow')}</option>
              <option value="block">${copy('block')}</option>
            </select></label>
            <button type="submit" class="button primary">${copy('addRule')}</button>
            <label class="device-rule-expiry" data-rule-expiry hidden>${copy('expiry')}
              <input name="expires" type="datetime-local"></label>
          </form>
        </details>
      </div>
    </details>
    <section data-video-controls hidden></section>
    <details class="device-control-section" data-client-section>
      <summary><span>${copy('clientSection')}</span>
        <span class="device-section-meta" data-assigned-client>${escape(assignedClient?.name || copy('noClient'))}</span>
      </summary>
      <div class="device-section-content">${clientFormMarkup}</div>
    </details>
    ${peers.length > 1 ? `<details class="device-control-section device-bulk-settings" data-bulk-settings hidden>
      <summary><span>${copy('bulkSection')}</span></summary>
      <div class="device-section-content">
        <p class="device-section-hint">${copy('bulkRequests')}</p>
        <form data-bulk-requests>
          <fieldset class="device-targets"><legend>${copy('selectDevices')}</legend>
            ${peers.map(peer => `<label class="device-check"><input type="checkbox" name="targets"
              value="${escape(peer.id)}"> ${escape(peer.name)}</label>`).join('')}
          </fieldset>
          <label>${copy('appRequestsLabel')}<select name="appRequests">${permissionOptions}</select></label>
          <label>${copy('siteRequestsLabel')}<select name="siteRequests">${permissionOptions}</select></label>
          <button class="button" type="submit">${copy('saveDeviceSettings')}</button>
          <p data-bulk-status role="status" aria-live="polite"></p>
        </form>
      </div>
    </details>` : ''}
  </section>` : clientFormMarkup}`;

  function failure(error) {
    if (['PGRST202', 'PGRST205', '42P01', '42703'].includes(error?.code)) return copy('serviceMissing');
    if (/DEVICE_NOT_AVAILABLE|APP_ACCESS_DENIED|CONFIGURED_DEVICE_REQUIRED/i.test(error?.message || '')) return copy('unavailableDevice');
    if (error?.message === 'INVALID_SITE_WINDOW') return copy('invalidExpiry');
    if (error?.message === 'MP3_WEB_DISABLED') return copy('mp3WebDisabled');
    if (error?.message === 'WEB_SECTION_DISABLED') return copy('webSectionDisabled');
    return copy('retry');
  }

  const clientControls = mountDeviceClient(host.querySelector('[data-client-assignment-host]'), {
    device, clients, language, api,
    onAssignment(value, client) {
      const clientSummary = host.querySelector('[data-assigned-client]');
      if (clientSummary) clientSummary.textContent = clients.find(item =>
        item.id === value && item.user_id === device.user_id)?.name || copy('noClient');
      return options.onAssignment?.(value, client);
    }
  });

  if (!controlsAvailable) return clientControls;
  const rules = host.querySelector('[data-rules]');
  const status = rules.querySelector('[data-policy-status]');
  const syncStatus = rules.querySelector('[data-policy-sync]');
  const diagnostics = rules.querySelector('[data-policy-diagnostics]');
  const policyError = rules.querySelector('[data-policy-error]');
  const list = rules.querySelector('[data-rule-list]');
  const form = rules.querySelector('[data-rule-form]');
  const refresh = rules.querySelector('[data-refresh-policy]');
  const settings = rules.querySelector('[data-device-settings]');
  const bulk = rules.querySelector('[data-bulk-settings]');
  const settingsStatus = rules.querySelector('[data-device-settings-status]');
  const siteOption = form.elements.kind.querySelector('[value="site"]');
  const sections = rules.querySelector('[data-device-sections]');
  const sectionWeb = sections.querySelector('[data-web-enabled]');
  const sectionStore = sections.querySelector('[data-store-enabled]');
  const sectionsStatus = sections.querySelector('[data-sections-status]');
  let sectionsAvailable = false;
  let sectionState = { webEnabled: true, appStoreEnabled: true };
  let savedPolicy;
  let savedProfile = '';
  let busy = false;
  let policyOperation = 0;
  let appInventory;

  function setError(message) {
    policyError.textContent = message;
    policyError.hidden = !message;
  }

  function renderPolicy(policy) {
    savedPolicy = policy;
    appInventory?.setPolicy(policy);
    renderStatus(policy);
    const supportsSettings = typeof policy.app_requests_enabled === 'boolean';
    settings.hidden = !supportsSettings;
    if (bulk) bulk.hidden = !supportsSettings;
    savedProfile = policy.device_profile || '';
    const openOption = settings.elements.profile.querySelector('[data-open-profile-option]');
    if (openOption) openOption.hidden = openOption.disabled = savedProfile !== 'open';
    settings.elements.profile.value = savedProfile;
    settings.elements.appRequests.checked = policy.app_requests_enabled === true;
    settings.elements.siteRequests.checked = policy.site_requests_enabled === true;
    sectionState = deviceSections(policy);
    sectionsAvailable = typeof policy.web_enabled === 'boolean' && typeof policy.app_store_enabled === 'boolean';
    sections.hidden = !sectionsAvailable;
    sectionWeb.checked = sectionState.webEnabled;
    sectionStore.checked = sectionState.appStoreEnabled;
    siteOption.disabled = siteOption.hidden = !sectionState.webEnabled;
    if (siteOption.disabled && form.elements.kind.value === 'site') {
      form.elements.kind.value = 'app';
      form.elements.kind.dispatchEvent(new Event('change'));
    }
    updateProfileFields();
    const siteRules = new Map(Object.entries(policy.sites || {}));
    const temporary = new Map();
    for (const [target, expiresAt] of Object.entries(policy.temporary_sites || {})) {
      const expiry = Date.parse(expiresAt);
      if (expiry > Date.now()) {
        temporary.set(target, expiry);
        siteRules.set(target, true);
      }
    }
    videoControls.render(policy);
    const entries = visibleAppRules(policy).map(([target, allowed]) => ['app', target, allowed])
      .concat(Array.from(siteRules, ([target, allowed]) => ['site', target, allowed]))
      .filter(([, , allowed]) => typeof allowed === 'boolean');
    rules.querySelector('[data-rule-count]').textContent = String(entries.length);
    list.replaceChildren();
    if (!entries.length) {
      const paragraph = document.createElement('p');
      paragraph.textContent = copy('noRules');
      list.append(paragraph);
    }
    for (const [kind, target, allowed] of entries) {
      const row = document.createElement('div');
      row.className = 'device-rule';
      const identity = document.createElement('div');
      identity.className = 'device-rule-identity';
      const label = document.createElement('strong');
      const name = packages.find(([, name]) => kind === 'app' && name === target)?.[0];
      label.textContent = name || target;
      const detail = document.createElement('small');
      detail.textContent = name ? target : copy(kind);
      identity.append(label, detail);
      const stateLabel = document.createElement('span');
      stateLabel.className = 'device-rule-state';
      stateLabel.dataset.allowed = String(allowed);
      const expiresAt = kind === 'site' ? temporary.get(target) : null;
      const permanentlyAllowed = kind === 'site' && policy.sites?.[target] === true;
      stateLabel.textContent = expiresAt && !permanentlyAllowed
        ? copy('allowedUntil') + ' ' + new Date(expiresAt).toLocaleString(language)
        : copy(allowed ? 'allowed' : 'blocked');
      if (kind === 'app' && allowed && videoClosesApp(policy,target)) stateLabel.textContent = mediaCopy(language,'closed');
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'button';
      toggle.textContent = copy(expiresAt ? 'blockPermanently' : allowed ? 'block' : 'allow');
      toggle.setAttribute('aria-label', toggle.textContent + ' ' + label.textContent);
      toggle.onclick = () => runPolicy(() => api.setDeviceRule(device.id, kind, target, !allowed));
      row.append(identity, stateLabel, toggle);
      if (kind === 'app' && policy.app_overrides && typeof api.clearDeviceAppRule === 'function') {
        const inherit = document.createElement('button'); inherit.type = 'button'; inherit.className = 'button';
        inherit.textContent = mediaCopy(language,'inherit');
        inherit.onclick = () => runPolicy(() => api.clearDeviceAppRule(device.id,target)); row.append(inherit);
      }
      list.append(row);
    }
    form.hidden = false;
  }

  async function runPolicy(operation) {
    if (busy) return;
    busy = true;
    appInventory?.setBusy(true);
    policyOperation++;
    rules.setAttribute('aria-busy', 'true');
    rules.querySelectorAll('button, input, select').forEach(element => { element.disabled = true; });
    setError('');
    try {
      const policy = await operation();
      if (!policy || !Number.isSafeInteger(Number(policy.revision))) throw new Error('INVALID_POLICY');
      if (host.isConnected) renderPolicy(policy);
      return true;
    } catch (error) {
      if (host.isConnected) setError(failure(error));
    } finally {
      busy = false;
      rules.removeAttribute('aria-busy');
      rules.querySelectorAll('button, input, select').forEach(element => { element.disabled = false; });
      appInventory?.setBusy(false);
      if (savedPolicy) appInventory?.setPolicy(savedPolicy);
      siteOption.disabled = !sectionState.webEnabled;
      updateProfileFields();
      updateExpiryField();
    }
    return false;
  }

  const expiryLabel = form.querySelector('[data-rule-expiry]');
  const expiryInput = form.elements.expires;
  const action = form.elements.action;
  const temporaryOption = action.querySelector('[value="temporary"]');

  function updateExpiryField() {
    const app = form.elements.kind.value === 'app';
    temporaryOption.hidden = temporaryOption.disabled = app;
    if (app && action.value === 'temporary') action.value = 'allow';
    const temporary = action.value === 'temporary';
    expiryLabel.hidden = !temporary;
    expiryInput.required = temporary;
    if (!temporary) expiryInput.value = '';
  }

  function updateProfileFields() {
    const changedProfile = settings.elements.profile.value !== savedProfile;
    const webEnabled = changedProfile ? settings.elements.profile.value !== 'mp3' : sectionState.webEnabled;
    settings.querySelector('[data-mp3-web]').hidden = webEnabled;
    settings.elements.siteRequests.disabled = busy || !webEnabled;
    if (!webEnabled) settings.elements.siteRequests.checked = false;
    sectionWeb.disabled = sectionStore.disabled = busy || changedProfile || !sectionsAvailable;
    sections.querySelector('[data-sections-profile-hint]').hidden = !changedProfile;
  }

  async function saveSections() {
    if (busy || !sectionsAvailable) return;
    const web = sectionWeb.checked, store = sectionStore.checked;
    // Keep the last confirmed state visible until the service returns its policy.
    sectionWeb.checked = sectionState.webEnabled;
    sectionStore.checked = sectionState.appStoreEnabled;
    sectionsStatus.textContent = copy('wait');
    const saved = await runPolicy(() => api.saveDeviceSections(device.id, web, store));
    if (!host.isConnected) return;
    if (!saved && savedPolicy) renderPolicy(savedPolicy);
    sectionsStatus.textContent = saved ? copy('sectionsSaved') : copy('retry');
  }
  sectionWeb.onchange = saveSections;
  sectionStore.onchange = saveSections;

  settings.elements.profile.onchange = () => {
    if (!savedProfile && settings.elements.profile.value) {
      settings.elements.appRequests.checked = settings.elements.siteRequests.checked = false;
    }
    updateProfileFields();
  };
  settings.onsubmit = async event => {
    event.preventDefault();
    const { profile, appRequests, siteRequests } = settings.elements;
    settingsStatus.textContent = '';
    if (profile.value === 'open' && savedProfile !== 'open') return;
    if (await runPolicy(() => api.saveDeviceControls(device.id, profile.value || null,
      appRequests.checked, siteRequests.checked))) settingsStatus.textContent = copy('settingsSaved');
  };
  if (bulk) {
    const bulkForm = bulk.querySelector('form');
    const bulkStatus = bulkForm.querySelector('[data-bulk-status]');
    bulkForm.onsubmit = async event => {
      event.preventDefault();
      const data = new FormData(bulkForm);
      const ids = data.getAll('targets');
      const permission = name => data.get(name) ? data.get(name) === 'on' : null;
      const app = permission('appRequests');
      const site = permission('siteRequests');
      bulkStatus.textContent = '';
      if (!ids.length || (app === null && site === null)) {
        setError(copy('invalidRequestSelection'));
        return;
      }
      if (await runPolicy(async () => {
        await api.saveRequestPermissions(ids, app, site);
        return api.loadDevicePolicy(device.id);
      })) {
        bulkForm.reset();
        bulkStatus.textContent = copy('settingsSaved');
      }
    };
  }

  action.addEventListener('change', updateExpiryField);
  form.elements.kind.addEventListener('change', () => {
    const input = form.elements.target;
    const app = form.elements.kind.value === 'app';
    input.value = '';
    input.placeholder = app ? 'com.example.app' : 'example.org';
    if (app) input.setAttribute('list', 'device-app-packages');
    else input.removeAttribute('list');
    updateExpiryField();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const kind = form.elements.kind.value;
    const target = normalizeRuleTarget(kind, form.elements.target.value);
    if (!target) {
      setError(copy('invalidTarget'));
      return;
    }
    let save;
    if (kind === 'site' && action.value === 'temporary') {
      const expiresAt = normalizeSiteExpiry(expiryInput.value);
      if (!expiresAt) {
        setError(copy('invalidExpiry'));
        return;
      }
      save = () => api.setTemporarySiteRule(device.id, target, expiresAt);
    } else {
      save = () => api.setDeviceRule(device.id, kind, target, action.value === 'allow');
    }
    if (await runPolicy(save)) {
      form.elements.target.value = '';
      expiryInput.value = '';
      rules.querySelector('[data-rule-editor]').open = false;
    }
  });
  const videoControls = mountDeviceVideoControls(rules.querySelector('[data-video-controls]'), {deviceId:device.id,language,api,runPolicy});
  appInventory = mountDeviceAppInventory(rules.querySelector('[data-device-app-inventory]'), {
    deviceId: device.id, language, api,
    async applyAllow(packageName) {
      let result;
      const saved = await runPolicy(async () => {
        result = await api.setDeviceRule(device.id, 'app', packageName, true);
        return result;
      });
      if (!saved) throw new Error('APP_REACTIVATION_FAILED');
      return result;
    },
    openVideoSettings(packageName) {
      const section = rules.querySelector('[data-video-controls]');
      if (section.hidden) return;
      const details = section.querySelector('details');
      const videoForm = section.querySelector('form');
      details.open = true;
      videoForm.elements.packageId.value = packageName;
      videoForm.elements.confirm.checked = false;
      videoForm.elements.packageId.focus();
    }
  });
  if (typeof api.loadProfileDefaults === 'function') api.loadProfileDefaults().then(catalog => {
    if (!host.isConnected || !Array.isArray(catalog?.profiles)) return;
    for (const definition of catalog.profiles) {
      if (definition.profile !== 'mp3' && definition.profile !== 'qin') continue;
      const option = settings.elements.profile.querySelector(`option[value="${definition.profile}"]`);
      if (option) option.textContent = definition.display_name;
    }
  }).catch(() => {});
  refresh.onclick = () => runPolicy(() => api.loadDevicePolicy(device.id));
  status.textContent = copy('wait');
  refresh.click();
  function renderStatus(policy) {
    appInventory?.setPolicy(policy);
    // A later form error can restore the saved settings; keep its status current too.
    if (savedPolicy && savedPolicy !== policy) savedPolicy = {
      ...savedPolicy, revision: policy.revision, applied_revision: policy.applied_revision,
      last_sync_at: policy.last_sync_at, apply_failed: policy.apply_failed,
      apply_diagnostics: policy.apply_diagnostics
    };
    renderDevicePolicyStatus({ status, syncStatus, diagnostics }, policy, language);
  }
  const policyRefresh = startDevicePolicyStatusRefresh(host, {
    loadPolicy: () => api.loadDevicePolicy(device.id), renderStatus,
    isBusy: () => busy, getVersion: () => policyOperation,
    isCurrent: () => host.querySelector('[data-rules]') === rules
  });
  return { dispose() { policyRefresh.dispose(); clientControls.dispose(); appInventory.dispose(); } };
}
