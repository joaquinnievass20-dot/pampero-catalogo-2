import {
  PaymentGatewayCategory,
  PaymentGatewayFeeRule,
  PaymentSettlementRecord,
  SalesBatchRecord,
} from '../types';

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

export const PAYMENT_GATEWAY_CATEGORY_LABELS: Record<PaymentGatewayCategory, string> = {
  tarjeta_credito: 'Tarjeta de Crédito',
  tarjeta_debito: 'Tarjeta de Débito',
  mercado_pago: 'Mercado Pago / QR / Link',
  transferencia: 'Transferencia Bancaria',
  otro: 'Otro Medio Electrónico',
};

export const DEFAULT_PAYMENT_GATEWAY_RULES: PaymentGatewayFeeRule[] = [
  {
    id: 'gw-debito-visa-mc',
    name: 'Débito Bancario (Visa / Mastercard)',
    category: 'tarjeta_debito',
    providerName: 'Payway / Fiserv',
    installments: 1,
    commissionPct: 0.8,
    ivaOnCommissionPct: 21,
    taxRetentionPct: 1.5,
    settlementDays: 1,
    businessDaysOnly: true,
    defaultBankOrAccount: 'Cuenta Bancaria Principal',
    active: true,
    isSystem: true,
  },
  {
    id: 'gw-credito-1-pago',
    name: 'Tarjeta Crédito 1 Pago (Visa / MC / Cabal)',
    category: 'tarjeta_credito',
    providerName: 'Payway / Fiserv',
    installments: 1,
    commissionPct: 1.8,
    ivaOnCommissionPct: 21,
    taxRetentionPct: 2.5,
    settlementDays: 8,
    businessDaysOnly: true,
    defaultBankOrAccount: 'Cuenta Bancaria Principal',
    active: true,
    isSystem: true,
  },
  {
    id: 'gw-credito-3-cuotas',
    name: 'Tarjeta Crédito 3 Cuotas (Cuota Simple / Bancaria)',
    category: 'tarjeta_credito',
    providerName: 'Payway / Fiserv',
    installments: 3,
    commissionPct: 8.5,
    ivaOnCommissionPct: 21,
    taxRetentionPct: 2.5,
    settlementDays: 10,
    businessDaysOnly: true,
    defaultBankOrAccount: 'Cuenta Bancaria Principal',
    active: true,
    isSystem: true,
  },
  {
    id: 'gw-credito-6-cuotas',
    name: 'Tarjeta Crédito 6 Cuotas',
    category: 'tarjeta_credito',
    providerName: 'Payway / Fiserv',
    installments: 6,
    commissionPct: 14.5,
    ivaOnCommissionPct: 21,
    taxRetentionPct: 2.5,
    settlementDays: 10,
    businessDaysOnly: true,
    defaultBankOrAccount: 'Cuenta Bancaria Principal',
    active: true,
    isSystem: true,
  },
  {
    id: 'gw-naranja-z',
    name: 'Naranja X (Plan Z / 3 cuotas)',
    category: 'tarjeta_credito',
    providerName: 'Naranja X',
    installments: 3,
    commissionPct: 7.5,
    ivaOnCommissionPct: 21,
    taxRetentionPct: 2.5,
    settlementDays: 10,
    businessDaysOnly: true,
    defaultBankOrAccount: 'Cuenta Bancaria Principal',
    active: true,
    isSystem: true,
  },
  {
    id: 'gw-mp-qr-inmediato',
    name: 'Mercado Pago QR / Dinero en Cuenta (Inmediato)',
    category: 'mercado_pago',
    providerName: 'Mercado Pago',
    installments: 1,
    commissionPct: 0.8,
    ivaOnCommissionPct: 21,
    taxRetentionPct: 2.0,
    settlementDays: 0,
    businessDaysOnly: false,
    defaultBankOrAccount: 'Cuenta Mercado Pago',
    active: true,
    isSystem: true,
  },
  {
    id: 'gw-mp-point-credito-1',
    name: 'Mercado Pago Point / Link · Crédito 1 pago (Inmediato)',
    category: 'mercado_pago',
    providerName: 'Mercado Pago',
    installments: 1,
    commissionPct: 6.29,
    ivaOnCommissionPct: 21,
    taxRetentionPct: 2.5,
    settlementDays: 0,
    businessDaysOnly: false,
    defaultBankOrAccount: 'Cuenta Mercado Pago',
    active: true,
    isSystem: true,
  },
  {
    id: 'gw-mp-point-credito-3',
    name: 'Mercado Pago Point / Link · Crédito 3 cuotas',
    category: 'mercado_pago',
    providerName: 'Mercado Pago',
    installments: 3,
    commissionPct: 14.8,
    ivaOnCommissionPct: 21,
    taxRetentionPct: 2.5,
    settlementDays: 0,
    businessDaysOnly: false,
    defaultBankOrAccount: 'Cuenta Mercado Pago',
    active: true,
    isSystem: true,
  },
];

