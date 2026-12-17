/**
 * Simulateur de commission ESN & recrutement (îlot React). Recalcul instantané à chaque saisie,
 * dans le navigateur, sans aucun appel réseau. Les paramètres sont gardés dans l'URL pour
 * recharger ou partager la simulation.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { simulateStaffingDeal, type StaffingSimulationResult } from '@shared/commission-engine';
import {
  DEFAULT_FOR_KIND,
  DEFAULT_STATE,
  MAX_PARTICIPANTS,
  MAX_TIERS,
  ROLES,
  SCENARIOS,
  SPLIT_ROLES,
  URL_KEYS,
  cloneState,
  decodeState,
  encodeState,
  evenShares,
  toStaffingInput,
  type DealKind,
  type EsnSimulatorState,
} from '../../simulator/esn-state';
import { formatEurSmart, formatPercent } from '../../lib/format';
import { AddButton, ChoiceCards, FormSection, IconButton, NumberField, RemoveIcon, Segmented, SelectField } from '../simulator/fields';
import { EsnResultsPanel, basisWords } from './EsnResultsPanel';
import { LeadDialog } from '../lead/LeadDialog';
import type { LeadSimulation } from '../../lib/lead/sources';
import { DEMO_HREF_ESN } from '../../lib/site';
import { withoutAttribution } from '../../lib/attribution';

function writeUrl(state: EsnSimulatorState | null) {
  const params = new URLSearchParams(window.location.search);
  URL_KEYS.forEach((key) => params.delete(key));
  const others = params.toString();
  const sim = state ? encodeState(state) : '';
  const query = [sim, others].filter(Boolean).join('&');
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
}

const sameState = (a: EsnSimulatorState, b: EsnSimulatorState) => JSON.stringify(a) === JSON.stringify(b);

/** Simulation jointe à une demande de PDF : le générateur PDF n'est chargé qu'au téléchargement. */
function leadSimulation(state: EsnSimulatorState, result: StaffingSimulationResult): LeadSimulation {
  return {
    query: encodeState(state),
    downloadPdf: async (link) => {
      const { downloadEsnSimulationPdf } = await import('../../lib/pdf/esn-simulation-pdf');
      await downloadEsnSimulationPdf(state, result, link);
    },
  };
}

