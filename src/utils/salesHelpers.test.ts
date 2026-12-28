import test from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicateInvoiceBatchIds, parseDragonfishReport } from './salesHelpers';
import type { SalesBatchRecord, SalesGeneralRow } from '../types';

const makeRow = (overrides: Partial<SalesGeneralRow> & { id: string; factura: string }): SalesGeneralRow => ({
  id: overrides.id,
  batchId: overrides.batchId || 'b1',
  fecha: overrides.fecha ?? '22/12/2026',
  dateIso: overrides.dateIso ?? '2026-12-22',
  local: overrides.local ?? 'CIUDAD',
  vendedor: overrides.vendedor ?? 'Dana Fernandez',
  factura: overrides.factura,
  tipoCliente: overrides.tipoCliente ?? 'Salón',
  cliente: overrides.cliente ?? 'Consumidor Final',
  codigo: overrides.codigo ?? '824116002',
  detalle: overrides.detalle ?? 'PANCHA ULTRALIVIANA M.',
  cantidad: overrides.cantidad ?? 1,
  precioUnitario: overrides.precioUnitario ?? 38000,
  efectivo: overrides.efectivo ?? 0,
  debito: overrides.debito ?? 0,
  credito: overrides.credito ?? 0,
  mercadoPago: overrides.mercadoPago ?? 0,
  modo: overrides.modo ?? 0,
  cuentaCorriente: overrides.cuentaCorriente ?? 0,
  cheque: overrides.cheque ?? 0,
  tipoEmpresa: overrides.tipoEmpresa ?? '',
  fechaPago: overrides.fechaPago ?? '',
  mesAnioPago: overrides.mesAnioPago ?? '',
  total: overrides.total ?? 0,
  hora: overrides.hora ?? '12:53:41',
  horaGraf: overrides.horaGraf ?? '12',
  mesAnio: overrides.mesAnio ?? 'diciembre 2026',
  dia: overrides.dia ?? '2-Martes',
});

const makeBatch = (id: string, rows: SalesGeneralRow[], createdAt = '2026-12-22T20:00:00Z'): SalesBatchRecord => ({
  id,
  source: id.startsWith('hist-') ? 'historico' : 'publico',
  branch: 'CIUDAD',
  dateIso: '2026-12-22',
  createdAt,
  updatedAt: createdAt,
  createdBy: 'test',
  rows: rows.map((r) => ({ ...r, batchId: id })),
});

test('parseDragonfishReport: dateless continuation/devolucion rows inherit lastValidDateIso instead of fallbackDateIso (today)', () => {
  const matrix: unknown[][] = [
    ['Base de Datos', 'Pampero Ciudad de Mendoza'],
    ['Fecha', 'Comprobante', 'Cliente', 'Hora', 'Vendedor'],
    ['09/05/2025', 'FCV B 0001-00000574', 'Consumidor Final', '17:32', 'Dana Fernandez'],
    ['Código', 'Descripción', 'Cant.', 'Precio'],
    ['711517000', 'MUSCULOSA EMMA', 1, 35700],
    ['Valores / Pagos'],
    ['EFECTIVO', '', '', 35700],
    // Subsequent dateless Seña / Devolución invoice block in the same historical 2025 export
    ['', 'FCV B 0001-00001433', 'Consumidor Final', '', ''],
    ['DEV', 'DEVOLUCIÓN / SALDO A FAVOR', 1, 0],
    ['EFECTIVO', '', '', 0],
  ];

  const result = parseDragonfishReport(matrix, {
    batchId: 'test-batch-2025',
    local: 'Pampero Ciudad de Mendoza',
    vendedor: 'General',
    fallbackDateIso: '2026-12-18',
  });

  assert.equal(result.invoices.length, 2);
  assert.equal(result.invoices[0].dateIso, '2025-05-09');
  assert.equal(
    result.invoices[1].dateIso,
    '2025-05-09',
    'Dateless historical invoice must inherit lastValidDateIso (2025-05-09), never fallbackDateIso (2026-12-18)'
  );
  assert.ok(result.invoices.every((f) => f.dateIso !== '2026-12-18'));
});

test('parseDragonfishReport: receipt number referenced inside payment block does not open a phantom dateless invoice', () => {
  const matrix: unknown[][] = [
    ['Fecha', 'Comprobante', 'Cliente'],
    ['15/11/2025', 'FCV B 0001-00001321', 'Consumidor Final'],
    ['Código', 'Descripción', 'Cant.', 'Precio'],
    ['CAMP TRUCKER', 'CAMPERA TRUCKER TERMICA ANORAK', 1, 63600],
    ['Valor', '', '', 'Recibido'],
    ['SEÑA APLICADA', '', '', 'FCV B 0001-00001200', 63600],
  ];

  const result = parseDragonfishReport(matrix, {
    batchId: 'test-batch-sena',
    local: 'Pampero Ciudad de Mendoza',
    vendedor: 'General',
    fallbackDateIso: '2026-12-18',
  });

  assert.equal(result.invoices.length, 1);
  assert.equal(result.invoices[0].comprobante, 'FCV B 0001-00001321');
  assert.equal(result.invoices[0].dateIso, '2025-11-15');
});

