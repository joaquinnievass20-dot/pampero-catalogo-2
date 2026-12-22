import {
  ExpenseInvoiceRecord,
  FinancialCheckRecord,
  PaymentSettlementRecord,
  SalesCuentaCorrienteRecord,
} from '../types';
import { computeInvoiceBalance } from './supplierAccountCurrent';

export type CashflowItemSource =
  | 'factura_proveedor'
  | 'cheque_emitido'
  | 'cheque_recibido'
  | 'tarjeta_mp'
  | 'cta_cte_cliente';

export interface CashflowProjectionItem {
  id: string;
  date: string; // YYYY-MM-DD
  direction: 'inflow' | 'outflow';
  source: CashflowItemSource;
  sourceLabel: string;
  counterparty: string;
  reference: string;
  branch: string;
  amount: number;
  isOverdue: boolean;
  daysFromToday: number;
}

export interface CashflowDayBucket {
  date: string;
  inflows: number;
  outflows: number;
  netDay: number;
  runningBalance: number;
  items: CashflowProjectionItem[];
}

export interface CashflowWindowSummary {
  horizonDays: number;
  inflows: number;
  outflows: number;
  netFlow: number;
  projectedBalance: number;
  itemsCount: number;
}

export interface CashflowAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  detail: string;
  amount: number;
}

export interface CashflowProjectionReport {
  todayIso: string;
  horizonDays: number;
  startingCash: number;
  overdueInflows: number;
  overdueOutflows: number;
  overdueCount: number;
  projectedInflows: number;
  projectedOutflows: number;
  netProjectedChange: number;
  endingCash: number;
  lowestProjectedBalance: number;
  lowestBalanceDate: string | null;
  firstNegativeDate: string | null;
  windows: CashflowWindowSummary[];
  timelineDays: CashflowDayBucket[];
  items: CashflowProjectionItem[];
  alerts: CashflowAlert[];
}

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

function parseIsoUtcMs(iso: string): number | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
  const parts = iso.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((p) => !Number.isFinite(p))) return null;
  return Date.UTC(parts[0], parts[1] - 1, parts[2]);
}