export default function EsnSimulator() {
  const [state, setState] = useState<EsnSimulatorState>(() => cloneState(DEFAULT_STATE));
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [resultVisible, setResultVisible] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);
  const touched = useRef(false);
  const hydrated = useRef(false);

  // Barre de résumé mobile : affichée seulement tant que le bordereau est plus bas dans la page
  useEffect(() => {
    const node = resultRef.current;
    if (!node) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      setResultVisible(node.getBoundingClientRect().top < window.innerHeight * 0.85);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  // Au chargement : reprendre la simulation contenue dans l'URL (lien partagé, rechargement)
  useEffect(() => {
    const fromUrl = decodeState(window.location.search);
    if (!sameState(fromUrl, DEFAULT_STATE)) setState(fromUrl);
    hydrated.current = true;
  }, []);

  // Après chaque modification par l'utilisateur : mettre l'URL à jour (sans recharger la page)
  useEffect(() => {
    if (!hydrated.current || !touched.current) return;
    const timer = window.setTimeout(() => writeUrl(state), 250);
    return () => window.clearTimeout(timer);
  }, [state]);

  const update = (patch: Partial<EsnSimulatorState> | ((s: EsnSimulatorState) => EsnSimulatorState)) => {
    touched.current = true;
    setState((prev) => (typeof patch === 'function' ? patch(cloneState(prev)) : { ...prev, ...patch }));
  };

  const outcome = useMemo(() => simulateStaffingDeal(toStaffingInput(state)), [state]);
  const result = outcome.ok ? outcome.result : null;
  const issues = outcome.ok ? [] : outcome.issues;
  const issueFor = (field: string) => issues.find((i) => i.field === field)?.message;
  const activeScenario = SCENARIOS.find((s) => sameState(s.state, state))?.id ?? null;
  const sharesTotal = Math.round(state.participants.reduce((sum, p) => sum + p.share, 0) * 100) / 100;
  const isMission = state.kind === 'mission';
  const words = basisWords(state);

  // Changer de type d'affaire : on repart de l'exemple de ce type (les paliers d'un cabinet
  // n'ont pas de sens appliqués à la marge d'une ESN)
  const changeKind = (kind: DealKind) => {
    if (kind !== state.kind) update(() => cloneState(DEFAULT_FOR_KIND[kind]));
  };

  const copyLink = async () => {
    writeUrl(state);
    try {
      // Lien partagé sans les paramètres de campagne : un collègue n'est pas attribué à l'email d'un autre
      await navigator.clipboard.writeText(withoutAttribution(window.location.href));
      setCopied('copied');
    } catch {
      setCopied('failed');
    }
    window.setTimeout(() => setCopied('idle'), 3500);
  };

  const reset = () => {
    touched.current = false;
    setState(cloneState(DEFAULT_STATE));
    writeUrl(null);
  };

  const remLabels = {
    pct: isMission ? (state.basis === 'marge' ? '% de la marge' : '% du CA') : '% des honoraires',
    fix: isMission ? 'Forfait / consultant' : 'Forfait',
  };

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_25.5rem] lg:gap-10">
      {/* ═══ Saisie ═══ */}
      <div className="min-w-0 space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-[0.85rem] font-medium text-muted">Partir d'un exemple :</span>
          {SCENARIOS.map((scenario) => (
            <button
              key={scenario.id}
              type="button"
              title={scenario.description}
              aria-pressed={activeScenario === scenario.id}
              onClick={() => update(() => cloneState(scenario.state))}
              className={[
                'rounded-full border px-3.5 py-1.5 text-[0.85rem] font-medium transition-colors',
                activeScenario === scenario.id
                  ? 'border-ink bg-ink text-paper'
                  : 'border-line-strong bg-card text-ink-soft hover:border-ink hover:text-ink',
              ].join(' ')}
            >
              {scenario.label}
            </button>
          ))}
          <button
            type="button"
            onClick={reset}
            className="ml-auto inline-flex items-center gap-1.5 rounded-full px-2 py-1.5 text-[0.85rem] font-medium text-muted transition-colors hover:text-ink"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2.5v3h3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Réinitialiser
          </button>
        </div>

        {/* 1. Le type d'affaire */}
        <FormSection step={1} title="Le type d'affaire">
          <ChoiceCards
            legend="Que voulez-vous simuler ?"
            columns={2}
            value={state.kind}
            onChange={changeKind}
            options={[
              { value: 'mission', label: 'Mission en régie (ESN)', description: 'Une marge chaque mois, tant que le consultant est en mission.' },
              { value: 'placement', label: 'Placement (recrutement)', description: 'Des honoraires facturés une fois, à l’embauche du candidat.' },
            ]}
          />
        </FormSection>

        {/* 2. L'affaire */}
        {isMission ? (
          <FormSection step={2} title="La mission">
            <div className="grid gap-5 sm:grid-cols-2">
              <NumberField label="TJM de vente (HT)" suffix="€/j" value={state.tjm} min={0} onChange={(tjm) => update({ tjm })} error={issueFor('dailyRate')} />
              <NumberField
                label="Coût journalier du consultant"
                suffix="€/j"
                value={state.cost}
                min={0}
                onChange={(cost) => update({ cost })}
                error={issueFor('dailyCost')}
                hint="Salaire chargé ramené à la journée, ou TJM d’achat d’un freelance."
              />
              <NumberField
                label="Jours facturés par mois"
                suffix="jours"
                value={state.days}
                min={0}
                max={23}
                onChange={(days) => update({ days })}
                error={issueFor('billedDaysPerMonth')}
              />
              <NumberField
                label="Consultants en mission"
                value={state.consultants}
                integer
                min={1}
                max={100}
                onChange={(consultants) => update({ consultants })}
                error={issueFor('consultants')}
                hint="Un consultant, ou tout un portefeuille au même tarif moyen."
              />
            </div>
            {result?.mission && (
              <p
                className={[
                  'rounded-xl px-3.5 py-2.5 text-[0.85rem] leading-snug',
                  result.mission.monthlyMargin < 0 ? 'bg-[#fff1e8] text-[#9a3412]' : 'bg-paper text-ink-soft',
                ].join(' ')}
              >
                Soit <strong className="num text-ink">{formatEurSmart(result.mission.monthlyRevenue)}</strong> de CA par mois, et{' '}
                <strong className="num text-ink">{formatEurSmart(result.mission.monthlyMargin)}</strong> de marge brute
                {result.mission.marginRate !== null && (
                  <> ({formatPercent(Math.round(result.mission.marginRate * 1000) / 1000)})</>
                )}
                .
              </p>
            )}
          </FormSection>
        ) : (
          <FormSection step={2} title="Le placement">
            <div className="grid gap-5 sm:grid-cols-2">
              <NumberField
                label="Salaire annuel brut du candidat"
                suffix="€"
                value={state.salary}
                min={0}
                onChange={(salary) => update({ salary })}
                error={issueFor('annualSalary')}
              />
              <div>
                <NumberField
                  label="Honoraires du cabinet (HT)"
                  suffix={state.feeUnit === 'pct' ? '%' : '€'}
                  value={state.fee}
                  min={0}
                  onChange={(fee) => update({ fee })}
                  error={issueFor('feeValue')}
                />
                <div className="mt-2">
                  <Segmented
                    legend="Honoraires exprimés en"
                    hideLegend
                    size="sm"
                    value={state.feeUnit}
                    onChange={(feeUnit) =>
                      // Conversion de la valeur saisie pour garder le même montant d'honoraires
                      update({
                        feeUnit,
                        fee:
                          feeUnit === 'eur'
                            ? Math.round((state.salary * state.fee) / 100)
                            : state.salary > 0
                              ? Math.round((state.fee / state.salary) * 10000) / 100
                              : DEFAULT_FOR_KIND.placement.fee,
                      })
                    }
                    options={[
                      { value: 'pct', label: '% du salaire' },
                      { value: 'eur', label: 'Montant en €' },
                    ]}
                  />
                </div>
              </div>
            </div>
            {result?.placement && (
              <p className="rounded-xl bg-paper px-3.5 py-2.5 text-[0.85rem] leading-snug text-ink-soft">
                Soit <strong className="num text-ink">{formatEurSmart(result.placement.fees)} HT</strong> d'honoraires, base de la commission.
              </p>
            )}
          </FormSection>
        )}

        {/* 3. La rémunération */}
        <FormSection step={3} title="La rémunération du commercial">
          {isMission && state.rem !== 'fix' && (
            <Segmented
              legend="Calculée sur"
              value={state.basis}
              onChange={(basis) => update({ basis })}
              options={[
                { value: 'marge', label: 'La marge brute' },
                { value: 'ca', label: 'Le chiffre d’affaires' },
              ]}
            />
          )}
          <Segmented
            legend={isMission ? 'Chaque mois de mission' : 'Mode de rémunération'}
            value={state.rem}
            onChange={(rem) => update({ rem })}
            options={[
              { value: 'pal', label: 'Paliers' },
              { value: 'pct', label: remLabels.pct },
              { value: 'fix', label: remLabels.fix },
            ]}
          />

          {state.rem === 'pct' && (
            <NumberField
              label={isMission ? `Part ${words.of} reversée chaque mois` : 'Part des honoraires HT reversée'}
              suffix="%"
              value={state.rate}
              min={0}
              onChange={(rate) => update({ rate })}
              error={issueFor('remuneration.rate')}
              className="sm:max-w-xs"
            />
          )}

          {state.rem === 'fix' && (
            <NumberField
              label={isMission ? 'Forfait par consultant et par mois' : 'Forfait par placement'}
              suffix="€"
              value={state.fixed}
              min={0}
              onChange={(fixed) => update({ fixed })}
              error={issueFor('remuneration.fixedAmount')}
              className="sm:max-w-xs"
            />
          )}

          {state.rem === 'pal' && (
            <>
              <fieldset>
                <legend className="mb-2 text-[0.88rem] font-medium text-ink">
                  Grille de paliers ({isMission ? (state.basis === 'marge' ? 'marge cumulée' : 'CA cumulé') : 'honoraires HT cumulés'} dans l'année)
                </legend>
                <div className="overflow-hidden rounded-xl border border-line-strong">
                  <div className="grid grid-cols-[1fr_1fr_2.5rem] gap-2 bg-paper px-3 py-2 text-[0.75rem] font-semibold uppercase tracking-[0.08em] text-muted sm:grid-cols-[1.3fr_1fr_2.5rem]">
                    <span>À partir de</span>
                    <span>Taux</span>
                    <span className="sr-only">Supprimer</span>
                  </div>
                  <ol className="divide-y divide-line">
                    {state.tiers.map((tier, index) => (
                      <li key={index} className="grid grid-cols-[1fr_1fr_2.5rem] items-center gap-2 px-3 py-2 sm:grid-cols-[1.3fr_1fr_2.5rem]">
                        <NumberField
                          label={`Palier ${index + 1} : à partir de`}
                          hideLabel
                          suffix="€"
                          value={tier.from}
                          min={0}
                          onChange={(from) => update((s) => ({ ...s, tiers: s.tiers.map((t, i) => (i === index ? { ...t, from } : t)) }))}
                        />
                        <NumberField
                          label={`Palier ${index + 1} : taux`}
                          hideLabel
                          suffix="%"
                          value={tier.rate}
                          min={0}
                          onChange={(rate) => update((s) => ({ ...s, tiers: s.tiers.map((t, i) => (i === index ? { ...t, rate } : t)) }))}
                        />
                        {state.tiers.length > 1 ? (
                          <IconButton label={`Supprimer le palier ${index + 1}`} onClick={() => update((s) => ({ ...s, tiers: s.tiers.filter((_, i) => i !== index) }))}>
                            <RemoveIcon />
                          </IconButton>
                        ) : (
                          <span />
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
                {issueFor('remuneration.tiers') && (
                  <p className="mt-2 text-[0.8rem] font-medium text-[#c2410c]">{issueFor('remuneration.tiers')}</p>
                )}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <AddButton
                    disabled={state.tiers.length >= MAX_TIERS}
                    onClick={() =>
                      update((s) => {
                        const last = [...s.tiers].sort((a, b) => a.from - b.from).pop();
                        const step = s.kind === 'mission' ? { amount: 60000, rate: 2 } : { amount: 30000, rate: 5 };
                        const from = last ? last.from + step.amount : 0;
                        return { ...s, tiers: [...s.tiers, { from, rate: last ? Math.min(100, last.rate + step.rate) : 5 }] };
                      })
                    }
                  >
                    Ajouter un palier
                  </AddButton>
                  <p className="text-[0.78rem] text-muted">Un palier à 0 % sert de seuil de déclenchement.</p>
                </div>
              </fieldset>

              <ChoiceCards
                legend="Comment s'appliquent les paliers ?"
                value={state.tierMode}
                onChange={(tierMode) => update({ tierMode })}
                options={[
                  { value: 'tranche', label: 'Par tranche', description: 'Chaque tranche est payée à son propre taux.' },
                  { value: 'atteint', label: 'Au taux atteint', description: 'Toute l’affaire au taux du palier atteint, sans effet rétroactif.' },
                  { value: 'retro', label: 'Rétroactif', description: 'En changeant de palier, tout le cumul de l’année passe au nouveau taux.' },
                ]}
              />

              <NumberField
                label={
                  isMission
                    ? state.basis === 'marge'
                      ? 'Marge déjà réalisée depuis janvier'
                      : 'CA déjà réalisé depuis janvier'
                    : 'Honoraires HT déjà facturés depuis janvier'
                }
                suffix="€"
                value={state.prior}
                min={0}
                onChange={(prior) => update({ prior })}
                hint="Sert à situer le palier atteint. Laissez 0 pour un début d’année."
                error={issueFor('priorBasis')}
                className="sm:max-w-sm"
              />
            </>
          )}

          {isMission && (
            <NumberField
              label="Prime de démarrage, par consultant"
              suffix="€"
              value={state.bonus}
              min={0}
              onChange={(bonus) => update({ bonus })}
              error={issueFor('startBonusPerConsultant')}
              hint="Versée une fois, à la signature ou au démarrage de la mission. Laissez 0 s’il n’y en a pas."
              className="sm:max-w-sm"
            />
          )}
        </FormSection>

        {/* 4. Partage */}
        <FormSection step={4} title="Partage de l'affaire">
          <fieldset>
            <legend className="mb-2 text-[0.88rem] font-medium text-ink">Intervenants</legend>
            <ul className="space-y-2">
              {state.participants.map((participant, index) => (
                <li key={index} className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_2.5rem] items-center gap-2">
                  <SelectField
                    label={`Rôle de l'intervenant ${index + 1}`}
                    hideLabel
                    value={participant.role}
                    options={ROLES}
                    onChange={(role) => update((s) => ({ ...s, participants: s.participants.map((p, i) => (i === index ? { ...p, role } : p)) }))}
                  />
                  <NumberField
                    label={`Part de l'intervenant ${index + 1}`}
                    hideLabel
                    suffix="%"
                    value={participant.share}
                    min={0}
                    max={100}
                    onChange={(share) => update((s) => ({ ...s, participants: s.participants.map((p, i) => (i === index ? { ...p, share } : p)) }))}
                  />
                  {state.participants.length > 1 ? (
                    <IconButton
                      label={`Retirer l'intervenant ${index + 1}`}
                      onClick={() =>
                        update((s) => {
                          const participants = s.participants.filter((_, i) => i !== index);
                          const shares = evenShares(participants.length);
                          return { ...s, participants: participants.map((p, i) => ({ ...p, share: shares[i] })) };
                        })
                      }
                    >
                      <RemoveIcon />
                    </IconButton>
                  ) : (
                    <span />
                  )}
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <AddButton
                disabled={state.participants.length >= MAX_PARTICIPANTS}
                onClick={() =>
                  update((s) => {
                    const participants =
                      s.participants.length === 1
                        ? SPLIT_ROLES[s.kind].map((role) => ({ role, share: 0 }))
                        : [...s.participants, { role: 'apporteur' as const, share: 0 }];
                    const shares = evenShares(participants.length);
                    return { ...s, participants: participants.map((p, i) => ({ ...p, share: shares[i] })) };
                  })
                }
              >
                Partager l'affaire
              </AddButton>
              {state.participants.length > 1 ? (
                <p className={['num text-[0.8rem]', issueFor('participants') ? 'font-medium text-[#c2410c]' : 'text-muted'].join(' ')}>
                  Total : {sharesTotal.toLocaleString('fr-FR')} %{issueFor('participants') ? ' (doit faire 100 %)' : ''}
                </p>
              ) : (
                <p className="text-[0.78rem] text-muted">
                  {isMission ? 'Ingénieur d’affaires et recruteur, hunter et account manager…' : 'Business et recrutement, apporteur…'}
                </p>
              )}
            </div>
          </fieldset>
        </FormSection>

        {/* 5. Projection */}
        <FormSection step={5} title="Projection sur l'année">
          {isMission ? (
            <NumberField
              label="Mois de mission facturés dans l'année"
              value={state.months}
              integer
              min={1}
              max={12}
              onChange={(months) => update({ months })}
              error={issueFor('monthsPerYear')}
              hint="Pour estimer la rémunération de l’année, en partant de janvier."
              className="sm:max-w-xs"
            />
          ) : (
            <NumberField
              label="Placements comparables par an"
              value={state.placements}
              integer
              min={1}
              max={100}
              onChange={(placements) => update({ placements })}
              error={issueFor('placementsPerYear')}
              hint="Pour estimer la rémunération annuelle à ce rythme, en partant de janvier."
              className="sm:max-w-xs"
            />
          )}
        </FormSection>
      </div>

      {/* ═══ Résultat ═══ */}
      <div
        id="resultat"
        ref={resultRef}
        className="min-w-0 scroll-mt-20 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:self-start lg:overflow-y-auto lg:overscroll-contain lg:pb-2 lg:[scrollbar-width:thin]"
      >
        <EsnResultsPanel
          result={result}
          issues={issues}
          state={state}
          actions={
            <div className="space-y-4">
              <LeadDialog source="simulateur-esn" simulation={result ? leadSimulation(state, result) : null} />
              <button
                type="button"
                onClick={copyLink}
                className="inline-flex items-center gap-2 text-[0.88rem] font-semibold text-primary-700 transition-colors hover:text-primary-900"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                  <path
                    d="M6.5 9.5l3-3M7 4.5l1.2-1.2a2.6 2.6 0 0 1 3.7 3.7L10.7 8.2M9 11.5l-1.2 1.2a2.6 2.6 0 0 1-3.7-3.7L5.3 7.8"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                </svg>
                <span aria-live="polite">
                  {copied === 'copied'
                    ? 'Lien copié !'
                    : copied === 'failed'
                      ? "Copiez l'adresse de la page : elle contient votre simulation"
                      : 'Copier le lien de cette simulation'}
                </span>
              </button>
              {/* Appel secondaire, volontairement discret */}
              <p className="border-t border-line pt-4 text-[0.85rem] leading-snug text-muted">
                Vous gérez une équipe ?{' '}
                <a href={DEMO_HREF_ESN} className="font-semibold text-ink underline decoration-lime decoration-2 underline-offset-4 hover:decoration-ink">
                  Automatiser ce calcul pour tous vos commerciaux
                </a>
              </p>
            </div>
          }
        />
      </div>

      {/* Barre de résumé mobile : le résultat reste visible pendant la saisie */}
      {result && (
        <a
          href="#resultat"
          aria-hidden={resultVisible ? true : undefined}
          tabIndex={resultVisible ? -1 : undefined}
          className={[
            'fixed inset-x-3 z-30 flex items-center justify-between gap-3 rounded-2xl bg-ink px-4 py-3 text-paper shadow-[var(--shadow-slip)] transition-all duration-300 lg:hidden',
            resultVisible ? 'pointer-events-none translate-y-4 opacity-0' : 'opacity-100',
          ].join(' ')}
          style={{ bottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}
        >
          <span className="text-[0.85rem] text-paper/75">
            {isMission ? 'Commission / mois' : 'Commission'}
            <span className="num ml-2 font-display text-[1.25rem] text-paper" style={{ fontWeight: 520 }}>
              {formatEurSmart(result.commission.totalAmount)}
            </span>
          </span>
          <span className="flex items-center gap-1.5 text-[0.82rem] font-semibold text-lime">
            Voir le détail
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M7 2.5v9M3 7.5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </a>
      )}
    </div>
  );
}
