import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSuggestedSettlementsFromSalesBatches,
  computeEstimatedSettlementDate,
  computePaymentSettlementMath,
  summarizePaymentSettlements,
} from './paymentSettlementsEngine';
import { PaymentSettlementRecord, SalesBatchRecord } from '../types';

describe('paymentSettlementsEngine', () => {
  it('calcula comisión, IVA sobre comisión, retenciones y neto a acreditar con precisión', () => {
    const res = computePaymentSettlementMath({
      grossAmount: 100000,
      commissionPct: 6.29,
      ivaOnCommissionPct: 21,
      taxRetentionPct: 2.5,
    });
    assert.equal(res.commissionAmount, 6290);
    assert.equal(res.ivaOnCommissionAmount, 1320.9);
    assert.equal(res.taxRetentionAmount, 2500);
    assert.equal(res.totalFeeCost, 10110.9);
    assert.equal(res.netAmount, 89889.1);
    assert.equal(res.effectiveCostPct, 10.11);
  });

  it('calcula fecha estimada de acreditación saltando fines de semana en días hábiles', () => {
    // 2026-12-18 es viernes; +1 día hábil => lunes 2026-12-21
    assert.equal(computeEstimatedSettlementDate('2026-12-18', 1, true), '2026-12-21');
    // 0 días (inmediato MP) => mismo día
    assert.equal(computeEstimatedSettlementDate('2026-12-18', 0, false), '2026-12-18');
  });

  it('resume cupones pendientes, acreditados, atrasados y costo financiero por medio', () => {
    const rows: PaymentSettlementRecord[] = [
      {
        id: 's1',
        saleDate: '2026-12-10',
        expectedSettlementDate: '2026-12-15',
        branch: 'Pampero Maipú',
        category: 'tarjeta_credito',
        providerName: 'Payway',
        cardOrBrand: 'Visa Crédito 3 cuotas',
        installments: 3,
        batchOrCouponNumber: 'Lote 102',
        grossAmount: 200000,
        commissionPct: 8.5,
        commissionAmount: 17000,
        ivaOnCommissionAmount: 3570,
        taxRetentionPct: 2.5,
        taxRetentionAmount: 5000,
        totalFeeCost: 25570,
        netAmount: 174430,
        status: 'pendiente',
      },
      {
        id: 's2',
        saleDate: '2026-12-18',
        expectedSettlementDate: '2026-12-18',
        actualSettlementDate: '2026-12-18',
        branch: 'Pampero Ciudad de Mendoza',
        category: 'mercado_pago',
        providerName: 'Mercado Pago',
        cardOrBrand: 'MP QR',
        installments: 1,
        batchOrCouponNumber: 'MP-9981',
        grossAmount: 100000,
        commissionPct: 0.8,
        commissionAmount: 800,
        ivaOnCommissionAmount: 168,
        taxRetentionPct: 2,
        taxRetentionAmount: 2000,
        totalFeeCost: 2968,
        netAmount: 97032,
        status: 'acreditado',
      },
      {
        id: 's3',
        saleDate: '2026-12-18',
        expectedSettlementDate: '2026-12-25',
        branch: 'Pampero Maipú',
        category: 'tarjeta_credito',
        providerName: 'Payway',
        cardOrBrand: 'Visa Rechazada',
        installments: 1,
        batchOrCouponNumber: 'Lote 103',
        grossAmount: 50000,
        commissionPct: 2,
        commissionAmount: 1000,
        ivaOnCommissionAmount: 210,
        taxRetentionPct: 0,
        taxRetentionAmount: 0,
        totalFeeCost: 1210,
        netAmount: 48790,
        status: 'rechazado',
      },
    ];

    const summary = summarizePaymentSettlements(rows, '2026-12-21');
    assert.equal(summary.totalCount, 2);
    assert.equal(summary.pendingCount, 1);
    assert.equal(summary.overduePendingCount, 1);
    assert.equal(summary.accreditedCount, 1);
    assert.equal(summary.totalGross, 300000);
    assert.equal(summary.totalPendingNet, 174430);
    assert.equal(summary.totalAccreditedNet, 97032);
    assert.equal(summary.totalFeeCost, 28538);
    assert.equal(summary.byCategory.length, 2);
  });

  it('detecta cobros de Débito, Crédito y Mercado Pago desde Ventas y omite los ya importados', () => {
    const batches: SalesBatchRecord[] = [
      {
        id: 'batch-1',
        sourceName: 'cierre_dic.xlsx',
        uploadedAt: '2026-12-20T20:00:00Z',
        uploadedBy: 'admin',
        rows: [
          {
            id: 'r1',
            dateIso: '2026-12-18',
            dateLabel: '18/12/2026',
            local: 'Pampero Maipú',
            debito: 120000,
            credito: 300000,
            mercadoPago: 85000,
            efectivo: 50000,
            transferencia: 0,
            cuentaCorriente: 0,
            cheque: 0,
            total: 555000,
          } as any,
        ],
      } as any,
    ];
    const existing: PaymentSettlementRecord[] = [
      {
        id: 'st-existing',
        saleDate: '2026-12-18',
        expectedSettlementDate: '2026-12-18',
        branch: 'Maipú',
        category: 'mercado_pago',
        providerName: 'Mercado Pago',
        cardOrBrand: 'MP QR',
        installments: 1,
        batchOrCouponNumber: 'LOTE-MP-01',
        grossAmount: 85000,
        commissionPct: 0.8,
        commissionAmount: 680,
        ivaOnCommissionAmount: 142.8,
        taxRetentionPct: 2,
        taxRetentionAmount: 1700,
        totalFeeCost: 2522.8,
        netAmount: 82477.2,
        status: 'acreditado',
      },
    ];

    const suggestions = buildSuggestedSettlementsFromSalesBatches(batches, existing, [], {
      todayIso: '2026-12-20',
      maxDaysBack: 30,
    });
    // Mercado Pago ya existe -> solo debe sugerir Débito y Crédito (2 sugerencias)
    assert.equal(suggestions.length, 2);
    const categories = suggestions.map((s) => s.category).sort();
    assert.deepEqual(categories, ['tarjeta_credito', 'tarjeta_debito']);
    assert.equal(suggestions.find((s) => s.category === 'tarjeta_debito')?.grossAmount, 120000);
    assert.equal(suggestions.find((s) => s.category === 'tarjeta_credito')?.grossAmount, 300000);
  });
});

