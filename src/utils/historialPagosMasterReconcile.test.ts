import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_HISTORIAL_PAGOS_MASTER_TSV,
  extractComprobanteStructuralKey,
  parseHistorialPagosMasterText,
  planApplyHistorialPagosMaster,
} from './historialPagosMasterReconcile';
import {
  SalesBatchRecord,
  SalesCuentaCorrienteRecord,
  SalesGeneralRow,
  SalesHistorialCobroRecord,
} from '../types';

const makeRow = (
  id: string,
  batchId: string,
  factura: string,
  tipoCliente: 'Salón' | 'Empresa',
  total: number,
  overrides: Partial<SalesGeneralRow> = {}
): SalesGeneralRow => ({
  id,
  batchId,
  dateIso: '2026-09-18',
  fecha: '18/9/2026',
  local: 'MAIPU',
  vendedor: 'General',
  factura,
  tipoCliente,
  cliente: 'CLIENTE TEST',
  codigo: '101',
  detalle: 'BOMBACHA DE CAMPO',
  cantidad: 1,
  precioUnitario: total,
  efectivo: 0,
  debito: 0,
  credito: 0,
  mercadoPago: 0,
  modo: 0,
  cuentaCorriente: total,
  cheque: 0,
  tipoEmpresa: tipoCliente === 'Empresa' ? 'EMPRESA NUEVA' : '',
  fechaPago: '-',
  mesAnioPago: '-',
  hora: '10:00',
  horaGraf: '10',
  mesAnio: 'septiembre 2026',
  dia: '5-Viernes',
  total,
  ...overrides,
});

test('parseHistorialPagosMasterText parses all 92 rows cleanly, deduplicates ROLLAND WINE, fixes 2206 typo, quoted tabs, and multi-date payment strings', () => {
  const parsed = parseHistorialPagosMasterText(DEFAULT_HISTORIAL_PAGOS_MASTER_TSV);

  // 95 lines total: 1 header + 94 data rows -> 1 exact duplicate (ROLLAND WINE F A 0001-00000054) => 93 unique entries
  assert.equal(parsed.duplicateRowsSkipped, 1);
  assert.equal(parsed.entries.length, 93);

  // Quoted comprobante with trailing tab: "F A 0001-00000064\t"
  const barros = parsed.entries.find((e) => e.cliente.includes('BARROS Y DI MATTEO SRL'));
  assert.ok(barros);
  assert.equal(barros.comprobante, 'F A 0001-00000064');
  assert.equal(barros.paymentKind, 'mercadoPago');
  assert.equal(barros.fechaPagoIso, '2026-09-11');

  // Typo year 24/9/2206 -> 2026-09-24
  const morresi = parsed.entries.find((e) => e.comprobante === 'FEN A 0009-00000361');
  assert.ok(morresi);
  assert.equal(morresi.fechaPagoIso, '2026-09-24');
  assert.equal(morresi.paymentKind, 'efectivo');

  // Multi-date payment string: "16-07 y 23-07"
  const lepra = parsed.entries.find((e) => e.comprobante === 'F A 0001-00000028');
  assert.ok(lepra);
  assert.equal(lepra.fechaPagoDisplay, '16-07 y 23-07');
  assert.equal(lepra.fechaPagoIso, '2026-07-23');
  assert.equal(lepra.paymentKind, 'mercadoPago');

  // Blank payment date preserved cleanly
  const iglesia = parsed.entries.find((e) => e.comprobante === 'F A 0001-00000046');
  assert.ok(iglesia);
  assert.equal(iglesia.fechaPagoDisplay, '-');
  assert.equal(iglesia.paymentKind, 'debito');

  // CANJE and ANULADA recognized explicitly
  const canjes = parsed.entries.filter((e) => e.paymentKind === 'canje');
  assert.equal(canjes.length, 2);
  const anuladas = parsed.entries.filter((e) => e.paymentKind === 'anulada');
  assert.equal(anuladas.length, 5);
});

test('extractComprobanteStructuralKey matches quirky Empresa comprobante variants cleanly', () => {
  const k1 = extractComprobanteStructuralKey('FA Nº 00001 00000074');
  const k2 = extractComprobanteStructuralKey('F A 0001-00000074');
  assert.equal(k1.familyKey, k2.familyKey);
  assert.equal(k1.familyKey, 'F|A|1|74');

  const knaufSheet = extractComprobanteStructuralKey('F  A 001_00001_00000049');
  const knaufBase = extractComprobanteStructuralKey('F A 0001-00000049');
  assert.equal(knaufSheet.familyKey, knaufBase.familyKey);

  const ucaSheet = extractComprobanteStructuralKey('FA Nº 00002 0000005');
  const ucaBase = extractComprobanteStructuralKey('F A 00002-00000005');
  assert.equal(ucaSheet.familyKey, ucaBase.familyKey);
});

