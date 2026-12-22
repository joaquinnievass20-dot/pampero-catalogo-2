import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPaymentToInvoice,
  buildSupplierAccountCurrent,
  computeInvoiceBalance,
} from './supplierAccountCurrent';
import type { ExpenseInvoiceRecord } from '../types';

const makeInvoice = (overrides: Partial<ExpenseInvoiceRecord>): ExpenseInvoiceRecord => ({
  id: 'inv-1',
  invoiceType: 'Factura A',
  invoiceNumber: '0001-00001001',
  supplierOrEntity: 'Pampero S.A.',
  cuit: '30-50000001-9',
  category: 'Mercadería / Proveedores',
  costType: 'Variable',
  branch: 'Maipú',
  issueDate: '2026-12-01',
  dueDate: '2026-12-10',
  amount: 500000,
  status: 'pendiente',
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
  ...overrides,
});

describe('supplierAccountCurrent', () => {
  it('calcula pagos parciales y cierra factura automáticamente al completar el saldo', () => {
    const inv = makeInvoice({ amount: 500000 });
    const afterFirst = applyPaymentToInvoice(inv, {
      date: '2026-12-05',
      amount: 200000,
      method: 'Transferencia',
    });
    assert.equal(afterFirst.status, 'pendiente');
    assert.equal(afterFirst.paidAmount, 200000);

    const snapMid = computeInvoiceBalance(afterFirst, '2026-12-15');
    assert.equal(snapMid.paymentState, 'parcial');
    assert.equal(snapMid.remainingBalance, 300000);
    assert.equal(snapMid.isOverdue, true);

    const afterSecond = applyPaymentToInvoice(afterFirst, {
      date: '2026-12-16',
      amount: 300000,
      method: 'Cheque',
    });
    assert.equal(afterSecond.status, 'pagada');
    assert.equal(afterSecond.paidAmount, 500000);
    assert.equal(afterSecond.payments?.length, 2);

    const snapDone = computeInvoiceBalance(afterSecond, '2026-12-16');
    assert.equal(snapDone.paymentState, 'pagada');
    assert.equal(snapDone.remainingBalance, 0);
  });

  it('agrupa Cuenta Corriente por proveedor descontando Notas de Crédito y excluyendo anuladas', () => {
    const invoices: ExpenseInvoiceRecord[] = [
      makeInvoice({ id: 'inv-1', amount: 500000, dueDate: '2026-12-10', paidAmount: 200000 }),
      makeInvoice({
        id: 'inv-nc',
        invoiceType: 'Nota de Crédito',
        invoiceNumber: 'NC-0001',
        amount: 50000,
        dueDate: '2026-12-12',
      }),
      makeInvoice({
        id: 'inv-anulada',
        amount: 999999,
        status: 'anulada',
      }),
      makeInvoice({
        id: 'inv-2',
        supplierOrEntity: 'Transporte Andino',
        cuit: '30-71122334-9',
        amount: 120000,
        dueDate: '2026-12-20',
      }),
    ];

    const cc = buildSupplierAccountCurrent(invoices, '2026-12-15');
    assert.equal(cc.suppliers.length, 2);
    const pampero = cc.suppliers.find((s) => s.supplierName === 'Pampero S.A.');
    assert.ok(pampero);
    assert.equal(pampero.totalBilled, 450000); // 500k - 50k NC
    assert.equal(pampero.totalPaid, 200000);
    assert.equal(pampero.totalBalance, 250000); // 300k saldo - 50k NC
    assert.equal(pampero.overdueBalance, 300000);

    assert.equal(cc.totals.totalBalance, 370000); // 250k + 120k
  });
});
