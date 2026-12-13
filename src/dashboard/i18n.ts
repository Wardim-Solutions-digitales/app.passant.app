/** Interface strings. English is the reference; French must have every key. */

const en = {
  loading: 'Loading…',
  error: 'Something went wrong. Please try again.',
  email: 'Email',
  password: 'Password',
  passwordHint: 'At least 10 characters.',
  signIn: 'Sign in',
  signInIntro: 'See the visits to your site and what they bring in.',
  claim: 'Count who passes by. And who walks in.',
  facts: ['No cookie set on your visitors', 'No IP address kept', 'Your own events: quotes, calls, sign-ups'],
  openSource: 'Free software, AGPL-3.0 licence',
  sourceCode: 'Source code',
  signOut: 'Sign out',
  theme: 'Theme',
  theme_system: 'System',
  theme_light: 'Light',
  theme_dark: 'Dark',
  invalidLogin: 'Wrong email or password.',
  tooManyAttempts: 'Too many attempts. Try again in 15 minutes.',

  setupTitle: 'Set up Passant',
  setupIntro: 'Create the owner account and add your first site.',
  domain: 'Site domain',
  domainHint: 'For example: example.com',
  timezone: 'Time zone of the site',
  timezoneHint: 'Days and hours in reports follow this time zone.',
  createAccount: 'Create account',
  invalid_email: 'Enter a valid email address.',
  invalid_password: 'The password must be at least 10 characters long.',
  invalid_domain: 'Enter a domain such as example.com, without https:// or a path.',
  invalid_timezone: 'Choose a time zone from the list.',
  invalid_already_set_up: 'This instance is already set up. Sign in instead.',
  invalid_domain_taken: 'This domain is already followed on this instance.',
  invalid_forbidden: 'Only an owner can add a site.',

  site: 'Site',
  allSites: 'All sites',
  addSite: 'Add a site',
  add: 'Add',
  noneYet: 'None yet',

  sections: 'Sections of the site',
  tab_overview: 'Overview',
  tab_pages: 'Pages',
  tab_sources: 'Sources',
  tab_geo: 'Geography',
  tab_tech: 'Tech',
  tab_events: 'Events',
  tab_settings: 'Settings',
  seeAll: 'See all',
  share: 'Share',
  shareNote: 'Share of the visitors of the period',
  conversion: 'Conversion',
  conversionNote: 'Times it happened, divided by the visits of the period',
  firstRows: 'The first 100 values.',
  seeScript: 'See the script',
  eventsTitle: 'Count an action',
  ignoreTitle: 'Leave your own visits out',
  ignoreIntro: 'Run this line once in the console of your browser, on your site. The script only reads this flag; it writes nothing.',
  siteDetails: 'This site',
  globeNote: 'Each point marks a country your visitors come from.',
  findSite: 'Find a site…',
  goToSite: 'Go to a site',
  noSiteFound: 'No site matches.',

  period: 'Period',
  today: 'Today',
  '7d': '7 days',
  '30d': '30 days',
  last_month: 'Last month',
  '90d': '90 days',
  '12m': '12 months',
  perMonth: 'per month',
  wasZero: '0 before',
  vsBefore: (n: string) => `against ${n} in the period before`,
  comparedWith: (range: string) => `compared with ${range}`,
  noComparison: 'the history is too short to compare',
  live: (n: number) => (n === 1 ? '1 visitor right now' : `${n} visitors right now`),

  visitors: 'Visitors',
  visits: 'Visits',
  pageviews: 'Pageviews',
  viewsPerVisit: 'Pages per visit',
  bounceRate: 'Bounce rate',
  visitDuration: 'Average visit',
  visitorsNote: 'Counted once per day. Someone who comes back on another day is counted again.',
  chartTitle: 'Visitors',
  perHour: 'per hour',
  perDay: 'per day',
  chartHelp: 'Use the left and right arrow keys to read each bar.',
  count: 'Count',

  page: 'Pages',
  entry: 'Entry pages',
  exit: 'Exit pages',
  referrer: 'Sources',
  utm_source: 'UTM source',
  utm_medium: 'UTM medium',
  utm_campaign: 'UTM campaign',
  country: 'Countries',
  browser: 'Browsers',
  os: 'Systems',
  device: 'Devices',
  event: 'Events',
  direct: 'Direct / none',
  noData: 'Nothing yet for this period.',
  eventsHint: 'Count what this site is there for: a quote request, a call, a sign-up. Add this line where it happens:',
  eventsExample: 'quote',

  installTitle: 'Install the tracking script',
  installIntro: 'Paste this line just before </head> on every page of',
  installWaiting: 'No visit recorded yet. Once the script is in place, visits show up here within a minute.',
  copy: 'Copy',
  copied: 'Copied',
};

