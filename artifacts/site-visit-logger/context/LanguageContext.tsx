import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { messagesFor, setCurrentLanguage, type AreaMessages } from '@/i18n';

export type AppLanguage = 'rw' | 'en' | 'fr';

const LANGUAGE_KEY = '@fundi/language';

export const LANGUAGE_OPTIONS: { code: AppLanguage; shortLabel: string; label: string }[] = [
  { code: 'rw', shortLabel: 'RW', label: 'Kinyarwanda' },
  { code: 'en', shortLabel: 'EN', label: 'English' },
  { code: 'fr', shortLabel: 'FR', label: 'Français' },
];

type AppTranslations = {
  // Auth
  chooseLanguage: string;
  welcomeHeadline: string;
  welcomeSubline: string;
  register: string;
  alreadyHaveAccount: string;
  logIn: string;
  welcomeLegal: string;
  registerTitle: string;
  registerSubtitle: string;
  fullNamePlaceholder: string;
  agreePrefix: string;
  termsOfService: string;
  agreeMid1: string;
  privacyPolicy: string;
  agreeMid2: string;
  communityGuidelines: string;
  continue: string;
  createPinTitle: string;
  createPinSubtitle: string;
  confirmPinTitle: string;
  confirmPinSubtitle: string;
  createPinLabel: string;
  confirmPinLabel: string;
  pinsMismatch: string;
  loginPhoneTitle: string;
  loginPhoneSubtitle: string;
  noAccount: string;
  loginPinTitle: string;
  loginPinSubtitle: string;
  /** One-screen login: phone number and PIN together. */
  loginSubtitle: string;
  /** Register: the number already has an account. */
  phoneTaken: string;
  /** Register: shown while the number is being checked. */
  checkingPhone: string;
  forgotPin: string;

  // Navigation tabs
  tabHome: string;
  tabServices: string;
  tabWork: string;
  tabChats: string;
  tabActivity: string;
  tabJobs: string;
  tabProfile: string;

  // Header & ModeSlider
  goodMorning: string;
  goodAfternoon: string;
  goodEvening: string;
  slideToWork: string;
  slideToHire: string;

  // Search
  searchHomePlaceholder: string;
  searchServicesPlaceholder: string;
  searchJobsPlaceholder: string;
  findTechnician: string;
  trySearching: string;
  clearAll: string;

  // Emergency card
  emergencyKicker: string;
  emergencyTitle: string;
  emergencyText: string;

  // Home
  whatServiceDoYouNeed: string;
  seeAll: string;
  recentServices: string;
  viewAll: string;
  recentEmptyText: string;
  startGeneralRequest: string;
  noServiceMatchesThat: string;
  noServiceMatchesFilters: string;
  completed: string;

  // Services tab
  servicesEyebrow: string;
  servicesTitle: string;
  servicesSubtitle: string;
  yourWorkEyebrow: string;
  whatYouTakeOn: string;
  workServicesSubtitle: string;
  loadingServices: string;
  feePrefix: string;
  selectService: string;
  cantFindIt: string;
  tellUsWhatYouNeed: string;
  generalHelpText: string;
  startARequest: string;

  // Chats tab
  messagesEyebrow: string;
  chatsTitle: string;
  chatsSubtitleClient: string;
  chatsSubtitleWorker: string;
  liveUpdatesPaused: string;
  couldntLoadChats: string;
  tryAgain: string;
  noConversationsYet: string;
  noConversationsClient: string;
  noConversationsWorker: string;

  // Activity tab
  yourRequestsEyebrow: string;
  myServicesTitle: string;
  myJobsTitle: string;
  ongoingTab: string;
  historyTab: string;
  loadingYourServices: string;
  noOngoingServices: string;
  noOngoingServicesText: string;
  browseServices: string;
  noHistoryYet: string;
  noHistoryText: string;

  // Profile tab
  editProfile: string;
  verify: string;
  hiringMode: string;
  workingMode: string;
  activeBadge: string;
  hiringHint: string;
  activeJobSingular: string;
  activeJobsPlural: string;
  totalRequests: string;
  jobTakenSingular: string;
  jobsTakenPlural: string;
  earnedRwf: string;
  experience: string;
  appearanceSection: string;
  darkMode: string;
  lightMode: string;
  darkShort: string;
  lightShort: string;
  accountSection: string;
  savedLocations: string;
  notifications: string;
  payments: string;
  helpAndSupport: string;
  settings: string;
  sessionSection: string;
  logOut: string;
  deleteAccount: string;
  soon: string;
  sessionNote: string;
  legalFooter: string;

  // Settings screen
  yourTapFundiAccount: string;
  newRequestsSection: string;
  newRequestsHintWithPlaces: string;
  newRequestsHintEmpty: string;
  savePlaceFirst: string;
  addSavedLocation: string;
  appearanceHint: string;
  themeLight: string;
  themeLightHint: string;
  themeDark: string;
  themeDarkHint: string;
  themeSystem: string;
  themeSystemHint: string;
  languageSection: string;
  languageHint: string;
  phoneSection: string;
  vibration: string;
  vibrationHint: string;
  phoneNumber: string;
  memberSince: string;
  updateProfile: string;
  securitySection: string;
  changePin: string;
  forgotPinResetSms: string;
  aboutSection: string;
  appVersion: string;
};