test('planApplyHistorialPagosMaster enforces exact payment method and date in Base_General, voids ANULADA rows, clears active CC, and preserves unrelated closings', () => {
  const batches: SalesBatchRecord[] = [
    {
      id: 'batch-emp',
      source: 'empresas',
      branch: 'MAIPU',
      dateIso: '2026-09-18',
      createdAt: '2026-09-18T10:00:00.000Z',
      updatedAt: '2026-09-18T10:00:00.000Z',
      rows: [
        // Misrouted MP stuck in CREDITO with wrong payment date -> must become MP + 18/9/2026
        makeRow('r-funez', 'batch-emp', 'F A 0001-00000074', 'Empresa', 142799.99, {
          cuentaCorriente: 0,
          credito: 142799.99,
          fechaPago: '25/9/2026',
          paymentDateIso: '2026-09-25',
        }),
        // Stuck in Cuenta Corriente with quirky Knauf number -> must become MP + 9/10/2026
        makeRow('r-knauf', 'batch-emp', 'F A 0001-00000049', 'Empresa', 3223052.97),
        // ANULADA invoice -> must be removed from Base_General
        makeRow('r-void', 'batch-emp', 'F B 0001-00000001', 'Empresa', 2728600.34),
        // CANJE invoice -> must clear cuentaCorriente and NOT sit in credito/MP/efectivo
        makeRow('r-canje', 'batch-emp', 'F A 0001-00000097', 'Empresa', 222466.15),
        // Unrelated live closing row -> must stay 100% untouched
        makeRow('r-unrelated', 'batch-emp', 'FCV B 0001-00009999', 'Salón', 55000, {
          cuentaCorriente: 0,
          efectivo: 55000,
          fechaPago: '16/12/2026',
          paymentDateIso: '2026-12-16',
        }),
      ],
    },
  ];

  const cuentaCorriente: SalesCuentaCorrienteRecord[] = [
    {
      id: 'cc-knauf',
      cuit: '30694346827',
      cliente: 'YESOS KNAUF',
      fechaFactura: '24/8/2026',
      fechaFacturaIso: '2026-08-24',
      comprobante: 'F A 0001-00000049',
      origen: 'Empresa',
      montoDeuda: 3223052.97,
      createdAt: '2026-08-24T10:00:00.000Z',
      updatedAt: '2026-08-24T10:00:00.000Z',
    },
    {
      id: 'cc-keep',
      cuit: '30111111111',
      cliente: 'DEUDA NUEVA PENDIENTE',
      fechaFactura: '16/12/2026',
      fechaFacturaIso: '2026-12-16',
      comprobante: 'F A 0001-00000999',
      origen: 'Empresa',
      montoDeuda: 100000,
      createdAt: '2026-12-16T10:00:00.000Z',
      updatedAt: '2026-12-16T10:00:00.000Z',
    },
  ];

  const historialCobros: SalesHistorialCobroRecord[] = [];

  const plan = planApplyHistorialPagosMaster({
    rawMasterText: DEFAULT_HISTORIAL_PAGOS_MASTER_TSV,
    batches,
    historialCobros,
    cuentaCorriente,
    actorName: 'Joaquín Nievas',
    now: new Date('2026-12-17T15:00:00.000Z'),
  });

  assert.equal(plan.stats.baseInvoicesToUpdate, 3);
  assert.equal(plan.stats.voidedInvoicesRemovedFromBase, 1);
  assert.deepEqual(plan.ccIdsToDelete, ['cc-knauf']);
  assert.equal(plan.batchesToUpdate.length, 1);

  const updatedRows = plan.batchesToUpdate[0].rows;
  // ANULADA row removed -> 4 rows remain
  assert.equal(updatedRows.length, 4);
  assert.equal(updatedRows.find((r) => r.id === 'r-void'), undefined);

  const funez = updatedRows.find((r) => r.id === 'r-funez')!;
  assert.equal(funez.mercadoPago, 142799.99);
  assert.equal(funez.credito, 0);
  assert.equal(funez.cuentaCorriente, 0);
  assert.equal(funez.paymentDateIso, '2026-09-18');
  assert.equal(funez.fechaPago, '18/9/2026');

  const knauf = updatedRows.find((r) => r.id === 'r-knauf')!;
  assert.equal(knauf.mercadoPago, 3223052.97);
  assert.equal(knauf.cuentaCorriente, 0);
  assert.equal(knauf.paymentDateIso, '2026-10-09');
  assert.equal(knauf.fechaPago, '9/10/2026');

  const canje = updatedRows.find((r) => r.id === 'r-canje')!;
  assert.equal(canje.cuentaCorriente, 0);
  assert.equal(canje.credito, 0);
  assert.equal(canje.mercadoPago, 0);
  assert.equal(canje.paymentDateIso, '2026-10-14');

  const unrelated = updatedRows.find((r) => r.id === 'r-unrelated')!;
  assert.equal(unrelated.efectivo, 55000);
  assert.equal(unrelated.paymentDateIso, '2026-12-16');
});
