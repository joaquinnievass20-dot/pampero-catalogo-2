import { SalesBatchRecord, SalesGeneralRow } from '../types';
import { fixUtf8Encoding } from './encodingUtils';
import {
  formatARS,
  formatSalesLocalDisplay,
  normalizeSalesLocal,
  toSalesDisplayDate,
} from './salesHelpers';

export type ClosingPaymentMethodKey =
  | 'efectivo'
  | 'debito'
  | 'credito'
  | 'mercadoPago'
  | 'modo'
  | 'cuentaCorriente'
  | 'cheque';

export interface ClosingPaymentDelta {
  key: ClosingPaymentMethodKey;
  label: string;
  current: number;
  previous: number;
  delta: number;
  deltaPct: number | null;
  sharePct: number;
}

export interface ClosingArticleSummary {
  code: string;
  description: string;
  qty: number;
  total: number;
}

export interface ClosingComparisonSummary {
  id: string;
  dateIso: string;
  displayDate: string;
  branchKey: string;
  branchLabel: string;
  isConsolidated: boolean;
  branchesIncluded: string[];
  uploadedBy: string;
  updatedAt: string;
  total: number;
  invoicesCount: number;
  totalUnits: number;
  avgTicket: number;
  hasPrevious: boolean;
  previousDateIso: string | null;
  previousDisplayDate: string | null;
  previousTotal: number | null;
  previousInvoicesCount: number | null;
  previousAvgTicket: number | null;
  deltaAmount: number | null;
  deltaPct: number | null;
  avgTicketDeltaPct: number | null;
  paymentBreakdown: ClosingPaymentDelta[];
  improvedPayments: ClosingPaymentDelta[];
  declinedPayments: ClosingPaymentDelta[];
  topArticles: ClosingArticleSummary[];
  allArticles: ClosingArticleSummary[];
  distinctArticlesCount: number;
}

const PAYMENT_METHODS: Array<{ key: ClosingPaymentMethodKey; label: string }> = [
  { key: 'efectivo', label: 'Efectivo' },
  { key: 'debito', label: 'Débito' },
  { key: 'credito', label: 'Crédito' },
  { key: 'mercadoPago', label: 'Mercado Pago' },
  { key: 'modo', label: 'MODO' },
  { key: 'cuentaCorriente', label: 'Cta. Cte.' },
  { key: 'cheque', label: 'Cheques' },
];

type PaymentTotals = Record<ClosingPaymentMethodKey, number>;

const emptyPayments = (): PaymentTotals => ({
  efectivo: 0,
  debito: 0,
  credito: 0,
  mercadoPago: 0,
  modo: 0,
  cuentaCorriente: 0,
  cheque: 0,
});

interface DayBucket {
  dateIso: string;
  branchKey: string;
  branchLabel: string;
  branchesIncluded: Set<string>;
  batchIds: Set<string>;
  uploadedBy: string;
  updatedAt: string;
  total: number;
  payments: PaymentTotals;
  invoices: Set<string>;
  fallbackRowCount: number;
  articles: Map<string, ClosingArticleSummary>;
}

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

const parseIsoDayMs = (iso: string): number => {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
};

const createEmptyBucket = (dateIso: string, branchKey: string, branchLabel: string): DayBucket => ({
  dateIso,
  branchKey,
  branchLabel,
  branchesIncluded: new Set<string>([branchLabel]),
  batchIds: new Set<string>(),
  uploadedBy: '',
  updatedAt: '',
  total: 0,
  payments: emptyPayments(),
  invoices: new Set<string>(),
  fallbackRowCount: 0,
  articles: new Map<string, ClosingArticleSummary>(),
});

const isSyntheticReturnRow = (r: SalesGeneralRow): boolean => {
  const code = String(r.codigo || '').trim().toUpperCase();
  const detail = String(r.detalle || '').trim().toUpperCase();
  if (code === 'DEV' && (Number(r.precioUnitario) || 0) === 0) return true;
  if (detail.includes('SALDO A FAVOR') && (Number(r.precioUnitario) || 0) === 0) return true;
  return false;
};

