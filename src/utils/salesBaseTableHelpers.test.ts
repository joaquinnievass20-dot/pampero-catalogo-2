import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseDragonfishReport,
  sanitizeDragonfishClientName,
} from './salesHelpers';
import {
  applyBaseGeneralCellEdit,
  applyBaseNoVentaCellEdit,
  applyBaseProductoCellEdit,
  applyColumnFiltersAndSort,
  EMPTY_FILTER_TOKEN,
  getColumnUniqueValues,
} from './salesBaseTableHelpers';
import {
  SalesBaseProductoItem,
  SalesGeneralRow,
  SalesNoVentaRecord,
} from '../types';

test('Dragonfish Day 9 regression: empty CLIENTE DESC never falls back to column L timestamps or CAMBIO notes', () => {
  // Simulates a Dragonfish sheet where col 4 is CLIENTE DESC (empty on Consumidor Final)
  // and col 11 contains HORA ("20:37:33") or OBSERVACIONES ("CAMBIO" / "CAMBIO- TALLE").
  const matrix: unknown[][] = [
    ['FECHA', 'COMPROBANTE', 'CLIENTE', 'CLIENTE DESC.', '', '', '', '', '', '', '', 'OBSERVACIONES'],
    ['09/12/2026', 'FCV B 0001-00005873', '', '', '', '', '', '', '', '', '', 'CAMBIO'],
    ['ARTICULO', 'DESCRIPCION', 'CANT.', 'PRECIO'],
    ['312106019', 'BERMUDA CARGO RIPSTOP', 1, 78000],
    ['VALOR', 'RECIBIDO'],
    ['EFECTIVO', 78000],
    ['09/12/2026', 'FCV B 0001-00007190', '', '', '', '', '', '', '', '', '', '20:37:33'],
    ['ARTICULO', 'DESCRIPCION', 'CANT.', 'PRECIO'],
    ['223321F', 'FAJA LUMBAR PAMPERO AMARILLA', 1, 26600],
    ['VALOR', 'RECIBIDO'],
    ['EFECTIVO', 26600],
    ['09/12/2026', 'FEN B 0006-00002904', '20123456789', 'CARRIZO RUBEN', '', '', '', '', '', '', '', '20:40:00'],
    ['ARTICULO', 'DESCRIPCION', 'CANT.', 'PRECIO'],
    ['212280101', 'BOMBACHA DE CAMPO', 1, 57800],
    ['VALOR', 'RECIBIDO'],
    ['EFECTIVO', 57800],
    ['09/12/2026', 'FCV B 0001-00007189', '', '', '', '', '', '', '', '', '', 'CAMBIO- TALLE'],
    ['ARTICULO', 'DESCRIPCION', 'CANT.', 'PRECIO'],
    ['143513002', 'MEDIA ALGODON', 1, 20200],
    ['VALOR', 'RECIBIDO'],
    ['EFECTIVO', 20200],
  ];

  const parsed = parseDragonfishReport(matrix, {
    batchId: 'batch-day9',
    local: 'MAIPU',
    vendedor: 'General',
    fallbackDateIso: '2026-12-09',
  });

  assert.equal(parsed.rows.length, 4);
  assert.equal(parsed.rows[0].cliente, 'Consumidor Final');
  assert.equal(parsed.rows[1].cliente, 'Consumidor Final');
  assert.equal(parsed.rows[2].cliente, 'CARRIZO RUBEN');
  assert.equal(parsed.rows[3].cliente, 'Consumidor Final');
});

test('sanitizeDragonfishClientName rejects timestamps, dates, numbers, and fallback exchange notes', () => {
  assert.equal(sanitizeDragonfishClientName('20:37:33'), 'Consumidor Final');
  assert.equal(sanitizeDragonfishClientName('09/12/2026'), 'Consumidor Final');
  assert.equal(sanitizeDragonfishClientName(new Date('2026-12-09')), 'Consumidor Final');
  assert.equal(sanitizeDragonfishClientName('CAMBIO- TALLE', { strictFallback: true }), 'Consumidor Final');
  assert.equal(sanitizeDragonfishClientName('CAMBIO', { strictFallback: true }), 'Consumidor Final');
  assert.equal(sanitizeDragonfishClientName('Carlos Ortiz'), 'Carlos Ortiz');
});

