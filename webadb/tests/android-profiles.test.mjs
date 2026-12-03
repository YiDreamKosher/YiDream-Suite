import { test } from 'node:test';
import assert from 'node:assert/strict';
import { YiDreamAdb } from '../src/adb.js';
import { CONFIG } from '../src/config.js';
import { phoneProfileConfiguration } from '../src/android-setup.js';
import { ANDROID_PROFILES, MAX_PROFILE_PACKAGES, profileAllowList, profileApps, profileManagedPackages, isProfileProtected } from '../src/android-profiles.js';

const mp3Apps = [
  'com.android.calculator2', 'com.google.android.calculator', 'com.android.deskclock', 'com.google.android.deskclock',
  'com.android.calendar', 'com.google.android.calendar', 'com.android.soundrecorder', 'com.google.android.apps.recorder',
  'com.android.notes', 'com.android.notepad', 'com.google.android.keep',
  'com.jtech.zemer', 'tfilon.tfilon', 'net.calj.android', 'com.rhmsoft.pulsar', 'com.pixel.offlineplayer', 'com.theveloper.pixelplayer', 'com.pixelmusickosher.player.debug', 'app.tfs.prod', 'app.tfs.music', 'com.teslacoilsw.launcher', 'com.android.documentsui', 'com.google.android.documentsui', 'fm.jewishmusic.application'
];
const requestId = 'a5d058ac-a16f-4e9d-af54-9a7204923695';

test('MP3 and Qin share the base apps, and only Qin adds Waze and Kosher Scan by default', () => {
  assert.deepEqual(ANDROID_PROFILES, { mp3: 'MP3', qin: 'Qin' });
  assert.deepEqual(profileAllowList('mp3', null, ''), mp3Apps);
  assert.deepEqual(profileAllowList('qin', null, ''), [...mp3Apps, 'com.waze', 'app.kosherscan.kosher_scan']);
  assert.throws(() => profileAllowList('qin-plus', null, ''), /PROFILE_REQUIRED/);
});

test('both verified Pixel Player identifiers belong to one inherited app choice', () => {
  for (const profile of ['mp3','qin']) {
    const pixels = profileApps(profile).filter(app => app.name === 'Pixel Player');
    assert.equal(pixels.length, 1);
    assert.deepEqual(pixels[0].packageNames, ['com.pixel.offlineplayer','com.theveloper.pixelplayer']);
  }
});

test('Yuni inherits the exact owner-provided build without guessing another identifier', () => {
  for (const profile of ['mp3','qin']) {
    const yuni = profileApps(profile).filter(app => app.name === 'Yuni');
    assert.equal(yuni.length, 1);
    assert.deepEqual(yuni[0].packageNames, ['com.pixelmusickosher.player.debug']);
  }
});

test('24Six and 24Six Music remain distinct inherited choices with no duplicate production package', () => {
  for (const profile of ['mp3','qin']) {
    const apps = profileApps(profile);
    assert.deepEqual(apps.find(app=>app.name==='24Six').packageNames,['app.tfs.prod']);
    assert.deepEqual(apps.find(app=>app.name==='24Six Music').packageNames,['app.tfs.music']);
    assert.equal(apps.flatMap(app=>app.packageNames).filter(name=>name==='app.tfs.prod').length,1);
  }
});

test('Nova Launcher is inherited as the exact approved app without authorizing other editions', () => {
  for (const profile of ['mp3','qin']) {
    const apps = profileApps(profile);
    assert.deepEqual(apps.find(app=>app.name==='Nova Launcher').packageNames,['com.teslacoilsw.launcher']);
    assert.equal(apps.flatMap(app=>app.packageNames).includes('com.teslacoilsw.launcher.prime'),false);
  }
});

test('stock Android Files is one inherited choice with an explicit video exception', () => {
  for (const profile of ['mp3', 'qin']) {
    const files = profileApps(profile).filter(app => app.name === 'Fichiers Android');
    assert.equal(files.length, 1);
    assert.deepEqual(files[0].packageNames, ['com.android.documentsui', 'com.google.android.documentsui']);
    assert.equal(files[0].videoCapable, true);
    assert.equal(files[0].allowVideo, true);
    const allowed = profileAllowList(profile, null, '');
    assert.equal(allowed.includes('com.google.android.apps.nbu.files'), false);
    assert.equal(allowed.includes('com.sec.android.app.myfiles'), false);
    const withoutFiles = allowed.filter(name => !files[0].packageNames.includes(name));
    assert.equal(profileAllowList(profile, null, '', withoutFiles).some(name => files[0].packageNames.includes(name)), false);
  }
});

test('verified firmware packages stay authorized when detection is unavailable, with exact manual variants supported', () => {
  const installed = new Set(['com.android.calculator2', 'com.android.deskclock.fake', 'com.vendor.notes']);
  const apps = profileApps('mp3');
  assert.equal(apps.find(app => app.name === 'calculator').packageName, 'com.android.calculator2');
  assert.deepEqual(apps.find(app => app.name === 'notes').packageNames,
    ['com.android.notes', 'com.android.notepad', 'com.google.android.keep']);
  assert.deepEqual(profileAllowList('mp3', installed, ' com.vendor.notes, com.jtech.zemer '),
    [...mp3Apps, 'com.vendor.notes']);
});

test('only official Play links matching installed packages become extra allowances', () => {
  const link = 'https://play.google.com/store/apps/details?id=com.vendor.notes';
  const installed = new Set(['com.vendor.notes']);
  assert.deepEqual(profileAllowList('mp3', installed, link), [...mp3Apps, 'com.vendor.notes']);
  assert.throws(() => profileAllowList('mp3', null, link), /PROFILE_PLAY_APP_NOT_INSTALLED/);
  assert.throws(() => profileAllowList('mp3', installed, link.replace('play.google.com', 'other.example')), /PROFILE_INVALID_PACKAGE/);
});

