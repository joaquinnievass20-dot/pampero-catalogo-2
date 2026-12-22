import {
  CostCategoryConfig,
  CRMExpense,
  DirectCostAllocation,
  DirectCostAllocationScope,
  DirectCostProductAllocation,
  ExpenseCostNature,
  ExpenseInvoiceRecord,
  PriceListItem,
  PriceSectorKey,
  SalesBatchRecord,
  SalesGeneralRow,
} from '../types';
import { branchMatches } from './rrhhBranches';
import { computeGrossMarginPct, computeMarkupPct } from './pricingEngine';

export type DirectCostAggregationMode = 'weighted_avg' | 'latest';
export type ReferencePriceColumn = 'lista' | 'publico' | 'empSinIva';
export type CostPeriodFilter = 'this_month' | 'last_90d' | 'all' | string; // 'YYYY-MM' also supported

export interface DirectAllocationMathResult {
  rawAmount: number;
  computableAmount: number;
  vatDiscountedAmount: number;
  totalUnits: number;
  unitCost: number;
}

export interface DirectAllocationValidationResult {
  ok: boolean;
  error?: string;
}

export interface EffectiveCostEntry {
  id: string;
  source: 'expense' | 'invoice';
  date: string; // YYYY-MM-DD
  createdAt?: string;
  branch: string;
  type: 'Fijo' | 'Variable';
  category: string;
  detail: string;
  costNature: ExpenseCostNature;
  rawAmount: number;
  computableAmount: number;
  directAllocation?: DirectCostAllocation;
}

export interface DirectCostBreakdownLayer {
  groupKey: string;
  scope: DirectCostAllocationScope;
  category: string;
  transportOrConcept: string;
  targetLabel: string;
  unitCost: number;
  shipmentCount: number;
  totalUnits: number;
  latestDate: string;
  excludeVat21: boolean;
  modeUsed: DirectCostAggregationMode;
}

export interface ProductDirectCostResolution {
  totalDirectUnitCost: number;
  layerTotals: {
    products: number;
    supplier: number;
    sector: number;
  };
  breakdown: DirectCostBreakdownLayer[];
}

export interface UnlinkedSaleRowSummary {
  id: string;
  dateIso: string;
  local: string;
  codigo: string;
  detalle: string;
  cantidad: number;
  precioUnitario: number;
  total: number;
  isReturnOrAdjustment: boolean;
}

export interface MatchedItemSalesTotals {
  soldUnits: number;
  soldRevenue: number;
  salesRowCount: number;
  avgRealSalePrice: number;
}

export interface SalesMatchingResult {
  matchedByItemId: Record<string, MatchedItemSalesTotals>;
  linkedRowCount: number;
  linkedUnits: number;
  linkedRevenue: number;
  unlinkedSales: {
    rowCount: number;
    totalUnits: number;
    totalRevenue: number;
    rows: UnlinkedSaleRowSummary[];
  };
}

export interface ProductProfitabilityRow {
  item: PriceListItem;
  costoBase: number;
  directUnitCost: number;
  realUnitCost: number;
  layerTotals: {
    products: number;
    supplier: number;
    sector: number;
  };
  directBreakdown: DirectCostBreakdownLayer[];
  referencePrice: number;
  baseGrossMarginPct: number;
  realGrossMarginPct: number;
  marginDeltaPct: number;
  realGrossProfitPerUnit: number;
  realMarkupPct: number;
  soldUnits: number;
  soldRevenue: number;
  avgRealSalePrice: number;
  linkedBaseCostTotal: number;
  linkedDirectCostTotal: number;
  linkedRealGrossProfit: number;
  linkedRealGrossMarginPct: number | null;
}

export interface IndirectCategoryBreakdown {
  category: string;
  type: 'Fijo' | 'Variable';
  amount: number;
  count: number;
  pctOfLinkedSales: number;
  pctOfIndirectTotal: number;
}

export interface DirectConceptRankingRow {
  key: string;
  concept: string;
  category: string;
  scope: DirectCostAllocationScope;
  targetLabel: string;
  totalRawAmount: number;
  totalComputableAmount: number;
  totalUnits: number;
  avgUnitCost: number;
  entriesCount: number;
  hasVatDiscount: boolean;
}

export interface RealProfitabilityReport {
  incomeStatement: {
    linkedSalesRevenue: number;
    linkedUnitsSold: number;
    linkedRowCount: number;
    linkedBaseCost: number;
    linkedDirectCost: number;
    linkedGrossProfit: number;
    linkedGrossMarginPct: number;
    indirectTotal: number;
    indirectCount: number;
    netOperatingProfit: number;
    netOperatingMarginPct: number;
    indirectCoveragePct: number;
    directTotalComputable: number;
    directEntriesCount: number;
    unassignedDirectTotal: number;
    ignoredLinkedInvoicesCount: number;
    ignoredAnnulledInvoicesCount: number;
    unlinkedSales: SalesMatchingResult['unlinkedSales'];
  };
  productRows: ProductProfitabilityRow[];
  indirectByCategory: IndirectCategoryBreakdown[];
  directRanking: DirectConceptRankingRow[];
  summaryStats: {
    totalProductsAnalyzed: number;
    productsWithDirectCost: number;
    productsWithRealSales: number;
    lowRealMarginCount: number;
    avgBaseMarginPct: number;
    avgRealMarginPct: number;
  };
}

