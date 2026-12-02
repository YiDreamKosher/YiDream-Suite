import test from 'node:test';
import assert from 'node:assert/strict';
import { mountDeviceClient } from '../src/device-client.js';
import { deviceClientCopy } from '../src/device-client-copy.js';

const deviceId = '20000000-0000-4000-8000-000000000001';
const own = { id: '10000000-0000-4000-8000-000000000001', user_id: 'admin-a', name: 'Client A', group_name: '' };
const foreign = { id: '10000000-0000-4000-8000-000000000002', user_id: 'admin-b', name: 'Private B', group_name: '' };
const created = { id: '10000000-0000-4000-8000-000000000003', user_id: 'admin-a', name: 'New client', group_name: 'Family' };
const decode = value => value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function element(properties = {}) {
  return { disabled: false, ...properties, listeners: {}, addEventListener(name, callback) { this.listeners[name] = callback; },
    trigger(name) { return this.listeners[name]?.({ preventDefault() {} }); } };
}
function fixture({ clients = [own, foreign], assigned = null, api = {}, onAssignment } = {}) {
  let html = '';
  const host = {
    isConnected: true, classList: { add() {} },
    set innerHTML(value) {
      html = value;
      const fields = {};
      for (const match of value.matchAll(/<input name="([^"]+)" value="([^"]*)"/g)) fields[match[1]] = element({ value: decode(match[2]) });
      if (value.includes('<select name="client"')) {
        const selected = /<option value="([^"]+)" selected>/.exec(value);
        fields.client = element({ value: selected ? decode(selected[1]) : '', required: true });
      }
      this.form = element({ elements: fields });
      this.buttons = [...value.matchAll(/data-client-mode="([^"]+)"/g)].map(match => element({ dataset: { clientMode: match[1] } }));
      this.controls = [...this.buttons, ...Object.values(fields), element()];
    },
    get innerHTML() { return html; },
    querySelector(selector) { assert.equal(selector, '[data-client-assignment]'); return this.form; },
    querySelectorAll(selector) { return selector === '[data-client-mode]' ? this.buttons : this.controls; },
    replaceChildren() { html = ''; },
    mode(mode) { return this.buttons.find(button => button.dataset.clientMode === mode).trigger('click'); }
  };
  const device = { id: deviceId, user_id: 'admin-a', client_id: assigned };
  const shared = clients.map(client => ({ ...client }));
  const controller = mountDeviceClient(host, { device, clients: shared, language: 'fr', api, onAssignment });
  return { host, device, clients: shared, controller };
}
const submit = f => f.host.form.trigger('submit');
function newFields(f, name = 'New client', group = 'Family') {
  f.host.mode('new');
  f.host.form.elements.name.value = name;
  f.host.form.elements.group.value = group;
}

test('only matching tenant clients are selectable, and a saved existing association updates shared state', async () => {
  const calls = [];
  const f = fixture({ api: { async assignDeviceClient(id, client) { calls.push([id, client]); return { device_id: id, client_id: client }; } } });
  assert.match(f.host.innerHTML, /Client A/);
  assert.doesNotMatch(f.host.innerHTML, /Private B|admin-b/);
  f.host.form.elements.client.value = own.id;
  await submit(f);
  assert.deepEqual(calls, [[deviceId, own.id]]);
  assert.equal(f.device.client_id, own.id);
  assert.match(f.host.innerHTML, /Association du client enregistrée/);
  assert.equal(f.host.form.elements.client.required, false);
  f.host.form.elements.client.value = '';
  await submit(f);
  assert.equal(f.device.client_id, null);
  assert.match(f.host.innerHTML, /Aucun client associé/);
});

test('forged foreign selections never call the assignment API', async () => {
  let calls = 0;
  const f = fixture({ api: { assignDeviceClient() { calls++; } } });
  f.host.form.elements.client.value = foreign.id;
  await submit(f);
  assert.equal(calls, 0);
  assert.equal(f.device.client_id, null);
  assert.match(f.host.innerHTML, /n’est plus accessible/);
});