test('Excel column filters cascade across columns, handle empty values, and sort accurately', () => {
  const rows = [
    { local: 'Pampero Maipú', cliente: 'CARRIZO RUBEN', total: '57800', fecha: '09/12/2026' },
    { local: 'Pampero Maipú', cliente: '', total: '26600', fecha: '10/12/2026' },
    { local: 'Pampero Ciudad', cliente: 'Carlos Ortiz', total: '120000', fecha: '08/12/2026' },
  ];
  const getters = {
    local: (r: (typeof rows)[number]) => r.local,
    cliente: (r: (typeof rows)[number]) => r.cliente,
    total: (r: (typeof rows)[number]) => r.total,
    fecha: (r: (typeof rows)[number]) => r.fecha,
  };

  // Filter local = Pampero Maipú -> cliente options should only show CARRIZO RUBEN and (Vacío)
  const activeFilters = { local: new Set(['Pampero Maipú']) };
  const clientOpts = getColumnUniqueValues(rows, 'cliente', activeFilters, getters);
  assert.deepEqual(
    clientOpts.map((o) => [o.value, o.count]),
    [
      ['CARRIZO RUBEN', 1],
      [EMPTY_FILTER_TOKEN, 1],
    ]
  );

  // Local options itself should still show BOTH branches so user can change local filter
  const localOpts = getColumnUniqueValues(rows, 'local', activeFilters, getters);
  assert.equal(localOpts.length, 2);

  // Sorting numerically by total desc across all rows
  const sorted = applyColumnFiltersAndSort(
    rows,
    {},
    { key: 'total', direction: 'desc' },
    getters,
    { numericKeys: new Set(['total']) }
  );
  assert.deepEqual(
    sorted.map((r) => r.total),
    ['120000', '57800', '26600']
  );

  // Sorting chronologically by fecha asc
  const byDate = applyColumnFiltersAndSort(
    rows,
    {},
    { key: 'fecha', direction: 'asc' },
    getters,
    { dateKeys: new Set(['fecha']) }
  );
  assert.deepEqual(
    byDate.map((r) => r.fecha),
    ['08/12/2026', '09/12/2026', '10/12/2026']
  );
});

test('Inline cell edit helpers update derived fields cleanly across all 3 bases', () => {
  const baseRow: SalesGeneralRow = {
    id: 'r-1',
    batchId: 'b-1',
    dateIso: '2026-12-09',
    fecha: '09/12/2026',
    local: 'MAIPU',
    vendedor: 'General',
    factura: 'FCV B 0001-00007190',
    tipoCliente: 'Salón',
    cliente: '20:37:33',
    codigo: '223321F',
    detalle: 'FAJA LUMBAR',
    cantidad: 1,
    precioUnitario: 26600,
    efectivo: 26600,
    debito: 0,
    credito: 0,
    mercadoPago: 0,
    modo: 0,
    cuentaCorriente: 0,
    cheque: 0,
    tipoEmpresa: '',
    fechaPago: '09/12/2026',
    mesAnioPago: '12/2026',
    mesAnio: '12/2026',
    dia: 'Miércoles',
    total: 26600,
    hora: '20:37:33',
    horaGraf: '20',
  };

  const editedClient = applyBaseGeneralCellEdit(baseRow, 'cliente', 'Consumidor Final');
  assert.equal(editedClient.cliente, 'Consumidor Final');

  const editedPayment = applyBaseGeneralCellEdit(editedClient, 'debito', '10000');
  assert.equal(editedPayment.debito, 10000);
  assert.equal(editedPayment.total, 36600);

  const editedDate = applyBaseGeneralCellEdit(editedPayment, 'fecha', '15/01/2027');
  assert.equal(editedDate.dateIso, '2027-01-15');
  assert.equal(editedDate.fecha, '15/1/2027');
  assert.equal(editedDate.mesAnio, 'enero 2027');

  const nv: SalesNoVentaRecord = {
    id: 'nv-1',
    dateIso: '2026-12-09',
    fecha: '09/12/2026',
    hora: '10:15',
    horaGraf: 10,
    local: 'CIUDAD',
    vendedor: 'Lucas',
    codigo: '',
    articulo: '',
    sector: 'GENERAL',
    razon: 'SOLO MIRABA',
    createdAt: '2026-12-09T10:15:00.000Z',
  };
  const dict = new Map<string, SalesBaseProductoItem>([
    ['412541013', { code: '412541013', name: 'PANTALON ALVARO', sector: 'AVENTURA' }],
  ]);
  const editedNv = applyBaseNoVentaCellEdit(nv, 'codigo', '412541013', dict);
  assert.equal(editedNv.codigo, '412541013');
  assert.equal(editedNv.articulo, 'PANTALON ALVARO');
  assert.equal(editedNv.sector, 'AVENTURA');

  const editedNvHora = applyBaseNoVentaCellEdit(editedNv, 'hora', '18:45');
  assert.equal(editedNvHora.hora, '18:45');
  assert.equal(editedNvHora.horaGraf, 18);

  const bp: SalesBaseProductoItem = {
    code: '101',
    name: 'CAMISA',
    sector: 'INDUSTRIA',
    price: 50000,
  };
  const editedBp = applyBaseProductoCellEdit(bp, 'price', '55.500,00');
  assert.equal(editedBp.price, 55500);
});