const round2 = (value: number): number =>
  Math.round((Number(value) || 0) * 100) / 100;

const round1 = (value: number): number =>
  Math.round((Number(value) || 0) * 10) / 10;

export const normalizeMatchText = (value: string): string =>
  (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const normalizeCodeKey = (value: string): string =>
  (value || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s\-_./]/g, '')
    .trim();

/**
 * Calcula monto computable (descontando 21% IVA si corresponde) y costo unitario exacto por unidad.
 */
export function computeDirectAllocationMath(params: {
  amount: number;
  excludeVat21?: boolean;
  totalUnits: number;
}): DirectAllocationMathResult {
  const rawAmount = Number(params.amount) || 0;
  const totalUnits = Math.max(0, Number(params.totalUnits) || 0);
  const computableAmount = params.excludeVat21
    ? round2(rawAmount / 1.21)
    : round2(rawAmount);
  const vatDiscountedAmount = round2(rawAmount - computableAmount);
  const unitCost = totalUnits > 0 ? round2(computableAmount / totalUnits) : 0;

  return {
    rawAmount: round2(rawAmount),
    computableAmount,
    vatDiscountedAmount,
    totalUnits,
    unitCost,
  };
}

/**
 * Infiere la naturaleza sugerida (Directo vs Indirecto) al seleccionar una categoría en el formulario.
 */
export function inferDefaultNatureForCategory(
  categoryName: string,
  categories: CostCategoryConfig[] = []
): ExpenseCostNature {
  const matched = categories.find(
    (c) => c.name.toLowerCase() === (categoryName || '').toLowerCase()
  );
  if (matched?.defaultNature === 'directo' || matched?.defaultNature === 'indirecto') {
    return matched.defaultNature;
  }
  const norm = normalizeMatchText(categoryName);
  const directKeywords = [
    'flete',
    'logistica',
    'transporte',
    'envio',
    'embalaje',
    'bordado',
    'estampado',
    'costo de compra',
    'mercaderia',
  ];
  if (directKeywords.some((kw) => norm.includes(kw))) {
    return 'directo';
  }
  return 'indirecto';
}

/**
 * Determina la naturaleza real de un gasto o factura ya guardado.
 * Compatibilidad histórica: registros antiguos sin `costNature` ni `directAllocation` cuentan como indirectos.
 */
export function resolveExpenseCostNature(record: {
  costNature?: ExpenseCostNature;
  directAllocation?: DirectCostAllocation;
}): ExpenseCostNature {
  if (record.costNature === 'directo' || record.costNature === 'indirecto') {
    return record.costNature;
  }
  if (record.directAllocation && Number(record.directAllocation.totalUnits) > 0) {
    return 'directo';
  }
  return 'indirecto';
}

/**
 * Valida la configuración de imputación directa antes de guardar un gasto o factura.
 */
export function validateDirectAllocationInput(params: {
  costNature: ExpenseCostNature;
  amount: number;
  scope: DirectCostAllocationScope;
  products?: DirectCostProductAllocation[];
  supplierName?: string;
  sector?: PriceSectorKey | '';
  totalUnits: number;
}): DirectAllocationValidationResult {
  if (params.costNature !== 'directo') {
    return { ok: true };
  }
  if (!(Number(params.amount) > 0)) {
    return { ok: false, error: 'Ingresá un monto mayor a 0 para calcular el costo directo unitario.' };
  }
  if (params.scope === 'products') {
    const validProducts = (params.products || []).filter((p) => Number(p.units) > 0);
    if (validProducts.length === 0) {
      return {
        ok: false,
        error: 'Seleccioná al menos un producto con cantidad de unidades mayor a 0.',
      };
    }
    const sumUnits = validProducts.reduce((acc, p) => acc + (Number(p.units) || 0), 0);
    if (!(sumUnits > 0)) {
      return { ok: false, error: 'La cantidad total de unidades del envío debe ser mayor a 0.' };
    }
    return { ok: true };
  }
  if (params.scope === 'supplier') {
    if (!params.supplierName || !params.supplierName.trim()) {
      return { ok: false, error: 'Elegí el proveedor al que corresponde este costo directo.' };
    }
    if (!(Number(params.totalUnits) > 0)) {
      return { ok: false, error: 'Indicá la cantidad total de unidades del envío (mayor a 0).' };
    }
    return { ok: true };
  }
  if (params.scope === 'sector') {
    if (!params.sector) {
      return { ok: false, error: 'Elegí el rubro / lista al que corresponde este costo directo.' };
    }
    if (!(Number(params.totalUnits) > 0)) {
      return { ok: false, error: 'Indicá la cantidad total de unidades del envío (mayor a 0).' };
    }
    return { ok: true };
  }
  return { ok: false, error: 'Alcance de imputación directa inválido.' };
}

/**
 * Construye el objeto DirectCostAllocation normalizado listo para guardar en Firestore.
 */