test('a replaced form cannot submit an assignment after the administrator switches modes', async () => {
  let calls = 0;
  const f = fixture({ api: { assignDeviceClient() { calls++; }, createDeviceClient() { calls++; } } });
  const oldForm = f.host.form;
  oldForm.elements.client.value = own.id;
  f.host.mode('new');
  await oldForm.trigger('submit');
  assert.equal(calls, 0);
  assert.equal(f.device.client_id, null);
  assert.ok(f.host.form.elements.name);
});

test('create and assign keeps failed entries and retries the same request without duplicate submissions', async () => {
  let rejectFirst;
  const calls = [];
  const f = fixture({ api: { createDeviceClient(id, input) {
    calls.push({ id, ...input });
    if (calls.length === 1) return new Promise((_resolve, reject) => { rejectFirst = reject; });
    return Promise.resolve({ device_id: id, client_id: created.id, client: created });
  } }, onAssignment() { throw new Error('optional view callback failed'); } });
  newFields(f);
  const oldForm = f.host.form;
  const pending = submit(f);
  await oldForm.trigger('submit');
  assert.equal(calls.length, 1);
  assert.ok(f.host.controls.every(control => control.disabled));
  rejectFirst(new Error('network unavailable'));
  await pending;
  assert.equal(f.host.form.elements.name.value, 'New client');
  assert.equal(f.host.form.elements.group.value, 'Family');
  assert.match(f.host.innerHTML, /Vos saisies sont conservées/);
  await submit(f);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].requestId, calls[1].requestId);
  assert.match(calls[0].requestId, /^[0-9a-f-]{36}$/);
  assert.equal(f.device.client_id, created.id);
  assert.equal(f.clients.filter(client => client.id === created.id).length, 1);
  assert.match(f.host.innerHTML, /Client créé et associé/);
});

test('changing the name after a failed create gives a new request, while names render as text', async () => {
  const ids = [];
  const f = fixture({ api: { async createDeviceClient(_id, values) { ids.push(values.requestId); throw new Error('offline'); } } });
  newFields(f, '<img src=x onerror=alert(1)>');
  await submit(f);
  assert.match(f.host.innerHTML, /&lt;img/);
  assert.doesNotMatch(f.host.innerHTML, /<img/);
  f.host.form.elements.name.value = 'Changed';
  await submit(f);
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1]);
});

test('invalid fields and wrong-tenant API responses leave client state unchanged', async () => {
  let calls = 0;
  const f = fixture({ clients: [], api: { async createDeviceClient(id) { calls++; return { device_id: id, client_id: foreign.id, client: foreign }; } } });
  assert.match(f.host.innerHTML, /Ce compte n’a pas encore de client/);
  f.host.form.elements.name.value = 'x'.repeat(101);
  await submit(f);
  assert.equal(calls, 0);
  f.host.form.elements.name.value = 'New client';
  await submit(f);
  assert.equal(calls, 1);
  assert.equal(f.device.client_id, null);
  assert.equal(f.clients.length, 0);
});

test('a disposed or detached panel ignores a late response and stale form events', async () => {
  for (const detached of [false, true]) {
    let resolve;
    let callback = 0;
    const f = fixture({ api: { createDeviceClient() { return new Promise(r => { resolve = r; }); } }, onAssignment() { callback++; } });
    newFields(f);
    const pending = submit(f);
    if (detached) f.host.isConnected = false;
    else f.controller.dispose();
    resolve({ device_id: deviceId, client_id: created.id, client: created });
    await pending;
    assert.equal(f.device.client_id, null);
    assert.equal(callback, 0);
    assert.equal(f.clients.some(client => client.id === created.id), false);
  }
});

test('all client workflow text is translated in the four supported languages', () => {
  for (const language of ['en', 'fr', 'he', 'yi']) {
    for (const key of ['title', 'existing', 'create', 'save', 'createSave', 'invalid', 'retry', 'hint', 'conflict', 'unavailable']) {
      assert.notEqual(deviceClientCopy(language, key), key);
    }
  }
});
