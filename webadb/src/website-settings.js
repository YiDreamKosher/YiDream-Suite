import { deviceCopy } from './device-control-copy.js';
import { deviceSections, normalizeRuleTarget, normalizeSiteExpiry, startDevicePolicyStatusRefresh } from './device-controls.js';
import { websiteText } from './website-settings-copy.js';

export function websitePhoneOptions(devices, clients) {
  return devices.filter(device => device.platform === 'Android' && device.configuration_status === 'configured')
    .map(device => {
      const client = clients.find(entry => entry.id === device.client_id && entry.user_id === device.user_id);
      return { id: device.id, label: [device.name, client?.name, device.id.slice(0, 8)].filter(Boolean).join(' · ') };
    }).sort((a, b) => a.label.localeCompare(b.label));
}

export function chromeSettingsState(policy) {
  const chrome = policy?.managed_chrome;
  if (!chrome || typeof chrome.enabled !== 'boolean') return { mode: 'off', canEnable: false, status: 'unavailable' };
  const enabled = chrome.enabled;
  const requested = typeof chrome.requested === 'boolean' ? chrome.requested : enabled;
  const mode = requested ? (chrome.mode === 'family' ? 'family' : 'approved') : 'off';
  const current = Number.isSafeInteger(chrome.reported_revision) && chrome.reported_revision === policy.revision;
  const chromePackage = 'com.android.chrome';
  const blocked = policy.apps?.[chromePackage] === false || policy.video_denials?.includes(chromePackage) === true;
  const canEnable = deviceSections(policy).webEnabled && !blocked && ['ready', 'active'].includes(chrome.status);
  let status = 'pending';
  if (!deviceSections(policy).webEnabled) status = 'hidden';
  else if (blocked) status = 'appBlocked';
  else if (!chrome.status) status = 'unreported';
  else if (chrome.status === 'unsupported') status = 'unsupported';
  else if (current && chrome.status === 'failed') status = 'failed';
  else if (current && enabled && chrome.status === 'active' && !policy.apply_failed) status = 'active';
  else if (current && !enabled && chrome.status === 'ready') status = 'ready';
  return { mode, canEnable, status };
}

export function websiteRules(policy, now = Date.now()) {
  const rows = new Map();
  const family = chromeSettingsState(policy).mode === 'family';
  if (family) rows.set('youtube.com', { domain: 'youtube.com', allowed: false });
  for (const [domain, allowed] of Object.entries(policy.sites || {})) {
    if (typeof allowed === 'boolean') rows.set(domain, { domain, allowed });
  }
  for (const [domain, until] of Object.entries(family ? {} : policy.temporary_sites || {})) {
    const expiry = Date.parse(until);
    if (Number.isFinite(expiry) && expiry > now && rows.get(domain)?.allowed !== true) {
      rows.set(domain, { domain, allowed: rows.get(domain)?.allowed ?? false, expiry });
    }
  }
  return [...rows.values()].sort((a,b) => a.domain.localeCompare(b.domain));
}

