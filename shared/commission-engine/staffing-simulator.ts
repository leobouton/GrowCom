/**
 * Simulation d'une affaire en ESN ou en cabinet de recrutement — fonctions PURES,
 * utilisées par le simulateur public « ESN & recrutement » du site marketing.
 * Tout le calcul de commission passe par computeCommission : ce fichier n'ajoute que ce qui
 * est propre à ces métiers (honoraires d'un placement, marge d'une mission en régie,
 * récurrent mensuel, prime de démarrage, projection sur l'année).
 *
 * Les règles produites ont la même forme que celles de l'app (calculationBasis MARGIN / REVENUE /
 * PER_UNIT, appliesToEventType MISSION_MONTH pour le récurrent) : le simulateur calcule
 * exactement comme GrowCom.
 */

import { CommissionRuleType } from '../types';
import type { CommissionRuleConfig } from '../types';
import { computeCommission, findReachedTier, sortTiers } from './compute';
import { roundCents } from './rounding';
import { isNonNegative, isRate, validateParticipants, validateRemuneration } from './simulator';
import type { RemunerationInput, SimulationIssue } from './simulator';
import type { CommissionResult, ParticipantInput } from './types';

/** PLACEMENT : un recrutement facturé une fois. MISSION : une mission en régie, facturée chaque mois. */
export type StaffingDealKind = 'PLACEMENT' | 'MISSION';
/** Honoraires d'un placement : % de la rémunération annuelle brute du candidat, ou montant HT. */
export type PlacementFeeMode = 'PERCENT_OF_SALARY' | 'AMOUNT';
/** Base de la commission d'une mission : marge brute ou chiffre d'affaires. */
export type MissionBasis = 'MARGIN' | 'REVENUE';

export const MAX_PLACEMENTS_PER_YEAR = 100;
export const MAX_CONSULTANTS = 100;
export const MAX_BILLED_DAYS_PER_MONTH = 23;

interface StaffingCommonInput {
  /**
   * PERCENTAGE / TIERED : sur les honoraires (placement), sur la marge ou le CA (mission).
   * FIXED : forfait par placement, ou forfait par consultant et par mois (mission).
   */
  remuneration: RemunerationInput;
  /** Base déjà réalisée depuis le début de la période (honoraires, marge ou CA) : sert aux paliers. */
  priorBasis: number;
  participants: ParticipantInput[];
}

export interface PlacementSimulationInput extends StaffingCommonInput {
  kind: 'PLACEMENT';
  /** Rémunération annuelle brute du candidat placé. */
  annualSalary: number;
  feeMode: PlacementFeeMode;
  /** Taux appliqué au salaire (0.2 = 20 %) si PERCENT_OF_SALARY, montant HT en € si AMOUNT. */
  feeValue: number;
  /** Placements comparables sur une année, pour la projection. */
  placementsPerYear: number;
}

export interface MissionSimulationInput extends StaffingCommonInput {
  kind: 'MISSION';
  /** Taux journalier facturé au client (TJM de vente, HT). */
  dailyRate: number;
  /** Coût journalier du consultant (salaire chargé ramené à la journée, ou TJM d'achat d'un freelance). */
  dailyCost: number;
  billedDaysPerMonth: number;
  /** Consultants en mission aux mêmes conditions (un seul, ou un portefeuille au tarif moyen). */
  consultants: number;
  basis: MissionBasis;
  /** Prime versée une fois au démarrage, par consultant (0 = aucune). */
  startBonusPerConsultant: number;
  /** Mois de mission facturés dans l'année, pour la projection (1 à 12). */
  monthsPerYear: number;
}

export type StaffingSimulationInput = PlacementSimulationInput | MissionSimulationInput;

export interface PlacementFigures {
  annualSalary: number;
  /** Honoraires HT du placement : base de la commission. */
  fees: number;
  /** Honoraires rapportés au salaire, de 0 à 1 (null si salaire nul). */
  feeRateOfSalary: number | null;
}

