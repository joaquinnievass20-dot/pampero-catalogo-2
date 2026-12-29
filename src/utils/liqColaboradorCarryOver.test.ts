import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLiqColaboradorPaymentRecord,
  computeCorporateCommissionsByMonth,
  computeMonthlyCarryOverChain,
  detectCorporatePortfolioType,
  getNextMonthIso,
  getPreviousMonthIso,
  MonthlyLiqRawFigures,
} from './liqColaboradorCarryOver';
import { SalesGeneralRow, SalesLiqColaboradorPayment } from '../types';

const MONTHS = ['2026-10', '2026-11', '2026-12', '2027-01'];

test('getNextMonthIso and getPreviousMonthIso handle year boundaries cleanly', () => {
  assert.equal(getNextMonthIso('2026-12'), '2027-01');
  assert.equal(getNextMonthIso('2026-10'), '2026-11');
  assert.equal(getPreviousMonthIso('2027-01'), '2026-12');
  assert.equal(getPreviousMonthIso('2026-10'), '2026-09');
});

test('buildLiqColaboradorPaymentRecord records netoPagado=0 and carryOverNextMonth when balance is negative', () => {
  const payment = buildLiqColaboradorPaymentRecord({
    id: 'PAY-1',
    paidAtIso: '2026-10-31',
    periodIso: '2026-10',
    periodLabel: 'oct-2026',
    subtotalALiquidar: 150000,
    descCtaCte: 120000,
    descAdelantos: 80000,
    descCostosLaborales: 0,
    descSaldoAnterior: 0,
    medioComprobante: 'Saldo negativo trasladado a nov-2026',
    registeredBy: 'Joaquín Nievas',
    registeredAt: '2026-10-31T18:00:00Z',
  });

  assert.equal(payment.bruto, 150000);
  assert.equal(payment.totalDescuentos, 200000);
  assert.equal(payment.netoPagado, 0);
  assert.equal(payment.carryOverNextMonth, 50000);
  assert.equal(payment.carryOverTargetPeriodIso, '2026-11');
});

test('registered negative payment carries over to next month as Saldo mes anterior and cascades if still negative', () => {
  const figures: Record<string, MonthlyLiqRawFigures> = {
    '2026-10': { subtotalALiquidar: 150000, ctaCte: 0, adelantos: 200000, costosLaborales: 0 },
    '2026-11': { subtotalALiquidar: 30000, ctaCte: 0, adelantos: 0, costosLaborales: 0 },
    '2026-12': { subtotalALiquidar: 200000, ctaCte: 0, adelantos: 0, costosLaborales: 0 },
  };

  const octPayment = buildLiqColaboradorPaymentRecord({
    id: 'PAY-OCT',
    paidAtIso: '2026-10-31',
    periodIso: '2026-10',
    periodLabel: 'oct-2026',
    subtotalALiquidar: 150000,
    descCtaCte: 0,
    descAdelantos: 200000,
    descCostosLaborales: 0,
    descSaldoAnterior: 0,
    medioComprobante: 'Saldo trasladado',
    registeredBy: 'Joaquín',
    registeredAt: '2026-10-31T18:00:00Z',
  });

  // In Noviembre: 30,000 - 50,000 (saldo oct) = -20,000 -> carries 20,000 to Diciembre!
  const novRes = computeMonthlyCarryOverChain({
    monthsList: MONTHS,
    selectedMonth: '2026-11',
    paymentsHistory: [octPayment],
    getRawFiguresForMonth: (ym) => figures[ym] || { subtotalALiquidar: 0, ctaCte: 0, adelantos: 0, costosLaborales: 0 },
  });

  assert.equal(novRes.saldoMesAnterior, 50000);
  assert.equal(novRes.source, 'registered');
  assert.equal(novRes.fromPeriodIso, '2026-10');
  assert.equal(novRes.totalNeto, -20000);
  assert.equal(novRes.amountToTransferCash, 0);
  assert.equal(novRes.carryOverToNextMonth, 20000);

  // In Diciembre (even before closing Noviembre, live carryover applies -20,000 -> net 180,000)
  const decRes = computeMonthlyCarryOverChain({
    monthsList: MONTHS,
    selectedMonth: '2026-12',
    paymentsHistory: [octPayment],
    getRawFiguresForMonth: (ym) => figures[ym] || { subtotalALiquidar: 0, ctaCte: 0, adelantos: 0, costosLaborales: 0 },
  });

  assert.equal(decRes.saldoMesAnterior, 20000);
  assert.equal(decRes.source, 'live_unregistered');
  assert.equal(decRes.totalNeto, 180000);
  assert.equal(decRes.amountToTransferCash, 180000);
  assert.equal(decRes.carryOverToNextMonth, 0);
});

