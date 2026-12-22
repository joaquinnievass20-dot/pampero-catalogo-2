import {
  AccountingAccount,
  AccountingAccountType,
  AccountingLedgerMovement,
  AccountingManualEntry,
  AccountingReconciliationRecord,
  CRMExpense,
  CRMSale,
  ExpenseInvoiceRecord,
  ExpenseInvoiceRole,
  FinancialCheckRecord,
  PaymentSettlementRecord,
  PettyCashMovement,
  SalesCashWithdrawalRecord,
  SalesHistorialCobroRecord,
} from '../types';
import { getInvoiceEffectivePayments } from './supplierAccountCurrent';

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

export const DEFAULT_ACCOUNTING_ACCOUNTS: AccountingAccount[] = [
  // 1. ACTIVO
  {
    id: 'acc-1-1-01',
    code: '1.1.01',
    name: 'Caja y Efectivo Locales',
    type: 'activo',
    parentGroup: 'Disponibilidades',
    linkedCategories: ['Caja Chica', 'Efectivo', 'Reposición de Caja'],
    active: true,
    isSystem: true,
  },
  {
    id: 'acc-1-1-02',
    code: '1.1.02',
    name: 'Bancos y Transferencias',
    type: 'activo',
    parentGroup: 'Disponibilidades',
    linkedCategories: ['Transferencia', 'Banco'],
    active: true,
    isSystem: true,
  },
  {
    id: 'acc-1-1-03',
    code: '1.1.03',
    name: 'Valores / Cheques a Depositar',
    type: 'activo',
    parentGroup: 'Disponibilidades',
    linkedCategories: ['Cheques Recibidos'],
    active: true,
    isSystem: true,
  },
  {
    id: 'acc-1-1-04',
    code: '1.1.04',
    name: 'Clientes Cuenta Corriente',
    type: 'activo',
    parentGroup: 'Créditos por Ventas',
    linkedCategories: ['Cobro Cliente', 'Cuenta Corriente'],
    active: true,
    isSystem: true,
  },
  // 2. PASIVO
  {
    id: 'acc-2-1-01',
    code: '2.1.01',
    name: 'Proveedores a Pagar (Cta. Cte.)',
    type: 'pasivo',
    parentGroup: 'Deudas Comerciales',
    linkedCategories: ['Proveedores'],
    active: true,
    isSystem: true,
  },
  {
    id: 'acc-2-1-02',
    code: '2.1.02',
    name: 'Cheques Propios Emitidos',
    type: 'pasivo',
    parentGroup: 'Deudas Comerciales',
    linkedCategories: ['Cheques Emitidos'],
    active: true,
    isSystem: true,
  },
  // 4. INGRESOS
  {
    id: 'acc-4-1-01',
    code: '4.1.01',
    name: 'Ventas de Mercadería (Salón y Empresas)',
    type: 'ingreso',
    parentGroup: 'Ingresos Operativos',
    linkedCategories: ['Ventas', 'Ingresos'],
    active: true,
    isSystem: true,
  },
  {
    id: 'acc-4-2-01',
    code: '4.2.01',
    name: 'Otros Ingresos / Recuperos',
    type: 'ingreso',
    parentGroup: 'Otros Ingresos',
    linkedCategories: ['Otros Ingresos'],
    active: true,
    isSystem: true,
  },
  // 5. EGRESOS Y COSTOS
  {
    id: 'acc-5-1-01',
    code: '5.1.01',
    name: 'Compra de Mercadería / Proveedores',
    type: 'egreso',
    parentGroup: 'Costos Directos de Venta',
    linkedCategories: ['Mercadería / Proveedores', 'Compra de Mercadería', 'Mercadería'],
    active: true,
    isSystem: true,
  },
  {
    id: 'acc-5-1-02',
    code: '5.1.02',
    name: 'Fletes, Transporte y Logística',
    type: 'egreso',
    parentGroup: 'Costos Directos de Venta',
    linkedCategories: ['Logística / Fletes', 'Fletes', 'Transporte', 'Envíos'],
    active: true,
    isSystem: true,
  },
  {
    id: 'acc-5-1-03',
    code: '5.1.03',
    name: 'Bordados, Estampados y Personalización',
    type: 'egreso',
    parentGroup: 'Costos Directos de Venta',
    linkedCategories: ['Bordados / Personalización', 'Bordados', 'Estampados', 'Packaging'],
    active: true,
    isSystem: true,
  },
  {
    id: 'acc-5-2-01',
    code: '5.2.01',
    name: 'Alquileres y Expensas',
    type: 'egreso',
    parentGroup: 'Gastos de Estructura (Fijos)',
    linkedCategories: ['Alquiler y expensas', 'Alquiler', 'Expensas'],
    active: true,
    isSystem: true,
  },
  {
    id: 'acc-5-2-02',
    code: '5.2.02',
    name: 'Servicios (Luz, Agua, Gas, Internet)',
    type: 'egreso',
    parentGroup: 'Gastos de Estructura (Fijos)',
    linkedCategories: ['Servicios (Luz / Agua / Gas / Internet)', 'Servicios', 'Luz', 'Internet'],
    active: true,
    isSystem: true,
  },
  {
    id: 'acc-5-2-03',
    code: '5.2.03',
    name: 'Sueldos, Jornales y Cargas Sociales',
    type: 'egreso',
    parentGroup: 'Gastos de Estructura (Fijos)',
    linkedCategories: ['Sueldos y cargas sociales', 'Sueldos', 'RRHH', 'Comisiones'],
    active: true,
    isSystem: true,
  },
  {
    id: 'acc-5-2-04',
    code: '5.2.04',
    name: 'Impuestos, Tasas y Contribuciones',
    type: 'egreso',
    parentGroup: 'Gastos Impositivos y Financieros',
    linkedCategories: ['Impuestos / AFIP / Ingresos Brutos', 'Impuestos', 'AFIP', 'ATM'],
    active: true,
    isSystem: true,
  },
  {
    id: 'acc-5-2-05',
    code: '5.2.05',
    name: 'Marketing, Publicidad y Sistemas',
    type: 'egreso',
    parentGroup: 'Gastos Comerciales y Administrativos',
    linkedCategories: ['Marketing / Publicidad', 'Publicidad', 'Software', 'Sistemas'],
    active: true,
    isSystem: true,
  },
  {
    id: 'acc-5-2-06',
    code: '5.2.06',
    name: 'Mantenimiento, Librería y Gastos Generales',
    type: 'egreso',
    parentGroup: 'Gastos Comerciales y Administrativos',
    linkedCategories: ['Mantenimiento / Limpieza', 'Otros Gastos', 'Varios', 'Gastos Generales'],
    active: true,
    isSystem: true,
  },
  {
    id: 'acc-5-2-07',
    code: '5.2.07',
    name: 'Comisiones Bancarias y Tarjetas',
    type: 'egreso',
    parentGroup: 'Gastos Impositivos y Financieros',
    linkedCategories: ['Comisiones bancarias / Tarjetas', 'Bancos', 'Tarjetas'],
    active: true,
    isSystem: true,
  },
];