export interface MissionFigures {
  /** TJM − coût journalier. */
  dailyMargin: number;
  /** TJM × jours facturés × consultants. */
  monthlyRevenue: number;
  monthlyCost: number;
  monthlyMargin: number;
  /** Marge / CA, de 0 à 1 (null si CA nul). */
  marginRate: number | null;
  /** Base mensuelle de la commission (marge ou CA). */
  monthlyBasis: number;
}

export interface StaffingParticipantAmount {
  id: string;
  label?: string;
  share: number;
  /** Part de la commission de l'affaire (placement, ou un mois de mission). */
  amount: number;
  /** Part de la prime de démarrage (mission). */
  startBonus: number;
}

export interface StaffingProjectionPoint {
  /** Placement n° ou mois n° dans l'année (1, 2, 3…). */
  index: number;
  /** Base cumulée après cet événement (honoraires, marge ou CA). */
  cumulativeBasis: number;
  /** Commission de l'événement (hors prime de démarrage). */
  amount: number;
  /** Taux du palier atteint après cet événement (paliers uniquement). */
  reachedRate: number | null;
}

export interface StaffingProjection {
  count: number;
  /** Base cumulée sur l'année (honoraires, marge ou CA). */
  totalBasis: number;
  /** Somme des commissions des événements (placements ou mois). */
  commission: number;
  /** Prime de démarrage, comptée une fois (mission). */
  startBonus: number;
  /** Commission + prime de démarrage. */
  total: number;
  /** Part moyenne de la base reversée (commission hors prime / base), de 0 à 1. */
  effectiveRate: number;
  points: StaffingProjectionPoint[];
}

export interface StaffingSimulationResult {
  kind: StaffingDealKind;
  placement: PlacementFigures | null;
  mission: MissionFigures | null;
  /** Base de l'événement simulé : honoraires du placement, ou base d'un mois de mission. */
  basisAmount: number;
  basisLabel: string;
  config: CommissionRuleConfig;
  /** Commission du placement, ou d'un mois de mission, avec le détail et la progression dans les paliers. */
  commission: CommissionResult;
  /** Prime de démarrage (mission, si saisie). */
  startBonus: CommissionResult | null;
  participants: StaffingParticipantAmount[];
  /**
   * Ce qui reste à l'entreprise après la commission : honoraires − commission (placement),
   * marge mensuelle − commission mensuelle (mission). Peut être négatif.
   */
  firmShare: number;
  projection: StaffingProjection;
}

export type StaffingSimulationOutcome =
  | { ok: true; result: StaffingSimulationResult }
  | { ok: false; issues: SimulationIssue[] };

// ─── Briques ─────────────────────────────────────────────────────────────────

/** Honoraires HT d'un placement. */
export function computePlacementFees(input: Pick<PlacementSimulationInput, 'annualSalary' | 'feeMode' | 'feeValue'>): PlacementFigures {
  const fees = roundCents(input.feeMode === 'PERCENT_OF_SALARY' ? input.annualSalary * input.feeValue : input.feeValue);
  return {
    annualSalary: input.annualSalary,
    fees,
    feeRateOfSalary: input.annualSalary > 0 ? fees / input.annualSalary : null,
  };
}

/** Chiffres mensuels d'une mission en régie. */
export function computeMissionFigures(
  input: Pick<MissionSimulationInput, 'dailyRate' | 'dailyCost' | 'billedDaysPerMonth' | 'consultants' | 'basis'>,
): MissionFigures {
  const days = input.billedDaysPerMonth * input.consultants;
  const monthlyRevenue = roundCents(input.dailyRate * days);
  const monthlyCost = roundCents(input.dailyCost * days);
  const monthlyMargin = roundCents(monthlyRevenue - monthlyCost);
  return {
    dailyMargin: roundCents(input.dailyRate - input.dailyCost),
    monthlyRevenue,
    monthlyCost,
    monthlyMargin,
    marginRate: monthlyRevenue > 0 ? monthlyMargin / monthlyRevenue : null,
    monthlyBasis: input.basis === 'MARGIN' ? monthlyMargin : monthlyRevenue,
  };
}

/**
 * Règle de commission équivalente à la saisie, sous la forme utilisée par l'app.
 * Mission : le forfait est un forfait par consultant et par mois (PER_UNIT), appliqué à chaque mois.
 */