const TRANSLATIONS: Record<AppLanguage, AppTranslations> = {
  en: {
    chooseLanguage: 'Choose language',
    welcomeHeadline: 'Get it done with TapFundi',
    welcomeSubline: 'Book trusted technicians, agree on the price, or earn from the skills you already have.',
    register: 'Register',
    alreadyHaveAccount: 'Already have an account?',
    logIn: 'Log in',
    welcomeLegal: "By continuing you agree to TapFundi's Terms & Privacy.",
    registerTitle: "Let's get started",
    registerSubtitle: 'Enter your full name and phone number',
    fullNamePlaceholder: 'Full name',
    agreePrefix: 'By continuing, you agree to the ',
    termsOfService: 'Terms of Service',
    agreeMid1: ', the ',
    privacyPolicy: 'Privacy Policy',
    agreeMid2: ' and the ',
    communityGuidelines: 'Community Guidelines',
    continue: 'Continue',
    createPinTitle: 'Create your PIN',
    createPinSubtitle: 'Set a 5-digit PIN to secure your TapFundi account.',
    confirmPinTitle: 'Confirm your PIN',
    confirmPinSubtitle: 'Re-enter your 5-digit PIN to confirm.',
    createPinLabel: 'Create a 5-digit PIN',
    confirmPinLabel: 'Confirm your 5-digit PIN',
    pinsMismatch: 'PINs do not match',
    loginPhoneTitle: 'Enter phone number',
    loginPhoneSubtitle: 'Enter your phone number to continue.',
    noAccount: 'No account?',
    loginPinTitle: 'Glad to see you again!',
    loginPinSubtitle: 'Enter your 5-digit PIN to access your account.',
    loginSubtitle: 'Enter your phone number and 5-digit PIN to sign in.',
    phoneTaken: 'This number already has an account. Log in instead.',
    checkingPhone: 'Checking your number…',
    forgotPin: 'Forgot PIN?',

    tabHome: 'Home',
    tabServices: 'Services',
    tabWork: 'Work',
    tabChats: 'Chats',
    tabActivity: 'Activity',
    tabJobs: 'Jobs',
    tabProfile: 'Profile',

    goodMorning: 'Good morning',
    goodAfternoon: 'Good afternoon',
    goodEvening: 'Good evening',
    slideToWork: 'Slide to work',
    slideToHire: 'Slide to hire',

    searchHomePlaceholder: 'What do you need fixed today?',
    searchServicesPlaceholder: 'Search services or problems',
    searchJobsPlaceholder: 'Search jobs near you',
    findTechnician: 'Find a technician',
    trySearching: 'Try searching',
    clearAll: 'Clear all',

    emergencyKicker: 'NEED HELP NOW?',
    emergencyTitle: 'Emergency service',
    emergencyText: 'Find an available technician near you.',

    whatServiceDoYouNeed: 'What service do you need?',
    seeAll: 'See all',
    recentServices: 'Recent services',
    viewAll: 'View all',
    recentEmptyText: 'Your completed repairs and invoices will be listed here.',
    startGeneralRequest: 'Start a general request',
    noServiceMatchesThat: 'No service matches that',
    noServiceMatchesFilters: 'No service matches these filters',
    completed: 'Completed',

    servicesEyebrow: 'TapFundi services',
    servicesTitle: 'What can we fix?',
    servicesSubtitle: 'Choose a service and tell us what is going on. We will match you with the right technician.',
    yourWorkEyebrow: 'Your work',
    whatYouTakeOn: 'What you take on',
    workServicesSubtitle: 'Set the work you want and TapFundi only sends jobs that fit.',
    loadingServices: 'Loading services...',
    feePrefix: 'Fee',
    selectService: 'Select',
    cantFindIt: "CAN'T FIND IT?",
    tellUsWhatYouNeed: 'Tell us what you need',
    generalHelpText: 'Our general maintenance specialists can help diagnose unusual problems.',
    startARequest: 'Start a request',

    messagesEyebrow: 'Messages',
    chatsTitle: 'Chats',
    chatsSubtitleClient: 'Message your assigned technician and settle the repair price.',
    chatsSubtitleWorker: 'Coordinate with clients on your assigned jobs and settle pricing.',
    liveUpdatesPaused: 'Live updates paused. Reconnecting…',
    couldntLoadChats: "Couldn't load your chats",
    tryAgain: 'Try again',
    noConversationsYet: 'No conversations yet',
    noConversationsClient: 'Once you send a request to a technician, your conversation with them shows up here.',
    noConversationsWorker: 'When a client sends you a request, it arrives here. Stay online to receive requests.',

    yourRequestsEyebrow: 'Your requests',
    myServicesTitle: 'My services',
    myJobsTitle: 'My jobs',
    ongoingTab: 'Ongoing',
    historyTab: 'History',
    loadingYourServices: 'Loading your services…',
    noOngoingServices: 'No ongoing services',
    noOngoingServicesText: 'Requests you send appear here until the job is done.',
    browseServices: 'Browse services',
    noHistoryYet: 'No history yet',
    noHistoryText: 'Completed and cancelled services are kept here.',

    editProfile: 'Edit profile',
    verify: 'Verify',
    hiringMode: 'Hiring',
    workingMode: 'Working',
    activeBadge: 'Active',
    hiringHint: 'Find and hire a technician',
    activeJobSingular: 'Active job',
    activeJobsPlural: 'Active jobs',
    totalRequests: 'Total requests',
    jobTakenSingular: 'Job taken',
    jobsTakenPlural: 'Jobs taken',
    earnedRwf: 'Earned (RWF)',
    experience: 'Experience',
    appearanceSection: 'Appearance',
    darkMode: 'Dark mode',
    lightMode: 'Light mode',
    darkShort: 'Dark',
    lightShort: 'Light',
    accountSection: 'Account',
    savedLocations: 'Saved locations',
    notifications: 'Notifications',
    payments: 'Payments',
    helpAndSupport: 'Help & support',
    settings: 'Settings',
    sessionSection: 'Session',
    logOut: 'Log out',
    deleteAccount: 'Delete account',
    soon: 'Soon',
    sessionNote: 'Logging out keeps your account and jobs on this device. Deleting removes both for good.',
    legalFooter: 'TapFundi · Terms & Privacy',

    yourTapFundiAccount: 'Your TapFundi account',
    newRequestsSection: 'New requests',
    newRequestsHintWithPlaces: 'Tap the place new requests should start with. Tap it again to turn it off. You can still change the address on each request.',
    newRequestsHintEmpty: 'The address a new request starts with. You can still change it on each request.',
    savePlaceFirst: 'Save a place first, then choose it here.',
    addSavedLocation: 'Add a saved location',
    appearanceHint: 'Choose how TapFundi looks on your device.',
    themeLight: 'Light',
    themeLightHint: 'Bright and clear for daytime use',
    themeDark: 'Dark',
    themeDarkHint: 'Easy on the eyes in low light',
    themeSystem: 'System default',
    themeSystemHint: 'Matches your device settings',
    languageSection: 'Language',
    languageHint: 'Choose the language you prefer for TapFundi.',
    phoneSection: 'Phone',
    vibration: 'Vibration',
    vibrationHint: 'Short vibrations when you slide, enter a code or finish a step.',
    phoneNumber: 'Phone number',
    memberSince: 'Member since',
    updateProfile: 'Update profile',
    securitySection: 'Security',
    changePin: 'Change PIN',
    forgotPinResetSms: 'Forgot PIN? Reset by SMS',
    aboutSection: 'About',
    appVersion: 'App version',
  },
  rw: {
    chooseLanguage: 'Hitamo ururimi',
    welcomeHeadline: 'Bikore neza na TapFundi',
    welcomeSubline: 'Saba abatekinisiye bizewe, mwumvikane igiciro, cyangwa ukore amafaranga mu bumenyi ufite.',
    register: 'Iyandikishe',
    alreadyHaveAccount: 'Usanzwe ufite konti?',
    logIn: 'Injira',
    welcomeLegal: 'Gukomeza bivuze ko wemera Amategeko n’Ibanga bya TapFundi.',
    registerTitle: 'Reka dutangire',
    registerSubtitle: 'Andika amazina yawe yose na nimero ya telefoni',
    fullNamePlaceholder: 'Amazina yose',
    agreePrefix: 'Nukomeza, uba wemeye ',
    termsOfService: 'Amategeko y’imikoreshereze',
    agreeMid1: ', ',
    privacyPolicy: 'Politiki y’ibanga',
    agreeMid2: ' hamwe n’',
    communityGuidelines: 'Amabwiriza y’umuryango',
    continue: 'Komeza',
    createPinTitle: 'Shiraho PIN yawe',
    createPinSubtitle: 'Hitamo imibare 5 y’ibanga yo kurinda konti yawe ya TapFundi.',
    confirmPinTitle: 'Emeza PIN yawe',
    confirmPinSubtitle: 'Ongera wandike PIN yawe y’imibare 5 kugira ngo uyemeze.',
    createPinLabel: 'Andika PIN y’imibare 5',
    confirmPinLabel: 'Emeza PIN y’imibare 5',
    pinsMismatch: 'PIN zombi ntizihura',
    loginPhoneTitle: 'Andika nimero ya telefoni',
    loginPhoneSubtitle: 'Andika nimero ya telefoni yawe kugira ngo ukomeze.',
    noAccount: 'Nta konti ufite?',
    loginPinTitle: 'Nishimiye kongera kukubona!',
    loginPinSubtitle: 'Andika PIN yawe y’imibare 5 kugira ngo winjire muri konti.',
    loginSubtitle: 'Andika nimero ya telefoni na PIN yawe y’imibare 5 kugira ngo winjire.',
    phoneTaken: 'Iyi nimero isanzwe ifite konti. Injira aho kwiyandikisha.',
    checkingPhone: 'Turimo kugenzura nimero yawe…',
    forgotPin: 'Wibagiwe PIN?',

    tabHome: 'Ahabanza',
    tabServices: 'Serivisi',
    tabWork: 'Akazi',
    tabChats: 'Ubutumwa',
    tabActivity: 'Ibikorwa',
    tabJobs: 'Imirimo',
    tabProfile: 'Konti',

    goodMorning: 'Mwaramutse',
    goodAfternoon: 'Mwiriwe',
    goodEvening: 'Mwiriwe neza',
    slideToWork: 'Nyereza ukore',
    slideToHire: 'Nyereza usabe',

    searchHomePlaceholder: 'Ni iki ukeneye ko tugukorera uyu munsi?',
    searchServicesPlaceholder: 'Shakisha serivisi cyangwa ikibazo',
    searchJobsPlaceholder: 'Shakisha akazi hafi yawe',
    findTechnician: 'Shaka umutekinisiye',
    trySearching: 'Gerageza gushakisha',
    clearAll: 'Siba byose',

    emergencyKicker: 'UKENEYE UBUFASHA VUBA?',
    emergencyTitle: 'Serivisi y’ubutabazi',
    emergencyText: 'Shaka umutekinisiye uboneka hafi yawe.',

    whatServiceDoYouNeed: 'Ni iyihe serivisi ukeneye?',
    seeAll: 'Reba zose',
    recentServices: 'Serivisi ziheruka',
    viewAll: 'Reba byose',
    recentEmptyText: 'Imirimo yarangiye n’inyemezabwishyu zawe bizagaragara hano.',
    startGeneralRequest: 'Tangira ubusabe rusange',
    noServiceMatchesThat: 'Nta serivisi ihura n’ibyo wanditse',
    noServiceMatchesFilters: 'Nta serivisi ihura n’ibyatoranyijwe',
    completed: 'Byarangiye',

    servicesEyebrow: 'Serivisi za TapFundi',
    servicesTitle: 'Twagufasha iki?',
    servicesSubtitle: 'Hitamo serivisi utubwire ikibazo ufite. Tuzaguhuza n’umutekinisiye ubishoboye.',
    yourWorkEyebrow: 'Akazi kawe',
    whatYouTakeOn: 'Imirimo ukora',
    workServicesSubtitle: 'Hitamo imirimo ukora kugira ngo TapFundi iguhereze ikubereye gusa.',
    loadingServices: 'Serivisi ziri gutegurwa...',
    feePrefix: 'Ikiguzi',
    selectService: 'Hitamo',
    cantFindIt: 'NTUBIBONA HANO?',
    tellUsWhatYouNeed: 'Tubwire icyo ukeneye',
    generalHelpText: 'Abahanga bacu mu gusana bashobora kugufasha gusuzuma ibibazo bidasanzwe.',
    startARequest: 'Tangira ubusabe',

    messagesEyebrow: 'Ubutumwa',
    chatsTitle: 'Ibiganiriro',
    chatsSubtitleClient: 'Vugana n’umutekinisiye wawe mwumvikane igiciro cyo gusana.',
    chatsSubtitleWorker: 'Vugana n’abakiliya ku mirimo wahawe mwumvikane igiciro.',
    liveUpdatesPaused: 'Amakuru ako kanya ahagaze. Birimo kongera guhuzwa…',
    couldntLoadChats: 'Ntibishobotse gufungura ubutumwa',
    tryAgain: 'Ongera ugerageze',
    noConversationsYet: 'Nta biganiro biraboneka',
    noConversationsClient: 'Nukohereza ubusabe ku mutekinisiye, ikiganiro cyanyu kizahita kigaragara hano.',
    noConversationsWorker: 'Umukiliya nakohereza ubusabe, buzagaragara hano. Gumaho uboneke ku murongo.',

    yourRequestsEyebrow: 'Ubusabe bwawe',
    myServicesTitle: 'Serivisi zanjye',
    myJobsTitle: 'Imirimo yanjye',
    ongoingTab: 'Biri gukorwa',
    historyTab: 'Amateka',
    loadingYourServices: 'Serivisi zawe ziri gufungurwa…',
    noOngoingServices: 'Nta serivisi ziri gukorwa',
    noOngoingServicesText: 'Ubusabe wohereje bugaragara hano kugeza akazi karangiye.',
    browseServices: 'Reba serivisi',
    noHistoryYet: 'Nta mateka aratangira',
    noHistoryText: 'Serivisi zarangiye n’izahagaritswe zibikwa hano.',

    editProfile: 'Hindura umwirondoro',
    verify: 'Emeza',
    hiringMode: 'Gusaba serivisi',
    workingMode: 'Gukora akazi',
    activeBadge: 'Bikora',
    hiringHint: 'Shaka kandi uhe akazi umutekinisiye',
    activeJobSingular: 'Akazi gahari',
    activeJobsPlural: 'Imirimo ihari',
    totalRequests: 'Ubusabe bwose',
    jobTakenSingular: 'Akazi wafashe',
    jobsTakenPlural: 'Imirimo wafashe',
    earnedRwf: 'Winjije (RWF)',
    experience: 'Uburambe',
    appearanceSection: 'Imigaragarire',
    darkMode: 'Uburyo bwijimye',
    lightMode: 'Uburyo bwera',
    darkShort: 'Bwijimye',
    lightShort: 'Bwera',
    accountSection: 'Konti',
    savedLocations: 'Ahantu wabitswe',
    notifications: 'Imenyesha',
    payments: 'Ubwishyu',
    helpAndSupport: 'Ubufasha',
    settings: 'Igenamiterere',
    sessionSection: 'Kwinjira',
    logOut: 'Sohoka',
    deleteAccount: 'Siba konti',
    soon: 'Vuba',
    sessionNote: 'Gusohoka bibika konti n’imirimo yawe kuri iyi telefoni. Gusiba konti bibikuraho burundu.',
    legalFooter: 'TapFundi · Amategeko n’Ibanga',

    yourTapFundiAccount: 'Konti yawe ya TapFundi',
    newRequestsSection: 'Ubusabe bushya',
    newRequestsHintWithPlaces: 'Kanda aho ubusabe bushya buzajya butangirira. Wongere ukande kugira ngo ubivaneho.',
    newRequestsHintEmpty: 'Aderesi ubusabe bushya butangiriraho. Ushobora kuyihindura kuri buri busabe.',
    savePlaceFirst: 'Banza ubike ahantu, ubone kuhahitamo hano.',
    addSavedLocation: 'Ongeraho ahantu',
    appearanceHint: 'Hitamo uko TapFundi igaragara kuri telefoni yawe.',
    themeLight: 'Urumuri',
    themeLightHint: 'Garagara neza ku manywa',
    themeDark: 'Umwijima',
    themeDarkHint: 'Biruhura amaso mu mwijima',
    themeSystem: 'Ibya telefoni',
    themeSystemHint: 'Bikurikiza igenamiterere rya telefoni yawe',
    languageSection: 'Ururimi',
    languageHint: 'Hitamo ururimi wifuza gukoresha muri TapFundi.',
    phoneSection: 'Telefoni',
    vibration: 'Kunyeganyega',
    vibrationHint: 'Kunyeganyega guto igihe unyereje cyangwa winjije imibare.',
    phoneNumber: 'Nimero ya telefoni',
    memberSince: 'Umunyamuryango kuva',
    updateProfile: 'Vugurura umwirondoro',
    securitySection: 'Umutekano',
    changePin: 'Hindura PIN',
    forgotPinResetSms: 'Wibagiwe PIN? Yisubize ukoresheje SMS',
    aboutSection: 'Ibyerekeye',
    appVersion: 'Verisiyo ya porogaramu',
  },
  fr: {
    chooseLanguage: 'Choisir la langue',
    welcomeHeadline: 'Faites-le avec TapFundi',
    welcomeSubline: 'Réservez des techniciens de confiance, convenez du prix ou gagnez grâce à vos compétences.',
    register: "S'inscrire",
    alreadyHaveAccount: 'Vous avez déjà un compte ?',
    logIn: 'Se connecter',
    welcomeLegal: "En continuant, vous acceptez les Conditions et la Confidentialité de TapFundi.",
    registerTitle: 'Commençons',
    registerSubtitle: 'Entrez votre nom complet et votre numéro de téléphone',
    fullNamePlaceholder: 'Nom complet',
    agreePrefix: 'En continuant, vous acceptez les ',
    termsOfService: "Conditions d'utilisation",
    agreeMid1: ', la ',
    privacyPolicy: 'Politique de confidentialité',
    agreeMid2: ' et les ',
    communityGuidelines: 'Règles de la communauté',
    continue: 'Continuer',
    createPinTitle: 'Créez votre code PIN',
    createPinSubtitle: 'Définissez un code PIN à 5 chiffres pour sécuriser votre compte TapFundi.',
    confirmPinTitle: 'Confirmez votre code PIN',
    confirmPinSubtitle: 'Saisissez à nouveau votre code PIN à 5 chiffres pour confirmer.',
    createPinLabel: 'Créer un code PIN à 5 chiffres',
    confirmPinLabel: 'Confirmer votre code PIN à 5 chiffres',
    pinsMismatch: 'Les codes PIN ne correspondent pas',
    loginPhoneTitle: 'Numéro de téléphone',
    loginPhoneSubtitle: 'Entrez votre numéro de téléphone pour continuer.',
    noAccount: 'Pas de compte ?',
    loginPinTitle: 'Ravi de vous revoir !',
    loginPinSubtitle: 'Entrez votre code PIN à 5 chiffres pour accéder à votre compte.',
    loginSubtitle: 'Entrez votre numéro de téléphone et votre code PIN à 5 chiffres pour vous connecter.',
    phoneTaken: 'Ce numéro a déjà un compte. Connectez-vous plutôt.',
    checkingPhone: 'Vérification de votre numéro…',
    forgotPin: 'Code PIN oublié ?',

    tabHome: 'Accueil',
    tabServices: 'Services',
    tabWork: 'Travail',
    tabChats: 'Messages',
    tabActivity: 'Activité',
    tabJobs: 'Missions',
    tabProfile: 'Profil',

    goodMorning: 'Bonjour',
    goodAfternoon: 'Bon après-midi',
    goodEvening: 'Bonsoir',
    slideToWork: 'Glisser pour travailler',
    slideToHire: 'Glisser pour embaucher',

    searchHomePlaceholder: "De quoi avez-vous besoin aujourd'hui ?",
    searchServicesPlaceholder: 'Rechercher un service ou un problème',
    searchJobsPlaceholder: 'Rechercher des missions près de vous',
    findTechnician: 'Trouver un technicien',
    trySearching: 'Essayez de rechercher',
    clearAll: 'Tout effacer',

    emergencyKicker: "BESOIN D'AIDE MAINTENANT ?",
    emergencyTitle: "Service d'urgence",
    emergencyText: 'Trouvez un technicien disponible près de chez vous.',

    whatServiceDoYouNeed: 'De quel service avez-vous besoin ?',
    seeAll: 'Tout voir',
    recentServices: 'Services récents',
    viewAll: 'Tout voir',
    recentEmptyText: 'Vos réparations terminées et factures apparaîtront ici.',
    startGeneralRequest: 'Créer une demande générale',
    noServiceMatchesThat: 'Aucun service correspondant',
    noServiceMatchesFilters: 'Aucun service ne correspond à ces filtres',
    completed: 'Terminé',

    servicesEyebrow: 'Services TapFundi',
    servicesTitle: 'Que pouvons-nous réparer ?',
    servicesSubtitle: 'Choisissez un service et décrivez le problème. Nous vous mettrons en relation avec le bon technicien.',
    yourWorkEyebrow: 'Votre travail',
    whatYouTakeOn: 'Vos prestations',
    workServicesSubtitle: 'Définissez vos métiers pour ne recevoir que des missions adaptées.',
    loadingServices: 'Chargement des services...',
    feePrefix: 'Frais',
    selectService: 'Choisir',
    cantFindIt: 'INTROUVABLE ?',
    tellUsWhatYouNeed: 'Dites-nous ce dont vous avez besoin',
    generalHelpText: 'Nos spécialistes en maintenance générale peuvent diagnostiquer les problèmes inhabituels.',
    startARequest: 'Faire une demande',

    messagesEyebrow: 'Messages',
    chatsTitle: 'Discussions',
    chatsSubtitleClient: 'Discutez avec votre technicien et convenez du prix de réparation.',
    chatsSubtitleWorker: 'Coordonnez-vous avec vos clients et convenez du tarif.',
    liveUpdatesPaused: 'Mises à jour en pause. Reconnexion…',
    couldntLoadChats: 'Impossible de charger vos discussions',
    tryAgain: 'Réessayer',
    noConversationsYet: 'Aucune conversation',
    noConversationsClient: 'Dès que vous envoyez une demande, votre discussion avec le technicien apparaît ici.',
    noConversationsWorker: "Lorsqu'un client vous envoie une demande, elle apparaît ici. Restez en ligne.",

    yourRequestsEyebrow: 'Vos demandes',
    myServicesTitle: 'Mes services',
    myJobsTitle: 'Mes missions',
    ongoingTab: 'En cours',
    historyTab: 'Historique',
    loadingYourServices: 'Chargement de vos services…',
    noOngoingServices: 'Aucun service en cours',
    noOngoingServicesText: "Les demandes envoyées s'affichent ici jusqu'à la fin de l'intervention.",
    browseServices: 'Parcourir les services',
    noHistoryYet: "Pas encore d'historique",
    noHistoryText: 'Les services terminés ou annulés sont conservés ici.',

    editProfile: 'Modifier le profil',
    verify: 'Vérifier',
    hiringMode: 'Client',
    workingMode: 'Technicien',
    activeBadge: 'Actif',
    hiringHint: 'Trouver et réserver un technicien',
    activeJobSingular: 'Mission active',
    activeJobsPlural: 'Missions actives',
    totalRequests: 'Total demandes',
    jobTakenSingular: 'Mission prise',
    jobsTakenPlural: 'Missions prises',
    earnedRwf: 'Gagné (RWF)',
    experience: 'Expérience',
    appearanceSection: 'Apparence',
    darkMode: 'Mode sombre',
    lightMode: 'Mode clair',
    darkShort: 'Sombre',
    lightShort: 'Clair',
    accountSection: 'Compte',
    savedLocations: 'Adresses enregistrées',
    notifications: 'Notifications',
    payments: 'Paiements',
    helpAndSupport: 'Aide & support',
    settings: 'Paramètres',
    sessionSection: 'Session',
    logOut: 'Se déconnecter',
    deleteAccount: 'Supprimer le compte',
    soon: 'Bientôt',
    sessionNote: 'La déconnexion conserve votre compte sur cet appareil. La suppression efface tout définitivement.',
    legalFooter: 'TapFundi · Conditions & Confidentialité',

    yourTapFundiAccount: 'Votre compte TapFundi',
    newRequestsSection: 'Nouvelles demandes',
    newRequestsHintWithPlaces: 'Touchez le lieu par défaut pour vos nouvelles demandes. Touchez à nouveau pour le désactiver.',
    newRequestsHintEmpty: "L'adresse utilisée par défaut pour une nouvelle demande.",
    savePlaceFirst: "Enregistrez d'abord une adresse, puis sélectionnez-la ici.",
    addSavedLocation: 'Ajouter une adresse',
    appearanceHint: "Choisissez l'apparence de TapFundi sur votre appareil.",
    themeLight: 'Clair',
    themeLightHint: 'Lumineux et net pour la journée',
    themeDark: 'Sombre',
    themeDarkHint: 'Reposant pour les yeux en faible lumière',
    themeSystem: 'Système',
    themeSystemHint: 'Suit les réglages de votre appareil',
    languageSection: 'Langue',
    languageHint: 'Choisissez votre langue préférée pour TapFundi.',
    phoneSection: 'Téléphone',
    vibration: 'Vibrations',
    vibrationHint: 'Courtes vibrations lors des glissements ou validations.',
    phoneNumber: 'Numéro de téléphone',
    memberSince: 'Membre depuis',
    updateProfile: 'Mettre à jour le profil',
    securitySection: 'Sécurité',
    changePin: 'Changer le code PIN',
    forgotPinResetSms: 'PIN oublié ? Réinitialiser par SMS',
    aboutSection: 'À propos',
    appVersion: "Version de l'application",
  },
};

