/**
 * PDF du calcul ESN & recrutement, généré dans le navigateur à partir du résultat du moteur partagé.
 * jsPDF n'est chargé qu'au moment du téléchargement : rien ne pèse sur le chargement de la page.
 */
import type { CalculationLine, CommissionTier, StaffingSimulationResult } from '@shared/commission-engine';
import type { EsnSimulatorState } from '../../simulator/esn-state';
import { ROUTES } from '../site';
import { formatEur, formatEurSmart, formatPercent } from '../format';
import { COLORS, PAGE, drawFooters, drawHeader, ensureSpace, fill, ink, leaderRow, paragraph, pdfText, sectionTitle, stroke } from './pdf-kit';

const eur2 = (value: number) => formatEur(value, 2);
const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`;
const TIER_MODE_LABELS = {
  tranche: 'par tranche (chaque tranche à son taux)',
  atteint: 'au taux atteint, sans effet rétroactif',
  retro: 'au taux atteint, avec effet rétroactif',
} as const;

function tierRange(tier?: CommissionTier): string {
  if (!tier) return '';
  return tier.max === null ? `au-delà de ${formatEur(tier.min)}` : `de ${formatEur(tier.min)} à ${formatEur(tier.max)}`;
}

function basisOf(state: EsnSimulatorState): { of: string; some: string; cumul: string } {
  if (state.kind === 'placement') return { of: 'des honoraires HT', some: 'd’honoraires', cumul: 'les honoraires HT cumulés' };
  return state.basis === 'marge'
    ? { of: 'de la marge', some: 'de marge', cumul: 'la marge cumulée' }
    : { of: 'du CA', some: 'de chiffre d’affaires', cumul: 'le CA cumulé' };
}

function describeLine(line: CalculationLine, state: EsnSimulatorState): [string, string] {
  const formula = `${formatEurSmart(line.base ?? 0)} x ${formatPercent(line.rate ?? 0)}`;
  switch (line.kind) {
    case 'TIER':
      return [(line.rate ?? 0) === 0 ? `Sous le seuil (${tierRange(line.tier)})` : `Palier ${formatPercent(line.rate ?? 0)} (${tierRange(line.tier)})`, formula];
    case 'RETROACTIVE_CATCH_UP':
      return ['Rattrapage rétroactif sur le déjà réalisé', formula];
    case 'PERCENTAGE':
      return [`${formatPercent(line.rate ?? 0)} ${basisOf(state).of}`, formula];
    case 'PER_UNIT':
      return ['Forfait par consultant', `${plural(line.base ?? 0, 'consultant')} x ${formatEurSmart(state.fixed)}`];
    default:
      return ['Forfait par placement', ''];
  }
}

export async function downloadEsnSimulationPdf(state: EsnSimulatorState, result: StaffingSimulationResult, link: string): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const isMission = result.kind === 'MISSION';
  const label = 'Simulation de commission';
  const today = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  const multi = result.participants.length > 1;
  const words = basisOf(state);
  doc.setProperties({ title: 'Simulation de commission ESN et recrutement', author: 'GrowCom', creator: 'growcom.fr' });

  let y = drawHeader(doc, `${label} · ${today}`);

  // Montant principal
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  ink(doc, COLORS.muted);
  doc.text(pdfText(isMission ? 'Commission par mois de mission' : 'Commission du placement'), PAGE.margin, y);
  doc.setFont('times', 'normal');
  doc.setFontSize(30);
  ink(doc, COLORS.ink);
  doc.text(pdfText(formatEurSmart(result.commission.totalAmount)), PAGE.margin, y + 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  ink(doc, COLORS.muted);
  const nature = isMission ? 'Brut, versé chaque mois tant que la mission tourne' : 'Brut, avant cotisations salariales';
  const bonus = result.startBonus ? `, plus ${formatEurSmart(result.startBonus.totalAmount)} de prime de démarrage` : '';
  doc.text(pdfText(`${nature}${bonus}`), PAGE.margin, y + 18);
  y += 28;

  // L'affaire
  if (result.placement) {
    y = sectionTitle(doc, y, 'Le placement');
    y = leaderRow(doc, y + 1, 'Salaire annuel brut du candidat', formatEur(result.placement.annualSalary));
    if (state.feeUnit === 'pct') y = leaderRow(doc, y, 'Honoraires du cabinet', `${formatPercent(state.fee / 100)} du salaire`);
    y = leaderRow(doc, y, 'Honoraires HT (base de la commission)', eur2(result.placement.fees), { bold: true });
  }
  if (result.mission) {
    y = sectionTitle(doc, y, 'La mission, par mois');
    y = leaderRow(doc, y + 1, 'TJM de vente (HT)', formatEurSmart(state.tjm));
    y = leaderRow(doc, y, 'Coût journalier du consultant', formatEurSmart(state.cost));
    y = leaderRow(doc, y, 'Jours facturés par mois', String(state.days).replace('.', ','));
    y = leaderRow(doc, y, 'Consultants en mission', String(state.consultants));
    y = leaderRow(doc, y, 'Chiffre d’affaires mensuel', eur2(result.mission.monthlyRevenue), { bold: state.basis === 'ca' });
    y = leaderRow(doc, y, 'Coût mensuel des consultants', `- ${eur2(result.mission.monthlyCost)}`);
    const rate = result.mission.marginRate !== null ? ` (${formatPercent(Math.round(result.mission.marginRate * 1000) / 1000)})` : '';
    y = leaderRow(doc, y, `Marge brute mensuelle${rate}`, eur2(result.mission.monthlyMargin), { bold: state.basis === 'marge' });
  }
  y += 4;

  // La règle
  y = sectionTitle(doc, y, 'La règle de rémunération');
  if (state.rem === 'pct') y = paragraph(doc, y + 1, `${formatPercent(state.rate / 100)} ${words.of}${isMission ? ', chaque mois de mission' : ''}.`);
  if (state.rem === 'fix') y = paragraph(doc, y + 1, isMission ? `Forfait de ${formatEurSmart(state.fixed)} par consultant et par mois de mission.` : `Forfait de ${formatEurSmart(state.fixed)} par placement.`);
  if (state.rem === 'pal') {
    y = paragraph(doc, y + 1, `Paliers sur ${words.cumul} dans l’année, calculés ${TIER_MODE_LABELS[state.tierMode]} :`);
    for (const tier of result.config.tiers ?? []) {
      y = leaderRow(doc, y + 0.5, `  ${tierRange(tier).replace(/^./, (c) => c.toUpperCase())}`, formatPercent(tier.rate));
    }
    y = leaderRow(doc, y + 0.5, 'Déjà réalisé depuis janvier', formatEur(state.prior));
  }
  if (isMission && state.bonus > 0) y = paragraph(doc, y + 1, `Prime de démarrage : ${formatEurSmart(state.bonus)} par consultant, versée une fois.`);
  y += 4;

  // Le détail
  y = ensureSpace(doc, y, 50, label);
  y = sectionTitle(doc, y, isMission ? 'Détail du calcul, pour un mois de mission' : 'Détail du calcul');
  y += 1;
  if (result.commission.lines.length === 0) y = paragraph(doc, y, 'Aucun palier atteint avec cette affaire.');
  for (const line of result.commission.lines) {
    const [title, formula] = describeLine(line, state);
    y = leaderRow(doc, y, title, eur2(line.amount));
    if (formula) y = paragraph(doc, y - 2, formula, { size: 8, color: COLORS.muted });
    y += 0.5;
  }
  stroke(doc, COLORS.ink);
  doc.setLineWidth(0.6);
  doc.line(PAGE.margin, y - 1, PAGE.width - PAGE.margin, y - 1);
  y = leaderRow(doc, y + 4, isMission ? 'Commission mensuelle brute' : 'Commission brute du placement', eur2(result.commission.totalAmount), { bold: true });
  if (result.startBonus) {
    y = leaderRow(doc, y, `Prime de démarrage (${plural(state.consultants, 'consultant')} x ${formatEurSmart(state.bonus)}), une fois`, eur2(result.startBonus.totalAmount));
  }
  y = leaderRow(doc, y, isMission ? 'Marge restante pour l’ESN, par mois' : 'Reste au cabinet (HT)', eur2(result.firmShare));
  y += 3;

  if (multi) {
    y = ensureSpace(doc, y, 30, label);
    y = sectionTitle(doc, y, 'Répartition entre les intervenants');
    for (const participant of result.participants) {
      const bonusPart = participant.startBonus > 0 ? ` + ${eur2(participant.startBonus)} de prime` : '';
      y = leaderRow(doc, y + 0.5, `${participant.label ?? participant.id} (${formatPercent(participant.share)})`, `${eur2(participant.amount)}${bonusPart}`);
    }
    y += 3;
  }

  // Prochain palier
  const progress = result.commission.tierProgress;
  if (progress) {
    y = ensureSpace(doc, y, 26, label);
    fill(doc, COLORS.limeSoft);
    doc.roundedRect(PAGE.margin, y, PAGE.width - 2 * PAGE.margin, 20, 3, 3, 'F');
    const sentence =
      progress.nextTier && progress.remainingToNextTier !== null
        ? `Encore ${formatEur(progress.remainingToNextTier)} ${words.some} pour passer à ${formatPercent(progress.nextTier.rate)}.`
        : `Dernier palier atteint (${formatPercent(progress.currentTier?.rate ?? 0)}).`;
    paragraph(doc, y + 7, sentence, { color: COLORS.ink, x: PAGE.margin + 5, width: PAGE.width - 2 * PAGE.margin - 10 });
    const barX = PAGE.margin + 5;
    const barWidth = PAGE.width - 2 * PAGE.margin - 10;
    fill(doc, [223, 230, 196]);
    doc.roundedRect(barX, y + 12.5, barWidth, 2.4, 1.2, 1.2, 'F');
    fill(doc, COLORS.ink);
    doc.roundedRect(barX, y + 12.5, Math.max(3, barWidth * progress.progressToNextTier), 2.4, 1.2, 1.2, 'F');
    y += 27;
  }

  // Projection
  const projection = result.projection;
  y = ensureSpace(doc, y, 40, label);
  y = sectionTitle(
    doc,
    y,
    isMission ? `Projection : ${state.months} mois de mission dans l’année` : `Projection : ${plural(state.placements, 'placement')} comparable${state.placements > 1 ? 's' : ''} sur une année`,
  );
  y = leaderRow(doc, y + 1, isMission ? (state.basis === 'marge' ? 'Marge sur l’année' : 'CA sur l’année') : 'Honoraires HT sur l’année', formatEur(projection.totalBasis));
  // Le détail commissions + primes n'a de sens que s'il y a une prime de démarrage
  if (projection.startBonus > 0) {
    y = leaderRow(doc, y, 'Commissions sur l’année', formatEur(projection.commission));
    y = leaderRow(doc, y, 'Prime de démarrage', formatEur(projection.startBonus));
  }
  y = leaderRow(doc, y, `Rémunération variable brute sur l’année${multi ? ' (tous intervenants)' : ''}`, formatEur(projection.total), { bold: true });
  y = leaderRow(doc, y, `Part moyenne ${words.of} reversée`, formatPercent(Math.round(projection.effectiveRate * 1000) / 1000));
  y += 5;

  // Lien vers la simulation
  y = ensureSpace(doc, y, 20, label);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  ink(doc, COLORS.inkSoft);
  doc.text(pdfText('Retrouver et modifier cette simulation en ligne :'), PAGE.margin, y);
  ink(doc, COLORS.primary);
  doc.textWithLink(pdfText(`growcom.fr${ROUTES.esnSimulator}`), PAGE.margin, y + 5, { url: link });

  drawFooters(
    doc,
    'Calcul indicatif établi avec le simulateur gratuit GrowCom (growcom.fr), à partir des paramètres saisis. Il ne constitue ni un conseil juridique ni un bulletin de paie.',
  );
  doc.save('simulation-commission-esn-recrutement-growcom.pdf');
}