test('supports legacy negative netoPagado records and manual overrides (including zeroing out)', () => {
  const legacyNegPayment: SalesLiqColaboradorPayment = {
    id: 'PAY-LEG',
    paidAtIso: '2026-10-31',
    periodIso: '2026-10',
    periodLabel: 'oct-2026',
    bruto: 100000,
    descCtaCte: 140000,
    descAdelantos: 0,
    descCostosLaborales: 0,
    totalDescuentos: 140000,
    netoPagado: -40000,
    medioComprobante: 'Cierre manual',
    registeredAt: '2026-10-31T18:00:00Z',
  };

  const autoRes = computeMonthlyCarryOverChain({
    monthsList: MONTHS,
    selectedMonth: '2026-11',
    paymentsHistory: [legacyNegPayment],
    getRawFiguresForMonth: () => ({ subtotalALiquidar: 100000, ctaCte: 0, adelantos: 0, costosLaborales: 0 }),
  });
  assert.equal(autoRes.saldoMesAnterior, 40000);
  assert.equal(autoRes.totalNeto, 60000);

  // Manual override to $0 (e.g. collaborator settled cash separately)
  const manualZero = computeMonthlyCarryOverChain({
    monthsList: MONTHS,
    selectedMonth: '2026-11',
    paymentsHistory: [legacyNegPayment],
    monthlyPreviousBalanceOverrides: { '2026-11': 0 },
    getRawFiguresForMonth: () => ({ subtotalALiquidar: 100000, ctaCte: 0, adelantos: 0, costosLaborales: 0 }),
  });
  assert.equal(manualZero.saldoMesAnterior, 0);
  assert.equal(manualZero.source, 'manual');
  assert.equal(manualZero.totalNeto, 100000);
});

test('avoids double-counting unpaid Cta. Cte. when excludeUnregisteredCtaCteInLiveChain is true', () => {
  const figures: Record<string, MonthlyLiqRawFigures> = {
    '2026-10': { subtotalALiquidar: 100000, ctaCte: 150000, adelantos: 0, costosLaborales: 0 },
    '2026-11': { subtotalALiquidar: 200000, ctaCte: 150000, adelantos: 0, costosLaborales: 0 },
  };

  const res = computeMonthlyCarryOverChain({
    monthsList: MONTHS,
    selectedMonth: '2026-11',
    paymentsHistory: [],
    excludeUnregisteredCtaCteInLiveChain: true,
    getRawFiguresForMonth: (ym) => figures[ym] || { subtotalALiquidar: 0, ctaCte: 0, adelantos: 0, costosLaborales: 0 },
  });

  // Oct unpaid Cta. Cte. is already included in Nov's "includeOtherMonthsCtaCte", so Oct live carry is 0
  assert.equal(res.saldoMesAnterior, 0);
  assert.equal(res.totalNeto, 50000);
});

