/**
 * Tests de la simulation ESN & recrutement (simulateur public).
 * Lancés par la suite de tests du backend : cd backend && npm test
 */

import { describe, it, expect } from 'vitest';
import { simulateStaffingDeal, validateStaffingInput, tiersFromThresholds, computeMissionFigures } from './index';
import type { MissionSimulationInput, PlacementSimulationInput, StaffingSimulationInput, StaffingSimulationResult } from './index';

/** Cabinet de recrutement : seuil de 30 000 € d'honoraires, puis 15 %, puis 20 %. */
const PLACEMENT_TIERS = tiersFromThresholds([
  { from: 0, rate: 0 },
  { from: 30000, rate: 0.15 },
  { from: 60000, rate: 0.2 },
]);

/** ESN : paliers sur la marge cumulée de l'année. */
const MISSION_TIERS = tiersFromThresholds([
  { from: 0, rate: 0.05 },
  { from: 60000, rate: 0.07 },
  { from: 120000, rate: 0.1 },
]);

const placement = (overrides: Partial<PlacementSimulationInput> = {}): PlacementSimulationInput => ({
  kind: 'PLACEMENT',
  annualSalary: 55000,
  feeMode: 'PERCENT_OF_SALARY',
  feeValue: 0.2,
  placementsPerYear: 10,
  remuneration: { mode: 'TIERED', tiers: PLACEMENT_TIERS, tierMode: 'MARGINAL' },
  priorBasis: 24000,
  participants: [{ id: 'p1', label: 'Consultant', share: 1 }],
  ...overrides,
});

/** 3 consultants à 650 €/jour, coût 430 €/jour, 18 jours par mois : 11 880 € de marge par mois. */
const mission = (overrides: Partial<MissionSimulationInput> = {}): MissionSimulationInput => ({
  kind: 'MISSION',
  dailyRate: 650,
  dailyCost: 430,
  billedDaysPerMonth: 18,
  consultants: 3,
  basis: 'MARGIN',
  startBonusPerConsultant: 300,
  monthsPerYear: 12,
  remuneration: { mode: 'TIERED', tiers: MISSION_TIERS, tierMode: 'MARGINAL' },
  priorBasis: 55000,
  participants: [{ id: 'p1', label: "Ingénieur d'affaires", share: 1 }],
  ...overrides,
});

function run(input: StaffingSimulationInput): StaffingSimulationResult {
  const outcome = simulateStaffingDeal(input);
  if (!outcome.ok) throw new Error(outcome.issues.map((i) => i.message).join(' / '));
  return outcome.result;
}

