import assert from 'node:assert/strict';

export async function testPixelPlayerProfile({ db, loadMigration, scalar, owner, adminA }) {
  const migration = '20261202162550_pixel_player_profile_package.sql';
  const current = 'com.theveloper.pixelplayer', legacy = 'com.pixel.offlineplayer';
  const ids = ['b6700000-0000-4000-8000-000000000001', 'b6700000-0000-4000-8000-000000000002',
    'b6700000-0000-4000-8000-000000000003'];
  const entry = (id, packages, extra = {}) => ({ id, label: id, packages, utility_family: null,
    video_capable: false, allow_video: true, ...extra });
  const entries = () => scalar("select entries from private.yd_profile_defaults where profile='mp3'");
  const policies = async () => Promise.all(ids.map(id => scalar('select to_jsonb(p) from private.yd_device_policy p where device_id=$1', [id])));
  const defaults = () => scalar('select jsonb_agg(to_jsonb(d) order by profile) from private.yd_profile_defaults d');
  const setEntries = body => db.query("update private.yd_profile_defaults set entries=$1::jsonb where profile='mp3'", [JSON.stringify(body)]);
  const scenario = async action => {
    await db.exec('reset role; begin');
    try {
      for (const [i, profile] of ['mp3', 'qin', null].entries()) {
        await db.query("insert into public.devices(id,user_id,name,platform) values($1,$2,'Pixel regression','Android')", [ids[i], adminA]);
        await db.query(`insert into private.yd_device_policy(device_id,device_profile,revision,applied_revision,
          apply_failed,apps,usb_app_overrides) values($1,$2,17,12,true,$3::jsonb,$3::jsonb)`,
        [ids[i], profile, JSON.stringify({ [current]: false, 'com.example.custom': true })]);
      }
      await db.query(`update private.yd_profile_defaults set revision=41,display_name='Owner profile',
        video_blocked=false,updated_by=$1,updated_at='2026-01-01T00:00:00Z' where profile='mp3'`, [owner]);
      await action();
    } finally { await db.exec('rollback'); }
  };
  const rejectUnchanged = async error => {
    const beforeDefaults = await defaults(), beforePolicies = await policies();
    await db.exec('savepoint rejected_migration');
    await assert.rejects(() => loadMigration(migration), error);
    await db.exec('rollback to rejected_migration');
    assert.deepEqual(await defaults(), beforeDefaults);
    assert.deepEqual(await policies(), beforePolicies);
  };

  await scenario(async () => {
    const old = entry('pixel-player', [legacy, 'com.example.ownerplayer'], { label: 'Owner’s player', allow_video: false });
    await setEntries([entry('notes', ['com.example.notes']), old]);
    const before = await policies(), beforeDefaults = await defaults();
    const devices = await scalar('select jsonb_agg(to_jsonb(d) order by id) from public.devices d');
    const accounts = await scalar('select count(*)::integer from public.yd_app_accounts');
    const links = await scalar('select count(*)::integer from public.yd_device_links');
    await loadMigration(migration);
    assert.deepEqual(await entries(), [entry('notes', ['com.example.notes']), { ...old, packages: [...old.packages, current] }]);
    const changedDefaults = await defaults();
    const mp3 = changedDefaults.find(d => d.profile === 'mp3');
    const originalMp3 = beforeDefaults.find(d => d.profile === 'mp3');
    for (const field of ['display_name','video_blocked','updated_by']) assert.equal(mp3[field], originalMp3[field]);
    assert.equal(mp3.revision, originalMp3.revision + 1);
    assert.deepEqual(changedDefaults.find(d => d.profile === 'qin'), beforeDefaults.find(d => d.profile === 'qin'));
    const after = await policies();
    after.forEach((policy, i) => assert.deepEqual(policy, { ...before[i], revision: before[i].revision + (i < 2 ? 1 : 0) }));
    assert.equal((await scalar('select private.yd_policy_json($1)', [ids[0]])).app_overrides[current], false);
    for (const id of ids.slice(0,2)) {
      assert.ok((await scalar('select private.yd_policy_json($1)', [id])).profile_apps.includes(current));
    }
    assert.deepEqual(await scalar('select jsonb_agg(to_jsonb(d) order by id) from public.devices d'), devices);
    assert.equal(await scalar('select count(*)::integer from public.yd_app_accounts'), accounts);
    assert.equal(await scalar('select count(*)::integer from public.yd_device_links'), links);
    await loadMigration(migration);
    assert.deepEqual(await defaults(), changedDefaults);
    assert.deepEqual(await policies(), after, 'rerunning must not revise devices or clear failed application state');
  });

  await scenario(async () => {
    const custom = entry('owner-player', [legacy], { label: 'Renamed entry', video_capable: true, allow_video: false });
    await setEntries([custom]);
    const before = await policies();
    await loadMigration(migration);
    assert.deepEqual(await entries(), [{ ...custom, packages: [legacy, current] }]);
    const after = await policies();
    after.forEach((policy, i) => assert.deepEqual(policy, { ...before[i], revision: before[i].revision + 1 }));
  });

  await scenario(async () => {
    const unrelated = entry('custom-player', [current], { label: 'Owner already allowed this', allow_video: false });
    await setEntries([entry('pixel-player', [legacy]), unrelated]);
    const beforeDefaults = await defaults(), beforePolicies = await policies();
    await loadMigration(migration);
    assert.deepEqual(await defaults(), beforeDefaults);
    assert.deepEqual(await policies(), beforePolicies);
  });

  await scenario(async () => {
    await setEntries([entry('notes', ['com.example.notes'])]);
    await loadMigration(migration);
    const body = await entries();
    assert.equal(body.length, 2);
    assert.deepEqual(body[1], entry('pixel-player', [legacy, current], { label: 'Pixel Player' }));
  });

  for (const [packageName, error] of [[current,/PIXEL_PACKAGE_ALREADY_IN_QIN/],
    [legacy,/PIXEL_LEGACY_PACKAGE_ALREADY_IN_QIN/]]) {
    await scenario(async () => {
      await setEntries([entry('notes', ['com.example.notes'])]);
      await db.query("update private.yd_profile_defaults set entries=$1::jsonb where profile='qin'",
        [JSON.stringify([entry('owner-extra', [packageName])])]);
      await rejectUnchanged(error);
    });
  }

  await scenario(async () => {
    const pixel = entry('pixel-player', [legacy, ...Array.from({length:18},(_,i) => 'com.example.variant'+i)]);
    await setEntries([pixel, ...Array.from({length:49},(_,i) => entry('entry-'+i,['com.example.entry'+i]))]);
    await loadMigration(migration);
    assert.equal((await entries()).length, 50);
    assert.equal((await entries())[0].packages.length, 20);
  });

  await scenario(async () => {
    await setEntries(Array.from({ length: 50 }, (_, i) => entry('entry-' + i, ['com.example.entry' + i])));
    await rejectUnchanged(/PIXEL_PROFILE_ENTRY_LIMIT/);
  });
  await scenario(async () => {
    await setEntries([entry('pixel-player', [legacy, ...Array.from({ length: 19 }, (_, i) => 'com.example.variant' + i)])]);
    await rejectUnchanged(/PIXEL_PROFILE_PACKAGE_LIMIT/);
  });

  await scenario(async () => {
    const other = Array.from({length:98},(_,i) => 'com.example.limit'+i);
    const body = [entry('pixel-player',[legacy])];
    for (let i=0;i<other.length;i+=20) body.push(entry('batch-'+i,other.slice(i,i+20)));
    await setEntries(body);
    await db.query("update private.yd_profile_defaults set entries='[]' where profile='qin'");
    await loadMigration(migration);
    assert.equal(new Set((await entries()).flatMap(item=>item.packages)).size,100);
  });
  await scenario(async () => {
    const other = Array.from({ length: 99 }, (_, i) => 'com.example.limit' + i);
    const body = [entry('pixel-player', [legacy])];
    for (let i = 0; i < other.length; i += 20) body.push(entry('batch-' + i, other.slice(i, i + 20)));
    await setEntries(body);
    await db.query("update private.yd_profile_defaults set entries='[]' where profile='qin'");
    await rejectUnchanged(/PIXEL_PROFILE_PACKAGE_LIMIT/);
  });

  console.log('Pixel Player profile: additive aliases, owner fields, inherited rules, explicit denials, scoped revisions, limits and migration retries passed.');
}
