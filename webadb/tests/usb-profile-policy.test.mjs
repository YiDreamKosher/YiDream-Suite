import test from 'node:test';
import assert from 'node:assert/strict';
import { registerPreparedUsbPhone, prepareProfiledUsbPhone } from '../src/usb-profile-policy.js';
import { phoneProfileConfiguration } from '../src/android-setup.js';

test('modern preparation sends the owner revision and only server-confirmed video decisions before touching the phone', async () => {
  const f=preparationFixture();
  const expected={device_profile:'mp3',profile_apps:['com.jtech.zemer','app.tfs.prod'],utility_families:['clock'],video_blocked:true,video_exceptions:[],video_denials:['app.tfs.prod'],video_exception_utility_families:['clock'],video_capable_packages:['app.tfs.prod'],app_overrides:{'com.example.app':false}};
  const config={...f.config,profile_revision:'mp3:2',managed_packages:['com.jtech.zemer'],selected_utility_families:['clock'],video_exceptions:['com.evil.local']};
  f.api.saveUsbAppProfileV2=async(...args)=>{f.events.push('policy');assert.equal(args[4],'mp3:2');assert.deepEqual(args[5],['clock']);return expected;};
  f.client.applyConfig=async payload=>{f.events.push('apply');assert.deepEqual(payload.video_exceptions,[]);assert.deepEqual(payload.video_denials,['app.tfs.prod']);assert.deepEqual(payload.app_overrides,expected.app_overrides);assert.deepEqual(payload.video_exception_utility_families,['clock']);};
  await prepareProfiledUsbPhone(f.client,{},config,f.api,null);
  assert.deepEqual(f.events,['register','policy','install','owner','apply','receipt']);
  const bad=preparationFixture();bad.api.saveUsbAppProfileV2=async()=>({device_profile:'qin'});
  await assert.rejects(prepareProfiledUsbPhone(bad.client,{},config,bad.api,null),/INVALID_POLICY/);
  assert.deepEqual(bad.events,['register']);
  for (const patch of [{video_denials:undefined},{video_denials:['com.example.*']},{app_overrides:{'com.example.app':'true'}},{utility_families:['browser'] }]) {
    const malformed=preparationFixture();malformed.api.saveUsbAppProfileV2=async()=>({...expected,...patch});
    await assert.rejects(prepareProfiledUsbPhone(malformed.client,{},config,malformed.api,null),/INVALID_POLICY/);
    assert.deepEqual(malformed.events,['register']);
  }
});

const id = 'a5d058ac-a16f-4e9d-af54-9a7204923695';
const other = 'a5d058ac-a16f-4e9d-af54-9a7204923696';
const phone = { serial: 'local-fixture-phone' };
const configuration = { app_profile: 'mp3', allowed_packages: ['com.jtech.zemer', 'com.vendor.notes'] };

function fixture() {
  const calls = [];
  const api = {
    async registerUsbDevice(...args) { calls.push(['register', ...args]); return { device_id: id, configuration_status: 'pending' }; },
    async saveUsbAppProfile(...args) { calls.push(['profile', ...args]); return {}; },
    async setDeviceConfigured() { throw new Error('Must not approve a device'); },
    async issueDeviceActivation() { throw new Error('Must not activate an account'); }
  };
  return { api, calls };
}

test('pending-device preparation saves exact selections and unchecked baseline packages before returning', async () => {
  const { api, calls } = fixture();
  const record = await registerPreparedUsbPhone(api, phone, null, configuration);
  assert.equal(record.configuration_status, 'pending');
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], ['register', phone, null]);
  assert.deepEqual(calls[1].slice(0, 4), ['profile', id, 'mp3', configuration.allowed_packages]);
  const managed = calls[1][4];
  assert.ok(managed.includes('com.android.deskclock'));
  assert.ok(managed.includes('com.waze'));
  assert.ok(managed.includes('com.vendor.notes'));
  assert.ok(!configuration.allowed_packages.includes('com.android.deskclock'));
});

test('a changed target or disposed workspace cannot receive profile rules', async () => {
  const wrong = fixture();
  await assert.rejects(registerPreparedUsbPhone(wrong.api, phone, other, configuration), /USB_DEVICE_MISMATCH/);
  assert.equal(wrong.calls.length, 1);
  const closed = fixture();
  let checks = 0;
  await assert.rejects(registerPreparedUsbPhone(closed.api, phone, null, configuration, () => {
    if (++checks === 2) throw new Error('NOT_CONNECTED');
  }), /NOT_CONNECTED/);
  assert.equal(closed.calls.length, 1);
});

