/**
 * Résultat de la simulation ESN & recrutement, présenté comme un bordereau de commission :
 * honoraires du placement ou marge de la mission, détail ligne par ligne, prime de démarrage,
 * répartition, ce qui reste à l'entreprise, prochain palier et projection sur l'année.
 * Affichage uniquement : les montants viennent tels quels de simulateStaffingDeal.
 */
import type { CalculationLine, CommissionTier, SimulationIssue, StaffingSimulationResult } from '@shared/commission-engine';
import { formatEur, formatEurSmart, formatPercent } from '../../lib/format';
import { ProjectionChart, type ProjectionChartLabels } from '../simulator/ProjectionChart';
import type { EsnSimulatorState } from '../../simulator/esn-state';

const eur2 = (value: number) => formatEur(value, 2);
const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`;

function tierRange(tier?: CommissionTier): string {
  if (!tier) return '';
  return tier.max === null ? `au-delà de ${formatEur(tier.min)}` : `${formatEur(tier.min)} → ${formatEur(tier.max)}`;
}

/** Vocabulaire de la base selon le type d'affaire : honoraires, marge ou chiffre d'affaires. */
export function basisWords(state: Pick<EsnSimulatorState, 'kind' | 'basis'>) {
  if (state.kind === 'placement') {
    return { of: 'des honoraires HT', some: 'd’honoraires', cumulative: 'Honoraires cumulés', total: 'Honoraires HT' };
  }
  return state.basis === 'marge'
    ? { of: 'de la marge', some: 'de marge', cumulative: 'Marge cumulée', total: 'Marge sur l’année' }
    : { of: 'du CA', some: 'de chiffre d’affaires', cumulative: 'CA cumulé', total: 'CA sur l’année' };
}

function LineDetail({ line, state }: { line: CalculationLine; state: EsnSimulatorState }) {
  let title: string;
  let subtitle: string | null = null;
  let formula: string | null = null;

  switch (line.kind) {
    case 'TIER':
      title = (line.rate ?? 0) === 0 ? 'Sous le seuil (0 %)' : `Palier ${formatPercent(line.rate ?? 0)}`;
      subtitle = tierRange(line.tier);
      formula = `${formatEurSmart(line.base ?? 0)} × ${formatPercent(line.rate ?? 0)}`;
      break;
    case 'RETROACTIVE_CATCH_UP':
      title = 'Rattrapage rétroactif';
      subtitle = 'sur le déjà réalisé';
      formula = `${formatEur(line.base ?? 0)} × ${formatPercent(line.rate ?? 0)} d'écart de taux`;
      break;
    case 'PERCENTAGE':
      title = `${formatPercent(line.rate ?? 0)} ${basisWords(state).of}`;
      formula = `${formatEurSmart(line.base ?? 0)} × ${formatPercent(line.rate ?? 0)}`;
      break;
    case 'PER_UNIT':
      title = 'Forfait par consultant';
      formula = `${plural(line.base ?? 0, 'consultant')} × ${formatEurSmart(state.fixed)}`;
      break;
    default:
      title = 'Forfait par placement';
  }

  return (
    <li className="flex items-start justify-between gap-4 text-[0.9rem]">
      <div className="min-w-0">
        <p className="font-medium text-ink">
          {title}
          {subtitle && <span className="block font-normal text-muted sm:inline"><span className="hidden sm:inline"> · </span>{subtitle}</span>}
        </p>
        {formula && <p className="num mt-0.5 text-muted">{formula}</p>}
      </div>
      <p className="num shrink-0 font-semibold text-ink">{eur2(line.amount)}</p>
    </li>
  );
}

function Row({ label, hint, value, strong = false, muted = false, warn = false }: { label: string; hint?: string; value: string; strong?: boolean; muted?: boolean; warn?: boolean }) {
  return (
    <div className="leader text-[0.9rem]">
      <dt className={muted ? 'text-muted' : 'text-ink-soft'}>
        {label}
        {hint && <span className="num block text-[0.75rem] text-muted">{hint}</span>}
      </dt>
      <dd className={['num', warn ? 'font-semibold text-[#c2410c]' : strong ? 'font-semibold text-ink' : muted ? 'text-muted' : 'font-medium text-ink'].join(' ')}>{value}</dd>
    </div>
  );
}

const Divider = () => (
  <div className="relative my-5" aria-hidden="true">
    <div className="border-t-[1.5px] border-dashed border-line-strong" />
  </div>
);

interface Props {
  result: StaffingSimulationResult | null;
  issues: SimulationIssue[];
  state: EsnSimulatorState;
  actions?: React.ReactNode;
}