export function mergeChartOfAccounts(customAccounts: AccountingAccount[]): AccountingAccount[] {
  const byCode = new Map<string, AccountingAccount>();
  DEFAULT_ACCOUNTING_ACCOUNTS.forEach((acc) => byCode.set(acc.code, acc));
  (customAccounts || []).forEach((acc) => {
    if (acc && acc.code) {
      byCode.set(acc.code, acc);
    }
  });
  return Array.from(byCode.values()).sort((a, b) => a.code.localeCompare(b.code));
}

const normTxt = (s?: string) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export function inferAccountCodeForCategory(
  category?: string,
  role?: ExpenseInvoiceRole,
  accounts: AccountingAccount[] = DEFAULT_ACCOUNTING_ACCOUNTS
): string {
  if (role === 'transporte_flete') return '5.1.02';
  if (role === 'compra_mercaderia') return '5.1.01';

  const catNorm = normTxt(category);
  if (catNorm) {
    // 1. Coincidencia exacta o parcial en linkedCategories
    for (const acc of accounts) {
      if (!acc.active) continue;
      if ((acc.linkedCategories || []).some((lc) => {
        const lcn = normTxt(lc);
        return lcn === catNorm || catNorm.includes(lcn) || lcn.includes(catNorm);
      })) {
        return acc.code;
      }
    }
    // 2. Heurística por palabras clave
    if (catNorm.includes('flete') || catNorm.includes('transporte') || catNorm.includes('logistica') || catNorm.includes('envio')) return '5.1.02';
    if (catNorm.includes('mercaderia') || catNorm.includes('compra') || catNorm.includes('proveedor')) return '5.1.01';
    if (catNorm.includes('bordad') || catNorm.includes('estamp') || catNorm.includes('packaging')) return '5.1.03';
    if (catNorm.includes('alquiler') || catNorm.includes('expensa')) return '5.2.01';
    if (catNorm.includes('luz') || catNorm.includes('agua') || catNorm.includes('gas') || catNorm.includes('internet') || catNorm.includes('servicio')) return '5.2.02';
    if (catNorm.includes('sueldo') || catNorm.includes('salario') || catNorm.includes('carga') || catNorm.includes('rrhh')) return '5.2.03';
    if (catNorm.includes('impuesto') || catNorm.includes('afip') || catNorm.includes('iva') || catNorm.includes('iibb') || catNorm.includes('tasa')) return '5.2.04';
    if (catNorm.includes('marketing') || catNorm.includes('publicidad') || catNorm.includes('meta') || catNorm.includes('google')) return '5.2.05';
    if (catNorm.includes('banco') || catNorm.includes('tarjeta') || catNorm.includes('comision')) return '5.2.07';
  }
  return '5.2.06';
}