function addDaysIso(baseIso: string, days: number): string {
  const ms = parseIsoUtcMs(baseIso);
  if (ms === null) return baseIso;
  const d = new Date(ms + days * 86400000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function diffDays(targetIso: string, baseIso: string): number {
  const t = parseIsoUtcMs(targetIso);
  const b = parseIsoUtcMs(baseIso);
  if (t === null || b === null) return 0;
  return Math.round((t - b) / 86400000);
}

function normalizeDdMmYyyyToIso(raw?: string): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(val)) return val.slice(0, 10);
  const m = val.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return '';
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

export interface BuildCashflowParams {
  todayIso: string;
  horizonDays?: number;
  startingCash: number;
  includeClientCC?: boolean;
  invoices: ExpenseInvoiceRecord[];
  checks: FinancialCheckRecord[];
  paymentSettlements: PaymentSettlementRecord[];
  clientCC?: SalesCuentaCorrienteRecord[];
}

/**
 * Construye una proyección de flujo de caja (7 / 15 / 30 / 60 días) a partir de:
 * - Caja Chica actual (saldo inicial)
 * - Facturas de proveedores pendientes de pago (egresos por fecha de vencimiento)
 * - Cheques emitidos y recibidos pendientes (egresos / ingresos por fecha de cobro)
 * - Cupones de Tarjetas & Mercado Pago pendientes de acreditación (ingresos netos)
 * - Opcional: Cta. Cte. Clientes (ingresos estimados por vencimiento o +15 días)
 */
export function buildCashflowProjection(
  params: BuildCashflowParams
): CashflowProjectionReport {
  const todayIso = params.todayIso.slice(0, 10);
  const horizonDays = Math.max(1, params.horizonDays ?? 30);
  const startingCash = round2(Number(params.startingCash) || 0);
  const includeClientCC = params.includeClientCC ?? true;

  const allItems: CashflowProjectionItem[] = [];

  // 1. Facturas de proveedores pendientes (egreso)
  (params.invoices || []).forEach((inv) => {
    if (inv.status === 'anulada') return;
    if (inv.invoiceType === 'Nota de Crédito') return;
    const bal = computeInvoiceBalance(inv, todayIso);
    if (!(bal.remainingBalance > 0.01)) return;
    const dueDate = inv.dueDate || inv.issueDate || todayIso;
    const days = diffDays(dueDate, todayIso);
    allItems.push({
      id: `cf-inv-${inv.id}`,
      date: dueDate,
      direction: 'outflow',
      source: 'factura_proveedor',
      sourceLabel: 'Factura Proveedor',
      counterparty: inv.supplierOrEntity || 'Proveedor',
      reference: inv.invoiceNumber ? `${inv.invoiceType || 'Fac'} ${inv.invoiceNumber}` : 'Factura',
      branch: inv.branch || 'Todas',
      amount: round2(bal.remainingBalance),
      isOverdue: days < 0,
      daysFromToday: days,
    });
  });

  // 2. Cheques pendientes (emitidos = egreso, recibidos = ingreso)
  (params.checks || []).forEach((chk) => {
    if (chk.status === 'anulado' || chk.status === 'rechazado') return;
    if (chk.direction === 'emitido' && chk.status === 'debitado') return;
    if (chk.direction === 'recibido' && chk.status === 'cobrado') return;
    const amount = round2(Number(chk.amount) || 0);
    if (!(amount > 0)) return;
    const dueDate = chk.dueDate || chk.issueDate || todayIso;
    const days = diffDays(dueDate, todayIso);
    const isInflow = chk.direction === 'recibido';
    allItems.push({
      id: `cf-chk-${chk.id}`,
      date: dueDate,
      direction: isInflow ? 'inflow' : 'outflow',
      source: isInflow ? 'cheque_recibido' : 'cheque_emitido',
      sourceLabel: isInflow ? 'Cheque a Cobrar' : 'Cheque Emitido',
      counterparty: chk.partyName || chk.bank || 'Tercero',
      reference: `${chk.checkMode === 'echeq' ? 'Echeq' : 'Cheque'} #${chk.checkNumber || chk.id.slice(-5)}`,
      branch: chk.branch || 'Todas',
      amount,
      isOverdue: days < 0,
      daysFromToday: days,
    });
  });

  // 3. Cupones Tarjetas & Mercado Pago pendientes (ingreso neto)
  (params.paymentSettlements || []).forEach((st) => {
    if (st.status !== 'pendiente') return;
    const netAmount = round2(Number(st.netAmount) || 0);
    if (!(netAmount > 0)) return;
    const expectedDate = st.expectedSettlementDate || st.saleDate || todayIso;
    const days = diffDays(expectedDate, todayIso);
    allItems.push({
      id: `cf-card-${st.id}`,
      date: expectedDate,
      direction: 'inflow',
      source: 'tarjeta_mp',
      sourceLabel: st.category === 'mercado_pago' ? 'Acreditación MP' : 'Acreditación Tarjeta',
      counterparty: `${st.providerName} (${st.cardOrBrand})`,
      reference: st.batchOrCouponNumber ? `Lote ${st.batchOrCouponNumber}` : 'Cupón',
      branch: st.branch || 'Todas',
      amount: netAmount,
      isOverdue: days < 0,
      daysFromToday: days,
    });
  });

  // 4. Opcional: Cuenta Corriente Clientes pendiente (ingreso estimado)
  if (includeClientCC) {
    (params.clientCC || []).forEach((row) => {
      if (row.status === 'anulada') return;
      const amount = round2(Number(row.montoDeuda) || 0);
      if (!(amount > 0)) return;
      const baseDate =
        normalizeDdMmYyyyToIso(row.fechaFacturaIso || row.fechaFactura) || todayIso;
      const estDate = addDaysIso(baseDate, 15);
      const days = diffDays(estDate, todayIso);
      allItems.push({
        id: `cf-cc-${row.id}`,
        date: estDate,
        direction: 'inflow',
        source: 'cta_cte_cliente',
        sourceLabel: 'Cta. Cte. Cliente (Est.)',
        counterparty: row.cliente || 'Cliente',
        reference: row.comprobante || 'Comprobante',
        branch: row.origen || 'Empresa',
        amount,
        isOverdue: days < 0,
        daysFromToday: days,
      });
    });
  }

  // Filtrar ítems dentro de (vencidos + horizonte seleccionado)
  const itemsInScope = allItems
    .filter((it) => it.daysFromToday <= horizonDays)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  const overdueItems = itemsInScope.filter((it) => it.isOverdue);
  const futureItems = itemsInScope.filter((it) => !it.isOverdue);

  const overdueInflows = round2(
    overdueItems
      .filter((i) => i.direction === 'inflow')
      .reduce((s, i) => s + i.amount, 0)
  );
  const overdueOutflows = round2(
    overdueItems
      .filter((i) => i.direction === 'outflow')
      .reduce((s, i) => s + i.amount, 0)
  );

  const projectedInflows = round2(
    futureItems
      .filter((i) => i.direction === 'inflow')
      .reduce((s, i) => s + i.amount, 0)
  );
  const projectedOutflows = round2(
    futureItems
      .filter((i) => i.direction === 'outflow')
      .reduce((s, i) => s + i.amount, 0)
  );

  // Construir línea de tiempo día por día desde hoy (los vencidos impactan el saldo inicial operativo si se regularizan hoy)
  const bucketMap = new Map<string, CashflowProjectionItem[]>();
  futureItems.forEach((it) => {
    const list = bucketMap.get(it.date) || [];
    list.push(it);
    bucketMap.set(it.date, list);
  });

  const sortedDates = Array.from(bucketMap.keys()).sort((a, b) => a.localeCompare(b));
  let running = round2(startingCash - overdueOutflows + overdueInflows);
  let lowestProjectedBalance = running;
  let lowestBalanceDate: string | null = overdueItems.length > 0 ? todayIso : null;
  let firstNegativeDate: string | null = running < 0 ? todayIso : null;

  const timelineDays: CashflowDayBucket[] = sortedDates.map((date) => {
    const dayItems = bucketMap.get(date) || [];
    const inflows = round2(
      dayItems.filter((i) => i.direction === 'inflow').reduce((s, i) => s + i.amount, 0)
    );
    const outflows = round2(
      dayItems.filter((i) => i.direction === 'outflow').reduce((s, i) => s + i.amount, 0)
    );
    const netDay = round2(inflows - outflows);
    running = round2(running + netDay);
    if (running < lowestProjectedBalance) {
      lowestProjectedBalance = running;
      lowestBalanceDate = date;
    }
    if (running < 0 && !firstNegativeDate) {
      firstNegativeDate = date;
    }
    return {
      date,
      inflows,
      outflows,
      netDay,
      runningBalance: running,
      items: dayItems,
    };
  });

  // Resúmenes por ventana fija (7, 15, 30 días)
  const windows: CashflowWindowSummary[] = [7, 15, 30].map((w) => {
    const inWin = allItems.filter((i) => i.daysFromToday >= 0 && i.daysFromToday <= w);
    const inflows = round2(
      inWin.filter((i) => i.direction === 'inflow').reduce((s, i) => s + i.amount, 0)
    );
    const outflows = round2(
      inWin.filter((i) => i.direction === 'outflow').reduce((s, i) => s + i.amount, 0)
    );
    const netFlow = round2(inflows - outflows);
    return {
      horizonDays: w,
      inflows,
      outflows,
      netFlow,
      projectedBalance: round2(startingCash - overdueOutflows + overdueInflows + netFlow),
      itemsCount: inWin.length,
    };
  });

  // Radar de Alertas ejecutivas
  const alerts: CashflowAlert[] = [];
  if (firstNegativeDate) {
    alerts.push({
      id: 'alert-negative-cash',
      severity: 'critical',
      title: `Posible falta de liquidez el ${firstNegativeDate}`,
      detail: `El saldo proyectado cae a un mínimo de $ ${Math.round(lowestProjectedBalance).toLocaleString('es-AR')} considerando vencimientos pendientes.`,
      amount: lowestProjectedBalance,
    });
  }
  if (overdueOutflows > 0) {
    const overdueOutCount = overdueItems.filter((i) => i.direction === 'outflow').length;
    alerts.push({
      id: 'alert-overdue-payables',
      severity: 'warning',
      title: `${overdueOutCount} obligación(es) vencida(s) a pagar`,
      detail: 'Facturas de proveedores o cheques emitidos con fecha anterior a hoy.',
      amount: overdueOutflows,
    });
  }
  const overdueCards = overdueItems.filter((i) => i.source === 'tarjeta_mp');
  if (overdueCards.length > 0) {
    const amt = round2(overdueCards.reduce((s, i) => s + i.amount, 0));
    alerts.push({
      id: 'alert-overdue-cards',
      severity: 'warning',
      title: `${overdueCards.length} cupón(es) Tarjeta/MP atrasado(s)`,
      detail: 'Ya pasó la fecha estimada de acreditación y siguen marcados como pendientes.',
      amount: amt,
    });
  }
  const checksDue7d = allItems.filter(
    (i) => i.source === 'cheque_emitido' && i.daysFromToday >= 0 && i.daysFromToday <= 7
  );
  if (checksDue7d.length > 0) {
    const amt = round2(checksDue7d.reduce((s, i) => s + i.amount, 0));
    alerts.push({
      id: 'alert-checks-7d',
      severity: 'info',
      title: `${checksDue7d.length} cheque(s) emitido(s) vencen en 7 días`,
      detail: 'Verificá cobertura en cuenta bancaria antes del débito.',
      amount: amt,
    });
  }

  return {
    todayIso,
    horizonDays,
    startingCash,
    overdueInflows,
    overdueOutflows,
    overdueCount: overdueItems.length,
    projectedInflows,
    projectedOutflows,
    netProjectedChange: round2(projectedInflows - projectedOutflows),
    endingCash: running,
    lowestProjectedBalance,
    lowestBalanceDate,
    firstNegativeDate,
    windows,
    timelineDays,
    items: itemsInScope,
    alerts,
  };
}