test('policy denial stays a failure and cannot fall through into approval or activation', async () => {
  const { api, calls } = fixture();
  api.saveUsbAppProfile = async () => { throw new Error('USB_PROFILE_APP_DENIED'); };
  await assert.rejects(registerPreparedUsbPhone(api, phone, id, configuration), /USB_PROFILE_APP_DENIED/);
  assert.deepEqual(calls.map(call => call[0]), ['register']);
  const invalid = fixture();
  await assert.rejects(registerPreparedUsbPhone(invalid.api, phone, null, { app_profile: 'other' }), /PROFILE_REQUIRED/);
  assert.equal(invalid.calls.length, 0);
});


function preparationFixture() {
  const events = [];
  let owns = false;
  const client = {
    info: phone,
    async installApk() { events.push('install'); },
    async isInstalled() { return true; },
    async sh() { return { out: `Device Owner:\n admin=ComponentInfo{${owns ? 'com.yidream.mdm/.Admin' : 'other.app/.Admin'}}\n User ID: 0` }; },
    async setDeviceOwner() { events.push('owner'); owns = true; return { exitCode: 0 }; },
    async applyConfig(config) { events.push('apply'); assert.equal(config.profile_request_id, id); },
    async confirmConfiguration(serial, nonce) { events.push('receipt'); assert.equal(serial, phone.serial); assert.equal(nonce, id); }
  };
  const api = {
    async registerUsbDevice() { events.push('register'); return { device_id: id, configuration_status: 'pending' }; },
    async saveUsbAppProfile() { events.push('policy'); },
    async setDeviceConfigured() { throw new Error('Must not approve'); }
  };
  return { client, api, events, config: { ...configuration, profile_request_id: id } };
}

test('server validation precedes phone changes and only an exact applied receipt completes preparation', async () => {
  const f = preparationFixture();
  const record = await prepareProfiledUsbPhone(f.client, { blob: new Blob(['fixture']) }, f.config, f.api, null);
  assert.equal(record.configuration_status, 'pending');
  assert.deepEqual(f.events, ['register', 'policy', 'install', 'owner', 'apply', 'receipt']);
});

test('a fresh server denial or connection change prevents every phone mutation', async () => {
  const denied = preparationFixture();
  denied.api.saveUsbAppProfile = async () => { denied.events.push('policy-denied'); throw new Error('USB_PROFILE_APP_DENIED'); };
  await assert.rejects(prepareProfiledUsbPhone(denied.client, {}, denied.config, denied.api, id), /USB_PROFILE_APP_DENIED/);
  assert.deepEqual(denied.events, ['register', 'policy-denied']);
  const changed = preparationFixture();
  changed.api.saveUsbAppProfile = async () => { changed.events.push('policy'); changed.client.info = { serial: 'another-phone' }; };
  await assert.rejects(prepareProfiledUsbPhone(changed.client, {}, changed.config, changed.api, id), /NOT_CONNECTED/);
  assert.deepEqual(changed.events, ['register', 'policy']);
});

test('missing phone acknowledgement never returns an enrollment-ready record', async () => {
  const f = preparationFixture();
  f.client.confirmConfiguration = async () => { f.events.push('failed-receipt'); throw new Error('CONFIGURATION_NOT_CONFIRMED'); };
  await assert.rejects(prepareProfiledUsbPhone(f.client, { blob: new Blob(['fixture']) }, f.config, f.api, null), /CONFIGURATION_NOT_CONFIRMED/);
  assert.deepEqual(f.events, ['register', 'policy', 'install', 'owner', 'apply', 'failed-receipt']);
});

test('a missing receipt preserves the validated server record for client association without confirming preparation', async () => {
  const f = preparationFixture();
  let registered;
  f.client.confirmConfiguration = async () => { throw new Error('CONFIGURATION_NOT_CONFIRMED'); };
  await assert.rejects(prepareProfiledUsbPhone(f.client, { blob: new Blob(['fixture']) }, f.config, f.api, null,
    () => {}, () => {}, record => { registered = record; }), /CONFIGURATION_NOT_CONFIRMED/);
  assert.equal(registered.device_id, id);
  assert.equal(registered.configuration_status, 'pending');
  assert.deepEqual(f.events, ['register', 'policy', 'install', 'owner', 'apply']);
});

