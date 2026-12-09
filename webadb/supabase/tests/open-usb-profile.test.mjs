import assert from 'node:assert/strict';

export async function testOpenUsbProfile({
  db, loadMigration, act, scalar, owner, adminA, adminB, customer, deviceB,
  register, createAccount, assignAccount, redeem, phonePolicyV2,
}) {
  const migration = '20261209155809_open_usb_device_profile.sql';
  const supports = () => scalar('select public.yd_open_profile_supported()');
  const prepareOpen = id => scalar('select public.yd_admin_set_usb_open_profile($1)', [id]);
  const controls = (id, profile, apps = false, sites = false) => scalar(
    'select public.yd_admin_set_device_controls($1,$2,$3,$4)', [id, profile, apps, sites],
  );
  const rawPolicy = id => scalar('select to_jsonb(p) from private.yd_device_policy p where device_id=$1', [id]);
  const beforeMigration = () => scalar('select jsonb_agg(to_jsonb(p) order by device_id) from private.yd_device_policy p');
  await db.exec('reset role');
  const baseline = await beforeMigration();
  await loadMigration(migration);
  await loadMigration(migration);
  assert.deepEqual(await beforeMigration(), baseline);

  await act('anon');
  await assert.rejects(supports, /permission denied/);
  await assert.rejects(() => prepareOpen(deviceB), /permission denied/);
  await act('authenticated', customer);
  await assert.rejects(supports, /APP_ACCESS_DENIED/);
  await assert.rejects(() => prepareOpen(deviceB), /APP_ACCESS_DENIED/);
  await act('authenticated', adminA, false);
  await assert.rejects(supports, /APP_ACCESS_DENIED/);
  await assert.rejects(() => prepareOpen(deviceB), /APP_ACCESS_DENIED/);

  await act('authenticated', adminA);
  assert.equal(await supports(), true);
  await assert.rejects(() => prepareOpen(deviceB), /DEVICE_NOT_AVAILABLE/);
  await act('authenticated', adminB);
  await assert.rejects(() => prepareOpen(deviceB), /USB_REGISTRATION_REQUIRED/);

  await act('authenticated', adminA);
  const id = (await register(null, 'open-profile-fixture')).device_id;
  await assert.rejects(() => controls(id, 'open'), /OPEN_PROFILE_USB_REQUIRED/);
  await assert.rejects(() => controls(id, 'unrecognized'), /INVALID_DEVICE_CONTROLS/);
  const old = await controls(id, 'mp3', true, true);
  assert.equal(old.device_profile, 'mp3');
  assert.ok(old.profile_apps.length > 0);
  assert.equal(old.web_enabled, false);
  assert.equal(old.video_blocked, true);
  await db.exec('reset role');
  await db.query(`update private.yd_device_policy set
    usb_app_overrides = '{"com.example.usbexcluded":false,"com.example.usbextra":true}',
    usb_managed_packages = array['com.example.usbexcluded','com.example.usbextra'],
    usb_default_packages = array['com.example.usbexcluded'],
    usb_disabled_families = array['notes'],
    web_enabled = false, app_store_enabled = false,
    apps = '{"com.example.explicitdeny":false}',
    sites = '{"blocked.example":false}',
    video_denials = array['app.tfs.prod'],
    video_exceptions = array['com.example.custommusic'],
    last_sync_at = '2026-01-01T00:00:00Z',
    apply_failed = true
    where device_id = $1`, [id]);
  const requestId = 'c8000000-0000-4000-8000-000000000001';
  await db.query(`insert into private.yd_scoped_request_grants(request_kind,request_id,device_id,target)
    values ('app',$1,$2,'com.example.scopedapproved')`, [requestId, id]);
  await db.query(`insert into private.yd_temporary_site_rules(device_id,host,expires_at)
    values ($1,'temporarily-open.example',now()+interval '1 day')`, [id]);
  const previous = await rawPolicy(id);

  await act('authenticated', adminA);
  const open = await prepareOpen(id);
  assert.equal(open.device_profile, 'open');
  assert.equal(open.profile_apps, null);
  assert.equal(open.video_blocked, false);
  assert.equal(open.web_enabled, true);
  assert.equal(open.app_store_enabled, true);
  assert.equal(open.site_requests_enabled, false);
  assert.equal(open.app_requests_enabled, true);
  assert.deepEqual(open.utility_families, []);
  assert.deepEqual(open.app_overrides, {
    'com.example.explicitdeny': false, 'com.example.scopedapproved': true,
  });
  assert.equal(open.apps['com.example.usbexcluded'], undefined);
  assert.equal(open.apps['app.tfs.prod'], false);
  assert.deepEqual(open.video_denials, ['app.tfs.prod']);
  assert.deepEqual(open.video_exception_overrides, ['com.example.custommusic']);
  assert.deepEqual(open.sites, { 'blocked.example': false });
  assert.ok(open.temporary_sites['temporarily-open.example']);
  assert.equal(open.revision, previous.revision + 1);
  assert.equal(open.applied_revision, previous.applied_revision);
  assert.ok(open.last_sync_at);
  assert.equal(open.apply_failed, false);
  assert.equal((await prepareOpen(id)).revision, open.revision);
  const permissions = await controls(id, 'open', false, true);
  assert.equal(permissions.device_profile, 'open');
  assert.equal(permissions.app_requests_enabled, false);
  assert.equal(permissions.site_requests_enabled, true);
  assert.equal(permissions.revision, open.revision + 1);

  await act('authenticated', owner);
  await scalar('select public.set_device_configured($1,true)', [id]);
  await act('authenticated', adminA);
  const account = await createAccount('open-profile@example.invalid');
  const activation = await assignAccount(account.id, id);
  await act('anon');
  const session = await redeem(activation.code);
  await act('anon', '', true, session.app_token);
  const phone = await phonePolicyV2(session.token);
  assert.equal(phone.device_profile, 'open');
  assert.equal(phone.profile_apps, null);
  assert.deepEqual(phone.apps, permissions.apps);
  assert.deepEqual(phone.sites, permissions.sites);

  await db.exec('reset role');
  const beforeReplay = await rawPolicy(id);
  const otherDevice = await rawPolicy(deviceB);
  await loadMigration(migration);
  assert.deepEqual(await rawPolicy(id), beforeReplay);
  assert.deepEqual(await rawPolicy(deviceB), otherDevice);

  await act('authenticated', adminA);
  const qin = await controls(id, 'qin', false, false);
  assert.ok(qin.profile_apps.length >= old.profile_apps.length);
  await assert.rejects(() => controls(id, 'open'), /OPEN_PROFILE_USB_REQUIRED/);
  await db.exec('reset role');
  console.log('Open USB profile: live authorization, preserved manual and temporary rules, open defaults, versioned delivery, and migration retries passed.');
}