test('isDragonfishComprobante rejects product descriptions containing hyphens and FE/NC substrings', async () => {
  const { isDragonfishComprobante, DEFAULT_DRAGONFISH_PARSER_CONFIG, findDuplicateInvoiceBatchIds } =
    await import('./salesHelpers');
  const { planBatchUpdatesForRowDeletion } = await import('./salesBaseTableHelpers');
  const prefixes = DEFAULT_DRAGONFISH_PARSER_CONFIG.comprobantePrefixes;

  // Real comprobantes MUST match
  assert.equal(isDragonfishComprobante('FCV B 0001-00007190', prefixes), true);
  assert.equal(isDragonfishComprobante('FEN B 0006-00002904', prefixes), true);
  assert.equal(isDragonfishComprobante('NC B 0001-00000012', prefixes), true);
  assert.equal(isDragonfishComprobante('TK B 0001-00004421', prefixes), true);
  assert.equal(isDragonfishComprobante('FAC A 0001-00000900', prefixes), true);

  // Product names with hyphens + FE / NC substrings MUST NOT match
  assert.equal(isDragonfishComprobante('FERCHU-ZAPATILLA FANTASIA NIÑO CORDON', prefixes), false);
  assert.equal(isDragonfishComprobante('CARTERA LA ESTANCIA - CHICA', prefixes), false);
  assert.equal(isDragonfishComprobante('2026-12-09', prefixes), false);

  // Duplicate check ignores DEV / DEVOLUCIÓN return rows
  const fakeReturnBatches = [
    {
      id: 'b-1',
      source: 'publico' as const,
      branch: 'MAIPU',
      dateIso: '2026-12-09',
      createdAt: '2026-12-09T10:00:00.000Z',
      updatedAt: '2026-12-09T10:00:00.000Z',
      rows: [
        {
          id: 'r1',
          batchId: 'b-1',
          dateIso: '2026-12-09',
          fecha: '09/12/2026',
          local: 'MAIPU',
          vendedor: 'General',
          factura: 'FCV B 0001-00009999',
          tipoCliente: 'Salón' as const,
          cliente: 'Consumidor Final',
          codigo: '811147008',
          detalle: 'MUSCULOSA ALUMINE',
          cantidad: 1,
          precioUnitario: 35300,
          efectivo: 0,
          debito: 0,
          credito: 35300,
          mercadoPago: 0,
          modo: 0,
          cuentaCorriente: 0,
          cheque: 0,
          tipoEmpresa: '' as const,
          fechaPago: '09/12/2026',
          mesAnioPago: '2026-12',
          mesAnio: 'diciembre 2026',
          dia: '3-Miércoles',
          total: 35300,
          hora: '',
          horaGraf: '',
        },
        {
          id: 'r2',
          batchId: 'b-1',
          dateIso: '2026-12-09',
          fecha: '09/12/2026',
          local: 'MAIPU',
          vendedor: 'General',
          factura: 'FCV B 0001-00009999',
          tipoCliente: 'Salón' as const,
          cliente: 'Consumidor Final',
          codigo: 'DEV',
          detalle: 'DEVOLUCIÓN / SALDO A FAVOR',
          cantidad: 1,
          precioUnitario: 0,
          efectivo: 0,
          debito: 0,
          credito: 22000,
          mercadoPago: 0,
          modo: 0,
          cuentaCorriente: 0,
          cheque: 0,
          tipoEmpresa: '' as const,
          fechaPago: '09/12/2026',
          mesAnioPago: '2026-12',
          mesAnio: 'diciembre 2026',
          dia: '3-Miércoles',
          total: 22000,
          hora: '',
          horaGraf: '',
        },
      ],
    },
  ];

  const dupRes = findDuplicateInvoiceBatchIds(fakeReturnBatches, true);
  assert.equal(dupRes.duplicateRowCount, 0);

  // Partial row deletion updates batch instead of deleting the whole batch
  const partialPlan = planBatchUpdatesForRowDeletion(fakeReturnBatches, new Set(['r2']));
  assert.equal(partialPlan.deletedRowCount, 1);
  assert.equal(partialPlan.batchIdsToDelete.length, 0);
  assert.equal(partialPlan.batchesToUpdate.length, 1);
  assert.equal(partialPlan.batchesToUpdate[0].rows.length, 1);
  assert.equal(partialPlan.batchesToUpdate[0].rows[0].id, 'r1');

  // Full batch row deletion deletes batch entirely
  const fullPlan = planBatchUpdatesForRowDeletion(fakeReturnBatches, new Set(['r1', 'r2']));
  assert.equal(fullPlan.deletedRowCount, 2);
  assert.deepEqual(fullPlan.batchIdsToDelete, ['b-1']);
  assert.equal(fullPlan.batchesToUpdate.length, 0);
});