test('registration callbacks cannot bypass a rejected profile or a replacement USB connection', async () => {
  const denied = preparationFixture();
  denied.api.saveUsbAppProfile = async () => { throw new Error('USB_PROFILE_APP_DENIED'); };
  let callbacks = 0;
  await assert.rejects(prepareProfiledUsbPhone(denied.client, {}, denied.config, denied.api, null,
    () => {}, () => {}, () => { callbacks++; }), /USB_PROFILE_APP_DENIED/);
  assert.equal(callbacks, 0);
  const changed = preparationFixture();
  await assert.rejects(prepareProfiledUsbPhone(changed.client, {}, changed.config, changed.api, null,
    () => {}, () => {}, () => { changed.client.info = { serial: 'replacement' }; }), /NOT_CONNECTED/);
  assert.deepEqual(changed.events, ['register', 'policy']);
});

function openPreparationFixture(installedVersion = 'versionCode=33 minSdk=26 targetSdk=34') {
  const f = preparationFixture();
  const originalShell = f.client.sh;
  f.client.sh = async args => {
    if (args.join(' ') !== 'dumpsys package com.yidream.mdm') return originalShell();
    f.events.push('version');
    return { exitCode: 0, out: installedVersion };
  };
  f.api.supportsOpenProfile = async () => {
    f.events.push('capability');
    return true;
  };
  f.policy = { device_profile: 'open', profile_apps: null, utility_families: [], video_blocked: false,
    video_exceptions: [], video_denials: [], video_exception_utility_families: [], video_capable_packages: [],
    app_overrides: { 'com.example.restricted': false } };
  f.api.saveUsbOpenProfile = async target => {
    assert.equal(target, id);
    f.events.push('open');
    return f.policy;
  };
  f.client.applyConfig = async payload => {
    f.events.push('apply');
    assert.equal(payload.app_profile, 'open');
    assert.equal(payload.profile_apps, null);
    assert.deepEqual(payload.allowed_packages, []);
    assert.deepEqual(payload.app_overrides, f.policy.app_overrides);
    assert.equal(payload.profile_request_id, id);
  };
  f.config = phoneProfileConfiguration('open', null, '', { intermediate_key: 'fixture' }, id);
  f.release = { blob: new Blob(['fixture']), versionCode: 33 };
  return f;
}

test('USB Open preparation installs and verifies the compatible app before committing its policy', async () => {
  const f = openPreparationFixture();
  const record = await prepareProfiledUsbPhone(f.client, f.release, f.config, f.api, id,
    () => {}, () => {}, record => { assert.equal(record.device_id, id); f.events.push('bound'); });
  assert.equal(record.preparation_policy.device_profile, 'open');
  assert.deepEqual(f.events, ['capability', 'register', 'bound', 'install', 'owner', 'version', 'open', 'apply', 'receipt']);
});

test('USB Open preparation leaves the backend policy intact if support or firmware is unconfirmed', async () => {
  const old = openPreparationFixture();
  await assert.rejects(prepareProfiledUsbPhone(old.client, { ...old.release, versionCode: 32 }, old.config, old.api, null),
    /PROFILE_UPDATE_REQUIRED/);
  assert.deepEqual(old.events, []);
  const unavailable = openPreparationFixture();
  unavailable.api.supportsOpenProfile = async () => ({ supported: true });
  await assert.rejects(prepareProfiledUsbPhone(unavailable.client, unavailable.release, unavailable.config, unavailable.api, null),
    /OPEN_PROFILE_UNAVAILABLE/);
  assert.deepEqual(unavailable.events, []);
  for (const installed of ['', 'versionCode=32', 'versionCode=33\nversionCode=32']) {
    const mismatch = openPreparationFixture(installed);
    await assert.rejects(prepareProfiledUsbPhone(mismatch.client, mismatch.release, mismatch.config, mismatch.api, id),
      /OPEN_PROFILE_VERSION_UNCONFIRMED/);
    assert.deepEqual(mismatch.events, ['capability', 'register', 'install', 'owner', 'version']);
  }
});

test('an open policy with a restricted baseline never reaches the connected phone', async () => {
  const f = openPreparationFixture();
  f.policy.profile_apps = [];
  await assert.rejects(prepareProfiledUsbPhone(f.client, f.release, f.config, f.api, id), /INVALID_POLICY/);
  assert.equal(f.events.includes('apply'), false);
  assert.equal(f.events.includes('receipt'), false);
});