export function buildDirectCostAllocation(params: {
  amount: number;
  scope: DirectCostAllocationScope;
  transportOrConcept?: string;
  supplierName?: string;
  sector?: PriceSectorKey;
  products?: DirectCostProductAllocation[];
  linkedPurchaseInvoiceId?: string;
  linkedPurchaseInvoiceLabel?: string;
  totalUnits: number;
  excludeVat21?: boolean;
}): DirectCostAllocation {
  const cleanProducts =
    params.scope === 'products'
      ? (params.products || [])
          .filter((p) => Number(p.units) > 0)
          .map((p) => ({
            priceItemId: p.priceItemId,
            code: p.code,
            name: p.name,
            units: Number(p.units) || 0,
            ...(typeof p.unitPrice === 'number' && !isNaN(p.unitPrice) ? { unitPrice: p.unitPrice } : {}),
          }))
      : undefined;

  const totalUnits =
    params.scope === 'products'
      ? (cleanProducts || []).reduce((acc, p) => acc + p.units, 0)
      : Math.max(0, Number(params.totalUnits) || 0);

  const math = computeDirectAllocationMath({
    amount: params.amount,
    excludeVat21: Boolean(params.excludeVat21),
    totalUnits,
  });

  const allocation: DirectCostAllocation = {
    scope: params.scope,
    totalUnits: math.totalUnits,
    excludeVat21: Boolean(params.excludeVat21),
    computableAmount: math.computableAmount,
    unitCost: math.unitCost,
  };

  if (params.transportOrConcept && params.transportOrConcept.trim()) {
    allocation.transportOrConcept = params.transportOrConcept.trim();
  }
  if (params.scope === 'supplier' && params.supplierName?.trim()) {
    allocation.supplierName = params.supplierName.trim();
  }
  if (params.scope === 'sector' && params.sector) {
    allocation.sector = params.sector;
  }
  if (params.scope === 'products' && cleanProducts) {
    allocation.products = cleanProducts;
  }
  if (params.linkedPurchaseInvoiceId && params.linkedPurchaseInvoiceId.trim()) {
    allocation.linkedPurchaseInvoiceId = params.linkedPurchaseInvoiceId.trim();
  }
  if (params.linkedPurchaseInvoiceLabel && params.linkedPurchaseInvoiceLabel.trim()) {
    allocation.linkedPurchaseInvoiceLabel = params.linkedPurchaseInvoiceLabel.trim();
  }

  return allocation;
}

/**
 * Verifica si una fecha YYYY-MM-DD cae dentro del filtro de período.
 */
export function matchesPeriodFilter(
  dateIso: string,
  periodFilter: CostPeriodFilter,
  todayIso: string = new Date().toISOString().split('T')[0]
): boolean {
  if (!periodFilter || periodFilter === 'all') return true;
  if (!dateIso || dateIso.length < 7) return false;

  if (periodFilter === 'this_month') {
    return dateIso.slice(0, 7) === todayIso.slice(0, 7);
  }
  if (periodFilter === 'last_90d') {
    const tDate = new Date(`${dateIso.slice(0, 10)}T00:00:00Z`).getTime();
    const tToday = new Date(`${todayIso.slice(0, 10)}T00:00:00Z`).getTime();
    if (isNaN(tDate) || isNaN(tToday)) return false;
    const diffDays = (tToday - tDate) / (1000 * 60 * 60 * 24);
    return diffDays >= -31 && diffDays <= 90;
  }
  if (/^\d{4}-\d{2}$/.test(periodFilter)) {
    return dateIso.slice(0, 7) === periodFilter;
  }
  return true;
}

const matchesBranchFilter = (entryBranch: string, branchFilter: string): boolean => {
  if (!branchFilter || branchFilter === 'todas') return true;
  return branchMatches(entryBranch, branchFilter);
};

/**
 * Reúne todos los gastos efectivos (directos e indirectos) evitando doble conteo entre Facturas y Gastos.
 * - Si una factura está anulada, se excluye.
 * - Si una factura ya tiene `linkedExpenseId` (o existe un gasto `exp-inv-${inv.id}`), se usa únicamente el gasto.
 */
