import { SalesLiqColaboradorPayment } from '../types';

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
