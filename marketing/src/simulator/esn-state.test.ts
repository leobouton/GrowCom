import { describe, it, expect } from 'vitest';
import { simulateStaffingDeal } from '@shared/commission-engine';
import {
  DEFAULT_MISSION_STATE,
  DEFAULT_PLACEMENT_STATE,
  DEFAULT_STATE,
  SCENARIOS,
  cloneState,
  decodeState,
  encodeState,
  evenShares,
  toStaffingInput,
} from './esn-state';

describe('URL de simulation ESN & recrutement', () => {
  it('aller-retour sans perte pour chaque scénario', () => {
    for (const scenario of SCENARIOS) {
      expect(decodeState(encodeState(scenario.state))).toEqual(scenario.state);
    }
  });

  it('les séparateurs restent lisibles et seuls les champs utiles sont écrits', () => {
    const mission = encodeState(DEFAULT_MISSION_STATE);
    expect(mission).toContain('type=mission');
    expect(mission).toContain('pal=0-5_60000-7_120000-10');
    expect(mission).not.toContain('sal=');
    expect(mission).not.toContain('%');

    const placement = encodeState(DEFAULT_PLACEMENT_STATE);
    expect(placement).toContain('type=placement');
    expect(placement).toContain('sal=55000');
    expect(placement).not.toContain('tjm=');
  });

  it('URL sans paramètre de simulation → valeurs par défaut', () => {
    expect(decodeState('?utm_source=email')).toEqual(DEFAULT_STATE);
    expect(decodeState('')).toEqual(DEFAULT_STATE);
  });

  it('le type d\'affaire choisit les valeurs par défaut des champs absents', () => {
    const state = decodeState('?type=placement&sal=48000');
    expect(state.kind).toBe('placement');
    expect(state.salary).toBe(48000);
    expect(state.tiers).toEqual(DEFAULT_PLACEMENT_STATE.tiers);
    expect(state.participants).toEqual(DEFAULT_PLACEMENT_STATE.participants);
  });

  it('paramètres invalides ignorés un par un, le reste est conservé', () => {
    const state = decodeState('?type=inconnu&tjm=abc&cout=500&rem=x&base=autre&parts=pirate-50_recruteur-100');
    expect(state.kind).toBe('mission');
    expect(state.tjm).toBe(DEFAULT_MISSION_STATE.tjm);
    expect(state.cost).toBe(500);
    expect(state.rem).toBe(DEFAULT_MISSION_STATE.rem);
    expect(state.basis).toBe('marge');
    expect(state.participants).toEqual([{ role: 'recruteur', share: 100 }]);
  });

  it('valeurs décimales conservées', () => {
    const state = cloneState(DEFAULT_MISSION_STATE);
    state.days = 18.5;
    state.tiers = [{ from: 0, rate: 4.5 }];
    expect(decodeState(encodeState(state))).toMatchObject({ days: 18.5, tiers: [{ from: 0, rate: 4.5 }] });
  });
});

describe('conversion vers le moteur', () => {
  it('chaque scénario donne une simulation valide', () => {
    for (const scenario of SCENARIOS) {
      const outcome = simulateStaffingDeal(toStaffingInput(scenario.state));
      expect(outcome.ok, scenario.id).toBe(true);
    }
  });

  it('exemple par défaut : 731,60 € de commission par mois de mission', () => {
    const outcome = simulateStaffingDeal(toStaffingInput(DEFAULT_MISSION_STATE));
    if (!outcome.ok) throw new Error('invalide');
    expect(outcome.result.mission?.monthlyMargin).toBe(11880);
    expect(outcome.result.commission.totalAmount).toBe(731.6);
    expect(outcome.result.startBonus?.totalAmount).toBe(900);
  });

  it('unités humaines converties (20 % → 0,2 ; montant en € gardé tel quel)', () => {
    const input = toStaffingInput({ ...DEFAULT_PLACEMENT_STATE, feeUnit: 'eur', fee: 9000 });
    expect(input).toMatchObject({ kind: 'PLACEMENT', feeMode: 'AMOUNT', feeValue: 9000 });
    expect(toStaffingInput(DEFAULT_PLACEMENT_STATE)).toMatchObject({ feeMode: 'PERCENT_OF_SALARY', feeValue: 0.2 });
  });

  it('parts égales qui totalisent 100', () => {
    expect(evenShares(2)).toEqual([50, 50]);
    expect(evenShares(3).reduce((a, b) => a + b, 0)).toBeCloseTo(100, 10);
  });
});
