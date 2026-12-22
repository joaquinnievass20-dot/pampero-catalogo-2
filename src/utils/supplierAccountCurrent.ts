import { ExpenseInvoiceRecord, InvoicePaymentRecord } from '../types';
import { normalizeCuitDigits, normalizeSupplierProfileKey } from './supplierCostProfiles';

export interface InvoiceBalanceSnapshot {
  invoice: ExpenseInvoiceRecord;
  isCreditNote: boolean;
  signedAmount: number;
  paidAmount: number;
  remainingBalance: number;
  paymentState: 'pagada' | 'parcial' | 'pendiente' | 'anulada';
  daysUntilDue: number | null;
  isOverdue: boolean;
  isDueSoon: boolean;
  payments: InvoicePaymentRecord[];
}

export interface SupplierAccountSummary {
  key: string;
  supplierName: string;
  cuit?: string;
  invoiceCount: number;
  pendingCount: number;
  overdueCount: number;
  totalBilled: number; // Facturas + ND - NC
  totalPaid: number;
  totalBalance: number; // Saldo pendiente a pagar
  overdueBalance: number;
  dueSoonBalance: number;
  nextDueDate?: string;
  invoices: InvoiceBalanceSnapshot[];
}

export interface SupplierAccountCurrentOverview {
  suppliers: SupplierAccountSummary[];
  totals: {
    supplierCount: number;
    pendingInvoicesCount: number;
    overdueInvoicesCount: number;
    totalBilled: number;
    totalPaid: number;
    totalBalance: number;
    overdueBalance: number;
    dueSoonBalance: number;
  };
}

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

export function getInvoiceEffectivePayments(invoice: ExpenseInvoiceRecord): InvoicePaymentRecord[] {
  if (Array.isArray(invoice.payments) && invoice.payments.length > 0) {
    return invoice.payments;
  }
  if (invoice.status === 'pagada' && Number(invoice.amount) > 0) {
    return [
      {
        id: `legacy-pay-${invoice.id}`,
        date: invoice.paidDate || invoice.dueDate || invoice.issueDate,
        amount: round2(Number(invoice.amount) || 0),
        method: invoice.paymentMethod || 'Transferencia',
        notes: 'Pago total registrado',
        createdAt: invoice.updatedAt || invoice.createdAt || new Date().toISOString(),
      },
    ];
  }
  return [];
}

export function computeInvoiceBalance(
  invoice: ExpenseInvoiceRecord,
  todayIso: string = new Date().toISOString().split('T')[0]
): InvoiceBalanceSnapshot {
  const isCreditNote = invoice.invoiceType === 'Nota de Crédito';
  const absAmount = Math.max(0, round2(Number(invoice.amount) || 0));
  const signedAmount = isCreditNote ? -absAmount : absAmount;

  if (invoice.status === 'anulada') {
    return {
      invoice,
      isCreditNote,
      signedAmount: 0,
      paidAmount: 0,
      remainingBalance: 0,
      paymentState: 'anulada',
      daysUntilDue: null,
      isOverdue: false,
      isDueSoon: false,
      payments: getInvoiceEffectivePayments(invoice),
    };
  }

  const payments = getInvoiceEffectivePayments(invoice);
  const sumPayments = round2(payments.reduce((acc, p) => acc + Math.max(0, Number(p.amount) || 0), 0));

  let paidAmount = 0;
  if (isCreditNote) {
    paidAmount = 0;
  } else if (invoice.status === 'pagada') {
    paidAmount = Math.max(sumPayments, absAmount);
  } else if (sumPayments > 0) {
    paidAmount = Math.min(absAmount, sumPayments);
  } else if (typeof invoice.paidAmount === 'number' && invoice.paidAmount > 0) {
    paidAmount = Math.min(absAmount, round2(invoice.paidAmount));
  }

  const remainingBalance = isCreditNote
    ? -absAmount
    : Math.max(0, round2(absAmount - paidAmount));

  const paymentState: InvoiceBalanceSnapshot['paymentState'] = isCreditNote
    ? 'pagada'
    : remainingBalance <= 0.01
    ? 'pagada'
    : paidAmount > 0.01
    ? 'parcial'
    : 'pendiente';

  let daysUntilDue: number | null = null;
  if (invoice.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(invoice.dueDate)) {
    const tToday = new Date(`${todayIso}T00:00:00Z`).getTime();
    const tDue = new Date(`${invoice.dueDate}T00:00:00Z`).getTime();
    if (!isNaN(tToday) && !isNaN(tDue)) {
      daysUntilDue = Math.round((tDue - tToday) / (1000 * 60 * 60 * 24));
    }
  }

  const notifyWindow = typeof invoice.notifyDaysBefore === 'number' ? invoice.notifyDaysBefore : 7;
  const isOverdue = !isCreditNote && remainingBalance > 0.01 && daysUntilDue !== null && daysUntilDue < 0;
  const isDueSoon =
    !isCreditNote &&
    remainingBalance > 0.01 &&
    daysUntilDue !== null &&
    daysUntilDue >= 0 &&
    daysUntilDue <= Math.max(notifyWindow, 7);

  return {
    invoice,
    isCreditNote,
    signedAmount,
    paidAmount: round2(paidAmount),
    remainingBalance: round2(remainingBalance),
    paymentState,
    daysUntilDue,
    isOverdue,
    isDueSoon,
    payments,
  };
}

/**
 * Aplica un nuevo pago (parcial o total) a una factura, recalculando `paidAmount`, `payments` y `status`.
 */
