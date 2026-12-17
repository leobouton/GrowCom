/**
 * Constantes du site marketing. Les URL absolues servent aux balises canoniques,
 * au sitemap et aux liens vers l'app.
 */
export const SITE = {
  name: 'GrowCom',
  url: 'https://growcom.fr',
  /** L'app SaaS, mise en ligne plus tard sur ce sous-domaine. */
  appUrl: 'https://app.growcom.fr',
  // Adresse de contact affichée sur le site et utilisée pour les réponses aux emails.
  // Elle doit recevoir les messages avant la mise en ligne (voir docs/deploiement.md, étape 5.4).
  contactEmail: 'leo.bouton@growcom.fr',
  locale: 'fr_FR',
} as const;

export const ROUTES = {
  home: '/',
  /** Présentation de GrowCom pour les agences immobilières (ancienne page d'accueil). */
  immo: '/immobilier',
  simulator: '/simulateur-commission-negociateur-immobilier',
  template: '/modele-grille-commissionnement',
  /** Présentation de GrowCom pour les ESN et les cabinets de recrutement. */
  esn: '/esn-recrutement',
  esnSimulator: '/simulateur-commission-esn-recrutement',
  blog: '/blog',
  legal: '/mentions-legales',
  privacy: '/politique-de-confidentialite',
} as const;

/**
 * Anti-robot Cloudflare Turnstile du formulaire. La clé de site est publique par nature (visible
 * dans la page) ; la clé secrète, elle, n'est JAMAIS dans le code (secret TURNSTILE_SECRET_KEY du Worker).
 * Le widget n'est actif que sur les domaines déclarés dans Cloudflare : ailleurs (ordinateur de
 * développement), le formulaire fonctionne sans, sauf clé de test fournie par PUBLIC_TURNSTILE_SITE_KEY.
 */
export const TURNSTILE = {
  siteKey: '0x4AAAAAAFKewNncRWgg1MA3',
  hostnames: ['growcom.fr', 'www.growcom.fr'],
} as const;

/** Modèle de grille téléchargeable (fichiers générés par scripts/generate-templates.mjs). */
export const TEMPLATE_FILES = {
  xlsx: '/modele/grille-de-commissionnement-growcom.xlsx',
  pdf: '/modele/grille-de-commissionnement-growcom.pdf',
} as const;

/** Lien « Demander une démo » : un email pré-rempli tant qu'il n'y a pas d'outil de prise de rendez-vous. */
export const DEMO_HREF = `mailto:${SITE.contactEmail}?subject=${encodeURIComponent('Démo GrowCom')}`;
/** Même lien, avec un objet qui dit d'où vient la demande (ESN / cabinet de recrutement). */
export const DEMO_HREF_ESN = `mailto:${SITE.contactEmail}?subject=${encodeURIComponent('Démo GrowCom (ESN / recrutement)')}`;

/**
 * Les deux univers du site, proposés en onglets en haut de chaque page.
 * Chaque page déclare le sien (prop `sector` de BaseLayout) ; les pages communes (accueil, blog,
 * pages légales) n'en ont pas.
 */
export type Sector = 'immo' | 'esn';

interface NavLink {
  href: string;
  label: string;
}

interface SectorConfig {
  id: Sector;
  /** Libellé de l'onglet. */
  label: string;
  href: string;
  /** Menu principal quand le visiteur est dans cet univers. */
  nav: NavLink[];
  /** Bouton d'appel à l'action du menu. */
  cta: NavLink;
}

export const SECTORS: Record<Sector, SectorConfig> = {
  immo: {
    id: 'immo',
    label: 'Immobilier',
    href: ROUTES.immo,
    nav: [
      { href: ROUTES.immo, label: 'Présentation' },
      { href: ROUTES.simulator, label: 'Simulateur' },
      { href: ROUTES.template, label: 'Modèle de grille' },
      { href: ROUTES.blog, label: 'Blog' },
    ],
    cta: { href: ROUTES.simulator, label: 'Faire une simulation' },
  },
  esn: {
    id: 'esn',
    label: 'ESN & Recrutement',
    href: ROUTES.esn,
    nav: [
      { href: ROUTES.esn, label: 'Présentation' },
      { href: `${ROUTES.esn}#regles`, label: 'Vos règles' },
      { href: ROUTES.esnSimulator, label: 'Simulateur' },
    ],
    cta: { href: ROUTES.esnSimulator, label: 'Faire une simulation' },
  },
};

/** Menu des pages communes (accueil, blog, pages légales). */
export const COMMON_NAV: { nav: NavLink[]; cta: NavLink } = {
  nav: [
    { href: `${ROUTES.home}#simulateurs`, label: 'Simulateurs' },
    { href: ROUTES.blog, label: 'Blog' },
  ],
  cta: { href: DEMO_HREF, label: 'Demander une démo' },
};