export interface BuildAccountingLedgerParams {
  accounts: AccountingAccount[];
  reconciliations: AccountingReconciliationRecord[];
  sales: CRMSale[];
  invoices: ExpenseInvoiceRecord[];
  expenses: CRMExpense[];
  pettyCash: PettyCashMovement[];
  checks: FinancialCheckRecord[];
  paymentSettlements?: PaymentSettlementRecord[];
  clientCollections?: SalesHistorialCobroRecord[];
  cashWithdrawals?: SalesCashWithdrawalRecord[];
  manualEntries?: AccountingManualEntry[];
}

export interface AccountSummaryRow {
  code: string;
  name: string;
  type: AccountingAccountType;
  parentGroup: string;
  movementsCount: number;
  reconciledCount: number;
  totalDebit: number;
  totalCredit: number;
  netBalance: number;
}

/**
 * Consolida automáticamente TODOS los movimientos operativos del negocio
 * (Ventas, Facturas, Pagos de Facturas, Gastos sin factura, Caja Chica y Cheques)
 * en un Libro Contable unificado y conciliable.
 */
export function buildAccountingLedger(
  params: BuildAccountingLedgerParams
): AccountingLedgerMovement[] {
  const chart = mergeChartOfAccounts(params.accounts);
  const accountByCode = new Map<string, AccountingAccount>();
  chart.forEach((a) => accountByCode.set(a.code, a));

  const recById = new Map<string, AccountingReconciliationRecord>();
  (params.reconciliations || []).forEach((r) => recById.set(r.id, r));

  const resolveAccount = (preferredCode?: string, fallbackCategory?: string, role?: ExpenseInvoiceRole) => {
    const code =
      (preferredCode && accountByCode.has(preferredCode) ? preferredCode : undefined) ||
      inferAccountCodeForCategory(fallbackCategory, role, chart);
    return (
      accountByCode.get(code) || {
        id: 'acc-fallback',
        code: '5.2.06',
        name: 'Gastos Generales',
        type: 'egreso' as AccountingAccountType,
        parentGroup: 'Gastos Comerciales y Administrativos',
        active: true,
      }
    );
  };

  const movements: AccountingLedgerMovement[] = [];
  const linkedExpenseIdsFromInvoices = new Set<string>();

  // 1. FACTURAS DE PROVEEDORES / GASTOS (Devengado) + SUS PAGOS
  (params.invoices || []).forEach((inv) => {
    if (inv.status === 'anulada') return;
    if (inv.linkedExpenseId) linkedExpenseIdsFromInvoices.add(inv.linkedExpenseId);
    linkedExpenseIdsFromInvoices.add(`exp-inv-${inv.id}`);

    const amount = Math.max(0, round2(Number(inv.amount) || 0));
    const isCreditNote = inv.invoiceType === 'Nota de Crédito';
    const invMoveId = `acc-inv-${inv.id}`;
    const rec = recById.get(invMoveId);
    const acc = resolveAccount(
      rec?.accountCodeOverride || inv.accountCode,
      inv.category,
      inv.invoiceRole
    );

    // 1A. Asiento de Egreso / Costo (Devengado)
    movements.push({
      id: invMoveId,
      date: inv.issueDate || inv.dueDate || '',
      source: 'factura',
      sourceLabel: 'Factura Proveedor',
      sourceRecordId: inv.id,
      branch: inv.branch || 'Maipú',
      counterparty: inv.supplierOrEntity || 'Proveedor',
      reference: `${inv.invoiceType} #${inv.invoiceNumber}`,
      concept: inv.notes
        ? `${inv.category} · ${inv.notes}`
        : inv.linkedPurchaseInvoiceLabel
        ? `${inv.category} (Flete de ${inv.linkedPurchaseInvoiceLabel})`
        : inv.category,
      category: inv.category || 'Otros Gastos',
      accountCode: acc.code,
      accountName: acc.name,
      accountType: acc.type,
      debit: isCreditNote ? 0 : amount,
      credit: isCreditNote ? amount : 0,
      netImpact: isCreditNote ? amount : -amount,
      reconciled: Boolean(rec?.reconciled),
      reconciledBy: rec?.reconciledBy,
      reconciledAt: rec?.reconciledAt,
      reconciliationNote: rec?.note,
    });

    // 1B. Contrapartida de Pasivo en 2.1.01 Proveedores a Pagar (Partida Doble real)
    if (amount > 0) {
      const liabMoveId = `acc-inv-pasivo-${inv.id}`;
      const liabRec = recById.get(liabMoveId);
      const liabAcc = resolveAccount(liabRec?.accountCodeOverride || '2.1.01', 'Proveedores');
      movements.push({
        id: liabMoveId,
        date: inv.issueDate || inv.dueDate || '',
        source: 'pasivo_proveedor',
        sourceLabel: isCreditNote ? 'NC Proveedor (Pasivo)' : 'Deuda Proveedor (Pasivo)',
        sourceRecordId: inv.id,
        branch: inv.branch || 'Maipú',
        counterparty: inv.supplierOrEntity || 'Proveedor',
        reference: `${inv.invoiceType} #${inv.invoiceNumber}`,
        concept: isCreditNote
          ? `Descuento saldo proveedor · ${inv.category}`
          : `Obligación generada · Vto. ${inv.dueDate || inv.issueDate}`,
        category: 'Proveedores a Pagar',
        accountCode: liabAcc.code,
        accountName: liabAcc.name,
        accountType: liabAcc.type,
        debit: isCreditNote ? amount : 0,
        credit: isCreditNote ? 0 : amount,
        netImpact: isCreditNote ? amount : -amount,
        reconciled: Boolean(liabRec?.reconciled),
        reconciledBy: liabRec?.reconciledBy,
        reconciledAt: liabRec?.reconciledAt,
        reconciliationNote: liabRec?.note,
      });
    }

    // 1C. Pagos registrados (Parciales o Totales) -> Cancela 2.1.01 (Debe) y sale de Tesorería (Haber)
    const payments = getInvoiceEffectivePayments(inv);
    payments.forEach((pay) => {
      const payAmt = Math.max(0, round2(Number(pay.amount) || 0));
      if (!(payAmt > 0)) return;
      const payMoveId = `acc-invpay-${inv.id}-${pay.id}`;
      const payRec = recById.get(payMoveId);
      const isCheckMethod = pay.method === 'Cheque' || pay.method === 'Echeq';
      const defaultPayAccount =
        pay.method === 'Efectivo' || pay.method === 'Caja Chica'
          ? '1.1.01'
          : isCheckMethod
          ? '2.1.02'
          : '1.1.02';
      const payAcc = resolveAccount(payRec?.accountCodeOverride || defaultPayAccount, 'Proveedores');

      movements.push({
        id: payMoveId,
        date: pay.date || inv.paidDate || inv.issueDate || '',
        source: 'pago_factura',
        sourceLabel: 'Pago a Proveedor',
        sourceRecordId: inv.id,
        branch: inv.branch || 'Maipú',
        counterparty: inv.supplierOrEntity || 'Proveedor',
        reference: `Pago ${inv.invoiceType} #${inv.invoiceNumber} (${pay.method})`,
        concept: pay.notes || `Cancelación ${inv.invoiceNumber} por ${pay.method}`,
        category: 'Pago Proveedores',
        accountCode: payAcc.code,
        accountName: payAcc.name,
        accountType: payAcc.type,
        debit: 0,
        credit: payAmt,
        netImpact: -payAmt,
        reconciled: Boolean(payRec?.reconciled),
        reconciledBy: payRec?.reconciledBy,
        reconciledAt: payRec?.reconciledAt,
        reconciliationNote: payRec?.note,
      });

      // Cancelación del Pasivo en 2.1.01 Proveedores a Pagar (Debe)
      const cancelLiabId = `acc-invpay-pasivo-${inv.id}-${pay.id}`;
      const cancelRec = recById.get(cancelLiabId);
      const liabAcc = resolveAccount(cancelRec?.accountCodeOverride || '2.1.01', 'Proveedores');
      movements.push({
        id: cancelLiabId,
        date: pay.date || inv.paidDate || inv.issueDate || '',
        source: 'pasivo_proveedor',
        sourceLabel: 'Cancelación Deuda Prov.',
        sourceRecordId: inv.id,
        branch: inv.branch || 'Maipú',
        counterparty: inv.supplierOrEntity || 'Proveedor',
        reference: `Cancelación ${inv.invoiceType} #${inv.invoiceNumber}`,
        concept: `Baja pasivo por pago (${pay.method})`,
        category: 'Proveedores a Pagar',
        accountCode: liabAcc.code,
        accountName: liabAcc.name,
        accountType: liabAcc.type,
        debit: payAmt,
        credit: 0,
        netImpact: payAmt,
        reconciled: Boolean(cancelRec?.reconciled),
        reconciledBy: cancelRec?.reconciledBy,
        reconciledAt: cancelRec?.reconciledAt,
        reconciliationNote: cancelRec?.note,
      });
    });
  });

  // 2. GASTOS DIRECTOS SIN FACTURA (evitando duplicar los sincronizados desde facturas)
  (params.expenses || []).forEach((exp) => {
    if (linkedExpenseIdsFromInvoices.has(exp.id)) return;
    const amount = Math.max(0, round2(Number(exp.amount) || 0));
    if (!(amount > 0)) return;

    const moveId = `acc-exp-${exp.id}`;
    const rec = recById.get(moveId);
    const acc = resolveAccount(rec?.accountCodeOverride || exp.accountCode, exp.category);

    movements.push({
      id: moveId,
      date: exp.date || '',
      source: 'gasto',
      sourceLabel: 'Gasto Operativo',
      sourceRecordId: exp.id,
      branch: exp.branch || 'Maipú',
      counterparty: exp.directAllocation?.transportOrConcept || exp.category || 'Gasto',
      reference: exp.type || 'Gasto',
      concept: exp.detail || exp.category || 'Gasto registrado',
      category: exp.category || 'Otros Gastos',
      accountCode: acc.code,
      accountName: acc.name,
      accountType: acc.type,
      debit: amount,
      credit: 0,
      netImpact: -amount,
      reconciled: Boolean(rec?.reconciled),
      reconciledBy: rec?.reconciledBy,
      reconciledAt: rec?.reconciledAt,
      reconciliationNote: rec?.note,
    });
  });

  // 3. VENTAS CONSOLIDADAS (Ingresos)
  (params.sales || []).forEach((sale) => {
    const amount = Math.max(0, round2(Number(sale.amount ?? sale.totalDaily) || 0));
    if (!(amount > 0)) return;
    const moveId = `acc-sale-${sale.id}`;
    const rec = recById.get(moveId);
    const acc = resolveAccount(rec?.accountCodeOverride || '4.1.01', 'Ventas');

    movements.push({
      id: moveId,
      date: sale.date || '',
      source: 'venta',
      sourceLabel: 'Ventas',
      sourceRecordId: sale.id,
      branch: sale.branch || 'Maipú',
      counterparty: `Ventas ${sale.branch || ''}`.trim(),
      reference: sale.period || 'Cierre Diario',
      concept: sale.detail || `Facturación ${sale.branch || 'Local'}`,
      category: 'Ventas',
      accountCode: acc.code,
      accountName: acc.name,
      accountType: acc.type,
      debit: 0,
      credit: amount,
      netImpact: amount,
      reconciled: Boolean(rec?.reconciled),
      reconciledBy: rec?.reconciledBy,
      reconciledAt: rec?.reconciledAt,
      reconciliationNote: rec?.note,
    });
  });

  // 4. CAJA CHICA (Evita doble conteo si el egreso nació automáticamente de un pago de factura)
  (params.pettyCash || []).forEach((pc) => {
    const amount = Math.max(0, round2(Number(pc.amount) || 0));
    if (!(amount > 0)) return;
    const isLinkedInvoicePayment =
      String(pc.id || '').startsWith('pc-inv-') ||
      (pc.movementType === 'egreso' &&
        String(pc.category || '').toLowerCase().includes('pago de factura'));
    if (isLinkedInvoicePayment) {
      return; // Ya está contabilizado en la factura (5.x.xx) y su pago (1.1.01)
    }

    const moveId = `acc-pc-${pc.id}`;
    const rec = recById.get(moveId);
    const isIngreso = pc.movementType === 'ingreso';
    const acc = resolveAccount(
      rec?.accountCodeOverride || (isIngreso ? '1.1.01' : undefined),
      isIngreso ? 'Caja Chica' : pc.category
    );

    movements.push({
      id: moveId,
      date: pc.date || '',
      source: 'caja_chica',
      sourceLabel: isIngreso ? 'Caja Chica (+)' : 'Caja Chica (-)',
      sourceRecordId: pc.id,
      branch: pc.branch || 'Maipú',
      counterparty: pc.responsible || 'Caja Chica',
      reference: pc.receiptNumber ? `Comp. #${pc.receiptNumber}` : 'Caja Chica',
      concept: pc.concept || pc.category || 'Movimiento de caja chica',
      category: pc.category || 'Caja Chica',
      accountCode: acc.code,
      accountName: acc.name,
      accountType: acc.type,
      debit: isIngreso ? 0 : amount,
      credit: isIngreso ? amount : 0,
      netImpact: isIngreso ? amount : -amount,
      reconciled: Boolean(rec?.reconciled),
      reconciledBy: rec?.reconciledBy,
      reconciledAt: rec?.reconciledAt,
      reconciliationNote: rec?.note,
    });
  });

  // 5. CHEQUES (activos / cobrados / debitados; excluye anulados y rechazados)
  (params.checks || []).forEach((chk) => {
    if (chk.status === 'anulado' || chk.status === 'rechazado') return;
    const amount = Math.max(0, round2(Number(chk.amount) || 0));
    if (!(amount > 0)) return;
    const moveId = `acc-chk-${chk.id}`;
    const rec = recById.get(moveId);
    const isReceived = chk.direction === 'recibido';
    const acc = resolveAccount(
      rec?.accountCodeOverride || (isReceived ? '1.1.03' : '2.1.02'),
      isReceived ? 'Cheques Recibidos' : 'Cheques Emitidos'
    );

    movements.push({
      id: moveId,
      date: chk.dueDate || chk.issueDate || '',
      source: 'cheque',
      sourceLabel: isReceived ? 'Cheque Recibido' : 'Cheque Emitido',
      sourceRecordId: chk.id,
      branch: chk.branch || 'Maipú',
      counterparty: chk.partyName || 'Tercero',
      reference: `${chk.bank} #${chk.checkNumber}`,
      concept: `${chk.checkMode.toUpperCase()} · Estado: ${chk.status.replace(/_/g, ' ')}`,
      category: isReceived ? 'Cheques Recibidos' : 'Cheques Emitidos',
      accountCode: acc.code,
      accountName: acc.name,
      accountType: acc.type,
      debit: isReceived ? 0 : amount,
      credit: isReceived ? amount : 0,
      netImpact: isReceived ? amount : -amount,
      reconciled: Boolean(rec?.reconciled),
      reconciledBy: rec?.reconciledBy,
      reconciledAt: rec?.reconciledAt,
      reconciliationNote: rec?.note,
    });
  });

  // 6. COMISIONES Y COSTOS FINANCIEROS DE TARJETAS / MERCADO PAGO
  (params.paymentSettlements || []).forEach((st) => {
    if (st.status === 'rechazado') return;
    if (st.linkedExpenseId && (params.expenses || []).some((e) => e.id === st.linkedExpenseId)) {
      return; // Evita doble conteo si ya se sincronizó como gasto en CRMExpense
    }
    const feeCost = Math.max(0, round2(Number(st.totalFeeCost) || 0));
    if (!(feeCost > 0)) return;

    const moveId = `acc-payfee-${st.id}`;
    const rec = recById.get(moveId);
    const acc = resolveAccount(rec?.accountCodeOverride || '5.2.07', 'Comisiones bancarias / Tarjetas');

    movements.push({
      id: moveId,
      date: st.actualSettlementDate || st.expectedSettlementDate || st.saleDate || '',
      source: 'cobro_tarjeta_mp',
      sourceLabel: 'Comisión Tarjeta / MP',
      sourceRecordId: st.id,
      branch: st.branch || 'Maipú',
      counterparty: st.providerName || st.cardOrBrand || 'Tarjeta / MP',
      reference: `${st.cardOrBrand} · Lote ${st.batchOrCouponNumber || 'S/N'}`,
      concept: `Costo financiero s/ bruto $${Math.round(st.grossAmount).toLocaleString('es-AR')} (Arancel ${st.commissionPct}% + IVA + Ret. ${st.taxRetentionPct}%)`,
      category: 'Comisiones bancarias / Tarjetas',
      accountCode: acc.code,
      accountName: acc.name,
      accountType: acc.type,
      debit: feeCost,
      credit: 0,
      netImpact: -feeCost,
      reconciled: Boolean(rec?.reconciled),
      reconciledBy: rec?.reconciledBy,
      reconciledAt: rec?.reconciledAt,
      reconciliationNote: rec?.note,
    });
  });

  // 7. COBROS DE CUENTA CORRIENTE CLIENTES (Historial de Cobros -> Ingreso a Tesorería / Baja 1.1.04)
  (params.clientCollections || []).forEach((col) => {
    const amount = Math.max(0, round2(Number(col.monto) || 0));
    if (!(amount > 0)) return;
    const moveId = `acc-clicol-${col.id}`;
    if (col.recordType === 'anulada') return;
    const rec = recById.get(moveId);
    const medio = String(col.medioPago || 'Transferencia').toLowerCase();
    const defaultCode = medio.includes('efectivo')
      ? '1.1.01'
      : medio.includes('cheque')
      ? '1.1.03'
      : '1.1.02';
    const acc = resolveAccount(rec?.accountCodeOverride || defaultCode, 'Cobro Cliente');
    const dateIso =
      (col.fechaPagoIso && /^\d{4}-\d{2}-\d{2}/.test(col.fechaPagoIso)
        ? col.fechaPagoIso.slice(0, 10)
        : '') ||
      (col.fechaPago && /^\d{2}\/\d{2}\/\d{4}$/.test(col.fechaPago)
        ? col.fechaPago.split('/').reverse().join('-')
        : '');

    movements.push({
      id: moveId,
      date: dateIso,
      source: 'cobro_cliente',
      sourceLabel: 'Cobro Cta. Cte. Cliente',
      sourceRecordId: col.id,
      branch: col.origen || 'Empresa',
      counterparty: col.cliente || 'Cliente',
      reference: col.comprobante ? `Cobro ${col.comprobante}` : 'Cobro Cta. Cte.',
      concept: `Cobro por ${col.medioPago || 'Transferencia'}${col.observaciones ? ` · ${col.observaciones}` : ''}`,
      category: 'Cobro Clientes',
      accountCode: acc.code,
      accountName: acc.name,
      accountType: acc.type,
      debit: amount,
      credit: 0,
      netImpact: amount,
      reconciled: Boolean(rec?.reconciled),
      reconciledBy: rec?.reconciledBy,
      reconciledAt: rec?.reconciledAt,
      reconciliationNote: rec?.note,
    });
  });

  // 8. RETIROS DE EFECTIVO FIRMADOS DE SUCURSALES (Tesorería / Traspaso a Administración)
  (params.cashWithdrawals || []).forEach((wd) => {
    if (wd.status !== 'confirmado' && wd.status !== 'entregado') return;
    const amount = Math.max(0, round2(Number(wd.amount) || 0));
    if (!(amount > 0)) return;
    const moveId = `acc-wd-${wd.id}`;
    const rec = recById.get(moveId);
    const acc = resolveAccount(rec?.accountCodeOverride || '1.1.01', 'Caja Chica');

    movements.push({
      id: moveId,
      date: wd.dateIso || '',
      source: 'retiro_efectivo',
      sourceLabel: 'Retiro Efectivo Local',
      sourceRecordId: wd.id,
      branch: wd.local || 'Maipú',
      counterparty: wd.deliveredTo || wd.confirmedBy || wd.responsible || 'Administración',
      reference: `Retiro ${wd.status.toUpperCase()}`,
      concept: `${wd.concept || 'Retiro de efectivo de caja'}${wd.confirmedBy ? ` · Recibido por ${wd.confirmedBy}` : ''}`,
      category: 'Retiro Efectivo',
      accountCode: acc.code,
      accountName: acc.name,
      accountType: acc.type,
      debit: amount,
      credit: 0,
      netImpact: amount,
      reconciled: Boolean(rec?.reconciled),
      reconciledBy: rec?.reconciledBy,
      reconciledAt: rec?.reconciledAt,
      reconciliationNote: rec?.note,
    });
  });

  // 9. ASIENTOS CONTABLES MANUALES / AJUSTES (Partida Doble directa: Debe + Haber)
  (params.manualEntries || []).forEach((entry) => {
    const amount = Math.max(0, round2(Number(entry.amount) || 0));
    if (!(amount > 0)) return;

    const debitMoveId = `acc-man-deb-${entry.id}`;
    const debitRec = recById.get(debitMoveId);
    const debitAcc = resolveAccount(
      debitRec?.accountCodeOverride || entry.debitAccountCode || '5.2.05',
      entry.concept
    );
    movements.push({
      id: debitMoveId,
      date: entry.date || '',
      source: 'asiento_manual',
      sourceLabel: 'Asiento Manual',
      sourceRecordId: entry.id,
      branch: entry.branch || 'Todas',
      counterparty: entry.counterparty || 'Ajuste Contable',
      reference: entry.reference || `AS-${entry.id.slice(-5).toUpperCase()}`,
      concept: `${entry.concept}${entry.notes ? ` · ${entry.notes}` : ''} (Debe)`,
      category: 'Asiento Manual',
      accountCode: debitAcc.code,
      accountName: debitAcc.name,
      accountType: debitAcc.type,
      debit: amount,
      credit: 0,
      netImpact:
        debitAcc.type === 'egreso' ? -amount : debitAcc.type === 'activo' ? amount : -amount,
      reconciled: Boolean(debitRec?.reconciled),
      reconciledBy: debitRec?.reconciledBy,
      reconciledAt: debitRec?.reconciledAt,
      reconciliationNote: debitRec?.note,
    });

    const creditMoveId = `acc-man-cre-${entry.id}`;
    const creditRec = recById.get(creditMoveId);
    const creditAcc = resolveAccount(
      creditRec?.accountCodeOverride || entry.creditAccountCode || '1.1.02',
      entry.concept
    );
    movements.push({
      id: creditMoveId,
      date: entry.date || '',
      source: 'asiento_manual',
      sourceLabel: 'Asiento Manual',
      sourceRecordId: entry.id,
      branch: entry.branch || 'Todas',
      counterparty: entry.counterparty || 'Ajuste Contable',
      reference: entry.reference || `AS-${entry.id.slice(-5).toUpperCase()}`,
      concept: `${entry.concept}${entry.notes ? ` · ${entry.notes}` : ''} (Haber)`,
      category: 'Asiento Manual',
      accountCode: creditAcc.code,
      accountName: creditAcc.name,
      accountType: creditAcc.type,
      debit: 0,
      credit: amount,
      netImpact:
        creditAcc.type === 'ingreso' || creditAcc.type === 'patrimonio'
          ? amount
          : -amount,
      reconciled: Boolean(creditRec?.reconciled),
      reconciledBy: creditRec?.reconciledBy,
      reconciledAt: creditRec?.reconciledAt,
      reconciliationNote: creditRec?.note,
    });
  });

  return movements.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.id.localeCompare(b.id));
}

