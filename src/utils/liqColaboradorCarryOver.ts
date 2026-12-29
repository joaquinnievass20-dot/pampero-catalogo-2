import { SalesGeneralRow, SalesLiqColaboradorPayment } from '../types';

export interface MonthlyLiqRawFigures {
  subtotalALiquidar: number;
  ctaCte: number;
  adelantos: number;
  costosLaborales: number;
}

export type CarryOverSource = 'none' | 'registered' | 'live_unregistered' | 'manual';

export interface MonthlyCarryOverResolution {
  periodIso: string;
  fromPeriodIso: string;
  nextPeriodIso: string;
  saldoMesAnterior: number; // Monto positivo (ARS) que se descuenta en este mes
  source: CarryOverSource;
  sourcePaymentId?: string;
  subtotalADescontar: number;
  totalNeto: number; // Puede ser negativo
  amountToTransferCash: number; // >= 0
  carryOverToNextMonth: number; // Monto positivo (ARS) que pasará al mes siguiente si totalNeto < 0
}

const MONTH_ABBR_ES = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

export function normalizeLiqMatchText(str?: string): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

export function matchesLiqToken(value: string, patternSpec: string): boolean {
  const normVal = normalizeLiqMatchText(value);
  if (!normVal) return false;
  const tokens = String(patternSpec || '')
    .split(/[|,;]/)
    .map((t) => normalizeLiqMatchText(t))
    .filter(Boolean);
  if (tokens.length === 0) return false;
  return tokens.some((tok) => normVal === tok || normVal.includes(tok));
}