export function mountWebsiteSettings(host, { devices, clients, initialDeviceId = null, language, api, openDevice }) {
  const t = key => websiteText(language, key);
  const copy = key => deviceCopy(language, key);
  const choices = websitePhoneOptions(devices, clients);
  host.innerHTML = `<section class="web-settings"><div class="heading"><h1>${t('title')}</h1></div>
    <div class="panel web-settings-panel"><label class="web-field">${t('phone')}
      <select data-web-device><option value="">${t('choose')}</option></select></label>
      <p data-web-empty hidden>${t('noPhones')}</p>
      <div class="web-feedback"><p data-web-feedback role="status" aria-live="polite"></p>
        <button type="button" class="link" data-web-refresh hidden>${copy('refresh')}</button></div>
      <div data-web-content hidden><div class="web-mode"><form data-web-mode>
        <label class="web-field">${t('mode')}<select name="mode">
          <option value="off">${t('off')}</option><option value="approved">${t('approved')}</option>
          <option value="family">${t('family')}</option></select></label>
        <p data-mode-hint></p><button class="button primary" type="submit">${t('saveMode')}</button>
      </form><p data-chrome-status role="status"></p><button type="button" class="link" data-web-record hidden>${t('device')}</button></div>
      <section data-web-rules><h2>${t('rules')}</h2><form data-site-form class="web-rule-fields">
        <label class="web-field">${t('domain')}<input name="domain" placeholder="exemple.org" maxlength="2048" autocapitalize="off" autocomplete="off" spellcheck="false" required></label>
        <label class="web-field">${t('action')}<select name="action"><option value="allow">${copy('allow')}</option>
          <option value="block">${copy('block')}</option><option value="temporary">${t('temporaryReader')}</option></select></label>
        <label class="web-field" data-site-until hidden>${copy('expiry')}<input name="until" type="datetime-local"></label>
        <button class="button" type="submit">${copy('addRule')}</button></form>
        <ul class="web-site-list" data-web-list></ul><p data-site-empty>${t('empty')}</p>
      </section></div></div></section>`;
  const root = host.querySelector('.web-settings');
  const get = selector => root.querySelector(selector);
  const picker = get('[data-web-device]');
  const document = host.ownerDocument;
  const option = (value, label) => { const el = document.createElement('option'); el.value = value; el.textContent = label; return el; };
  for (const phone of choices) picker.append(option(phone.id, phone.label));
  picker.disabled = !choices.length;
  get('[data-web-empty]').hidden = choices.length > 0;
  const content = get('[data-web-content]');
  const feedback = get('[data-web-feedback]');
  const refresh = get('[data-web-refresh]');
  const modeForm = get('[data-web-mode]');
  const modes = modeForm.elements.mode;
  const siteForm = get('[data-site-form]');
  const untilLabel = get('[data-site-until]');
  const status = get('[data-chrome-status]');
  const list = get('[data-web-list]');
  let policy, selectedId, busy = false, generation = 0, refreshController;
  const current = ticket => root.isConnected && ticket === generation;
  const setFeedback = text => { feedback.textContent = text; };

  function showModeHint() {
    const state = chromeSettingsState(policy);
    const value = modes.value;
    get('[data-mode-hint]').textContent = t(value + 'Hint') + (value === 'family' ? ' ' + t('familyLimits') : '');
    modeForm.querySelector('button').disabled = busy || value === state.mode || (value !== 'off' && !state.canEnable);
  }

  function showWindow() {
    const temporary = siteForm.elements.action.value === 'temporary';
    untilLabel.hidden = !temporary;
    siteForm.elements.until.required = temporary;
  }

  function siteList(data) {
    list.replaceChildren();
    const rows = websiteRules(data);
    get('[data-site-empty]').hidden = rows.length > 0;
    const mode = chromeSettingsState(data).mode;
    for (const { domain, allowed, expiry } of rows) {
      const item = document.createElement('li');
      const info = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = domain === 'youtube.com' ? t('youtube') : domain;
      const label = document.createElement('small');
      label.textContent = expiry && mode !== 'family'
        ? t('reader') + ' · ' + copy('allowedUntil') + ' ' + new Date(expiry).toLocaleString(language)
        : copy(allowed ? 'allowed' : 'blocked');
      info.append(name, label);
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'button';
      const next = !(allowed || (expiry && mode !== 'family'));
      button.textContent = copy(next ? 'allow' : 'block');
      button.setAttribute('aria-label', button.textContent + ' ' + domain);
      button.onclick = () => writeSite(domain, next ? 'allow' : 'block');
      item.append(info, button); list.append(item);
    }
  }

  function render(data, preserveDraft = false) {
    if (!data || !Number.isSafeInteger(data.revision)) throw new Error('INVALID_POLICY');
    const previous = chromeSettingsState(policy);
    const draft = preserveDraft && modes.value !== previous.mode ? modes.value : null;
    policy = data;
    const state = chromeSettingsState(policy);
    const web = deviceSections(policy).webEnabled;
    modes.value = draft && (state.canEnable || draft === 'off') ? draft : state.mode;
    for (const entry of modes.options) entry.disabled = entry.value !== 'off' && !state.canEnable;
    modes.disabled = busy || (!state.canEnable && state.mode === 'off');
    status.textContent = t(state.status);
    status.dataset.state = state.status;
    get('[data-web-record]').hidden = web && state.status !== 'appBlocked';
    get('[data-web-rules]').hidden = !web;
    const temporary = siteForm.elements.action.querySelector('[value="temporary"]');
    temporary.hidden = temporary.disabled = state.mode === 'family';
    if (temporary.disabled && siteForm.elements.action.value === 'temporary') siteForm.elements.action.value = 'allow';
    showWindow(); showModeHint(); siteList(data);
    content.hidden = false;
  }

  function describeError(error) {
    if (['WEB_SECTION_DISABLED', 'WEB_DISABLED'].includes(error?.message)) return t('hidden');
    if (error?.message === 'MANAGED_CHROME_UNAVAILABLE') return t('unreported');
    return copy('retry');
  }

  async function load() {
    refreshController?.dispose();
    const ticket = ++generation;
    selectedId = picker.value;
    policy = null; busy = false;
    content.hidden = true;
    siteForm.reset(); showWindow();
    setFeedback(''); refresh.hidden = !selectedId;
    if (!choices.some(phone => phone.id === selectedId)) return;
    const id = selectedId;
    setFeedback(copy('wait'));
    try {
      const data = await api.loadDevicePolicy(id);
      if (!current(ticket)) return;
      render(data); setFeedback('');
      refreshController = startDevicePolicyStatusRefresh(root, {
        loadPolicy: () => api.loadDevicePolicy(id), renderStatus: next => render(next, true),
        isBusy: () => busy, getVersion: () => writeVersion, isCurrent: () => current(ticket)
      });
    } catch (error) {
      if (current(ticket)) setFeedback(describeError(error));
    }
  }

  let writeVersion = 0;
  async function save(operation, isSite) {
    if (busy || !policy || !selectedId || picker.value !== selectedId) return false;
    const ticket = generation, id = selectedId;
    writeVersion++; busy = true;
    root.setAttribute('aria-busy', 'true');
    for (const input of root.querySelectorAll('button, input, select')) input.disabled = true;
    setFeedback(copy('wait'));
    let committed = false;
    try {
      let result = await operation(id);
      committed = true;
      if (isSite) result = await api.loadDevicePolicy(id);
      if (!current(ticket)) return false;
      busy = false; render(result); setFeedback(isSite ? t('saved') : '');
      return true;
    } catch (error) {
      if (current(ticket)) {
        if (committed) { policy = null; content.hidden = true; }
        setFeedback(committed ? t('refreshFailed') : describeError(error));
      }
      return false;
    } finally {
      if (current(ticket)) {
        busy = false;
        root.removeAttribute('aria-busy');
        for (const input of root.querySelectorAll('button, input, select')) input.disabled = false;
        if (policy) render(policy, !committed);
      }
    }
  }

  async function writeSite(domain, action, expiry) {
    if (action === 'temporary' && chromeSettingsState(policy).mode === 'family') return false;
    return save(id => action === 'temporary' ? api.setTemporarySiteRule(id, domain, expiry)
      : api.setDeviceRule(id, 'site', domain, action === 'allow'), true);
  }
  modes.onchange = showModeHint;
  modeForm.onsubmit = event => {
    event.preventDefault();
    const value = modes.value, state = chromeSettingsState(policy);
    if (value === state.mode || !['off', 'approved', 'family'].includes(value) || (value !== 'off' && !state.canEnable)) return;
    save(id => api.setManagedChrome(id, value !== 'off', value === 'off' ? state.mode : value), false);
  };
  siteForm.elements.action.onchange = showWindow;
  siteForm.onsubmit = async event => {
    event.preventDefault();
    const domain = normalizeRuleTarget('site', siteForm.elements.domain.value);
    const action = siteForm.elements.action.value;
    if (!domain) { setFeedback(t('invalidSite')); return; }
    const expiry = action === 'temporary' ? normalizeSiteExpiry(siteForm.elements.until.value) : null;
    if (action === 'temporary' && !expiry) { setFeedback(copy('invalidExpiry')); return; }
    if (await writeSite(domain, action, expiry)) { siteForm.reset(); showWindow(); }
  };
  picker.onchange = load; refresh.onclick = load;
  get('[data-web-record]').onclick = () => openDevice(selectedId).catch(error => setFeedback(describeError(error)));
  if (choices.some(phone => phone.id === initialDeviceId)) { picker.value = initialDeviceId; load(); }
}