test('Dragonfish Foto 1: extracts Nombre seller per invoice (including left-shifted $0 exchange rows) without overwriting Cliente desc.', async () => {
  const { resolveCanonicalSellerName } = await import('./teamAccountsRules');
  const staff = [
    { id: '1', name: 'Romina Geminian', email: 'romina@pampero.com', role: 'employee' as const, roleLabel: 'Empleado' as const },
    { id: '2', name: 'Agustín Abatte', email: 'agustin@pampero.com', role: 'employee' as const, roleLabel: 'Empleado' as const },
  ];

  // Exact layout from Foto 1:
  // Row 1 (CAMBIO $0): Subtotal bruto & Dtos. empty, so 09:25:35 and ROMINA G shift left
  // Row 2 (MELISA TREBIS $73.000): 73.340,00 | -340,00 | 12:00:05 | AGUSTIN ABATTE aligned under Nombre
  const matrix: unknown[][] = [
    ['Fecha', 'Comprobante', 'Cliente', 'Cliente desc.', 'Subtotal bruto', 'Dtos.', 'Hora alta', 'Nombre'],
    ['15/12/26', 'FCV B 0001-00003536', '674', 'CAMBIO', '09:25:35', 'ROMINA G', '', ''],
    ['Artículo', 'Artículo descripción', 'Cantidad', 'Precio', 'Bruto', 'Rec.', 'Total'],
    ['411140214', 'REMERA RUTA 40', -1, '', '', '', ''],
    ['411122220', 'REMERA TIMBO', 1, '', '', '', ''],
    ['Totale', '', 0, '', '', '', ''],
    ['Valor', 'Descripción', 'Recibido', '% Rec', 'Monto recargo', 'Total'],
    ['Totale'],
    ['Fecha', 'Comprobante', 'Cliente', 'Cliente desc.', 'Subtotal bruto', 'Dtos.', 'Hora alta', 'Nombre'],
    ['15/12/26', 'FCV B 0001-00003537', '39591426', 'MELISA TREBIS', '73.340,00', '-340,00', '12:00:05', 'AGUSTIN ABATTE'],
    ['Artículo', 'Artículo descripción', 'Cantidad', 'Precio', 'Bruto', 'Rec.', 'Total'],
    ['411122237', 'POLO RAÍCES', 1, '77.200,00', '73.340,00', '73.000,00'],
    ['Totale', '', 1],
    ['Valor', 'Descripción', 'Recibido', '% Rec', 'Monto recargo', 'Total'],
    ['0', 'PESOS', '73.000,00', '', '73.000,00', '73.000,00'],
    ['Totale', '', '', '0,00', '73.000,00'],
  ];

  const parsed = parseDragonfishReport(matrix, {
    batchId: 'batch-foto1',
    local: 'CIUDAD',
    vendedor: 'General',
    fallbackDateIso: '2026-12-15',
    resolveSellerName: (raw) =>
      resolveCanonicalSellerName(raw, staff, { fallback: raw, includeBranchLabels: false }),
  });

  assert.equal(parsed.diagnostics.detectedVendedorColumn, true);
  assert.equal(parsed.diagnostics.detectedSellersCount, 2);
  assert.equal(parsed.invoices.length, 2);

  // Invoice 1: CAMBIO exchange handled by Romina Geminian (resolved from "ROMINA G")
  assert.equal(parsed.invoices[0].cliente, 'CAMBIO');
  assert.equal(parsed.invoices[0].vendedor, 'Romina Geminian');
  assert.equal(parsed.invoices[0].hora, '09:25:35');

  // Invoice 2: MELISA TREBIS sale handled by Agustín Abatte (resolved from "AGUSTIN ABATTE")
  assert.equal(parsed.invoices[1].cliente, 'MELISA TREBIS');
  assert.equal(parsed.invoices[1].vendedor, 'Agustín Abatte');
  assert.equal(parsed.invoices[1].hora, '12:00:05');

  // Output rows carry their respective resolved sellers into the vendedor column
  const rowMelisa = parsed.rows.find((r) => r.factura === 'FCV B 0001-00003537');
  assert.ok(rowMelisa);
  assert.equal(rowMelisa.cliente, 'MELISA TREBIS');
  assert.equal(rowMelisa.vendedor, 'Agustín Abatte');

  const rowsCambio = parsed.rows.filter((r) => r.factura === 'FCV B 0001-00003536');
  assert.ok(rowsCambio.length >= 1);
  rowsCambio.forEach((r) => {
    assert.equal(r.vendedor, 'Romina Geminian');
  });
});

test('Dragonfish payment classification routes VALOR MERCADO PAGO and TRANSFERENCIA to mercadoPago, PAGO EFECTIVO to efectivo, and never dumps unknown lines into credito', () => {
  const matrix: unknown[][] = [
    ['Fecha', 'Comprobante', 'Cliente', 'Cliente desc.', 'Hora alta', 'Nombre'],
    ['15/12/26', 'FCV B 0001-00008001', '1', 'CLIENTE MP', '10:00:00', 'LUCAS'],
    ['Artículo', 'Artículo descripción', 'Cantidad', 'Precio', 'Total'],
    ['101', 'CAMISA', 1, '50.000,00', '50.000,00'],
    ['Valor', 'Descripción', 'Recibido', 'Total'],
    ['VALOR MERCADO PAGO', '', '30.000,00', '30.000,00'],
    ['TRANSFERENCIA BANCARIA', '', '20.000,00', '20.000,00'],
    ['Fecha', 'Comprobante', 'Cliente', 'Cliente desc.', 'Hora alta', 'Nombre'],
    ['15/12/26', 'FCV B 0001-00008002', '2', 'CLIENTE EFEC', '11:00:00', 'LUCAS'],
    ['Artículo', 'Artículo descripción', 'Cantidad', 'Precio', 'Total'],
    ['102', 'PANTALON', 1, '40.000,00', '40.000,00'],
    ['Valor', 'Descripción', 'Recibido', 'Total'],
    ['PAGO EFECTIVO', '', '40.000,00', '40.000,00'],
    ['OBSERVACION RARA SIN MEDIO', '', '10.000,00', '10.000,00'],
  ];

  const parsed = parseDragonfishReport(matrix, {
    batchId: 'batch-pay-reg',
    local: 'CIUDAD',
    vendedor: 'General',
    fallbackDateIso: '2026-12-15',
  });

  const rowMp = parsed.rows.find((r) => r.factura === 'FCV B 0001-00008001');
  assert.ok(rowMp);
  assert.equal(rowMp.mercadoPago, 50000);
  assert.equal(rowMp.credito, 0);
  assert.equal(rowMp.cheque, 0);

  const rowEf = parsed.rows.find((r) => r.factura === 'FCV B 0001-00008002');
  assert.ok(rowEf);
  assert.equal(rowEf.efectivo, 40000);
  assert.equal(rowEf.credito, 0);
  assert.equal(rowEf.mercadoPago, 0);
});