const addRowToBucket = (
  bucket: DayBucket,
  row: SalesGeneralRow,
  batch: SalesBatchRecord,
  displayBranch: string
) => {
  bucket.branchesIncluded.add(displayBranch);
  bucket.batchIds.add(batch.id);

  const candidateUploader = String(batch.createdBy || '').trim();
  const candidateUpdated = String(batch.updatedAt || batch.createdAt || '').trim();
  if (!bucket.updatedAt || (candidateUpdated && candidateUpdated > bucket.updatedAt)) {
    bucket.updatedAt = candidateUpdated;
    if (candidateUploader) {
      bucket.uploadedBy = candidateUploader;
    }
  } else if (!bucket.uploadedBy && candidateUploader) {
    bucket.uploadedBy = candidateUploader;
  }

  const ef = Number(row.efectivo) || 0;
  const db = Number(row.debito) || 0;
  const cr = Number(row.credito) || 0;
  const mp = Number(row.mercadoPago) || 0;
  const md = Number(row.modo) || 0;
  const cc = Number(row.cuentaCorriente) || 0;
  const ch = Number(row.cheque) || 0;
  const paySum = ef + db + cr + mp + md + cc + ch;
  const rowTotal = Math.abs(paySum) > 0.0001 ? paySum : Number(row.total) || 0;

  bucket.payments.efectivo += ef;
  bucket.payments.debito += db;
  bucket.payments.credito += cr;
  bucket.payments.mercadoPago += mp;
  bucket.payments.modo += md;
  bucket.payments.cuentaCorriente += cc;
  bucket.payments.cheque += ch;
  bucket.total += rowTotal;

  const factura = String(row.factura || '').trim().toUpperCase();
  if (factura) {
    bucket.invoices.add(`${normalizeSalesLocal(row.local || batch.branch)}|${factura}`);
  } else {
    bucket.fallbackRowCount += 1;
  }

  if (!isSyntheticReturnRow(row)) {
    const rawCode = String(row.codigo || '').trim();
    const rawDetail = fixUtf8Encoding(String(row.detalle || '').trim());
    const key = (rawCode || rawDetail || 'SIN-CODIGO').toUpperCase();
    const qty = Number(row.cantidad) || 0;
    const prevArt = bucket.articles.get(key);
    if (prevArt) {
      prevArt.qty = round2(prevArt.qty + qty);
      prevArt.total = round2(prevArt.total + rowTotal);
      if (!prevArt.description && rawDetail) prevArt.description = rawDetail;
    } else {
      bucket.articles.set(key, {
        code: rawCode || '-',
        description: rawDetail || rawCode || 'Artículo',
        qty: round2(qty),
        total: round2(rowTotal),
      });
    }
  }
};

