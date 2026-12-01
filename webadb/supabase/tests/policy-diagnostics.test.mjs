import assert from 'node:assert/strict';

// Run against the real migrated policy/session fixtures in device-policy.test.mjs.
export async function testPolicyDiagnostics({
  db, loadMigration, act, scalar, owner, adminA, adminB, customer,
  register, createAccount, assignAccount, redeem, adminPolicy, phonePolicy, phonePolicyV2,
  report, reportV2, setRule, setWindow,
}) {
  const migration = '20261201160318_bounded_policy_apply_diagnostics.sql';
  await db.exec('reset role');
  await loadMigration(migration);
  await loadMigration(migration);
  const rpc = 'public.yd_report_device_policy_v3(text,bigint,boolean,jsonb)';
  assert.equal(await scalar('select has_function_privilege($1,$2,\'execute\')', ['anon', rpc]), true);
  assert.equal(await scalar('select has_function_privilege($1,$2,\'execute\')', ['authenticated', rpc]), true);
  await db.exec('create role policy_report_untrusted; grant usage on schema public to policy_report_untrusted');
  assert.equal(await scalar('select has_function_privilege($1,$2,\'execute\')', ['policy_report_untrusted', rpc]), false);
  await act('policy_report_untrusted');
  await assert.rejects(() => db.query('select public.yd_report_device_policy_v3(null,0,true,\'{"failures":[]}\')'), /permission denied/);

  await act('authenticated', adminA);
  const deviceId = (await register(null, 'bounded-policy-diagnostics')).device_id;
  await act('authenticated', owner);
  await scalar('select public.set_device_configured($1,true)', [deviceId]);
  await act('authenticated', adminA);
  const account = await createAccount('policy-diagnostics@example.invalid');
  const activation = await assignAccount(account.id, deviceId);
  await act('anon');
  const session = await redeem(activation.code);
  const stablePolicy = ({ server_time, ...policy }) => policy;
  const reportV3 = async (token, revision, applied, diagnostics) => stablePolicy(await scalar(
    'select public.yd_report_device_policy_v3($1,$2,$3,$4)', [token, revision, applied, diagnostics === null ? null : JSON.stringify(diagnostics)],
  ));
  const body = { app_version: '6.7.1', app_version_code: 29, android_sdk: 35, failures: [] };
  const readPolicy = async () => stablePolicy(await phonePolicyV2(session.token));
  const send = (revision, applied, diagnostics = body) => reportV3(session.token, revision, applied, diagnostics);
  await act('anon', '', true, session.app_token);
  const baseline = await readPolicy();
  const revision = baseline.revision;
  assert.equal(baseline.apply_diagnostics, null);
  await assert.rejects(() => db.query('select * from private.yd_device_policy'), /permission denied/);
  await assert.rejects(() => db.query('select private.yd_normalize_policy_diagnostics($1,false)', [body]), /permission denied/);

  const codes = [
    'not_device_owner', 'critical_package_conflict', 'installation_channel_conflict',
    'unmanaged_package_conflict', 'visibility_state_failed', 'hide_refused', 'restore_refused',
    'permission_identity_rejected', 'permission_state_unavailable', 'permission_grant_refused', 'local_cache_failed',
  ];
  const failures = codes.map(code => ({ code }));
  const complete = { ...body, app_version: 'v6.7.1', failures };
  let policy = await send(revision, false, complete);
  assert.equal(policy.apply_failed, true);
  assert.deepEqual(policy.apply_diagnostics, complete);
  assert.ok(policy.last_sync_at);
  assert.deepEqual((await phonePolicy(session.token)).apply_diagnostics, complete);
  for (const code of ['debugging_not_blocked', 'unknown_sources_not_blocked', 'app_updates_blocked',
    'maintenance_key_missing', 'security_state_unavailable']) {
    assert.deepEqual((await send(revision, false, { failures: [{ code }] })).apply_diagnostics.failures, [{ code }]);
  }
  await send(revision, false, complete);
  await act('authenticated', adminA);
  assert.deepEqual((await adminPolicy(deviceId)).apply_diagnostics, complete);
  await act('authenticated', adminB);
  await assert.rejects(() => adminPolicy(deviceId), /DEVICE_NOT_AVAILABLE/);
  await act('authenticated', adminA, false);
  await assert.rejects(() => adminPolicy(deviceId), /APP_ACCESS_DENIED/);
  await act('anon', '', true, session.app_token);

  const identityFailure = { code: 'permission_grant_refused', package_name: 'com.example.player', permission: 'com.vendor.permission.PLAY_AUDIO' };
  const codeOnly = { code: 'permission_grant_refused' };
  policy = await send(revision, false, { ...body, failures: [identityFailure, identityFailure, codeOnly] });
  assert.deepEqual(policy.apply_diagnostics.failures, [identityFailure, codeOnly], 'dedupe exact identities, not subset objects');
  const boundaryIdentity = 'a.' + 'b'.repeat(198);
  policy = await send(revision, false, { app_version: 'v12345678.12345678.12345', app_version_code: 2147483647, android_sdk: 100,
    failures: [{ code: 'hide_refused', package_name: boundaryIdentity, permission: boundaryIdentity }] });
  assert.equal(policy.apply_diagnostics.failures[0].permission.length, 200);
  policy = await send(revision, false, { android_sdk: 26, failures: codes.map((code, i) => ({ code, package_name: 'com.test.p' + i })).concat({ code: 'hide_refused', package_name: 'com.test.extra' }) });
  assert.equal(policy.apply_diagnostics.failures.length, 12);
  const beforeInvalid = await readPolicy();
  const invalid = [
    null, [], 'free-form error', {}, { failures: null }, { failures: {} },
    { ...body, token: 'must-never-be-stored' }, { ...body, error: 'arbitrary error text' },
    { ...body, app_version: '6.7.1-debug' }, { ...body, app_version: '1.2.' + '3'.repeat(21) },
    { ...body, app_version: null }, { ...body, app_version: 671 },
    { ...body, app_version_code: 0 }, { ...body, app_version_code: -1 },
    { ...body, app_version_code: 1.5 }, { ...body, app_version_code: 2147483648 },
    { ...body, app_version_code: '29' }, { ...body, app_version_code: null },
    { ...body, android_sdk: 25 }, { ...body, android_sdk: 101 }, { ...body, android_sdk: 26.5 },
    { ...body, android_sdk: '35' }, { ...body, android_sdk: null },
    { failures: Array.from({ length: 13 }, () => ({ code: 'hide_refused' })) },
    { failures: [null] }, { failures: ['hide_refused'] }, { failures: [{}] },
    { failures: [{ code: 'new_unknown_code' }] }, { failures: [{ code: null }] },
    { failures: [{ code: 'hide_refused', error: 'no stack or arbitrary messages' }] },
    { failures: [{ code: 'hide_refused', stack: 'not retained' }] },
    { failures: [{ code: 'hide_refused', package_name: 'com.bad;token' }] },
    { failures: [{ code: 'hide_refused', package_name: boundaryIdentity + 'x' }] },
    { failures: [{ code: 'hide_refused', package_name: null }] },
    { failures: [{ code: 'permission_grant_refused', permission: 'android.permission.BAD\nSTACK' }] },
    { failures: [{ code: 'permission_grant_refused', permission: boundaryIdentity + 'x' }] },
    { failures: [{ code: 'permission_grant_refused', permission: 35 }] },
    { failures: [{ code: 'hide_refused', package_name: 'a.' + 'b'.repeat(9000) }] },
  ];
  for (const diagnostics of invalid) {
    await assert.rejects(() => send(revision, false, diagnostics), /INVALID_POLICY_DIAGNOSTICS/);
  }
  await assert.rejects(() => send(revision, true, complete), /INVALID_POLICY_DIAGNOSTICS/);
  for (const [badRevision, applied] of [[null, false], [-1, false], [revision, null]]) {
    await assert.rejects(() => send(badRevision, applied), /INVALID_POLICY_REPORT/);
  }
  assert.deepEqual(await readPolicy(), beforeInvalid, 'invalid reports cannot alter current status or diagnostics');

  // Same-revision results reflect the last actual attempt even after an earlier success.
  policy = await send(revision, true);
  assert.equal(policy.apply_failed, false);
  assert.equal(policy.applied_revision, revision);
  assert.deepEqual(policy.apply_diagnostics, body);
  policy = await send(revision, false, { failures: [{ code: 'local_cache_failed' }] });
  assert.equal(policy.apply_failed, true);
  assert.equal(policy.applied_revision, revision);
  assert.deepEqual(policy.apply_diagnostics.failures, [{ code: 'local_cache_failed' }]);
  assert.deepEqual((await send(revision, false, { failures: [] })).apply_diagnostics, { failures: [] });

  await act('authenticated', adminA);
  const updated = await setRule(deviceId, 'app', 'com.example.policytest', false);
  await act('anon', '', true, session.app_token);
  const current = await readPolicy();
  for (const outdatedRevision of [revision, updated.revision + 1]) {
    assert.deepEqual(await send(outdatedRevision, true), current, 'stale and future revisions leave the entire status unchanged');
    assert.deepEqual(stablePolicy(await reportV2(session.token, outdatedRevision, true)), current);
    const oldProtocol = await report(session.token, outdatedRevision, true);
    assert.deepEqual(oldProtocol.apply_diagnostics, current.apply_diagnostics);
    assert.equal(oldProtocol.last_sync_at, current.last_sync_at);
  }
  assert.equal((await reportV2(session.token, updated.revision, false)).apply_diagnostics, null, 'v2 current reports clear obsolete diagnostics');
  await send(updated.revision, false, complete);
  assert.equal((await report(session.token, updated.revision, false)).apply_diagnostics, null, 'v1 current reports clear obsolete diagnostics');

  await act('authenticated', adminA);
  const timed = await setWindow(deviceId, 'diagnostics.example', new Date(Date.now() + 60 * 60_000).toISOString());
  await act('anon', '', true, session.app_token);
  const failureWithWindow = await send(timed.revision, false, complete);
  await report(session.token, timed.revision, true);
  assert.deepEqual(await readPolicy(), failureWithWindow, 'v1 cannot acknowledge or clear a timed-site policy');
  policy = await send(timed.revision, true);
  assert.equal(policy.applied_revision, timed.revision, 'v3 supports timed-site policies');
  assert.deepEqual(policy.apply_diagnostics.failures, []);

  // Exercise each live gate with a valid token rather than relying only on invalid-token cases.
  const deny = () => assert.rejects(() => send(timed.revision, false, complete), /APP_ACCESS_DENIED/);
  await act('anon');
  await deny();
  await act('anon', '', true, 'wrong-app-session');
  await deny();
  await act('anon', '', true, session.app_token);
  await assert.rejects(() => reportV3('foreign-device-token', timed.revision, false, complete), /APP_ACCESS_DENIED/);
  await db.exec('reset role');
  await db.query("update public.yd_device_links set app_session_expires_at=now()-interval '1 second' where device_id=$1", [deviceId]);
  await act('anon', '', true, session.app_token);
  await deny();
  await db.exec('reset role');
  await db.query("update public.yd_device_links set app_session_expires_at=now()+interval '1 day' where device_id=$1", [deviceId]);
  await db.query('update public.yd_app_accounts set is_active=false where id=$1', [account.id]);
  await act('anon', '', true, session.app_token);
  await deny();
  await db.exec('reset role');
  await db.query('update public.yd_app_accounts set is_active=true where id=$1', [account.id]);
  await db.query('update public.platform_admins set is_active=false where user_id=$1', [adminA]);
  await act('anon', '', true, session.app_token);
  await deny();
  await db.exec('reset role');
  await db.query('update public.platform_admins set is_active=true where user_id=$1', [adminA]);
  await act('authenticated', owner);
  await scalar('select public.set_device_configured($1,false)', [deviceId]);
  await act('anon', '', true, session.app_token);
  await deny();
  await act('authenticated', owner);
  await scalar('select public.set_device_configured($1,true)', [deviceId]);

  await act('authenticated', adminB);
  const foreignDevice = (await register(null, 'bounded-policy-diagnostics-foreign')).device_id;
  await act('authenticated', owner);
  await scalar('select public.set_device_configured($1,true)', [foreignDevice]);
  await act('authenticated', adminB);
  const foreignAccount = await createAccount('policy-diagnostics-foreign@example.invalid');
  const foreignActivation = await assignAccount(foreignAccount.id, foreignDevice);
  await act('anon');
  const foreignSession = await redeem(foreignActivation.code);
  await act('anon', '', true, session.app_token);
  await assert.rejects(() => reportV3(foreignSession.token, 0, false, complete), /APP_ACCESS_DENIED/);
  await act('anon', '', true, foreignSession.app_token);
  await deny();
  await db.exec('reset role');

  // The authenticated account branch still needs a matching, confirmed live auth session.
  await db.query('update public.yd_app_accounts set auth_user_id=$1,email=\'customer@example.invalid\',email_verified=true where id=$2', [customer, account.id]);
  await act('authenticated', customer, false);
  await deny();
  await act('authenticated', customer);
  assert.equal((await send(timed.revision, true)).apply_failed, false);
  await db.exec('reset role');
  await db.query('delete from auth.sessions where user_id=$1', [customer]);
  await act('authenticated', customer);
  await deny();
  await db.exec('reset role');
  await db.query('insert into auth.sessions(id,user_id) values($1,$1)', [customer]);
  await act('authenticated', customer);
  const final = await readPolicy();
  assert.equal(final.apply_failed, false);
  assert.deepEqual(final.apply_diagnostics.failures, []);
  await db.exec('reset role');
  await loadMigration(migration);
  await act('authenticated', customer);
  assert.deepEqual((await readPolicy()).apply_diagnostics, final.apply_diagnostics, 'migration reruns retain the current bounded result');
  console.log('Policy diagnostics: bounds, finite codes, current-revision results, legacy clearing and live authorization passed.');
}