test('Dragonfish Ciudad regression: Date objects in Fecha never hijack Hora alta, and merged-cell shifted / coded / multiline sellers are extracted per invoice', async () => {
  const { resolveCanonicalSellerName } = await import('./teamAccountsRules');
  const staff = [
    { id: '1', name: 'Romina Geminian', email: 'romina@pampero.com', role: 'employee' as const, roleLabel: 'Empleado' as const },
    { id: '2', name: 'Agustín Abatte', email: 'agustin@pampero.com', role: 'employee' as const, roleLabel: 'Empleado' as const },
    { id: '3', name: 'Luz Bertolo', email: 'luz@pampero.com', role: 'employee' as const, roleLabel: 'Empleado' as const },
  ];

  const matrix: unknown[][] = [
    ['Fecha', 'Comprobante', 'Cliente', 'Cliente desc.', 'Subtotal bruto', 'Dtos.', 'Hora alta', 'Vendedor desc.', ''],
    [new Date('2026-12-16T00:00:00.000Z'), 'FCV B 0001-00004001', '', '', '45.000,00', '0,00', 0.4375, '', '01 - ROMINA G'],
    ['Artículo', 'Artículo descripción', 'Cantidad', 'Precio', 'Bruto', 'Total'],
    ['101', 'CAMISA PAMPERO', 1, '45.000,00', '45.000,00', '45.000,00'],
    ['Valor', 'Descripción', 'Recibido'],
    ['0', 'PESOS', '45.000,00'],
    [46372, 'FCV B 0001-00004002', '30111222', 'JUAN PEREZ', '60.000,00', '', '12:30:15 p. m.', 'AGUSTIN ABATTE', ''],
    ['Artículo', 'Artículo descripción', 'Cantidad', 'Precio', 'Bruto', 'Total'],
    ['102', 'PANTALON CARGO', 1, '60.000,00', '60.000,00', '60.000,00'],
    ['Valor', 'Descripción', 'Recibido'],
    ['1', 'MERCADO PAGO', '60.000,00'],
    [46372, 'FCV B 0001-00004003', '', '', '30.000,00', '', '15:10:00', '', ''],
    ['Vendedor:', 'LUZ'],
    ['Artículo', 'Artículo descripción', 'Cantidad', 'Precio', 'Bruto', 'Total'],
    ['103', 'GORRA', 1, '30.000,00', '30.000,00', '30.000,00'],
    ['Valor', 'Descripción', 'Recibido'],
    ['0', 'PESOS', '30.000,00'],
  ];

  const parsed = parseDragonfishReport(matrix, {
    batchId: 'batch-ciudad-reg',
    local: 'CIUDAD',
    vendedor: 'General',
    fallbackDateIso: '2026-12-16',
    resolveSellerName: (raw) =>
      resolveCanonicalSellerName(raw, staff, { fallback: raw, includeBranchLabels: false }),
  });

  assert.equal(parsed.invoices.length, 3);
  assert.equal(parsed.diagnostics.detectedSellersCount, 3);

  assert.equal(parsed.invoices[0].dateIso, '2026-12-16');
  assert.equal(parsed.invoices[0].hora, '10:30:00');
  assert.equal(parsed.invoices[0].vendedor, 'Romina Geminian');

  assert.equal(parsed.invoices[1].hora, '12:30:15');
  assert.equal(parsed.invoices[1].vendedor, 'Agustín Abatte');

  assert.equal(parsed.invoices[2].hora, '15:10:00');
  assert.equal(parsed.invoices[2].vendedor, 'Luz Bertolo');
});