const finalizeBucketComparison = (
  current: DayBucket,
  previous: DayBucket | null,
  isConsolidated: boolean
): ClosingComparisonSummary => {
  const curTotal = round2(current.total);
  const curInvoices =
    current.invoices.size > 0 ? current.invoices.size : current.fallbackRowCount;
  const curAvgTicket = curInvoices > 0 ? round2(curTotal / curInvoices) : 0;

  const hasPrevious = Boolean(previous);
  const prevTotal = previous ? round2(previous.total) : null;
  const prevInvoices = previous
    ? previous.invoices.size > 0
      ? previous.invoices.size
      : previous.fallbackRowCount
    : null;
  const prevAvgTicket =
    previous && prevInvoices && prevInvoices > 0 ? round2(previous.total / prevInvoices) : null;

  const deltaAmount = prevTotal !== null ? round2(curTotal - prevTotal) : null;
  const deltaPct =
    prevTotal !== null && prevTotal > 0
      ? Math.round(((curTotal - prevTotal) / prevTotal) * 1000) / 10
      : null;

  const avgTicketDeltaPct =
    prevAvgTicket !== null && prevAvgTicket > 0
      ? Math.round(((curAvgTicket - prevAvgTicket) / prevAvgTicket) * 1000) / 10
      : null;

  const paymentBreakdown: ClosingPaymentDelta[] = PAYMENT_METHODS.map(({ key, label }) => {
    const curVal = round2(current.payments[key]);
    const prevVal = previous ? round2(previous.payments[key]) : 0;
    const delta = round2(curVal - prevVal);
    const pct =
      previous && prevVal > 0
        ? Math.round(((curVal - prevVal) / prevVal) * 1000) / 10
        : null;
    const sharePct = curTotal > 0 ? Math.round((curVal / curTotal) * 1000) / 10 : 0;
    return {
      key,
      label,
      current: curVal,
      previous: prevVal,
      delta,
      deltaPct: pct,
      sharePct,
    };
  });

  const improvedPayments = hasPrevious
    ? paymentBreakdown
        .filter((p) => p.delta > 0.01)
        .sort((a, b) => b.delta - a.delta)
    : [];

  const declinedPayments = hasPrevious
    ? paymentBreakdown
        .filter((p) => p.delta < -0.01)
        .sort((a, b) => a.delta - b.delta)
    : [];

  const allArticles = Array.from(current.articles.values())
    .filter((a) => a.qty > 0 || a.total > 0)
    .sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      if (b.qty !== a.qty) return b.qty - a.qty;
      return a.description.localeCompare(b.description, 'es');
    });

  const totalUnits = round2(allArticles.reduce((s, a) => s + Math.max(0, a.qty), 0));
  const batchSig = Array.from(current.batchIds).sort().join('_').slice(0, 60);
  const branchesIncluded = Array.from(current.branchesIncluded).sort((a, b) =>
    a.localeCompare(b, 'es')
  );

  return {
    id: `closing-${isConsolidated ? 'all' : current.branchKey}-${current.dateIso}-${batchSig || 'v1'}`,
    dateIso: current.dateIso,
    displayDate: toSalesDisplayDate(current.dateIso) || current.dateIso,
    branchKey: current.branchKey,
    branchLabel: isConsolidated
      ? `Todas las sucursales (${branchesIncluded.length})`
      : current.branchLabel,
    isConsolidated,
    branchesIncluded,
    uploadedBy: current.uploadedBy || 'Local',
    updatedAt: current.updatedAt || current.dateIso,
    total: curTotal,
    invoicesCount: curInvoices,
    totalUnits,
    avgTicket: curAvgTicket,
    hasPrevious,
    previousDateIso: previous?.dateIso || null,
    previousDisplayDate: previous ? toSalesDisplayDate(previous.dateIso) || previous.dateIso : null,
    previousTotal: prevTotal,
    previousInvoicesCount: prevInvoices,
    previousAvgTicket: prevAvgTicket,
    deltaAmount,
    deltaPct,
    avgTicketDeltaPct,
    paymentBreakdown,
    improvedPayments,
    declinedPayments,
    topArticles: allArticles.slice(0, 5),
    allArticles,
    distinctArticlesCount: allArticles.length,
  };
};

export interface BuildClosingComparisonOptions {
  maxDays?: number;
  maxItems?: number;
  configuredBranchNames?: string[];
}

