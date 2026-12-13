import test from 'node:test';
import assert from 'node:assert/strict';
import { chromeSettingsState, websitePhoneOptions, websiteRules } from '../src/website-settings.js';

const policy = { revision: 3, web_enabled: true, managed_chrome: {
  enabled: true, requested: true, mode: 'family', status: 'active', reported_revision: 3
} };

test('only configured Android phones are selectable, with an owner-scoped client label', () => {
  const phone = { id: 'phone-id', name: 'Samsung', platform: 'Android', user_id: 'store-a',
    configuration_status: 'configured', client_id: 'client' };
  const clients = [{ id: 'client', name: 'Other', user_id: 'store-b' },
    { id: 'client', name: 'Local', user_id: 'store-a' }];
  const phones = [phone, { ...phone, platform: 'iOS' }, { ...phone, configuration_status: 'needs_configuration' }];
  assert.deepEqual(websitePhoneOptions(phones, clients), [{ id:'phone-id', label:'Samsung · Local · phone-id' }]);
});

test('Chrome confirmation is revision bound and distinguishes failure, compatibility and section state', () => {
  assert.deepEqual(chromeSettingsState({}), { mode:'off', canEnable:false, status:'unavailable' });
  assert.equal(chromeSettingsState(policy).status, 'active');
  assert.equal(chromeSettingsState({ ...policy, revision:4 }).status, 'pending');
  assert.notEqual(chromeSettingsState({ ...policy, apply_failed:true }).status, 'active');
  assert.deepEqual(chromeSettingsState({ ...policy, web_enabled: false,
    managed_chrome:{ ...policy.managed_chrome, enabled:false }}), { mode:'family', canEnable:false, status:'hidden' });
  for (const conflict of [{apps:{'com.android.chrome':false}}, {video_denials:['com.android.chrome']}]) {
    const state = chromeSettingsState({...policy, ...conflict});
    assert.equal(state.canEnable, false);
    assert.equal(state.status, 'appBlocked');
  }
  for (const status of ['unsupported', 'failed', null]) {
    const state = chromeSettingsState({ ...policy, managed_chrome:{...policy.managed_chrome, status} });
    assert.equal(state.canEnable, false);
    assert.equal(state.status, status || 'unreported');
  }
});

test('temporary approvals are reader-only and never presented as Chrome family exceptions', () => {
  const temporary = { 'travel.org':'2026-12-17T00:00:00Z' };
  const now = Date.parse('2026-12-16T00:00:00Z');
  const current = { ...policy, temporary_sites:temporary };
  assert.deepEqual(websiteRules(current, now), [{ domain:'youtube.com', allowed:false }]);
  assert.deepEqual(websiteRules({ ...current, sites:{'youtube.com':true} }, now), [{ domain:'youtube.com', allowed:true }]);
  const approved = { ...current, managed_chrome:{ ...policy.managed_chrome, mode:'approved' } };
  assert.deepEqual(websiteRules(approved, now), [{ domain:'travel.org', allowed:false, expiry:Date.parse(temporary['travel.org']) }]);
  assert.deepEqual(websiteRules({ ...approved, sites:{'travel.org':true} }, now), [{domain:'travel.org', allowed:true}]);
  assert.deepEqual(websiteRules(approved, now + 86_400_000), []);
});
