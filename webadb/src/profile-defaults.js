const locales = {
  fr: ['Profils Android', 'Liste de base', 'Ces réglages s’appliquent aux appareils de ce profil. Les exceptions propres à un appareil restent distinctes. Téléphone, SMS et services Android essentiels restent disponibles.', 'Nom du profil', 'Bloquer les applications donnant accès aux vidéos', 'Les applications avec vidéo sont bloquées sauf exception dans le profil ou pour cet appareil. Une exception conserve l’application entière, avec ses vidéos éventuelles.', 'Application', 'Identifiants Android, séparés par des virgules', 'Contient des vidéos', 'Retirer', 'Ajouter une application', 'Enregistrer le profil', 'Enregistrement…', 'Profil enregistré. Les appareils le recevront à leur prochaine synchronisation.', 'Réessayer', 'La liste a changé depuis son ouverture. Rechargez-la avant de réessayer.', 'Impossible de charger ou d’enregistrer ce profil.', 'Qin hérite de la liste MP3. Cette liste contient uniquement ses applications supplémentaires.', 'Identifiant à préciser : cette entrée n’autorise encore aucune application.', 'Applications système : seules les variantes officielles reconnues sont autorisées.', 'Nécessite YiDream 6.6 pour appliquer la nouvelle liste et le blocage vidéo complet des applications.', 'Une application doit avoir un nom et des identifiants Android valides.'],
  en: ['Android profiles', 'Default app list', 'These settings apply to devices using this profile. Per-device exceptions remain separate. Phone, SMS and essential Android services stay available.', 'Profile name', 'Block apps that provide video access', 'Video-capable apps are blocked unless the profile or device has an exception. An exception keeps the whole app, including any videos it provides.', 'App', 'Android package IDs, separated by commas', 'Contains videos', 'Remove', 'Add an app', 'Save profile', 'Saving…', 'Profile saved. Devices receive it on their next synchronization.', 'Retry', 'This list has changed since it was opened. Reload it before trying again.', 'Unable to load or save this profile.', 'Qin inherits the MP3 list. This list contains only its extra apps.', 'Package ID needed: this entry does not yet allow an app.', 'System utilities: only recognized official variants are allowed.', 'YiDream 6.6 is required for the new list and full video-app blocking.', 'Each app needs a name and valid Android package IDs.'],
  he: ['פרופילי Android', 'רשימת יישומים בסיסית', 'ההגדרות חלות על המכשירים בפרופיל זה. חריגים למכשיר נשארים נפרדים. טלפון, הודעות ושירותי Android חיוניים נשארים זמינים.', 'שם הפרופיל', 'חסימת יישומים שמאפשרים צפייה בווידאו', 'יישומים עם וידאו חסומים אלא אם קיים חריג בפרופיל או למכשיר. חריג מאפשר את היישום כולו, כולל הסרטונים שבו.', 'יישום', 'מזהי חבילה של Android, מופרדים בפסיקים', 'כולל וידאו', 'הסרה', 'הוספת יישום', 'שמירת הפרופיל', 'שומר…', 'הפרופיל נשמר. המכשירים יקבלו אותו בסנכרון הבא.', 'ניסיון נוסף', 'הרשימה השתנתה מאז פתיחתה. טענו אותה מחדש לפני ניסיון נוסף.', 'לא ניתן לטעון או לשמור את הפרופיל.', 'Qin יורש את רשימת MP3. רשימה זו כוללת רק יישומים נוספים.', 'נדרש מזהה חבילה: הרשומה עדיין אינה מאפשרת יישום.', 'כלי מערכת: רק גרסאות רשמיות מזוהות מאושרות.', 'נדרשת YiDream 6.6 להחלת הרשימה החדשה וחסימת יישומי וידאו מלאה.', 'לכל יישום נדרשים שם ומזהי חבילה תקינים.'],
  yi: ['Android פּראָפֿילן', 'גרונטיקע אַפּ־רשימה', 'די באַשטימונגען גילטן פֿאַר די דיווייסעס מיט דעם פּראָפֿיל. אויסנאַמען פֿאַר אַ דיווייס בלײַבן באַזונדער. טעלעפֿאָן, SMS און נייטיקע Android דינסטן בלײַבן צוטריטלעך.', 'פּראָפֿיל נאָמען', 'בלאָקירן אַפּס מיט ווידעאָ צוטריט', 'ווידעאָ־אַפּס זענען פֿאַרמאַכט אַחוץ אַן אויסנאַם אינעם פּראָפֿיל אָדער פֿאַרן דיווייס. אַן אויסנאַם דערלויבט די גאַנצע אַפּ מיט אירע ווידעאָס.', 'אַפּ', 'Android פּעקל־נעמען, צעטיילט מיט קאָמעס', 'האָט ווידעאָס', 'אַראָפּנעמען', 'צולייגן אַן אַפּ', 'ראַטעווען פּראָפֿיל', 'ראַטעוועט…', 'פּראָפֿיל געראַטעוועט. די דיווייסעס באַקומען עס בײַם קומענדיקן סינקראָניזירן.', 'פּרוּוון ווידער', 'די רשימה האָט זיך געענדערט. לאָדט זי ווידער איידער איר פּרוּווט ווידער.', 'מען קען נישט לאָדן אָדער ראַטעווען דעם פּראָפֿיל.', 'Qin נעמט איבער די MP3 רשימה. דאָ זענען נאָר זיינע עקסטרע אַפּס.', 'אַ פּעקל־נאָמען פֿעלט: די שורה דערלויבט נאָך נישט קיין אַפּ.', 'סיסטעם־געצײַגן: נאָר דערקענטע אָפֿיציעלע ווערסיעס ווערן דערלויבט.', 'YiDream 6.6 איז נייטיק פֿאַר דער נײַער רשימה און גאַנצן ווידעאָ־אַפּ בלאָק.', 'יעדע אַפּ דאַרף אַ נאָמען און גילטיקע Android פּעקל־נעמען.']
};
const keys = ['title','base','intro','name','video','videoHelp','app','packages','containsVideo','remove','add','save','saving','saved','retry','changed','error','inherits','unidentified','utility','version','invalid'];
export const profileText = (lang, key) => (locales[lang] || locales.fr)[keys.indexOf(key)] || key;
const packageId = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;
export const knownVideoPackages = new Set(['app.tfs.prod', 'it.ncaferra.pixelplayerfree', 'it.ncaferra.pixelplayer', 'com.google.android.apps.nbu.files', 'com.android.documentsui', 'com.google.android.documentsui', 'com.google.android.apps.photos', 'com.android.gallery', 'com.android.gallery3d', 'com.mxtech.videoplayer.ad', 'org.videolan.vlc', 'com.google.android.youtube']);
const videoExceptionLabels = {fr:'Autoriser cette application même si elle donne accès à des vidéos',en:'Allow this app even if it provides video access',he:'אישור יישום זה גם אם הוא מאפשר גישה לווידאו',yi:'דערלויבן די אַפּ אַפֿילו אויב זי גיט ווידעאָ צוטריט'};
const utilityFamilies = ['', 'calculator', 'clock', 'calendar', 'recorder', 'notes'];
const familyLabels = {
  fr:['Utilitaire officiel du téléphone','Aucun','Calculatrice','Horloge','Calendrier','Magnétophone','Notes'],
  en:['Official phone utility','None','Calculator','Clock','Calendar','Recorder','Notes'],
  he:['כלי רשמי של הטלפון','ללא','מחשבון','שעון','לוח שנה','מקליט','פתקים'],
  yi:['אָפֿיציעלער טעלעפֿאָן־געצײַג','קיינער','רעכענער','זייגער','קאַלענדאַר','רעקאָרדער','נאָטיצן']
};
export function validateProfileEntries(entries) {
  if (!Array.isArray(entries) || entries.length > 50) throw new Error('INVALID_PROFILE_DEFAULTS');
  const ids = new Set(), packages = new Set();
  return entries.map(entry => {
    const label = String(entry.label || '').trim();
    const id = String(entry.id || '');
    const values = typeof entry.packages === 'string' ? entry.packages.split(',').map(x => x.trim()).filter(Boolean) : entry.packages;
    if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(id) || ids.has(id) || !label || label.length > 80 || /[\u0000-\u001f\u007f]/.test(label) || !Array.isArray(values) || values.length > 20 || !utilityFamilies.includes(entry.utility_family || '') || (!values.length && !entry.utility_family)) throw new Error('INVALID_PROFILE_DEFAULTS');
    ids.add(id);
    for (const value of values) {
      if (typeof value !== 'string' || value.length > 200 || !packageId.test(value) || packages.has(value) || packages.size >= 100) throw new Error('INVALID_PROFILE_DEFAULTS');
      packages.add(value);
    }
    return { id, label, packages: values, utility_family: entry.utility_family || null, video_capable: entry.video_capable === true || values.some(value => knownVideoPackages.has(value)), allow_video: entry.allow_video === true };
  });
}
export function parseProfileDefaults(value) {
  if (value?.schema_version !== 1 || !Array.isArray(value.profiles) || value.profiles.length !== 2) throw new Error('INVALID_PROFILE_DEFAULTS');
  const seen = new Set();
  const profiles = value.profiles.map(profile => {
    if (!['mp3','qin'].includes(profile.profile) || seen.has(profile.profile) || !Number.isSafeInteger(Number(profile.revision)) || Number(profile.revision) < 1 || typeof profile.video_blocked !== 'boolean' || !/^mp3:[1-9][0-9]*(?:\/qin:[1-9][0-9]*)?$/.test(profile.effective_revision)) throw new Error('INVALID_PROFILE_DEFAULTS');
    seen.add(profile.profile);
    return { ...profile, entries: validateProfileEntries(profile.entries) };
  });
  return { ...value, profiles };
}
const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