describe('placement (cabinet de recrutement)', () => {
  it('honoraires = % du salaire ; le seuil à 0 % apparaît dans le détail', () => {
    const result = run(placement());
    expect(result.placement).toEqual({ annualSalary: 55000, fees: 11000, feeRateOfSalary: 0.2 });
    expect(result.basisAmount).toBe(11000);
    // 24 000 → 35 000 : 6 000 € sous le seuil (0 %), 5 000 € à 15 %
    expect(result.commission.lines.map((l) => [l.base, l.rate, l.amount])).toEqual([
      [6000, 0, 0],
      [5000, 0.15, 750],
    ]);
    expect(result.commission.totalAmount).toBe(750);
    expect(result.firmShare).toBe(10250);
    expect(result.commission.tierProgress?.remainingToNextTier).toBe(25000);
    expect(result.startBonus).toBeNull();
  });

  it('projection : 10 placements depuis janvier, paliers franchis en cours d\'année', () => {
    const { projection } = run(placement());
    expect(projection.totalBasis).toBe(110000);
    // 0 € sur 0-30 k, 15 % sur 30-60 k, 20 % sur 60-110 k
    expect(projection.commission).toBe(14500);
    expect(projection.total).toBe(14500);
    expect(projection.points.map((p) => p.amount)).toEqual([0, 0, 450, 1650, 1650, 1950, 2200, 2200, 2200, 2200]);
    expect(projection.points[5]).toMatchObject({ index: 6, cumulativeBasis: 66000, reachedRate: 0.2 });
    expect(projection.effectiveRate).toBeCloseTo(14500 / 110000, 10);
  });

  it('honoraires au forfait et commission au forfait par placement', () => {
    const result = run(placement({ feeMode: 'AMOUNT', feeValue: 9000, remuneration: { mode: 'FIXED', fixedAmount: 1000 } }));
    expect(result.placement?.fees).toBe(9000);
    expect(result.placement?.feeRateOfSalary).toBeCloseTo(9000 / 55000, 10);
    expect(result.commission.lines).toEqual([expect.objectContaining({ kind: 'FIXED', amount: 1000 })]);
    expect(result.firmShare).toBe(8000);
    expect(result.projection.commission).toBe(10000);
  });

  it('placement partagé entre business et recrutement, au centime près', () => {
    const result = run(
      placement({
        annualSalary: 48000,
        feeValue: 0.22,
        remuneration: { mode: 'PERCENTAGE', rate: 0.15 },
        participants: [
          { id: 'p1', label: 'Business', share: 0.5 },
          { id: 'p2', label: 'Recherche', share: 0.5 },
        ],
      }),
    );
    // 48 000 × 22 % = 10 560 € ; 15 % = 1 584 €
    expect(result.commission.totalAmount).toBe(1584);
    expect(result.participants.map((p) => p.amount)).toEqual([792, 792]);
  });
});

