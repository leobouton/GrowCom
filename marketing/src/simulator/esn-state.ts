/**
 * État du simulateur ESN & recrutement (saisie de l'utilisateur, en unités « humaines » : 5 pour 5 %)
 * + conversion vers le moteur partagé + encodage dans l'URL.
 * Aucun calcul de commission ici : tout passe par simulateStaffingDeal (shared/commission-engine).
 */

import { tiersFromThresholds } from '@shared/commission-engine';
import type { StaffingSimulationInput, TierMode } from '@shared/commission-engine';

// ─── Types ───────────────────────────────────────────────────────────────────

export type DealKind = 'mission' | 'placement';
export type FeeUnit = 'pct' | 'eur';
export type BasisKey = 'marge' | 'ca';
export type RemMode = 'pal' | 'pct' | 'fix';
export type TierModeKey = 'tranche' | 'atteint' | 'retro';

/** Rôles proposés pour les intervenants : pas de nom libre, donc aucune donnée personnelle dans l'URL. */
export const ROLES = {
  ia: 'Ingénieur d’affaires',
  account: 'Account manager',
  hunter: 'Hunter (nouveau client)',
  consultant: 'Consultant en recrutement',
  business: 'Business developer',
  recruteur: 'Recruteur / chargé de recherche',
  apporteur: 'Apporteur d’affaires',
  autre: 'Autre intervenant',
} as const;
export type Role = keyof typeof ROLES;

/** Rôles proposés quand on partage l'affaire en deux. */
export const SPLIT_ROLES: Record<DealKind, [Role, Role]> = { mission: ['ia', 'recruteur'], placement: ['business', 'recruteur'] };

export interface TierRow {
  from: number;
  /** en % (5 = 5 %) */
  rate: number;
}

export interface ParticipantRow {
  role: Role;
  /** en % (40 = 40 %) */
  share: number;
}

export interface EsnSimulatorState {
  kind: DealKind;
  // ── Placement (cabinet de recrutement)
  /** Rémunération annuelle brute du candidat. */
  salary: number;
  /** Honoraires : % du salaire (pct) ou montant HT (eur). */
  fee: number;
  feeUnit: FeeUnit;
  /** Placements comparables par an (projection). */
  placements: number;
  // ── Mission en régie (ESN)
  /** TJM de vente HT. */
  tjm: number;
  /** Coût journalier du consultant. */
  cost: number;
  /** Jours facturés par mois. */
  days: number;
  consultants: number;
  basis: BasisKey;
  /** Prime de démarrage par consultant (0 = aucune). */
  bonus: number;
  /** Mois de mission facturés dans l'année (projection). */
  months: number;
  // ── Rémunération
  rem: RemMode;
  /** % de la base (mode pct) */
  rate: number;
  /** € par placement, ou par consultant et par mois (mode fix) */
  fixed: number;
  tiers: TierRow[];
  tierMode: TierModeKey;
  /** Base déjà réalisée depuis janvier (honoraires, marge ou CA) : sert aux paliers. */
  prior: number;
  participants: ParticipantRow[];
}

export const MAX_PARTICIPANTS = 3;
export const MAX_TIERS = 6;

const TIER_MODES: Record<TierModeKey, TierMode> = {
  tranche: 'MARGINAL',
  atteint: 'REACHED',
  retro: 'REACHED_RETROACTIVE',
};

// ─── Valeurs par défaut et scénarios ─────────────────────────────────────────
// Valeurs d'exemple, à adapter : ce ne sont pas des moyennes de marché.

const COMMON = {
  salary: 55000,
  fee: 20,
  feeUnit: 'pct',
  placements: 10,
  tjm: 650,
  cost: 430,
  days: 18,
  consultants: 3,
  basis: 'marge',
  bonus: 0,
  months: 12,
} as const satisfies Partial<EsnSimulatorState>;

/** ESN : 3 consultants en régie, paliers sur la marge cumulée de l'année, prime de démarrage. */
export const DEFAULT_MISSION_STATE: EsnSimulatorState = {
  ...COMMON,
  kind: 'mission',
  bonus: 300,
  rem: 'pal',
  rate: 8,
  fixed: 120,
  tiers: [
    { from: 0, rate: 5 },
    { from: 60000, rate: 7 },
    { from: 120000, rate: 10 },
  ],
  tierMode: 'tranche',
  prior: 55000,
  participants: [{ role: 'ia', share: 100 }],
};

/** Cabinet de recrutement : honoraires à 20 % du salaire, seuil de 30 000 € puis paliers. */
export const DEFAULT_PLACEMENT_STATE: EsnSimulatorState = {
  ...COMMON,
  kind: 'placement',
  rem: 'pal',
  rate: 15,
  fixed: 1000,
  tiers: [
    { from: 0, rate: 0 },
    { from: 30000, rate: 15 },
    { from: 60000, rate: 20 },
  ],
  tierMode: 'tranche',
  prior: 24000,
  participants: [{ role: 'consultant', share: 100 }],
};