export function applyPaymentToInvoice(
  invoice: ExpenseInvoiceRecord,
  payment: Omit<InvoicePaymentRecord, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
): ExpenseInvoiceRecord {
  const existing = Array.isArray(invoice.payments)
    ? [...invoice.payments]
    : invoice.status === 'pagada'
    ? getInvoiceEffectivePayments(invoice)
    : [];

  const payAmount = Math.max(0, round2(Number(payment.amount) || 0));
  const newPayment: InvoicePaymentRecord = {
    id: payment.id || `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    date: payment.date || new Date().toISOString().split('T')[0],
    amount: payAmount,
    method: payment.method || 'Transferencia',
    ...(payment.reference ? { reference: payment.reference.trim() } : {}),
    ...(payment.notes ? { notes: payment.notes.trim() } : {}),
    ...(payment.registeredBy ? { registeredBy: payment.registeredBy } : {}),
    createdAt: payment.createdAt || new Date().toISOString(),
  };

  const nextPayments = [...existing, newPayment];
  const totalPaid = round2(nextPayments.reduce((acc, p) => acc + Math.max(0, Number(p.amount) || 0), 0));
  const invoiceTotal = Math.max(0, round2(Number(invoice.amount) || 0));
  const isFullyPaid = totalPaid >= invoiceTotal - 0.01;

  return {
    ...invoice,
    payments: nextPayments,
    paidAmount: Math.min(invoiceTotal, totalPaid),
    status: isFullyPaid ? 'pagada' : 'pendiente',
    paidDate: isFullyPaid ? newPayment.date : invoice.paidDate,
    paymentMethod: newPayment.method,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Construye la Cuenta Corriente consolidada de Proveedores/Facturas.
 */
export function buildSupplierAccountCurrent(
  invoices: ExpenseInvoiceRecord[],
  todayIso: string = new Date().toISOString().split('T')[0]
): SupplierAccountCurrentOverview {
  const map = new Map<string, SupplierAccountSummary>();

  invoices.forEach((inv) => {
    if (inv.status === 'anulada') return;
    const snap = computeInvoiceBalance(inv, todayIso);
    const cuitDigits = normalizeCuitDigits(inv.cuit);
    const nameKey = normalizeSupplierProfileKey(inv.supplierOrEntity || 'Sin proveedor');
    const groupKey = cuitDigits.length >= 10 ? `cuit:${cuitDigits}` : `name:${nameKey || 'sin-proveedor'}`;

    let group = map.get(groupKey);
    if (!group) {
      group = {
        key: groupKey,
        supplierName: inv.supplierOrEntity || 'Sin proveedor',
        cuit: inv.cuit || undefined,
        invoiceCount: 0,
        pendingCount: 0,
        overdueCount: 0,
        totalBilled: 0,
        totalPaid: 0,
        totalBalance: 0,
        overdueBalance: 0,
        dueSoonBalance: 0,
        nextDueDate: undefined,
        invoices: [],
      };
      map.set(groupKey, group);
    }

    if (!group.cuit && inv.cuit) group.cuit = inv.cuit;
    group.invoiceCount += 1;
    group.totalBilled = round2(group.totalBilled + snap.signedAmount);
    group.totalPaid = round2(group.totalPaid + snap.paidAmount);
    group.totalBalance = round2(group.totalBalance + snap.remainingBalance);

    if (!snap.isCreditNote && snap.remainingBalance > 0.01) {
      group.pendingCount += 1;
      if (snap.isOverdue) {
        group.overdueCount += 1;
        group.overdueBalance = round2(group.overdueBalance + snap.remainingBalance);
      } else if (snap.isDueSoon) {
        group.dueSoonBalance = round2(group.dueSoonBalance + snap.remainingBalance);
      }
      if (inv.dueDate && (!group.nextDueDate || inv.dueDate < group.nextDueDate)) {
        group.nextDueDate = inv.dueDate;
      }
    }

    group.invoices.push(snap);
  });

  const suppliers = Array.from(map.values())
    .map((g) => ({
      ...g,
      // Si las notas de crédito superan facturas pendientes, el saldo nunca queda negativo raro si no corresponde, pero se muestra el neto real
      totalBalance: round2(g.totalBalance),
      invoices: [...g.invoices].sort((a, b) =>
        (a.invoice.dueDate || a.invoice.issueDate || '').localeCompare(
          b.invoice.dueDate || b.invoice.issueDate || ''
        )
      ),
    }))
    .sort((a, b) => b.totalBalance - a.totalBalance || b.totalBilled - a.totalBilled);

  const totals = suppliers.reduce(
    (acc, s) => ({
      supplierCount: acc.supplierCount + 1,
      pendingInvoicesCount: acc.pendingInvoicesCount + s.pendingCount,
      overdueInvoicesCount: acc.overdueInvoicesCount + s.overdueCount,
      totalBilled: round2(acc.totalBilled + s.totalBilled),
      totalPaid: round2(acc.totalPaid + s.totalPaid),
      totalBalance: round2(acc.totalBalance + s.totalBalance),
      overdueBalance: round2(acc.overdueBalance + s.overdueBalance),
      dueSoonBalance: round2(acc.dueSoonBalance + s.dueSoonBalance),
    }),
    {
      supplierCount: 0,
      pendingInvoicesCount: 0,
      overdueInvoicesCount: 0,
      totalBilled: 0,
      totalPaid: 0,
      totalBalance: 0,
      overdueBalance: 0,
      dueSoonBalance: 0,
    }
  );

  return { suppliers, totals };
}