export function buildClosingComparisonSummaries(
  batches: SalesBatchRecord[],
  options: BuildClosingComparisonOptions = {}
): ClosingComparisonSummary[] {
  const maxDays = options.maxDays ?? 14;
  const maxItems = options.maxItems ?? 12;
  const configuredBranches = options.configuredBranchNames;

  const publicoBatches = (batches || []).filter(
    (b) => b && b.source === 'publico' && Array.isArray(b.rows) && b.rows.length > 0
  );
  if (publicoBatches.length === 0) return [];

  // Map: branchKey -> (dateIso -> DayBucket)
  const perBranch = new Map<string, Map<string, DayBucket>>();
  // Map: dateIso -> consolidated DayBucket
  const perDayAll = new Map<string, DayBucket>();
  const seenRowIds = new Set<string>();

  publicoBatches.forEach((batch) => {
    batch.rows.forEach((row) => {
      if (!row) return;
      const rowKey = row.id ? `${batch.id}|${row.id}` : '';
      if (rowKey && seenRowIds.has(rowKey)) return;
      if (rowKey) seenRowIds.add(rowKey);

      const dateIso = String(row.dateIso || batch.dateIso || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return;

      const branchKey = normalizeSalesLocal(row.local || batch.branch);
      const displayBranch = formatSalesLocalDisplay(
        row.local || batch.branch,
        configuredBranches
      );

      let branchDates = perBranch.get(branchKey);
      if (!branchDates) {
        branchDates = new Map<string, DayBucket>();
        perBranch.set(branchKey, branchDates);
      }
      let bucket = branchDates.get(dateIso);
      if (!bucket) {
        bucket = createEmptyBucket(dateIso, branchKey, displayBranch);
        branchDates.set(dateIso, bucket);
      }
      addRowToBucket(bucket, row, batch, displayBranch);

      let allBucket = perDayAll.get(dateIso);
      if (!allBucket) {
        allBucket = createEmptyBucket(dateIso, '__ALL__', 'Todas las sucursales');
        allBucket.branchesIncluded.clear();
        perDayAll.set(dateIso, allBucket);
      }
      addRowToBucket(allBucket, row, batch, displayBranch);
    });
  });

  const allDatesAsc = Array.from(perDayAll.keys()).sort();
  if (allDatesAsc.length === 0) return [];

  const latestDateIso = allDatesAsc[allDatesAsc.length - 1];
  const latestMs = parseIsoDayMs(latestDateIso);
  const DAY_MS = 24 * 60 * 60 * 1000;
  const isWithinWindow = (iso: string): boolean => {
    const ms = parseIsoDayMs(iso);
    if (!Number.isFinite(ms) || !Number.isFinite(latestMs)) return true;
    return (latestMs - ms) / DAY_MS <= maxDays;
  };

  const summaries: ClosingComparisonSummary[] = [];

  // 1. Per-branch comparisons (vs immediately preceding closing of the SAME branch)
  perBranch.forEach((dateMap) => {
    const sortedDates = Array.from(dateMap.keys()).sort();
    for (let i = 0; i < sortedDates.length; i++) {
      const dateIso = sortedDates[i];
      if (!isWithinWindow(dateIso)) continue;
      const current = dateMap.get(dateIso)!;
      const previous = i > 0 ? dateMap.get(sortedDates[i - 1])! : null;
      summaries.push(finalizeBucketComparison(current, previous, false));
    }
  });

  // 2. Consolidated multi-branch comparison when 2+ branches closed on the same day
  for (let i = 0; i < allDatesAsc.length; i++) {
    const dateIso = allDatesAsc[i];
    if (!isWithinWindow(dateIso)) continue;
    const current = perDayAll.get(dateIso)!;
    if (current.branchesIncluded.size < 2) continue;
    const previous = i > 0 ? perDayAll.get(allDatesAsc[i - 1])! : null;
    summaries.push(finalizeBucketComparison(current, previous, true));
  }

  return summaries
    .sort((a, b) => {
      if (a.dateIso !== b.dateIso) return b.dateIso.localeCompare(a.dateIso);
      if (a.isConsolidated !== b.isConsolidated) return a.isConsolidated ? -1 : 1;
      return b.total - a.total;
    })
    .slice(0, maxItems);
}

export function formatSignedDeltaARS(delta: number): string {
  const prefix = delta > 0 ? '+' : delta < 0 ? '-' : '';
  return `${prefix}${formatARS(Math.abs(delta))}`;
}

export function formatSignedPct(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '';
  const rounded = Math.round(pct * 10) / 10;
  const formatted = Math.abs(rounded).toLocaleString('es-AR', {
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 1,
    maximumFractionDigits: 1,
  });
  if (rounded > 0) return `+${formatted}%`;
  if (rounded < 0) return `-${formatted}%`;
  return '0%';
}

export function formatClosingSummaryForWhatsApp(summary: ClosingComparisonSummary): string {
  const lines: string[] = [];
  const headerIcon = summary.isConsolidated ? '📊' : '🏪';
  lines.push(
    `${headerIcon} *RESUMEN DE CIERRE · ${summary.branchLabel.toUpperCase()}* (${summary.displayDate})`
  );
  if (summary.isConsolidated && summary.branchesIncluded.length > 0) {
    lines.push(`Locales incluidos: ${summary.branchesIncluded.join(', ')}`);
  }
  lines.push('');

  lines.push(`💰 *Total vendido:* ${formatARS(summary.total)}`);
  if (summary.hasPrevious && summary.deltaAmount !== null && summary.previousDisplayDate) {
    const arrow = summary.deltaAmount > 0 ? '▲' : summary.deltaAmount < 0 ? '▼' : '•';
    const pctPart = summary.deltaPct !== null ? ` (${formatSignedPct(summary.deltaPct)})` : '';
    lines.push(
      `${arrow} *Vs. cierre anterior (${summary.previousDisplayDate}):* ${formatSignedDeltaARS(
        summary.deltaAmount
      )}${pctPart}`
    );
  } else {
    lines.push('ℹ️ Primer cierre registrado para comparar.');
  }

  const avgTicketPct =
    summary.avgTicketDeltaPct !== null ? ` (${formatSignedPct(summary.avgTicketDeltaPct)})` : '';
  lines.push(
    `🧾 *Comprobantes:* ${summary.invoicesCount} · *Ticket promedio:* ${formatARS(
      summary.avgTicket
    )}${avgTicketPct}`
  );
  lines.push(`📦 *Unidades vendidas:* ${summary.totalUnits} (${summary.distinctArticlesCount} artículos)`);

  if (summary.hasPrevious) {
    if (summary.improvedPayments.length > 0) {
      lines.push('');
      lines.push('✅ *Formas de pago que MEJORARON:*');
      summary.improvedPayments.forEach((p) => {
        const pct = p.deltaPct !== null ? ` (${formatSignedPct(p.deltaPct)})` : ' (nuevo)';
        lines.push(`  • ${p.label}: ${formatARS(p.current)} (${formatSignedDeltaARS(p.delta)}${pct})`);
      });
    }
    if (summary.declinedPayments.length > 0) {
      lines.push('');
      lines.push('🔻 *Formas de pago que BAJARON:*');
      summary.declinedPayments.forEach((p) => {
        const pct = p.deltaPct !== null ? ` (${formatSignedPct(p.deltaPct)})` : '';
        lines.push(`  • ${p.label}: ${formatARS(p.current)} (${formatSignedDeltaARS(p.delta)}${pct})`);
      });
    }
  } else {
    const activePayments = summary.paymentBreakdown.filter((p) => p.current > 0);
    if (activePayments.length > 0) {
      lines.push('');
      lines.push('💳 *Formas de pago:*');
      activePayments.forEach((p) => {
        lines.push(`  • ${p.label}: ${formatARS(p.current)} (${p.sharePct}%)`);
      });
    }
  }

  if (summary.topArticles.length > 0) {
    lines.push('');
    lines.push('👕 *Artículos más vendidos:*');
    summary.topArticles.forEach((art, idx) => {
      lines.push(`  ${idx + 1}. ${art.description} (${art.qty} u.) — ${formatARS(art.total)}`);
    });
  }

  return lines.join('\n');
}