test('parseDragonfishReport: SEÑA row inside article block with referenced comprobante does not split invoice or inflate units', () => {
  const matrix: unknown[][] = [
    ['Fecha', 'Comprobante', 'Cliente', 'Cliente desc.', 'Subtotal bruto', 'Dtos.', 'Hora alta', 'Nombre'],
    ['22/12/26', 'FCV B 0001-00007253', '42013960', 'ORNELLA MAGNONI', '92.400,00', '', '12:14:18', 'guadalupe gonzalez'],
    ['Artículo', 'Artículo descripción', 'Bruto', 'Cantidad', 'Precio con impuestos', 'Recargos con impuestos', 'Total'],
    ['412506003', 'PANTALÓN JUNIN CHINO CORTE AJUSTADO', '129.000,00', '1,00', '129.000,00', '', '129.000,00'],
    ['SEÑA', 'FCV B 0001-00007217', '-100.000,00', '100.000,00', '', '', '-100.000,00'],
    ['411138027', 'POLO YACANTO', '63.400,00', '1,00', '63.400,00', '', '63.400,00'],
    ['Totales', '', '', '2,00'],
    ['% Rec', 'Descripción', 'Recargo', 'Recibido', 'Total', 'Valor'],
    ['', 'MERCADOPAGO', '', '92.400,00', '79.500,00', 'MP'],
    ['Totales', '0,00', '', '', '79.500,00'],
  ];

  const result = parseDragonfishReport(matrix, {
    batchId: 'test-batch-sena-art',
    local: 'CIUDAD',
    vendedor: 'General',
    fallbackDateIso: '2026-12-22',
  });

  assert.equal(result.invoices.length, 1);
  assert.equal(result.invoices[0].comprobante, 'FCV B 0001-00007253');
  assert.equal(result.invoices[0].cliente, 'ORNELLA MAGNONI');
  assert.equal(result.invoices[0].items.length, 2);
  assert.equal(result.totals.units, 2);
  assert.equal(result.totals.mp, 79500);
  assert.equal(result.totals.total, 79500);
});

test('findDuplicateInvoiceBatchIds: NEVER flags a single invoice with 2 identical articles (contiguous, separated, or manual split)', () => {
  const batch = makeBatch('hist-100-c0', [
    // Normal invoice 1
    makeRow({ id: 'r1', factura: 'FCV B 0001-00007251', efectivo: 27800, total: 27800 }),
    // Invoice 2 with 2 identical articles separated by another invoice (e.g. Excel sorted by article)
    makeRow({ id: 'r2a', factura: 'FCV B 0001-00007254', codigo: '824116002', efectivo: 38000, total: 38000 }),
    makeRow({ id: 'r3', factura: 'FCV B 0001-00007255', codigo: '100001', efectivo: 71600, total: 71600 }),
    makeRow({ id: 'r2b', factura: 'FCV B 0001-00007254', codigo: '824116002', efectivo: 0, total: 0 }),
    // Invoice 3 with 2 identical articles where BOTH rows had total filled in manually in Excel (other invoices NOT duplicated)
    makeRow({ id: 'r4a', factura: 'FCV B 0001-00007257', codigo: '999001', efectivo: 39300, total: 39300 }),
    makeRow({ id: 'r4b', factura: 'FCV B 0001-00007257', codigo: '999001', efectivo: 39300, total: 39300 }),
    makeRow({ id: 'r5', factura: 'FCV B 0001-00007258', codigo: '555001', efectivo: 35000, total: 35000 }),
  ]);

  const res = findDuplicateInvoiceBatchIds([batch], true);
  assert.equal(res.duplicateRowCount, 0);
  assert.equal(res.duplicateCopyRowCount, 0);
  assert.equal(res.duplicateDays.length, 0);
});

