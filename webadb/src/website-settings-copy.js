const languages = ['fr', 'en', 'he', 'yi'];
const labels = {
  title: ['Sites web', 'Websites', 'אתרים', 'וועבזײַטן'],
  phone: ['Téléphone à gérer', 'Phone to manage', 'טלפון לניהול', 'טעלעפֿאָן צו פֿאַרוואַלטן'],
  choose: ['Choisir un téléphone…', 'Choose a phone…', 'בחירת טלפון…', 'קלײַבט אַ טעלעפֿאָן…'],
  noPhones: ['Aucun téléphone Android configuré dans cet espace.', 'There are no configured Android phones in this workspace.', 'אין טלפוני Android מוגדרים במרחב הזה.', 'עס זענען נישטאָ קיין אײַנגעשטעלטע Android טעלעפֿאָנען דאָ.'],
  mode: ['Navigation dans Google Chrome', 'Browsing in Google Chrome', 'גלישה ב-Google Chrome', 'בלעטערן אין Google Chrome'],
  off: ['Désactiver Chrome géré', 'Turn off managed Chrome', 'כיבוי Chrome מנוהל', 'אויסלעשן פֿאַרוואַלטעטן Chrome'],
  approved: ['Sites autorisés uniquement', 'Approved sites only', 'אתרים מורשים בלבד', 'נאָר דערלויבטע זײַטן'],
  family: ['Web protégé', 'Protected browsing', 'גלישה מוגנת', 'באַשיצט בלעטערן'],
  approvedHint: ['Chrome ouvre les sites autorisés à titre permanent pour ce téléphone.', 'Chrome opens sites permanently approved for this phone.', 'Chrome פותח אתרים שאושרו בקביעות לטלפון הזה.', 'Chrome עפֿנט די זײַטן וואָס זענען שטענדיק דערלויבט פֿאַר דעם טעלעפֿאָן.'],
  familyHint: ['La navigation et le shopping sont ouverts. Cloudflare Families reçoit les noms de domaine pour bloquer ceux classés adultes ou dangereux. YouTube est bloqué par défaut.', 'Browsing and shopping are open. Cloudflare Families receives domain names to block domains classified as adult or dangerous. YouTube is blocked by default.', 'הגלישה והקניות פתוחות. שמות הדומיינים נשלחים ל-Cloudflare Families לסינון דומיינים המסווגים כתוכן למבוגרים או כמסוכנים. YouTube חסום כברירת מחדל.', 'בלעטערן און אײַנקויפֿן זענען אָפֿן. Cloudflare Families באַקומט די דאָמיין־נעמען צו בלאָקירן דערוואַקסענע אָדער געפֿערלעכע דאָמיינס. YouTube איז געוויינטלעך פֿאַרשפּאַרט.'],
  familyLimits: ['Une autorisation dans la Suite ne lève pas un blocage de Cloudflare.', 'Allowing a site in Suite cannot override a Cloudflare category block.', 'הרשאה ב-Suite אינה מסירה חסימת קטגוריה של Cloudflare.', 'אַ דערלויבעניש אין Suite נעמט נישט אַוועק אַ Cloudflare בלאָקירונג.'],
  offHint: ['Les règles restent enregistrées pour cet appareil.', 'This phone keeps its saved website rules.', 'כללי האתרים של הטלפון נשמרים.', 'די וועבזײַט־כּללים פֿונעם טעלעפֿאָן בלײַבן געראַטעוועט.'],
  saveMode: ['Appliquer à ce téléphone', 'Apply to this phone', 'החלה על טלפון זה', 'אָנווענדן אויף דעם טעלעפֿאָן'],
  unavailable: ['Le service Chrome doit être mis à jour.', 'The Chrome management service needs an update.', 'יש לעדכן את שירות ניהול Chrome.', 'מען דאַרף דערהײַנטיקן דעם Chrome דינסט.'],
  unreported: ['Mettez YiDream à jour et ouvrez l’app sur le téléphone pour vérifier sa compatibilité avec Chrome.', 'Update and open YiDream on the phone to check Chrome support.', 'עדכנו ופתחו את YiDream בטלפון כדי לבדוק תמיכה ב-Chrome.', 'דערהײַנטיקט און עפֿנט YiDream אויפֿן טעלעפֿאָן צו קאָנטראָלירן Chrome שטיצע.'],
  unsupported: ['Ce téléphone signale que Chrome géré est indisponible. Vérifiez que Chrome est installé et YiDream à jour.', 'This phone reports managed Chrome is unavailable. Check that Chrome is installed and YiDream is up to date.', 'הטלפון מדווח שניהול Chrome אינו זמין. ודאו ש-Chrome מותקן וש-YiDream מעודכנת.', 'דער טעלעפֿאָן מעלדט אַז Chrome איז ניט בנימצא. קאָנטראָלירט אַז Chrome איז אינסטאַלירט און YiDream איז דערהײַנטיקט.'],
  failed: ['Le téléphone a signalé un échec. Ouvrez YiDream puis actualisez.', 'The phone reported an error. Open YiDream and refresh.', 'הטלפון דיווח על תקלה. פתחו את YiDream ורעננו.', 'דער טעלעפֿאָן האָט געמאָלדן אַ טעות. עפֿנט YiDream און דערפֿרישט.'],
  ready: ['Chrome géré est désactivé sur le téléphone.', 'Managed Chrome is off on the phone.', 'Chrome מנוהל כבוי בטלפון.', 'פֿאַרוואַלטעטער Chrome איז אויסגעלאָשן אויפֿן טעלעפֿאָן.'],
  active: ['Android a confirmé l’enregistrement des règles Chrome.', 'Android confirmed its Chrome settings were applied.', 'הטלפון אישר את כללי Chrome.', 'דער טעלעפֿאָן האָט באַשטעטיקט די Chrome כּללים.'],
  pending: ['En attente de confirmation du téléphone.', 'Waiting for the phone to confirm.', 'בהמתנה לאישור הטלפון.', 'מען וואַרט אויף באַשטעטיקונג פֿונעם טעלעפֿאָן.'],
  appBlocked: ['Une règle de cet appareil bloque l’application Chrome. Ouvrez sa fiche pour vérifier les restrictions d’applications et de vidéos.', 'A device rule blocks the Chrome app. Open phone details to review app and video restrictions.', 'כלל במכשיר חוסם את אפליקציית Chrome. פתחו את פרטי הטלפון ובדקו את הגבלות האפליקציות והווידאו.', 'אַ כּלל אויפֿן טעלעפֿאָן פֿאַרשפּאַרט Chrome. עפֿנט די טעלעפֿאָן־פּרטים צו קאָנטראָלירן די אַפּ און ווידעאָ באַגרענעצונגען.'],
  hidden: ['Les sites web sont désactivés pour ce téléphone.', 'Websites are disabled for this phone.', 'האתרים מושבתים בטלפון הזה.', 'וועבזײַטן זענען פֿאַרשפּאַרט אויפֿן טעלעפֿאָן.'],
  device: ['Ouvrir la fiche du téléphone', 'Open phone details', 'פתיחת פרטי הטלפון', 'עפֿענען די טעלעפֿאָן־פּרטים'],
  rules: ['Règles pour ce téléphone', 'Rules for this phone', 'כללים לטלפון הזה', 'כּללים פֿאַר דעם טעלעפֿאָן'],
  domain: ['Adresse du site', 'Website address', 'כתובת האתר', 'אַדרעס פֿונעם וועבזײַט'],
  invalidSite: ['Saisissez un domaine ou une adresse HTTPS valide.', 'Enter a domain or a valid HTTPS address.', 'הזינו דומיין או כתובת HTTPS תקינה.', 'שרײַבט אַ דאָמיין אָדער אַ גילטיקע HTTPS אַדרעס.'],
  action: ['Accès au site', 'Site access', 'גישה לאתר', 'צוטריט צום וועבזײַט'],
  temporaryReader: ['Autoriser temporairement dans le lecteur YiDream', 'Allow temporarily in the YiDream reader', 'אישור זמני בקורא של YiDream', 'דערלויבן אויף אַ צײַט אינעם YiDream לייענער'],
  reader: ['Lecteur YiDream', 'YiDream reader', 'קורא YiDream', 'YiDream לייענער'],
  youtube: ['YouTube dans Chrome', 'YouTube in Chrome', 'YouTube ב-Chrome', 'YouTube אין Chrome'],
  empty: ['Aucune règle de site ajoutée.', 'No site rules added.', 'טרם נוספו כללים לאתרים.', 'קיין וועבזײַט־כּללים זענען נאָך נישט צוגעגעבן.'],
  saved: ['Règle enregistrée.', 'Rule saved.', 'הכלל נשמר.', 'דער כּלל איז געראַטעוועט.'],
  refreshFailed: ['La règle est enregistrée. Actualisez pour vérifier son état.', 'The rule is saved. Refresh to check its status.', 'הכלל נשמר. רעננו כדי לבדוק את מצבו.', 'דער כּלל איז געראַטעוועט. דערפֿרישט צו קאָנטראָלירן זײַן מצב.']
};

export function websiteText(language, key) {
  return labels[key]?.[Math.max(0, languages.indexOf(language))] || key;
}
