const languages = ['en', 'fr', 'he', 'yi'];
const copy = {
  title: ['Client for this device', 'Client de cet appareil', 'הלקוח של המכשיר', 'דער קליענט פֿונעם דיווייס'],
  none: ['No client assigned', 'Aucun client associé', 'לא שויך לקוח', 'קיין קליענט נישט צוגעטיילט'],
  existing: ['Assign an existing client', 'Associer un client existant', 'שיוך לקוח קיים', 'צוטיילן אַן עקזיסטירנדיקן קליענט'],
  create: ['Create a new client', 'Créer un nouveau client', 'יצירת לקוח חדש', 'שאַפֿן אַ נײַעם קליענט'],
  choose: ['Choose a client', 'Choisir un client', 'בחרו לקוח', 'קלײַבט אַ קליענט'],
  detach: ['No client · remove assignment', 'Aucun client · retirer l’association', 'ללא לקוח · ביטול השיוך', 'קיין קליענט · אָפּטיילן'],
  empty: ['No clients in this device’s account yet. Create one here.', 'Ce compte n’a pas encore de client. Créez-en un ici.', 'עדיין אין לקוחות בחשבון המכשיר. אפשר ליצור לקוח כאן.', 'דעם דיווייס־חשבון האָט נאָך נישט קיין קליענטן. שאַפֿט דאָ איינעם.'],
  name: ['Client name', 'Nom du client', 'שם הלקוח', 'נאָמען פֿונעם קליענט'],
  group: ['Group (optional)', 'Groupe (facultatif)', 'קבוצה (רשות)', 'גרופּע (נישט נייטיק)'],
  save: ['Save assignment', 'Enregistrer l’association', 'שמירת השיוך', 'ראַטעווען די צוטיילונג'],
  createSave: ['Create and assign', 'Créer et associer', 'יצירה ושיוך', 'שאַפֿן און צוטיילן'],
  saved: ['Client assignment saved.', 'Association du client enregistrée.', 'שיוך הלקוח נשמר.', 'די קליענט־צוטיילונג איז געראַטעוועט.'],
  created: ['Client created and assigned to this device.', 'Client créé et associé à cet appareil.', 'הלקוח נוצר ושויך למכשיר זה.', 'דער קליענט איז געשאַפֿן און צוגעטיילט צו דעם דיווייס.'],
  saving: ['Saving…', 'Enregistrement…', 'שומר…', 'מען ראַטעוועט…'],
  invalid: ['Enter a client name, up to 100 characters. The optional group also allows up to 100 characters.', 'Saisissez un nom de client de 100 caractères maximum. Le groupe facultatif accepte aussi 100 caractères maximum.', 'הזינו שם לקוח עד 100 תווים. גם הקבוצה, שאינה חובה, מוגבלת ל־100 תווים.', 'שרײַבט אַ קליענט־נאָמען ביז 100 צייכנס. די אָפּציאָנעלע גרופּע קען אויך האָבן ביז 100 צייכנס.'],
  unavailable: ['This device or client is no longer available to your account. Refresh the device record.', 'Cet appareil ou ce client n’est plus accessible à votre compte. Actualisez la fiche appareil.', 'המכשיר או הלקוח אינם זמינים עוד לחשבון שלכם. רעננו את רשומת המכשיר.', 'דער דיווייס אָדער קליענט איז מער נישט צוטריטלעך צו אײַער חשבון. דערפֿרישט די דיווייס־רשומה.'],
  conflict: ['This request has already changed. Refresh the device record before trying again.', 'Cette demande a déjà changé. Actualisez la fiche appareil avant de réessayer.', 'הבקשה כבר השתנתה. רעננו את רשומת המכשיר לפני ניסיון נוסף.', 'די בקשה האָט זיך שוין געביטן. דערפֿרישט די דיווייס־רשומה איידער איר פּרובירט ווידער.'],
  missing: ['Client creation is not available yet. Refresh Suite and try again.', 'La création de clients n’est pas encore disponible. Actualisez Suite puis réessayez.', 'יצירת לקוחות עדיין אינה זמינה. רעננו את Suite ונסו שוב.', 'קליענט־שאַפֿן איז נאָך נישט פֿאַראַן. דערפֿרישט Suite און פּרובירט ווידער.'],
  retry: ['Could not save the assignment. Your entries are kept; try again.', 'Impossible d’enregistrer l’association. Vos saisies sont conservées ; réessayez.', 'לא ניתן לשמור את השיוך. הפרטים שהזנתם נשמרו; נסו שוב.', 'מען קען נישט ראַטעווען די צוטיילונג. אײַערע איינטראָגן זענען געהיטן; פּרובירט ווידער.'],
  hint: ['Assigning a client saves the device record. It does not confirm the phone’s filter or sign in the app.', 'L’association enregistre le client dans la fiche appareil. Elle ne confirme pas le filtre et ne connecte pas le compte dans l’app.', 'שיוך לקוח נשמר ברשומת המכשיר. הוא אינו מאשר את הסינון בטלפון ואינו מחבר את החשבון באפליקציה.', 'די קליענט־צוטיילונג ווערט געראַטעוועט אין דער דיווייס־רשומה. זי באַשטעטיקט נישט דעם פֿילטער און פֿאַרבינדט נישט דעם חשבון אין דער אַפּ.']
};

export function deviceClientCopy(language, key) {
  const index = languages.indexOf(String(language || '').split('-')[0]);
  return copy[key]?.[index < 0 ? 0 : index] || key;
}
