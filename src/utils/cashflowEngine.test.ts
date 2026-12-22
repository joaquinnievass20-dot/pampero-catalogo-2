import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildCashflowProjection } from './cashflowEngine';
import {
  ExpenseInvoiceRecord,
  FinancialCheckRecord,
  PaymentSettlementRecord,
  SalesCuentaCorrienteRecord,
} from '../types';

describe('cashflowEngine', () => {
  it('calcula proyección de liquidez 7/15/30 días, alertas de saldo negativo y vencidos', () => {
    const invoices: ExpenseInvoiceRecord[] = [
      {
        id: 'inv-overdue',
        supplierOrEntity: 'Textil Norte',
        invoiceType: 'Factura A',
        invoiceNumber: '0001-0001',
        issueDate: '2026-11-20',
        dueDate: '2026-12-10',
        branch: 'Maipú',
        category: 'Mercadería',
        costType: 'Variable',
        costNature: 'directo',
        amount: 200000,
        status: 'pendiente',
        createdAt: '2026-11-20T00:00:00Z',
        updatedAt: '2026-11-20T00:00:00Z',
      },
      {
        id: 'inv-soon',
        supplierOrEntity: 'Alquiler Maipú',
        invoiceType: 'Factura C',
        invoiceNumber: '0002-0010',
        issueDate: '2026-12-01',
        dueDate: '2026-12-25',
        branch: 'Maipú',
        category: 'Alquiler',
        costType: 'Fijo',
        costNature: 'indirecto',
        amount: 500000,
        status: 'pendiente',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
      {
        id: 'inv-paid',
        supplierOrEntity: 'Pagada S.A.',
        invoiceType: 'Factura A',
        invoiceNumber: '0001-0099',
        issueDate: '2026-12-01',
        dueDate: '2026-12-24',
        branch: 'Maipú',
        category: 'Mercadería',
        costType: 'Variable',
        costNature: 'directo',
        amount: 999999,
        status: 'pagada',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-05T00:00:00Z',
      },
    ];

    const checks: FinancialCheckRecord[] = [
      {
        id: 'chk-out',
        direction: 'emitido',
        checkMode: 'echeq',
        bank: 'Galicia',
        checkNumber: '777',
        partyName: 'Proveedor Calzado',
        amount: 300000,
        issueDate: '2026-12-10',
        dueDate: '2026-12-24',
        branch: 'Maipú',
        status: 'pendiente_debito',
        createdAt: '2026-12-10T00:00:00Z',
        updatedAt: '2026-12-10T00:00:00Z',
      },
      {
        id: 'chk-in',
        direction: 'recibido',
        checkMode: 'diferido',
        bank: 'Macro',
        checkNumber: '888',
        partyName: 'Bodega Sur',
        amount: 450000,
        issueDate: '2026-12-15',
        dueDate: '2026-12-28',
        branch: 'Ciudad',
        status: 'en_cartera',
        createdAt: '2026-12-15T00:00:00Z',
        updatedAt: '2026-12-15T00:00:00Z',
      },
    ];

    const settlements: PaymentSettlementRecord[] = [
      {
        id: 'st-1',
        saleDate: '2026-12-18',
        expectedSettlementDate: '2026-12-23',
        branch: 'Maipú',
        category: 'tarjeta_credito',
        providerName: 'Payway',
        cardOrBrand: 'Visa',
        installments: 3,
        batchOrCouponNumber: 'LOTE-1',
        grossAmount: 400000,
        commissionPct: 5,
        commissionAmount: 20000,
        ivaOnCommissionAmount: 4200,
        taxRetentionPct: 2,
        taxRetentionAmount: 8000,
        totalFeeCost: 32200,
        netAmount: 367800,
        status: 'pendiente',
      },
      {
        id: 'st-late',
        saleDate: '2026-12-10',
        expectedSettlementDate: '2026-12-15',
        branch: 'Maipú',
        category: 'mercado_pago',
        providerName: 'Mercado Pago',
        cardOrBrand: 'QR',
        installments: 1,
        batchOrCouponNumber: 'LOTE-0',
        grossAmount: 100000,
        commissionPct: 1,
        commissionAmount: 1000,
        ivaOnCommissionAmount: 210,
        taxRetentionPct: 0,
        taxRetentionAmount: 0,
        totalFeeCost: 1210,
        netAmount: 98790,
        status: 'pendiente',
      },
    ];

    const clientCC: SalesCuentaCorrienteRecord[] = [
      {
        id: 'cc-1',
        cuit: '30-70000000-1',
        cliente: 'Empresa Vial',
        fechaFactura: '12/12/2026',
        fechaFacturaIso: '2026-12-12',
        comprobante: 'FA 0001-12',
        origen: 'Empresa',
        montoDeuda: 250000,
        status: 'activa',
        createdAt: '2026-12-12T00:00:00Z',
        updatedAt: '2026-12-12T00:00:00Z',
      },
    ];

    const report = buildCashflowProjection({
      todayIso: '2026-12-20',
      horizonDays: 30,
      startingCash: 350000,
      includeClientCC: true,
      invoices,
      checks,
      paymentSettlements: settlements,
      clientCC,
    });

    // Vencidos antes del 20/12: inv-overdue (-200k), st-late (+98.790)
    assert.equal(report.overdueOutflows, 200000);
    assert.equal(report.overdueInflows, 98790);

    // Futuros dentro de 30d:
    // 23/12: +367.800 (st-1)
    // 24/12: -300.000 (chk-out)
    // 25/12: -500.000 (inv-soon) -> cae en negativo!
    // 27/12: +250.000 (cc-1 = 12/12 + 15d)
    // 28/12: +450.000 (chk-in)
    assert.equal(report.projectedInflows, 367800 + 250000 + 450000);
    assert.equal(report.projectedOutflows, 300000 + 500000);
    assert.equal(report.firstNegativeDate, '2026-12-25');
    assert.ok(report.lowestProjectedBalance < 0);
    assert.ok(report.alerts.some((a) => a.id === 'alert-negative-cash'));
    assert.ok(report.alerts.some((a) => a.id === 'alert-overdue-cards'));
    assert.ok(report.alerts.some((a) => a.id === 'alert-checks-7d'));

    // Modo conservador sin Cta Cte clientes reduce inflows proyectados en 250.000
    const conservative = buildCashflowProjection({
      todayIso: '2026-12-20',
      horizonDays: 30,
      startingCash: 350000,
      includeClientCC: false,
      invoices,
      checks,
      paymentSettlements: settlements,
      clientCC,
    });
    assert.equal(conservative.projectedInflows, 367800 + 450000);
  });
});