export function summarizeLedgerByAccount(
  movements: AccountingLedgerMovement[],
  accounts: AccountingAccount[]
): AccountSummaryRow[] {
  const chart = mergeChartOfAccounts(accounts);
  const byCode = new Map<string, AccountSummaryRow>();

  chart.forEach((acc) => {
    byCode.set(acc.code, {
      code: acc.code,
      name: acc.name,
      type: acc.type,
      parentGroup: acc.parentGroup,
      movementsCount: 0,
      reconciledCount: 0,
      totalDebit: 0,
      totalCredit: 0,
      netBalance: 0,
    });
  });

  movements.forEach((m) => {
    let row = byCode.get(m.accountCode);
    if (!row) {
      row = {
        code: m.accountCode,
        name: m.accountName,
        type: m.accountType,
        parentGroup: 'Otras Cuentas',
        movementsCount: 0,
        reconciledCount: 0,
        totalDebit: 0,
        totalCredit: 0,
        netBalance: 0,
      };
      byCode.set(m.accountCode, row);
    }
    row.movementsCount += 1;
    if (m.reconciled) row.reconciledCount += 1;
    row.totalDebit = round2(row.totalDebit + m.debit);
    row.totalCredit = round2(row.totalCredit + m.credit);
    if (row.type === 'pasivo' || row.type === 'ingreso' || row.type === 'patrimonio') {
      row.netBalance = round2(row.totalCredit - row.totalDebit);
    } else {
      row.netBalance = round2(row.totalDebit - row.totalCredit);
    }
  });

  return Array.from(byCode.values()).sort((a, b) => a.code.localeCompare(b.code));
}

