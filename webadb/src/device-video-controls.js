const text = {
  fr: ['Vidéos et exceptions', 'Blocage vidéo actif', 'Blocage vidéo désactivé pour ce profil', 'Une exception autorise les vidéos dans cette application, sur cet appareil uniquement. Elle ne remplace pas une interdiction de l’application.', 'Identifiant de l’application', 'J’autorise les vidéos dans cette application pour cet appareil.', 'Ajouter l’exception', 'Retirer l’exception', 'Aucune exception vidéo.', 'Utiliser la liste du profil', 'Application fermée par le blocage vidéo', 'Application non autorisée : accordez aussi son accès dans les règles des applications.'],
  en: ['Videos and exceptions', 'Video blocking active', 'Video blocking is off for this profile', 'An exception allows videos in this app on this device only. It does not override an app block.', 'App package ID', 'Allow videos in this app on this device.', 'Add exception', 'Remove exception', 'No video exceptions.', 'Use profile defaults', 'App closed by video blocking', 'App not allowed: also grant its access in app rules.'],
  he: ['וידאו וחריגים', 'חסימת וידאו פעילה', 'חסימת וידאו כבויה בפרופיל זה', 'חריג מאפשר וידאו ביישום זה במכשיר זה בלבד. הוא אינו מבטל חסימה של היישום.', 'מזהה חבילת היישום', 'אני מאשר וידאו ביישום זה במכשיר זה.', 'הוספת חריג', 'הסרת חריג', 'אין חריגי וידאו.', 'שימוש בברירת המחדל של הפרופיל', 'היישום נסגר בגלל חסימת וידאו', 'היישום אינו מאושר: יש לאפשר אותו גם בכללי היישומים.'],
  yi: ['ווידעאָ און אויסנאַמען', 'ווידעאָ־בלאָק איז אַקטיוו', 'ווידעאָ־בלאָק איז אויס פֿאַר דעם פּראָפֿיל', 'אַן אויסנאַם דערלויבט ווידעאָס אין דער אַפּ נאָר אויף דעם דיווייס. זי נעמט נישט אַוועק אַן אַפּ־בלאָק.', 'אַפּ פּעקל־נאָמען', 'איך דערלויב ווידעאָס אין דער אַפּ אויף דעם דיווייס.', 'צולייגן אויסנאַם', 'אַראָפּנעמען אויסנאַם', 'קיין ווידעאָ־אויסנאַמען.', 'ניצן דעם פּראָפֿיל סטאַנדאַרד', 'די אַפּ איז פֿאַרמאַכט דורך ווידעאָ־בלאָק', 'די אַפּ איז נישט דערלויבט: דערלויבט איר אויך אין די אַפּ־כּללים.']
};
const keys = ['title','on','off','hint','package','confirm','add','remove','empty','inherit','closed','notAllowed'];
export const mediaCopy = (language,key) => (text[language] || text.fr)[keys.indexOf(key)] || key;
const packageId = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;
export const validMediaPackage = value => typeof value === 'string' && value.length <= 200 && packageId.test(value);
/** A calculated video veto must not masquerade as a separate app denial. */
export function appAccessWithoutVideo(policy, target) {
  const explicit = policy.app_overrides?.[target];
  if (typeof explicit === 'boolean') return explicit;
  if (policy.profile_apps?.includes(target)) return true;
  if (policy.device_profile === 'mp3' || policy.device_profile === 'qin') {
    // OEM utility resolution happens on the phone; its package inventory is not exposed here.
    return policy.utility_families?.length ? null : false;
  }
  return true;
}
export function videoClosesApp(policy, target) {
  return Array.isArray(policy.video_capable_packages) && policy.video_capable_packages.includes(target) &&
    (policy.video_denials?.includes(target) || (policy.video_blocked === true && !policy.video_exceptions?.includes(target)));
}
export function visibleAppRules(policy) {
  return Object.entries(policy.app_overrides ?? policy.apps ?? {}).filter(([target,allowed]) => validMediaPackage(target) && typeof allowed === 'boolean');
}
export function mountDeviceVideoControls(host, {deviceId, language, api, runPolicy}) {
  if (!host) return { render() {} };
  const copy = key => mediaCopy(language,key);
  let current = null;
  host.innerHTML = `<details class="device-control-section"><summary>${copy('title')}</summary><div class="device-section-content">
    <p data-video-state></p><p class="device-section-hint">${copy('hint')}</p><ul class="profile-video-list" data-video-exceptions></ul>
    <form data-video-exception-form class="device-rule-form"><label>${copy('package')}<input name="packageId" dir="ltr" spellcheck="false" autocapitalize="off" maxlength="200" placeholder="com.example.app" required></label>
    <label class="device-check"><input type="checkbox" name="confirm" required>${copy('confirm')}</label><button type="submit" class="button">${copy('add')}</button><p data-video-note role="status"></p></form></div></details>`;
  const form = host.querySelector('form'), list = host.querySelector('[data-video-exceptions]'), note = host.querySelector('[data-video-note]');
  form.onsubmit = async event => {
    event.preventDefault(); const name = form.elements.packageId.value.trim();
    if (!validMediaPackage(name) || !form.elements.confirm.checked || !current) return;
    note.textContent = '';
    const appAllowed = appAccessWithoutVideo(current, name);
    if (await runPolicy(() => api.setDeviceVideoException(deviceId,name,true))) {
      form.reset(); if (appAllowed === false) note.textContent = copy('notAllowed');
    }
  };
  return {
    render(policy) {
      current = policy;
      const supported = typeof policy.video_blocked === 'boolean' && Array.isArray(policy.video_exceptions) && typeof api.setDeviceVideoException === 'function';
      host.hidden = !supported; if (!supported) return;
      host.querySelector('[data-video-state]').textContent = copy(policy.video_blocked ? 'on' : 'off');
      list.replaceChildren();
      const denials = (policy.video_denials || []).filter(validMediaPackage);
      const overrides = policy.video_exception_overrides || [];
      const exceptions = [...new Set([...policy.video_exceptions.filter(validMediaPackage), ...denials])];
      if (!exceptions.length) { const row = document.createElement('li'); row.textContent = copy('empty'); list.append(row); }
      for (const target of exceptions) {
        const row = document.createElement('li'), name = document.createElement('code'), button = document.createElement('button');
        name.textContent = target; name.dir = 'ltr'; button.type = 'button'; button.className = 'button'; button.textContent = copy(denials.includes(target) ? 'add' : 'remove');
        button.onclick = () => runPolicy(() => api.setDeviceVideoException(deviceId,target,denials.includes(target))); row.append(name,button);
        if ((denials.includes(target) || overrides.includes(target)) && typeof api.clearDeviceVideoException === 'function') {
          const reset = document.createElement('button'); reset.type = 'button'; reset.className = 'button'; reset.textContent = copy('inherit');
          reset.onclick = () => runPolicy(() => api.clearDeviceVideoException(deviceId,target)); row.append(reset);
        }
        list.append(row);
      }
    }
  };
}