export function EsnResultsPanel({ result, issues, state, actions }: Props) {
  if (!result) {
    return (
      <div className="rounded-[1.4rem] border border-line bg-card p-6 shadow-[var(--shadow-slip)] sm:p-7">
        <p className="text-[0.7rem] font-semibold uppercase tracking-[0.16em] text-muted">Résultat</p>
        <p className="mt-3 font-display text-[1.35rem] leading-snug" style={{ fontWeight: 480 }}>
          Quelques valeurs sont à corriger pour lancer le calcul.
        </p>
        <ul className="mt-4 space-y-2" role="alert">
          {issues.map((issue) => (
            <li key={issue.field + issue.message} className="flex gap-2 text-[0.9rem] text-[#9a3412]">
              <span aria-hidden="true">•</span>
              {issue.message}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const { commission, startBonus, participants, firmShare, projection, mission, placement } = result;
  const isMission = result.kind === 'MISSION';
  const words = basisWords(state);
  const progress = commission.tierProgress;
  const multi = participants.length > 1;

  const chartLabels: ProjectionChartLabels = isMission
    ? {
        caption: (kind) => `Commission ${kind} de chaque mois de mission, depuis janvier`,
        event: 'Mois',
        cumulative: words.cumulative,
        cumulativeColumn: words.cumulative,
        details: 'Voir le détail mois par mois',
      }
    : {
        caption: (kind) => `Commission ${kind} de chaque placement, de janvier à décembre`,
        event: 'Placement',
        cumulative: words.cumulative,
        cumulativeColumn: `${words.cumulative} HT`,
        details: 'Voir le détail placement par placement',
      };
  const chartProjection = {
    sales: projection.points.map((p) => ({ index: p.index, cumulativeFees: p.cumulativeBasis, gross: p.amount, net: p.amount, reachedRate: p.reachedRate })),
  };

  return (
    <div className="rounded-[1.4rem] border border-line bg-card shadow-[var(--shadow-slip)]">
      <div className="px-6 pb-6 pt-6 sm:px-7">
        <div className="flex items-start justify-between gap-3">
          <p className="text-[0.7rem] font-semibold uppercase tracking-[0.16em] text-muted">Bordereau de commission</p>
          <span className="shrink-0 rounded-full border border-line-strong px-2.5 py-1 text-[0.68rem] font-semibold uppercase tracking-[0.08em] text-muted">
            {isMission ? 'Mission · récurrent' : 'Placement'}
          </span>
        </div>

        <dl className="mt-4 space-y-2">
          {placement && (
            <>
              <Row label="Salaire annuel brut du candidat" value={formatEur(placement.annualSalary)} muted />
              <Row
                label="Honoraires HT du placement"
                hint={placement.feeRateOfSalary !== null ? `soit ${formatPercent(Math.round(placement.feeRateOfSalary * 10000) / 10000)} du salaire` : undefined}
                value={eur2(placement.fees)}
                strong
              />
            </>
          )}
          {mission && (
            <>
              <Row
                label="CA mensuel"
                hint={`${formatEurSmart(state.tjm)} × ${String(state.days).replace('.', ',')} j × ${plural(state.consultants, 'consultant')}`}
                value={eur2(mission.monthlyRevenue)}
                muted
              />
              <Row label="Coût des consultants" value={`− ${eur2(mission.monthlyCost)}`} muted />
              <Row
                label="Marge brute mensuelle"
                hint={mission.marginRate !== null ? `taux de marge ${formatPercent(Math.round(mission.marginRate * 1000) / 1000)}` : undefined}
                value={eur2(mission.monthlyMargin)}
                strong={state.basis === 'marge'}
                warn={mission.monthlyMargin < 0}
              />
            </>
          )}
        </dl>
        {mission && mission.monthlyMargin < 0 && (
          <p className="mt-2 text-[0.78rem] text-[#9a3412]">Le coût du consultant dépasse le TJM : la mission perd de l’argent.</p>
        )}

        <Divider />

        <p className="text-[0.7rem] font-semibold uppercase tracking-[0.16em] text-muted">
          Détail du calcul{isMission ? ' · un mois de mission' : ''}
        </p>
        {commission.lines.length > 0 ? (
          <ol className="mt-3 space-y-3">
            {commission.lines.map((line, i) => (
              <LineDetail key={i} line={line} state={state} />
            ))}
          </ol>
        ) : (
          <p className="mt-3 text-[0.9rem] text-muted">Aucun palier atteint avec cette affaire.</p>
        )}

        <div className="mt-5 flex items-end justify-between gap-4 border-t-2 border-ink pt-4">
          <p className="pb-1 text-[0.9rem] font-semibold leading-snug">
            {isMission ? 'Commission mensuelle' : 'Commission du placement'}
            <span className="block text-[0.78rem] font-normal text-muted">
              {isMission ? 'brute, chaque mois de mission' : 'brute'}
              {multi ? ', à répartir' : ''}
            </span>
          </p>
          <p aria-live="polite" className="num font-display text-[2.1rem] leading-none tracking-tight" style={{ fontWeight: 520 }}>
            {formatEurSmart(commission.totalAmount)}
          </p>
        </div>

        {startBonus && (
          <dl className="mt-4 space-y-2">
            <Row
              label="Prime de démarrage, une fois"
              hint={`${plural(state.consultants, 'consultant')} × ${formatEurSmart(state.bonus)}`}
              value={`+ ${eur2(startBonus.totalAmount)}`}
            />
          </dl>
        )}

        {multi && (
          <div className="mt-5 rounded-xl bg-paper px-4 py-3">
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.16em] text-muted">Répartition{isMission ? ' par mois' : ''}</p>
            <table className="num mt-2 w-full text-[0.88rem]">
              <caption className="sr-only">Répartition de la commission entre les intervenants</caption>
              <tbody>
                {participants.map((p) => (
                  <tr key={p.id} className="align-top">
                    <th scope="row" className="py-1 text-left font-medium text-ink">
                      {p.label} <span className="font-normal text-muted">· {formatPercent(p.share)}</span>
                    </th>
                    <td className="py-1 text-right font-semibold text-ink">
                      {eur2(p.amount)}
                      {p.startBonus > 0 && <span className="block text-[0.75rem] font-normal text-muted">+ {eur2(p.startBonus)} de prime</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <dl className="mt-5 space-y-2">
          <Row label={isMission ? 'Marge restante pour l’ESN, par mois' : 'Reste au cabinet (HT)'} value={eur2(firmShare)} warn={firmShare < 0} />
        </dl>

        <p className="mt-4 text-[0.78rem] leading-snug text-muted">
          Montant brut avant cotisations salariales, ou hors taxes à facturer pour un indépendant.
        </p>
      </div>

      {/* Prochain palier */}
      {progress && (
        <div className="mx-3 rounded-2xl bg-lime-soft px-4 py-4 sm:mx-4 sm:px-5">
          {progress.nextTier && progress.remainingToNextTier !== null ? (
            <>
              <p className="text-[0.88rem] leading-snug text-ink">
                Encore <strong className="num font-semibold">{formatEur(progress.remainingToNextTier)}</strong> {words.some} pour passer à{' '}
                <strong className="font-semibold">{formatPercent(progress.nextTier.rate)}</strong>
              </p>
              <div
                className="relative mt-3 h-2.5 rounded-full bg-[#dfe6c4]"
                role="img"
                aria-label={`Progression vers le prochain palier : ${Math.round(progress.progressToNextTier * 100)} %`}
              >
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-ink transition-[width] duration-500 ease-out"
                  style={{ width: `${Math.max(4, progress.progressToNextTier * 100)}%` }}
                >
                  <span className="absolute -right-2 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full border-2 border-ink bg-lime" />
                </div>
              </div>
              <div className="num mt-2 flex justify-between text-[0.75rem] text-muted">
                <span>{formatEur(progress.currentTier?.min ?? 0)}</span>
                <span>{formatEur(progress.nextTier.min)}</span>
              </div>
            </>
          ) : (
            <p className="text-[0.88rem] leading-snug text-ink">
              <strong className="font-semibold">Dernier palier atteint</strong> ({formatPercent(progress.currentTier?.rate ?? 0)}) avec{' '}
              <span className="num">{formatEur(progress.cumulativeBasis)}</span> {words.some} cumulés.
            </p>
          )}
        </div>
      )}

      {/* Projection annuelle */}
      <div className="px-6 pb-6 pt-6 sm:px-7">
        <p className="text-[0.7rem] font-semibold uppercase tracking-[0.16em] text-muted">Projection sur une année</p>
        <p className="mt-2 text-[0.9rem] leading-snug text-ink-soft">
          {isMission ? (
            <>
              Si la mission tourne <strong className="text-ink">{state.months} mois</strong> dans l'année, en partant de janvier :
            </>
          ) : (
            <>
              À ce rythme, sur <strong className="text-ink">{plural(state.placements, 'placement')}</strong> comparable
              {state.placements > 1 ? 's' : ''} dans l'année :
            </>
          )}
        </p>
        <dl className="mt-3 grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-paper px-3.5 py-3">
            <dt className="text-[0.75rem] text-muted">{words.total}</dt>
            <dd className="num mt-1 text-[1.05rem] font-semibold text-ink">{formatEur(projection.totalBasis)}</dd>
          </div>
          <div className="rounded-xl bg-paper px-3.5 py-3">
            <dt className="text-[0.75rem] text-muted">Rémunération brute{multi ? ' (équipe)' : ''}</dt>
            <dd className="num mt-1 text-[1.05rem] font-semibold text-ink">{formatEur(projection.total)}</dd>
          </div>
        </dl>
        <p className="mt-2 text-[0.78rem] text-muted">
          Soit <span className="num">{formatPercent(Math.round(projection.effectiveRate * 1000) / 1000)}</span> {words.of} en moyenne
          {projection.startBonus > 0 && (
            <>
              , plus <span className="num">{formatEur(projection.startBonus)}</span> de prime de démarrage
            </>
          )}
          .
        </p>
        <ProjectionChart projection={chartProjection} showNet={false} labels={chartLabels} />
      </div>

      {actions && <div className="border-t border-line px-6 py-5 sm:px-7">{actions}</div>}
    </div>
  );
}