export function buildStaffingConfig(input: StaffingSimulationInput): CommissionRuleConfig {
  const { remuneration } = input;
  const base = { description: '', examples: [] };
  const recurring = input.kind === 'MISSION' ? { appliesToEventType: 'MISSION_MONTH' as const } : {};

  if (remuneration.mode === 'FIXED') {
    return {
      ...base,
      ...recurring,
      type: CommissionRuleType.FIXED,
      calculationBasis: input.kind === 'MISSION' ? 'PER_UNIT' : 'REVENUE',
      fixedAmount: remuneration.fixedAmount ?? 0,
    };
  }
  const calculationBasis = input.kind === 'MISSION' && input.basis === 'MARGIN' ? 'MARGIN' : 'REVENUE';
  if (remuneration.mode === 'TIERED') {
    return {
      ...base,
      ...recurring,
      type: CommissionRuleType.TIERED,
      calculationBasis,
      tiers: remuneration.tiers ?? [],
      tierMode: remuneration.tierMode ?? 'MARGINAL',
    };
  }
  return { ...base, ...recurring, type: CommissionRuleType.PERCENTAGE, calculationBasis, rate: remuneration.rate ?? 0 };
}

/** Prime de démarrage : un forfait par consultant, versé une fois (même forme qu'une règle « par consultant » de l'app). */
function startBonusConfig(amountPerConsultant: number): CommissionRuleConfig {
  return {
    type: CommissionRuleType.FIXED,
    description: '',
    examples: [],
    calculationBasis: 'PER_UNIT',
    fixedAmount: amountPerConsultant,
  };
}

// ─── Validation ──────────────────────────────────────────────────────────────

const isIntegerBetween = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;

export function validateStaffingInput(input: StaffingSimulationInput): SimulationIssue[] {
  const issues: SimulationIssue[] = [];
  const add = (field: string, message: string) => issues.push({ field, message });

  if (input.kind === 'PLACEMENT') {
    if (!isNonNegative(input.annualSalary)) add('annualSalary', 'Le salaire annuel doit être un montant positif.');
    if (input.feeMode === 'PERCENT_OF_SALARY') {
      if (!isRate(input.feeValue)) add('feeValue', 'Le taux d\'honoraires doit être compris entre 0 et 100 %.');
    } else if (!isNonNegative(input.feeValue)) {
      add('feeValue', 'Le montant des honoraires doit être positif.');
    }
    if (!isIntegerBetween(input.placementsPerYear, 1, MAX_PLACEMENTS_PER_YEAR)) {
      add('placementsPerYear', `Le nombre de placements par an doit être un entier entre 1 et ${MAX_PLACEMENTS_PER_YEAR}.`);
    }
  } else {
    if (!isNonNegative(input.dailyRate)) add('dailyRate', 'Le TJM doit être un montant positif.');
    if (!isNonNegative(input.dailyCost)) add('dailyCost', 'Le coût journalier doit être un montant positif.');
    if (!(Number.isFinite(input.billedDaysPerMonth) && input.billedDaysPerMonth > 0 && input.billedDaysPerMonth <= MAX_BILLED_DAYS_PER_MONTH)) {
      add('billedDaysPerMonth', `Le nombre de jours facturés doit être compris entre 1 et ${MAX_BILLED_DAYS_PER_MONTH} par mois.`);
    }
    if (!isIntegerBetween(input.consultants, 1, MAX_CONSULTANTS)) {
      add('consultants', `Le nombre de consultants doit être un entier entre 1 et ${MAX_CONSULTANTS}.`);
    }
    if (!isNonNegative(input.startBonusPerConsultant)) add('startBonusPerConsultant', 'La prime de démarrage doit être un montant positif.');
    if (!isIntegerBetween(input.monthsPerYear, 1, 12)) add('monthsPerYear', 'Le nombre de mois de mission doit être un entier entre 1 et 12.');
  }

  if (!isNonNegative(input.priorBasis)) add('priorBasis', 'Le montant déjà réalisé doit être positif.');
  validateRemuneration(input.remuneration, add);
  validateParticipants(input.participants, add);
  return issues;
}

