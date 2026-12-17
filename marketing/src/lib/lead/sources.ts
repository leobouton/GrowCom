/**
 * Ce qui change d'une page de demande à l'autre : simulateur concerné, documents envoyés,
 * libellés. Utilisé par le formulaire (navigateur) et par le traitement de la demande (serveur).
 */
import { ROUTES } from '../site';
import type { LeadSource } from './validation';

export interface LeadSourceConfig {
  /** Page du simulateur (lien « Revoir ma simulation ») ; null si la demande ne vient pas d'un simulateur. */
  simulatorPath: string | null;
  /** Le modèle de grille de commissionnement (immobilier) fait partie des documents envoyés. */
  templates: boolean;
  /** Libellé du champ « organisation » (attribut Brevo AGENCE). */
  organizationLabel: string;
  /** Nom de la page, dans l'alerte de rappel. */
  pageLabel: string;
}

export const LEAD_SOURCE_CONFIG: Record<LeadSource, LeadSourceConfig> = {
  simulateur: {
    simulatorPath: ROUTES.simulator,
    templates: true,
    organizationLabel: 'Agence',
    pageLabel: 'Simulateur immobilier',
  },
  'modele-grille': {
    simulatorPath: null,
    templates: true,
    organizationLabel: 'Agence',
    pageLabel: 'Modèle de grille',
  },
  'simulateur-esn': {
    simulatorPath: ROUTES.esnSimulator,
    templates: false,
    organizationLabel: 'Société',
    pageLabel: 'Simulateur ESN & recrutement',
  },
};

/** Simulation jointe à une demande : ses paramètres d'URL et la fabrication de son PDF. */
export interface LeadSimulation {
  /** Paramètres d'URL de la simulation (sans « ? »). */
  query: string;
  /** Génère et télécharge le PDF du calcul ; `link` = adresse de la simulation en ligne. */
  downloadPdf: (link: string) => Promise<void>;
}