describe('mission en régie (ESN)', () => {
  it('chiffres mensuels : CA, coût, marge, taux de marge', () => {
    const figures = computeMissionFigures(mission());
    expect(figures).toMatchObject({ dailyMargin: 220, monthlyRevenue: 35100, monthlyCost: 23220, monthlyMargin: 11880, monthlyBasis: 11880 });
    expect(figures.marginRate).toBeCloseTo(11880 / 35100, 10);
  });

  it('un mois de mission par paliers sur la marge, avec la prime de démarrage', () => {
    const result = run(mission());
    expect(result.basisAmount).toBe(11880);
    expect(result.basisLabel).toBe('Marge mensuelle');
    expect(result.config).toMatchObject({ calculationBasis: 'MARGIN', appliesToEventType: 'MISSION_MONTH' });
    // 55 000 → 66 880 : 5 000 € à 5 %, 6 880 € à 7 %
    expect(result.commission.lines.map((l) => [l.base, l.rate, l.amount])).toEqual([
      [5000, 0.05, 250],
      [6880, 0.07, 481.6],
    ]);
    expect(result.commission.totalAmount).toBe(731.6);
    expect(result.startBonus?.totalAmount).toBe(900);
    expect(result.firmShare).toBe(11148.4);
    expect(result.commission.tierProgress?.remainingToNextTier).toBe(53120);
  });

  it('projection : 12 mois de mission depuis janvier, prime comptée une fois', () => {
    const { projection } = run(mission());
    expect(projection.totalBasis).toBe(142560);
    // 5 % sur 0-60 k (3 000), 7 % sur 60-120 k (4 200), 10 % sur 120-142,56 k (2 256)
    expect(projection.commission).toBe(9456);
    expect(projection.startBonus).toBe(900);
    expect(projection.total).toBe(10356);
    expect(projection.points[5]).toMatchObject({ index: 6, cumulativeBasis: 71280, amount: 819.6, reachedRate: 0.07 });
    expect(projection.points[10]).toMatchObject({ index: 11, amount: 1152, reachedRate: 0.1 });
  });

  it('au taux atteint, avec ou sans rattrapage rétroactif', () => {
    const reached = run(mission({ remuneration: { mode: 'TIERED', tiers: MISSION_TIERS, tierMode: 'REACHED' } }));
    expect(reached.commission.totalAmount).toBe(831.6);
    expect(reached.projection.points[5].amount).toBe(831.6);

    const retro = run(mission({ remuneration: { mode: 'TIERED', tiers: MISSION_TIERS, tierMode: 'REACHED_RETROACTIVE' } }));
    // 11 880 × 7 % + rattrapage 55 000 × 2 %
    expect(retro.commission.totalAmount).toBe(1931.6);
  });

  it('forfait par consultant et par mois : même règle que l\'app (PER_UNIT, récurrent)', () => {
    const result = run(mission({ consultants: 5, startBonusPerConsultant: 500, remuneration: { mode: 'FIXED', fixedAmount: 120 } }));
    expect(result.config).toMatchObject({ type: 'FIXED', calculationBasis: 'PER_UNIT', appliesToEventType: 'MISSION_MONTH', fixedAmount: 120 });
    expect(result.commission.lines).toEqual([expect.objectContaining({ kind: 'PER_UNIT', base: 5, amount: 600 })]);
    expect(result.commission.totalAmount).toBe(600);
    expect(result.basisAmount).toBe(19800);
    expect(result.firmShare).toBe(19200);
    expect(result.projection).toMatchObject({ commission: 7200, startBonus: 2500, total: 9700 });
  });

  it('pourcentage du CA : base = chiffre d\'affaires, ce qui reste se lit sur la marge', () => {
    const result = run(mission({ basis: 'REVENUE', remuneration: { mode: 'PERCENTAGE', rate: 0.02 } }));
    expect(result.basisLabel).toBe('CA mensuel');
    expect(result.config.calculationBasis).toBe('REVENUE');
    expect(result.commission.totalAmount).toBe(702);
    expect(result.firmShare).toBe(11178);
  });

  it('répartition entre intervenants, prime de démarrage comprise', () => {
    const result = run(
      mission({
        participants: [
          { id: 'p1', label: "Ingénieur d'affaires", share: 0.6 },
          { id: 'p2', label: 'Recruteur', share: 0.4 },
        ],
      }),
    );
    expect(result.participants.map((p) => [p.amount, p.startBonus])).toEqual([
      [438.96, 540],
      [292.64, 360],
    ]);
  });

  it('marge négative : jamais de commission négative', () => {
    const result = run(mission({ dailyCost: 700, startBonusPerConsultant: 0, remuneration: { mode: 'PERCENTAGE', rate: 0.1 } }));
    expect(result.mission?.monthlyMargin).toBe(-2700);
    expect(result.commission.totalAmount).toBe(0);
    expect(result.firmShare).toBe(-2700);
    expect(result.projection.commission).toBe(0);
    expect(result.projection.effectiveRate).toBe(0);
    expect(result.startBonus).toBeNull();
  });
});

describe('validation', () => {
  it('signale chaque champ invalide d\'une mission', () => {
    const issues = validateStaffingInput(
      mission({
        billedDaysPerMonth: 25,
        consultants: 2.5,
        monthsPerYear: 13,
        startBonusPerConsultant: -1,
        participants: [{ id: 'p1', share: 0.9 }],
      }),
    );
    expect(issues.map((i) => i.field).sort()).toEqual(['billedDaysPerMonth', 'consultants', 'monthsPerYear', 'participants', 'startBonusPerConsultant']);
  });

  it('signale chaque champ invalide d\'un placement', () => {
    const issues = validateStaffingInput(
      placement({ annualSalary: -1, feeValue: 1.2, placementsPerYear: 0, priorBasis: -5, remuneration: { mode: 'TIERED', tiers: [] } }),
    );
    expect(issues.map((i) => i.field).sort()).toEqual(['annualSalary', 'feeValue', 'placementsPerYear', 'priorBasis', 'remuneration.tiers']);
    expect(simulateStaffingDeal(placement({ annualSalary: -1 })).ok).toBe(false);
  });
});
