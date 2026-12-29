import React, { useEffect, useMemo, useState } from 'react';
import {
  CRMContactRecord,
  CRMExpense,
  CRMOrder,
  ExpenseInvoiceRecord,
  PriceListItem,
  PriceQuoteLineItem,
  PriceQuotePriceMode,
  PriceQuoteRecord,
  PriceQuoteStatus,
  PriceSectorKey,
  PricingModuleConfig,
  Product,
  QuoteExpectedPaymentMethod,
  QuoteSizeMatrixType,
  SyncablePriceColumnKey,
  UserSession,
} from '../../types';
import {
  buildExcelQuoteSizeRows,
  DEFAULT_QUOTE_CONDITIONS,
  DEFAULT_SECTOR_RULES,
  formatArs,
  inferSectorFromCatalogProduct,
  inferSizeMatrixForSector,
  isManualQuoteLine,
  KNOWN_QUOTE_SELLERS,
  mapQuoteLineSizesToCols,
  recalculateQuoteTotals,
  resolveQuoteSheetHeader,
  resolveQuoteSizeMatrices,
  resolveQuoteUnitPrice,
} from '../../utils/pricingEngine';
import {
  getSyncedItemPrice,
  SyncPriceColumnSource,
} from '../../utils/pricingSyncColumn';
import {
  collectEffectiveCostEntries,
  ProductDirectCostResolution,
  resolveAdditiveProductDirectCosts,
} from '../../utils/directCostingEngine';
import { canApprovePriceQuotes } from '../../utils/permissions';
import { savePriceQuote, deletePriceQuote, savePricingModuleConfig } from '../../services/pricingFirebase';
import {
  saveCRMContact,
  saveCRMOrder,
  subscribeToCRMExpenses,
  subscribeToCRMOrders,
  subscribeToExpenseInvoices,
} from '../../services/firebase';
import {
  ensureBranchOperatorSession,
  resolveActorDisplayName,
  useIndividualCollaborators,
} from '../../utils/staffHelpers';
import { useConfiguredBranches } from '../../utils/useConfiguredBranches';
import { ExcelColumnHeader } from '../sales/ExcelColumnHeader';
import { ExcelTableFilterBar } from '../shared/ExcelTableFilterBar';
import { ExcelColumnDef, useExcelTableFilters } from '../../utils/useExcelTableFilters';
import {
  branchMatches,
  formatCompactBranchLabel,
  resolveBranchSessionLocation,
} from '../../utils/rrhhBranches';
import {
  buildPersonalQuoteSellerOptions,
  filterQuotesByBranchScope,
  formatQuoteBranchBadge,
  formatQuoteCollaboratorsLabel,
  parseQuoteCollaboratorList,
  resolveQuoteBranchScope,
  validateQuoteAttribution,
} from '../../utils/quoteAttribution';
import { useUnifiedDirectory } from '../../utils/useUnifiedDirectory';
import { generateQuoteExcelPdfDataUrl } from '../../utils/pdfGenerators';
import {
  buildCanonicalCompanyContactPayload,
  buildCrmOrderPayloadFromQuote,
  DirectoryCompanyCandidate,
  normalizeCompanyKey,
  resolveInitialTargetOrderIdForQuote,
} from '../../utils/companyDirectorySync';
import {
  buildUpdatedQuoteSeqConfig,
  formatQuoteSequenceNumber,
  resolveNextQuoteSeqForBranch,
} from '../../utils/quoteSequence';
import { CompanyDirectorySelector } from '../shared/CompanyDirectorySelector';
import {
  buildSyncedColorOptionsForLine,
  buildVerticalSpineChars,
  computeAutoQuotePdfColWidths,
  formatCompactQuoteNumber,
  formatQuoteColorText,
  formatQuoteDateShort,
  formatQuoteHeaderMaker,
  formatQuoteMoneyExcel,
  getPopulatedQuoteItems,
  resolveQuoteConditionsText,
} from '../../utils/quotePdfHelpers';
import {
  buildUpdatedQuoteWithRevision,
  syncCRMOrderFromRevisedQuote,
} from '../../utils/quoteRevisionEngine';
import { QuoteRevisionTimeline } from './QuoteRevisionTimeline';
import {
  evaluatePaymentCommercialImpact,
  EXPECTED_PAYMENT_METHOD_OPTIONS,
  formatExpectedPaymentSummary,
  getExpectedPaymentOption,
  normalizeExpectedPaymentMethod,
  PaymentCommercialEvaluation,
} from '../../utils/paymentMethodHelpers';
import { resolveQuoteIvaSummary } from '../../utils/quoteIvaHelpers';
import {
  AlertTriangle,
  Building2,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  CreditCard,
  Download,
  Edit3,
  FilePlus2,
  FileText,
  History,
  Layers,
  Lock,
  Palette,
  Percent,
  Plus,
  Printer,
  Save,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
  XCircle,
  SlidersHorizontal,
} from 'lucide-react';
import { ActionDropdownItem, ActionDropdownMenu } from '../shared/ActionDropdownMenu';
import { EditableZone } from '../shared/VisualEditorContext';

export type QuoteSubViewKey = 'builder' | 'approvals' | 'history';

interface PricingQuotesTabProps {
  priceItems: PriceListItem[];
  products: Product[];
  quotes: PriceQuoteRecord[];
  contacts: CRMContactRecord[];
  config: PricingModuleConfig;
  userSession: UserSession;
  initialSubView?: QuoteSubViewKey;
  subViewTrigger?: number;
  onSubViewChange?: (sv: QuoteSubViewKey) => void;
}

const PRICE_MODE_OPTIONS: Array<{ value: PriceQuotePriceMode; label: string; hint: string }> = [
  {
    value: 'auto_escala',
    label: 'Automático por Escala (Google Sheets)',
    hint: '<10u Precio Lista · 10-50u Emp+10% · 51-119u Emp+5% · ≥120u Emp Base (VTV/Niños/Acc: +36% / +15%)',
  },
  {
    value: 'auto_menos_5',
    label: 'Automático -5%',
    hint: 'Escala automática de Google Sheets con 5% de descuento adicional',
  },
  {
    value: 'auto_menos_10',
    label: 'Automático -10%',
    hint: 'Escala automática de Google Sheets con 10% de descuento adicional',
  },
  {
    value: 'auto_menos_15',
    label: 'Automático -15%',
    hint: 'Escala automática de Google Sheets con 15% de descuento adicional',
  },
  {
    value: 'auto_menos_pct',
    label: 'Automático - % Personalizado',
    hint: 'Aplica un descuento porcentual libre sobre la escala automática',
  },
  {
    value: 'lista_final',
    label: 'Precio Lista (Directo)',
    hint: 'Usa el Precio Lista sincronizado con Catálogo y Buscador sin descuento',
  },
  {
    value: 'lista_menos_5',
    label: 'Precio Lista -5%',
    hint: 'Precio Lista sincronizado con 5% de descuento',
  },
  {
    value: 'lista_menos_10',
    label: 'Precio Lista -10%',
    hint: 'Precio Lista sincronizado con 10% de descuento',
  },
  {
    value: 'lista_menos_15',
    label: 'Precio Lista -15%',
    hint: 'Precio Lista sincronizado con 15% de descuento',
  },
  {
    value: 'lista_menos_20',
    label: 'Precio Lista -20%',
    hint: 'Precio Lista sincronizado con 20% de descuento',
  },
  {
    value: 'lista_menos_pct',
    label: 'Precio Lista - % Personalizado',
    hint: 'Descuento porcentual libre sobre Precio Lista',
  },
  {
    value: 'lista_menos_iva',
    label: 'Precio Lista - IVA (/ 1.21)',
    hint: 'Toma Precio Lista y descuenta IVA 21%',
  },
  {
    value: 'lista_menos_10_iva',
    label: 'Precio Lista - 10% - IVA',
    hint: 'Precio Lista con 10% descuento neto sin IVA',
  },
  { value: 'empresa_mas_10', label: 'Empresa +10% (s/IVA)', hint: 'Fuerza EMP S/IVA + 10% en todos los renglones' },
  { value: 'empresa_mas_5', label: 'Empresa +5% (s/IVA)', hint: 'Fuerza EMP S/IVA + 5% en todos los renglones' },
  { value: 'empresa_base', label: 'Empresa Base ≥120u (s/IVA)', hint: 'Fuerza EMP S/IVA directo' },
  { value: 'empresa_mas_pct', label: 'Empresa + % Personalizado', hint: 'Ajuste porcentual libre sobre EMP S/IVA' },
  { value: 'manual', label: 'Edición Manual por Ítem', hint: 'Permite fijar manualmente el precio unitario de cada línea' },
];

const QUICK_TARIFF_PRESETS: Array<{ value: PriceQuotePriceMode; shortLabel: string }> = [
  { value: 'auto_escala', shortLabel: 'Automático' },
  { value: 'auto_menos_5', shortLabel: 'Auto -5%' },
  { value: 'auto_menos_10', shortLabel: 'Auto -10%' },
  { value: 'lista_final', shortLabel: 'Precio Lista' },
  { value: 'lista_menos_5', shortLabel: 'Lista -5%' },
  { value: 'lista_menos_10', shortLabel: 'Lista -10%' },
  { value: 'lista_menos_15', shortLabel: 'Lista -15%' },
];

const STATUS_LABEL_MAP: Record<PriceQuoteStatus, { label: string; cls: string }> = {
  borrador: { label: 'Borrador', cls: 'bg-neutral-100 text-neutral-700 border-neutral-300' },
  pendiente_aprobacion: {
    label: 'Pendiente Control',
    cls: 'bg-amber-100 text-amber-950 border-amber-400',
  },
  observada: {
    label: 'Observada / Corregir',
    cls: 'bg-red-50 text-red-800 border-red-300',
  },
  aprobada: { label: 'Aprobada', cls: 'bg-emerald-50 text-emerald-800 border-emerald-300' },
  enviada: { label: 'Enviada', cls: 'bg-blue-50 text-blue-800 border-blue-300' },
  crm_enviada: { label: 'En Gestión Pedidos', cls: 'bg-indigo-50 text-indigo-900 border-indigo-300' },
  vencida: { label: 'Vencida', cls: 'bg-neutral-200 text-neutral-700 border-neutral-400' },
};

const isQuoteStatusApproved = (status?: PriceQuoteStatus): boolean =>
  status === 'aprobada' || status === 'enviada' || status === 'crm_enviada';

const formatShortDateTime = (iso?: string): string => {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
};

interface QuoteControlLineAudit {
  line: PriceQuoteLineItem;
  precioListaUnit: number;
  diffVsListaPct: number | null;
  expectedScaleUnit: number;
  diffVsScaleAmt: number;
  diffVsScalePct: number;
  diffVsEmpBasePct: number | null;
  baseCost: number | null;
  directCostUnit: number;
  realCost: number | null;
  grossMarginPct: number | null;
  markupOverCostPct: number | null;
  isBelowScale: boolean;
  isBelowCost: boolean;
}

interface QuoteControlAudit {
  calc: PriceQuoteRecord;
  modeLabel: string;
  expectedScaleLabel: string;
  lines: QuoteControlLineAudit[];
  totalQuotedGoods: number;
  totalExpectedScaleGoods: number;
  totalLogoCost: number;
  overallDiffVsScaleAmt: number;
  overallDiffVsScalePct: number;
  totalRealCost: number;
  coveredGoodsForCost: number;
  itemsWithCostCount: number;
  overallGrossMarginPct: number | null;
  overallMarkupPct: number | null;
  estimatedGrossProfit: number | null;
  belowScaleCount: number;
  belowCostCount: number;
  paymentImpact: PaymentCommercialEvaluation;
  alerts: Array<{ severity: 'high' | 'warn'; text: string }>;
}

function analyzeQuoteForControl(
  q: PriceQuoteRecord,
  priceItems: PriceListItem[],
  sectorRules: PricingModuleConfig['sectorRules'],
  syncPriceColumn: SyncPriceColumnSource,
  directCostByItemId: Record<string, ProductDirectCostResolution> = {}
): QuoteControlAudit {
  const calc = recalculateQuoteTotals(q, sectorRules);
  const modeMeta = PRICE_MODE_OPTIONS.find((m) => m.value === calc.priceMode);
  const modeLabel =
    calc.priceMode === 'empresa_mas_pct'
      ? `Empresa ${Number(calc.customPricePct ?? 0) >= 0 ? '+' : ''}${Number(calc.customPricePct ?? 0)}% (s/IVA)`
      : calc.priceMode === 'lista_menos_pct'
        ? `Precio Lista -${Number(calc.customPricePct ?? 0)}%`
        : calc.priceMode === 'auto_menos_pct'
          ? `Automático -${Number(calc.customPricePct ?? 0)}%`
          : modeMeta?.label || calc.priceMode;

  const u = calc.totalUnits;
  const expectedScaleLabel =
    u < 10
      ? `<10 u. · Precio Lista`
      : u <= 20
        ? `10–20 u. · Emp+10% (VTV/Niños/Acc: +36%)`
        : u <= 50
          ? `21–50 u. · Emp+10% (VTV/Niños/Acc: +15%)`
          : u <= 119
            ? `51–119 u. · Emp+5% (VTV/Niños/Acc: +15%)`
            : `≥120 u. · Empresa Base (VTV/Niños/Acc: +15%)`;

  const byId = new Map<string, PriceListItem>();
  const byCode = new Map<string, PriceListItem>();
  priceItems.forEach((pi) => {
    byId.set(pi.id, pi);
    const normCode = String(pi.code || '').trim().toUpperCase();
    if (normCode && !byCode.has(normCode)) byCode.set(normCode, pi);
  });

  let totalQuotedGoods = 0;
  let totalExpectedScaleGoods = 0;
  let totalLogoCost = 0;
  let totalRealCost = 0;
  let coveredGoodsForCost = 0;
  let itemsWithCostCount = 0;
  let belowScaleCount = 0;
  let belowCostCount = 0;

  const lines: QuoteControlLineAudit[] = calc.items.map((line) => {
    const matchedPi =
      (line.priceItemId ? byId.get(line.priceItemId) : undefined) ||
      byCode.get(String(line.code || '').trim().toUpperCase());

    const liveSyncedLista = matchedPi
      ? getSyncedItemPrice(matchedPi, syncPriceColumn) || Number(matchedPi.lista || 0)
      : 0;
    const precioListaUnit = Math.round(
      liveSyncedLista > 0 ? liveSyncedLista : Number(line.baseLista || 0)
    );

    const lineForScale =
      precioListaUnit > 0 && precioListaUnit !== line.baseLista
        ? { ...line, baseLista: precioListaUnit }
        : line;

    const expectedScaleUnit = resolveQuoteUnitPrice(
      lineForScale,
      calc.totalUnits,
      'auto_escala',
      0,
      sectorRules
    );
    const quotedUnit = Number(line.unitPrice || 0);
    const diffVsListaPct =
      precioListaUnit > 0 ? ((quotedUnit - precioListaUnit) / precioListaUnit) * 100 : null;
    const diffVsScaleAmt = quotedUnit - expectedScaleUnit;
    const diffVsScalePct =
      expectedScaleUnit > 0 ? ((quotedUnit - expectedScaleUnit) / expectedScaleUnit) * 100 : 0;
    const diffVsEmpBasePct =
      line.baseEmpSinIva > 0
        ? ((quotedUnit - line.baseEmpSinIva) / line.baseEmpSinIva) * 100
        : null;

    const baseCost =
      matchedPi && Number(matchedPi.costo || 0) > 0 ? Math.round(Number(matchedPi.costo)) : null;
    const directCostUnit = matchedPi
      ? Math.round(Number(directCostByItemId[matchedPi.id]?.totalDirectUnitCost || 0))
      : 0;
    const realCost = baseCost !== null ? Math.round(baseCost + directCostUnit) : null;

    const grossMarginPct =
      realCost !== null && quotedUnit > 0 ? ((quotedUnit - realCost) / quotedUnit) * 100 : null;
    const markupOverCostPct =
      realCost !== null && realCost > 0 ? ((quotedUnit - realCost) / realCost) * 100 : null;

    const isBelowScale = expectedScaleUnit > 0 && quotedUnit < expectedScaleUnit * 0.995;
    const isBelowCost = realCost !== null && quotedUnit < realCost;

    if (isBelowScale) belowScaleCount += 1;
    if (isBelowCost) belowCostCount += 1;

    totalQuotedGoods += line.quantity * quotedUnit;
    totalExpectedScaleGoods += line.quantity * expectedScaleUnit;
    totalLogoCost += line.quantity * Number(line.logoUnitCost || 0);

    if (realCost !== null) {
      totalRealCost += line.quantity * realCost;
      coveredGoodsForCost += line.quantity * quotedUnit;
      itemsWithCostCount += 1;
    }

    return {
      line,
      precioListaUnit,
      diffVsListaPct,
      expectedScaleUnit,
      diffVsScaleAmt,
      diffVsScalePct,
      diffVsEmpBasePct,
      baseCost,
      directCostUnit,
      realCost,
      grossMarginPct,
      markupOverCostPct,
      isBelowScale,
      isBelowCost,
    };
  });

  const overallDiffVsScaleAmt = Math.round(totalQuotedGoods - totalExpectedScaleGoods);
  const overallDiffVsScalePct =
    totalExpectedScaleGoods > 0
      ? ((totalQuotedGoods - totalExpectedScaleGoods) / totalExpectedScaleGoods) * 100
      : 0;

  const overallGrossMarginPct =
    totalRealCost > 0 && coveredGoodsForCost > 0
      ? ((coveredGoodsForCost - totalRealCost) / coveredGoodsForCost) * 100
      : null;
  const overallMarkupPct =
    totalRealCost > 0 ? ((coveredGoodsForCost - totalRealCost) / totalRealCost) * 100 : null;
  const estimatedGrossProfit =
    totalRealCost > 0 ? Math.round(coveredGoodsForCost - totalRealCost) : null;

  const alerts: Array<{ severity: 'high' | 'warn'; text: string }> = [];

  if (belowCostCount > 0) {
    alerts.push({
      severity: 'high',
      text: `${belowCostCount} artículo(s) cotizados POR DEBAJO DEL COSTO real de compra/confección.`,
    });
  }
  if (calc.priceMode === 'manual') {
    alerts.push({
      severity: 'warn',
      text: 'Modo de tarifa MANUAL: el vendedor editó precios unitarios manualmente.',
    });
  } else if (calc.priceMode !== 'auto_escala') {
    alerts.push({
      severity: 'warn',
      text: `Tarifa especial aplicada (${modeLabel}) en lugar de Escala Automática (${expectedScaleLabel}).`,
    });
  }
  if (belowScaleCount > 0) {
    alerts.push({
      severity: overallDiffVsScalePct <= -10 ? 'high' : 'warn',
      text: `${belowScaleCount} artículo(s) por debajo de la escala automática (${overallDiffVsScalePct.toFixed(1)}% · ${formatArs(overallDiffVsScaleAmt)}).`,
    });
  }
  if (!calc.applyIva) {
    alerts.push({
      severity: 'warn',
      text: 'IVA NO discriminado (la casilla de IVA está desmarcada).',
    });
  }
  if (Number(calc.advancePct ?? 0.5) < 0.5) {
    alerts.push({
      severity: 'warn',
      text: `Adelanto menor al 50% estándar (${Math.round(Number(calc.advancePct ?? 0) * 100)}%).`,
    });
  }
  if (
    !(calc.commercialAgreement || '').trim() &&
    (calc.priceMode !== 'auto_escala' || belowScaleCount > 0 || Number(calc.advancePct ?? 0.5) < 0.5 || !calc.applyIva)
  ) {
    alerts.push({
      severity: 'warn',
      text: 'El vendedor no completó el campo "Acuerdo Comercial" explicando las condiciones especiales.',
    });
  }

  const paymentImpact = evaluatePaymentCommercialImpact({
    method: calc.expectedPaymentMethod,
    diffVsScalePct: overallDiffVsScalePct,
    priceMode: calc.priceMode,
    notes: calc.expectedPaymentNotes,
  });
  if (paymentImpact.level === 'warning') {
    alerts.push({
      severity: paymentImpact.tier === 'financed' && overallDiffVsScalePct < -0.5 ? 'high' : 'warn',
      text: `${paymentImpact.headline}: ${paymentImpact.message}`,
    });
  }

  return {
    calc,
    modeLabel,
    expectedScaleLabel,
    lines,
    totalQuotedGoods: Math.round(totalQuotedGoods),
    totalExpectedScaleGoods: Math.round(totalExpectedScaleGoods),
    totalLogoCost: Math.round(totalLogoCost),
    overallDiffVsScaleAmt,
    overallDiffVsScalePct,
    totalRealCost: Math.round(totalRealCost),
    coveredGoodsForCost: Math.round(coveredGoodsForCost),
    itemsWithCostCount,
    overallGrossMarginPct,
    overallMarkupPct,
    estimatedGrossProfit,
    belowScaleCount,
    belowCostCount,
    paymentImpact,
    alerts,
  };
}