export const DEFAULT_STATE = DEFAULT_MISSION_STATE;
export const DEFAULT_FOR_KIND: Record<DealKind, EsnSimulatorState> = {
  mission: DEFAULT_MISSION_STATE,
  placement: DEFAULT_PLACEMENT_STATE,
};

export interface Scenario {
  id: string;
  label: string;
  description: string;
  state: EsnSimulatorState;
}

export const SCENARIOS: Scenario[] = [
  {
    id: 'esn-paliers',
    label: 'ESN · paliers sur la marge',
    description: 'Ingénieur d’affaires, 3 consultants en régie, paliers sur la marge cumulée et prime de démarrage',
    state: DEFAULT_MISSION_STATE,
  },
  {
    id: 'esn-forfait',
    label: 'ESN · forfait par consultant',
    description: '120 € par mois et par consultant en mission, 500 € par démarrage',
    state: {
      ...DEFAULT_MISSION_STATE,
      tjm: 600,
      cost: 410,
      consultants: 5,
      bonus: 500,
      rem: 'fix',
      fixed: 120,
    },
  },
  {
    id: 'cabinet',
    label: 'Cabinet · seuil puis paliers',
    description: 'Consultant en recrutement, rien sous 30 000 € d’honoraires facturés, puis 15 % et 20 %',
    state: DEFAULT_PLACEMENT_STATE,
  },
  {
    id: 'binome',
    label: 'Placement partagé',
    description: 'Placement partagé à parts égales entre le business developer et le recruteur',
    state: {
      ...DEFAULT_PLACEMENT_STATE,
      salary: 70000,
      fee: 22,
      rem: 'pct',
      rate: 15,
      placements: 8,
      participants: [
        { role: 'business', share: 50 },
        { role: 'recruteur', share: 50 },
      ],
    },
  },
];

export function cloneState(state: EsnSimulatorState): EsnSimulatorState {
  return {
    ...state,
    tiers: state.tiers.map((t) => ({ ...t })),
    participants: state.participants.map((p) => ({ ...p })),
  };
}

// ─── Conversion vers le moteur ───────────────────────────────────────────────

const pct = (value: number) => value / 100;

export function toStaffingInput(state: EsnSimulatorState): StaffingSimulationInput {
  const common = {
    remuneration: {
      mode: state.rem === 'pal' ? ('TIERED' as const) : state.rem === 'pct' ? ('PERCENTAGE' as const) : ('FIXED' as const),
      rate: pct(state.rate),
      fixedAmount: state.fixed,
      tiers: tiersFromThresholds(state.tiers.map((t) => ({ from: t.from, rate: pct(t.rate) }))),
      tierMode: TIER_MODES[state.tierMode],
    },
    priorBasis: state.prior,
    participants: state.participants.map((p, i) => ({ id: `p${i + 1}`, label: ROLES[p.role], share: pct(p.share) })),
  };
  if (state.kind === 'placement') {
    return {
      ...common,
      kind: 'PLACEMENT',
      annualSalary: state.salary,
      feeMode: state.feeUnit === 'pct' ? 'PERCENT_OF_SALARY' : 'AMOUNT',
      feeValue: state.feeUnit === 'pct' ? pct(state.fee) : state.fee,
      placementsPerYear: state.placements,
    };
  }
  return {
    ...common,
    kind: 'MISSION',
    dailyRate: state.tjm,
    dailyCost: state.cost,
    billedDaysPerMonth: state.days,
    consultants: state.consultants,
    basis: state.basis === 'marge' ? 'MARGIN' : 'REVENUE',
    startBonusPerConsultant: state.bonus,
    monthsPerYear: state.months,
  };
}

/** Parts égales qui totalisent exactement 100 (ex. 3 intervenants → 33,34 / 33,33 / 33,33). */
export function evenShares(count: number): number[] {
  const base = Math.floor(10000 / count) / 100;
  const shares = Array.from({ length: count }, () => base);
  shares[0] = Math.round((100 - base * (count - 1)) * 100) / 100;
  return shares;
}

// ─── URL ─────────────────────────────────────────────────────────────────────
// Clés courtes et lisibles, séparateurs non encodés (« - » et « _ ») :
// ?type=mission&tjm=650&cout=430&jours=18&conso=3&base=marge&prime=300&mois=12&rem=pal&pal=0-5_60000-7_120000-10&mode=tranche&deja=55000&parts=ia-100
// ?type=placement&sal=55000&hon=20&honu=pct&nb=10&rem=pal&pal=0-0_30000-15_60000-20&mode=tranche&deja=24000&parts=consultant-100