test('findDuplicateInvoiceBatchIds: detects an entire day uploaded twice across 2 batches (including multi-item, negative exchange lines, $0 changes, and DD/MM/YYYY vs ISO dates)', () => {
  const b1 = makeBatch(
    'hist-200-c0',
    [
      makeRow({ id: 'a1', factura: 'FCV B 0001-00007251', dateIso: '', fecha: '22/12/2026', credito: 27800, total: 27800 }),
      makeRow({ id: 'a1-neg', factura: 'FCV B 0001-00007251', dateIso: '', fecha: '22/12/2026', cantidad: -1, total: 0 }),
      makeRow({ id: 'a2', factura: 'FCV B 0001-00007252', dateIso: '', fecha: '22/12/2026', mercadoPago: 35000, total: 35000 }),
      makeRow({ id: 'a3-zero', factura: 'FCV B 0001-00007256', dateIso: '', fecha: '22/12/2026', total: 0 }),
    ],
    '2026-12-22T18:00:00Z'
  );
  const b2 = makeBatch(
    'pub-201',
    [
      makeRow({ id: 'b1', factura: 'FCV B 0001-00007251', dateIso: '2026-12-22', fecha: '22/12/2026', credito: 27800, total: 27800 }),
      makeRow({ id: 'b1-neg', factura: 'FCV B 0001-00007251', dateIso: '2026-12-22', fecha: '22/12/2026', cantidad: -1, total: 0 }),
      makeRow({ id: 'b2', factura: 'FCV B 0001-00007252', dateIso: '2026-12-22', fecha: '22/12/2026', mercadoPago: 35000, total: 35000 }),
      makeRow({ id: 'b3-zero', factura: 'FCV B 0001-00007256', dateIso: '2026-12-22', fecha: '22/12/2026', total: 0 }),
    ],
    '2026-12-22T20:00:00Z'
  );

  const res = findDuplicateInvoiceBatchIds([b1, b2], true);
  assert.equal(res.duplicateDays.length, 1);
  assert.equal(res.duplicateDays[0].dateIso, '2026-12-22');
  assert.equal(res.duplicateDays[0].duplicateInvoiceCount, 3);
  assert.equal(res.duplicateDays[0].reason, 'multiple_uploads');
  assert.deepEqual(
    Array.from(res.extraCopyRowIds).sort(),
    ['b1', 'b1-neg', 'b2', 'b3-zero'].sort(),
    'All rows of the duplicate upload (including negative exchange line and $0 change) must be marked as extra copies'
  );
});

test('findDuplicateInvoiceBatchIds: detects a full day pasted twice inside ONE historical Excel upload (two separate closing blocks)', () => {
  const hist = makeBatch('hist-300-c0', [
    // Copy 1 of 22/12/2026
    makeRow({ id: 'c1-1', factura: 'FCV B 0001-00007251', credito: 27800, total: 27800 }),
    makeRow({ id: 'c1-2', factura: 'FCV B 0001-00007252', mercadoPago: 35000, total: 35000 }),
    makeRow({ id: 'c1-3', factura: 'FCV B 0001-00007254', efectivo: 38000, total: 38000 }),
    // Copy 2 of 22/12/2026 pasted again below in the same sheet
    makeRow({ id: 'c2-1', factura: 'FCV B 0001-00007251', credito: 27800, total: 27800 }),
    makeRow({ id: 'c2-2', factura: 'FCV B 0001-00007252', mercadoPago: 35000, total: 35000 }),
    makeRow({ id: 'c2-3', factura: 'FCV B 0001-00007254', efectivo: 38000, total: 38000 }),
  ]);

  const res = findDuplicateInvoiceBatchIds([hist], true);
  assert.equal(res.duplicateDays.length, 1);
  assert.equal(res.duplicateDays[0].reason, 'repeated_closing_in_sheet');
  assert.equal(res.duplicateDays[0].duplicateInvoiceCount, 3);
  assert.deepEqual(Array.from(res.extraCopyRowIds).sort(), ['c2-1', 'c2-2', 'c2-3']);
});

test('findDuplicateInvoiceBatchIds: detects a full duplicated day even when Excel was sorted by Factura (contiguous copies)', () => {
  const hist = makeBatch('hist-400-c0', [
    makeRow({ id: 's1a', factura: 'FCV B 0001-00007251', credito: 27800, total: 27800 }),
    makeRow({ id: 's1b', factura: 'FCV B 0001-00007251', credito: 27800, total: 27800 }),
    makeRow({ id: 's2a', factura: 'FCV B 0001-00007252', mercadoPago: 35000, total: 35000 }),
    makeRow({ id: 's2b', factura: 'FCV B 0001-00007252', mercadoPago: 35000, total: 35000 }),
    makeRow({ id: 's3a', factura: 'FCV B 0001-00007254', efectivo: 38000, total: 38000 }),
    makeRow({ id: 's3b', factura: 'FCV B 0001-00007254', efectivo: 38000, total: 38000 }),
  ]);

  const res = findDuplicateInvoiceBatchIds([hist], true);
  assert.equal(res.duplicateDays.length, 1);
  assert.equal(res.duplicateDays[0].duplicateInvoiceCount, 3);
  assert.deepEqual(Array.from(res.extraCopyRowIds).sort(), ['s1b', 's2b', 's3b']);
});

test('findDuplicateInvoiceBatchIds: two non-overlapping partial uploads on the same day produce 0 duplicates', () => {
  const morning = makeBatch('pub-501', [
    makeRow({ id: 'm1', factura: 'FCV B 0001-00007251', efectivo: 27800, total: 27800 }),
    makeRow({ id: 'm2', factura: 'FCV B 0001-00007252', efectivo: 35000, total: 35000 }),
  ]);
  const afternoon = makeBatch('pub-502', [
    makeRow({ id: 't1', factura: 'FCV B 0001-00007253', efectivo: 79500, total: 79500 }),
    makeRow({ id: 't2', factura: 'FCV B 0001-00007254', efectivo: 38000, total: 38000 }),
  ]);

  const res = findDuplicateInvoiceBatchIds([morning, afternoon], true);
  assert.equal(res.duplicateRowCount, 0);
  assert.equal(res.duplicateDays.length, 0);
});