export function mergePaymentGatewayRules(
  customRules: PaymentGatewayFeeRule[]
): PaymentGatewayFeeRule[] {
  const byId = new Map<string, PaymentGatewayFeeRule>();
  DEFAULT_PAYMENT_GATEWAY_RULES.forEach((r) => byId.set(r.id, r));
  (customRules || []).forEach((r) => {
    if (r && r.id) byId.set(r.id, r);
  });
  return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export function computeEstimatedSettlementDate(
  saleDateIso: string,
  days: number,
  businessDaysOnly = true
): string {
  const safeDays = Math.max(0, Math.round(Number(days) || 0));
  if (!saleDateIso || !/^\d{4}-\d{2}-\d{2}$/.test(saleDateIso)) return saleDateIso || '';
  if (safeDays === 0) return saleDateIso;

  const [y, m, d] = saleDateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));

  if (!businessDaysOnly) {
    dt.setUTCDate(dt.getUTCDate() + safeDays);
  } else {
    let remaining = safeDays;
    while (remaining > 0) {
      dt.setUTCDate(dt.getUTCDate() + 1);
      const dayOfWeek = dt.getUTCDay();
      if (dayOfWeek !== 0 && dayOfWeek !== 6) {
        remaining -= 1;
      }
    }
  }
  return dt.toISOString().slice(0, 10);
}

export interface SettlementMathInput {
  grossAmount: number;
  commissionPct: number;
  ivaOnCommissionPct?: number; // default 21%
  taxRetentionPct?: number;
}

export interface SettlementMathResult {
  grossAmount: number;
  commissionAmount: number;
  ivaOnCommissionAmount: number;
  taxRetentionAmount: number;
  totalFeeCost: number;
  netAmount: number;
  effectiveCostPct: number;
}

export function computePaymentSettlementMath(
  input: SettlementMathInput
): SettlementMathResult {
  const grossAmount = Math.max(0, round2(Number(input.grossAmount) || 0));
  const commPct = Math.max(0, Number(input.commissionPct) || 0);
  const ivaPct = Math.max(0, Number(input.ivaOnCommissionPct ?? 21));
  const retPct = Math.max(0, Number(input.taxRetentionPct) || 0);

  const commissionAmount = round2((grossAmount * commPct) / 100);
  const ivaOnCommissionAmount = round2((commissionAmount * ivaPct) / 100);
  const taxRetentionAmount = round2((grossAmount * retPct) / 100);
  const totalFeeCost = round2(commissionAmount + ivaOnCommissionAmount + taxRetentionAmount);
  const netAmount = Math.max(0, round2(grossAmount - totalFeeCost));
  const effectiveCostPct = grossAmount > 0 ? round2((totalFeeCost / grossAmount) * 100) : 0;

  return {
    grossAmount,
    commissionAmount,
    ivaOnCommissionAmount,
    taxRetentionAmount,
    totalFeeCost,
    netAmount,
    effectiveCostPct,
  };
}

export interface PaymentSettlementsSummary {
  totalCount: number;
  pendingCount: number;
  accreditedCount: number;
  overduePendingCount: number;
  totalGross: number;
  totalPendingNet: number;
  totalAccreditedNet: number;
  totalFeeCost: number;
  avgEffectiveCostPct: number;
  byCategory: Array<{
    category: PaymentGatewayCategory;
    label: string;
    count: number;
    gross: number;
    feeCost: number;
    net: number;
    effectiveCostPct: number;
  }>;
}