/** The original shared texts (t.logIn, ...) plus one group per app area (t.chat.send, ...); see i18n/index.ts. */
export type Translations = AppTranslations & AreaMessages;

function translationsFor(language: AppLanguage): Translations {
  return { ...TRANSLATIONS[language], ...messagesFor(language) };
}

type LanguageContextValue = {
  language: AppLanguage;
  setLanguage: (lang: AppLanguage) => void;
  t: Translations;
  shortLabel: string;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<AppLanguage>('en');

  useEffect(() => {
    AsyncStorage.getItem(LANGUAGE_KEY)
      .then((stored) => {
        if (stored === 'rw' || stored === 'en' || stored === 'fr') {
          setLanguageState(stored);
        }
      })
      .catch(() => undefined);
  }, []);

  // Code outside components (error messages, API helpers) reads the language from i18n/index.ts.
  setCurrentLanguage(language);

  const setLanguage = (next: AppLanguage) => {
    setCurrentLanguage(next);
    setLanguageState(next);
    AsyncStorage.setItem(LANGUAGE_KEY, next).catch(() => undefined);
  };

  const value = useMemo<LanguageContextValue>(() => {
    const option = LANGUAGE_OPTIONS.find((item) => item.code === language) ?? LANGUAGE_OPTIONS[1];
    return {
      language,
      setLanguage,
      t: translationsFor(language),
      shortLabel: option.shortLabel,
    };
  }, [language]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    return {
      language: 'en',
      setLanguage: () => undefined,
      t: translationsFor('en'),
      shortLabel: 'EN',
    };
  }
  return ctx;
}