test('computeCorporateCommissionsByMonth includes seller sales across all branches and detects EMPRESA NUEVA (4%) vs EMPRESA HISTÓRICA (1%)', () => {
  assert.equal(detectCorporatePortfolioType('EMPRESA NUEVA'), 'Nueva');
  assert.equal(detectCorporatePortfolioType('EMPRESA HISTÓRICA'), 'Vieja');
  assert.equal(detectCorporatePortfolioType('Nueva'), 'Nueva');

  const makeRow = (overrides: Partial<SalesGeneralRow>): SalesGeneralRow => ({
    id: 'row-1',
    batchId: 'b-1',
    fecha: '16/12/2026',
    dateIso: '2026-12-16',
    local: 'Pampero Ciudad de Mendoza',
    vendedor: 'GUSTAVO SANCHEZ',
    factura: 'FA 00001-00000130',
    tipoCliente: 'Empresa',
    cliente: 'FRENOS OESTE',
    codigo: '32170002M',
    detalle: 'PANTALON CARGO RIPSTOP',
    cantidad: 20,
    precioUnitario: 57101.28,
    efectivo: 0,
    debito: 0,
    credito: 0,
    mercadoPago: 0,
    modo: 0,
    cuentaCorriente: 0,
    cheque: 1142025.6,
    tipoEmpresa: 'EMPRESA NUEVA',
    fechaPago: '16/12/2026',
    paymentDateIso: '2026-12-16',
    mesAnioPago: '2026-12',
    mesAnio: 'diciembre 2026',
    dia: '3-Miércoles',
    total: 1142025.6,
    hora: '-',
    horaGraf: '',
    ...overrides,
  });

  const rows: SalesGeneralRow[] = [
    // Exact 5 rows from Gustavo Sanchez / FRENOS OESTE billed in Ciudad de Mendoza
    makeRow({ id: 'r1', total: 1142025.6, cheque: 1142025.6 }),
    makeRow({ id: 'r2', total: 704692.48, cheque: 704692.48 }),
    makeRow({ id: 'r3', total: 1169166.0, cheque: 1169166.0 }),
    makeRow({ id: 'r4', total: 207152.92, cheque: 207152.92 }),
    makeRow({ id: 'r5', total: 819472.5, cheque: 819472.5 }),
    // Historical client billed in Maipú -> 1%
    makeRow({
      id: 'r6',
      local: 'MAIPU',
      cliente: 'BODEGA VIEJA SA',
      tipoEmpresa: 'EMPRESA HISTÓRICA',
      total: 121000,
      efectivo: 121000,
      cheque: 0,
    }),
    // Unpaid Cta. Cte. -> must NOT appear until paid
    makeRow({
      id: 'r7',
      cliente: 'EMPRESA IMPAGA',
      cuentaCorriente: 500000,
      cheque: 0,
      fechaPago: '',
      paymentDateIso: '',
      mesAnioPago: '',
      total: 500000,
    }),
    // Another seller -> must NOT appear for Gustavo
    makeRow({
      id: 'r8',
      vendedor: 'RAMIRO ANGELINO',
      cliente: 'OTRO CLIENTE',
      total: 242000,
    }),
  ];

  const byMonth = computeCorporateCommissionsByMonth({
    allRows: rows,
    sellerMatch: 'GUSTAVO',
    ivaDivisor: 1.21,
    comisionNuevaPct: 0.04,
    comisionViejaPct: 0.01,
  });

  const dec = byMonth.get('2026-12');
  assert.ok(dec, 'Expected 2026-12 corporate commissions summary');
  assert.equal(dec.rows.length, 2);

  const frenos = dec.rows.find((r) => r.clientKey === 'FRENOS OESTE');
  assert.ok(frenos, 'FRENOS OESTE must be included even when billed in Ciudad de Mendoza');
  assert.equal(frenos.invoicesCount, 5);
  assert.equal(frenos.tipoCartera, 'Nueva');
  assert.equal(frenos.pctComision, 0.04);
  assert.equal(Math.round(frenos.ventaNetaSinIva), Math.round(4042509.5 / 1.21));
  assert.equal(Math.round(frenos.comisionArs), Math.round((4042509.5 / 1.21) * 0.04));

  const bodega = dec.rows.find((r) => r.clientKey === 'BODEGA VIEJA SA');
  assert.ok(bodega);
  assert.equal(bodega.tipoCartera, 'Vieja');
  assert.equal(bodega.pctComision, 0.01);
  assert.equal(Math.round(bodega.comisionArs), 1000);
});
