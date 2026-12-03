import assert from 'node:assert/strict';

export async function testCatalogIcons({db, loadMigration, act, scalar, owner, adminA, adminB,
  customer, register, createAccount, assignAccount, redeem, setRule}) {
  const migration='20261203164754_catalog_app_icons.sql';
  const pkg='com.example.catalogicon';
  const foreignPkg='com.example.catalogiconforeign';
  const icon='https://play-lh.googleusercontent.com/Authentic_Artwork-123=w240-h480-rw';
  const otherIcon='https://lh3.googleusercontent.com/Another_Artwork=s180-rw';
  await db.exec('reset role; begin');
  try {
    const before=await scalar('select jsonb_agg(to_jsonb(c) order by id) from public.yd_catalog c');
    const rulesBefore=await scalar('select jsonb_agg(to_jsonb(p) order by device_id) from private.yd_device_policy p');
    const accountsBefore=await scalar('select count(*)::integer from public.yd_app_accounts');
    const linksBefore=await scalar('select count(*)::integer from public.yd_device_links');
    await loadMigration(migration);
    await loadMigration(migration);
    assert.deepEqual(await scalar("select jsonb_agg(to_jsonb(c)-'icon_url' order by id) from public.yd_catalog c"),before);
    assert.equal(await scalar('select count(*)::integer from public.yd_catalog where icon_url is not null'),0);
    assert.deepEqual(await scalar('select jsonb_agg(to_jsonb(p) order by device_id) from private.yd_device_policy p'),rulesBefore);
    assert.equal(await scalar('select count(*)::integer from public.yd_app_accounts'),accountsBefore);
    assert.equal(await scalar('select count(*)::integer from public.yd_device_links'),linksBefore);
    assert.equal(await scalar("select relrowsecurity from pg_class where oid='public.yd_catalog'::regclass"),true);

    await act('authenticated',adminA);
    const appId=await scalar(`insert into public.yd_catalog(name,package_name,apk_url,sha256,
      version_code,icon_url) values('Catalog icon fixture',$1,'https://example.invalid/app.apk',$2,2,$3) returning id`,
      [pkg,'a'.repeat(64),icon]);
    await db.query('update public.yd_catalog set icon_url=$1 where id=$2',[otherIcon,appId]);
    assert.equal(await scalar('select icon_url from public.yd_catalog where id=$1',[appId]),otherIcon);
    const ownedIcon='https://yidreamkosher.github.io/YiDream-Suite/assets/app-icons/yuni.png';
    await db.query('update public.yd_catalog set icon_url=$1 where id=$2',[ownedIcon,appId]);
    assert.equal(await scalar('select icon_url from public.yd_catalog where id=$1',[appId]),ownedIcon);
    await db.query('update public.yd_catalog set icon_url=$1 where id=$2',[otherIcon,appId]);
    for(const invalid of ['', ' '+icon, icon+' ',icon+'\n',icon+'?token=private',icon+'#fragment',
      icon.replace('https:','http:'),icon.replace('https:','HTTPS:'),
      icon.replace('play-lh.googleusercontent.com','play-lh.googleusercontent.com.evil.invalid'),
      icon.replace('play-lh.googleusercontent.com','evil.invalid'),
      icon.replace('https://','https://user:secret@'),
      icon.replace('.com/','.com:443/'),icon.replace('.com/','.com:8443/'),
      icon.replace('.com/','.com//'),icon.replace('.com/','.com/../'),
      icon.replace('.com/','.com/%2e%2e/'),'data:image/png;base64,AAAA',
      'file:///private/app.png','javascript:alert(1)',
      ownedIcon+'?token=secret',ownedIcon.replace('/app-icons/','/private/'),
      ownedIcon.replace('yuni.png','../yuni.png'),ownedIcon.replace('yuni.png','yuni.svg'),
      'https://play-lh.googleusercontent.com/'+'x'.repeat(2048)]) {
      await db.exec('savepoint invalid_icon');
      await assert.rejects(()=>db.query('update public.yd_catalog set icon_url=$1 where id=$2',[invalid,appId]),/yd_catalog_icon_url/);
      await db.exec('rollback to invalid_icon; release invalid_icon');
      assert.equal(await scalar('select icon_url from public.yd_catalog where id=$1',[appId]),otherIcon);
    }
    await act('authenticated',adminB);
    assert.equal((await db.query('select icon_url from public.yd_catalog where id=$1',[appId])).rows.length,0);
    assert.equal((await db.query('update public.yd_catalog set icon_url=$1 where id=$2 returning id',[icon,appId])).rows.length,0);
    await db.query(`insert into public.yd_catalog(name,package_name,apk_url,sha256,version_code,icon_url)
      values('Other shop icon fixture',$1,'https://example.invalid/other.apk',$2,2,$3)`,[foreignPkg,'b'.repeat(64),icon]);
    await act('authenticated',customer);
    assert.equal((await db.query('update public.yd_catalog set icon_url=$1 where id=$2 returning id',[icon,appId])).rows.length,0);
    await act('anon');
    await db.exec('savepoint anonymous_icon_read');
    await assert.rejects(()=>db.query('select icon_url from public.yd_catalog'),/permission denied/);
    await db.exec('rollback to anonymous_icon_read; release anonymous_icon_read');

    await act('authenticated',adminA);
    const deviceId=(await register(null,'catalog-icon-contract')).device_id;
    await act('authenticated',owner);
    await scalar('select public.set_device_configured($1,true)',[deviceId]);
    await act('authenticated',adminA);
    const account=await createAccount('catalog-icon@example.invalid');
    const activation=await assignAccount(account.id,deviceId);
    await act('anon');
    const session=await redeem(activation.code);
    await act('anon','',true,session.app_token);
    const catalog=()=>db.query('select package_name,icon_url from public.yd_device_catalog($1)',[session.token]);
    assert.equal((await catalog()).rows.some(app=>app.package_name===pkg),false,
      'a logo does not approve an application for a device');
    await act('authenticated',adminA);
    await setRule(deviceId,'app',pkg,true);
    await act('anon','',true,session.app_token);
    let apps=(await catalog()).rows;
    assert.equal(apps.find(app=>app.package_name===pkg)?.icon_url,otherIcon);
    assert.equal(apps.some(app=>app.package_name===foreignPkg),false);
    await act('authenticated',adminA);
    await db.query('update public.yd_catalog set icon_url=null where id=$1',[appId]);
    await act('anon','',true,session.app_token);
    assert.equal((await catalog()).rows.find(app=>app.package_name===pkg)?.icon_url,null);
    await db.exec('reset role');
    await loadMigration(migration);
    assert.equal(await scalar('select icon_url from public.yd_catalog where id=$1',[appId]),null);
    console.log('Catalog icons: bounded official HTTPS artwork, nullable legacy contract, unchanged permissions, tenant isolation, device approval and retries passed.');
  } finally {
    await db.exec('rollback');
    await db.exec('reset role');
  }
  await testVerifiedCatalogArtwork({db, loadMigration, scalar, owner, adminA, adminB});
}