test('Dragonfish Ciudad screenshot exact layout (VERONICA RAINA / AGUSTIN ABATTE + MARIA DE LOS ANGELES ESTRELLA / ROMINA GEMINIAN + page-break repeat)', async () => {
  const { rawInputToMatrix } = await import('./salesHelpers');
  const { resolveCanonicalSellerName } = await import('./teamAccountsRules');
  const staff = [
    { id: '1', name: 'Romina Geminian', email: 'romina@pampero.com', role: 'employee' as const, roleLabel: 'Empleado' as const },
    { id: '2', name: 'Agustín Abatte', email: 'agustin@pampero.com', role: 'employee' as const, roleLabel: 'Empleado' as const },
  ];

  // Reproduces both Excel cells (Dtos. blank so 12:01:35 shifts under Dtos.) AND space-aligned paste
  const pastedReport = [
    'Fecha  Comprobante  Cliente  Cliente desc.  Subtotal bruto  Dtos.  Hora alta  Nombre',
    '15/12/26  FCV B 0001-00003538  27529622  VERONICA RAINA  30.000,00  12:01:35  AGUSTIN ABATTE',
    'Artículo  Artículo descripción  Cantidad  Precio  Bruto  Rec.  Total',
    '22121304M  ALPARGATA GOMA EVA REFORZADA ADULTO  1,00  30.000,00  30.000,00  30.000,00',
    '22121304M  ALPARGATA GOMA EVA REFORZADA ADULTO  1,00',
    'Totale  2,00',
    'Valor  Descripción  Recibido  % Rec  Monto recargo  Total',
    'MP  MERCADOPAGO  30.000,00',
    'Totale  0,00  30.000,00',
    'Fecha  Comprobante  Cliente  Cliente desc.  Subtotal bruto  Dtos.  Hora alta  Nombre',
    '15/12/26  FEN B 0009-00004241  12481346  MARIA DE LOS ANGELES ESTRELLA  85.000,00  11:17:01  ROMINA GEMINIAN',
    'Artículo  Artículo descripción  Cantidad  Precio  Bruto  Rec.  Total',
    '111138002  CHOMBA M/C MICROPIQUE HOMBRE  1,00  35.000,00  35.000,00  35.000,00',
    '812543001  CAPRI ERNESTINA  1,00  50.000,00  50.000,00  50.000,00',
    'Totale  2,00',
    'Valor  Descripción  Recibido  % Rec  Monto recargo  Total',
    'MA  MASTERCARD  85.000,00',
    'Fecha  Comprobante  Cliente  Cliente desc.  Subtotal bruto  Dtos.  Hora alta  Nombre',
    '15/12/26  FEN B 0009-00004241  12481346  MARIA DE LOS ANGELES ESTRELLA  85.000,00  11:17:01  ROMINA GEMINIAN',
    'Totale  0,00  85.000,00',
  ].join('\n');

  const matrix = rawInputToMatrix(pastedReport);
  const parsed = parseDragonfishReport(matrix, {
    batchId: 'batch-ciudad-screenshot',
    local: 'CIUDAD',
    vendedor: 'General',
    fallbackDateIso: '2026-12-15',
    resolveSellerName: (raw) =>
      resolveCanonicalSellerName(raw, staff, { fallback: raw, includeBranchLabels: false }),
  });

  // Page-break duplicate header must NOT create a 3rd invoice
  assert.equal(parsed.invoices.length, 2);
  assert.equal(parsed.diagnostics.detectedSellersCount, 2);

  const invVeronica = parsed.invoices.find((i) => i.comprobante === 'FCV B 0001-00003538')!;
  assert.ok(invVeronica);
  assert.equal(invVeronica.cliente, 'VERONICA RAINA');
  assert.equal(invVeronica.hora, '12:01:35');
  assert.equal(invVeronica.vendedor, 'Agustín Abatte');

  const invMaria = parsed.invoices.find((i) => i.comprobante === 'FEN B 0009-00004241')!;
  assert.ok(invMaria);
  assert.equal(invMaria.cliente, 'MARIA DE LOS ANGELES ESTRELLA');
  assert.equal(invMaria.hora, '11:17:01');
  assert.equal(invMaria.vendedor, 'Romina Geminian');

  const rowsVeronica = parsed.rows.filter((r) => r.factura === 'FCV B 0001-00003538');
  assert.ok(rowsVeronica.length >= 1);
  assert.equal(rowsVeronica[0].vendedor, 'Agustín Abatte');
  assert.equal(
    rowsVeronica.reduce((acc, r) => acc + r.mercadoPago, 0),
    30000
  );
  assert.equal(
    rowsVeronica.reduce((acc, r) => acc + r.credito, 0),
    0
  );

  const rowsMaria = parsed.rows.filter((r) => r.factura === 'FEN B 0009-00004241');
  assert.equal(rowsMaria.length, 2);
  rowsMaria.forEach((r) => assert.equal(r.vendedor, 'Romina Geminian'));
  assert.equal(
    rowsMaria.reduce((acc, r) => acc + r.credito, 0),
    85000
  );
});