type Strings = typeof en;

const fr: Strings = {
  loading: 'Chargement…',
  error: "Une erreur s'est produite. Réessayez.",
  email: 'E-mail',
  password: 'Mot de passe',
  passwordHint: 'Au moins 10 caractères.',
  signIn: 'Se connecter',
  signInIntro: "Consultez les visites de votre site et ce qu'elles rapportent.",
  claim: 'Comptez les passants. Et ceux qui poussent la porte.',
  facts: ['Aucun cookie déposé chez vos visiteurs', 'Aucune adresse IP conservée', 'Vos événements : devis, appels, inscriptions'],
  openSource: 'Logiciel libre, licence AGPL-3.0',
  sourceCode: 'Code source',
  signOut: 'Se déconnecter',
  theme: 'Thème',
  theme_system: 'Système',
  theme_light: 'Clair',
  theme_dark: 'Sombre',
  invalidLogin: 'E-mail ou mot de passe incorrect.',
  tooManyAttempts: 'Trop de tentatives. Réessayez dans 15 minutes.',

  setupTitle: 'Configurer Passant',
  setupIntro: 'Créez le compte propriétaire et ajoutez votre premier site.',
  domain: 'Domaine du site',
  domainHint: 'Par exemple : exemple.be',
  timezone: 'Fuseau horaire du site',
  timezoneHint: 'Les jours et les heures des rapports suivent ce fuseau.',
  createAccount: 'Créer le compte',
  invalid_email: 'Saisissez une adresse e-mail valide.',
  invalid_password: 'Le mot de passe doit compter au moins 10 caractères.',
  invalid_domain: 'Saisissez un domaine comme exemple.be, sans https:// ni chemin.',
  invalid_timezone: 'Choisissez un fuseau horaire dans la liste.',
  invalid_already_set_up: 'Cette instance est déjà configurée. Connectez-vous.',
  invalid_domain_taken: 'Ce domaine est déjà suivi sur cette instance.',
  invalid_forbidden: 'Seul un propriétaire peut ajouter un site.',

  site: 'Site',
  allSites: 'Tous les sites',
  addSite: 'Ajouter un site',
  add: 'Ajouter',
  noneYet: "Aucun pour l'instant",

  sections: 'Rubriques du site',
  tab_overview: "Vue d'ensemble",
  tab_pages: 'Pages',
  tab_sources: 'Sources',
  tab_geo: 'Géographie',
  tab_tech: 'Technique',
  tab_events: 'Événements',
  tab_settings: 'Réglages',
  seeAll: 'Tout voir',
  share: 'Part',
  shareNote: 'Part des visiteurs de la période',
  conversion: 'Conversion',
  conversionNote: 'Nombre de fois, divisé par les visites de la période',
  firstRows: 'Les 100 premières valeurs.',
  seeScript: 'Voir le script',
  eventsTitle: 'Compter une action',
  ignoreTitle: 'Exclure vos propres visites',
  ignoreIntro: "Exécutez cette ligne une fois dans la console de votre navigateur, sur votre site. Le script ne fait que lire ce marqueur ; il n'écrit rien.",
  siteDetails: 'Ce site',
  globeNote: "Chaque point marque un pays d'où viennent vos visiteurs.",
  findSite: 'Rechercher un site…',
  goToSite: 'Aller à un site',
  noSiteFound: 'Aucun site ne correspond.',

  period: 'Période',
  today: "Aujourd'hui",
  '7d': '7 jours',
  '30d': '30 jours',
  last_month: 'Mois dernier',
  '90d': '90 jours',
  '12m': '12 mois',
  perMonth: 'par mois',
  wasZero: '0 avant',
  vsBefore: (n: string) => `contre ${n} sur la période précédente`,
  comparedWith: (range: string) => `comparé à la période du ${range}`,
  noComparison: "l'historique est trop court pour comparer",
  live: (n: number) => (n <= 1 ? `${n} visiteur en ce moment` : `${n} visiteurs en ce moment`),

  visitors: 'Visiteurs',
  visits: 'Visites',
  pageviews: 'Pages vues',
  viewsPerVisit: 'Pages par visite',
  bounceRate: 'Taux de rebond',
  visitDuration: 'Durée moyenne',
  visitorsNote: "Comptés une fois par jour. Une personne qui revient un autre jour est comptée à nouveau.",
  chartTitle: 'Visiteurs',
  perHour: 'par heure',
  perDay: 'par jour',
  chartHelp: 'Utilisez les flèches gauche et droite pour lire chaque barre.',
  count: 'Nombre',

  page: 'Pages',
  entry: "Pages d'entrée",
  exit: 'Pages de sortie',
  referrer: 'Sources',
  utm_source: 'Source UTM',
  utm_medium: 'Support UTM',
  utm_campaign: 'Campagne UTM',
  country: 'Pays',
  browser: 'Navigateurs',
  os: 'Systèmes',
  device: 'Appareils',
  event: 'Événements',
  direct: 'Accès direct',
  noData: 'Rien pour cette période.',
  eventsHint: 'Comptez ce que ce site doit rapporter : une demande de devis, un appel, une inscription. Ajoutez cette ligne là où cela se produit :',
  eventsExample: 'devis',

  installTitle: 'Installer le script de suivi',
  installIntro: 'Collez cette ligne juste avant </head> sur chaque page de',
  installWaiting: "Aucune visite enregistrée pour l'instant. Une fois le script en place, les visites apparaissent ici en moins d'une minute.",
  copy: 'Copier',
  copied: 'Copié',
};