/** Paramètres d'URL gérés par ce simulateur (les autres, comme les UTM, sont préservés). */
export const URL_KEYS = ['type', 'sal', 'hon', 'honu', 'nb', 'tjm', 'cout', 'jours', 'conso', 'base', 'prime', 'mois', 'rem', 'taux', 'forfait', 'pal', 'mode', 'deja', 'parts'];

const num = (raw: string | null | undefined): number | null => {
  if (raw === null || raw === undefined || raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
};

const oneOf = <T extends string>(raw: string | null | undefined, allowed: readonly T[]): T | null =>
  raw !== null && raw !== undefined && (allowed as readonly string[]).includes(raw) ? (raw as T) : null;

const fmt = (value: number) => String(Math.round(value * 100) / 100);

export function encodeState(state: EsnSimulatorState): string {
  const params = new URLSearchParams();
  params.set('type', state.kind);
  if (state.kind === 'placement') {
    params.set('sal', fmt(state.salary));
    params.set('hon', fmt(state.fee));
    params.set('honu', state.feeUnit);
    params.set('nb', String(state.placements));
  } else {
    params.set('tjm', fmt(state.tjm));
    params.set('cout', fmt(state.cost));
    params.set('jours', fmt(state.days));
    params.set('conso', String(state.consultants));
    params.set('base', state.basis);
    params.set('prime', fmt(state.bonus));
    params.set('mois', String(state.months));
  }
  params.set('rem', state.rem);
  if (state.rem === 'pct') params.set('taux', fmt(state.rate));
  if (state.rem === 'fix') params.set('forfait', fmt(state.fixed));
  if (state.rem === 'pal') {
    params.set('pal', state.tiers.map((t) => `${fmt(t.from)}-${fmt(t.rate)}`).join('_'));
    params.set('mode', state.tierMode);
    params.set('deja', fmt(state.prior));
  }
  params.set('parts', state.participants.map((p) => `${p.role}-${fmt(p.share)}`).join('_'));
  return params.toString();
}

/** Lit l'URL de façon tolérante : tout paramètre absent ou invalide reprend la valeur par défaut du type d'affaire. */
export function decodeState(search: string): EsnSimulatorState {
  const params = new URLSearchParams(search);
  if (![...params.keys()].some((key) => ['type', 'rem', 'pal', 'parts'].includes(key))) return cloneState(DEFAULT_STATE);

  const kind = oneOf(params.get('type'), ['mission', 'placement'] as const) ?? DEFAULT_STATE.kind;
  const state = cloneState(DEFAULT_FOR_KIND[kind]);

  state.salary = num(params.get('sal')) ?? state.salary;
  state.fee = num(params.get('hon')) ?? state.fee;
  state.feeUnit = oneOf(params.get('honu'), ['pct', 'eur'] as const) ?? state.feeUnit;
  state.placements = num(params.get('nb')) ?? state.placements;
  state.tjm = num(params.get('tjm')) ?? state.tjm;
  state.cost = num(params.get('cout')) ?? state.cost;
  state.days = num(params.get('jours')) ?? state.days;
  state.consultants = num(params.get('conso')) ?? state.consultants;
  state.basis = oneOf(params.get('base'), ['marge', 'ca'] as const) ?? state.basis;
  state.bonus = num(params.get('prime')) ?? state.bonus;
  state.months = num(params.get('mois')) ?? state.months;
  state.rem = oneOf(params.get('rem'), ['pal', 'pct', 'fix'] as const) ?? state.rem;
  state.rate = num(params.get('taux')) ?? state.rate;
  state.fixed = num(params.get('forfait')) ?? state.fixed;
  state.tierMode = oneOf(params.get('mode'), ['tranche', 'atteint', 'retro'] as const) ?? state.tierMode;
  state.prior = num(params.get('deja')) ?? state.prior;

  const tiers = (params.get('pal') ?? '')
    .split('_')
    .map((chunk) => chunk.split('-'))
    .map(([from, rate]) => ({ from: num(from), rate: num(rate) }))
    .filter((t): t is TierRow => t.from !== null && t.rate !== null)
    .slice(0, MAX_TIERS);
  if (tiers.length > 0) state.tiers = tiers;

  const roles = Object.keys(ROLES) as Role[];
  const participants = (params.get('parts') ?? '')
    .split('_')
    .map((chunk) => chunk.split('-'))
    .map(([role, share]) => ({ role: oneOf(role, roles), share: num(share) }))
    .filter((p): p is ParticipantRow => p.role !== null && p.share !== null)
    .slice(0, MAX_PARTICIPANTS);
  if (participants.length > 0) state.participants = participants;

  return state;
}
