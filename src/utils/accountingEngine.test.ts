import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAccountingLedger,
  buildProfitAndLossStatement,
  DEFAULT_ACCOUNTING_ACCOUNTS,
  inferAccountCodeForCategory,
  summarizeLedgerByAccount,
} from './accountingEngine';
import type {
  AccountingManualEntry,
  AccountingReconciliationRecord,
  CRMExpense,
  CRMSale,
  ExpenseInvoiceRecord,
  FinancialCheckRecord,
  PettyCashMovement,
} from '../types';

describe('accountingEngine', () => {
  it('infiere cuenta contable correcta por rol y categoría', () => {
    assert.equal(inferAccountCodeForCategory('Cualquiera', 'transporte_flete'), '5.1.02');
    assert.equal(inferAccountCodeForCategory('Alquiler y expensas'), '5.2.01');
    assert.equal(inferAccountCodeForCategory('Servicios (Luz / Agua / Gas / Internet)'), '5.2.02');
    assert.equal(inferAccountCodeForCategory('Sueldos y cargas sociales'), '5.2.03');
  });

  it('consolida ventas, facturas, pagos, gastos sin duplicar, caja chica y cheques con conciliación', () => {
    const sales: CRMSale[] = [
      { id: 'sale-1', date: '2026-12-10', branch: 'Maipú', amount: 1500000, detail: 'Cierre diario' },
    ];
    const invoices: ExpenseInvoiceRecord[] = [
      {
        id: 'inv-1',
        invoiceType: 'Factura A',
        invoiceNumber: '0001-00001',
        invoiceRole: 'transporte_flete',
        supplierOrEntity: 'Transporte Andino',
        category: 'Logística / Fletes',
        costType: 'Variable',
        branch: 'Maipú',
        issueDate: '2026-12-11',
        dueDate: '2026-12-20',
        amount: 100000,
        status: 'pagada',
        paidDate: '2026-12-12',
        paymentMethod: 'Transferencia',
        linkedExpenseId: 'exp-inv-inv-1',
        createdAt: '2026-12-11T10:00:00Z',
        updatedAt: '2026-12-12T10:00:00Z',
      },
    ];
    const expenses: CRMExpense[] = [
      // Duplicado sincronizado desde factura -> debe omitirse
      {
        id: 'exp-inv-inv-1',
        date: '2026-12-12',
        branch: 'Maipú',
        type: 'Variable',
        category: 'Logística / Fletes',
        amount: 100000,
        detail: 'Sincronizado',
      },
      // Gasto independiente sin factura -> debe aparecer
      {
        id: 'exp-manual-1',
        date: '2026-12-13',
        branch: 'Ciudad',
        type: 'Fijo',
        category: 'Alquiler y expensas',
        amount: 400000,
        detail: 'Alquiler diciembre',
      },
    ];
    const pettyCash: PettyCashMovement[] = [
      {
        id: 'pc-1',
        branch: 'Maipú',
        date: '2026-12-14',
        movementType: 'egreso',
        category: 'Mantenimiento / Limpieza',
        concept: 'Artículos limpieza',
        amount: 15000,
        responsible: 'Caja Maipú',
        createdAt: '2026-12-14T10:00:00Z',
        updatedAt: '2026-12-14T10:00:00Z',
      },
    ];
    const checks: FinancialCheckRecord[] = [
      {
        id: 'chk-1',
        direction: 'emitido',
        checkMode: 'diferido',
        checkNumber: '887766',
        bank: 'Banco Nación',
        issueDate: '2026-12-10',
        dueDate: '2026-12-30',
        partyName: 'Pampero S.A.',
        branch: 'Maipú',
        amount: 250000,
        status: 'pendiente_debito',
        createdAt: '2026-12-10T10:00:00Z',
        updatedAt: '2026-12-10T10:00:00Z',
      },
    ];
    const reconciliations: AccountingReconciliationRecord[] = [
      {
        id: 'acc-sale-sale-1',
        reconciled: true,
        reconciledBy: 'Joaquín Nievas',
        reconciledAt: '2026-12-15T12:00:00Z',
        updatedAt: '2026-12-15T12:00:00Z',
      },
    ];

    const ledger = buildAccountingLedger({
      accounts: DEFAULT_ACCOUNTING_ACCOUNTS,
      reconciliations,
      sales,
      invoices,
      expenses,
      pettyCash: [
        ...pettyCash,
        // Egreso automático por pago de factura en Caja Chica -> debe omitirse para evitar doble conteo
        {
          id: 'pc-inv-inv-1-pay-1',
          branch: 'Maipú',
          date: '2026-12-12',
          movementType: 'egreso',
          category: 'Pago de Factura / Servicio',
          concept: 'Pago Factura A #0001-00001',
          amount: 100000,
          responsible: 'Caja Maipú',
          createdAt: '2026-12-12T10:00:00Z',
          updatedAt: '2026-12-12T10:00:00Z',
        },
      ],
      checks,
      clientCollections: [
        {
          id: 'col-1',
          cuit: '30-71111111-9',
          cliente: 'Constructora Andes S.A.',
          fechaFactura: '14/11/2026',
          origen: 'Empresa',
          comprobante: 'REC-001',
          medioPago: 'Transferencia',
          monto: 320000,
          fechaPago: '14/12/2026',
          fechaPagoIso: '2026-12-14',
          observaciones: 'Cancelación factura noviembre',
          settledAt: '2026-12-14T12:00:00Z',
        },
      ],
      cashWithdrawals: [
        {
          id: 'wd-1',
          local: 'Pampero Maipú',
          dateIso: '2026-12-14',
          fecha: '14/12/2026',
          hora: '18:00',
          amount: 180000,
          concept: 'Retiro diario de efectivo',
          responsible: 'Caja Maipú',
          confirmedBy: 'Joaquín Nievas',
          status: 'confirmado',
          createdAt: '2026-12-14T18:00:00Z',
          updatedAt: '2026-12-14T18:00:00Z',
        },
        {
          id: 'wd-pending',
          local: 'Pampero Maipú',
          dateIso: '2026-12-15',
          fecha: '15/12/2026',
          hora: '18:00',
          amount: 90000,
          concept: 'Pendiente firma',
          responsible: 'Caja Maipú',
          status: 'pendiente_entrega',
          createdAt: '2026-12-15T18:00:00Z',
          updatedAt: '2026-12-15T18:00:00Z',
        },
      ],
    });

    // Esperados:
    // 1 venta + 1 factura (5.1.02) + 1 pasivo factura (2.1.01 Haber) + 1 pago factura (1.1.02 Haber)
    // + 1 cancelación pasivo (2.1.01 Debe) + 1 gasto manual + 1 caja chica manual (NO la pc-inv-*)
    // + 1 cheque + 1 cobro cliente + 1 retiro confirmado (NO el pendiente) = 10
    assert.equal(ledger.length, 10);
    assert.equal(ledger.filter((m) => m.source === 'gasto').length, 1);
    assert.equal(ledger.filter((m) => m.source === 'caja_chica').length, 1);
    assert.equal(ledger.filter((m) => m.source === 'cobro_cliente').length, 1);
    assert.equal(ledger.filter((m) => m.source === 'retiro_efectivo').length, 1);

    const saleMov = ledger.find((m) => m.id === 'acc-sale-sale-1');
    assert.ok(saleMov);
    assert.equal(saleMov.reconciled, true);
    assert.equal(saleMov.accountCode, '4.1.01');

    const summary = summarizeLedgerByAccount(ledger, DEFAULT_ACCOUNTING_ACCOUNTS);
    const freightAcc = summary.find((s) => s.code === '5.1.02');
    assert.ok(freightAcc);
    assert.equal(freightAcc.totalDebit, 100000);

    // Como la factura de $100.000 está pagada por $100.000, el pasivo 2.1.01 debe quedar saldado en $0
    const supplierLiab = summary.find((s) => s.code === '2.1.01');
    assert.ok(supplierLiab);
    assert.equal(supplierLiab.totalCredit, 100000);
    assert.equal(supplierLiab.totalDebit, 100000);
    assert.equal(supplierLiab.netBalance, 0);
  });

  it('mantiene saldo positivo en 2.1.01 cuando una factura de proveedor queda pendiente de pago', () => {
    const unpaidInvoice: ExpenseInvoiceRecord = {
      id: 'inv-pend-1',
      invoiceType: 'Factura A',
      invoiceNumber: '0002-00099',
      invoiceRole: 'compra_mercaderia',
      supplierOrEntity: 'Pampero S.A.',
      category: 'Mercadería / Proveedores',
      costType: 'Variable',
      branch: 'Maipú',
      issueDate: '2026-12-16',
      dueDate: '2027-01-15',
      amount: 550000,
      status: 'pendiente',
      createdAt: '2026-12-16T10:00:00Z',
      updatedAt: '2026-12-16T10:00:00Z',
    };

    const ledger = buildAccountingLedger({
      accounts: DEFAULT_ACCOUNTING_ACCOUNTS,
      reconciliations: [],
      sales: [],
      invoices: [unpaidInvoice],
      expenses: [],
      pettyCash: [],
      checks: [],
    });

    const summary = summarizeLedgerByAccount(ledger, DEFAULT_ACCOUNTING_ACCOUNTS);
    const supplierLiab = summary.find((s) => s.code === '2.1.01');
    assert.ok(supplierLiab);
    assert.equal(supplierLiab.netBalance, 550000);
  });

  it('incorpora asientos contables manuales balanceados (Debe y Haber) y construye el Estado de Resultados (P&L)', () => {
    const manualEntries: AccountingManualEntry[] = [
      {
        id: 'man-1',
        date: '2026-12-18',
        branch: 'Administración Central',
        counterparty: 'Banco Macro',
        reference: 'RESUMEN-12',
        concept: 'Mantenimiento cuenta bancaria y comisiones',
        debitAccountCode: '5.2.06',
        creditAccountCode: '1.1.02',
        amount: 45000,
        createdBy: 'Joaquín Nievas',
        createdAt: '2026-12-18T12:00:00Z',
        updatedAt: '2026-12-18T12:00:00Z',
      },
    ];

    const sales: CRMSale[] = [
      { id: 'sale-pnl-1', date: '2026-12-10', branch: 'Maipú', amount: 2000000, detail: 'Ventas diciembre' },
    ];
    const invoices: ExpenseInvoiceRecord[] = [
      {
        id: 'inv-pnl-1',
        invoiceType: 'Factura A',
        invoiceNumber: '0001-00999',
        invoiceRole: 'compra_mercaderia',
        supplierOrEntity: 'Pampero S.A.',
        category: 'Mercadería / Proveedores',
        costType: 'Variable',
        branch: 'Maipú',
        issueDate: '2026-12-05',
        dueDate: '2026-12-25',
        amount: 900000,
        status: 'pendiente',
        createdAt: '2026-12-05T10:00:00Z',
        updatedAt: '2026-12-05T10:00:00Z',
      },
      {
        id: 'inv-pnl-2',
        invoiceType: 'Factura A',
        invoiceNumber: '0002-00100',
        invoiceRole: 'transporte_flete',
        supplierOrEntity: 'Expreso Cuyo',
        category: 'Logística / Fletes',
        costType: 'Variable',
        branch: 'Maipú',
        issueDate: '2026-12-06',
        dueDate: '2026-12-26',
        amount: 100000,
        status: 'pendiente',
        createdAt: '2026-12-06T10:00:00Z',
        updatedAt: '2026-12-06T10:00:00Z',
      },
    ];
    const expenses: CRMExpense[] = [
      {
        id: 'exp-pnl-1',
        date: '2026-12-08',
        branch: 'Maipú',
        type: 'Fijo',
        category: 'Alquiler y expensas',
        amount: 350000,
        detail: 'Alquiler local',
      },
    ];

    const ledger = buildAccountingLedger({
      accounts: DEFAULT_ACCOUNTING_ACCOUNTS,
      reconciliations: [],
      sales,
      invoices,
      expenses,
      pettyCash: [],
      checks: [],
      manualEntries,
    });

    const manualLines = ledger.filter((m) => m.source === 'asiento_manual');
    assert.equal(manualLines.length, 2);
    const debitLine = manualLines.find((m) => m.debit > 0);
    const creditLine = manualLines.find((m) => m.credit > 0);
    assert.ok(debitLine && creditLine);
    assert.equal(debitLine.accountCode, '5.2.06');
    assert.equal(debitLine.debit, 45000);
    assert.equal(creditLine.accountCode, '1.1.02');
    assert.equal(creditLine.credit, 45000);

    const pnl = buildProfitAndLossStatement(ledger, DEFAULT_ACCOUNTING_ACCOUNTS);
    assert.equal(pnl.totalRevenue, 2000000);
    assert.equal(pnl.totalDirectCosts, 1000000);
    assert.equal(pnl.grossMargin, 1000000);
    assert.equal(pnl.grossMarginPct, 50);
    assert.equal(pnl.totalOperatingExpenses, 350000);
    assert.equal(pnl.operatingResult, 650000);
    assert.equal(pnl.totalFinancialExpenses, 45000);
    assert.equal(pnl.netResult, 605000);
    assert.equal(pnl.netMarginPct, 30.25);
  });
});