export function summarizePaymentSettlements(
  records: PaymentSettlementRecord[],
  todayIso: string = new Date().toISOString().slice(0, 10)
): PaymentSettlementsSummary {
  const active = (records || []).filter((r) => r.status !== 'rechazado');
  let pendingCount = 0;
  let accreditedCount = 0;
  let overduePendingCount = 0;
  let totalGross = 0;
  let totalPendingNet = 0;
  let totalAccreditedNet = 0;
  let totalFeeCost = 0;

  const byCat = new Map<
    PaymentGatewayCategory,
    { count: number; gross: number; feeCost: number; net: number }
  >();

  active.forEach((r) => {
    const gross = Math.max(0, round2(Number(r.grossAmount) || 0));
    const fee = Math.max(0, round2(Number(r.totalFeeCost) || 0));
    const net = Math.max(0, round2(Number(r.netAmount) || 0));

    totalGross = round2(totalGross + gross);
    totalFeeCost = round2(totalFeeCost + fee);

    if (r.status === 'acreditado') {
      accreditedCount += 1;
      totalAccreditedNet = round2(totalAccreditedNet + net);
    } else {
      pendingCount += 1;
      totalPendingNet = round2(totalPendingNet + net);
      if (r.expectedSettlementDate && r.expectedSettlementDate < todayIso) {
        overduePendingCount += 1;
      }
    }

    const cat = r.category || 'otro';
    const curr = byCat.get(cat) || { count: 0, gross: 0, feeCost: 0, net: 0 };
    curr.count += 1;
    curr.gross = round2(curr.gross + gross);
    curr.feeCost = round2(curr.feeCost + fee);
    curr.net = round2(curr.net + net);
    byCat.set(cat, curr);
  });

  const byCategory = Array.from(byCat.entries())
    .map(([category, v]) => ({
      category,
      label: PAYMENT_GATEWAY_CATEGORY_LABELS[category],
      count: v.count,
      gross: v.gross,
      feeCost: v.feeCost,
      net: v.net,
      effectiveCostPct: v.gross > 0 ? round2((v.feeCost / v.gross) * 100) : 0,
    }))
    .sort((a, b) => b.gross - a.gross);

  return {
    totalCount: active.length,
    pendingCount,
    accreditedCount,
    overduePendingCount,
    totalGross,
    totalPendingNet,
    totalAccreditedNet,
    totalFeeCost,
    avgEffectiveCostPct: totalGross > 0 ? round2((totalFeeCost / totalGross) * 100) : 0,
    byCategory,
  };
}

export interface SalesClosingPaymentSuggestion {
  sourceSalesKey: string;
  saleDate: string;
  branch: string;
  category: PaymentGatewayCategory;
  grossAmount: number;
  suggestedRuleId: string;
  suggestedRuleName: string;
  providerName: string;
  cardOrBrand: string;
  installments: number;
  commissionPct: number;
  ivaOnCommissionPct: number;
  taxRetentionPct: number;
  expectedSettlementDate: string;
  totalFeeCost: number;
  netAmount: number;
  destinationAccount: string;
}

const normBranchSimple = (val?: string): string =>
  String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/pampero/g, '')
    .trim();

/**
 * Escanea cierres diarios de Ventas (Dragonfish) y detecta montos de Débito, Crédito y Mercado Pago
 * que todavía NO fueron cargados como cupones/lotes en Finanzas, evitando doble carga.
 */