async function testVerifiedCatalogArtwork({db, loadMigration, scalar, owner, adminA, adminB}) {
  const packages=['app.kosherscan.kosher_scan','com.linkedin.android','com.waze',
    'com.whatsapp','net.calj.android','tfilon.tfilon'];
  const source=packageName=>'https://play.google.com/store/apps/details?id='+packageName;
  const customIcon='https://yidreamkosher.github.io/YiDream-Suite/assets/app-icons/custom.png';
  await db.exec('reset role; begin');
  try {
    await loadMigration('20261203164754_catalog_app_icons.sql');
    for(const packageName of packages) {
      await db.query(`insert into public.yd_catalog(owner_id,name,package_name,source_url)
        values($1,'Verified Play artwork fixture',$2,$3)`,[adminA,packageName,source(packageName)]);
    }
    await db.query(`insert into public.yd_catalog(owner_id,name,package_name,source_url)
      values($1,'Same genuine app in another shop',$2,$3)`,[adminB,packages[0],source(packages[0])]);
    const customId=await scalar(`insert into public.yd_catalog(owner_id,name,package_name,source_url,icon_url)
      values($1,'Custom artwork is preserved',$2,$3,$4) returning id`,
      [owner,packages[1],source(packages[1]),customIcon]);
    const mismatchedId=await scalar(`insert into public.yd_catalog(owner_id,name,package_name,source_url)
      values($1,'Different listing source',$2,$3) returning id`,
      [adminB,packages[1],source(packages[1])+'&hl=fr']);
    const missingSourceId=await scalar(`insert into public.yd_catalog(owner_id,name,package_name)
      values($1,'Missing listing source',$2) returning id`,[adminB,packages[2]]);
    const unknownId=await scalar(`insert into public.yd_catalog(owner_id,name,package_name,source_url)
      values($1,'Unverified package',$2,$3) returning id`,
      [adminA,'com.example.notverified',source(packages[0])]);
    const before=await scalar("select jsonb_agg(to_jsonb(c)-'icon_url' order by id) from public.yd_catalog c");
    const policyBefore=await scalar('select jsonb_agg(to_jsonb(p) order by device_id) from private.yd_device_policy p');
    const linksBefore=await scalar('select jsonb_agg(to_jsonb(l) order by device_id) from public.yd_device_links l');

    await loadMigration('20261203165414_verified_catalog_app_icons.sql');
    assert.deepEqual(await scalar("select jsonb_agg(to_jsonb(c)-'icon_url' order by id) from public.yd_catalog c"),before,
      'artwork cannot create rows or change releases, source, enabled state or owner');
    assert.deepEqual(await scalar('select jsonb_agg(to_jsonb(p) order by device_id) from private.yd_device_policy p'),policyBefore);
    assert.deepEqual(await scalar('select jsonb_agg(to_jsonb(l) order by device_id) from public.yd_device_links l'),linksBefore);
    const updated=(await db.query('select package_name,icon_url from public.yd_catalog where owner_id=$1 and package_name=any($2)',
      [adminA,packages])).rows;
    assert.equal(updated.length,6);
    for(const app of updated) assert.match(app.icon_url,/^https:\/\/play-lh\.googleusercontent\.com\/[A-Za-z0-9_-]+=s0-br30$/);
    assert.equal(await scalar('select icon_url from public.yd_catalog where owner_id=$1 and package_name=$2',[adminB,packages[0]]),
      updated.find(app=>app.package_name===packages[0]).icon_url);
    assert.equal(await scalar('select icon_url from public.yd_catalog where id=$1',[customId]),customIcon);
    for(const unchangedId of [mismatchedId,missingSourceId,unknownId])
      assert.equal(await scalar('select icon_url from public.yd_catalog where id=$1',[unchangedId]),null);
    const complete=await scalar('select jsonb_agg(to_jsonb(c) order by id) from public.yd_catalog c');
    await loadMigration('20261203165414_verified_catalog_app_icons.sql');
    assert.deepEqual(await scalar('select jsonb_agg(to_jsonb(c) order by id) from public.yd_catalog c'),complete);
    console.log('Verified catalog artwork: six exact Play listings, null-only multi-tenant enrichment, custom/mismatched icons and all access/release fields preserved, retry is a no-op.');

  } finally {
    await db.exec('rollback');
    await db.exec('reset role');
  }
}