export function collectEffectiveCostEntries(
  expenses: CRMExpense[],
  invoices: ExpenseInvoiceRecord[],
  options: {
    periodFilter: CostPeriodFilter;
    branchFilter: string;
    todayIso?: string;
  }
): {
  directEntries: EffectiveCostEntry[];
  indirectEntries: EffectiveCostEntry[];
  ignoredLinkedInvoicesCount: number;
  ignoredAnnulledInvoicesCount: number;
} {
  const todayIso = options.todayIso || new Date().toISOString().split('T')[0];
  const directEntries: EffectiveCostEntry[] = [];
  const indirectEntries: EffectiveCostEntry[] = [];
  const expenseIds = new Set<string>();
  let ignoredLinkedInvoicesCount = 0;
  let ignoredAnnulledInvoicesCount = 0;

  expenses.forEach((exp) => {
    expenseIds.add(exp.id);
    if (!matchesPeriodFilter(exp.date, options.periodFilter, todayIso)) return;
    if (!matchesBranchFilter(exp.branch, options.branchFilter)) return;

    const rawAmount = Number(exp.amount) || 0;
    const nature = resolveExpenseCostNature(exp);

    if (nature === 'directo') {
      const alloc = exp.directAllocation;
      const math = alloc
        ? computeDirectAllocationMath({
            amount: rawAmount,
            excludeVat21: Boolean(alloc.excludeVat21),
            totalUnits: Number(alloc.totalUnits) || 0,
          })
        : null;

      directEntries.push({
        id: exp.id,
        source: 'expense',
        date: exp.date,
        createdAt: exp.createdAt || exp.updatedAt,
        branch: exp.branch,
        type: exp.type || 'Variable',
        category: exp.category || 'Otros Gastos',
        detail: exp.detail || '',
        costNature: 'directo',
        rawAmount: round2(rawAmount),
        computableAmount: math ? math.computableAmount : round2(rawAmount),
        directAllocation: alloc
          ? {
              ...alloc,
              computableAmount: math ? math.computableAmount : alloc.computableAmount,
              unitCost: math ? math.unitCost : alloc.unitCost,
            }
          : undefined,
      });
    } else {
      indirectEntries.push({
        id: exp.id,
        source: 'expense',
        date: exp.date,
        createdAt: exp.createdAt || exp.updatedAt,
        branch: exp.branch,
        type: exp.type || 'Fijo',
        category: exp.category || 'Otros Gastos',
        detail: exp.detail || '',
        costNature: 'indirecto',
        rawAmount: round2(rawAmount),
        computableAmount: round2(rawAmount),
      });
    }
  });

  const invoicesById = new Map<string, ExpenseInvoiceRecord>();
  invoices.forEach((inv) => {
    if (inv.id) invoicesById.set(inv.id, inv);
  });

  invoices.forEach((inv) => {
    if (inv.status === 'anulada') {
      ignoredAnnulledInvoicesCount += 1;
      return;
    }
    if (inv.linkedExpenseId || expenseIds.has(`exp-inv-${inv.id}`)) {
      ignoredLinkedInvoicesCount += 1;
      return;
    }
    const effectiveDate = inv.paidDate || inv.issueDate;
    if (!matchesPeriodFilter(effectiveDate, options.periodFilter, todayIso)) return;
    if (!matchesBranchFilter(inv.branch, options.branchFilter)) return;

    const signedAmount =
      inv.invoiceType === 'Nota de Crédito'
        ? -(Number(inv.amount) || 0)
        : Number(inv.amount) || 0;
    const nature = resolveExpenseCostNature(inv);

    if (nature === 'directo') {
      const linkedPurchase = inv.linkedPurchaseInvoiceId
        ? invoicesById.get(inv.linkedPurchaseInvoiceId)
        : undefined;
      const linkedProducts =
        linkedPurchase && Array.isArray(linkedPurchase.purchasedItems) && linkedPurchase.purchasedItems.length > 0
          ? linkedPurchase.purchasedItems.filter((p) => Number(p.units) > 0)
          : undefined;
      const alloc = inv.directAllocation
        ? linkedProducts
          ? {
              ...inv.directAllocation,
              scope: 'products' as const,
              products: linkedProducts,
              totalUnits: linkedProducts.reduce((acc, p) => acc + (Number(p.units) || 0), 0),
              linkedPurchaseInvoiceId: linkedPurchase!.id,
              linkedPurchaseInvoiceLabel:
                inv.directAllocation.linkedPurchaseInvoiceLabel ||
                inv.linkedPurchaseInvoiceLabel ||
                `${linkedPurchase!.invoiceType} #${linkedPurchase!.invoiceNumber} · ${linkedPurchase!.supplierOrEntity}`,
            }
          : inv.directAllocation
        : linkedProducts
        ? buildDirectCostAllocation({
            amount: signedAmount,
            scope: 'products',
            transportOrConcept: inv.supplierOrEntity || 'Transporte / Flete',
            products: linkedProducts,
            linkedPurchaseInvoiceId: linkedPurchase!.id,
            linkedPurchaseInvoiceLabel:
              inv.linkedPurchaseInvoiceLabel ||
              `${linkedPurchase!.invoiceType} #${linkedPurchase!.invoiceNumber} · ${linkedPurchase!.supplierOrEntity}`,
            totalUnits: linkedProducts.reduce((acc, p) => acc + (Number(p.units) || 0), 0),
            excludeVat21: inv.invoiceType === 'Factura A',
          })
        : undefined;

      const math = alloc
        ? computeDirectAllocationMath({
            amount: signedAmount,
            excludeVat21: Boolean(alloc.excludeVat21),
            totalUnits: Number(alloc.totalUnits) || 0,
          })
        : null;

      directEntries.push({
        id: inv.id,
        source: 'invoice',
        date: effectiveDate,
        createdAt: inv.createdAt || inv.updatedAt,
        branch: inv.branch,
        type: inv.costType || 'Variable',
        category: inv.category || 'Otros Gastos',
        detail: `${inv.invoiceType} #${inv.invoiceNumber} · ${inv.supplierOrEntity}`,
        costNature: 'directo',
        rawAmount: round2(signedAmount),
        computableAmount: math ? math.computableAmount : round2(signedAmount),
        directAllocation: alloc
          ? {
              ...alloc,
              computableAmount: math ? math.computableAmount : alloc.computableAmount,
              unitCost: math ? math.unitCost : alloc.unitCost,
            }
          : undefined,
      });
    } else {
      indirectEntries.push({
        id: inv.id,
        source: 'invoice',
        date: effectiveDate,
        createdAt: inv.createdAt || inv.updatedAt,
        branch: inv.branch,
        type: inv.costType || 'Fijo',
        category: inv.category || 'Otros Gastos',
        detail: `${inv.invoiceType} #${inv.invoiceNumber} · ${inv.supplierOrEntity}`,
        costNature: 'indirecto',
        rawAmount: round2(signedAmount),
        computableAmount: round2(signedAmount),
      });
    }
  });

  return {
    directEntries,
    indirectEntries,
    ignoredLinkedInvoicesCount,
    ignoredAnnulledInvoicesCount,
  };
}