export function mountProfileDefaults(host, language, api) {
  const copy = key => profileText(language, key);
  let source = null, selected = 'mp3', busy = false;
  function failure(error) {
    if (error?.message === 'PROFILE_DEFAULTS_CHANGED') return copy('changed');
    if (['INVALID_PROFILE_DEFAULTS','PROFILE_DEFAULTS_INVALID'].includes(error?.message)) return copy('invalid');
    return copy('error');
  }
  function entryMarkup(entry) {
    const families = familyLabels[language] || familyLabels.fr;
    return `<fieldset class="profile-default-entry" data-profile-entry data-entry-id="${escape(entry.id)}" data-family="${escape(entry.utility_family || '')}">
      <label>${copy('app')}<input name="appLabel" value="${escape(entry.label)}" maxlength="80" required></label>
      <label>${families[0]}<select name="appFamily">${utilityFamilies.map((family,index) => `<option value="${family}" ${family === (entry.utility_family || '') ? 'selected' : ''}>${families[index+1]}</option>`).join('')}</select></label>
      <label>${copy('packages')}<textarea name="appPackages" dir="ltr" spellcheck="false" rows="2" maxlength="5200">${escape(entry.packages.join(', '))}</textarea></label>
      <label class="device-check"><input name="appVideo" type="checkbox" ${entry.video_capable ? 'checked' : ''}>${copy('containsVideo')}</label>
      <label class="device-check"><input name="appVideoException" type="checkbox" ${entry.allow_video ? 'checked' : ''}>${videoExceptionLabels[language] || videoExceptionLabels.fr}</label>
      <small data-family-help ${entry.utility_family ? '' : 'hidden'}>${copy('utility')}</small>
      ${!entry.packages.length && !entry.utility_family ? `<small role="status" data-package-help>${copy('unidentified')}</small>` : ''}
      <button type="button" class="button" data-remove-entry>${copy('remove')}</button></fieldset>`;
  }
  function render() {
    if (!host.isConnected) return;
    const profile = source.profiles.find(value => value.profile === selected);
    host.innerHTML = `<section class="panel profile-defaults"><h2>${copy('title')}</h2><p>${copy('intro')}</p><p class="small">${copy('version')}</p>
      <label>${copy('base')}<select data-profile-select>${source.profiles.map(value => `<option value="${value.profile}" ${value.profile === selected ? 'selected' : ''}>${escape(value.display_name || value.profile)}</option>`).join('')}</select></label>
      ${selected === 'qin' ? `<p>${copy('inherits')}</p>` : ''}
      <form data-profile-form><label>${copy('name')}<input name="profileName" value="${escape(profile.display_name)}" required maxlength="80"></label>
      <label class="device-check"><input type="checkbox" name="blockVideos" ${profile.video_blocked ? 'checked' : ''}>${copy('video')}</label><p class="small">${copy('videoHelp')}</p>
      <div data-profile-entries>${profile.entries.map(entryMarkup).join('')}</div>
      <div class="profile-default-actions"><button type="button" class="button" data-add-entry>${copy('add')}</button><button class="button primary" type="submit">${copy('save')}</button></div>
      <p data-profile-status role="status" aria-live="polite"></p></form></section>`;
    host.querySelector('[data-profile-select]').onchange = event => { if (!busy) { selected = event.target.value; render(); } };
    const form = host.querySelector('form'), entries = host.querySelector('[data-profile-entries]'), status = host.querySelector('[data-profile-status]');
    function bindRemove() {
      entries.querySelectorAll('[data-remove-entry]').forEach(button => { button.onclick = () => { if (!busy) button.closest('[data-profile-entry]').remove(); }; });
      entries.querySelectorAll('[name="appFamily"]').forEach(select => { select.onchange = () => {
        const row=select.closest('[data-profile-entry]');
        row.querySelector('[data-family-help]').hidden = !select.value;
        const hint=row.querySelector('[data-package-help]'); if(hint) hint.hidden = Boolean(select.value);
      }; });
    }
    bindRemove();
    host.querySelector('[data-add-entry]').onclick = () => { if (busy) return; const holder = document.createElement('div'); holder.innerHTML = entryMarkup({id:'app-'+crypto.randomUUID(),label:'',packages:[],utility_family:null,video_capable:true}); entries.append(...holder.children); bindRemove(); };
    form.onsubmit = async event => {
      event.preventDefault(); if (busy) return;
      let data;
      try { data = validateProfileEntries([...entries.querySelectorAll('[data-profile-entry]')].map(row => ({id:row.dataset.entryId,label:row.querySelector('[name="appLabel"]').value,packages:row.querySelector('[name="appPackages"]').value,utility_family:row.querySelector('[name="appFamily"]').value || null,video_capable:row.querySelector('[name="appVideo"]').checked,allow_video:row.querySelector('[name="appVideoException"]').checked}))); }
      catch (error) { status.textContent = failure(error); return; }
      const name = form.elements.profileName.value.trim();
      busy = true; status.textContent = copy('saving'); host.querySelectorAll('input,select,textarea,button').forEach(element => { element.disabled = true; });
      try {
        await api.saveProfileDefaults(profile.profile, data, form.elements.blockVideos.checked, name, profile.revision);
        source = parseProfileDefaults(await api.loadProfileDefaults());
        if (host.isConnected) { render(); host.querySelector('[data-profile-status]').textContent = copy('saved'); }
      } catch (error) { if (host.isConnected) status.textContent = failure(error); }
      finally { busy = false; if (host.isConnected) host.querySelectorAll('input,select,textarea,button').forEach(element => { element.disabled = false; }); }
    };
  }
  async function load() {
    host.textContent = '…';
    try { source = parseProfileDefaults(await api.loadProfileDefaults()); render(); }
    catch (error) { if (host.isConnected) { host.replaceChildren(); const message = document.createElement('p'); message.textContent = failure(error); const retry = document.createElement('button'); retry.className = 'button'; retry.textContent = copy('retry'); retry.onclick = load; host.append(message,retry); } }
  }
  load();
}
