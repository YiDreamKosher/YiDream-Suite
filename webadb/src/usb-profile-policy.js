import { ANDROID_PROFILES, profileManagedPackages } from './android-profiles.js';
import { preparePhone } from './android-setup.js';

const deviceId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/** Registration and policy preparation never approve a device or activate an account. */
export async function registerPreparedUsbPhone(api, phone, targetDevice, configuration, ensureCurrent = () => {}) {
  if (!Object.hasOwn(ANDROID_PROFILES, configuration?.app_profile) || !Array.isArray(configuration.allowed_packages)) {
    throw new Error('PROFILE_REQUIRED');
  }
  ensureCurrent();
  const record = await api.registerUsbDevice(phone, targetDevice);
  ensureCurrent();
  if (!deviceId.test(record?.device_id || '') || (targetDevice && record.device_id !== targetDevice)) {
    throw new Error('USB_DEVICE_MISMATCH');
  }
  let policy;
  if (configuration.profile_revision) {
    policy = await api.saveUsbAppProfileV2(record.device_id, configuration.app_profile, configuration.allowed_packages,
      [...new Set([...configuration.managed_packages, ...configuration.allowed_packages])], configuration.profile_revision,
      configuration.selected_utility_families);
  } else {
    policy = await api.saveUsbAppProfile(record.device_id, configuration.app_profile, configuration.allowed_packages,
      profileManagedPackages(configuration.app_profile, configuration.allowed_packages));
  }
  ensureCurrent();
  return policy ? { ...record, preparation_policy: policy } : record;
}

export function confirmedUsbConfiguration(configuration, policy) {
  if (!configuration.profile_revision) return configuration;
  const packageId = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;
  const packages = values => Array.isArray(values) && values.length <= 200 &&
    values.every(value => typeof value === 'string' && value.length <= 200 && packageId.test(value)) &&
    new Set(values).size === values.length;
  const families = values => Array.isArray(values) && values.length <= 5 &&
    values.every(value => ['calculator','clock','calendar','recorder','notes'].includes(value)) &&
    new Set(values).size === values.length;
  if (!policy || policy.device_profile !== configuration.app_profile || !Array.isArray(policy.profile_apps) ||
      !packages(policy.profile_apps) || !families(policy.utility_families) ||
      !packages(policy.video_exceptions) || !packages(policy.video_denials) ||
      !packages(policy.video_capable_packages) || !families(policy.video_exception_utility_families) ||
      !policy.app_overrides || Array.isArray(policy.app_overrides) || typeof policy.app_overrides !== 'object' ||
      Object.keys(policy.app_overrides).length > 100 ||
      !Object.entries(policy.app_overrides).every(([name, allowed]) => packages([name]) && typeof allowed === 'boolean') ||
      typeof policy.video_blocked !== 'boolean') {
    throw new Error('INVALID_POLICY');
  }
  return { ...configuration, profile_apps: policy.profile_apps, utility_families: policy.utility_families,
    video_blocked: policy.video_blocked, video_exceptions: policy.video_exceptions, video_denials: policy.video_denials,
    video_capable_packages: policy.video_capable_packages, app_overrides: policy.app_overrides,
    video_exception_utility_families: policy.video_exception_utility_families };
}


/** A fresh server denial must stop preparation before any physical app-policy mutation. */
export async function prepareProfiledUsbPhone(client, release, configuration, api, targetDevice,
    report = () => {}, ensureCurrent = () => {}, onRegistered = () => {}) {
  const serial = client.info?.serial;
  if (!serial) throw new Error('NOT_CONNECTED');
  const connected = () => {
    ensureCurrent();
    if (client.info?.serial !== serial) throw new Error('NOT_CONNECTED');
  };
  report('register');
  const record = await registerPreparedUsbPhone(api, { ...client.info }, targetDevice, configuration, connected);
  connected();
  const confirmed = confirmedUsbConfiguration(configuration, record.preparation_policy);
  // Keep the server record available even if physical preparation cannot finish.
  // Registration is deliberately separate from the phone's applied-profile receipt.
  await onRegistered(record);
  connected();
  await preparePhone(client, release, report);
  connected();
  report('apply');
  await client.applyConfig(confirmed);
  connected();
  await client.confirmConfiguration(serial, configuration.profile_request_id);
  connected();
  return record;
}