// ─── Projection annuelle ─────────────────────────────────────────────────────

/**
 * « Sur l'année » : N événements identiques (placements ou mois de mission) en partant de 0,
 * chacun calculé avec la base cumulée des précédents. Les paliers et rattrapages
 * s'appliquent événement par événement, exactement comme dans l'app.
 *
 * eventBasis  : base réelle d'un événement (honoraires, marge ou CA), qui fait avancer les paliers.
 * engineBasis : ce qui est passé au calcul (le nombre de consultants pour un forfait par consultant).
 */
function projectStaffingYear(
  config: CommissionRuleConfig,
  eventBasis: number,
  engineBasis: number,
  count: number,
  startBonus: number,
): StaffingProjection {
  const sortedTiers = config.type === CommissionRuleType.TIERED ? sortTiers(config.tiers ?? []) : [];
  const points: StaffingProjectionPoint[] = [];
  let commission = 0;

  for (let i = 0; i < count; i++) {
    const prior = roundCents(eventBasis * i);
    const result = computeCommission({ config, basisAmount: engineBasis, priorBasisAmount: prior });
    commission = roundCents(commission + result.totalAmount);
    const cumulative = roundCents(prior + eventBasis);
    points.push({
      index: i + 1,
      cumulativeBasis: cumulative,
      amount: result.totalAmount,
      reachedRate: config.type === CommissionRuleType.TIERED ? (findReachedTier(sortedTiers, cumulative)?.rate ?? 0) : null,
    });
  }

  const totalBasis = roundCents(eventBasis * count);
  return {
    count,
    totalBasis,
    commission,
    startBonus,
    total: roundCents(commission + startBonus),
    effectiveRate: totalBasis > 0 ? commission / totalBasis : 0,
    points,
  };
}

// ─── Simulation complète ─────────────────────────────────────────────────────

export function simulateStaffingDeal(input: StaffingSimulationInput): StaffingSimulationOutcome {
  const issues = validateStaffingInput(input);
  if (issues.length > 0) return { ok: false, issues };

  const config = buildStaffingConfig(input);
  const perConsultant = config.calculationBasis === 'PER_UNIT';

  let placement: PlacementFigures | null = null;
  let mission: MissionFigures | null = null;
  let basisAmount: number;
  let basisLabel: string;
  let engineBasis: number;
  let firmBase: number;
  let count: number;
  let startBonus: CommissionResult | null = null;

  if (input.kind === 'PLACEMENT') {
    placement = computePlacementFees(input);
    basisAmount = placement.fees;
    basisLabel = 'Honoraires HT';
    engineBasis = basisAmount;
    firmBase = placement.fees;
    count = input.placementsPerYear;
  } else {
    mission = computeMissionFigures(input);
    basisAmount = mission.monthlyBasis;
    basisLabel = input.basis === 'MARGIN' ? 'Marge mensuelle' : 'CA mensuel';
    engineBasis = perConsultant ? input.consultants : basisAmount;
    firmBase = mission.monthlyMargin;
    count = input.monthsPerYear;
    if (input.startBonusPerConsultant > 0) {
      startBonus = computeCommission({
        config: startBonusConfig(input.startBonusPerConsultant),
        basisAmount: input.consultants,
        participants: input.participants,
      });
    }
  }

  const commission = computeCommission({
    config,
    basisAmount: engineBasis,
    priorBasisAmount: input.priorBasis,
    participants: input.participants,
    basisLabel,
  });

  const participants: StaffingParticipantAmount[] = commission.participants.map((p, i) => ({
    id: p.id,
    label: p.label,
    share: p.share,
    amount: p.amount,
    startBonus: startBonus?.participants[i]?.amount ?? 0,
  }));

  return {
    ok: true,
    result: {
      kind: input.kind,
      placement,
      mission,
      basisAmount,
      basisLabel,
      config,
      commission,
      startBonus,
      participants,
      firmShare: roundCents(firmBase - commission.totalAmount),
      projection: projectStaffingYear(config, basisAmount, engineBasis, count, startBonus?.totalAmount ?? 0),
    },
  };
}