test('findDuplicateInvoiceBatchIds eliminates false positives on chunked imports, skipped return rows, sorted items, promo $0 lines, and Salon vs Empresa', async () => {
  const { findDuplicateInvoiceBatchIds } = await import('./salesHelpers');

  const mkRow = (overrides: Record<string, any>) => ({
    id: overrides.id || 'r-' + Math.random().toString(36).slice(2, 7),
    batchId: overrides.batchId || 'b1',
    dateIso: overrides.dateIso || '2026-12-15',
    fecha: overrides.fecha || '15/12/2026',
    local: overrides.local || 'CIUDAD',
    vendedor: overrides.vendedor || 'Romina Geminian',
    factura: overrides.factura || 'FCV B 0001-00003538',
    tipoCliente: (overrides.tipoCliente || 'Salón') as 'Salón' | 'Empresa',
    cliente: overrides.cliente || 'VERONICA RAINA',
    codigo: overrides.codigo || '22121304M',
    detalle: overrides.detalle || 'ALPARGATA GOMA EVA',
    cantidad: overrides.cantidad ?? 1,
    precioUnitario: overrides.precioUnitario ?? 30000,
    efectivo: overrides.efectivo ?? 0,
    debito: overrides.debito ?? 0,
    credito: overrides.credito ?? 0,
    mercadoPago: overrides.mercadoPago ?? 0,
    modo: overrides.modo ?? 0,
    cuentaCorriente: overrides.cuentaCorriente ?? 0,
    cheque: overrides.cheque ?? 0,
    tipoEmpresa: '' as const,
    fechaPago: overrides.fechaPago || '15/12/2026',
    mesAnioPago: '2026-12',
    mesAnio: 'diciembre 2026',
    dia: '2-Martes',
    total: overrides.total ?? 0,
    hora: overrides.hora ?? '12:01:35',
    horaGraf: '12:00',
  });

  // 1. Multi-item invoice split across historical import sibling chunks (c0 & c1)
  // Even if c1 arrives BEFORE c0 in Firestore array order!
  const chunkedHistorical = [
    {
      id: 'hist-1700000000000-c1',
      source: 'historico' as const,
      branch: 'CIUDAD',
      dateIso: '2026-12-15',
      createdAt: '2026-12-15T20:00:00Z',
      updatedAt: '2026-12-15T20:00:00Z',
      rows: [
        mkRow({
          id: 'h-r2',
          batchId: 'hist-1700000000000-c1',
          factura: 'FEN B 0009-00004241',
          codigo: '812543001',
          detalle: 'CAPRI ERNESTINA',
          precioUnitario: 50000,
          credito: 0,
          total: 0,
        }),
      ],
    },
    {
      id: 'hist-1700000000000-c0',
      source: 'historico' as const,
      branch: 'CIUDAD',
      dateIso: '2026-12-15',
      createdAt: '2026-12-15T20:00:00Z',
      updatedAt: '2026-12-15T20:00:00Z',
      rows: [
        mkRow({
          id: 'h-r1',
          batchId: 'hist-1700000000000-c0',
          factura: 'FEN B 0009-00004241',
          codigo: '111138002',
          detalle: 'CHOMBA MICROPIQUE',
          precioUnitario: 35000,
          credito: 85000,
          total: 85000,
        }),
      ],
    },
  ];
  assert.equal(findDuplicateInvoiceBatchIds(chunkedHistorical, true).duplicateRowCount, 0);

  // 2. Single invoice with a skipped negative return item between 2 positive items
  const withInterleavedReturn = [
    {
      id: 'pub-1',
      source: 'publico' as const,
      branch: 'CIUDAD',
      dateIso: '2026-12-15',
      createdAt: '2026-12-15T20:00:00Z',
      updatedAt: '2026-12-15T20:00:00Z',
      rows: [
        mkRow({ id: 'ret-1', codigo: 'SKU-A', detalle: 'CAMISA', cantidad: 1, precioUnitario: 40000, efectivo: 40000, total: 40000 }),
        mkRow({ id: 'ret-2', codigo: 'SKU-OLD', detalle: 'CAMBIO', cantidad: -1, precioUnitario: 0, efectivo: 0, total: 0 }),
        mkRow({ id: 'ret-3', codigo: 'SKU-B', detalle: 'PANTALON', cantidad: 1, precioUnitario: 40000, efectivo: 0, total: 0 }),
      ],
    },
  ];
  assert.equal(findDuplicateInvoiceBatchIds(withInterleavedReturn, true).duplicateRowCount, 0);

  // 3. Sorted/interleaved multi-item invoice (different items separated by another invoice) + Promo 2x1 ($30k + $0) + Salon vs Empresa
  const sortedAndPromo = [
    {
      id: 'hist-2000-c0',
      source: 'historico' as const,
      branch: 'CIUDAD',
      dateIso: '2026-12-15',
      createdAt: '2026-12-15T20:00:00Z',
      updatedAt: '2026-12-15T20:00:00Z',
      rows: [
        mkRow({ id: 'p1', factura: 'FCV B 0001-00003538', codigo: '22121304M', precioUnitario: 30000, mercadoPago: 30000, total: 30000 }),
        mkRow({ id: 'p2', factura: 'FCV B 0001-00003538', codigo: '22121304M', precioUnitario: 0, mercadoPago: 0, total: 0 }),
        mkRow({ id: 's1', factura: 'FCV B 0001-00000003', tipoCliente: 'Salón', codigo: 'SKU-1', precioUnitario: 20000, efectivo: 50000, total: 50000 }),
        mkRow({ id: 'other', factura: 'FCV B 0001-00009999', tipoCliente: 'Salón', codigo: 'SKU-X', precioUnitario: 10000, efectivo: 10000, total: 10000 }),
        mkRow({ id: 's2', factura: 'FCV B 0001-00000003', tipoCliente: 'Salón', codigo: 'SKU-2', detalle: 'OTRO ARTICULO', precioUnitario: 30000, efectivo: 0, total: 0 }),
        mkRow({ id: 'emp1', factura: 'FCV B 0001-00000003', tipoCliente: 'Empresa', codigo: 'SKU-1', precioUnitario: 20000, mercadoPago: 20000, total: 20000 }),
      ],
    },
  ];
  assert.equal(findDuplicateInvoiceBatchIds(sortedAndPromo, true).duplicateRowCount, 0);
});