test('profile configuration authorizes only exact packages and rejects stores and oversized allow-lists', () => {
  const material = { intermediate_key: 'a'.repeat(64) };
  assert.deepEqual(phoneProfileConfiguration('mp3', new Set(), '', material, requestId), {
    block_browsers: false, block_ai: false, block_social: false, block_store: false, extra_packages: [],
    unlock_intermediate_key: material.intermediate_key, app_profile: 'mp3', profile_request_id: requestId,
    allowed_packages: mp3Apps
  });
  assert.throws(() => phoneProfileConfiguration('mp3', null, 'com.android.vending', material), /PROFILE_STORE_BLOCKED/);
  assert.throws(() => phoneProfileConfiguration('mp3', null, 'com.example.*', material), /PROFILE_INVALID_PACKAGE/);
  assert.throws(() => phoneProfileConfiguration('mp3', null, 'com.5example.app', material), /PROFILE_INVALID_PACKAGE/);
  const manyApps = Array.from({ length: MAX_PROFILE_PACKAGES }, (_, index) => 'com.example.app' + index).join(',');
  assert.throws(() => phoneProfileConfiguration('mp3', null, manyApps, material), /PROFILE_PACKAGE_LIMIT/);
});

test('ADB inventory reads exact package IDs and rejects a replaced connection', async () => {
  const usb = Object.create(YiDreamAdb.prototype);
  usb.info = { serial: 'phone-a' };
  usb.adb = {};
  usb.sh = async command => {
    assert.deepEqual(command, ['pm', 'list', 'packages', '--user', '0']);
    return { exitCode: 0, out: 'package:com.example.app\r\npackage:com.android.calendar\npackage:bad value\n' };
  };
  assert.deepEqual(await usb.listInstalledPackages('phone-a'), new Set(['com.example.app', 'com.android.calendar']));
  await assert.rejects(usb.listInstalledPackages('phone-b'), /NOT_CONNECTED/);
  usb.sh = async () => {
    usb.adb = {};
    return { exitCode: 0, out: 'package:com.example.app' };
  };
  await assert.rejects(usb.listInstalledPackages('phone-a'), /NOT_CONNECTED/);
  usb.sh = async () => ({ exitCode: null, out: 'Unknown option: --user' });
  await assert.rejects(usb.listInstalledPackages('phone-a'), /PROFILE_INVENTORY_FAILED/);
});

test('profile confirmation waits for the exact nonce on the same connected device', async () => {
  const usb = Object.create(YiDreamAdb.prototype);
  usb.info = { serial: 'phone-a' };
  usb.adb = {};
  const replies = [
    { exitCode: 1, out: 'No such file or directory' },
    { exitCode: 0, out: JSON.stringify({ profile_request_id: 'previous-request' }) },
    { exitCode: 0, out: JSON.stringify({ profile_request_id: requestId }) }
  ];
  usb.sh = async command => {
    assert.deepEqual(command, ['cat', CONFIG.profileReceiptRemotePath]);
    return replies.shift();
  };
  await usb.confirmConfiguration('phone-a', requestId);
  assert.equal(replies.length, 0);
  usb.sh = async () => {
    usb.adb = {};
    return { exitCode: 0, out: JSON.stringify({ profile_request_id: requestId }) };
  };
  await assert.rejects(usb.confirmConfiguration('phone-a', requestId), /NOT_CONNECTED/);
});


test('an unchecked base utility stays out of the phone allowance but remains managed remotely', () => {
  const clock = profileApps('mp3').find(app => app.name === 'clock').packageNames;
  const selected = mp3Apps.filter(name => !clock.includes(name));
  const allowed = profileAllowList('mp3', null, 'com.vendor.notes', selected);
  assert.deepEqual(allowed, [...selected, 'com.vendor.notes']);
  assert.ok(clock.every(name => !allowed.includes(name)));
  const managed = profileManagedPackages('mp3', allowed);
  assert.ok(clock.every(name => managed.includes(name)));
  assert.ok(managed.includes('com.waze'));
  assert.ok(managed.includes('app.kosherscan.kosher_scan'));
  assert.ok(managed.includes('com.vendor.notes'));
  assert.throws(() => profileAllowList('mp3', null, '', ['com.example.arbitrary']), /PROFILE_INVALID_PACKAGE/);
  assert.throws(() => profileAllowList('mp3', null, '', 'com.android.deskclock'), /PROFILE_INVALID_PACKAGE/);
});

test('selected packages use the same version 27 phone payload and exact receipt contract', () => {
  const selected = mp3Apps.filter(name => name !== 'com.jtech.zemer');
  const config = phoneProfileConfiguration('mp3', null, '', { intermediate_key: 'a'.repeat(64) }, requestId, selected);
  assert.equal(config.profile_request_id, requestId);
  assert.equal(config.app_profile, 'mp3');
  assert.deepEqual(config.allowed_packages, selected);
  assert.deepEqual(config.extra_packages, []);
});


test('protected Android services and the reserved browser cannot be selected as extra apps', () => {
  for (const pkg of ['com.yidream.mdm', 'com.android.settings', 'com.android.packageinstaller',
    'com.android.webview', 'com.android.chrome']) {
    assert.equal(isProfileProtected(pkg), true);
    assert.throws(() => profileAllowList('mp3', new Set([pkg]), pkg), /PROFILE_PROTECTED_PACKAGE/);
  }
  assert.equal(isProfileProtected('com.vendor.notes'), false);
});