export const lang: 'fr' | 'en' = navigator.language.toLowerCase().startsWith('fr') ? 'fr' : 'en';
export const t: Strings = lang === 'fr' ? fr : en;
document.documentElement.lang = lang;

const integer = new Intl.NumberFormat(lang);
const percent = new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 0 });
const change = new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 0, signDisplay: 'exceptZero' });
const decimal = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
const regions = new Intl.DisplayNames([lang], { type: 'region' });

export const fmt = {
  int: (n: number) => integer.format(n),
  pct: (ratio: number) => percent.format(ratio),
  dec: (n: number) => decimal.format(n),
  /** 0.12 → "+12%". */
  change: (ratio: number) => change.format(ratio),
  duration: (seconds: number) => {
    const s = Math.round(seconds);
    return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
  },
  country: (code: string) => {
    try {
      return regions.of(code) ?? code;
    } catch {
      return code;
    }
  },
  path: (path: string) => {
    try {
      return decodeURI(path);
    } catch {
      return path;
    }
  },
  /** "2026-03-10" → "10 Mar" / "10 mars". Parsed as UTC so the day never shifts. */
  day: (day: string, long = false) =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString(lang, {
      day: 'numeric',
      month: long ? 'long' : 'short',
      weekday: long ? 'long' : undefined,
      timeZone: 'UTC',
    }),
  /** "2026-03" → "Mar 26" / "mars 26", or "March 2026" / "mars 2026". */
  month: (month: string, long = false) =>
    new Date(`${month}-01T00:00:00Z`).toLocaleDateString(lang, { month: long ? 'long' : 'short', year: long ? 'numeric' : '2-digit', timeZone: 'UTC' }),
  /** Two days with their year: "15 Jan 2026 – 13 Feb 2026". */
  range: (from: string, to: string) =>
    [from, to]
      .map((day) => new Date(`${day}T00:00:00Z`).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }))
      .join(' – '),
  hour: (hh: string) => (lang === 'fr' ? `${Number(hh)} h` : `${hh}:00`),
};
