import { deviceClientCopy } from './device-client-copy.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);
const invalidText = /[\u0000-\u001f\u007f-\u009f]/;

/** Client ownership is also enforced by the API; never show another tenant's clients. */
export function mountDeviceClient(host, { device, clients = [], language, api, onAssignment }) {
  const copy = key => deviceClientCopy(language, key);
  const eligible = () => typeof device.user_id === 'string' && device.user_id
    ? clients.filter(client => client.user_id === device.user_id) : [];
  let mode = eligible().length ? 'existing' : 'new';
  let selected = device.client_id || '';
  let name = '', group = '', feedback = '', error = '';
  let busy = false, disposed = false, renderVersion = 0;
  let requestId, requestFingerprint;
  const active = () => !disposed && host.isConnected;

  function failure(problem) {
    if (problem?.message === 'INVALID_CLIENT') return copy('invalid');
    if (problem?.message === 'CLIENT_REQUEST_CONFLICT') return copy('conflict');
    if (/DEVICE_NOT_AVAILABLE|CLIENT_NOT_AVAILABLE|APP_ACCESS_DENIED/.test(problem?.message || '')) return copy('unavailable');
    if (problem?.code === 'PGRST202') return copy('missing');
    return copy('retry');
  }

  function capture(form) {
    if (mode === 'new') {
      name = form.elements.name.value;
      group = form.elements.group.value;
    } else selected = form.elements.client.value;
  }

  function assigned(value, client) {
    device.client_id = value;
    selected = value || '';
    if (client && !clients.some(item => item.id === client.id)) clients.push(client);
    try {
      Promise.resolve(onAssignment?.(value, client)).catch(() => {});
    } catch { /* A saved assignment stays saved if an optional view callback fails. */ }
  }

  async function save(form, version) {
    if (!active() || busy || version !== renderVersion) return;
    capture(form);
    const creating = mode === 'new';
    const values = { name: name.trim(), group: group.trim() };
    if (creating && (!values.name || [...values.name].length > 100 || [...values.group].length > 100 ||
        invalidText.test(values.name) || invalidText.test(values.group))) {
      error = copy('invalid'); feedback = ''; render(); return;
    }
    if (!creating && selected && !eligible().some(client => client.id === selected)) {
      error = copy('unavailable'); feedback = ''; render(); return;
    }
    busy = true; error = ''; feedback = '';
    render();
    try {
      let result;
      if (creating) {
        const fingerprint = JSON.stringify(values);
        if (requestFingerprint !== fingerprint || !requestId) {
          requestId = crypto.randomUUID();
          requestFingerprint = fingerprint;
        }
        result = await api.createDeviceClient(device.id, { ...values, requestId });
        if (!active()) return;
        const client = result?.client;
        if (result?.device_id !== device.id || !client?.id || result.client_id !== client.id ||
            client.user_id !== device.user_id || typeof client.name !== 'string' || typeof client.group_name !== 'string') {
          throw new Error('INVALID_CLIENT_RESPONSE');
        }
        assigned(client.id, client);
        requestId = requestFingerprint = undefined;
        name = group = '';
        mode = 'existing';
        feedback = copy('created');
      } else {
        const value = selected || null;
        result = await api.assignDeviceClient(device.id, value);
        if (!active()) return;
        if (result?.device_id !== device.id || result.client_id !== value) throw new Error('INVALID_CLIENT_RESPONSE');
        assigned(value);
        feedback = copy('saved');
      }
    } catch (problem) {
      if (active()) error = failure(problem);
    } finally {
      busy = false;
      if (active()) render();
    }
  }

  function render() {
    if (!active()) return;
    const version = ++renderVersion;
    const available = eligible();
    const client = available.find(item => item.id === device.client_id);
    host.classList.add('device-client');
    host.innerHTML = `<div class="device-client-heading"><h3>${copy('title')}</h3>
      <span data-client-assigned>${escape(client?.name || copy('none'))}</span></div>
      <div class="device-client-modes" role="group" aria-label="${copy('title')}">
        <button type="button" class="button" data-client-mode="existing" aria-pressed="${mode === 'existing'}" ${!available.length ? 'disabled' : ''}>${copy('existing')}</button>
        <button type="button" class="button" data-client-mode="new" aria-pressed="${mode === 'new'}">${copy('create')}</button>
      </div>
      <form data-client-assignment class="device-client-fields">
        ${mode === 'existing' ? `<label>${copy('choose')}<select name="client" required>
          <option value="">${copy(device.client_id ? 'detach' : 'choose')}</option>
          ${available.map(item => `<option value="${escape(item.id)}" ${item.id === selected ? 'selected' : ''}>${escape(item.name)}</option>`).join('')}
        </select></label>` : `${!available.length ? `<p class="device-client-note">${copy('empty')}</p>` : ''}
          <label>${copy('name')}<input name="name" value="${escape(name)}" maxlength="100" autocomplete="name" required></label>
          <label>${copy('group')}<input name="group" value="${escape(group)}" maxlength="100" autocomplete="off"></label>`}
        <button class="button primary" type="submit">${copy(busy ? 'saving' : mode === 'new' ? 'createSave' : 'save')}</button>
      </form>
      <p class="device-client-feedback" data-client-status role="status" ${feedback || busy ? '' : 'hidden'}>${escape(busy ? copy('saving') : feedback)}</p>
      <p class="device-client-error" data-client-error role="alert" ${error ? '' : 'hidden'}>${escape(error)}</p>
      <p class="device-client-note">${copy('hint')}</p>`;
    const form = host.querySelector('[data-client-assignment]');
    form.addEventListener('input', () => { if (version === renderVersion) capture(form); });
    form.addEventListener('submit', event => { event.preventDefault(); return save(form, version); });
    host.querySelectorAll('[data-client-mode]').forEach(button => {
      button.addEventListener('click', () => {
        if (!active() || busy || version !== renderVersion) return;
        capture(form);
        mode = button.dataset.clientMode;
        error = feedback = '';
        render();
      });
    });
    if (mode === 'existing' && device.client_id) form.elements.client.required = false;
    if (busy) host.querySelectorAll('button, input, select').forEach(control => { control.disabled = true; });
  }

  render();
  return { dispose() { disposed = true; renderVersion++; host.replaceChildren(); } };
}