export function extractLiqYearMonth(raw?: string): string {
  const str = String(raw || '').trim();
  if (!str) return '';
  const isoMatch = str.match(/^(\d{4})-(\d{1,2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}`;
  const dmyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dmyMatch) return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}`;
  const myMatch = str.match(/^(\d{1,2})\/(\d{4})$/);
  if (myMatch) return `${myMatch[2]}-${myMatch[1].padStart(2, '0')}`;
  const lower = str.toLowerCase();
  const yrMatch = lower.match(/(\d{4})/);
  if (yrMatch) {
    const mIdx = MONTH_ABBR_ES.findIndex((abbr) => lower.includes(abbr));
    if (mIdx >= 0) return `${yrMatch[1]}-${String(mIdx + 1).padStart(2, '0')}`;
  }
  return '';
}

/**
 * Clasifica el tipo de cartera corporativa a partir de `tipoEmpresa`.
 * Soporta tanto "EMPRESA NUEVA" (formato estándar de Base_General) como "Nueva".
 */
export function detectCorporatePortfolioType(tipoEmpresa?: string): 'Nueva' | 'Vieja' | null {
  const norm = normalizeLiqMatchText(tipoEmpresa);
  if (!norm) return null;
  if (norm.includes('NUEV')) return 'Nueva';
  if (norm.includes('HIST') || norm.includes('VIEJ')) return 'Vieja';
  return null;
}

export interface CorporateCommissionRow {
  clientKey: string;
  clientName: string;
  branches: string[];
  maxPayDateIso: string;
  maxPayDateDisplay: string;
  totalBruto: number;
  invoicesCount: number;
  ventaNetaSinIva: number;
  tipoCartera: 'Nueva' | 'Vieja';
  hasOverride: boolean;
  pctComision: number;
  comisionArs: number;
}

export interface CorporateCommissionsMonthSummary {
  rows: CorporateCommissionRow[];
  totalVentaNeta: number;
  totalComisiones: number;
}

/**
 * Calcula las comisiones por ventas corporativas (gestión externa) agrupadas por mes de cobro.
 * IMPORTANTE: Las comisiones corporativas corresponden al vendedor (`sellerMatch`) sin restringir
 * por sucursal de facturación, porque una venta corporativa de un colaborador asignado a Maipú
 * puede facturarse desde Ciudad de Mendoza, Maipú o Luján de Cuyo.
 */
export function computeCorporateCommissionsByMonth(params: {
  allRows: SalesGeneralRow[];
  sellerMatch: string;
  ivaDivisor: number;
  comisionNuevaPct: number;
  comisionViejaPct: number;
  clientPortfolioOverrides?: Record<string, 'Nueva' | 'Vieja'>;
}): Map<string, CorporateCommissionsMonthSummary> {
  const {
    allRows,
    sellerMatch,
    ivaDivisor,
    comisionNuevaPct,
    comisionViejaPct,
    clientPortfolioOverrides = {},
  } = params;

  const safeDivisor = ivaDivisor > 0 ? ivaDivisor : 1.21;

  // 1. Detectar cartera histórica desde Base_General ("EMPRESA NUEVA" / "Nueva" -> 'Nueva')
  const clientPortfolioFromBase = new Map<string, 'Nueva' | 'Vieja'>();
  allRows.forEach((r) => {
    if (normalizeLiqMatchText(r.tipoCliente) !== 'EMPRESA') return;
    const key = normalizeLiqMatchText(r.cliente);
    if (!key) return;
    const detected = detectCorporatePortfolioType(r.tipoEmpresa);
    if (detected === 'Nueva') {
      clientPortfolioFromBase.set(key, 'Nueva');
    } else if (!clientPortfolioFromBase.has(key)) {
      clientPortfolioFromBase.set(key, 'Vieja');
    }
  });

  // 2. Agrupar ventas corporativas cobradas del vendedor por mes de pago y cliente
  const byMonth = new Map<
    string,
    Map<
      string,
      {
        clientKey: string;
        clientName: string;
        branchSet: Set<string>;
        maxPayDateIso: string;
        maxPayDateDisplay: string;
        totalBruto: number;
        invoicesCount: number;
      }
    >
  >();

  allRows.forEach((r) => {
    if (normalizeLiqMatchText(r.tipoCliente) !== 'EMPRESA') return;
    if (!matchesLiqToken(r.vendedor, sellerMatch)) return;

    const explicitPayYm =
      extractLiqYearMonth(r.mesAnioPago) ||
      extractLiqYearMonth(r.paymentDateIso) ||
      extractLiqYearMonth(r.fechaPago);

    // Fallback seguro para ventas cobradas al contado/cheque/tarjeta sin cuentaCorriente pendiente cuyo campo fechaPago quedó vacío
    const paidMeansTotal =
      (Number(r.efectivo) || 0) +
      (Number(r.debito) || 0) +
      (Number(r.credito) || 0) +
      (Number(r.mercadoPago) || 0) +
      (Number(r.modo) || 0) +
      (Number(r.cheque) || 0);
    const hasPendingCtaCte = (Number(r.cuentaCorriente) || 0) > 0.01;
    const fallbackPayYm =
      !explicitPayYm && !hasPendingCtaCte && paidMeansTotal > 0
        ? extractLiqYearMonth(r.dateIso) || extractLiqYearMonth(r.fecha) || extractLiqYearMonth(r.mesAnio)
        : '';

    const payYm = explicitPayYm || fallbackPayYm;
    if (!payYm) return;

    const clientName = String(r.cliente || 'Empresa sin nombre').trim();
    const clientKey = normalizeLiqMatchText(clientName);
    const payIso = r.paymentDateIso || r.dateIso || '';
    const payDisplay = r.fechaPago || r.fecha || payIso;
    const branchLabel = String(r.local || '').trim();

    let monthClients = byMonth.get(payYm);
    if (!monthClients) {
      monthClients = new Map();
      byMonth.set(payYm, monthClients);
    }

    const existing = monthClients.get(clientKey);
    if (!existing) {
      const branchSet = new Set<string>();
      if (branchLabel) branchSet.add(branchLabel);
      monthClients.set(clientKey, {
        clientKey,
        clientName,
        branchSet,
        maxPayDateIso: payIso,
        maxPayDateDisplay: payDisplay,
        totalBruto: Number(r.total) || 0,
        invoicesCount: 1,
      });
    } else {
      existing.totalBruto += Number(r.total) || 0;
      existing.invoicesCount += 1;
      if (branchLabel) existing.branchSet.add(branchLabel);
      if (payIso > existing.maxPayDateIso) {
        existing.maxPayDateIso = payIso;
        existing.maxPayDateDisplay = payDisplay;
      }
    }
  });

  // 3. Calcular neto sin IVA y comisión según cartera
  const result = new Map<string, CorporateCommissionsMonthSummary>();
  byMonth.forEach((clientsMap, ym) => {
    const rows: CorporateCommissionRow[] = Array.from(clientsMap.values()).map((g) => {
      const ventaNetaSinIva = g.totalBruto / safeDivisor;
      const override = clientPortfolioOverrides[g.clientKey];
      const detected = clientPortfolioFromBase.get(g.clientKey) || 'Vieja';
      const tipoCartera: 'Nueva' | 'Vieja' = override || detected;
      const pctComision = tipoCartera === 'Nueva' ? comisionNuevaPct : comisionViejaPct;
      const comisionArs = ventaNetaSinIva * pctComision;
      return {
        clientKey: g.clientKey,
        clientName: g.clientName,
        branches: Array.from(g.branchSet),
        maxPayDateIso: g.maxPayDateIso,
        maxPayDateDisplay: g.maxPayDateDisplay,
        totalBruto: g.totalBruto,
        invoicesCount: g.invoicesCount,
        ventaNetaSinIva,
        tipoCartera,
        hasOverride: Boolean(override),
        pctComision,
        comisionArs,
      };
    });

    rows.sort((a, b) => b.comisionArs - a.comisionArs);
    const totalVentaNeta = rows.reduce((s, r) => s + r.ventaNetaSinIva, 0);
    const totalComisiones = rows.reduce((s, r) => s + r.comisionArs, 0);
    result.set(ym, { rows, totalVentaNeta, totalComisiones });
  });

  return result;
}

export function getNextMonthIso(ym: string): string {
  const match = String(ym || '').trim().match(/^(\d{4})-(\d{2})$/);
  if (!match) return ym;
  let y = parseInt(match[1], 10);
  let m = parseInt(match[2], 10) + 1;
  if (m > 12) {
    m = 1;
    y += 1;
  }
  return `${y}-${String(m).padStart(2, '0')}`;
}

export function getPreviousMonthIso(ym: string): string {
  const match = String(ym || '').trim().match(/^(\d{4})-(\d{2})$/);
  if (!match) return ym;
  let y = parseInt(match[1], 10);
  let m = parseInt(match[2], 10) - 1;
  if (m < 1) {
    m = 12;
    y -= 1;
  }
  return `${y}-${String(m).padStart(2, '0')}`;
}

/**
 * Extrae el saldo negativo (expresado en positivo ARS) que un registro de pago ya cerrado
 * traslada al mes siguiente. Soporta tanto registros nuevos (`carryOverNextMonth`)
 * como pagos históricos previos que se guardaron con `netoPagado < 0`.
 */
export function extractPaymentCarryOverAmount(payment: SalesLiqColaboradorPayment): number {
  if (typeof payment.carryOverNextMonth === 'number' && Number.isFinite(payment.carryOverNextMonth)) {
    return Math.max(0, Math.round(payment.carryOverNextMonth));
  }
  if (typeof payment.netoPagado === 'number' && payment.netoPagado < 0) {
    return Math.round(Math.abs(payment.netoPagado));
  }
  return 0;
}

/**
 * Resuelve la cadena cronológica de "Saldo mes anterior" para un período dado (`selectedMonth`).
 * Prioridad para cada mes `m`:
 * 1. Override manual explícito en `monthlyPreviousBalanceOverrides[m]`.
 * 2. Cierre/pago registrado en `paymentsHistory` del mes anterior (`prevMonth`) o apuntando a `m`.
 * 3. Arrastrado automático en vivo si el mes anterior aún no fue registrado pero da negativo.
 */
export function computeMonthlyCarryOverChain(params: {
  monthsList: string[];
  selectedMonth: string;
  paymentsHistory: SalesLiqColaboradorPayment[];
  monthlyPreviousBalanceOverrides?: Record<string, number>;
  getRawFiguresForMonth: (ym: string) => MonthlyLiqRawFigures;
  excludeUnregisteredCtaCteInLiveChain?: boolean;
}): MonthlyCarryOverResolution {
  const {
    monthsList,
    selectedMonth,
    paymentsHistory = [],
    monthlyPreviousBalanceOverrides = {},
    getRawFiguresForMonth,
    excludeUnregisteredCtaCteInLiveChain = false,
  } = params;

  // Ordenar meses cronológicamente asegurando que selectedMonth y su mes anterior existan en la cadena
  const prevOfSelected = getPreviousMonthIso(selectedMonth);
  const nextOfSelected = getNextMonthIso(selectedMonth);
  const monthSet = new Set<string>(monthsList.filter((m) => /^\d{4}-\d{2}$/.test(m)));
  if (/^\d{4}-\d{2}$/.test(selectedMonth)) monthSet.add(selectedMonth);
  if (/^\d{4}-\d{2}$/.test(prevOfSelected) && monthsList.length === 0) {
    monthSet.add(prevOfSelected);
  }
  const orderedMonths = Array.from(monthSet).sort((a, b) => a.localeCompare(b));

  // Indexar último pago registrado por período (si hay varios, priorizar el más reciente)
  const sortedPayments = [...paymentsHistory].sort((a, b) =>
    (a.registeredAt || a.paidAtIso || '').localeCompare(b.registeredAt || b.paidAtIso || '')
  );
  const latestPaymentByPeriod = new Map<string, SalesLiqColaboradorPayment>();
  const latestCarryOverByTarget = new Map<string, SalesLiqColaboradorPayment>();
  sortedPayments.forEach((p) => {
    if (p.periodIso) latestPaymentByPeriod.set(p.periodIso, p);
    const carryAmt = extractPaymentCarryOverAmount(p);
    if (carryAmt > 0) {
      const target = p.carryOverTargetPeriodIso || getNextMonthIso(p.periodIso);
      if (target) latestCarryOverByTarget.set(target, p);
    }
  });

  // Estado acumulado mes a mes
  let liveCarryIntoNext = 0;
  let liveCarrySourcePeriod = '';

  let selectedResult: MonthlyCarryOverResolution | null = null;

  for (const ym of orderedMonths) {
    const prevYm = getPreviousMonthIso(ym);
    const nextYm = getNextMonthIso(ym);
    const manualVal = monthlyPreviousBalanceOverrides[ym];
    const hasManualOverride =
      typeof manualVal === 'number' && Number.isFinite(manualVal) && manualVal >= 0;

    let saldoMesAnterior = 0;
    let source: CarryOverSource = 'none';
    let fromPeriodIso = prevYm;
    let sourcePaymentId: string | undefined;

    if (hasManualOverride) {
      saldoMesAnterior = Math.round(manualVal);
      source = 'manual';
    } else {
      const registeredCarryPayment = latestCarryOverByTarget.get(ym);
      const prevRegisteredPayment = latestPaymentByPeriod.get(prevYm);
      if (registeredCarryPayment) {
        saldoMesAnterior = extractPaymentCarryOverAmount(registeredCarryPayment);
        source = saldoMesAnterior > 0 ? 'registered' : 'none';
        fromPeriodIso = registeredCarryPayment.periodIso || prevYm;
        sourcePaymentId = registeredCarryPayment.id;
      } else if (prevRegisteredPayment) {
        // El mes anterior fue cerrado con saldo >= 0 -> no arrastra deuda
        saldoMesAnterior = 0;
        source = 'none';
      } else if (liveCarryIntoNext > 0 && liveCarrySourcePeriod === prevYm) {
        saldoMesAnterior = Math.round(liveCarryIntoNext);
        source = 'live_unregistered';
        fromPeriodIso = prevYm;
      }
    }

    const raw = getRawFiguresForMonth(ym);
    const effectiveCtaCte =
      ym !== selectedMonth &&
      excludeUnregisteredCtaCteInLiveChain &&
      !latestPaymentByPeriod.has(ym)
        ? 0
        : Number(raw.ctaCte) || 0;

    const subtotalALiquidar = Number(raw.subtotalALiquidar) || 0;
    const subtotalADescontar =
      effectiveCtaCte +
      (Number(raw.adelantos) || 0) +
      (Number(raw.costosLaborales) || 0) +
      saldoMesAnterior;
    const totalNeto = subtotalALiquidar - subtotalADescontar;
    const carryOverToNextMonth = totalNeto < 0 ? Math.round(Math.abs(totalNeto)) : 0;
    const amountToTransferCash = Math.max(0, totalNeto);

    if (ym === selectedMonth) {
      selectedResult = {
        periodIso: ym,
        fromPeriodIso,
        nextPeriodIso: nextYm,
        saldoMesAnterior,
        source,
        sourcePaymentId,
        subtotalADescontar,
        totalNeto,
        amountToTransferCash,
        carryOverToNextMonth,
      };
      break;
    }

    // Actualizar carry en vivo para el mes siguiente solo si este mes no está cerrado
    const closedThisMonth = latestPaymentByPeriod.get(ym);
    if (closedThisMonth) {
      liveCarryIntoNext = extractPaymentCarryOverAmount(closedThisMonth);
      liveCarrySourcePeriod = ym;
    } else {
      liveCarryIntoNext = carryOverToNextMonth;
      liveCarrySourcePeriod = ym;
    }
  }

  if (selectedResult) return selectedResult;

  const fallbackRaw = getRawFiguresForMonth(selectedMonth);
  const fallbackDesc =
    (Number(fallbackRaw.ctaCte) || 0) +
    (Number(fallbackRaw.adelantos) || 0) +
    (Number(fallbackRaw.costosLaborales) || 0);
  const fallbackNeto = (Number(fallbackRaw.subtotalALiquidar) || 0) - fallbackDesc;

  return {
    periodIso: selectedMonth,
    fromPeriodIso: prevOfSelected,
    nextPeriodIso: nextOfSelected,
    saldoMesAnterior: 0,
    source: 'none',
    subtotalADescontar: fallbackDesc,
    totalNeto: fallbackNeto,
    amountToTransferCash: Math.max(0, fallbackNeto),
    carryOverToNextMonth: fallbackNeto < 0 ? Math.round(Math.abs(fallbackNeto)) : 0,
  };
}

/**
 * Construye el registro de pago / cierre de liquidación para guardar en `paymentsHistory`.
 * Si `totalNeto < 0`, guarda `netoPagado: 0` y traslada el saldo negativo en `carryOverNextMonth`
 * hacia `carryOverTargetPeriodIso` (mes siguiente) para que se descuente como "Saldo mes anterior".
 */
export function buildLiqColaboradorPaymentRecord(params: {
  id: string;
  paidAtIso: string;
  periodIso: string;
  periodLabel: string;
  subtotalALiquidar: number;
  descCtaCte: number;
  descAdelantos: number;
  descCostosLaborales: number;
  descSaldoAnterior: number;
  medioComprobante: string;
  registeredBy: string;
  registeredAt: string;
}): SalesLiqColaboradorPayment {
  const bruto = Math.round(params.subtotalALiquidar);
  const descCtaCte = Math.round(params.descCtaCte);
  const descAdelantos = Math.round(params.descAdelantos);
  const descCostosLaborales = Math.round(params.descCostosLaborales);
  const descSaldoAnterior = Math.max(0, Math.round(params.descSaldoAnterior));
  const totalDescuentos = Math.round(
    descCtaCte + descAdelantos + descCostosLaborales + descSaldoAnterior
  );
  const rawNeto = bruto - totalDescuentos;
  const isNegative = rawNeto < 0;

  return {
    id: params.id,
    paidAtIso: params.paidAtIso,
    periodIso: params.periodIso,
    periodLabel: params.periodLabel,
    bruto,
    descCtaCte,
    descAdelantos,
    descCostosLaborales,
    ...(descSaldoAnterior > 0 ? { descSaldoAnterior } : {}),
    totalDescuentos,
    netoPagado: isNegative ? 0 : rawNeto,
    ...(isNegative
      ? {
          carryOverNextMonth: Math.abs(rawNeto),
          carryOverTargetPeriodIso: getNextMonthIso(params.periodIso),
        }
      : {}),
    medioComprobante: params.medioComprobante,
    registeredBy: params.registeredBy,
    registeredAt: params.registeredAt,
  };
}