test('findDuplicateInvoiceBatchIds accurately flags genuine double-loaded closings and isolates extraCopyRowIds', async () => {
  const { findDuplicateInvoiceBatchIds } = await import('./salesHelpers');

  const mkRow = (overrides: Record<string, any>) => ({
    id: overrides.id,
    batchId: overrides.batchId,
    dateIso: '2026-12-15',
    fecha: '15/12/2026',
    local: 'CIUDAD',
    vendedor: 'Agustín Abatte',
    factura: overrides.factura || 'FCV B 0001-00003537',
    tipoCliente: 'Salón' as const,
    cliente: 'MELISA TREBIS',
    codigo: overrides.codigo || '411122237',
    detalle: overrides.detalle || 'POLO RAICES',
    cantidad: 1,
    precioUnitario: 77200,
    efectivo: overrides.efectivo ?? 73000,
    debito: 0,
    credito: 0,
    mercadoPago: 0,
    modo: 0,
    cuentaCorriente: 0,
    cheque: 0,
    tipoEmpresa: '' as const,
    fechaPago: '15/12/2026',
    mesAnioPago: '2026-12',
    mesAnio: 'diciembre 2026',
    dia: '2-Martes',
    total: overrides.total ?? 73000,
    hora: '12:00:05',
    horaGraf: '12:00',
  });

  // Case A: Same closing uploaded twice in 2 distinct live batches
  const doubleLiveUpload = [
    {
      id: 'pub-first',
      source: 'publico' as const,
      branch: 'CIUDAD',
      dateIso: '2026-12-15',
      createdAt: '2026-12-15T19:00:00Z',
      updatedAt: '2026-12-15T19:00:00Z',
      rows: [mkRow({ id: 'orig-1', batchId: 'pub-first' })],
    },
    {
      id: 'pub-second',
      source: 'publico' as const,
      branch: 'CIUDAD',
      dateIso: '2026-12-15',
      createdAt: '2026-12-15T19:05:00Z',
      updatedAt: '2026-12-15T19:05:00Z',
      rows: [mkRow({ id: 'dup-1', batchId: 'pub-second' })],
    },
  ];
  const resA = findDuplicateInvoiceBatchIds(doubleLiveUpload, true);
  assert.equal(resA.duplicateRowCount, 2);
  assert.equal(resA.duplicateCopyRowCount, 1);
  assert.equal(resA.duplicateRowIds.has('orig-1'), true);
  assert.equal(resA.duplicateRowIds.has('dup-1'), true);
  assert.equal(resA.extraCopyRowIds.has('orig-1'), false);
  assert.equal(resA.extraCopyRowIds.has('dup-1'), true);

  // Case B: Same closing pasted twice inside ONE historical Excel sheet (F1, F2, F1, F2)
  const pastedTwiceInSheet = [
    {
      id: 'hist-3000-c0',
      source: 'historico' as const,
      branch: 'CIUDAD',
      dateIso: '2026-12-15',
      createdAt: '2026-12-15T20:00:00Z',
      updatedAt: '2026-12-15T20:00:00Z',
      rows: [
        mkRow({ id: 'a1', batchId: 'hist-3000-c0', factura: 'FCV B 0001-00003537' }),
        mkRow({ id: 'b1', batchId: 'hist-3000-c0', factura: 'FCV B 0001-00003538', codigo: '22121304M', detalle: 'ALPARGATA' }),
        mkRow({ id: 'a2', batchId: 'hist-3000-c0', factura: 'FCV B 0001-00003537' }),
        mkRow({ id: 'b2', batchId: 'hist-3000-c0', factura: 'FCV B 0001-00003538', codigo: '22121304M', detalle: 'ALPARGATA' }),
      ],
    },
  ];
  const resB = findDuplicateInvoiceBatchIds(pastedTwiceInSheet, true);
  assert.equal(resB.duplicateRowCount, 4);
  assert.equal(resB.duplicateCopyRowCount, 2);
  assert.deepEqual(Array.from(resB.extraCopyRowIds).sort(), ['a2', 'b2']);

  // Case C: Single-row invoice literally pasted twice back-to-back with identical payment/total > 0
  const backToBackClone = [
    {
      id: 'hist-4000-c0',
      source: 'historico' as const,
      branch: 'CIUDAD',
      dateIso: '2026-12-15',
      createdAt: '2026-12-15T20:00:00Z',
      updatedAt: '2026-12-15T20:00:00Z',
      rows: [
        mkRow({ id: 'c1', batchId: 'hist-4000-c0', factura: 'FCV B 0001-00003537' }),
        mkRow({ id: 'c2', batchId: 'hist-4000-c0', factura: 'FCV B 0001-00003537' }),
      ],
    },
  ];
  const resC = findDuplicateInvoiceBatchIds(backToBackClone, true);
  assert.equal(resC.duplicateRowCount, 2);
  assert.equal(resC.duplicateCopyRowCount, 1);
  assert.deepEqual(Array.from(resC.extraCopyRowIds), ['c2']);
});


