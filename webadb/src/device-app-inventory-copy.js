const languages = ['en', 'fr', 'he', 'yi'];
const text = {
  title: ['Phone applications', 'Applications du téléphone', 'אפליקציות בטלפון', 'אַפּס אויפֿן טעלעפֿאָן'],
  search: ['Search by name or package ID', 'Rechercher par nom ou identifiant', 'חיפוש לפי שם או מזהה חבילה', 'זוכן לויט נאָמען אָדער פּעקל־נאָמען'],
  filter: ['Applications to show', 'Applications à afficher', 'אפליקציות להצגה', 'אַפּס צו ווײַזן'],
  hidden: ['Hidden applications', 'Applications masquées', 'אפליקציות מוסתרות', 'באַהאַלטענע אַפּס'],
  all: ['All reported applications', 'Toutes les applications reçues', 'כל האפליקציות שדווחו', 'אַלע געמאלדענע אַפּס'],
  refresh: ['Refresh', 'Actualiser', 'רענון', 'דערפֿרישן'],
  loading: ['Loading the phone’s report…', 'Chargement du rapport du téléphone…', 'טוען את דיווח הטלפון…', 'מען לאָדט דעם טעלעפֿאָן־באַריכט…'],
  never: ['No application report received yet. Update YiDream and open it on the connected phone.', 'Aucun inventaire reçu pour le moment. Mettez YiDream à jour et ouvrez-le sur le téléphone connecté à Internet.', 'עדיין לא התקבל דיווח אפליקציות. עדכנו את YiDream ופתחו אותו בטלפון המחובר לאינטרנט.', 'נאָך נישט באַקומען קיין אַפּ־באַריכט. דערהײַנטיקט YiDream און עפֿנט זי אויפֿן טעלעפֿאָן מיט אינטערנעץ.'],
  error: ['Could not refresh the applications. The last received report is kept.', 'Impossible d’actualiser les applications. Le dernier rapport reçu est conservé.', 'לא ניתן לרענן את האפליקציות. הדיווח האחרון שהתקבל נשמר.', 'מען קען נישט דערפֿרישן די אַפּס. דער לעצטער באַקומען באַריכט בלײַבט.'],
  missing: ['Application reporting is not available yet. Refresh Suite and try again.', 'L’inventaire des applications n’est pas encore disponible. Actualisez Suite puis réessayez.', 'דיווח האפליקציות עדיין אינו זמין. רעננו את Suite ונסו שוב.', 'דער אַפּ־באַריכט איז נאָך נישט בנימצא. דערפֿרישט Suite און פּרובירט ווידער.'],
  lastReport: ['Last report', 'Dernier rapport', 'דיווח אחרון', 'לעצטער באַריכט'],
  received: ['applications in this report', 'applications dans ce rapport', 'אפליקציות בדיווח זה', 'אַפּס אין דעם באַריכט'],
  unknown: ['Visibility not confirmed', 'Visibilité non confirmée', 'מצב התצוגה לא אושר', 'זעעוודיקייט נישט באַשטעטיקט'],
  visible: ['Visible on the phone', 'Visible sur le téléphone', 'מוצגת בטלפון', 'זעעוודיק אויפֿן טעלעפֿאָן'],
  hiddenState: ['Hidden on the phone', 'Masquée sur le téléphone', 'מוסתרת בטלפון', 'באַהאַלטן אויפֿן טעלעפֿאָן'],
  protected: ['Protected Android component', 'Composant Android protégé', 'רכיב Android מוגן', 'באַשיצטער Android קאָמפּאָנענט'],
  disabled: ['Disabled in Android', 'Désactivée dans Android', 'מושבתת ב־Android', 'אויסגעשאַלט אין Android'],
  reactivate: ['Reactivate', 'Réactiver', 'הפעלה מחדש', 'ווידער אַקטיווירן'],
  videoRequired: ['A video exception is required first.', 'Une exception vidéo est nécessaire avant la réactivation.', 'נדרש תחילה חריג וידאו.', 'מען דאַרף ערשט אַ ווידעאָ־אויסנאַם.'],
  videoManage: ['Manage the video exception', 'Gérer l’exception vidéo', 'ניהול חריג הווידאו', 'פֿאַרוואַלטן דעם ווידעאָ־אויסנאַם'],
  policyLoading: ['Refresh the device rules before reactivating an app.', 'Actualisez les règles de l’appareil avant de réactiver une application.', 'רעננו את כללי המכשיר לפני הפעלה מחדש של אפליקציה.', 'דערפֿרישט די דיווייס־כּללים איידער איר אַקטיווירט אַן אַפּ.'],
  pending: ['Requested · waiting for the phone', 'Demandée · en attente du téléphone', 'נשלחה בקשה · ממתין לטלפון', 'געבעטן · וואַרט אויפֿן טעלעפֿאָן'],
  stillHidden: ['The phone still reports this app as hidden. Check its rules and protection status.', 'Le téléphone signale encore cette application comme masquée. Vérifiez ses règles et l’état de protection.', 'הטלפון עדיין מדווח שהאפליקציה מוסתרת. בדקו את הכללים ואת מצב ההגנה.', 'דער טעלעפֿאָן מעלדט די אַפּ נאָך אַלץ באַהאַלטן. קאָנטראָלירט אירע כּללים און דעם שוץ־צושטאַנד.'],
  confirmed: ['Reactivation confirmed by the phone', 'Réactivation confirmée par le téléphone', 'ההפעלה מחדש אושרה בטלפון', 'ווידער־אַקטיוויזירונג באַשטעטיקט דורכן טעלעפֿאָן'],
  truncated: ['This is a partial report. Only the first 500 applications can be displayed.', 'Ce rapport est partiel. Seules les 500 premières applications peuvent être affichées.', 'זהו דיווח חלקי. ניתן להציג רק את 500 האפליקציות הראשונות.', 'דאָס איז אַ טיילווײַזער באַריכט. מע קען ווײַזן נאָר די ערשטע 500 אַפּס.'],
  noMatches: ['No applications match this search and filter.', 'Aucune application ne correspond à cette recherche et à ce filtre.', 'אין אפליקציות התואמות לחיפוש ולסינון.', 'קיין אַפּס פּאַסן נישט צו דער זוכונג און דעם פֿילטער.'],
  requestFailed: ['Could not save the reactivation request. Try again.', 'Impossible d’enregistrer la demande de réactivation. Réessayez.', 'לא ניתן לשמור את בקשת ההפעלה מחדש. נסו שוב.', 'מען קען נישט ראַטעווען די בקשה צו אַקטיווירן ווידער. פּרובירט ווידער.'],
  pendingHint: ['A saved request is not confirmation. The phone must reconnect and report the new state.', 'Une demande enregistrée attend encore la confirmation du téléphone lors de sa prochaine synchronisation.', 'בקשה שנשמרה עדיין ממתינה לאישור הטלפון בסנכרון הבא.', 'אַ געראַטעוועטע בקשה וואַרט נאָך אויף דער באַשטעטיקונג פֿונעם טעלעפֿאָן בײַם קומענדיקן סינקראָניזירן.']
};

export function deviceAppsCopy(language, key) {
  const index = languages.indexOf(String(language || '').split('-')[0]);
  return text[key]?.[index < 0 ? 0 : index] || key;
}