export function buildSuggestedSettlementsFromSalesBatches(
  batches: SalesBatchRecord[],
  existingSettlements: PaymentSettlementRecord[],
  customRules: PaymentGatewayFeeRule[] = [],
  options: { maxDaysBack?: number; todayIso?: string } = {}
): SalesClosingPaymentSuggestion[] {
  const rules = mergePaymentGatewayRules(customRules).filter((r) => r.active !== false);
  const defaultRuleByCat = (cat: PaymentGatewayCategory): PaymentGatewayFeeRule => {
    if (cat === 'tarjeta_debito') {
      return (
        rules.find((r) => r.id === 'gw-debito-visa-mc') ||
        rules.find((r) => r.category === 'tarjeta_debito') ||
        DEFAULT_PAYMENT_GATEWAY_RULES[0]
      );
    }
    if (cat === 'tarjeta_credito') {
      return (
        rules.find((r) => r.id === 'gw-credito-1-pago') ||
        rules.find((r) => r.category === 'tarjeta_credito') ||
        DEFAULT_PAYMENT_GATEWAY_RULES[1]
      );
    }
    return (
      rules.find((r) => r.id === 'gw-mp-qr-inmediato') ||
      rules.find((r) => r.category === 'mercado_pago') ||
      DEFAULT_PAYMENT_GATEWAY_RULES[5]
    );
  };

  // Agrupa por (fecha, local, medio)
  const buckets = new Map<
    string,
    { saleDate: string; branch: string; category: PaymentGatewayCategory; gross: number }
  >();

  const cutoffIso = (() => {
    if (!options.maxDaysBack) return '';
    const ref = options.todayIso || new Date().toISOString().slice(0, 10);
    const dt = new Date(`${ref}T12:00:00Z`);
    if (isNaN(dt.getTime())) return '';
    dt.setUTCDate(dt.getUTCDate() - options.maxDaysBack);
    return dt.toISOString().slice(0, 10);
  })();

  (batches || []).forEach((batch) => {
    (batch.rows || []).forEach((row) => {
      const dateIso = String(row.dateIso || '').slice(0, 10);
      if (!dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return;
      if (cutoffIso && dateIso < cutoffIso) return;
      const branch = String(row.local || 'Ciudad').trim() || 'Ciudad';

      const pairs: Array<{ category: PaymentGatewayCategory; amount: number }> = [
        { category: 'tarjeta_debito', amount: Number(row.debito) || 0 },
        { category: 'tarjeta_credito', amount: Number(row.credito) || 0 },
        { category: 'mercado_pago', amount: Number(row.mercadoPago) || 0 },
      ];

      pairs.forEach(({ category, amount }) => {
        if (!(amount > 0)) return;
        const key = `${dateIso}|${normBranchSimple(branch)}|${category}`;
        const existing = buckets.get(key);
        if (existing) {
          existing.gross = round2(existing.gross + amount);
        } else {
          buckets.set(key, { saleDate: dateIso, branch, category, gross: round2(amount) });
        }
      });
    });
  });

  const existingKeys = new Set<string>();
  (existingSettlements || []).forEach((st) => {
    if (st.status === 'rechazado') return;
    if (st.sourceSalesKey) existingKeys.add(st.sourceSalesKey);
    const fallbackKey = `${String(st.saleDate || '').slice(0, 10)}|${normBranchSimple(st.branch)}|${st.category}`;
    existingKeys.add(fallbackKey);
  });

  const suggestions: SalesClosingPaymentSuggestion[] = [];
  buckets.forEach((b, key) => {
    if (existingKeys.has(key)) return;
    if (!(b.gross > 0)) return;
    const rule = defaultRuleByCat(b.category);
    const math = computePaymentSettlementMath({
      grossAmount: b.gross,
      commissionPct: rule.commissionPct,
      ivaOnCommissionPct: rule.ivaOnCommissionPct,
      taxRetentionPct: rule.taxRetentionPct,
    });
    const expectedSettlementDate = computeEstimatedSettlementDate(
      b.saleDate,
      rule.settlementDays,
      rule.businessDaysOnly !== false
    );

    suggestions.push({
      sourceSalesKey: key,
      saleDate: b.saleDate,
      branch: b.branch,
      category: b.category,
      grossAmount: math.grossAmount,
      suggestedRuleId: rule.id,
      suggestedRuleName: rule.name,
      providerName: rule.providerName,
      cardOrBrand: rule.name,
      installments: rule.installments,
      commissionPct: rule.commissionPct,
      ivaOnCommissionPct: rule.ivaOnCommissionPct,
      taxRetentionPct: rule.taxRetentionPct,
      expectedSettlementDate,
      totalFeeCost: math.totalFeeCost,
      netAmount: math.netAmount,
      destinationAccount: rule.defaultBankOrAccount || 'Cuenta Bancaria Principal',
    });
  });

  return suggestions.sort(
    (a, b) => b.saleDate.localeCompare(a.saleDate) || a.branch.localeCompare(b.branch)
  );
}