export interface ProfitAndLossLine {
  code: string;
  name: string;
  parentGroup: string;
  amount: number;
  pctOfRevenue: number;
  movementsCount: number;
}

export interface ProfitAndLossStatement {
  revenueLines: ProfitAndLossLine[];
  totalRevenue: number;
  directCostLines: ProfitAndLossLine[];
  totalDirectCosts: number;
  grossMargin: number;
  grossMarginPct: number;
  operatingExpenseLines: ProfitAndLossLine[];
  totalOperatingExpenses: number;
  operatingResult: number;
  operatingMarginPct: number;
  financialExpenseLines: ProfitAndLossLine[];
  totalFinancialExpenses: number;
  netResult: number;
  netMarginPct: number;
}

/**
 * Construye el Estado de Resultados (Cuadro de Resultados / P&L) estructurado
 * a partir del libro filtrado y el plan de cuentas.
 */
export function buildProfitAndLossStatement(
  movements: AccountingLedgerMovement[],
  accounts: AccountingAccount[]
): ProfitAndLossStatement {
  const summary = summarizeLedgerByAccount(movements, accounts).filter(
    (row) => row.movementsCount > 0
  );

  const isFinancialAccount = (row: AccountSummaryRow): boolean => {
    const hay = `${row.code} ${row.name} ${row.parentGroup}`.toLowerCase();
    return (
      row.code === '5.2.06' ||
      hay.includes('comision') ||
      hay.includes('comisión') ||
      hay.includes('financier') ||
      hay.includes('arancel') ||
      hay.includes('bancar') ||
      hay.includes('interés') ||
      hay.includes('interes')
    );
  };

  const revenueRows = summary.filter((r) => r.type === 'ingreso');
  const expenseRows = summary.filter((r) => r.type === 'egreso');

  const directRows = expenseRows.filter(
    (r) =>
      r.code.startsWith('5.1') ||
      r.parentGroup.toLowerCase().includes('directo') ||
      r.parentGroup.toLowerCase().includes('mercader')
  );
  const directCodes = new Set(directRows.map((r) => r.code));

  const financialRows = expenseRows.filter(
    (r) => !directCodes.has(r.code) && isFinancialAccount(r)
  );
  const financialCodes = new Set(financialRows.map((r) => r.code));

  const operatingRows = expenseRows.filter(
    (r) => !directCodes.has(r.code) && !financialCodes.has(r.code)
  );

  const totalRevenue = round2(revenueRows.reduce((s, r) => s + r.netBalance, 0));
  const totalDirectCosts = round2(directRows.reduce((s, r) => s + r.netBalance, 0));
  const grossMargin = round2(totalRevenue - totalDirectCosts);
  const grossMarginPct =
    totalRevenue > 0 ? round2((grossMargin / totalRevenue) * 100) : 0;

  const totalOperatingExpenses = round2(
    operatingRows.reduce((s, r) => s + r.netBalance, 0)
  );
  const operatingResult = round2(grossMargin - totalOperatingExpenses);
  const operatingMarginPct =
    totalRevenue > 0 ? round2((operatingResult / totalRevenue) * 100) : 0;

  const totalFinancialExpenses = round2(
    financialRows.reduce((s, r) => s + r.netBalance, 0)
  );
  const netResult = round2(operatingResult - totalFinancialExpenses);
  const netMarginPct =
    totalRevenue > 0 ? round2((netResult / totalRevenue) * 100) : 0;

  const toLine = (r: AccountSummaryRow): ProfitAndLossLine => ({
    code: r.code,
    name: r.name,
    parentGroup: r.parentGroup,
    amount: round2(r.netBalance),
    pctOfRevenue: totalRevenue > 0 ? round2((r.netBalance / totalRevenue) * 100) : 0,
    movementsCount: r.movementsCount,
  });

  return {
    revenueLines: revenueRows.map(toLine),
    totalRevenue,
    directCostLines: directRows.map(toLine),
    totalDirectCosts,
    grossMargin,
    grossMarginPct,
    operatingExpenseLines: operatingRows.map(toLine),
    totalOperatingExpenses,
    operatingResult,
    operatingMarginPct,
    financialExpenseLines: financialRows.map(toLine),
    totalFinancialExpenses,
    netResult,
    netMarginPct,
  };
}