function createBlankQuote(
  config: PricingModuleConfig,
  userSession: UserSession,
  nextSeq: number,
  defaultBranch = '',
  defaultPersonalCollaborators: string[] = []
): PriceQuoteRecord {
  const cleanCollaborators = defaultPersonalCollaborators
    .map((s) => String(s || '').trim().toUpperCase())
    .filter(Boolean);
  const sellerDefault = formatQuoteCollaboratorsLabel(cleanCollaborators);

  const today = new Date().toISOString().slice(0, 10);
  return {
    id: `PQ-${Date.now()}`,
    quoteNumber: String(nextSeq).padStart(6, '0'),
    dateIso: today,
    branch: defaultBranch,
    createdBySeller: sellerDefault,
    quotedByCollaborators: cleanCollaborators,
    validityText: config.defaultValidityText || '15 DÍAS',
    companyName: '',
    companyActivity: '',
    companyAddress: '',
    buyerName: '',
    companyCuit: '',
    companyEmail: '',
    companyPhone: '',
    priceMode: 'auto_escala',
    customPricePct: 10,
    defaultLogoUnitCost: 0,
    applyIva: true,
    ivaRate: Number(config.defaultIvaRate ?? 0.21),
    advancePct: Number(config.defaultAdvancePct ?? 0.5),
    advanceAmount: 0,
    totalUnits: 0,
    subtotal: 0,
    ivaAmount: 0,
    total: 0,
    balanceAmount: 0,
    items: [],
    conditionsText: config.defaultConditionsText || DEFAULT_QUOTE_CONDITIONS,
    expectedPaymentMethod: 'a_definir',
    expectedPaymentNotes: '',
    status: 'borrador',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export const PricingQuotesTab: React.FC<PricingQuotesTabProps> = ({
  priceItems,
  products,
  quotes,
  contacts,
  config,
  userSession,
  initialSubView,
  subViewTrigger,
  onSubViewChange,
}) => {
  const { collaborators, employees, activeOperator } = useIndividualCollaborators();
  const { branches: configuredBranches, branchNames: configuredBranchNames } =
    useConfiguredBranches();
  const { clients: directoryClients } = useUnifiedDirectory();

  const resolvedSessionBranch = useMemo(
    () => resolveBranchSessionLocation(userSession, employees, configuredBranches),
    [userSession, employees, configuredBranches]
  );

  const quoteBranchScope = useMemo(
    () =>
      resolveQuoteBranchScope({
        userSession,
        employees,
        branches: configuredBranches,
      }),
    [userSession, employees, configuredBranches]
  );

  const effectiveLockedBranch = useMemo(
    () =>
      quoteBranchScope.canViewAllBranches
        ? ''
        : quoteBranchScope.lockedBranch || resolvedSessionBranch,
    [quoteBranchScope, resolvedSessionBranch]
  );

  const availableBranchNames = useMemo(() => {
    if (quoteBranchScope.canViewAllBranches) return configuredBranchNames;
    return effectiveLockedBranch ? [effectiveLockedBranch] : [];
  }, [quoteBranchScope.canViewAllBranches, configuredBranchNames, effectiveLockedBranch]);

  const scopedQuotes = useMemo(
    () =>
      filterQuotesByBranchScope(
        quotes,
        quoteBranchScope.canViewAllBranches
          ? quoteBranchScope
          : { canViewAllBranches: false, lockedBranch: effectiveLockedBranch }
      ),
    [quotes, quoteBranchScope, effectiveLockedBranch]
  );

  const defaultPersonalCollaborators = useMemo(() => {
    const actor = resolveActorDisplayName(userSession, activeOperator, employees);
    return parseQuoteCollaboratorList(
      { createdBySeller: actor },
      employees,
      configuredBranches
    );
  }, [userSession, activeOperator, employees, configuredBranches]);

  const isApprover = useMemo(
    () => canApprovePriceQuotes(userSession, activeOperator, employees),
    [userSession, activeOperator, employees]
  );

  const quoteSizeMatrices = useMemo(() => resolveQuoteSizeMatrices(config), [config]);
  const quoteSheetHeader = useMemo(() => resolveQuoteSheetHeader(config), [config]);
  const excelSizeGrid = useMemo(() => buildExcelQuoteSizeRows(config), [config]);

  const pendingApprovalQuotes = useMemo(
    () =>
      scopedQuotes
        .filter((q) => q.status === 'pendiente_aprobacion')
        .sort((a, b) =>
          (b.approvalRequestedAt || b.updatedAt || '').localeCompare(
            a.approvalRequestedAt || a.updatedAt || ''
          )
        ),
    [scopedQuotes]
  );

  const observedQuotes = useMemo(
    () =>
      scopedQuotes
        .filter((q) => q.status === 'observada')
        .sort((a, b) => (b.rejectedAt || b.updatedAt || '').localeCompare(a.rejectedAt || a.updatedAt || '')),
    [scopedQuotes]
  );

  const recentlyApprovedQuotes = useMemo(
    () =>
      scopedQuotes
        .filter((q) => isQuoteStatusApproved(q.status))
        .sort((a, b) => (b.approvedAt || b.updatedAt || '').localeCompare(a.approvedAt || a.updatedAt || ''))
        .slice(0, 25),
    [scopedQuotes]
  );

  const getNextSeqForBranch = React.useCallback(
    (branchName?: string) => resolveNextQuoteSeqForBranch(branchName, quotes, config),
    [quotes, config]
  );

  const initialBranchForSeq = effectiveLockedBranch || resolvedSessionBranch || '';
  const nextSeq = useMemo(
    () => resolveNextQuoteSeqForBranch(initialBranchForSeq, quotes, config),
    [initialBranchForSeq, quotes, config]
  );

  const [subView, setSubView] = useState<QuoteSubViewKey>(initialSubView || 'builder');
  const [approvalsFilter, setApprovalsFilter] = useState<'pending' | 'observed' | 'approved'>('pending');
  const [selectedControlQuoteId, setSelectedControlQuoteId] = useState<string | null>(null);
  const [reviewerNotesDraft, setReviewerNotesDraft] = useState('');
  const [controlTargetCrmOrderId, setControlTargetCrmOrderId] = useState<string>('NEW');
  const [processingApproval, setProcessingApproval] = useState(false);
  const [crmDestinationModal, setCrmDestinationModal] = useState<{
    mode: 'approve' | 'send_crm';
    quote: PriceQuoteRecord;
    notesOverride?: string;
    selectedOrderId: string;
  } | null>(null);

  useEffect(() => {
    if (initialSubView) {
      setSubView(initialSubView);
      if (initialSubView === 'approvals') {
        setApprovalsFilter('pending');
      }
    }
  }, [initialSubView, subViewTrigger]);

  useEffect(() => {
    onSubViewChange?.(subView);
  }, [subView, onSubViewChange]);

  const [quote, setQuote] = useState<PriceQuoteRecord>(() =>
    createBlankQuote(config, userSession, nextSeq, initialBranchForSeq)
  );
  const [expandedMatrixLineId, setExpandedMatrixLineId] = useState<string | null>(null);
  const [itemSearch, setItemSearch] = useState('');
  const [clientSearch, setClientSearch] = useState('');
  const [showClientPicker, setShowClientPicker] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<string>('ALL');
  const [historyBranchFilter, setHistoryBranchFilter] = useState<string>('ALL');
  const [historyIvaFilter, setHistoryIvaFilter] = useState<'ALL' | 'CON_IVA' | 'SIN_IVA'>('ALL');
  const [confirmDeleteQuoteId, setConfirmDeleteQuoteId] = useState<string | null>(null);
  const [selectedHistoryQuoteId, setSelectedHistoryQuoteId] = useState<string | null>(null);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [printTargetQuote, setPrintTargetQuote] = useState<PriceQuoteRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [sendingToCrm, setSendingToCrm] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [showBuilderRevisions, setShowBuilderRevisions] = useState(false);
  const [revisionReasonNote, setRevisionReasonNote] = useState('');
  const [expandedHistoryRevQuoteId, setExpandedHistoryRevQuoteId] = useState<string | null>(null);

  // Live CRM orders for attaching printed quotation directly to a Seguimiento Empresas ficha
  const [crmOrders, setCrmOrders] = useState<CRMOrder[]>([]);
  const [selectedTargetCrmOrderId, setSelectedTargetCrmOrderId] = useState<string>('NEW');
  const [crmExpenses, setCrmExpenses] = useState<CRMExpense[]>([]);
  const [expenseInvoices, setExpenseInvoices] = useState<ExpenseInvoiceRecord[]>([]);

  useEffect(() => {
    const unsub = subscribeToCRMOrders((list) => {
      setCrmOrders(
        list.filter((o) => !o.deletedFromCRM && !o.archivedToHistory && o.clientType !== 'consumidor_final')
      );
    });
    const unsubExp = subscribeToCRMExpenses((list) => setCrmExpenses(list));
    const unsubInv = subscribeToExpenseInvoices((list) => setExpenseInvoices(list));
    return () => {
      unsub();
      unsubExp();
      unsubInv();
    };
  }, []);

  // Resolución de Precio Lista por cada lista/rubro usando config completo

  const directCostByItemId = useMemo(() => {
    if (!isApprover || (crmExpenses.length === 0 && expenseInvoices.length === 0)) {
      return {} as Record<string, ProductDirectCostResolution>;
    }
    const { directEntries } = collectEffectiveCostEntries(crmExpenses, expenseInvoices, {
      periodFilter: 'all',
      branchFilter: 'todas',
    });
    if (directEntries.length === 0) return {} as Record<string, ProductDirectCostResolution>;
    return resolveAdditiveProductDirectCosts(priceItems, directEntries, 'weighted_avg');
  }, [isApprover, crmExpenses, expenseInvoices, priceItems]);

  const appearance = config.appearance;

  const notify = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4200);
  };

  const calculatedQuote = useMemo(
    () => recalculateQuoteTotals(quote, config.sectorRules),
    [quote, config.sectorRules]
  );

  const isQuoteApproved = isQuoteStatusApproved(calculatedQuote.status);

  const activePrintQuote = useMemo(
    () =>
      printTargetQuote
        ? recalculateQuoteTotals(printTargetQuote, config.sectorRules)
        : calculatedQuote,
    [printTargetQuote, calculatedQuote, config.sectorRules]
  );

  const isActivePrintQuoteApproved = isQuoteStatusApproved(activePrintQuote.status);

  const builderAudit = useMemo(
    () =>
      analyzeQuoteForControl(
        calculatedQuote,
        priceItems,
        config.sectorRules,
        config,
        directCostByItemId
      ),
    [calculatedQuote, priceItems, config, directCostByItemId]
  );

  const approvalsList = useMemo(() => {
    if (approvalsFilter === 'pending') return pendingApprovalQuotes;
    if (approvalsFilter === 'observed') return observedQuotes;
    return recentlyApprovedQuotes;
  }, [approvalsFilter, pendingApprovalQuotes, observedQuotes, recentlyApprovedQuotes]);

  const selectedControlQuote = useMemo(() => {
    if (approvalsList.length === 0) return null;
    if (selectedControlQuoteId) {
      const found = approvalsList.find((q) => q.id === selectedControlQuoteId);
      if (found) return found;
    }
    return approvalsList[0];
  }, [approvalsList, selectedControlQuoteId]);

  const selectedControlAudit = useMemo(
    () =>
      selectedControlQuote
        ? analyzeQuoteForControl(
            selectedControlQuote,
            priceItems,
            config.sectorRules,
            config,
            directCostByItemId
          )
        : null,
    [selectedControlQuote, priceItems, config, directCostByItemId]
  );

  useEffect(() => {
    if (selectedControlQuote) {
      setReviewerNotesDraft(selectedControlQuote.approvalNotes || '');
    } else {
      setReviewerNotesDraft('');
    }
  }, [selectedControlQuote?.id]);

  // Unified searchable catalog combining PriceListItem + Catalog Product fallback
  const unifiedSearchResults = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    if (!q) return [];

    const results: Array<{
      key: string;
      priceItemId?: string;
      code: string;
      name: string;
      sector: PriceSectorKey;
      sectorCode: number;
      baseEmpSinIva: number;
      basePublico: number;
      baseLista: number;
      source: 'lista' | 'catalogo';
    }> = [];

    const seenCodes = new Set<string>();

    priceItems.forEach((it) => {
      const match =
        it.code.toLowerCase().includes(q) ||
        it.name.toLowerCase().includes(q) ||
        (it.supplierName || '').toLowerCase().includes(q);
      if (match) {
        const ck = `${it.code.toUpperCase()}::${it.sector}`;
        if (!seenCodes.has(ck)) {
          seenCodes.add(ck);
          const syncedLista = getSyncedItemPrice(it, config) || Number(it.lista || 0);
          results.push({
            key: it.id,
            priceItemId: it.id,
            code: it.code,
            name: it.name,
            sector: it.sector,
            sectorCode: it.sectorCode,
            baseEmpSinIva: Number(it.empSinIva || 0),
            basePublico: Number(it.publico || 0),
            baseLista: Number(it.promoLista || syncedLista || 0),
            source: 'lista',
          });
        }
      }
    });

    products.forEach((p) => {
      const match = p.code.toLowerCase().includes(q) || p.name.toLowerCase().includes(q);
      if (!match) return;
      const alreadyInList = priceItems.some(
        (it) => it.code.toUpperCase() === p.code.toUpperCase()
      );
      if (alreadyInList) return;
      const inferredSector = inferSectorFromCatalogProduct(p);
      const rule = config.sectorRules?.[inferredSector] || DEFAULT_SECTOR_RULES[inferredSector];
      const lista = Math.round(Number(p.price || 0));
      const publico = Math.round(lista / 1.21);
      const empSinIva = Math.round(
        p.corporatePrice ? Number(p.corporatePrice) / 1.21 : publico * 0.72
      );
      results.push({
        key: `CAT-${p.id}`,
        code: p.code,
        name: p.name,
        sector: inferredSector,
        sectorCode: rule.sectorCode,
        baseEmpSinIva: empSinIva,
        basePublico: publico,
        baseLista: lista,
        source: 'catalogo',
      });
    });

    return results.slice(0, 18);
  }, [itemSearch, priceItems, products, config]);

  const companyContacts = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    const combined: CRMContactRecord[] = [];
    const seen = new Set<string>();

    const pushIfNew = (c: CRMContactRecord) => {
      const k = `${(c.companyOrOrg || c.name || '').toLowerCase().trim()}__${(c.email || '').toLowerCase().trim()}`;
      if (!k || k === '__' || seen.has(k)) return;
      seen.add(k);
      combined.push(c);
    };

    contacts
      .filter((c) => c.category === 'cliente' || !c.category)
      .forEach(pushIfNew);

    directoryClients.forEach((d) => {
      pushIfNew({
        id: d.uid,
        category: 'cliente',
        subCategory: d.subCategory,
        name: d.name,
        companyOrOrg: d.companyOrOrg,
        phone: d.phone,
        whatsapp: d.whatsapp,
        email: d.email,
        cuitOrDni: d.cuitOrDni,
        branch: d.branch,
        address: d.address,
        notes: d.notes,
        createdAt: d.createdAt || '',
        updatedAt: d.updatedAt || '',
      });
    });

    return combined
      .filter((c) => {
        if (!q) return true;
        return (
          (c.name || '').toLowerCase().includes(q) ||
          (c.companyOrOrg || '').toLowerCase().includes(q) ||
          (c.cuitOrDni || '').toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 25);
  }, [contacts, directoryClients, clientSearch]);

  const personalSellerOptions = useMemo(
    () =>
      buildPersonalQuoteSellerOptions({
        collaborators,
        employees,
        userSession,
        activeOperator,
        branches: configuredBranches,
        lockedBranch: effectiveLockedBranch,
      }),
    [collaborators, employees, userSession, activeOperator, configuredBranches, effectiveLockedBranch]
  );

  const selectedPersonalCollaborators = useMemo(
    () => parseQuoteCollaboratorList(quote, employees, configuredBranches),
    [quote, employees, configuredBranches]
  );

  const quoteAttributionCheck = useMemo(
    () =>
      validateQuoteAttribution({
        branch: quote.branch,
        quotedByCollaborators: selectedPersonalCollaborators,
        createdBySeller: quote.createdBySeller,
        employees,
        branches: configuredBranches,
      }),
    [quote.branch, selectedPersonalCollaborators, quote.createdBySeller, employees, configuredBranches]
  );

  // Al iniciar un borrador vacío o al operar en una sesión bloqueada a una sucursal,
  // fijar siempre la sucursal del local y autocompletar la cuenta personal (nunca cuenta de sucursal)
  useEffect(() => {
    const isAlreadySaved = quotes.some((q) => q.id === quote.id);
    const mustForceLockedBranch =
      !quoteBranchScope.canViewAllBranches &&
      Boolean(effectiveLockedBranch) &&
      (!quote.branch || !branchMatches(quote.branch, effectiveLockedBranch));

    if (isAlreadySaved && !mustForceLockedBranch) return;

    const targetBranch = effectiveLockedBranch || resolvedSessionBranch;
    const needsBranch =
      mustForceLockedBranch || (!isAlreadySaved && !quote.branch && Boolean(targetBranch));
    const needsPersonal =
      !isAlreadySaved &&
      selectedPersonalCollaborators.length === 0 &&
      defaultPersonalCollaborators.length > 0;
    if (!needsBranch && !needsPersonal) return;

    setQuote((prev) => {
      const nextBranch = mustForceLockedBranch
        ? effectiveLockedBranch
        : prev.branch || targetBranch;
      const prevList = parseQuoteCollaboratorList(prev, employees, configuredBranches);
      const nextList =
        prevList.length > 0
          ? prevList
          : !isAlreadySaved
            ? defaultPersonalCollaborators
            : prevList;
      return {
        ...prev,
        branch: nextBranch,
        quotedByCollaborators: nextList,
        createdBySeller: formatQuoteCollaboratorsLabel(nextList),
      };
    });
  }, [
    quote.id,
    quote.branch,
    quotes,
    quoteBranchScope.canViewAllBranches,
    effectiveLockedBranch,
    resolvedSessionBranch,
    selectedPersonalCollaborators.length,
    defaultPersonalCollaborators,
    employees,
    configuredBranches,
  ]);

  const handleAddPersonalCollaborator = (name: string) => {
    const clean = String(name || '').trim().toUpperCase();
    if (!clean) return;
    setQuote((prev) => {
      const current = parseQuoteCollaboratorList(prev, employees, configuredBranches);
      const next = Array.from(new Set([...current, clean]));
      return {
        ...prev,
        quotedByCollaborators: next,
        createdBySeller: formatQuoteCollaboratorsLabel(next),
      };
    });
  };

  const handleRemovePersonalCollaborator = (name: string) => {
    setQuote((prev) => {
      const current = parseQuoteCollaboratorList(prev, employees, configuredBranches);
      const next = current.filter((n) => n.toLowerCase() !== name.toLowerCase());
      return {
        ...prev,
        quotedByCollaborators: next,
        createdBySeller: formatQuoteCollaboratorsLabel(next),
      };
    });
  };

  const activeScaleBadge = useMemo(() => {
    const u = calculatedQuote.totalUnits;
    const isAutoMode =
      quote.priceMode === 'auto_escala' ||
      quote.priceMode === 'auto_menos_5' ||
      quote.priceMode === 'auto_menos_10' ||
      quote.priceMode === 'auto_menos_15' ||
      quote.priceMode === 'auto_menos_pct';
    if (!isAutoMode) {
      if (quote.priceMode === 'lista_menos_pct') {
        return `Precio Lista -${Number(quote.customPricePct ?? 0)}%`;
      }
      if (quote.priceMode === 'empresa_mas_pct') {
        return `Empresa ${Number(quote.customPricePct ?? 0) >= 0 ? '+' : ''}${Number(quote.customPricePct ?? 0)}% (s/IVA)`;
      }
      return PRICE_MODE_OPTIONS.find((m) => m.value === quote.priceMode)?.label || quote.priceMode;
    }
    const suffix =
      quote.priceMode === 'auto_menos_5'
        ? ' · Desc. -5%'
        : quote.priceMode === 'auto_menos_10'
          ? ' · Desc. -10%'
          : quote.priceMode === 'auto_menos_15'
            ? ' · Desc. -15%'
            : quote.priceMode === 'auto_menos_pct'
              ? ` · Desc. -${Number(quote.customPricePct ?? 0)}%`
              : '';
    if (u < 10) return `${u} u. (<10) · Precio Lista (Catálogo)${suffix}`;
    if (u <= 20) return `${u} u. · Escala 10-50 (Rubros 1,2,5,6: Emp+10% | VTV/Niños/Acc: Emp+36%)${suffix}`;
    if (u <= 50) return `${u} u. · Escala 10-50 (Rubros 1,2,5,6: Emp+10% | VTV/Niños/Acc: Emp+15%)${suffix}`;
    if (u <= 119) return `${u} u. · Escala 51-119 (Rubros 1,2,5,6: Emp+5% | VTV/Niños/Acc: Emp+15%)${suffix}`;
    return `${u} u. (≥120) · Escala Mayor Corporativa (Empresa Base)${suffix}`;
  }, [calculatedQuote.totalUnits, quote.priceMode, quote.customPricePct]);

  const matchedCompanyLogoSpec = useMemo(() => {
    const key = normalizeCompanyKey(quote.companyName);
    if (!key) return null;
    const hit = contacts.find(
      (c) =>
        c.logoSpec &&
        (normalizeCompanyKey(c.companyOrOrg) === key ||
          normalizeCompanyKey(c.name) === key)
    );
    return hit?.logoSpec || null;
  }, [contacts, quote.companyName]);

  const scopedCrmOrders = useMemo(() => {
    if (quoteBranchScope.canViewAllBranches || !effectiveLockedBranch) return crmOrders;
    return crmOrders.filter(
      (o) => Boolean(o.branch) && branchMatches(o.branch, effectiveLockedBranch)
    );
  }, [crmOrders, quoteBranchScope.canViewAllBranches, effectiveLockedBranch]);

  const getSortedCrmOrderOptionsForCompany = React.useCallback(
    (targetCompany?: string) => {
      const qKey = normalizeCompanyKey(targetCompany);
      const normCompany = (targetCompany || '').trim().toLowerCase();
      return [...scopedCrmOrders]
        .filter((o) => !o.archivedToHistory && o.status !== 'cancelado')
        .sort((a, b) => {
          const aCanon = qKey && normalizeCompanyKey(a.clientName) === qKey ? 2 : 0;
          const bCanon = qKey && normalizeCompanyKey(b.clientName) === qKey ? 2 : 0;
          const aInc = normCompany && (a.clientName || '').toLowerCase().includes(normCompany) ? 1 : 0;
          const bInc = normCompany && (b.clientName || '').toLowerCase().includes(normCompany) ? 1 : 0;
          const aMatch = Math.max(aCanon, aInc);
          const bMatch = Math.max(bCanon, bInc);
          if (aMatch !== bMatch) return bMatch - aMatch;
          return (b.updatedAt || b.date || '').localeCompare(a.updatedAt || a.date || '');
        });
    },
    [scopedCrmOrders]
  );

  const sortedCrmOrderOptions = useMemo(
    () => getSortedCrmOrderOptionsForCompany(showPrintModal ? activePrintQuote.companyName : quote.companyName),
    [getSortedCrmOrderOptionsForCompany, showPrintModal, activePrintQuote.companyName, quote.companyName]
  );

  useEffect(() => {
    if (!showPrintModal) return;
    setSelectedTargetCrmOrderId(
      resolveInitialTargetOrderIdForQuote(activePrintQuote, scopedCrmOrders)
    );
  }, [
    showPrintModal,
    activePrintQuote.id,
    activePrintQuote.linkedCrmOrderId,
    scopedCrmOrders,
  ]);

  useEffect(() => {
    if (!selectedControlQuote) return;
    setControlTargetCrmOrderId(
      resolveInitialTargetOrderIdForQuote(selectedControlQuote, scopedCrmOrders)
    );
  }, [selectedControlQuote?.id, selectedControlQuote?.linkedCrmOrderId, scopedCrmOrders]);

  // Si un vendedor modifica condiciones comerciales o ítems de una cotización ya aprobada,
  // se revoca la aprobación automáticamente para que vuelva a pasar por Control.
  const updateQuoteCommercial = (updater: (prev: PriceQuoteRecord) => PriceQuoteRecord) => {
    let invalidated = false;
    setQuote((prev) => {
      const next = updater(prev);
      if (!isApprover && isQuoteStatusApproved(prev.status)) {
        invalidated = true;
        return {
          ...next,
          status: 'borrador',
          approvedAt: undefined,
          approvedBy: undefined,
        };
      }
      return next;
    });
    if (invalidated) {
      notify(
        'Modificaste una cotización aprobada. Debés volver a enviarla a Control (Admin/Encargado) antes de enviarla al cliente.'
      );
    }
  };

  const handleAddLineFromSearch = (entry: (typeof unifiedSearchResults)[number]) => {
    const matrixType = inferSizeMatrixForSector(entry.sector, entry.name);
    const productColors = buildSyncedColorOptionsForLine(entry.code, entry.name, products).filter(
      (o) => o.isProductColor
    );
    const defaultColor = productColors.length === 1 ? productColors[0].value : '';
    const newLine: PriceQuoteLineItem = {
      id: `QL-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      priceItemId: entry.priceItemId,
      code: entry.code,
      name: entry.name,
      color: defaultColor,
      sector: entry.sector,
      sectorCode: entry.sectorCode,
      sizeMatrixType: matrixType,
      sizes: {},
      quantity: 0,
      unitPrice: entry.baseEmpSinIva || entry.basePublico || 0,
      logoUnitCost: 0,
      totalLine: 0,
      baseEmpSinIva: entry.baseEmpSinIva,
      basePublico: entry.basePublico,
      baseLista: entry.baseLista,
    };
    updateQuoteCommercial((prev) => ({ ...prev, items: [...prev.items, newLine] }));
    setExpandedMatrixLineId(newLine.id);
    setItemSearch('');
  };

  const handleAddBlankCustomLine = () => {
    const newLine: PriceQuoteLineItem = {
      id: `QL-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      code: 'MANUAL',
      name: 'Artículo / Servicio Personalizado',
      sector: '1-INDUSTRIA',
      sectorCode: 1,
      sizeMatrixType: 'none',
      sizes: {},
      quantity: 1,
      unitPrice: 0,
      logoUnitCost: 0,
      totalLine: 0,
      baseEmpSinIva: 0,
      basePublico: 0,
      baseLista: 0,
      manualUnitPrice: 0,
    };
    updateQuoteCommercial((prev) => ({
      ...prev,
      items: [...prev.items, newLine],
    }));
  };

  const patchLine = (lineId: string, patch: Partial<PriceQuoteLineItem>) => {
    updateQuoteCommercial((prev) => ({
      ...prev,
      items: prev.items.map((it) => (it.id === lineId ? { ...it, ...patch } : it)),
    }));
  };

  const patchLineSize = (lineId: string, sizeKey: string, val: number) => {
    updateQuoteCommercial((prev) => ({
      ...prev,
      items: prev.items.map((it) => {
        if (it.id !== lineId) return it;
        const nextSizes = { ...(it.sizes || {}) };
        if (val <= 0) delete nextSizes[sizeKey];
        else nextSizes[sizeKey] = Math.round(val);
        return { ...it, sizes: nextSizes };
      }),
    }));
  };

  const removeLine = (lineId: string) => {
    updateQuoteCommercial((prev) => ({
      ...prev,
      items: prev.items.filter((it) => it.id !== lineId),
    }));
  };

  const handleSelectClientContact = (c: CRMContactRecord) => {
    setQuote((prev) => ({
      ...prev,
      companyName: c.companyOrOrg || c.name || '',
      companyContactId: c.id || prev.companyContactId,
      companyActivity: c.subCategory || prev.companyActivity || '',
      companyAddress: c.address || prev.companyAddress || '',
      buyerName: c.name || prev.buyerName || '',
      companyCuit: c.cuitOrDni || prev.companyCuit || '',
      companyEmail: c.email || prev.companyEmail || '',
      companyPhone: c.phone || prev.companyPhone || '',
    }));
    setShowClientPicker(false);
    setClientSearch('');
  };

  const handleSelectDirectoryCompany = (cand: DirectoryCompanyCandidate) => {
    setQuote((prev) => ({
      ...prev,
      companyName: cand.companyName,
      companyContactId: cand.contactId || prev.companyContactId,
      companyActivity: cand.activity || prev.companyActivity || '',
      companyAddress: cand.address || prev.companyAddress || '',
      buyerName: cand.buyerName || prev.buyerName || '',
      companyCuit: cand.cuit || prev.companyCuit || '',
      companyEmail: cand.email || prev.companyEmail || '',
      companyPhone: cand.phone || cand.whatsapp || prev.companyPhone || '',
    }));
  };

  /**
   * Garantiza que la empresa de la cotización exista con nombre canónico en Contactos (`crm_contacts`)
   * para evitar duplicados o descuadres con Gestión Empresas.
   */
  const ensureCompanyInContacts = async (
    target: PriceQuoteRecord,
    actorName: string
  ): Promise<{ canonicalName: string; contactId?: string }> => {
    const cleanName = (target.companyName || '').trim().replace(/\s+/g, ' ');
    if (!cleanName) return { canonicalName: '' };

    const targetKey = normalizeCompanyKey(cleanName);
    const cuitDigits = (target.companyCuit || '').replace(/\D/g, '');
    const existing = contacts.find(
      (c) =>
        c.category === 'cliente' &&
        ((target.companyContactId && c.id === target.companyContactId) ||
          normalizeCompanyKey(c.companyOrOrg || c.name) === targetKey ||
          (cuitDigits.length >= 8 && (c.cuitOrDni || '').replace(/\D/g, '') === cuitDigits))
    );

    if (existing) {
      return {
        canonicalName: (existing.companyOrOrg || existing.name || cleanName).trim(),
        contactId: existing.id,
      };
    }

    const payload = buildCanonicalCompanyContactPayload({
      companyName: cleanName,
      buyerName: target.buyerName,
      activity: target.companyActivity,
      cuit: target.companyCuit,
      address: target.companyAddress,
      phone: target.companyPhone,
      email: target.companyEmail,
      branch: target.branch || resolvedSessionBranch || 'Todas',
      actorName,
    });
    const res = await saveCRMContact(payload);
    return {
      canonicalName: payload.companyOrOrg || cleanName,
      contactId: res.success ? res.id : undefined,
    };
  };

  const persistQuoteWithSeq = async (toSave: PriceQuoteRecord): Promise<{ success: boolean; error?: string }> => {
    const isNew = !quotes.some((q) => q.id === toSave.id);
    const res = await savePriceQuote(toSave);
    if (res.success && isNew) {
      // Actualizar ÚNICAMENTE el contador correlativo de la sucursal de este presupuesto
      const nextConfig = buildUpdatedQuoteSeqConfig(config, toSave.branch, toSave.quoteNumber);
      savePricingModuleConfig(nextConfig).catch(() => {});
    }
    return res;
  };

  const handleSaveQuote = async (overrideStatus?: PriceQuoteStatus) => {
    if (!calculatedQuote.companyName.trim() && calculatedQuote.items.length === 0) {
      notify('Ingresá al menos una empresa o artículo antes de guardar.');
      return;
    }
    const attribution = validateQuoteAttribution({
      branch: calculatedQuote.branch,
      quotedByCollaborators: selectedPersonalCollaborators,
      createdBySeller: calculatedQuote.createdBySeller,
      employees,
      branches: configuredBranches,
    });
    if (!attribution.valid) {
      notify(attribution.error || 'Completá la sucursal y las cuentas personales que cotizan.');
      return;
    }
    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para guardar este presupuesto.'
    );
    if (!auth.ok) return;
    const actorName = auth.operatorName || resolveActorDisplayName(userSession, activeOperator, employees);

    // Sellers cannot force an approved status directly on save
    let nextStatus: PriceQuoteStatus = overrideStatus || calculatedQuote.status || 'borrador';
    if (!isApprover && isQuoteStatusApproved(nextStatus) && !isQuoteStatusApproved(calculatedQuote.status)) {
      nextStatus = 'borrador';
    }

    const attributedQuote: PriceQuoteRecord = {
      ...calculatedQuote,
      branch: attribution.cleanBranch,
      quotedByCollaborators: attribution.cleanCollaborators,
      createdBySeller: attribution.createdBySeller,
    };

    setSaving(true);
    try {
      const existingSaved = quotes.find((q) => q.id === attributedQuote.id);
      const nowIso = new Date().toISOString();
      let toSave: PriceQuoteRecord;
      let revisionEntry: ReturnType<typeof buildUpdatedQuoteWithRevision>['revisionEntry'] = null;

      if (existingSaved) {
        const rev = buildUpdatedQuoteWithRevision({
          previousQuote: existingSaved,
          updatedDraft: {
            ...attributedQuote,
            createdBy: attributedQuote.createdBy || actorName,
          },
          sectorRules: config.sectorRules,
          editedBy: actorName,
          source: 'cotizador',
          reason: revisionReasonNote,
          isApprover,
          overrideStatus: nextStatus,
          nowIso,
        });
        toSave = rev.quote;
        revisionEntry = rev.revisionEntry;
      } else {
        toSave = {
          ...attributedQuote,
          status: nextStatus,
          revisionNumber: Math.max(1, Number(attributedQuote.revisionNumber) || 1),
          createdBy: attributedQuote.createdBy || actorName,
        };
      }

      const res = await persistQuoteWithSeq(toSave);
      if (res.success) {
        // Si ya estaba vinculado a una Ficha de Empresa y hubo revisión, sincronizar también la ficha CRM
        if (revisionEntry && toSave.linkedCrmOrderId) {
          const targetOrder = crmOrders.find((o) => o.id === toSave.linkedCrmOrderId);
          if (targetOrder) {
            const syncedOrder = syncCRMOrderFromRevisedQuote(
              targetOrder,
              toSave,
              revisionEntry,
              actorName,
              nowIso
            );
            saveCRMOrder(syncedOrder).catch(() => {});
          }
        }
        setQuote(toSave);
        setRevisionReasonNote('');
        notify(
          revisionEntry
            ? `Presupuesto #${toSave.quoteNumber} actualizado a v${toSave.revisionNumber} (historial registrado).`
            : `Presupuesto #${toSave.quoteNumber} guardado correctamente.`
        );
      } else {
        notify(`Error al guardar: ${res.error || 'Desconocido'}`);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRequestApproval = async () => {
    if (!calculatedQuote.companyName.trim()) {
      notify('Completá el nombre de la Empresa antes de enviar a Control.');
      return;
    }
    if (calculatedQuote.items.length === 0) {
      notify('Agregá al menos un artículo antes de enviar la cotización a Control.');
      return;
    }
    const attribution = validateQuoteAttribution({
      branch: calculatedQuote.branch,
      quotedByCollaborators: selectedPersonalCollaborators,
      createdBySeller: calculatedQuote.createdBySeller,
      employees,
      branches: configuredBranches,
    });
    if (!attribution.valid) {
      notify(attribution.error || 'Completá la sucursal y las cuentas personales antes de enviar a Control.');
      return;
    }
    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de colaborador para enviar esta cotización a Control.'
    );
    if (!auth.ok) return;
    const actorName = auth.operatorName || resolveActorDisplayName(userSession, activeOperator, employees);
    const nowIso = new Date().toISOString();
    const attributedQuote: PriceQuoteRecord = {
      ...calculatedQuote,
      branch: attribution.cleanBranch,
      quotedByCollaborators: attribution.cleanCollaborators,
      createdBySeller: attribution.createdBySeller,
    };

    setSaving(true);
    try {
      const existingSaved = quotes.find((q) => q.id === attributedQuote.id);
      let toSave: PriceQuoteRecord;

      if (existingSaved) {
        const rev = buildUpdatedQuoteWithRevision({
          previousQuote: existingSaved,
          updatedDraft: {
            ...attributedQuote,
            createdBy: attributedQuote.createdBy || actorName,
            approvalRequestedAt: nowIso,
            approvalRequestedBy: actorName,
            rejectedAt: undefined,
            rejectedBy: undefined,
          },
          sectorRules: config.sectorRules,
          editedBy: actorName,
          source: 'cotizador',
          reason: revisionReasonNote,
          isApprover: false,
          overrideStatus: 'pendiente_aprobacion',
          nowIso,
        });
        toSave = {
          ...rev.quote,
          status: 'pendiente_aprobacion',
          approvalRequestedAt: nowIso,
          approvalRequestedBy: actorName,
          rejectedAt: undefined,
          rejectedBy: undefined,
        };
      } else {
        toSave = {
          ...attributedQuote,
          status: 'pendiente_aprobacion',
          revisionNumber: Math.max(1, Number(attributedQuote.revisionNumber) || 1),
          createdBy: attributedQuote.createdBy || actorName,
          approvalRequestedAt: nowIso,
          approvalRequestedBy: actorName,
          rejectedAt: undefined,
          rejectedBy: undefined,
        };
      }

      const res = await persistQuoteWithSeq(toSave);
      if (res.success) {
        setQuote(toSave);
        setRevisionReasonNote('');
        notify(
          `Presupuesto #${toSave.quoteNumber} (v${toSave.revisionNumber || 1}) enviado a Control. Un Administrador o Encargado debe aprobarlo antes de emitirlo.`
        );
      } else {
        notify(`Error al enviar a Control: ${res.error || 'Desconocido'}`);
      }
    } finally {
      setSaving(false);
    }
  };

  const openCrmDestinationPicker = (
    mode: 'approve' | 'send_crm',
    targetQuote: PriceQuoteRecord,
    notesOverride?: string
  ) => {
    const q = resolveOutboundQuote(targetQuote);
    if (mode === 'send_crm' && !guardApprovedBeforeOutbound(q)) return;
    const initialTarget = resolveInitialTargetOrderIdForQuote(q, scopedCrmOrders);
    setCrmDestinationModal({
      mode,
      quote: q,
      notesOverride,
      selectedOrderId: initialTarget,
    });
  };

  const handleApproveQuote = async (
    targetQuote: PriceQuoteRecord,
    notesOverride?: string,
    explicitTargetOrderId?: string
  ) => {
    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de Administrador o Encargado para aprobar esta cotización.'
    );
    if (!auth.ok) return;
    const resolvedApprover = canApprovePriceQuotes(
      userSession,
      auth.operatorName || activeOperator,
      employees
    );
    if (!resolvedApprover) {
      notify('Solo Administradores y Encargados pueden aprobar cotizaciones.');
      return;
    }
    const actorName = auth.operatorName || resolveActorDisplayName(userSession, activeOperator, employees);
    const nowIso = new Date().toISOString();
    const freshCalc = recalculateQuoteTotals(targetQuote, config.sectorRules);
    const finalNotes = (notesOverride !== undefined ? notesOverride : reviewerNotesDraft).trim();
    const chosenTargetId =
      explicitTargetOrderId ??
      resolveInitialTargetOrderIdForQuote(freshCalc, scopedCrmOrders);

    setProcessingApproval(true);
    try {
      // 1. Asegurar nombre canónico de la empresa en Contactos (sin duplicar)
      const ensured = await ensureCompanyInContacts(freshCalc, actorName);
      const canonicalQuote: PriceQuoteRecord = {
        ...freshCalc,
        companyName: ensured.canonicalName || freshCalc.companyName,
        companyContactId: ensured.contactId || freshCalc.companyContactId,
        status: 'aprobada',
        approvedAt: nowIso,
        approvedBy: actorName,
        approvalNotes: finalNotes || undefined,
        rejectedAt: undefined,
        rejectedBy: undefined,
      };

      // 2. Sincronizar con la ficha elegida explícitamente en Gestión Empresas (o crear ficha NUEVA sin pisar ninguna existente)
      let finalQuote: PriceQuoteRecord = canonicalQuote;
      let crmSyncedInfo = '';
      try {
        const matchedOrder =
          chosenTargetId && chosenTargetId !== 'NEW'
            ? crmOrders.find((o) => o.id === chosenTargetId) || null
            : null;
        const pdfDataUrl = generateQuoteExcelPdfDataUrl(canonicalQuote);
        const pdfFileName = `Presupuesto_${canonicalQuote.quoteNumber}_${(canonicalQuote.companyName || 'Empresa')
          .replace(/[^a-zA-Z0-9_-]/g, '_')
          .slice(0, 28)}.pdf`;
        const orderPayload = buildCrmOrderPayloadFromQuote({
          quote: canonicalQuote,
          existingOrder: matchedOrder,
          pdfDataUrl,
          pdfFileName,
          actorName,
          fallbackBranch: resolvedSessionBranch || userSession.branch || 'Pampero Maipú',
          nowIso,
        });
        const crmRes = await saveCRMOrder(orderPayload);
        if (crmRes.success) {
          finalQuote = {
            ...canonicalQuote,
            status: 'crm_enviada',
            linkedCrmOrderId: crmRes.id,
          };
          crmSyncedInfo = matchedOrder
            ? ` y adjuntada a la ficha existente (${matchedOrder.clientName}${matchedOrder.orderNumber ? ` · ${matchedOrder.orderNumber}` : ''})`
            : ` y creada como ficha nueva en Seguimiento (${canonicalQuote.companyName})`;
        }
      } catch (syncErr) {
        console.warn('No se pudo sincronizar automáticamente en Gestión al aprobar:', syncErr);
      }

      const res = await persistQuoteWithSeq(finalQuote);
      if (res.success) {
        if (finalQuote.id === quote.id) {
          setQuote(finalQuote);
        }
        notify(
          `Cotización #${finalQuote.quoteNumber} APROBADA por ${actorName}${crmSyncedInfo}. Empresa sincronizada con Contactos.`
        );
      } else {
        notify(`Error al aprobar: ${res.error || 'Desconocido'}`);
      }
    } finally {
      setProcessingApproval(false);
    }
  };

  const handleRejectQuote = async (targetQuote: PriceQuoteRecord, notesText: string) => {
    const trimmed = notesText.trim();
    if (!trimmed) {
      notify('Escribí el motivo u observación para que el vendedor sepa qué corregir.');
      return;
    }
    const auth = await ensureBranchOperatorSession(
      userSession,
      employees,
      'Validá tu contraseña de Administrador o Encargado para observar esta cotización.'
    );
    if (!auth.ok) return;
    const resolvedApprover = canApprovePriceQuotes(
      userSession,
      auth.operatorName || activeOperator,
      employees
    );
    if (!resolvedApprover) {
      notify('Solo Administradores y Encargados pueden observar o devolver cotizaciones.');
      return;
    }
    const actorName = auth.operatorName || resolveActorDisplayName(userSession, activeOperator, employees);
    const nowIso = new Date().toISOString();
    const freshCalc = recalculateQuoteTotals(targetQuote, config.sectorRules);

    setProcessingApproval(true);
    try {
      const toSave: PriceQuoteRecord = {
        ...freshCalc,
        status: 'observada',
        rejectedAt: nowIso,
        rejectedBy: actorName,
        approvalNotes: trimmed,
        approvedAt: undefined,
        approvedBy: undefined,
      };
      const res = await persistQuoteWithSeq(toSave);
      if (res.success) {
        if (toSave.id === quote.id) {
          setQuote(toSave);
        }
        notify(`Cotización #${toSave.quoteNumber} devuelta al vendedor para corregir.`);
      } else {
        notify(`Error al devolver: ${res.error || 'Desconocido'}`);
      }
    } finally {
      setProcessingApproval(false);
    }
  };

  const handleNewQuote = () => {
    const targetBranch = effectiveLockedBranch || resolvedSessionBranch || '';
    const branchNextSeq = getNextSeqForBranch(targetBranch);
    setQuote(
      createBlankQuote(
        config,
        userSession,
        branchNextSeq,
        targetBranch,
        defaultPersonalCollaborators
      )
    );
    setExpandedMatrixLineId(null);
    setSubView('builder');
  };

  const handleDuplicateQuote = (source: PriceQuoteRecord) => {
    const targetBranch =
      !quoteBranchScope.canViewAllBranches && effectiveLockedBranch
        ? effectiveLockedBranch
        : source.branch;
    const branchNextSeq = getNextSeqForBranch(targetBranch);
    const formattedSeq = formatQuoteSequenceNumber(branchNextSeq);
    setQuote({
      ...source,
      branch: targetBranch,
      id: `PQ-${Date.now()}`,
      quoteNumber: formattedSeq,
      dateIso: new Date().toISOString().slice(0, 10),
      status: 'borrador',
      linkedCrmOrderId: undefined,
      approvalRequestedAt: undefined,
      approvalRequestedBy: undefined,
      approvedAt: undefined,
      approvedBy: undefined,
      approvalNotes: undefined,
      rejectedAt: undefined,
      rejectedBy: undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    setSubView('builder');
    notify(`Presupuesto clonado con nuevo N° ${formattedSeq} (${targetBranch || 'General'}) — requiere Control antes de emitir.`);
  };

  const resolveOutboundQuote = (targetQuote?: PriceQuoteRecord): PriceQuoteRecord =>
    targetQuote
      ? recalculateQuoteTotals(targetQuote, config.sectorRules)
      : calculatedQuote;

  const guardApprovedBeforeOutbound = (targetQuote?: PriceQuoteRecord): boolean => {
    const approved = targetQuote
      ? isQuoteStatusApproved(targetQuote.status)
      : isQuoteApproved;
    if (approved) return true;
    notify(
      'Acción bloqueada: primero debés enviar la cotización a Control y esperar la aprobación de un Administrador o Encargado.'
    );
    return false;
  };

  const openPrintModalForQuote = (targetQuote?: PriceQuoteRecord) => {
    const q = resolveOutboundQuote(targetQuote);
    if (!guardApprovedBeforeOutbound(q)) return;
    setPrintTargetQuote(targetQuote ? q : null);
    setShowPrintModal(true);
  };

  const closePrintModal = () => {
    setShowPrintModal(false);
    setPrintTargetQuote(null);
  };

  const handleCopyWhatsApp = (targetQuote?: PriceQuoteRecord) => {
    const q = resolveOutboundQuote(targetQuote);
    if (!guardApprovedBeforeOutbound(q)) return;
    const lines = q.items.map((it) => {
      const sizesStr = Object.entries(it.sizes || {})
        .filter(([, cnt]) => Number(cnt) > 0)
        .map(([sz, cnt]) => `${sz}:${cnt}`)
        .join(' · ');
      return `• ${it.quantity}x ${it.name} (${it.code})${sizesStr ? ` [${sizesStr}]` : ''} — ${formatArs(it.unitPrice)}${it.logoUnitCost > 0 ? ` + ${formatArs(it.logoUnitCost)} logo` : ''} = ${formatArs(it.totalLine)}`;
    });

    const msg = [
      `*PRESUPUESTO PAMPERO GRAN MENDOZA #${q.quoteNumber}*`,
      q.companyName ? `Empresa: *${q.companyName}*` : '',
      q.buyerName ? `Atención: ${q.buyerName}` : '',
      `Fecha: ${q.dateIso} · Vigencia: ${q.validityText}`,
      '',
      ...lines,
      '',
      `Unidades totales: *${q.totalUnits}*`,
      `Sub-Total: ${formatArs(q.subtotal)}`,
      q.applyIva ? `IVA (${Math.round(q.ivaRate * 100)}%): ${formatArs(q.ivaAmount)}` : 'IVA: No discriminado',
      `*TOTAL: ${formatArs(q.total)}*`,
      `Adelanto (${Math.round(q.advancePct * 100)}%): ${formatArs(q.advanceAmount)} · Saldo entrega: ${formatArs(q.balanceAmount)}`,
      q.expectedPaymentMethod && q.expectedPaymentMethod !== 'a_definir'
        ? `Medio de pago previsto: ${formatExpectedPaymentSummary(q.expectedPaymentMethod, q.expectedPaymentNotes)}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    navigator.clipboard
      ?.writeText(msg)
      .then(() => notify(`Resumen del presupuesto #${q.quoteNumber} copiado para WhatsApp.`))
      .catch(() => notify('No se pudo copiar al portapapeles.'));
  };

  const uploadQuotePdfToCRM = async (
    targetOrderId: string,
    triggerPrintAfter = false,
    targetQuote?: PriceQuoteRecord
  ) => {
    const sourceQuote = resolveOutboundQuote(targetQuote);
    if (!guardApprovedBeforeOutbound(sourceQuote)) return;
    if (!sourceQuote.companyName.trim()) {
      notify('Completá el nombre de la Empresa antes de subir el presupuesto a Gestión.');
      return;
    }
    if (sourceQuote.items.length === 0) {
      notify('Agregá al menos un artículo al presupuesto.');
      return;
    }
    setSendingToCrm(true);
    try {
      const actorName = resolveActorDisplayName(userSession, activeOperator, employees);
      const ensured = await ensureCompanyInContacts(sourceQuote, actorName);
      const canonicalQuote: PriceQuoteRecord = {
        ...sourceQuote,
        companyName: ensured.canonicalName || sourceQuote.companyName,
        companyContactId: ensured.contactId || sourceQuote.companyContactId,
      };

      const pdfDataUrl = generateQuoteExcelPdfDataUrl(canonicalQuote, config);
      const pdfFileName = `Presupuesto_${canonicalQuote.quoteNumber}_${(canonicalQuote.companyName || 'Empresa').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 28)}.pdf`;
      const nowIso = new Date().toISOString();

      const existingOrder =
        targetOrderId !== 'NEW'
          ? crmOrders.find((o) => o.id === targetOrderId)
          : undefined;

      const orderPayload = buildCrmOrderPayloadFromQuote({
        quote: canonicalQuote,
        existingOrder,
        pdfDataUrl,
        pdfFileName,
        actorName,
        fallbackBranch: resolvedSessionBranch || userSession.branch || 'Pampero Maipú',
        nowIso,
      });

      const res = await saveCRMOrder(orderPayload);

      if (res.success) {
        const updatedQuote: PriceQuoteRecord = {
          ...canonicalQuote,
          status: 'crm_enviada',
          linkedCrmOrderId: res.id,
        };
        await savePriceQuote(updatedQuote);
        if (updatedQuote.id === quote.id) {
          setQuote(updatedQuote);
        }
        if (printTargetQuote && printTargetQuote.id === updatedQuote.id) {
          setPrintTargetQuote(updatedQuote);
        }
        setSelectedTargetCrmOrderId(res.id);
        notify(
          existingOrder
            ? `PDF del Presupuesto #${updatedQuote.quoteNumber} adjuntado a la ficha de ${updatedQuote.companyName} (sincronizada con Contactos).`
            : `Nueva ficha creada en Gestión Empresas para ${updatedQuote.companyName} con PDF adjunto y sincronizada con Contactos.`
        );
        if (triggerPrintAfter) {
          setTimeout(() => window.print(), 180);
        }
      } else {
        notify(`No se pudo subir a Gestión: ${res.error || 'Error'}`);
      }
    } finally {
      setSendingToCrm(false);
    }
  };

  const handleSendToCRM = async (targetQuote?: PriceQuoteRecord) => {
    const q = resolveOutboundQuote(targetQuote);
    if (!guardApprovedBeforeOutbound(q)) return;
    openCrmDestinationPicker('send_crm', q);
  };

  const handleDownloadExcelPdf = (targetQuote?: PriceQuoteRecord) => {
    const q = resolveOutboundQuote(targetQuote);
    if (!guardApprovedBeforeOutbound(q)) return;
    const dataUrl = generateQuoteExcelPdfDataUrl(q, config);
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `Presupuesto_${q.quoteNumber}_${(q.companyName || 'Pampero').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 28)}.pdf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return scopedQuotes.filter((item) => {
      if (historyStatusFilter !== 'ALL' && item.status !== historyStatusFilter) return false;
      if (
        quoteBranchScope.canViewAllBranches &&
        historyBranchFilter !== 'ALL' &&
        !branchMatches(item.branch || '', historyBranchFilter)
      ) {
        return false;
      }
      if (historyIvaFilter === 'CON_IVA' && !item.applyIva) return false;
      if (historyIvaFilter === 'SIN_IVA' && Boolean(item.applyIva)) return false;
      if (!q) return true;
      return (
        (item.quoteNumber || '').toLowerCase().includes(q) ||
        (item.companyName || '').toLowerCase().includes(q) ||
        (item.buyerName || '').toLowerCase().includes(q) ||
        (item.createdBySeller || '').toLowerCase().includes(q) ||
        (item.branch || '').toLowerCase().includes(q)
      );
    });
  }, [
    scopedQuotes,
    historySearch,
    historyStatusFilter,
    historyBranchFilter,
    historyIvaFilter,
    quoteBranchScope.canViewAllBranches,
  ]);

  const quoteHistoryColumns = useMemo<ExcelColumnDef<PriceQuoteRecord>[]>(
    () => [
      { key: 'quoteNumber', label: 'N°', getValue: (q) => `#${q.quoteNumber || ''}` },
      { key: 'dateIso', label: 'Fecha', getValue: (q) => q.dateIso || '', isDate: true },
      { key: 'companyName', label: 'Empresa', getValue: (q) => q.companyName || 'Sin empresa' },
      {
        key: 'seller',
        label: 'Sucursal / Vendedor',
        getValue: (q) => `${q.branch ? `${formatQuoteBranchBadge(q.branch)} · ` : ''}${q.createdBySeller || ''}`.trim(),
      },
      {
        key: 'totalUnits',
        label: 'Cant.',
        getValue: (q) => String(Number(q.totalUnits) || 0),
        isNumeric: true,
        align: 'right',
      },
      {
        key: 'iva',
        label: 'IVA',
        getValue: (q) => resolveQuoteIvaSummary(q).shortLabel,
        align: 'center',
      },
      {
        key: 'total',
        label: 'Total',
        getValue: (q) => String(Number(q.grandTotal) || 0),
        isNumeric: true,
        align: 'right',
      },
      {
        key: 'status',
        label: 'Estado',
        getValue: (q) => (STATUS_LABEL_MAP[q.status] || STATUS_LABEL_MAP.borrador).label,
      },
    ],
    []
  );

  const quoteHistoryTable = useExcelTableFilters(filteredHistory, quoteHistoryColumns, {
    variant: 'dark',
    defaultThClassName: 'py-2.5 px-2',
  });

  const selectedHistoryQuote = useMemo(() => {
    if (!selectedHistoryQuoteId) return null;
    return filteredHistory.find((q) => q.id === selectedHistoryQuoteId) || null;
  }, [filteredHistory, selectedHistoryQuoteId]);

  const commandTargetQuote = useMemo<PriceQuoteRecord | null>(() => {
    if (subView === 'builder') return calculatedQuote;
    if (subView === 'history') {
      return selectedHistoryQuote
        ? recalculateQuoteTotals(selectedHistoryQuote, config.sectorRules)
        : null;
    }
    if (subView === 'approvals') {
      return selectedControlQuote
        ? recalculateQuoteTotals(selectedControlQuote, config.sectorRules)
        : null;
    }
    return calculatedQuote;
  }, [subView, calculatedQuote, selectedHistoryQuote, selectedControlQuote, config.sectorRules]);

  const isCommandTargetApproved = commandTargetQuote
    ? isQuoteStatusApproved(commandTargetQuote.status)
    : false;

  const commandActionItems = useMemo<ActionDropdownItem[]>(() => {
    if (subView === 'builder') {
      return [
        {
          id: 'new-quote',
          label: 'Nueva Cotización en Blanco',
          icon: <FilePlus2 className="w-3.5 h-3.5" />,
          onClick: handleNewQuote,
        },
        ...(!isQuoteApproved && isApprover
          ? [
              {
                id: 'approve-direct',
                label: 'Aprobar Ahora (Directo)',
                icon: <CheckCircle2 className="w-3.5 h-3.5" />,
                tone: 'success' as const,
                disabled:
                  processingApproval ||
                  calculatedQuote.items.length === 0 ||
                  !calculatedQuote.companyName.trim(),
                onClick: () =>
                  openCrmDestinationPicker('approve', calculatedQuote, 'Aprobación directa desde Cotizador'),
                title: 'Aprobar inmediatamente (solo Admin / Encargado)',
              },
            ]
          : []),
        {
          id: 'copy-whatsapp',
          label: isQuoteApproved ? 'Copiar Resumen WhatsApp' : 'WhatsApp (Requiere Aprobación)',
          icon: isQuoteApproved ? <Copy className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />,
          tone: isQuoteApproved ? 'success' : 'default',
          disabled: !isQuoteApproved,
          dividerBefore: true,
          onClick: () => handleCopyWhatsApp(),
          title: isQuoteApproved
            ? 'Copiar resumen para WhatsApp'
            : 'Bloqueado hasta aprobación de Admin o Encargado',
        },
        {
          id: 'print-pdf',
          label: isQuoteApproved ? 'PDF / Imprimir Planilla' : 'PDF / Imprimir (Requiere Aprobación)',
          icon: isQuoteApproved ? <Printer className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />,
          disabled: !isQuoteApproved,
          onClick: () => openPrintModalForQuote(),
          title: isQuoteApproved
            ? 'Abrir planilla oficial Excel para imprimir o descargar PDF'
            : 'Bloqueado hasta aprobación de Admin o Encargado',
        },
        ...(isQuoteApproved
          ? [
              {
                id: 'download-pdf-direct',
                label: 'Descargar PDF Directo',
                icon: <Download className="w-3.5 h-3.5" />,
                onClick: () => handleDownloadExcelPdf(),
                title: 'Descargar directamente el PDF de esta cotización',
              },
            ]
          : []),
        {
          id: 'send-crm',
          label: sendingToCrm
            ? 'Enviando a Gestión...'
            : isQuoteApproved
              ? calculatedQuote.linkedCrmOrderId
                ? 'Actualizar en Gestión Empresas'
                : 'Enviar a Gestión Empresas'
              : 'Enviar a Gestión (Requiere Aprobación)',
          icon: isQuoteApproved ? <Send className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />,
          tone: isQuoteApproved ? 'accent' : 'default',
          disabled: sendingToCrm || !isQuoteApproved,
          onClick: () => handleSendToCRM(),
          title: isQuoteApproved
            ? 'Subir cotización aprobada a Gestión Empresas'
            : 'Bloqueado hasta aprobación de Admin o Encargado',
        },
      ];
    }

    // Historial / Control: mostrar únicamente las acciones permitidas según el presupuesto seleccionado
    if (!commandTargetQuote) {
      return [
        {
          id: 'select-hint',
          label: 'Seleccioná un presupuesto primero',
          icon: <Lock className="w-3.5 h-3.5" />,
          disabled: true,
          onClick: () => {},
          title: 'Hacé clic en una fila del historial para habilitar sus acciones disponibles',
        },
        {
          id: 'new-quote',
          label: 'Nueva Cotización en Blanco',
          icon: <FilePlus2 className="w-3.5 h-3.5" />,
          dividerBefore: true,
          onClick: handleNewQuote,
        },
      ];
    }

    const items: ActionDropdownItem[] = [];

    if (isCommandTargetApproved) {
      items.push(
        {
          id: 'selected-print-pdf',
          label: 'PDF / Imprimir Planilla',
          icon: <Printer className="w-3.5 h-3.5" />,
          onClick: () => openPrintModalForQuote(commandTargetQuote),
          title: 'Abrir planilla oficial para imprimir, descargar PDF o elegir ficha de Gestión',
        },
        {
          id: 'selected-download-pdf',
          label: 'Descargar PDF Directo',
          icon: <Download className="w-3.5 h-3.5" />,
          onClick: () => handleDownloadExcelPdf(commandTargetQuote),
          title: 'Descargar directamente el archivo PDF',
        },
        {
          id: 'selected-send-crm',
          label: sendingToCrm
            ? 'Enviando a Gestión...'
            : commandTargetQuote.linkedCrmOrderId
              ? 'Actualizar en Gestión Empresas'
              : 'Enviar a Gestión Empresas',
          icon: <Send className="w-3.5 h-3.5" />,
          tone: 'accent',
          disabled: sendingToCrm,
          onClick: () => handleSendToCRM(commandTargetQuote),
          title: commandTargetQuote.linkedCrmOrderId
            ? 'Actualizar PDF y datos en la ficha vinculada de Gestión Empresas'
            : 'Subir presupuesto aprobado a Gestión Empresas',
        },
        {
          id: 'selected-copy-whatsapp',
          label: 'Copiar Resumen WhatsApp',
          icon: <Copy className="w-3.5 h-3.5" />,
          tone: 'success',
          onClick: () => handleCopyWhatsApp(commandTargetQuote),
          title: 'Copiar resumen del presupuesto para enviar por WhatsApp',
        }
      );
    } else {
      if (commandTargetQuote.status === 'pendiente_aprobacion' && isApprover && subView === 'history') {
        items.push({
          id: 'selected-go-control',
          label: 'Revisar en Control',
          icon: <ShieldCheck className="w-3.5 h-3.5" />,
          tone: 'accent',
          onClick: () => {
            setSelectedControlQuoteId(commandTargetQuote.id);
            setApprovalsFilter('pending');
            setSubView('approvals');
          },
        });
      }
      if (isApprover) {
        items.push({
          id: 'selected-approve-direct',
          label: 'Aprobar Ahora (Directo)',
          icon: <CheckCircle2 className="w-3.5 h-3.5" />,
          tone: 'success',
          disabled:
            processingApproval ||
            commandTargetQuote.items.length === 0 ||
            !commandTargetQuote.companyName.trim(),
          onClick: () =>
            openCrmDestinationPicker(
              'approve',
              commandTargetQuote,
              subView === 'history'
                ? 'Aprobación directa desde Historial'
                : 'Aprobación directa desde Control'
            ),
          title: 'Aprobar inmediatamente (solo Admin / Encargado)',
        });
      }
      items.push({
        id: 'selected-outbound-locked',
        label: 'Imprimir / Gestión (Requiere Aprobación)',
        icon: <Lock className="w-3.5 h-3.5" />,
        disabled: true,
        onClick: () => {},
        title: 'Estas acciones se habilitan cuando el presupuesto esté aprobado',
      });
    }

    items.push(
      {
        id: 'selected-edit',
        label: 'Editar en Cotizador',
        icon: <Edit3 className="w-3.5 h-3.5" />,
        dividerBefore: true,
        onClick: () => {
          setQuote(commandTargetQuote);
          setSubView('builder');
        },
      },
      {
        id: 'selected-duplicate',
        label: 'Duplicar Presupuesto',
        icon: <FilePlus2 className="w-3.5 h-3.5" />,
        onClick: () => handleDuplicateQuote(commandTargetQuote),
      },
      {
        id: 'new-quote',
        label: 'Nueva Cotización en Blanco',
        icon: <FilePlus2 className="w-3.5 h-3.5" />,
        dividerBefore: true,
        onClick: handleNewQuote,
      }
    );

    return items;
  }, [
    subView,
    isQuoteApproved,
    isApprover,
    processingApproval,
    calculatedQuote,
    sendingToCrm,
    commandTargetQuote,
    isCommandTargetApproved,
  ]);

  return (
    <div className="space-y-4">
      {toastMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-400 text-emerald-900 rounded-xs text-xs font-bold flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            {toastMsg}
          </span>
          <button type="button" onClick={() => setToastMsg(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Compact Executive Command Bar */}
      <EditableZone id="pricing.quotes.commandBar" label="Barra Cotizador">
        <div
          style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
          className="p-3 rounded-xs border flex flex-wrap items-center justify-between gap-2.5 shadow-2xs"
        >
          <div className="inline-flex flex-wrap items-center p-0.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
            <button
              type="button"
              onClick={() => setSubView('builder')}
              className={`px-3 py-1.5 rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors ${
                subView === 'builder'
                  ? 'bg-[#18231C] text-[#FDB813]'
                  : 'text-[#6F6860] hover:text-[#18231C]'
              }`}
            >
              <Calculator className="w-3.5 h-3.5" />
              <span>Cotizador (#{calculatedQuote.quoteNumber})</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSubView('approvals');
                if (pendingApprovalQuotes.length > 0) setApprovalsFilter('pending');
                else if (observedQuotes.length > 0) setApprovalsFilter('observed');
              }}
              className={`px-3 py-1.5 rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors ${
                subView === 'approvals'
                  ? 'bg-[#18231C] text-[#FDB813]'
                  : pendingApprovalQuotes.length > 0
                    ? 'bg-amber-50 text-amber-950 hover:bg-amber-100'
                    : 'text-[#6F6860] hover:text-[#18231C]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Control</span>
              {pendingApprovalQuotes.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-xs bg-red-600 text-white text-[10px] font-black tabular-nums leading-none">
                  {pendingApprovalQuotes.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setSubView('history')}
              className={`px-3 py-1.5 rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors ${
                subView === 'history'
                  ? 'bg-[#18231C] text-[#FDB813]'
                  : 'text-[#6F6860] hover:text-[#18231C]'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>Historial ({scopedQuotes.length})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* En Historial: indicador claro del presupuesto seleccionado */}
            {subView === 'history' && (
              commandTargetQuote ? (
                <span
                  data-testid="selected-history-quote-pill"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-amber-50 border border-amber-400 text-[#18231C] rounded-xs text-[11px] font-bold max-w-[300px]"
                >
                  <span className="font-mono font-black shrink-0">#{commandTargetQuote.quoteNumber}</span>
                  <span className="truncate">{commandTargetQuote.companyName || 'Sin empresa'}</span>
                  <button
                    type="button"
                    onClick={() => setSelectedHistoryQuoteId(null)}
                    className="ml-0.5 text-[#6F6860] hover:text-[#18231C] cursor-pointer shrink-0"
                    title="Quitar selección"
                    aria-label="Quitar selección de presupuesto"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ) : (
                <span className="text-[11px] font-semibold text-[#6F6860] hidden sm:inline">
                  Seleccioná un presupuesto para ver sus acciones
                </span>
              )
            )}

            {/* Paso 1 Obligatorio: Enviar a Control (solo en modo Cotizador) */}
            {subView === 'builder' && !isQuoteApproved && (
              <button
                type="button"
                disabled={saving}
                onClick={handleRequestApproval}
                className="px-3 py-1.5 rounded-xs border border-amber-600 bg-[#FDB813] hover:brightness-105 text-[#18231C] text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-2xs"
                title="Paso 1 obligatorio: enviar a Administradores y Encargados para revisión y aprobación"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>
                  {calculatedQuote.status === 'pendiente_aprobacion'
                    ? 'Reenviar a Control'
                    : 'Enviar a Control'}
                </span>
              </button>
            )}

            <ActionDropdownMenu
              label="Acciones"
              icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
              badge={subView !== 'builder' && commandTargetQuote ? `#${commandTargetQuote.quoteNumber}` : undefined}
              variant={subView !== 'builder' && commandTargetQuote ? 'dark' : 'neutral'}
              items={commandActionItems}
            />

            {subView === 'builder' && (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveQuote()}
                style={{ backgroundColor: appearance.buttonBgColor, color: appearance.buttonTextColor }}
                className="px-3.5 py-1.5 rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer hover:brightness-110 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Guardando...' : 'Guardar'}</span>
              </button>
            )}
          </div>
        </div>
      </EditableZone>

      {subView === 'approvals' ? (
        <div className="space-y-4">
          {/* Sub-filter bar for Control Inbox */}
          <div
            style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
            className="p-3.5 rounded-xs border flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setApprovalsFilter('pending')}
                className={`px-3 py-1.5 rounded-xs border text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer ${
                  approvalsFilter === 'pending'
                    ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                    : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9]'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                Pendientes de Control ({pendingApprovalQuotes.length})
              </button>
              <button
                type="button"
                onClick={() => setApprovalsFilter('observed')}
                className={`px-3 py-1.5 rounded-xs border text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer ${
                  approvalsFilter === 'observed'
                    ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                    : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9]'
                }`}
              >
                <XCircle className="w-3.5 h-3.5" />
                Observadas / A Corregir ({observedQuotes.length})
              </button>
              <button
                type="button"
                onClick={() => setApprovalsFilter('approved')}
                className={`px-3 py-1.5 rounded-xs border text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer ${
                  approvalsFilter === 'approved'
                    ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                    : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9]'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Aprobadas Recientes ({recentlyApprovedQuotes.length})
              </button>
            </div>
            <div className="text-[11px] font-bold text-[#6F6860] flex items-center gap-1.5">
              {isApprover ? (
                <>
                  <ShieldCheck className="w-4 h-4 text-emerald-700" />
                  <span>Perfil habilitado para controlar y aprobar cotizaciones</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4 text-[#B9522F]" />
                  <span>Vista de seguimiento · Solo Admin y Encargados pueden aprobar</span>
                </>
              )}
            </div>
          </div>

          {approvalsList.length === 0 ? (
            <div
              style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
              className="p-10 rounded-xs border text-center space-y-2"
            >
              <ShieldCheck className="w-9 h-9 text-emerald-700 mx-auto" />
              <p className="text-sm font-black uppercase text-[#18231C]">
                {approvalsFilter === 'pending'
                  ? 'No hay cotizaciones pendientes de control'
                  : approvalsFilter === 'observed'
                    ? 'No hay cotizaciones observadas pendientes de corrección'
                    : 'Todavía no hay cotizaciones aprobadas'}
              </p>
              <p className="text-xs text-[#6F6860]">
                Cuando un vendedor envíe una cotización a Control aparecerá acá con el detalle completo de tarifas, porcentajes y acuerdo comercial.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Left Queue List */}
              <div
                style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
                className="lg:col-span-4 rounded-xs border overflow-hidden divide-y divide-[#DCD4C9]"
              >
                {approvalsList.map((item) => {
                  const quickAudit = analyzeQuoteForControl(
                    item,
                    priceItems,
                    config.sectorRules,
                    config,
                    directCostByItemId
                  );
                  const isSelected = selectedControlQuote?.id === item.id;
                  const stMeta = STATUS_LABEL_MAP[item.status] || STATUS_LABEL_MAP.borrador;
                  const hasHighAlert = quickAudit.alerts.some((a) => a.severity === 'high');
                  const hasWarnAlert = quickAudit.alerts.length > 0;
                  const itemIva = resolveQuoteIvaSummary(quickAudit.calc);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedControlQuoteId(item.id)}
                      className={`w-full text-left p-3.5 transition-colors cursor-pointer space-y-1.5 ${
                        isSelected ? 'bg-amber-50/90 border-l-4 border-l-[#18231C]' : 'hover:bg-[#FAF8F5]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-black text-xs text-[#18231C]">
                            #{item.quoteNumber}
                          </span>
                          <span
                            title={itemIva.detailLabel}
                            className={`px-1.5 py-0.5 border rounded-xs text-[9px] font-black uppercase tracking-wider ${itemIva.badgeClass}`}
                          >
                            {itemIva.shortLabel}
                          </span>
                        </div>
                        <span className={`px-1.5 py-0.5 border rounded-xs text-[10px] font-bold uppercase ${stMeta.cls}`}>
                          {stMeta.label}
                        </span>
                      </div>
                      <div className="font-bold text-xs text-[#18231C] truncate">
                        {item.companyName || 'Sin empresa'}
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[#6F6860] gap-1">
                        <span className="truncate">
                          {item.branch ? (
                            <span className="inline-block mr-1.5 px-1.5 py-0.2 bg-[#18231C] text-[#FDB813] rounded-xs text-[9px] font-black uppercase">
                              {formatQuoteBranchBadge(item.branch)}
                            </span>
                          ) : null}
                          <strong className="text-[#18231C]">{item.createdBySeller || 'Sin cuenta personal'}</strong>
                        </span>
                        <span className="font-mono font-black text-[#18231C] tabular-nums shrink-0">
                          {formatArs(quickAudit.calc.total)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1 pt-0.5 text-[10px]">
                        <span className="font-mono text-[#6F6860]">
                          {quickAudit.calc.totalUnits} u. · {quickAudit.modeLabel}
                        </span>
                        {hasHighAlert ? (
                          <span className="px-1.5 py-0.5 bg-red-600 text-white font-black uppercase rounded-xs">
                            Alerta Crítica
                          </span>
                        ) : hasWarnAlert ? (
                          <span className="px-1.5 py-0.5 bg-amber-200 text-amber-950 font-black uppercase rounded-xs">
                            {quickAudit.alerts.length} desvío(s)
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 bg-emerald-100 text-emerald-900 font-black uppercase rounded-xs">
                            Escala OK
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Right Detailed Commercial Audit Panel */}
              {selectedControlQuote && selectedControlAudit && (
                <div
                  style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
                  className="lg:col-span-8 rounded-xs border p-4 sm:p-5 space-y-4"
                >
                  {/* Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DCD4C9] pb-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-black text-base text-[#18231C]">
                          Presupuesto #{selectedControlQuote.quoteNumber}
                        </span>
                        <span
                          className={`px-2 py-0.5 border rounded-xs text-[10px] font-black uppercase ${
                            (STATUS_LABEL_MAP[selectedControlQuote.status] || STATUS_LABEL_MAP.borrador).cls
                          }`}
                        >
                          {(STATUS_LABEL_MAP[selectedControlQuote.status] || STATUS_LABEL_MAP.borrador).label}
                        </span>
                        {(() => {
                          const ctrlIva = resolveQuoteIvaSummary(selectedControlAudit.calc);
                          return (
                            <span
                              title={ctrlIva.detailLabel}
                              className={`px-2 py-0.5 border rounded-xs text-[10px] font-black uppercase tracking-wider ${ctrlIva.badgeClass}`}
                            >
                              {ctrlIva.shortLabel}
                            </span>
                          );
                        })()}
                      </div>
                      <h3 className="text-lg font-black text-[#18231C] mt-0.5">
                        {selectedControlQuote.companyName || 'Sin empresa'}
                        {selectedControlQuote.companyCuit ? (
                          <span className="ml-2 text-xs font-mono font-normal text-[#6F6860]">
                            CUIT {selectedControlQuote.companyCuit}
                          </span>
                        ) : null}
                      </h3>
                      <p className="text-[11px] text-[#6F6860] mt-0.5">
                        {selectedControlQuote.branch && (
                          <>
                            Sucursal:{' '}
                            <strong className="text-[#18231C]">
                              {formatQuoteBranchBadge(selectedControlQuote.branch)}
                            </strong>
                            {' · '}
                          </>
                        )}
                        Cotizado por:{' '}
                        <strong className="text-[#18231C]">{selectedControlQuote.createdBySeller}</strong>
                        {selectedControlQuote.approvalRequestedBy && (
                          <>
                            {' · '}Enviado a control por{' '}
                            <strong className="text-[#18231C]">{selectedControlQuote.approvalRequestedBy}</strong>
                            {selectedControlQuote.approvalRequestedAt
                              ? ` (${formatShortDateTime(selectedControlQuote.approvalRequestedAt)})`
                              : ''}
                          </>
                        )}
                        {' · '}Vigencia: <strong className="text-[#18231C]">{selectedControlQuote.validityText}</strong>
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setQuote(selectedControlQuote);
                        setSubView('builder');
                      }}
                      className="px-3 py-1.5 bg-[#FAF8F5] hover:bg-neutral-200 border border-[#DCD4C9] text-[#18231C] rounded-xs text-[11px] font-bold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Editar en Cotizador
                    </button>
                  </div>

                  {/* Automatic Audit Alerts */}
                  {selectedControlAudit.alerts.length > 0 ? (
                    <div className="p-3 bg-amber-50 border-2 border-amber-400 rounded-xs space-y-1.5">
                      <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-amber-950">
                        <AlertTriangle className="w-4 h-4 text-[#B9522F] shrink-0" />
                        <span>Alertas Detectadas para Revisión ({selectedControlAudit.alerts.length})</span>
                      </div>
                      <ul className="space-y-1 text-xs">
                        {selectedControlAudit.alerts.map((al, idx) => (
                          <li
                            key={idx}
                            className={`font-semibold flex items-start gap-1.5 ${
                              al.severity === 'high' ? 'text-red-700 font-black' : 'text-amber-950'
                            }`}
                          >
                            <span>•</span>
                            <span>{al.text}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xs flex items-center gap-2 text-xs font-bold text-emerald-900">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>
                        Sin desvíos detectados: respeta la Escala Automática ({selectedControlAudit.expectedScaleLabel}), discrimina IVA y cumple adelanto ≥50%.
                      </span>
                    </div>
                  )}

                  {/* KPI Summary Cards: Tarifa, Desvío, Condiciones y Rentabilidad (solo approvers) */}
                  <div className={`grid grid-cols-1 sm:grid-cols-2 ${isApprover ? 'xl:grid-cols-4' : 'xl:grid-cols-3'} gap-2.5`}>
                    <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                      <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860] block">
                        Tarifa Aplicada
                      </span>
                      <span className="text-xs font-black text-[#18231C] block mt-0.5">
                        {selectedControlAudit.modeLabel}
                      </span>
                      <span className="text-[10px] text-[#6F6860] block mt-0.5">
                        Escala esperada: {selectedControlAudit.expectedScaleLabel}
                      </span>
                    </div>

                    <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                      <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860] block">
                        Desvío vs Escala Auto
                      </span>
                      <span
                        className={`text-base font-mono font-black tabular-nums block mt-0.5 ${
                          selectedControlAudit.overallDiffVsScalePct < -0.5
                            ? 'text-red-700'
                            : selectedControlAudit.overallDiffVsScalePct > 0.5
                              ? 'text-emerald-700'
                              : 'text-[#18231C]'
                        }`}
                      >
                        {selectedControlAudit.overallDiffVsScalePct >= 0 ? '+' : ''}
                        {selectedControlAudit.overallDiffVsScalePct.toFixed(1)}%
                      </span>
                      <span className="text-[10px] font-mono text-[#6F6860] tabular-nums block">
                        {selectedControlAudit.overallDiffVsScaleAmt >= 0 ? '+' : ''}
                        {formatArs(selectedControlAudit.overallDiffVsScaleAmt)} en prendas
                      </span>
                    </div>

                    {(() => {
                      const ctrlIva = resolveQuoteIvaSummary(selectedControlAudit.calc);
                      return (
                        <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860]">
                              Total · Pago · IVA
                            </span>
                            <span
                              className={`px-1.5 py-0.5 border rounded-xs text-[9px] font-black uppercase ${ctrlIva.badgeClass}`}
                            >
                              {ctrlIva.shortLabel}
                            </span>
                          </div>
                          <span className="text-base font-mono font-black text-[#18231C] tabular-nums block mt-0.5">
                            {formatArs(selectedControlAudit.calc.total)}
                          </span>
                          <span className="text-[10px] text-[#6F6860] block">
                            {ctrlIva.hasIva
                              ? `Subt. ${formatArs(selectedControlAudit.calc.subtotal)} + IVA ${formatArs(ctrlIva.ivaAmount)}`
                              : `Sin IVA discriminado (Neto ${formatArs(selectedControlAudit.calc.subtotal)})`}
                          </span>
                          <span className="text-[10px] text-[#6F6860] block">
                            Adelanto {Math.round(selectedControlAudit.calc.advancePct * 100)}% ({formatArs(selectedControlAudit.calc.advanceAmount)})
                          </span>
                        </div>
                      );
                    })()}

                    {isApprover && (
                      <div className="p-3 bg-[#18231C] text-[#F5F2EC] border border-[#18231C] rounded-xs">
                        <span className="text-[10px] font-black uppercase tracking-wider text-[#FDB813] flex items-center gap-1">
                          <Percent className="w-3 h-3" />
                          Rentabilidad Real (Confidencial)
                        </span>
                        {selectedControlAudit.overallGrossMarginPct !== null ? (
                          <>
                            <span className="text-base font-mono font-black text-white tabular-nums block mt-0.5">
                              Margen {selectedControlAudit.overallGrossMarginPct.toFixed(1)}%
                              {selectedControlAudit.overallMarkupPct !== null && (
                                <span className="text-[11px] font-bold text-[#FDB813] ml-1.5">
                                  (+{selectedControlAudit.overallMarkupPct.toFixed(0)}% s/costo)
                                </span>
                              )}
                            </span>
                            <span className="text-[10px] font-mono text-[#DCD4C9] tabular-nums block">
                              Costo: {formatArs(selectedControlAudit.totalRealCost)} · Gan.:{' '}
                              {formatArs(selectedControlAudit.estimatedGrossProfit || 0)}
                            </span>
                          </>
                        ) : (
                          <span className="text-[11px] text-[#DCD4C9] block mt-1">
                            Sin costos vinculados en Lista de Precios
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Medio de pago previsto + Acuerdo Comercial & Condiciones */}
                  {(() => {
                    const payOpt = getExpectedPaymentOption(selectedControlQuote.expectedPaymentMethod);
                    const payEval = selectedControlAudit.paymentImpact;
                    return (
                      <div className={`p-3 border rounded-xs space-y-1.5 ${payOpt.panelClass}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5">
                            <CreditCard className="w-3.5 h-3.5" />
                            Medio de Pago Previsto por la Empresa (Análisis Comercial)
                          </span>
                          <span className={`px-2 py-0.5 border rounded-xs text-[10px] font-black uppercase ${payOpt.badgeClass}`}>
                            {payOpt.label}
                          </span>
                        </div>
                        <p className="text-xs font-bold leading-snug">
                          {payEval.headline}
                        </p>
                        <p className="text-[11px] leading-relaxed opacity-90">
                          {payEval.message}
                        </p>
                        {selectedControlQuote.expectedPaymentNotes?.trim() && (
                          <p className="text-[11px] font-semibold pt-1 border-t border-current/15">
                            Detalle pactado: {selectedControlQuote.expectedPaymentNotes.trim()}
                          </p>
                        )}
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-3 bg-amber-50/50 border border-amber-300 rounded-xs space-y-1">
                      <span className="text-[10px] font-black uppercase tracking-wider text-[#B9522F] block">
                        Acuerdo Comercial Declarado por el Vendedor
                      </span>
                      <p className="text-xs text-[#18231C] whitespace-pre-line leading-relaxed font-medium">
                        {(selectedControlQuote.commercialAgreement || '').trim() ||
                          'Sin acuerdo comercial especial declarado.'}
                      </p>
                    </div>
                    <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-1">
                      <span className="text-[10px] font-black uppercase tracking-wider text-[#6F6860] block">
                        Condiciones Impresas en Presupuesto
                      </span>
                      <p className="text-[11px] text-[#4A453F] whitespace-pre-line leading-relaxed max-h-28 overflow-y-auto">
                        {selectedControlQuote.conditionsText || DEFAULT_QUOTE_CONDITIONS}
                      </p>
                    </div>
                  </div>

                  {/* Per-item comparison table */}
                  <div className="overflow-x-auto border border-[#DCD4C9] rounded-xs">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#18231C] text-[#F5F2EC] uppercase tracking-wider text-[10px]">
                        <tr>
                          <th className="py-2 px-2.5">Artículo</th>
                          <th className="py-2 px-2 text-right">Cant.</th>
                          <th className="py-2 px-2 text-right">Precio Cotizado</th>
                          <th className="py-2 px-2 text-right bg-[#FDB813] text-[#18231C]">Precio Lista</th>
                          <th className="py-2 px-2 text-right">Escala Auto</th>
                          {isApprover && <th className="py-2 px-2 text-right">Costo / Margen</th>}
                          <th className="py-2 px-2 text-right">Logo</th>
                          <th className="py-2 px-2.5 text-right">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DCD4C9]">
                        {selectedControlAudit.lines.map((row) => (
                          <tr
                            key={row.line.id}
                            className={
                              row.isBelowCost
                                ? 'bg-red-50'
                                : row.isBelowScale
                                  ? 'bg-amber-50/70'
                                  : 'bg-white'
                            }
                          >
                            <td className="py-2 px-2.5">
                              <div className="font-bold text-[#18231C]">
                                <span className="font-mono text-[#B9522F] mr-1.5">{row.line.code}</span>
                                {row.line.name}
                              </div>
                              <div className="text-[10px] text-[#6F6860]">{row.line.sector}</div>
                            </td>
                            <td className="py-2 px-2 text-right font-mono font-bold tabular-nums">
                              {row.line.quantity}
                            </td>
                            <td className="py-2 px-2 text-right font-mono font-black text-[#18231C] tabular-nums">
                              <div>{formatArs(row.line.unitPrice)}</div>
                              {row.diffVsListaPct !== null && (
                                <div className="text-[10px] font-bold text-[#6F6860]">
                                  {row.diffVsListaPct >= 0 ? '+' : ''}
                                  {row.diffVsListaPct.toFixed(1)}% vs Lista
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-2 text-right font-mono font-bold text-[#18231C] tabular-nums">
                              {row.precioListaUnit > 0 ? formatArs(row.precioListaUnit) : '—'}
                            </td>
                            <td className="py-2 px-2 text-right font-mono tabular-nums">
                              <div className="text-[#6F6860]">{formatArs(row.expectedScaleUnit)}</div>
                              <div
                                className={`text-[10px] font-bold ${
                                  row.isBelowScale
                                    ? 'text-red-700'
                                    : row.diffVsScalePct > 0.5
                                      ? 'text-emerald-700'
                                      : 'text-[#6F6860]'
                                }`}
                              >
                                {row.diffVsScalePct >= 0 ? '+' : ''}
                                {row.diffVsScalePct.toFixed(1)}%
                              </div>
                            </td>
                            {isApprover && (
                              <td className="py-2 px-2 text-right font-mono tabular-nums">
                                {row.realCost !== null ? (
                                  <div>
                                    <div className="text-[11px] font-bold text-[#18231C]">
                                      {formatArs(row.realCost)}
                                    </div>
                                    {row.directCostUnit > 0 && row.baseCost !== null && (
                                      <div
                                        className="text-[9px] text-[#6F6860]"
                                        title={`Costo base ${formatArs(row.baseCost)} + costos directos prorrateados ${formatArs(row.directCostUnit)}`}
                                      >
                                        Base {formatArs(row.baseCost)} + {formatArs(row.directCostUnit)}
                                      </div>
                                    )}
                                    <div
                                      className={`text-[10px] font-black ${
                                        row.isBelowCost
                                          ? 'text-red-700'
                                          : (row.grossMarginPct ?? 0) < 20
                                            ? 'text-amber-700'
                                            : 'text-emerald-700'
                                      }`}
                                    >
                                      {row.grossMarginPct !== null
                                        ? `${row.grossMarginPct.toFixed(1)}% mg`
                                        : '—'}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-[10px] text-[#6F6860]">Sin costo</span>
                                )}
                              </td>
                            )}
                            <td className="py-2 px-2 text-right font-mono text-[#6F6860] tabular-nums">
                              {row.line.logoUnitCost > 0 ? formatArs(row.line.logoUnitCost) : '—'}
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono font-black text-[#18231C] tabular-nums">
                              {formatArs(row.line.totalLine)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Decision Box */}
                  {isApprover ? (
                    <div className="p-3.5 bg-[#FAF8F5] border-2 border-[#18231C] rounded-xs space-y-3">
                      {(() => {
                        const controlOptions = getSortedCrmOrderOptionsForCompany(selectedControlQuote.companyName);
                        const qKey = normalizeCompanyKey(selectedControlQuote.companyName);
                        const sameCompanyOrders = qKey
                          ? controlOptions.filter((o) => normalizeCompanyKey(o.clientName) === qKey)
                          : [];
                        return (
                          <div className="p-2.5 bg-white border border-[#DCD4C9] rounded-xs space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <label
                                htmlFor="control-target-crm-order"
                                className="text-[10px] font-black uppercase tracking-wider text-[#18231C] flex items-center gap-1.5"
                              >
                                <Send className="w-3 h-3 text-[#B9522F]" />
                                <span>Destino en Gestión Empresas (Seguimiento)</span>
                              </label>
                              {sameCompanyOrders.length > 0 && (
                                <span className="text-[10px] font-bold text-amber-900 bg-amber-50 border border-amber-300 px-1.5 py-0.5 rounded-xs">
                                  {sameCompanyOrders.length} ficha{sameCompanyOrders.length === 1 ? '' : 's'} activa{sameCompanyOrders.length === 1 ? '' : 's'} de esta empresa
                                </span>
                              )}
                            </div>
                            <select
                              id="control-target-crm-order"
                              aria-label="Seleccionar ficha destino en Gestión Empresas"
                              value={controlTargetCrmOrderId}
                              onChange={(e) => setControlTargetCrmOrderId(e.target.value)}
                              className="w-full px-2.5 py-2 bg-[#FAF8F5] border border-[#18231C]/30 rounded-xs text-xs font-bold text-[#18231C] outline-none cursor-pointer focus:border-[#18231C]"
                            >
                              <option value="NEW">
                                + Crear nueva ficha en Seguimiento ({selectedControlQuote.companyName || 'Empresa'})
                              </option>
                              {controlOptions.map((ord) => {
                                const isSame = Boolean(qKey && normalizeCompanyKey(ord.clientName) === qKey);
                                const isCurrentLink = ord.id === selectedControlQuote.linkedCrmOrderId;
                                return (
                                  <option key={ord.id} value={ord.id}>
                                    {isCurrentLink ? '★ Vinculada · ' : isSame ? '● Misma empresa · ' : ''}
                                    {ord.clientName} ({ord.orderNumber || ord.id.slice(-6)}) · {ord.date} · {formatArs(Number(ord.totalEstimated) || 0)}
                                  </option>
                                );
                              })}
                            </select>
                            <p className="text-[10px] text-[#6F6860]">
                              Elegí una ficha existente si querés adjuntar esta cotización a un pedido en curso, o dejá <strong>Crear nueva ficha</strong> para no sobrescribir ninguna ficha previa.
                            </p>
                          </div>
                        );
                      })()}

                      <div>
                        <label className="block text-[10px] font-black uppercase tracking-wider text-[#18231C] mb-1">
                          Observaciones de Control (opcional para aprobar · obligatorio si devolvés para corregir)
                        </label>
                        <textarea
                          rows={2}
                          value={reviewerNotesDraft}
                          onChange={(e) => setReviewerNotesDraft(e.target.value)}
                          placeholder="Ej: Aprobado con descuento del 5% por pago de contado / Corregir tarifa en calzados..."
                          className="w-full p-2.5 bg-white border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] text-[#6F6860]">
                          {selectedControlQuote.approvedBy && (
                            <span className="text-emerald-800 font-bold">
                              Aprobada por {selectedControlQuote.approvedBy} ({formatShortDateTime(selectedControlQuote.approvedAt)})
                            </span>
                          )}
                          {selectedControlQuote.rejectedBy && (
                            <span className="text-red-700 font-bold">
                              Observada por {selectedControlQuote.rejectedBy} ({formatShortDateTime(selectedControlQuote.rejectedAt)})
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={processingApproval}
                            onClick={() => handleRejectQuote(selectedControlQuote, reviewerNotesDraft)}
                            className="px-3.5 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <XCircle className="w-4 h-4" />
                            Devolver para Corregir
                          </button>
                          <button
                            type="button"
                            disabled={processingApproval}
                            onClick={() =>
                              handleApproveQuote(
                                selectedControlQuote,
                                reviewerNotesDraft,
                                controlTargetCrmOrderId
                              )
                            }
                            className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            {processingApproval ? 'Procesando...' : 'Aprobar Cotización'}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-[#4A453F] font-semibold">
                        {selectedControlQuote.status === 'observada'
                          ? `Observación de ${selectedControlQuote.rejectedBy || 'Control'}: "${selectedControlQuote.approvalNotes || 'Revisar condiciones'}"`
                          : 'Esta cotización está esperando confirmación de un Administrador o Encargado.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setQuote(selectedControlQuote);
                          setSubView('builder');
                        }}
                        className="px-3 py-1.5 bg-[#18231C] text-[#FDB813] rounded-xs text-[11px] font-black uppercase tracking-wider cursor-pointer"
                      >
                        Abrir para Revisar / Editar
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      ) : subView === 'history' ? (
        <div
          style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
          className="rounded-xs border overflow-hidden"
        >
          <div className="p-4 border-b border-[#DCD4C9] flex flex-wrap items-center justify-between gap-3 bg-[#FAF8F5]">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-[#6F6860]" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Buscar presupuesto por N°, empresa, comprador o vendedor..."
                className="w-full pl-9 pr-3 py-2 bg-white border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
              />
            </div>
            <select
              value={historyStatusFilter}
              onChange={(e) => setHistoryStatusFilter(e.target.value)}
              className="px-3 py-2 bg-white border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
            >
              <option value="ALL">Todos los estados</option>
              <option value="borrador">Borradores</option>
              <option value="pendiente_aprobacion">Pendientes de Control</option>
              <option value="observada">Observadas / Corregir</option>
              <option value="aprobada">Aprobadas</option>
              <option value="enviada">Enviadas</option>
              <option value="crm_enviada">Enviadas a Gestión</option>
              <option value="vencida">Vencidas</option>
            </select>
            {quoteBranchScope.canViewAllBranches ? (
              <select
                value={historyBranchFilter}
                onChange={(e) => setHistoryBranchFilter(e.target.value)}
                aria-label="Filtrar presupuestos por sucursal"
                className="px-3 py-2 bg-white border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
              >
                <option value="ALL">Todas las sucursales</option>
                {configuredBranchNames.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            ) : effectiveLockedBranch ? (
              <span
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#18231C] text-[#FDB813] rounded-xs text-xs font-bold"
                title="Historial filtrado automáticamente a tu sucursal"
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>Sucursal: {effectiveLockedBranch}</span>
              </span>
            ) : null}
            <select
              value={historyIvaFilter}
              onChange={(e) => setHistoryIvaFilter(e.target.value as 'ALL' | 'CON_IVA' | 'SIN_IVA')}
              aria-label="Filtrar presupuestos por IVA"
              className="px-3 py-2 bg-white border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
            >
              <option value="ALL">IVA: Todos</option>
              <option value="CON_IVA">Solo CON IVA</option>
              <option value="SIN_IVA">Solo SIN IVA</option>
            </select>
          </div>

          {filteredHistory.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm font-bold text-[#18231C]">Todavía no hay presupuestos guardados con ese filtro.</p>
              <p className="text-xs text-[#6F6860]">
                Creá uno en el Cotizador Activo y se guardará con numeración correlativa sin necesidad de duplicar pestañas.
              </p>
              <button
                type="button"
                onClick={() => setSubView('builder')}
                className="px-4 py-2 bg-[#18231C] text-[#FDB813] text-xs font-bold uppercase tracking-wider rounded-xs cursor-pointer"
              >
                Ir al Cotizador
              </button>
            </div>
          ) : (
            <>
              <ExcelTableFilterBar table={quoteHistoryTable} totalCount={filteredHistory.length} />
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#18231C] text-[#F5F2EC] uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="py-2.5 px-2 w-9 text-center" aria-label="Seleccionar">
                        Sel.
                      </th>
                      <ExcelColumnHeader {...quoteHistoryTable.getHeaderProps('quoteNumber')} />
                      <ExcelColumnHeader {...quoteHistoryTable.getHeaderProps('dateIso')} />
                      <ExcelColumnHeader {...quoteHistoryTable.getHeaderProps('companyName')} />
                      <ExcelColumnHeader {...quoteHistoryTable.getHeaderProps('seller')} />
                      <ExcelColumnHeader {...quoteHistoryTable.getHeaderProps('totalUnits')} />
                      <ExcelColumnHeader {...quoteHistoryTable.getHeaderProps('iva')} />
                      <ExcelColumnHeader {...quoteHistoryTable.getHeaderProps('total')} />
                      <ExcelColumnHeader {...quoteHistoryTable.getHeaderProps('status')} />
                      <th className="py-2.5 px-2 text-right">Gestión</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCD4C9]">
                    {quoteHistoryTable.rows.map((item) => {
                    const stMeta = STATUS_LABEL_MAP[item.status] || STATUS_LABEL_MAP.borrador;
                    const ivaMeta = resolveQuoteIvaSummary(item);
                    const itemRevCount = Array.isArray(item.revisionHistory) ? item.revisionHistory.length : 0;
                    const itemVer = Math.max(1, Number(item.revisionNumber) || 1);
                    const isRevOpen = expandedHistoryRevQuoteId === item.id;
                    const isSelectedRow = selectedHistoryQuote?.id === item.id;
                    return (
                      <React.Fragment key={item.id}>
                        <tr
                          data-testid="history-quote-row"
                          data-selected={isSelectedRow ? 'true' : 'false'}
                          onClick={() =>
                            setSelectedHistoryQuoteId((prev) => (prev === item.id ? null : item.id))
                          }
                          className={`cursor-pointer transition-colors ${
                            isSelectedRow
                              ? 'bg-amber-50/90 border-l-4 border-l-[#18231C]'
                              : 'hover:bg-[#FAF8F5]'
                          }`}
                        >
                          <td
                            className="py-2 px-2 text-center"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="radio"
                              name="selected-history-quote"
                              checked={isSelectedRow}
                              onChange={() => setSelectedHistoryQuoteId(item.id)}
                              onClick={(e) => {
                                if (isSelectedRow) {
                                  e.preventDefault();
                                  setSelectedHistoryQuoteId(null);
                                }
                              }}
                              aria-label={`Seleccionar presupuesto #${item.quoteNumber}`}
                              className="w-3.5 h-3.5 accent-[#18231C] cursor-pointer align-middle"
                            />
                          </td>
                          <td className="py-2 px-2 font-mono font-black text-[#18231C] whitespace-nowrap">
                            <div className="flex items-center gap-1">
                              <span>#{item.quoteNumber}</span>
                              <span className="px-1 py-0.5 rounded-xs bg-[#18231C] text-[#FDB813] text-[9px] font-black">
                                v{itemVer}
                              </span>
                            </div>
                          </td>
                          <td className="py-2 px-2 font-mono text-[11px] text-[#6F6860] tabular-nums whitespace-nowrap">
                            {item.dateIso}
                          </td>
                          <td className="py-2 px-2 max-w-[185px]">
                            <div className="font-bold text-[#18231C] leading-tight break-words">
                              {item.companyName || 'Sin empresa'}
                            </div>
                            {item.buyerName && (
                              <div className="text-[11px] text-[#6F6860] truncate">{item.buyerName}</div>
                            )}
                            {item.expectedPaymentMethod && item.expectedPaymentMethod !== 'a_definir' && (() => {
                              const pOpt = getExpectedPaymentOption(item.expectedPaymentMethod);
                              return (
                                <span
                                  title={formatExpectedPaymentSummary(item.expectedPaymentMethod, item.expectedPaymentNotes)}
                                  className={`inline-flex items-center gap-1 mt-1 px-1.5 py-0.5 border rounded-xs text-[9px] font-bold uppercase ${pOpt.badgeClass}`}
                                >
                                  <CreditCard className="w-2.5 h-2.5" />
                                  {pOpt.shortLabel}
                                </span>
                              );
                            })()}
                          </td>
                          <td className="py-2 px-2 max-w-[165px]">
                            {item.branch && (
                              <span className="inline-block mb-0.5 px-1.5 py-0.5 rounded-xs bg-[#18231C] text-[#FDB813] text-[9px] font-black uppercase tracking-wider whitespace-nowrap">
                                {formatQuoteBranchBadge(item.branch)}
                              </span>
                            )}
                            <div className="font-semibold text-[#18231C] text-[11px] leading-tight truncate">
                              {item.createdBySeller}
                            </div>
                          </td>
                          <td className="py-2 px-2 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                            {item.totalUnits}
                          </td>
                          <td className="py-2 px-2 text-center whitespace-nowrap">
                            <span
                              title={ivaMeta.detailLabel}
                              className={`inline-block px-1.5 py-0.5 border rounded-xs text-[9px] font-black uppercase tracking-wider ${ivaMeta.badgeClass}`}
                            >
                              {ivaMeta.shortLabel}
                            </span>
                            {ivaMeta.hasIva && ivaMeta.ivaAmount > 0 ? (
                              <span className="block text-[10px] font-mono text-emerald-800 mt-0.5 tabular-nums">
                                +{formatArs(ivaMeta.ivaAmount)}
                              </span>
                            ) : (
                              <span className="block text-[10px] text-red-700/80 mt-0.5">
                                No incluido
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-2 text-right font-mono font-black text-[#18231C] tabular-nums whitespace-nowrap">
                            {formatArs(item.total)}
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap">
                            <span className={`inline-block px-1.5 py-0.5 border rounded-xs text-[9px] font-bold uppercase ${stMeta.cls}`}>
                              {item.status === 'crm_enviada' ? 'En Gestión' : stMeta.label}
                            </span>
                            {item.approvedBy && (
                              <span className="block text-[10px] text-emerald-700 mt-0.5 max-w-[110px] truncate" title={`Aprobada por ${item.approvedBy}`}>
                                OK: {item.approvedBy}
                              </span>
                            )}
                          </td>
                          <td
                            className="py-2 px-2 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1 justify-end">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedHistoryRevQuoteId((prev) => (prev === item.id ? null : item.id))
                                }
                                className={`px-1.5 py-1 border rounded-xs text-[10px] font-bold uppercase cursor-pointer inline-flex items-center gap-1 ${
                                  isRevOpen
                                    ? 'bg-indigo-700 text-white border-indigo-700'
                                    : itemRevCount > 0
                                      ? 'bg-indigo-50 text-indigo-900 border-indigo-300 hover:bg-indigo-100'
                                      : 'bg-white text-[#6F6860] border-[#DCD4C9] hover:bg-[#FAF8F5]'
                                }`}
                                title={`Ver historial de modificaciones (${itemRevCount})`}
                                aria-label={`Ver cambios del presupuesto #${item.quoteNumber} (${itemRevCount})`}
                              >
                                <History className="w-3 h-3" />
                                <span>{itemRevCount}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setQuote(item);
                                  setSubView('builder');
                                }}
                                className="px-2 py-1 bg-[#18231C] text-white rounded-xs text-[10px] font-bold uppercase inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" />
                                Editar
                              </button>
                              {confirmDeleteQuoteId === item.id ? (
                                <span className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      deletePriceQuote(item.id);
                                      setConfirmDeleteQuoteId(null);
                                      if (selectedHistoryQuoteId === item.id) {
                                        setSelectedHistoryQuoteId(null);
                                      }
                                    }}
                                    className="px-1.5 py-1 bg-red-600 text-white rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                  >
                                    Sí
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteQuoteId(null)}
                                    className="px-1.5 py-1 bg-neutral-200 text-[#18231C] rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                  >
                                    No
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteQuoteId(item.id)}
                                  className="p-1 text-red-600 hover:text-red-800 cursor-pointer"
                                  title="Eliminar"
                                  aria-label={`Eliminar presupuesto #${item.quoteNumber}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {isRevOpen && (
                          <tr className="bg-indigo-50/40">
                            <td colSpan={10} className="p-3 border-t border-indigo-200">
                              <div className="space-y-2">
                                <div className="flex items-center justify-between text-[11px]">
                                  <span className="font-black uppercase tracking-wider text-indigo-950">
                                    Historial de Modificaciones · Presupuesto #{item.quoteNumber} (v{itemVer})
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setExpandedHistoryRevQuoteId(null)}
                                    className="text-indigo-800 hover:underline font-bold cursor-pointer"
                                  >
                                    Ocultar
                                  </button>
                                </div>
                                <QuoteRevisionTimeline
                                  revisions={item.revisionHistory}
                                  currentVersion={itemVer}
                                />
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Barra compacta de Versión & Historial de Modificaciones del Presupuesto Activo */}
          <div className="bg-white border border-[#DCD4C9] rounded-xs px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2 py-0.5 rounded-xs bg-[#18231C] text-[#FDB813] font-mono font-black text-[11px]">
                v{Math.max(1, Number(calculatedQuote.revisionNumber) || 1)}
              </span>
              <span className="font-bold text-[#18231C]">
                Control de Revisiones · Presupuesto #{calculatedQuote.quoteNumber}
              </span>
              {(() => {
                const activeIva = resolveQuoteIvaSummary(calculatedQuote);
                return (
                  <span
                    title={activeIva.detailLabel}
                    className={`px-2 py-0.5 border rounded-xs text-[10px] font-black uppercase tracking-wider ${activeIva.badgeClass}`}
                  >
                    {activeIva.shortLabel}
                  </span>
                );
              })()}
              <span className="text-[11px] text-[#6F6860]">
                ({Array.isArray(calculatedQuote.revisionHistory) ? calculatedQuote.revisionHistory.length : 0} modificaciones registradas)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 flex-1 justify-end min-w-[220px]">
              {quotes.some((q) => q.id === calculatedQuote.id) && (
                <input
                  type="text"
                  value={revisionReasonNote}
                  onChange={(e) => setRevisionReasonNote(e.target.value)}
                  placeholder="Motivo del cambio (opcional, se guarda en historial)..."
                  className="flex-1 max-w-xs px-2.5 py-1 text-xs bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                />
              )}
              <button
                type="button"
                onClick={() => setShowBuilderRevisions((prev) => !prev)}
                className={`px-2.5 py-1 rounded-xs border text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors ${
                  showBuilderRevisions
                    ? 'bg-indigo-700 text-white border-indigo-700'
                    : 'bg-indigo-50 text-indigo-950 border-indigo-200 hover:bg-indigo-100'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>{showBuilderRevisions ? 'Ocultar Historial' : 'Ver Historial de Cambios'}</span>
              </button>
            </div>
          </div>

          {showBuilderRevisions && (
            <div className="bg-indigo-50/40 border border-indigo-200 rounded-xs p-3">
              <QuoteRevisionTimeline
                revisions={calculatedQuote.revisionHistory}
                currentVersion={Math.max(1, Number(calculatedQuote.revisionNumber) || 1)}
              />
            </div>
          )}

          {/* Mandatory Approval Workflow Status Banner */}
          {calculatedQuote.status === 'observada' ? (
            <div className="p-3.5 bg-red-50 border-2 border-red-400 rounded-xs flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                <div className="text-xs space-y-0.5">
                  <div className="font-black uppercase tracking-wider text-red-900">
                    Cotización Observada por {calculatedQuote.rejectedBy || 'Control'} — Corregir y Reenviar
                  </div>
                  <p className="text-red-900 font-semibold">
                    Motivo: "{calculatedQuote.approvalNotes || 'Revisar precios y condiciones comerciales.'}"
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={handleRequestApproval}
                className="px-3.5 py-2 bg-[#18231C] text-[#FDB813] rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                Corregida · Reenviar a Control
              </button>
            </div>
          ) : calculatedQuote.status === 'pendiente_aprobacion' ? (
            <div className="p-3.5 bg-amber-50 border-2 border-amber-400 rounded-xs flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Clock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div className="text-xs space-y-0.5">
                  <div className="font-black uppercase tracking-wider text-amber-950">
                    Pendiente de Control por Administrador / Encargado
                  </div>
                  <p className="text-amber-900">
                    Enviada por <strong>{calculatedQuote.approvalRequestedBy || calculatedQuote.createdBySeller}</strong>
                    {calculatedQuote.approvalRequestedAt
                      ? ` el ${formatShortDateTime(calculatedQuote.approvalRequestedAt)}`
                      : ''}
                    . PDF, WhatsApp y envío a Gestión permanecen bloqueados hasta recibir aprobación.
                  </p>
                </div>
              </div>
              {isApprover && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedControlQuoteId(calculatedQuote.id);
                      setApprovalsFilter('pending');
                      setSubView('approvals');
                    }}
                    className="px-3 py-1.5 bg-white border border-amber-500 text-amber-950 rounded-xs text-xs font-bold uppercase cursor-pointer"
                  >
                    Ver Auditoría Completa
                  </button>
                  <button
                    type="button"
                    disabled={processingApproval}
                    onClick={() =>
                      openCrmDestinationPicker('approve', calculatedQuote, 'Aprobada desde Cotizador')
                    }
                    className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs text-xs font-black uppercase flex items-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Aprobar Ahora
                  </button>
                </div>
              )}
            </div>
          ) : isQuoteApproved ? (
            <div className="p-3 bg-emerald-50 border border-emerald-400 rounded-xs flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-emerald-950">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>
                  <strong className="uppercase">Cotización Aprobada</strong>
                  {calculatedQuote.approvedBy ? ` por ${calculatedQuote.approvedBy}` : ''}
                  {calculatedQuote.approvedAt ? ` (${formatShortDateTime(calculatedQuote.approvedAt)})` : ''}.
                  {' '}Ya podés imprimir, descargar PDF, copiar para WhatsApp o subir a Gestión Empresas.
                  {calculatedQuote.approvalNotes ? ` · Nota: "${calculatedQuote.approvalNotes}"` : ''}
                </span>
              </div>
              {!isApprover && (
                <span className="text-[10px] font-bold text-emerald-800 uppercase">
                  Si editás precios o ítems vuelve a requerir control
                </span>
              )}
            </div>
          ) : (
            <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-[#18231C]">
                <Lock className="w-4 h-4 text-[#B9522F] shrink-0" />
                <span>
                  <strong className="uppercase">Paso 1 Obligatorio:</strong> completá los artículos y el{' '}
                  <strong>Acuerdo Comercial</strong> y hacé clic en <strong>"Enviar a Control"</strong>. Hasta que un Administrador o Encargado la confirme no se puede emitir al cliente ni subir a Gestión.
                </span>
              </div>
              {builderAudit.alerts.length > 0 && (
                <span className="px-2 py-0.5 bg-amber-100 border border-amber-400 text-amber-950 rounded-xs text-[10px] font-black uppercase">
                  {builderAudit.alerts.length} alerta(s) comercial(es)
                </span>
              )}
            </div>
          )}

          {/* Header & Client Info */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Datos de Cabecera del Presupuesto */}
            <div
              style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
              className="lg:col-span-5 p-4 rounded-xs border space-y-3"
            >
              <div className="flex items-center justify-between border-b border-[#DCD4C9] pb-2 gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-[#18231C]">
                  Datos del Presupuesto
                </span>
                <span
                  className={`px-2 py-0.5 border rounded-xs text-[10px] font-black uppercase ${
                    (STATUS_LABEL_MAP[quote.status] || STATUS_LABEL_MAP.borrador).cls
                  }`}
                >
                  {(STATUS_LABEL_MAP[quote.status] || STATUS_LABEL_MAP.borrador).label}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Presupuesto N°</label>
                  <input
                    type="text"
                    value={quote.quoteNumber}
                    onChange={(e) => setQuote((p) => ({ ...p, quoteNumber: e.target.value }))}
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-mono font-black text-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Fecha</label>
                  <input
                    type="date"
                    value={quote.dateIso}
                    onChange={(e) => setQuote((p) => ({ ...p, dateIso: e.target.value }))}
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-mono text-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Vigencia</label>
                  <input
                    type="text"
                    value={quote.validityText}
                    onChange={(e) => setQuote((p) => ({ ...p, validityText: e.target.value }))}
                    placeholder="15 DÍAS"
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-bold uppercase text-[#18231C]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1 flex items-center justify-between gap-1">
                    <span>
                      Sucursal <span className="text-red-600">*</span>
                    </span>
                    {!quoteBranchScope.canViewAllBranches && effectiveLockedBranch && (
                      <span className="text-[9px] text-[#B9522F] font-bold normal-case inline-flex items-center gap-0.5">
                        <Lock className="w-2.5 h-2.5" />
                        Fijada por local
                      </span>
                    )}
                  </label>
                  <select
                    aria-label="Sucursal del presupuesto"
                    value={
                      !quoteBranchScope.canViewAllBranches && effectiveLockedBranch
                        ? effectiveLockedBranch
                        : quote.branch || ''
                    }
                    disabled={!quoteBranchScope.canViewAllBranches && Boolean(effectiveLockedBranch)}
                    onChange={(e) => {
                      if (!quoteBranchScope.canViewAllBranches) return;
                      const nextBranch = e.target.value;
                      const isSavedQuote = quotes.some((q) => q.id === quote.id);
                      setQuote((p) => ({
                        ...p,
                        branch: nextBranch,
                        // Si el presupuesto todavía no se guardó, asignarle automáticamente la numeración propia de esa sucursal
                        quoteNumber: !isSavedQuote
                          ? formatQuoteSequenceNumber(getNextSeqForBranch(nextBranch))
                          : p.quoteNumber,
                      }));
                    }}
                    className={`w-full px-2.5 py-1.5 border rounded-xs text-xs font-bold text-[#18231C] ${
                      !quoteBranchScope.canViewAllBranches && effectiveLockedBranch
                        ? 'bg-[#ECE7DF] border-[#CFC6B8] cursor-not-allowed'
                        : !quote.branch
                          ? 'border-amber-500 bg-amber-50/40'
                          : 'bg-[#FAF8F5] border-[#DCD4C9]'
                    }`}
                  >
                    {quoteBranchScope.canViewAllBranches && (
                      <option value="">Seleccionar sucursal...</option>
                    )}
                    {availableBranchNames.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Modo de Tarifa / Escala</label>
                  <select
                    value={quote.priceMode}
                    onChange={(e) =>
                      updateQuoteCommercial((p) => ({
                        ...p,
                        priceMode: e.target.value as PriceQuotePriceMode,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
                  >
                    {PRICE_MODE_OPTIONS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Cuentas personales obligatorias que cotizan */}
              <div
                className={`p-2.5 rounded-xs border space-y-2 ${
                  selectedPersonalCollaborators.length === 0
                    ? 'bg-amber-50/60 border-amber-400'
                    : 'bg-[#FAF8F5] border-[#DCD4C9]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="text-[10px] font-black uppercase tracking-wider text-[#18231C]">
                    Cuentas personales que cotizan <span className="text-red-600">*</span>
                  </label>
                  <span className="text-[10px] text-[#6F6860]">
                    {selectedPersonalCollaborators.length > 0
                      ? `${selectedPersonalCollaborators.length} seleccionada${selectedPersonalCollaborators.length === 1 ? '' : 's'}`
                      : 'Obligatorio · Sin cuentas de sucursal'}
                  </span>
                </div>

                {selectedPersonalCollaborators.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {selectedPersonalCollaborators.map((person) => (
                      <span
                        key={person}
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-xs bg-[#18231C] text-[#FDB813] text-[11px] font-bold uppercase"
                      >
                        <span>{person}</span>
                        <button
                          type="button"
                          onClick={() => handleRemovePersonalCollaborator(person)}
                          className="text-white/80 hover:text-white cursor-pointer"
                          title={`Quitar a ${person}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <select
                  aria-label="Agregar cuenta personal que cotiza"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) handleAddPersonalCollaborator(e.target.value);
                  }}
                  className="w-full px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C] cursor-pointer"
                >
                  <option value="">
                    {selectedPersonalCollaborators.length === 0
                      ? '+ Seleccionar cuenta personal que cotiza...'
                      : '+ Agregar otra cuenta personal...'}
                  </option>
                  {personalSellerOptions
                    .filter(
                      (opt) =>
                        !selectedPersonalCollaborators.some(
                          (sel) => sel.toLowerCase() === opt.toLowerCase()
                        )
                    )
                    .map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                </select>

                {!quoteAttributionCheck.valid && (
                  <p className="text-[10px] font-bold text-amber-900">
                    {quoteAttributionCheck.error}
                  </p>
                )}
              </div>

              {/* Accesos rápidos de tarifa desde Automático y Precio Lista */}
              <div className="flex flex-wrap items-center gap-1">
                {QUICK_TARIFF_PRESETS.map((preset) => {
                  const isActive = quote.priceMode === preset.value;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() =>
                        updateQuoteCommercial((p) => ({
                          ...p,
                          priceMode: preset.value,
                        }))
                      }
                      className={`px-2 py-1 rounded-xs text-[10px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                          : 'bg-[#FAF8F5] text-[#4A453F] border-[#DCD4C9] hover:bg-[#ECE5DC] hover:text-[#18231C]'
                      }`}
                    >
                      {preset.shortLabel}
                    </button>
                  );
                })}
              </div>

              {(quote.priceMode === 'empresa_mas_pct' ||
                quote.priceMode === 'lista_menos_pct' ||
                quote.priceMode === 'auto_menos_pct') && (
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    {quote.priceMode === 'lista_menos_pct'
                      ? 'Descuento sobre Precio Lista (%)'
                      : quote.priceMode === 'auto_menos_pct'
                        ? 'Descuento sobre Automático (%)'
                        : 'Porcentaje sobre EMP S/IVA (%)'}
                  </label>
                  <input
                    type="number"
                    value={quote.customPricePct ?? 10}
                    onChange={(e) =>
                      updateQuoteCommercial((p) => ({ ...p, customPricePct: Number(e.target.value) }))
                    }
                    className="w-32 px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs text-xs font-mono font-bold"
                  />
                </div>
              )}

              <div className="p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[11px] text-[#4A453F]">
                <span className="font-extrabold text-[#18231C] uppercase block text-[10px]">Regla Activa:</span>
                <span>{activeScaleBadge}</span>
              </div>
            </div>

            {/* Datos de la Empresa / Cliente */}
            <div
              style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
              className="lg:col-span-7 p-4 rounded-xs border space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCD4C9] pb-2">
                <span className="text-xs font-black uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-[#B9522F]" />
                  Datos del Cliente / Empresa
                </span>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowClientPicker((v) => !v)}
                    className="px-2.5 py-1 bg-[#18231C] text-[#FDB813] rounded-xs text-[10px] font-bold uppercase tracking-wider cursor-pointer flex items-center gap-1"
                  >
                    <Search className="w-3 h-3" />
                    Buscar en Contactos de Gestión ({contacts.filter((c) => c.category === 'cliente').length})
                  </button>
                  {showClientPicker && (
                    <div className="absolute right-0 mt-1 w-80 bg-white border-2 border-[#18231C] rounded-xs shadow-xl z-30 p-2 space-y-2">
                      <input
                        type="text"
                        value={clientSearch}
                        onChange={(e) => setClientSearch(e.target.value)}
                        placeholder="Filtrar empresa, CUIT o nombre..."
                        autoFocus
                        className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs"
                      />
                      <div className="max-h-56 overflow-y-auto divide-y divide-[#DCD4C9]">
                        {companyContacts.length === 0 ? (
                          <p className="p-2 text-[11px] text-[#6F6860]">Sin coincidencias.</p>
                        ) : (
                          companyContacts.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => handleSelectClientContact(c)}
                              className="w-full text-left p-2 hover:bg-amber-50 cursor-pointer"
                            >
                              <div className="text-xs font-bold text-[#18231C]">{c.companyOrOrg || c.name}</div>
                              <div className="text-[10px] text-[#6F6860] font-mono">
                                {c.cuitOrDni ? `CUIT ${c.cuitOrDni} · ` : ''}
                                {c.phone || c.email || 'Sin tel/email'}
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Empresa / Razón Social (Sincronizada con Contactos y Gestión)
                  </label>
                  <CompanyDirectorySelector
                    value={quote.companyName}
                    onChange={(nextName) =>
                      setQuote((p) => ({
                        ...p,
                        companyName: nextName,
                        companyContactId:
                          normalizeCompanyKey(nextName) === normalizeCompanyKey(p.companyName)
                            ? p.companyContactId
                            : undefined,
                      }))
                    }
                    onSelectCompany={handleSelectDirectoryCompany}
                    prefill={{
                      buyerName: quote.buyerName,
                      activity: quote.companyActivity,
                      cuit: quote.companyCuit,
                      address: quote.companyAddress,
                      phone: quote.companyPhone,
                      email: quote.companyEmail,
                      branch: quote.branch || resolvedSessionBranch,
                    }}
                    actorName={resolveActorDisplayName(userSession, activeOperator, employees)}
                    branchOptions={availableBranchNames}
                    placeholder="Buscar empresa existente o crear en Contactos..."
                    onCreatedNotice={notify}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">CUIT</label>
                  <input
                    type="text"
                    value={quote.companyCuit || ''}
                    onChange={(e) => setQuote((p) => ({ ...p, companyCuit: e.target.value }))}
                    placeholder="30-XXXXXXXX-X"
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-mono text-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Actividad</label>
                  <input
                    type="text"
                    value={quote.companyActivity || ''}
                    onChange={(e) => setQuote((p) => ({ ...p, companyActivity: e.target.value }))}
                    placeholder="Bodega / Logística / Agro..."
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Domicilio</label>
                  <input
                    type="text"
                    value={quote.companyAddress || ''}
                    onChange={(e) => setQuote((p) => ({ ...p, companyAddress: e.target.value }))}
                    placeholder="Dirección completa y localidad"
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Encargado Compras</label>
                  <input
                    type="text"
                    value={quote.buyerName || ''}
                    onChange={(e) => setQuote((p) => ({ ...p, buyerName: e.target.value }))}
                    placeholder="Nombre de contacto"
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Teléfono</label>
                  <input
                    type="text"
                    value={quote.companyPhone || ''}
                    onChange={(e) => setQuote((p) => ({ ...p, companyPhone: e.target.value }))}
                    placeholder="261..."
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-mono text-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">E-Mail</label>
                  <input
                    type="email"
                    value={quote.companyEmail || ''}
                    onChange={(e) => setQuote((p) => ({ ...p, companyEmail: e.target.value }))}
                    placeholder="compras@empresa.com"
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
                  />
                </div>
              </div>
              {matchedCompanyLogoSpec && (
                <div className="p-2.5 bg-amber-50/70 border border-amber-300 rounded-xs flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-2 min-w-0">
                    <Palette className="w-4 h-4 text-[#B9522F] shrink-0" />
                    <div className="min-w-0">
                      <span className="font-black uppercase text-[#18231C] mr-1.5">
                        Ficha de Logo registrada:
                      </span>
                      <span className="text-[#4A453F]">
                        {[
                          matchedCompanyLogoSpec.technique,
                          matchedCompanyLogoSpec.dimensions && `Tamaño: ${matchedCompanyLogoSpec.dimensions}`,
                          matchedCompanyLogoSpec.material && `Material: ${matchedCompanyLogoSpec.material}`,
                          matchedCompanyLogoSpec.colors && `Colores: ${matchedCompanyLogoSpec.colors}`,
                          matchedCompanyLogoSpec.estimatedUnitCost
                            ? `Ref. Logo: ${formatArs(matchedCompanyLogoSpec.estimatedUnitCost)}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Especificación cargada'}
                      </span>
                    </div>
                  </div>
                  {matchedCompanyLogoSpec.pdfUrl && (
                    <a
                      href={matchedCompanyLogoSpec.pdfUrl}
                      target="_blank"
                      rel="noreferrer"
                      download={matchedCompanyLogoSpec.pdfName || 'logo_empresa.pdf'}
                      className="px-2 py-1 bg-[#18231C] text-[#FDB813] rounded-xs text-[10px] font-bold uppercase inline-flex items-center gap-1 shrink-0"
                    >
                      <FileText className="w-3 h-3" />
                      Ver PDF Logo
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Add Item Bar */}
          <div
            style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
            className="p-4 rounded-xs border space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[260px]">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-[#6F6860]" />
                <input
                  type="text"
                  value={itemSearch}
                  onChange={(e) => setItemSearch(e.target.value)}
                  placeholder="Agregar artículo por código o nombre (busca en Listas de Precios y Catálogo)..."
                  className="w-full pl-9 pr-3 py-2 bg-[#FAF8F5] border-2 border-[#DCD4C9] focus:border-[#18231C] rounded-xs text-xs font-semibold text-[#18231C] outline-none"
                />
                {unifiedSearchResults.length > 0 && (
                  <div className="absolute left-0 right-0 mt-1 bg-white border-2 border-[#18231C] rounded-xs shadow-xl z-30 max-h-72 overflow-y-auto divide-y divide-[#DCD4C9]">
                    {unifiedSearchResults.map((entry) => (
                      <button
                        key={entry.key}
                        type="button"
                        onClick={() => handleAddLineFromSearch(entry)}
                        className="w-full px-3 py-2.5 text-left hover:bg-amber-50 flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-black text-xs text-[#B9522F]">{entry.code}</span>
                            <span className="text-xs font-bold text-[#18231C] truncate">{entry.name}</span>
                            <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase border border-[#DCD4C9] bg-[#FAF8F5] rounded-xs text-[#6F6860]">
                              {entry.sector}
                            </span>
                          </div>
                        </div>
                        <div className="text-right shrink-0 font-mono text-[11px] tabular-nums">
                          <span className="font-bold text-[#18231C]">Precio Lista: {formatArs(entry.baseLista)}</span>
                          <span className="text-[#6F6860] ml-2">Emp s/IVA: {formatArs(entry.baseEmpSinIva)}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddBlankCustomLine}
                  className="px-3 py-2 bg-[#18231C] text-[#FDB813] rounded-xs text-xs font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Renglón Manual
                </button>
              </div>
            </div>

            {/* Line Items Table */}
            {calculatedQuote.items.length === 0 ? (
              <div className="p-8 bg-[#FAF8F5] border border-dashed border-[#DCD4C9] rounded-xs text-center space-y-2">
                <p className="text-sm font-bold text-[#18231C]">El presupuesto está vacío</p>
                <p className="text-xs text-[#6F6860]">
                  Buscá prendas arriba para agregarlas con su curva de talles y cálculo automático por volumen.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto border border-[#DCD4C9] rounded-xs">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#18231C] text-[#F5F2EC] uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="py-2.5 px-2.5">Código</th>
                      <th className="py-2.5 px-2.5">Descripción / Rubro</th>
                      <th className="py-2.5 px-2.5">Color</th>
                      <th className="py-2.5 px-2.5 text-center">Curva de Talles</th>
                      <th className="py-2.5 px-2.5 text-right">Cant.</th>
                      <th className="py-2.5 px-2.5 text-right">Precio Unit. s/IVA</th>
                      <th className="py-2.5 px-2.5 text-right">Logo Unit.</th>
                      <th className="py-2.5 px-2.5 text-right">Total Renglón</th>
                      <th className="py-2.5 px-2.5 text-center">Quitar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCD4C9]">
                    {calculatedQuote.items.map((line) => {
                      const isExpanded = expandedMatrixLineId === line.id;
                      const matrixMeta =
                        line.sizeMatrixType !== 'none' ? quoteSizeMatrices[line.sizeMatrixType] : null;
                      const matrixSizesToRender = matrixMeta
                        ? [
                            ...matrixMeta.sizes,
                            ...Object.keys(line.sizes || {}).filter(
                              (k) =>
                                Number(line.sizes?.[k] || 0) > 0 &&
                                !matrixMeta.sizes.some((s) => s.toUpperCase() === k.toUpperCase())
                            ),
                          ]
                        : [];
                      const activeSizesList = Object.entries(line.sizes || {}).filter(([, c]) => Number(c) > 0);
                      const colorOptions = buildSyncedColorOptionsForLine(line.code, line.name, products);
                      const productColorOpts = colorOptions.filter((o) => o.isProductColor);
                      const globalColorOpts = colorOptions.filter((o) => !o.isProductColor);
                      const normalizedSelectedColor = formatQuoteColorText(line.color);
                      const hasCustomValue =
                        Boolean(normalizedSelectedColor) &&
                        !colorOptions.some(
                          (o) => o.value.toLowerCase() === normalizedSelectedColor.toLowerCase()
                        );
                      return (
                        <React.Fragment key={line.id}>
                          <tr className="hover:bg-[#FAF8F5]">
                            <td className="py-2 px-2.5 font-mono font-bold text-[#B9522F]">
                              <input
                                type="text"
                                value={line.code}
                                onChange={(e) => patchLine(line.id, { code: e.target.value })}
                                className="w-20 px-1.5 py-1 bg-transparent border border-transparent focus:border-[#DCD4C9] focus:bg-white rounded-xs font-mono font-bold uppercase"
                              />
                            </td>
                            <td className="py-2 px-2.5 min-w-[200px]">
                              <input
                                type="text"
                                value={line.name}
                                onChange={(e) => patchLine(line.id, { name: e.target.value })}
                                className="w-full px-1.5 py-1 bg-transparent border border-transparent focus:border-[#DCD4C9] focus:bg-white rounded-xs font-bold text-[#18231C]"
                              />
                              <span className="text-[10px] text-[#6F6860] px-1.5 block">{line.sector}</span>
                            </td>
                            <td className="py-2 px-2.5 min-w-[165px]">
                              <select
                                aria-label={`Color para ${line.name || line.code || 'artículo'}`}
                                value={normalizedSelectedColor}
                                onChange={(e) => patchLine(line.id, { color: e.target.value })}
                                className="w-full px-2 py-1.5 bg-white border border-[#DCD4C9] focus:border-[#B9522F] rounded-xs text-[11px] font-bold text-[#18231C] outline-none cursor-pointer"
                              >
                                <option value="">Sin especificar</option>
                                {hasCustomValue && (
                                  <option value={normalizedSelectedColor}>{normalizedSelectedColor}</option>
                                )}
                                {productColorOpts.length > 0 && (
                                  <optgroup label="Colores de este artículo">
                                    {productColorOpts.map((opt) => (
                                      <option key={`prod-${opt.value}`} value={opt.value}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                                <optgroup label="Colores sincronizados del sistema">
                                  {globalColorOpts.map((opt) => (
                                    <option key={`glob-${opt.value}`} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </optgroup>
                              </select>
                            </td>
                            <td className="py-2 px-2.5 text-center">
                              <div className="flex flex-col items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setExpandedMatrixLineId(isExpanded ? null : line.id)}
                                  className={`px-2 py-1 rounded-xs border text-[10px] font-bold uppercase inline-flex items-center gap-1 cursor-pointer ${
                                    activeSizesList.length > 0
                                      ? 'bg-amber-50 border-amber-300 text-amber-950'
                                      : 'bg-[#FAF8F5] border-[#DCD4C9] text-[#18231C]'
                                  }`}
                                >
                                  <Layers className="w-3 h-3" />
                                  <span>
                                    {activeSizesList.length > 0
                                      ? `${activeSizesList.length} talles`
                                      : 'Talles'}
                                  </span>
                                  {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                </button>
                                {activeSizesList.length > 0 && (
                                  <span className="text-[10px] font-mono text-[#6F6860] max-w-[170px] truncate">
                                    {activeSizesList.map(([s, c]) => `${s}:${c}`).join(' ')}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2 px-2.5 text-right">
                              {activeSizesList.length > 0 && line.sizeMatrixType !== 'none' ? (
                                <span className="font-mono font-black text-sm text-[#18231C] tabular-nums">
                                  {line.quantity}
                                </span>
                              ) : (
                                <input
                                  type="number"
                                  min={0}
                                  value={line.quantity}
                                  onChange={(e) =>
                                    patchLine(line.id, { quantity: Math.max(0, Number(e.target.value)) })
                                  }
                                  className="w-16 px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs text-right font-mono font-bold tabular-nums"
                                />
                              )}
                            </td>
                            <td className="py-2 px-2.5 text-right">
                              {quote.priceMode === 'manual' || isManualQuoteLine(line) ? (
                                <div className="inline-flex flex-col items-end gap-0.5">
                                  <input
                                    type="number"
                                    min={0}
                                    step="any"
                                    data-testid="quote-manual-price-input"
                                    aria-label={`Precio unitario s/IVA para ${line.name || line.code || 'artículo'}`}
                                    placeholder="0"
                                    value={
                                      (line.manualUnitPrice ?? line.unitPrice) === 0
                                        ? ''
                                        : (line.manualUnitPrice ?? line.unitPrice)
                                    }
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      const parsed =
                                        raw === '' ? 0 : Math.max(0, Number(raw) || 0);
                                      patchLine(line.id, {
                                        manualUnitPrice: parsed,
                                        unitPrice: parsed,
                                      });
                                    }}
                                    className="w-28 px-2 py-1 bg-white border border-amber-400 focus:border-[#18231C] rounded-xs text-right font-mono font-bold tabular-nums outline-none"
                                  />
                                  {quote.priceMode !== 'manual' && (
                                    <span className="text-[9px] font-bold uppercase tracking-wider text-amber-800">
                                      Manual s/IVA
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="font-mono font-bold text-[#18231C] tabular-nums">
                                  {formatArs(line.unitPrice)}
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-2.5 text-right">
                              <input
                                type="number"
                                min={0}
                                value={line.logoUnitCost}
                                onChange={(e) =>
                                  patchLine(line.id, { logoUnitCost: Math.max(0, Number(e.target.value)) })
                                }
                                className="w-20 px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs text-right font-mono font-bold text-[#6F6860] tabular-nums"
                              />
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono font-black text-[#18231C] tabular-nums">
                              {formatArs(line.totalLine)}
                            </td>
                            <td className="py-2 px-2.5 text-center">
                              <button
                                type="button"
                                onClick={() => removeLine(line.id)}
                                className="p-1 text-red-600 hover:text-red-800 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>

                          {/* Expanded 3-Matrix Size Grid */}
                          {isExpanded && (
                            <tr className="bg-[#FAF8F5]">
                              <td colSpan={9} className="p-3 border-b border-[#DCD4C9]">
                                <div className="bg-white border border-[#DCD4C9] rounded-xs p-3 space-y-2.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#18231C]">
                                      Matriz de Talles · {line.name}
                                    </span>
                                    <div className="flex items-center gap-2">
                                      <select
                                        value={line.sizeMatrixType}
                                        onChange={(e) =>
                                          patchLine(line.id, {
                                            sizeMatrixType: e.target.value as QuoteSizeMatrixType,
                                            sizes: {},
                                          })
                                        }
                                        className="px-2 py-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[11px] font-bold"
                                      >
                                        <option value="letters">{quoteSizeMatrices.letters.shortLabel}</option>
                                        <option value="pants">{quoteSizeMatrices.pants.shortLabel}</option>
                                        <option value="kids">{quoteSizeMatrices.kids.shortLabel}</option>
                                        <option value="footwear">{quoteSizeMatrices.footwear.shortLabel}</option>
                                        <option value="gloves">{quoteSizeMatrices.gloves.shortLabel}</option>
                                        <option value="none">Sin desglose (Cantidad directa)</option>
                                      </select>
                                      <button
                                        type="button"
                                        onClick={() => setExpandedMatrixLineId(null)}
                                        className="px-2.5 py-1 bg-[#18231C] text-white rounded-xs text-[10px] font-bold uppercase cursor-pointer"
                                      >
                                        Listo
                                      </button>
                                    </div>
                                  </div>

                                  {matrixMeta ? (
                                    <div className="grid grid-cols-4 sm:grid-cols-8 lg:grid-cols-11 gap-1.5">
                                      {matrixSizesToRender.map((sz) => {
                                        const val = line.sizes?.[sz] || 0;
                                        return (
                                          <div key={sz} className="border border-[#DCD4C9] rounded-xs p-1 bg-[#FAF8F5] text-center">
                                            <span className="block text-[10px] font-black text-[#18231C]">{sz}</span>
                                            <input
                                              type="number"
                                              min={0}
                                              value={val || ''}
                                              placeholder="0"
                                              onChange={(e) =>
                                                patchLineSize(line.id, sz, Math.max(0, Number(e.target.value)))
                                              }
                                              className="w-full mt-0.5 px-1 py-0.5 bg-white border border-[#DCD4C9] rounded-xs text-center font-mono text-xs font-bold tabular-nums"
                                            />
                                          </div>
                                        );
                                      })}
                                    </div>
                                  ) : (
                                    <p className="text-[11px] text-[#6F6860]">
                                      Sin desglose de talles: ingresá la cantidad total directamente en la columna Cant.
                                    </p>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Totals, Commercial Agreement (Internal Control) & Conditions */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div
              style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
              className="lg:col-span-7 p-4 rounded-xs border space-y-3"
            >
              {(() => {
                const selectedPayMethod = normalizeExpectedPaymentMethod(quote.expectedPaymentMethod);
                const selectedPayOpt = getExpectedPaymentOption(selectedPayMethod);
                const livePayEval = evaluatePaymentCommercialImpact({
                  method: selectedPayMethod,
                  priceMode: quote.priceMode,
                  notes: quote.expectedPaymentNotes,
                });
                return (
                  <div
                    data-testid="quote-expected-payment-card"
                    className={`p-3 border rounded-xs space-y-2.5 ${selectedPayOpt.panelClass}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="quote-expected-payment-select"
                        className="text-xs font-black uppercase tracking-wider flex items-center gap-1.5"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        Medio de Pago Previsto por la Empresa (Análisis Comercial)
                      </label>
                      <span className="text-[10px] font-bold uppercase opacity-80">
                        Sincronizado con Gestión · Uso interno
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label
                          htmlFor="quote-expected-payment-select"
                          className="block text-[10px] font-bold uppercase tracking-wider opacity-80 mb-1"
                        >
                          ¿Cómo tiene pensado pagar?
                        </label>
                        <select
                          id="quote-expected-payment-select"
                          value={selectedPayMethod}
                          onChange={(e) =>
                            updateQuoteCommercial((p) => ({
                              ...p,
                              expectedPaymentMethod: e.target.value as QuoteExpectedPaymentMethod,
                            }))
                          }
                          className="w-full px-2.5 py-2 bg-white border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C] outline-none focus:border-[#18231C]"
                        >
                          {EXPECTED_PAYMENT_METHOD_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="quote-expected-payment-notes"
                          className="block text-[10px] font-bold uppercase tracking-wider opacity-80 mb-1"
                        >
                          Detalle / Plazo / Cuotas (opcional)
                        </label>
                        <input
                          id="quote-expected-payment-notes"
                          type="text"
                          value={quote.expectedPaymentNotes || ''}
                          onChange={(e) =>
                            updateQuoteCommercial((p) => ({
                              ...p,
                              expectedPaymentNotes: e.target.value,
                            }))
                          }
                          placeholder="Ej: 50% transferencia + cheque a 30 días, 3 cuotas, etc."
                          className="w-full px-2.5 py-2 bg-white border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] outline-none focus:border-[#18231C]"
                        />
                      </div>
                    </div>

                    <div className="p-2 bg-white/80 border border-current/15 rounded-xs text-[11px] leading-snug">
                      <span className="font-black uppercase text-[10px] block">
                        {livePayEval.headline}
                      </span>
                      <span className="opacity-90">{livePayEval.message}</span>
                    </div>
                  </div>
                );
              })()}

              <div className="p-3 bg-amber-50/60 border border-amber-300 rounded-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-black uppercase tracking-wider text-[#B9522F] flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Acuerdo Comercial / Notas para Control (Admin y Encargados)
                  </label>
                  <span className="text-[10px] font-bold uppercase text-[#6F6860]">
                    Uso interno · NO se imprime en la hoja del cliente
                  </span>
                </div>
                <textarea
                  rows={2}
                  value={quote.commercialAgreement || ''}
                  onChange={(e) =>
                    updateQuoteCommercial((p) => ({ ...p, commercialAgreement: e.target.value }))
                  }
                  placeholder="Detallá el acuerdo pactado con el cliente: descuentos especiales, forma de pago (cheques, plazo, contado), cuenta corriente, entrega parcial, bordado bonificado, etc."
                  className="w-full p-2.5 bg-white border border-amber-300 rounded-xs text-xs text-[#18231C] leading-relaxed"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-black uppercase tracking-wider text-[#18231C]">
                  Observaciones y Condiciones del Presupuesto (se imprimen para el cliente)
                </label>
                <textarea
                  rows={4}
                  value={quote.conditionsText}
                  onChange={(e) =>
                    updateQuoteCommercial((p) => ({ ...p, conditionsText: e.target.value }))
                  }
                  className="w-full p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] leading-relaxed"
                />
              </div>
            </div>

            <div
              style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
              className="lg:col-span-5 p-4 rounded-xs border space-y-3"
            >
              {(() => {
                const finIva = resolveQuoteIvaSummary(calculatedQuote);
                return (
                  <>
                    <div className="flex items-center justify-between border-b border-[#DCD4C9] pb-2 gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-black uppercase tracking-wider text-[#18231C]">Resumen Financiero</span>
                        <span
                          title={finIva.detailLabel}
                          className={`px-2 py-0.5 border rounded-xs text-[10px] font-black uppercase tracking-wider ${finIva.badgeClass}`}
                        >
                          {finIva.shortLabel}
                        </span>
                      </div>
                      <span className="font-mono font-black text-xs text-[#B9522F] tabular-nums">
                        TOTAL UNIDADES: {calculatedQuote.totalUnits}
                      </span>
                    </div>

                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[#6F6860] font-semibold">Sub-Total Neto</span>
                        <span className="font-mono font-bold text-[#18231C] tabular-nums">
                          {formatArs(calculatedQuote.subtotal)}
                        </span>
                      </div>

                      <div
                        className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xs border ${
                          finIva.hasIva
                            ? 'bg-emerald-50/70 border-emerald-300'
                            : 'bg-red-50/70 border-red-300'
                        }`}
                      >
                        <label className="inline-flex items-center gap-2 font-bold cursor-pointer text-[#18231C]">
                          <input
                            type="checkbox"
                            checked={quote.applyIva}
                            onChange={(e) =>
                              updateQuoteCommercial((p) => ({ ...p, applyIva: e.target.checked }))
                            }
                            className="accent-[#18231C] w-4 h-4 cursor-pointer"
                          />
                          <span>
                            Discriminar IVA ({Math.round((quote.ivaRate || 0.21) * 100)}%)
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded-xs text-[9px] font-black uppercase ${
                              finIva.hasIva
                                ? 'bg-emerald-700 text-white'
                                : 'bg-red-700 text-white'
                            }`}
                          >
                            {finIva.hasIva ? 'Incluido' : 'No incluido'}
                          </span>
                        </label>
                        <span className="font-mono font-black text-[#18231C] tabular-nums">
                          {formatArs(calculatedQuote.ivaAmount)}
                        </span>
                      </div>

                      {finIva.possibleDoubleIvaWarning && (
                        <div className="text-[10px] font-semibold text-amber-900 bg-amber-50 border border-amber-300 rounded-xs px-2.5 py-1.5">
                          Atención: estás usando tarifa de <strong>Precio Lista</strong> con <strong>IVA sumado aparte</strong>. Verificá si corresponde destildar IVA o usar "Precio Lista - IVA".
                        </div>
                      )}

                      <div className="pt-2 border-t-2 border-[#18231C] flex items-center justify-between">
                        <div>
                          <span className="text-sm font-black uppercase text-[#18231C] block">TOTAL PRESUPUESTO</span>
                          <span className={`text-[10px] font-bold uppercase ${finIva.hasIva ? 'text-emerald-800' : 'text-red-700'}`}>
                            {finIva.hasIva ? `Incluye IVA (${finIva.ivaPct}%)` : 'Importe SIN IVA'}
                          </span>
                        </div>
                        <span className="text-xl font-mono font-black text-[#18231C] tabular-nums">
                          {formatArs(calculatedQuote.total)}
                        </span>
                      </div>

                      <div className="pt-2 border-t border-[#DCD4C9] grid grid-cols-2 gap-2">
                        <div className="p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                          <div className="flex items-center justify-between text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                            <span>Adelanto (%)</span>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={Math.round((quote.advancePct ?? 0.5) * 100)}
                              onChange={(e) =>
                                updateQuoteCommercial((p) => ({
                                  ...p,
                                  advancePct: Math.max(0, Math.min(100, Number(e.target.value))) / 100,
                                }))
                              }
                              className="w-12 px-1 py-0.5 bg-white border border-[#DCD4C9] rounded-xs text-right font-mono text-[10px]"
                            />
                          </div>
                          <span className="font-mono font-black text-sm text-emerald-700 tabular-nums">
                            {formatArs(calculatedQuote.advanceAmount)}
                          </span>
                        </div>
                        <div className="p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs">
                          <span className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                            Saldo contra Entrega
                          </span>
                          <span className="font-mono font-black text-sm text-[#B9522F] tabular-nums">
                            {formatArs(calculatedQuote.balanceAmount)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Printable Official Quotation Modal — Exact Excel Landscape Sheet + Direct CRM Upload */}
      {showPrintModal && isActivePrintQuoteApproved && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-start justify-center p-3 sm:p-5 overflow-y-auto">
          <style>{`
            @media print {
              @page { size: A4 landscape; margin: 5mm; }
              body * { visibility: hidden !important; }
              #pampero-excel-quote-sheet, #pampero-excel-quote-sheet * {
                visibility: visible !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              #pampero-excel-quote-sheet {
                position: fixed !important;
                left: 0 !important;
                top: 0 !important;
                width: 100% !important;
                max-width: none !important;
                margin: 0 !important;
                box-shadow: none !important;
              }
            }
          `}</style>
          <div className="bg-white max-w-[1260px] w-full rounded-xs shadow-2xl overflow-hidden my-4">
            {/* Modal Action Bar (hidden when printing) */}
            <div className="p-3.5 bg-[#18231C] text-white space-y-2.5 print:hidden">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-black uppercase tracking-wider text-[#FDB813] block">
                    Planilla Oficial de Presupuesto #{activePrintQuote.quoteNumber} (Formato Excel A4 Apaisado)
                  </span>
                  <span className="text-[11px] text-[#DCD4C9]">
                    Aprobada{activePrintQuote.approvedBy ? ` por ${activePrintQuote.approvedBy}` : ''}. Al imprimir podés subir el PDF directamente a la ficha de Gestión Empresas.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={closePrintModal}
                  className="p-1.5 text-neutral-300 hover:text-white cursor-pointer"
                  title="Cerrar"
                  aria-label="Cerrar vista previa de impresión"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Direct Gestión Ficha Picker + Print/PDF actions */}
              <div className="pt-2 border-t border-white/15 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-[#DCD4C9] whitespace-nowrap">
                    Subir a Ficha de Gestión:
                  </label>
                  <select
                    value={selectedTargetCrmOrderId}
                    onChange={(e) => setSelectedTargetCrmOrderId(e.target.value)}
                    className="flex-1 min-w-[220px] max-w-md px-2.5 py-1.5 bg-[#24352A] border border-white/20 rounded-xs text-xs font-bold text-white outline-none cursor-pointer"
                  >
                    <option value="NEW">
                      + Crear nueva ficha en Gestión Empresas ({activePrintQuote.companyName || 'Empresa'})
                    </option>
                    {sortedCrmOrderOptions.map((ord) => (
                      <option key={ord.id} value={ord.id}>
                        Adjuntar a ficha existente: {ord.clientName} ({ord.orderNumber || ord.id.slice(-6)}) · {ord.date}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDownloadExcelPdf(activePrintQuote)}
                    className="px-3 py-1.5 bg-white/10 hover:bg-white/20 border border-white/20 text-white rounded-xs text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Descargar PDF
                  </button>
                  <button
                    type="button"
                    disabled={sendingToCrm}
                    onClick={() => uploadQuotePdfToCRM(selectedTargetCrmOrderId, false, activePrintQuote)}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xs text-xs font-black uppercase flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <UploadCloud className="w-3.5 h-3.5" />
                    {sendingToCrm ? 'Subiendo...' : 'Solo Subir a Ficha'}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3 py-1.5 bg-white text-[#18231C] hover:bg-neutral-100 rounded-xs text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Solo Imprimir
                  </button>
                  <button
                    type="button"
                    disabled={sendingToCrm}
                    onClick={() => uploadQuotePdfToCRM(selectedTargetCrmOrderId, true, activePrintQuote)}
                    className="px-3.5 py-1.5 bg-[#FDB813] hover:brightness-105 text-[#18231C] rounded-xs text-xs font-black uppercase flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    {sendingToCrm ? 'Subiendo...' : 'Imprimir y Subir a Ficha'}
                  </button>
                </div>
              </div>
            </div>

            {/* EXACT EXCEL QUOTATION SHEET */}
            <div className="p-3 sm:p-4 bg-[#E5E5E5] overflow-x-auto print:p-0 print:bg-white">
              {(() => {
                const populatedQuoteItems = getPopulatedQuoteItems(activePrintQuote.items);
                const spineChars = buildVerticalSpineChars(
                  activePrintQuote.quoteNumber,
                  activePrintQuote.companyName,
                  26
                );
                const spineFontClass =
                  spineChars.length <= 12
                    ? 'text-[15px] leading-[1.35]'
                    : spineChars.length <= 18
                      ? 'text-[13px] leading-[1.2]'
                      : 'text-[11px] leading-[1.1]';
                const branchCompact = activePrintQuote.branch
                  ? formatCompactBranchLabel(activePrintQuote.branch, '')
                  : '';
                const displayMaker = formatQuoteHeaderMaker(
                  activePrintQuote.createdBySeller,
                  branchCompact
                );
                const resolvedConditions = resolveQuoteConditionsText(
                  activePrintQuote.conditionsText,
                  DEFAULT_QUOTE_CONDITIONS,
                  activePrintQuote.validityText
                );
                const ivaPct = Math.round((activePrintQuote.ivaRate ?? 0.21) * 1000) / 10;
                const ivaLabel =
                  activePrintQuote.applyIva && ivaPct !== 21 ? `IVA (${ivaPct}%)` : 'IVA';
                const previewContentW = 274.5;
                const previewColsLayout = computeAutoQuotePdfColWidths({
                  items: populatedQuoteItems,
                  contentW: previewContentW,
                  sizeColCount: excelSizeGrid.colCount,
                });
                const colPct = (mm: number) => `${((mm / previewContentW) * 100).toFixed(3)}%`;

                return (
                  <div
                    id="pampero-excel-quote-sheet"
                    className="bg-white text-[#111111] min-w-[1090px] mx-auto p-3 flex items-stretch gap-[7px]"
                    style={{ fontFamily: 'Arial, Helvetica, sans-serif' }}
                  >
                    {/* Main Sheet Content (identical geometry to Google Sheets & PDF) */}
                    <div className="flex-1 space-y-2.5">
                      {/* Top Header Row: Company Details | Official Pampero Banner | Exact 4-Row Meta Table */}
                      <div className="grid grid-cols-12 items-stretch gap-2">
                        <div className="col-span-4 flex flex-col justify-between leading-[1.35] text-[10.5px] text-[#505050] py-0.5">
                          <div className="font-bold text-[13px] tracking-wide text-[#111111]">
                            {quoteSheetHeader.companyTitle}
                          </div>
                          <div>{quoteSheetHeader.addressesLine}</div>
                          <div>{quoteSheetHeader.phonesLine}</div>
                          <div>{quoteSheetHeader.emailLine}</div>
                        </div>

                        <div className="col-span-4 flex items-center justify-center">
                          <img
                            src="/pampero-quote-banner.png"
                            alt="Pampero Gran Mendoza"
                            className="h-[76px] w-auto object-contain block select-none"
                          />
                        </div>

                        <div className="col-span-4 flex justify-end">
                          <table className="w-full max-w-[315px] border-collapse text-[10.5px]">
                            <tbody>
                              <tr>
                                <td className="bg-[#181818] text-white font-bold px-2 py-0.5 border border-white text-center w-[36%] whitespace-nowrap">
                                  PRESUPUESTO N°
                                </td>
                                <td className="bg-white text-[#111111] font-bold px-2 py-0.5 border border-[#C8C8C8] text-center">
                                  {formatCompactQuoteNumber(activePrintQuote.quoteNumber)}
                                </td>
                              </tr>
                              <tr>
                                <td className="bg-[#181818] text-white font-bold px-2 py-0.5 border border-white text-center">
                                  FECHA:
                                </td>
                                <td className="bg-white text-[#111111] font-bold px-2 py-0.5 border border-[#C8C8C8] text-center">
                                  {formatQuoteDateShort(activePrintQuote.dateIso)}
                                </td>
                              </tr>
                              <tr>
                                <td className="bg-[#181818] text-white font-bold px-2 py-0.5 border border-white text-center">
                                  HECHO POR:
                                </td>
                                <td className="bg-white text-[#111111] font-bold px-2 py-0.5 border border-[#C8C8C8] text-center uppercase">
                                  {displayMaker}
                                </td>
                              </tr>
                              <tr>
                                <td className="bg-[#181818] text-white font-bold px-2 py-0.5 border border-white text-center">
                                  VIGENCIA:
                                </td>
                                <td className="bg-white text-[#111111] font-bold px-2 py-0.5 border border-[#C8C8C8] text-center">
                                  {activePrintQuote.validityText || '15 días'}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>

                      {/* Client Box (clean white interior, left & right rows 1-3 horizontally aligned) */}
                      <div className="border border-[#CACACA] bg-white px-2.5 py-2 grid grid-cols-12 gap-5 text-[10px]">
                        <div className="col-span-7 space-y-1">
                          <div className="flex items-end gap-1.5 h-[16px]">
                            <span className="font-bold w-[68px] shrink-0">EMPRESA:</span>
                            <span className="flex-1 border-b border-[#C5D4E6] pb-0.5 font-bold text-center min-h-[15px]">
                              {activePrintQuote.companyName}
                            </span>
                          </div>
                          <div className="flex items-end gap-1.5 h-[16px]">
                            <span className="font-bold w-[68px] shrink-0">DOMICILIO:</span>
                            <span className="flex-1 border-b border-[#C5D4E6] pb-0.5 font-semibold text-center min-h-[15px]">
                              {activePrintQuote.companyAddress}
                            </span>
                          </div>
                          <div className="flex items-end gap-1.5 h-[16px]">
                            <span className="font-bold w-[68px] shrink-0">CUIT:</span>
                            <span className="flex-1 border-b border-[#C5D4E6] pb-0.5 font-semibold font-mono text-center min-h-[15px]">
                              {activePrintQuote.companyCuit}
                            </span>
                          </div>
                          <div className="flex items-end gap-1.5 h-[16px]">
                            <span className="font-bold w-[68px] shrink-0">TELEFONO:</span>
                            <span className="flex-1 border-b border-[#C5D4E6] pb-0.5 font-bold text-center min-h-[15px]">
                              {activePrintQuote.companyPhone}
                            </span>
                          </div>
                        </div>

                        <div className="col-span-5 space-y-1">
                          <div className="flex items-end gap-1.5 h-[16px]">
                            <span className="font-bold w-[124px] shrink-0">ACTIVIDAD:</span>
                            <span className="flex-1 border-b border-[#AEAEAE] pb-0.5 font-semibold text-center min-h-[15px]">
                              {activePrintQuote.companyActivity}
                            </span>
                          </div>
                          <div className="flex items-end gap-1.5 h-[16px]">
                            <span className="font-bold w-[124px] shrink-0">ENCARGADO COMPRAS:</span>
                            <span className="flex-1 border-b border-[#AEAEAE] pb-0.5 font-bold text-center min-h-[15px]">
                              {activePrintQuote.buyerName}
                            </span>
                          </div>
                          <div className="flex items-end gap-1.5 h-[16px]">
                            <span className="font-bold w-[124px] shrink-0">E-MAIL:</span>
                            <span className="flex-1 border-b border-[#AEAEAE] pb-0.5 font-semibold text-center min-h-[15px]">
                              {activePrintQuote.companyEmail}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Main Table: Auto-sized columns (matching PDF) + Multi-line unwrapped descriptions + Clean Color Name Only */}
                      <table className="w-full border-collapse text-[9.5px] table-fixed">
                        <colgroup>
                          {previewColsLayout.colWidths.map((wMm, idx) => (
                            <col key={`left-col-${idx}`} style={{ width: colPct(wMm) }} />
                          ))}
                          {excelSizeGrid.row4.map((_, idx) => (
                            <col
                              key={`size-col-${idx}`}
                              style={{ width: colPct(previewColsLayout.sizeColW) }}
                            />
                          ))}
                        </colgroup>
                        <thead>
                          {/* Row 1: Guantes / Chicos */}
                          <tr>
                            <th colSpan={7} className="bg-white border-0 p-0" />
                            {excelSizeGrid.row1.map((sz, idx) =>
                              sz ? (
                                <th
                                  key={`r1-${idx}`}
                                  className="bg-[#333333] text-white font-bold text-center border border-[#707070] py-0.5 px-0 text-[7.5px]"
                                >
                                  {sz}
                                </th>
                              ) : (
                                <th key={`r1-${idx}`} className="bg-white border-0 p-0" />
                              )
                            )}
                          </tr>
                          {/* Row 2: Calzado */}
                          <tr>
                            <th colSpan={7} className="bg-white border-0 p-0" />
                            {excelSizeGrid.row2.map((sz, idx) =>
                              sz ? (
                                <th
                                  key={`r2-${idx}`}
                                  className="bg-[#333333] text-white font-bold text-center border border-[#707070] py-0.5 px-0 text-[7.5px]"
                                >
                                  {sz}
                                </th>
                              ) : (
                                <th key={`r2-${idx}`} className="bg-white border-0 p-0" />
                              )
                            )}
                          </tr>
                          {/* Row 3: Pantalones / Bombachas */}
                          <tr>
                            <th colSpan={7} className="bg-white border-0 p-0" />
                            {excelSizeGrid.row3.map((sz, idx) =>
                              sz ? (
                                <th
                                  key={`r3-${idx}`}
                                  className="bg-[#333333] text-white font-bold text-center border border-[#707070] py-0.5 px-0 text-[7.5px]"
                                >
                                  {sz}
                                </th>
                              ) : (
                                <th key={`r3-${idx}`} className="bg-white border-0 p-0" />
                              )
                            )}
                          </tr>
                          {/* Row 4: Full solid black header */}
                          <tr className="bg-[#111111] text-white font-bold">
                            <th className="border border-[#2A2A2A] py-1 px-1 text-center">COD.</th>
                            <th className="border border-[#2A2A2A] py-1 px-1.5 text-center">DESCRIPCION</th>
                            <th className="border border-[#2A2A2A] py-1 px-1 text-center">COLOR</th>
                            <th className="border border-[#2A2A2A] py-1 px-1 text-center">CANT.</th>
                            <th className="border border-[#2A2A2A] py-1 px-1 text-center">PRECIO</th>
                            <th className="border border-[#2A2A2A] py-1 px-1 text-center">LOGO</th>
                            <th className="border border-[#2A2A2A] py-1 px-1 text-center">TOTAL</th>
                            {excelSizeGrid.row4.map((sz, idx) => (
                              <th
                                key={`r4-${idx}`}
                                className={`border border-[#383838] py-1 px-0 text-center ${
                                  sz.length >= 4 ? 'text-[6.5px]' : 'text-[7.2px]'
                                }`}
                              >
                                {sz}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {populatedQuoteItems.map((it, rIdx) => {
                            const isAlt = rIdx % 2 === 1;
                            const mappedSizes = mapQuoteLineSizesToCols(it, config);
                            const rowBg = isAlt ? 'bg-[#F4F4F4]' : 'bg-white';
                            const colorText = formatQuoteColorText(it.color).toUpperCase();
                            return (
                              <tr key={it.id || `row-${rIdx}`} className="min-h-[20px]">
                                <td className={`border-b border-[#DADADA] px-1 py-1 font-bold text-[9px] leading-tight whitespace-normal break-words align-middle ${rowBg}`}>
                                  {it.code || ''}
                                </td>
                                <td className={`border-b border-[#DADADA] px-1.5 py-1 font-bold uppercase text-[9.5px] leading-tight whitespace-normal break-words align-middle ${rowBg}`}>
                                  {it.name || ''}
                                </td>
                                <td className={`border-b border-[#DADADA] px-1 py-1 uppercase text-[8.5px] leading-tight text-[#262626] whitespace-normal break-words align-middle ${rowBg}`}>
                                  {colorText}
                                </td>
                                <td className={`border-b border-[#DADADA] px-1 py-1 text-center font-bold tabular-nums text-[9.5px] align-middle ${rowBg}`}>
                                  {it.quantity}
                                </td>
                                <td className={`border-b border-[#DADADA] px-1.5 py-1 text-right font-bold tabular-nums text-[9px] whitespace-nowrap align-middle ${rowBg}`}>
                                  {formatQuoteMoneyExcel(it.unitPrice)}
                                </td>
                                <td className={`border-b border-[#DADADA] px-1 py-1 text-right tabular-nums text-[9px] whitespace-nowrap align-middle ${rowBg}`}>
                                  {Number(it.logoUnitCost || 0) > 0 ? formatQuoteMoneyExcel(it.logoUnitCost) : ''}
                                </td>
                                <td className={`border-b border-[#DADADA] pr-2.5 pl-1 py-1 text-right font-bold tabular-nums text-[9px] whitespace-nowrap align-middle ${rowBg}`}>
                                  {formatQuoteMoneyExcel(it.totalLine)}
                                </td>
                                {mappedSizes.map((qty, sIdx) => (
                                  <td
                                    key={`sz-${rIdx}-${sIdx}`}
                                    className={`border border-[#CACACA] px-0 py-1 text-center tabular-nums text-[9.5px] align-middle ${
                                      rIdx === 0 ? 'font-bold' : 'font-normal'
                                    } ${isAlt ? 'bg-[#E5E5E5]' : 'bg-[#F1F1F1]'}`}
                                  >
                                    {qty || ''}
                                  </td>
                                ))}
                              </tr>
                            );
                          })}
                          {/* TOTAL UNIDADES Bar — clean white row, aligned right next to CANT. */}
                          <tr className="bg-white border-t border-[#787878] border-b-[1.5px] border-b-[#111111]">
                            <td colSpan={3} className="py-1 px-2 text-right font-bold text-[10px]">
                              TOTAL UNIDADES
                            </td>
                            <td className="py-1 px-1 text-center font-bold text-[10px] tabular-nums">
                              {activePrintQuote.totalUnits}
                            </td>
                            <td colSpan={3 + excelSizeGrid.colCount} />
                          </tr>
                        </tbody>
                      </table>

                      {/* Footer Band: CONDICIONES | 5-Row Compact Totals (Pampero Yellow TOTAL) | Signatures */}
                      <div className="grid grid-cols-12 gap-4 items-start pt-0.5">
                        <div className="col-span-5 border border-[#CCCCCC] bg-[#F4F4F4] px-2.5 py-2 text-[9px] leading-[1.42] text-[#222222]">
                          <div className="mb-0.5">CONDICIONES:</div>
                          <div className="whitespace-pre-line">{resolvedConditions}</div>
                        </div>

                        <div className="col-span-3">
                          <table className="w-full border-collapse text-[9.5px]">
                            <tbody>
                              <tr>
                                <td className="bg-[#434343] text-white font-normal text-center py-0.5 px-2 border border-white w-[50%] whitespace-nowrap">
                                  SUB-TOTAL
                                </td>
                                <td className="bg-[#F8F8F8] text-[#111111] font-bold text-center py-0.5 px-2 border border-[#CCCCCC] tabular-nums whitespace-nowrap">
                                  {formatQuoteMoneyExcel(activePrintQuote.subtotal)}
                                </td>
                              </tr>
                              <tr>
                                <td className="bg-[#434343] text-white font-normal text-center py-0.5 px-2 border border-white whitespace-nowrap">
                                  {ivaLabel}
                                </td>
                                <td className="bg-[#F8F8F8] text-[#111111] font-bold text-center py-0.5 px-2 border border-[#CCCCCC] tabular-nums whitespace-nowrap">
                                  {activePrintQuote.applyIva ? formatQuoteMoneyExcel(activePrintQuote.ivaAmount) : '$ 0'}
                                </td>
                              </tr>
                              <tr style={{ backgroundColor: '#FCD116' }}>
                                <td className="text-[#111111] font-bold text-center py-0.5 px-2 border-y border-l border-[#DAB600] whitespace-nowrap">
                                  TOTAL
                                </td>
                                <td className="text-[#111111] font-bold text-center py-0.5 px-2 border-y border-r border-[#DAB600] tabular-nums whitespace-nowrap">
                                  {formatQuoteMoneyExcel(activePrintQuote.total)}
                                </td>
                              </tr>
                              <tr>
                                <td className="bg-[#434343] text-white font-normal text-center py-0.5 px-2 border border-white whitespace-nowrap">
                                  ADELANTO
                                </td>
                                <td className="bg-[#F8F8F8] text-[#111111] font-bold text-center py-0.5 px-2 border border-[#CCCCCC] tabular-nums whitespace-nowrap">
                                  {Number(activePrintQuote.advanceAmount || 0) > 0
                                    ? formatQuoteMoneyExcel(activePrintQuote.advanceAmount)
                                    : ''}
                                </td>
                              </tr>
                              <tr>
                                <td className="bg-[#434343] text-white font-normal text-center py-0.5 px-2 border border-white whitespace-nowrap">
                                  SALDO ENTREGA
                                </td>
                                <td className="bg-[#F8F8F8] text-[#111111] font-bold text-center py-0.5 px-2 border border-[#CCCCCC] tabular-nums whitespace-nowrap">
                                  {formatQuoteMoneyExcel(activePrintQuote.balanceAmount)}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>

                        <div className="col-span-4 grid grid-cols-2 gap-6 pt-[66px] px-2 text-center text-[9.5px] font-bold">
                          <div className="border-t border-[#282828] pt-1">{quoteSheetHeader.sellerSignatureLabel}</div>
                          <div className="border-t border-[#282828] pt-1">{quoteSheetHeader.clientSignatureLabel}</div>
                        </div>
                      </div>
                    </div>

                    {/* Thick Right Charcoal Vertical Strip (#333333) flush from header top to footer bottom */}
                    <div className="w-[38px] shrink-0 bg-[#333333] py-3 flex flex-col items-center justify-center select-none overflow-hidden">
                      {spineChars.map((ch, idx) =>
                        ch === ' ' ? (
                          <span key={`sp-${idx}`} className="h-[9px] block" aria-hidden="true" />
                        ) : (
                          <span
                            key={`ch-${idx}`}
                            className={`text-white font-black block text-center ${spineFontClass}`}
                          >
                            {ch}
                          </span>
                        )
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Elegir Ficha Destino en Gestión Empresas (Aprobar / Enviar a Gestión) */}
      {crmDestinationModal && (() => {
        const modalQuote = crmDestinationModal.quote;
        const modalOptions = getSortedCrmOrderOptionsForCompany(modalQuote.companyName);
        const qKey = normalizeCompanyKey(modalQuote.companyName);
        const sameCompanyOrders = qKey
          ? modalOptions.filter((o) => normalizeCompanyKey(o.clientName) === qKey)
          : [];
        const isApproveMode = crmDestinationModal.mode === 'approve';
        return (
          <div
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn"
            onClick={() => {
              if (!processingApproval && !sendingToCrm) setCrmDestinationModal(null);
            }}
          >
            <div
              role="dialog"
              aria-label="Seleccionar ficha destino en Gestión Empresas"
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-xs border-2 border-[#18231C] shadow-2xl max-w-lg w-full overflow-hidden"
            >
              <div className="bg-[#18231C] px-5 py-3.5 text-white flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-widest text-[#FDB813] block">
                    {isApproveMode ? 'Aprobar y Enviar a Gestión Empresas' : 'Enviar a Gestión Empresas'}
                  </span>
                  <h4 className="text-sm font-black uppercase tracking-wide">
                    Presupuesto #{modalQuote.quoteNumber} · {modalQuote.companyName || 'Sin empresa'}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setCrmDestinationModal(null)}
                  className="text-white/70 hover:text-white cursor-pointer"
                  aria-label="Cerrar selector de ficha destino"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs">
                {sameCompanyOrders.length > 0 && (
                  <div className="p-3 bg-amber-50 border border-amber-300 rounded-xs flex items-start gap-2 text-amber-950">
                    <AlertTriangle className="w-4 h-4 text-[#B9522F] shrink-0 mt-0.5" />
                    <div>
                      <strong className="block">
                        Esta empresa ya tiene {sameCompanyOrders.length} ficha{sameCompanyOrders.length === 1 ? '' : 's'} activa{sameCompanyOrders.length === 1 ? '' : 's'} en Seguimiento.
                      </strong>
                      <span>
                        Seleccioná debajo a qué ficha querés adjuntar esta cotización, o elegí <strong>Crear nueva ficha en Seguimiento</strong> para mantener todas separadas sin sobrescribir ninguna.
                      </span>
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label
                    htmlFor="modal-target-crm-order-select"
                    className="block text-[11px] font-black uppercase tracking-wider text-[#18231C]"
                  >
                    ¿A qué ficha de Seguimiento querés enviar este presupuesto?
                  </label>
                  <select
                    id="modal-target-crm-order-select"
                    value={crmDestinationModal.selectedOrderId}
                    onChange={(e) =>
                      setCrmDestinationModal((prev) =>
                        prev ? { ...prev, selectedOrderId: e.target.value } : null
                      )
                    }
                    className="w-full px-3 py-2.5 bg-[#FAF8F5] border-2 border-[#18231C]/35 rounded-xs text-xs font-bold text-[#18231C] outline-none cursor-pointer focus:border-[#18231C]"
                  >
                    <option value="NEW">
                      + Crear nueva ficha en Seguimiento ({modalQuote.companyName || 'Empresa'})
                    </option>
                    {modalOptions.map((ord) => {
                      const isSame = Boolean(qKey && normalizeCompanyKey(ord.clientName) === qKey);
                      const isCurrentLink = ord.id === modalQuote.linkedCrmOrderId;
                      return (
                        <option key={ord.id} value={ord.id}>
                          {isCurrentLink ? '★ Vinculada · ' : isSame ? '● Misma empresa · ' : ''}
                          {ord.clientName} ({ord.orderNumber || ord.id.slice(-6)}) · {ord.date} · {formatArs(Number(ord.totalEstimated) || 0)}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="pt-2 border-t border-[#ECE5DC] flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={processingApproval || sendingToCrm}
                    onClick={() => setCrmDestinationModal(null)}
                    className="px-3.5 py-2 bg-white border border-[#DCD4C9] text-[#5C534A] hover:text-[#18231C] rounded-xs text-xs font-bold uppercase cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={processingApproval || sendingToCrm}
                    onClick={async () => {
                      const current = crmDestinationModal;
                      setCrmDestinationModal(null);
                      if (current.mode === 'approve') {
                        await handleApproveQuote(
                          current.quote,
                          current.notesOverride,
                          current.selectedOrderId
                        );
                      } else {
                        await uploadQuotePdfToCRM(current.selectedOrderId, false, current.quote);
                      }
                    }}
                    className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {isApproveMode
                        ? crmDestinationModal.selectedOrderId === 'NEW'
                          ? 'Aprobar y Crear Ficha Nueva'
                          : 'Aprobar y Adjuntar a Ficha'
                        : crmDestinationModal.selectedOrderId === 'NEW'
                          ? 'Crear Ficha Nueva en Gestión'
                          : 'Adjuntar a Ficha Seleccionada'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