/**
 * Resuelve los costos directos unitarios ACUMULATIVOS por producto.
 * REGLA CLAVE: Las capas (Producto puntual + Proveedor + Rubro) y los conceptos distintos SIEMPRE SE SUMAN
 * y nunca se pisan entre sí. Solo se aplica promedio ponderado (o último envío) entre múltiples envíos
 * del mismo alcance + concepto/transporte.
 */
export function resolveAdditiveProductDirectCosts(
  priceItems: PriceListItem[],
  directEntries: EffectiveCostEntry[],
  aggregationMode: DirectCostAggregationMode = 'weighted_avg'
): Record<string, ProductDirectCostResolution> {
  const result: Record<string, ProductDirectCostResolution> = {};

  interface CandidateLayerEntry {
    scope: DirectCostAllocationScope;
    category: string;
    transportOrConcept: string;
    targetLabel: string;
    unitCost: number;
    weightUnits: number;
    date: string;
    createdAt: string;
    excludeVat21: boolean;
  }

  priceItems.forEach((item) => {
    const itemCodeKey = normalizeCodeKey(item.code);
    const itemSupplierNorm = normalizeMatchText(item.supplierName || '');
    const grouped: Record<string, CandidateLayerEntry[]> = {};

    directEntries.forEach((entry) => {
      const alloc = entry.directAllocation;
      if (!alloc || !(Number(alloc.totalUnits) > 0)) return;

      let matches = false;
      let weightUnits = Number(alloc.totalUnits) || 0;
      let targetLabel = '';

      if (alloc.scope === 'products') {
        const matchedProduct = (alloc.products || []).find((p) => {
          if (p.priceItemId && p.priceItemId === item.id) return true;
          if (itemCodeKey && p.code && normalizeCodeKey(p.code) === itemCodeKey) return true;
          return false;
        });
        if (matchedProduct && Number(matchedProduct.units) > 0) {
          matches = true;
          weightUnits = Number(matchedProduct.units) || 1;
          targetLabel = alloc.linkedPurchaseInvoiceLabel
            ? `Flete de ${alloc.linkedPurchaseInvoiceLabel} (${matchedProduct.units} u.)`
            : `Producto puntual (${matchedProduct.units} u.)`;
        }
      } else if (alloc.scope === 'supplier') {
        const allocSupNorm = normalizeMatchText(alloc.supplierName || '');
        if (allocSupNorm && itemSupplierNorm && allocSupNorm === itemSupplierNorm) {
          matches = true;
          targetLabel = `Proveedor: ${alloc.supplierName}`;
        }
      } else if (alloc.scope === 'sector') {
        if (alloc.sector && alloc.sector === item.sector) {
          matches = true;
          targetLabel = `Rubro: ${alloc.sector}`;
        }
      }

      if (!matches) return;

      const conceptLabel = (alloc.transportOrConcept || entry.category || 'Costo directo').trim();
      const groupKey = `${alloc.scope}::${normalizeMatchText(conceptLabel)}`;
      if (!grouped[groupKey]) grouped[groupKey] = [];
      grouped[groupKey].push({
        scope: alloc.scope,
        category: entry.category,
        transportOrConcept: conceptLabel,
        targetLabel,
        unitCost: Number(alloc.unitCost) || 0,
        weightUnits,
        date: entry.date || '',
        createdAt: entry.createdAt || '',
        excludeVat21: Boolean(alloc.excludeVat21),
      });
    });

    const layerTotals = { products: 0, supplier: 0, sector: 0 };
    const breakdown: DirectCostBreakdownLayer[] = [];

    Object.entries(grouped).forEach(([groupKey, entries]) => {
      const sorted = [...entries].sort((a, b) => {
        const dateCmp = (b.date || '').localeCompare(a.date || '');
        if (dateCmp !== 0) return dateCmp;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
      const latest = sorted[0];

      let resolvedUnitCost = 0;
      let totalUnits = 0;

      if (aggregationMode === 'latest') {
        resolvedUnitCost = round2(latest.unitCost);
        totalUnits = latest.weightUnits;
      } else {
        const weightedSum = entries.reduce((acc, e) => acc + e.unitCost * e.weightUnits, 0);
        totalUnits = entries.reduce((acc, e) => acc + e.weightUnits, 0);
        resolvedUnitCost = totalUnits > 0 ? round2(weightedSum / totalUnits) : 0;
      }

      layerTotals[latest.scope] = round2(layerTotals[latest.scope] + resolvedUnitCost);
      breakdown.push({
        groupKey,
        scope: latest.scope,
        category: latest.category,
        transportOrConcept: latest.transportOrConcept,
        targetLabel: latest.targetLabel,
        unitCost: resolvedUnitCost,
        shipmentCount: entries.length,
        totalUnits,
        latestDate: latest.date,
        excludeVat21:
          aggregationMode === 'latest'
            ? latest.excludeVat21
            : entries.some((e) => e.excludeVat21),
        modeUsed: aggregationMode,
      });
    });

    breakdown.sort((a, b) => b.unitCost - a.unitCost);
    const totalDirectUnitCost = round2(
      layerTotals.products + layerTotals.supplier + layerTotals.sector
    );

    result[item.id] = {
      totalDirectUnitCost,
      layerTotals,
      breakdown,
    };
  });

  return result;
}

/**
 * Cruza ventas reales registradas (`SalesBatchRecord` / `Base_General`) contra las Listas de Precios
 * por código normalizado o nombre. Toda fila que no coincide se aísla limpiamente en `unlinkedSales`
 * sin romper ni distorsionar los márgenes calculados.
 */
export function matchSalesToPriceItems(
  salesBatches: SalesBatchRecord[],
  priceItems: PriceListItem[],
  options: {
    periodFilter: CostPeriodFilter;
    branchFilter: string;
    todayIso?: string;
  }
): SalesMatchingResult {
  const todayIso = options.todayIso || new Date().toISOString().split('T')[0];

  const byCode = new Map<string, PriceListItem>();
  const byName = new Map<string, PriceListItem>();

  priceItems.forEach((item) => {
    const codeKey = normalizeCodeKey(item.code);
    if (codeKey && !byCode.has(codeKey)) {
      byCode.set(codeKey, item);
    }
    const nameKey = normalizeMatchText(item.name);
    if (nameKey && !byName.has(nameKey)) {
      byName.set(nameKey, item);
    }
  });

  const matchedByItemId: Record<string, MatchedItemSalesTotals> = {};
  const unlinkedRows: UnlinkedSaleRowSummary[] = [];
  let linkedRowCount = 0;
  let linkedUnits = 0;
  let linkedRevenue = 0;
  let unlinkedUnits = 0;
  let unlinkedRevenue = 0;

  salesBatches.forEach((batch) => {
    const rows: SalesGeneralRow[] = Array.isArray(batch.rows) ? batch.rows : [];
    rows.forEach((row) => {
      const rowDate = row.dateIso || batch.dateIso || '';
      const rowBranch = row.local || batch.branch || '';
      if (!matchesPeriodFilter(rowDate, options.periodFilter, todayIso)) return;
      if (!matchesBranchFilter(rowBranch, options.branchFilter)) return;

      const qty = Number(row.cantidad) || 0;
      const unitPrice = Number(row.precioUnitario) || 0;
      const lineTotal =
        Number(row.total) > 0
          ? Number(row.total)
          : round2(qty * unitPrice);

      const codeKey = normalizeCodeKey(row.codigo || '');
      const nameKey = normalizeMatchText(row.detalle || '');
      const isReturnOrAdjustment =
        codeKey === 'DEV' ||
        nameKey.includes('devolucion') ||
        nameKey.includes('saldo a favor') ||
        qty <= 0;

      let matchedItem: PriceListItem | undefined;
      if (!isReturnOrAdjustment) {
        if (codeKey) {
          matchedItem = byCode.get(codeKey);
        }
        if (!matchedItem && nameKey) {
          matchedItem = byName.get(nameKey);
        }
      }

      if (matchedItem && qty > 0) {
        linkedRowCount += 1;
        linkedUnits += qty;
        linkedRevenue = round2(linkedRevenue + lineTotal);

        if (!matchedByItemId[matchedItem.id]) {
          matchedByItemId[matchedItem.id] = {
            soldUnits: 0,
            soldRevenue: 0,
            salesRowCount: 0,
            avgRealSalePrice: 0,
          };
        }
        const agg = matchedByItemId[matchedItem.id];
        agg.soldUnits += qty;
        agg.soldRevenue = round2(agg.soldRevenue + lineTotal);
        agg.salesRowCount += 1;
        agg.avgRealSalePrice = agg.soldUnits > 0 ? round2(agg.soldRevenue / agg.soldUnits) : 0;
      } else {
        unlinkedUnits += qty;
        unlinkedRevenue = round2(unlinkedRevenue + lineTotal);
        unlinkedRows.push({
          id: row.id || `${batch.id}-${unlinkedRows.length}`,
          dateIso: rowDate,
          local: rowBranch,
          codigo: row.codigo || '—',
          detalle: row.detalle || 'Sin descripción',
          cantidad: qty,
          precioUnitario: unitPrice,
          total: lineTotal,
          isReturnOrAdjustment,
        });
      }
    });
  });

  unlinkedRows.sort((a, b) => b.total - a.total);

  return {
    matchedByItemId,
    linkedRowCount,
    linkedUnits,
    linkedRevenue,
    unlinkedSales: {
      rowCount: unlinkedRows.length,
      totalUnits: unlinkedUnits,
      totalRevenue: unlinkedRevenue,
      rows: unlinkedRows,
    },
  };
}

/**
 * Calcula el reporte integral de Rentabilidad Real y Costo Real Unitario por Producto,
 * manteniendo SIEMPRE separados el Margen Bruto Real y los Gastos Indirectos de Estructura.
 */
export function computeRealProfitabilityReport(params: {
  priceItems: PriceListItem[];
  expenses: CRMExpense[];
  invoices: ExpenseInvoiceRecord[];
  salesBatches: SalesBatchRecord[];
  periodFilter: CostPeriodFilter;
  branchFilter: string;
  aggregationMode: DirectCostAggregationMode;
  referencePriceColumn: ReferencePriceColumn;
  includeHiddenItems?: boolean;
  todayIso?: string;
}): RealProfitabilityReport {
  const todayIso = params.todayIso || new Date().toISOString().split('T')[0];

  const scopedPriceItems = params.priceItems.filter(
    (item) => Number(item.costo || 0) > 0 && (params.includeHiddenItems || !item.hidden)
  );

  const {
    directEntries,
    indirectEntries,
    ignoredLinkedInvoicesCount,
    ignoredAnnulledInvoicesCount,
  } = collectEffectiveCostEntries(params.expenses, params.invoices, {
    periodFilter: params.periodFilter,
    branchFilter: params.branchFilter,
    todayIso,
  });

  const directResolutionMap = resolveAdditiveProductDirectCosts(
    scopedPriceItems,
    directEntries,
    params.aggregationMode
  );

  const salesMatching = matchSalesToPriceItems(params.salesBatches, scopedPriceItems, {
    periodFilter: params.periodFilter,
    branchFilter: params.branchFilter,
    todayIso,
  });

  let linkedBaseCost = 0;
  let linkedDirectCost = 0;
  let productsWithDirectCost = 0;
  let productsWithRealSales = 0;
  let lowRealMarginCount = 0;
  let sumBaseMargin = 0;
  let sumRealMargin = 0;

  const productRows: ProductProfitabilityRow[] = scopedPriceItems.map((item) => {
    const costoBase = round2(Number(item.costo) || 0);
    const resolution = directResolutionMap[item.id] || {
      totalDirectUnitCost: 0,
      layerTotals: { products: 0, supplier: 0, sector: 0 },
      breakdown: [],
    };
    const directUnitCost = resolution.totalDirectUnitCost;
    const realUnitCost = round2(costoBase + directUnitCost);

    const referencePrice =
      params.referencePriceColumn === 'publico'
        ? Number(item.publico) || 0
        : params.referencePriceColumn === 'empSinIva'
          ? Number(item.empSinIva) || 0
          : Number(item.lista) || 0;

    const baseGrossMarginPct = computeGrossMarginPct(costoBase, referencePrice);
    const realGrossMarginPct = computeGrossMarginPct(realUnitCost, referencePrice);
    const marginDeltaPct = round1(realGrossMarginPct - baseGrossMarginPct);
    const realGrossProfitPerUnit = round2(referencePrice - realUnitCost);
    const realMarkupPct = computeMarkupPct(realUnitCost, referencePrice);

    const saleAgg = salesMatching.matchedByItemId[item.id];
    const soldUnits = saleAgg?.soldUnits || 0;
    const soldRevenue = saleAgg?.soldRevenue || 0;
    const avgRealSalePrice = saleAgg?.avgRealSalePrice || 0;

    const linkedBaseCostTotal = round2(soldUnits * costoBase);
    const linkedDirectCostTotal = round2(soldUnits * directUnitCost);
    const linkedRealGrossProfit = round2(
      soldRevenue - linkedBaseCostTotal - linkedDirectCostTotal
    );
    const linkedRealGrossMarginPct =
      soldRevenue > 0 ? round1((linkedRealGrossProfit / soldRevenue) * 100) : null;

    if (directUnitCost > 0) productsWithDirectCost += 1;
    if (soldUnits > 0) {
      productsWithRealSales += 1;
      linkedBaseCost = round2(linkedBaseCost + linkedBaseCostTotal);
      linkedDirectCost = round2(linkedDirectCost + linkedDirectCostTotal);
    }
    if (realGrossMarginPct < 20) lowRealMarginCount += 1;
    sumBaseMargin += baseGrossMarginPct;
    sumRealMargin += realGrossMarginPct;

    return {
      item,
      costoBase,
      directUnitCost,
      realUnitCost,
      layerTotals: resolution.layerTotals,
      directBreakdown: resolution.breakdown,
      referencePrice,
      baseGrossMarginPct,
      realGrossMarginPct,
      marginDeltaPct,
      realGrossProfitPerUnit,
      realMarkupPct,
      soldUnits,
      soldRevenue,
      avgRealSalePrice,
      linkedBaseCostTotal,
      linkedDirectCostTotal,
      linkedRealGrossProfit,
      linkedRealGrossMarginPct,
    };
  });

  // Agrupar gastos indirectos por categoría (nunca prorrateados al costo unitario)
  const indirectTotal = round2(
    indirectEntries.reduce((acc, e) => acc + (Number(e.rawAmount) || 0), 0)
  );
  const indirectMap: Record<
    string,
    { category: string; type: 'Fijo' | 'Variable'; amount: number; count: number }
  > = {};
  indirectEntries.forEach((e) => {
    const cat = (e.category || 'Otros Gastos').trim();
    const key = `${cat}::${e.type}`;
    if (!indirectMap[key]) {
      indirectMap[key] = { category: cat, type: e.type, amount: 0, count: 0 };
    }
    indirectMap[key].amount = round2(indirectMap[key].amount + e.rawAmount);
    indirectMap[key].count += 1;
  });

  const linkedSalesRevenue = salesMatching.linkedRevenue;
  const linkedGrossProfit = round2(linkedSalesRevenue - linkedBaseCost - linkedDirectCost);
  const linkedGrossMarginPct =
    linkedSalesRevenue > 0 ? round1((linkedGrossProfit / linkedSalesRevenue) * 100) : 0;
  const netOperatingProfit = round2(linkedGrossProfit - indirectTotal);
  const netOperatingMarginPct =
    linkedSalesRevenue > 0 ? round1((netOperatingProfit / linkedSalesRevenue) * 100) : 0;
  const indirectCoveragePct =
    indirectTotal > 0
      ? round1((linkedGrossProfit / indirectTotal) * 100)
      : linkedGrossProfit > 0
        ? 100
        : 0;

  const indirectByCategory: IndirectCategoryBreakdown[] = Object.values(indirectMap)
    .map((row) => ({
      ...row,
      pctOfLinkedSales:
        linkedSalesRevenue > 0 ? round1((row.amount / linkedSalesRevenue) * 100) : 0,
      pctOfIndirectTotal: indirectTotal > 0 ? round1((row.amount / indirectTotal) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  // Ranking de costos directos por transporte / concepto
  let directTotalComputable = 0;
  let unassignedDirectTotal = 0;
  const directRankingMap: Record<string, DirectConceptRankingRow> = {};

  directEntries.forEach((e) => {
    directTotalComputable = round2(directTotalComputable + e.computableAmount);
    const alloc = e.directAllocation;
    if (!alloc || !(Number(alloc.totalUnits) > 0)) {
      unassignedDirectTotal = round2(unassignedDirectTotal + e.computableAmount);
      return;
    }
    const concept = (alloc.transportOrConcept || e.category || 'Costo directo').trim();
    const targetLabel =
      alloc.scope === 'supplier'
        ? `Proveedor: ${alloc.supplierName || '—'}`
        : alloc.scope === 'sector'
          ? `Rubro: ${alloc.sector || '—'}`
          : `${alloc.products?.length || 0} producto(s) puntual(es)`;

    const key = `${alloc.scope}::${normalizeMatchText(concept)}::${normalizeMatchText(targetLabel)}`;
    if (!directRankingMap[key]) {
      directRankingMap[key] = {
        key,
        concept,
        category: e.category,
        scope: alloc.scope,
        targetLabel,
        totalRawAmount: 0,
        totalComputableAmount: 0,
        totalUnits: 0,
        avgUnitCost: 0,
        entriesCount: 0,
        hasVatDiscount: false,
      };
    }
    const bucket = directRankingMap[key];
    bucket.totalRawAmount = round2(bucket.totalRawAmount + e.rawAmount);
    bucket.totalComputableAmount = round2(bucket.totalComputableAmount + e.computableAmount);
    bucket.totalUnits += Number(alloc.totalUnits) || 0;
    bucket.entriesCount += 1;
    bucket.hasVatDiscount = bucket.hasVatDiscount || Boolean(alloc.excludeVat21);
    bucket.avgUnitCost =
      bucket.totalUnits > 0 ? round2(bucket.totalComputableAmount / bucket.totalUnits) : 0;
  });

  const directRanking = Object.values(directRankingMap).sort(
    (a, b) => b.totalComputableAmount - a.totalComputableAmount
  );

  const count = scopedPriceItems.length;

  return {
    incomeStatement: {
      linkedSalesRevenue,
      linkedUnitsSold: salesMatching.linkedUnits,
      linkedRowCount: salesMatching.linkedRowCount,
      linkedBaseCost,
      linkedDirectCost,
      linkedGrossProfit,
      linkedGrossMarginPct,
      indirectTotal,
      indirectCount: indirectEntries.length,
      netOperatingProfit,
      netOperatingMarginPct,
      indirectCoveragePct,
      directTotalComputable,
      directEntriesCount: directEntries.length,
      unassignedDirectTotal,
      ignoredLinkedInvoicesCount,
      ignoredAnnulledInvoicesCount,
      unlinkedSales: salesMatching.unlinkedSales,
    },
    productRows,
    indirectByCategory,
    directRanking,
    summaryStats: {
      totalProductsAnalyzed: count,
      productsWithDirectCost,
      productsWithRealSales,
      lowRealMarginCount,
      avgBaseMarginPct: count > 0 ? round1(sumBaseMargin / count) : 0,
      avgRealMarginPct: count > 0 ? round1(sumRealMargin / count) : 0,
    },
  };
}
