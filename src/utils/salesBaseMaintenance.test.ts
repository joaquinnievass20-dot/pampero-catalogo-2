import test from 'node:test';
import assert from 'node:assert/strict';
import { SalesBatchRecord, SalesNoVentaRecord, UserSession } from '../types';
import {
  compareBaseGeneralWithExcel,
  findLatestHistoricalSalesBatches,
  findLatestNoVentasImportBatch,
  isSalesBaseAdmin,
  parseBaseGeneralMatrix,
  parseBaseProductoMatrix,
  pickBestBaseGeneralSheetName,
  planAddMissingBaseGeneralRowsFromExcel,
  planRepairBaseGeneralPaymentsFromExcel,
} from './salesBaseMaintenance';

test('isSalesBaseAdmin allows ONLY Joaquín Nievas (master admin) and blocks other admins, sellers, encargados, and branch accounts', () => {
  const master: UserSession = {
    id: 'master',
    name: 'Joaquín Nievas',
    email: 'joaquinnievass20@gmail.com',
    role: 'admin',
  };
  const anotherAdmin: UserSession = {
    id: 'a2',
    name: 'Otro Admin',
    email: 'otro.admin@pampero.com',
    role: 'admin',
  };
  const seller: UserSession = {
    id: 'e1',
    name: 'Lucas',
    email: 'lucas@pampero.com',
    role: 'employee',
    sellerRole: 'vendedor',
  };
  const encargado: UserSession = {
    id: 'e2',
    name: 'Carolina',
    email: 'carolina@pampero.com',
    role: 'employee',
    sellerRole: 'encargado',
  };
  const branchAcc: UserSession = {
    id: 'b1',
    name: 'Suc. Ciudad',
    email: 'ciudad@pampero.com',
    role: 'employee',
    isBranchAccount: true,
    sellerRole: 'admin',
  };

  assert.equal(isSalesBaseAdmin(master), true);
  assert.equal(isSalesBaseAdmin(anotherAdmin), false);
  assert.equal(isSalesBaseAdmin(seller), false);
  assert.equal(isSalesBaseAdmin(encargado), false);
  assert.equal(isSalesBaseAdmin(branchAcc), false);
  assert.equal(isSalesBaseAdmin(null), false);
});

test('findLatestNoVentasImportBatch isolates only the most recent Excel import without touching manual entries', () => {
  const records: SalesNoVentaRecord[] = [
    {
      id: 'nv-1700000000000-abcd',
      dateIso: '2026-12-10',
      fecha: '10/12/2026',
      hora: '10:00',
      horaGraf: 10,
      local: 'CIUDAD',
      vendedor: 'Romina',
      codigo: '',
      articulo: 'Camisa',
      sector: 'INDUSTRIA',
      razon: 'NO HAY TALLE',
      createdBy: 'Romina',
      createdAt: '2026-12-10T13:00:00.000Z',
    },
    {
      id: 'nv-imp-1700000001000-1',
      dateIso: '2026-12-08',
      fecha: '8/12/2026',
      hora: '11:00',
      horaGraf: 11,
      local: 'MAIPU',
      vendedor: 'Lucas',
      codigo: '',
      articulo: 'Botin',
      sector: 'CALZADOS',
      razon: 'MUY CARO',
      createdBy: 'Importación Excel',
      createdAt: '2026-12-08T14:00:00.000Z',
    },
    {
      id: 'nv-imp-1700000009000-1',
      dateIso: '2026-12-09',
      fecha: '9/12/2026',
      hora: '12:00',
      horaGraf: 12,
      local: 'CIUDAD',
      vendedor: 'Luz',
      codigo: '',
      articulo: 'Bombacha',
      sector: 'RURAL',
      razon: 'FALTA DE STOCK',
      createdBy: 'Importación Excel',
      createdAt: '2026-12-09T15:00:00.000Z',
    },
    {
      id: 'nv-imp-1700000009000-2',
      dateIso: '2026-12-09',
      fecha: '9/12/2026',
      hora: '12:15',
      horaGraf: 12,
      local: 'MAIPU',
      vendedor: 'Luz',
      codigo: '',
      articulo: 'Campera',
      sector: 'AVENTURA',
      razon: 'NO HAY COLOR',
      createdBy: 'Importación Excel',
      createdAt: '2026-12-09T15:00:00.000Z',
    },
  ];

  const latest = findLatestNoVentasImportBatch(records);
  assert.ok(latest);
  assert.equal(latest.count, 2);
  assert.deepEqual(latest.ids, ['nv-imp-1700000009000-1', 'nv-imp-1700000009000-2']);
});

test('findLatestHistoricalSalesBatches groups multi-chunk hist imports together', () => {
  const batches: SalesBatchRecord[] = [
    {
      id: 'pub-2026-12-10-1',
      source: 'publico',
      branch: 'CIUDAD',
      dateIso: '2026-12-10',
      rows: [],
      createdBy: 'Romina',
      createdAt: '2026-12-10T20:00:00.000Z',
      updatedAt: '2026-12-10T20:00:00.000Z',
    },
    {
      id: 'hist-1700000005000-c0',
      source: 'historico',
      branch: 'CIUDAD',
      dateIso: '2026-11-01',
      rows: [{ id: 'r1' } as any, { id: 'r2' } as any],
      createdBy: 'Joaquín',
      createdAt: '2026-12-09T10:00:00.000Z',
      updatedAt: '2026-12-09T10:00:00.000Z',
    },
    {
      id: 'hist-1700000005000-c1',
      source: 'historico',
      branch: 'MAIPU',
      dateIso: '2026-11-02',
      rows: [{ id: 'r3' } as any],
      createdBy: 'Joaquín',
      createdAt: '2026-12-09T10:00:00.000Z',
      updatedAt: '2026-12-09T10:00:00.000Z',
    },
  ];

  const latest = findLatestHistoricalSalesBatches(batches);
  assert.ok(latest);
  assert.deepEqual(latest.batchIds, ['hist-1700000005000-c0', 'hist-1700000005000-c1']);
  assert.equal(latest.rowCount, 3);
});

test('parseBaseGeneralMatrix and parseBaseProductoMatrix parse rows cleanly for preview', () => {
  const genMatrix = [
    ['FECHA', 'LOCAL', 'VENDEDOR', 'FACTURA', 'TIPO CLIENTE', 'CLIENTE', 'CÓDIGO', 'DETALLE', 'CANTIDAD', 'P. UNIT', 'EFECTIVO'],
    ['10/12/2026', 'Pampero Maipú', 'Lucas', 'FC-0001', 'Salón', 'Consumidor Final', '101', 'Pantalón', 2, 25000, 50000],
  ];
  const genRes = parseBaseGeneralMatrix(genMatrix, {
    createdBy: 'Joaquín Nievas',
    now: new Date('2026-12-10T15:00:00.000Z'),
  });
  assert.equal(genRes.rows.length, 1);
  assert.equal(genRes.batches.length, 1);
  assert.equal(genRes.rows[0].local, 'MAIPU');
  assert.equal(genRes.rows[0].total, 50000);

  const prodMatrix = [
    ['CODIGO', 'NOMBRE', 'SECTOR', 'PRECIO_PUBLICO'],
    ['312131101', 'PANTALON CARGO', 'industria', '45000'],
    ['312131101', 'PANTALON CARGO REFORZADO', 'industria', '48000'],
  ];
  const prodRes = parseBaseProductoMatrix(prodMatrix);
  assert.equal(prodRes.length, 1);
  assert.equal(prodRes[0].name, 'PANTALON CARGO REFORZADO');
  assert.equal(prodRes[0].sector, 'INDUSTRIA');
  assert.equal(prodRes[0].price, 48000);
});

test('parseBaseGeneralMatrix maps columns by header name so swapped/shifted MERCADO PAGO never lands in CREDITO', () => {
  // Header is on row 2 (after a title row), MERCADO PAGO comes BEFORE CREDITO, plus an extra TRANSFERENCIA column and a footer TOTAL row
  const matrix: unknown[][] = [
    ['REPORTE VENTAS PAMPERO 2026'],
    [
      'FECHA',
      'SUCURSAL',
      'COMPROBANTE',
      'CLIENTE',
      'DETALLE',
      'MERCADO PAGO',
      'TRANSFERENCIA',
      'CREDITO',
      'CUENTA CORRIENTE',
      'TOTAL',
    ],
    ['10/12/2026', 'Ciudad', 'FCV B 0001-0001', 'Cliente Uno', 'Camisa', 45000, 15000, 0, 0, 60000],
    ['10/12/2026', 'Maipú', 'FCV A 0001-0002', 'Bodega SA', 'Botín', 0, 0, 0, 120000, 120000],
    ['TOTAL', '', '', '', '', 45000, 15000, 0, 120000, 180000],
  ];

  const res = parseBaseGeneralMatrix(matrix, {
    createdBy: 'test@pampero.com',
    now: new Date('2026-12-10T15:00:00.000Z'),
  });

  assert.equal(res.diagnostics.usedHeaderMapping, true);
  assert.equal(res.diagnostics.headerRowIndex, 1);
  assert.equal(res.rows.length, 2); // Footer TOTAL ignored!
  assert.equal(res.rows[0].mercadoPago, 60000);
  assert.equal(res.rows[0].credito, 0);
  assert.equal(res.rows[1].cuentaCorriente, 120000);
  assert.equal(res.diagnostics.paymentTotals.mercadoPago, 60000);
  assert.equal(res.diagnostics.paymentTotals.credito, 0);
  assert.equal(res.diagnostics.receivablesInvoicesCount, 1);
  assert.equal(res.diagnostics.receivablesTotal, 120000);
});

test('parseBaseGeneralMatrix supports single MEDIO DE PAGO + TOTAL column sheets', () => {
  const matrix: unknown[][] = [
    ['FECHA', 'LOCAL', 'FACTURA', 'CLIENTE', 'MEDIO DE PAGO', 'TOTAL'],
    ['11/12/2026', 'Ciudad', 'FCV B 0001-0100', 'Juan Perez', 'Mercado Pago', 35000],
    ['11/12/2026', 'Ciudad', 'FCV B 0001-0101', 'Ana Gomez', 'Transferencia', 25000],
    ['11/12/2026', 'Lujan', 'FCV A 0001-0102', 'Empresa X', 'Cuenta Corriente', 95000],
  ];

  const res = parseBaseGeneralMatrix(matrix, { createdBy: 'test' });
  assert.equal(res.diagnostics.singlePaymentMethodMode, true);
  assert.equal(res.rows.length, 3);
  assert.equal(res.rows[0].mercadoPago, 35000);
  assert.equal(res.rows[0].credito, 0);
  assert.equal(res.rows[1].mercadoPago, 25000);
  assert.equal(res.rows[1].credito, 0);
  assert.equal(res.rows[2].cuentaCorriente, 95000);
});

test('pickBestBaseGeneralSheetName picks Base_General over Control_Cierres and Cuenta_Corriente', () => {
  assert.equal(
    pickBestBaseGeneralSheetName(['Control_Cierres', 'Cuenta_Corriente', 'Base_General']),
    'Base_General'
  );
  assert.equal(
    pickBestBaseGeneralSheetName(['Base_No_Ventas', 'Ventas_2026']),
    'Ventas_2026'
  );
});

test('compareBaseGeneralWithExcel detects MP-in-Credito mismatches and planRepairBaseGeneralPaymentsFromExcel fixes only mismatched rows without deleting newer closings', () => {
  const excelMatrix: unknown[][] = [
    ['FECHA', 'LOCAL', 'FACTURA', 'CLIENTE', 'CODIGO', 'DETALLE', 'CANTIDAD', 'EFECTIVO', 'CREDITO', 'MERCADO PAGO', 'TOTAL'],
    ['10/12/2026', 'CIUDAD', 'FCV B 0001-0001', 'Consumidor Final', '101', 'Camisa', 1, 0, 0, 50000, 50000],
  ];
  const excelParsed = parseBaseGeneralMatrix(excelMatrix, { createdBy: 'excel' });

  // Simulate corrupted page state where that same sale landed in CREDITO instead of MERCADO PAGO, plus a newer closing row that must be preserved!
  const corruptedRow = {
    ...excelParsed.rows[0],
    id: 'page-row-1',
    batchId: 'hist-old',
    credito: 50000,
    mercadoPago: 0,
  };
  const newerClosingRow = {
    ...excelParsed.rows[0],
    id: 'page-row-new',
    batchId: 'pub-new',
    dateIso: '2026-12-16',
    fecha: '16/12/2026',
    factura: 'FCV B 0001-9999',
    efectivo: 80000,
    credito: 0,
    mercadoPago: 0,
    total: 80000,
  };

  const pageBatches: SalesBatchRecord[] = [
    {
      id: 'hist-old',
      source: 'historico',
      branch: 'CIUDAD',
      dateIso: '2026-12-10',
      rows: [corruptedRow],
      createdBy: 'admin',
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    },
    {
      id: 'pub-new',
      source: 'publico',
      branch: 'CIUDAD',
      dateIso: '2026-12-16',
      rows: [newerClosingRow],
      createdBy: 'vendedor',
      createdAt: '2026-12-16T18:00:00.000Z',
      updatedAt: '2026-12-16T18:00:00.000Z',
    },
  ];

  const comp = compareBaseGeneralWithExcel([corruptedRow, newerClosingRow], excelParsed.rows);
  assert.equal(comp.matchedRowsCount, 1);
  assert.equal(comp.paymentMismatchRowsCount, 1);
  assert.equal(comp.onlyInPageCount, 1);
  assert.equal(comp.deltas.credito, 50000);
  assert.equal(comp.deltas.mercadoPago, -50000);
  assert.equal(comp.sampleMismatches.length, 1);

  const repairPlan = planRepairBaseGeneralPaymentsFromExcel(pageBatches, excelParsed.rows);
  assert.equal(repairPlan.repairedRowsCount, 1);
  assert.equal(repairPlan.untouchedRowsCount, 1);
  assert.equal(repairPlan.batchesToUpdate.length, 1);
  assert.equal(repairPlan.batchesToUpdate[0].id, 'hist-old');
  assert.equal(repairPlan.batchesToUpdate[0].rows[0].mercadoPago, 50000);
  assert.equal(repairPlan.batchesToUpdate[0].rows[0].credito, 0);
});

test('planAddMissingBaseGeneralRowsFromExcel adds only absent Excel rows (respecting duplicates) without touching existing or mismatched rows', () => {
  const excelMatrix: unknown[][] = [
    ['FECHA', 'LOCAL', 'FACTURA', 'CLIENTE', 'CODIGO', 'DETALLE', 'CANTIDAD', 'EFECTIVO', 'MERCADO PAGO', 'CUENTA CORRIENTE', 'TOTAL'],
    ['10/12/2026', 'CIUDAD', 'FCV B 0001-0001', 'Cliente A', '101', 'Camisa', 1, 0, 50000, 0, 50000],
    ['10/12/2026', 'CIUDAD', 'FCV B 0001-0002', 'Cliente B', '102', 'Pantalon', 1, 60000, 0, 0, 60000],
    ['10/12/2026', 'MAIPU', 'FCV A 0001-0003', 'Empresa Z', '103', 'Botin', 2, 0, 0, 140000, 140000],
  ];
  const excelParsed = parseBaseGeneralMatrix(excelMatrix, { createdBy: 'excel' });

  // Page already has FCV B 0001-0001 (even with wrong payment method) + a newer closing row,
  // but is missing FCV B 0001-0002 and FCV A 0001-0003!
  const existingRowWrongPayment = {
    ...excelParsed.rows[0],
    id: 'page-1',
    batchId: 'hist-1',
    credito: 50000,
    mercadoPago: 0,
  };

  const comp = compareBaseGeneralWithExcel([existingRowWrongPayment], excelParsed.rows);
  assert.equal(comp.paymentMismatchRowsCount, 1);
  assert.equal(comp.onlyInExcelCount, 2);
  assert.equal(comp.sampleOnlyInExcel.length, 2);
  assert.deepEqual(
    comp.sampleOnlyInExcel.map((m) => m.factura),
    ['FCV B 0001-0002', 'FCV A 0001-0003']
  );

  const addPlan = planAddMissingBaseGeneralRowsFromExcel([existingRowWrongPayment], excelParsed.rows, {
    createdBy: 'admin@pampero.com',
    now: new Date('2026-12-17T12:00:00.000Z'),
  });

  assert.equal(addPlan.missingRows.length, 2);
  assert.equal(addPlan.missingInvoicesCount, 2);
  assert.equal(addPlan.missingTotal, 200000);
  assert.equal(addPlan.newBatches.length, 1);
  assert.deepEqual(
    addPlan.missingRows.map((r) => r.factura),
    ['FCV B 0001-0002', 'FCV A 0001-0003']
  );
  assert.equal(addPlan.missingRows[1].cuentaCorriente, 140000);
});

test('multi-tier matching repairs 1-column left-shifted rows (including precioUnitario and 1-day UTC-3 date shift)', () => {
  const excelMatrix: unknown[][] = [
    [
      'FECHA',
      'LOCAL',
      'FACTURA',
      'CLIENTE',
      'CODIGO',
      'DETALLE',
      'CANTIDAD',
      'P. UNIT',
      'EFECTIVO',
      'DEBITO',
      'CREDITO',
      'MERCADO PAGO',
      'TOTAL',
    ],
    [
      '10/12/2026',
      'CIUDAD',
      'FCV B 0001-0500',
      'Consumidor Final',
      '3121',
      'Pantalón Cargo',
      1,
      45000,
      45000,
      0,
      0,
      0,
      45000,
    ],
    [
      '10/12/2026',
      'CIUDAD',
      'FCV B 0001-0501',
      'Empresa Norte',
      '3122',
      'Botín Seguridad',
      2,
      30000,
      0,
      0,
      0,
      60000,
      60000,
    ],
  ];
  const excelParsed = parseBaseGeneralMatrix(excelMatrix, { createdBy: 'excel' });

  // Simulate old corrupted positional import where everything shifted 1 column LEFT:
  // Row 0: efectivo (45000) landed in precioUnitario, efectivo became 0, AND dateIso shifted 1 day back (2026-12-09)!
  // Row 1: mercadoPago (60000) landed in credito, AND codigo/detalle shifted too!
  const shiftedRow0 = {
    ...excelParsed.rows[0],
    id: 'old-r0',
    batchId: 'hist-corrupt',
    dateIso: '2026-12-09',
    fecha: '9/12/2026',
    precioUnitario: 45000,
    efectivo: 0,
    debito: 0,
    credito: 0,
    mercadoPago: 0,
    total: 45000,
  };
  const shiftedRow1 = {
    ...excelParsed.rows[1],
    id: 'old-r1',
    batchId: 'hist-corrupt',
    dateIso: '2026-12-09',
    fecha: '9/12/2026',
    codigo: 'Botín Seguridad',
    detalle: '2',
    cantidad: 30000,
    precioUnitario: 0,
    efectivo: 0,
    debito: 0,
    credito: 60000,
    mercadoPago: 0,
    total: 60000,
  };

  const comp = compareBaseGeneralWithExcel([shiftedRow0, shiftedRow1], excelParsed.rows);
  assert.equal(comp.matchedRowsCount, 2);
  assert.equal(comp.paymentMismatchRowsCount, 2);
  assert.equal(comp.onlyInExcelCount, 0);

  const pageBatches: SalesBatchRecord[] = [
    {
      id: 'hist-corrupt',
      source: 'historico',
      branch: 'CIUDAD',
      dateIso: '2026-12-09',
      rows: [shiftedRow0, shiftedRow1],
      createdBy: 'admin',
      createdAt: '2026-12-09T10:00:00.000Z',
      updatedAt: '2026-12-09T10:00:00.000Z',
    },
  ];

  const plan = planRepairBaseGeneralPaymentsFromExcel(pageBatches, excelParsed.rows);
  assert.equal(plan.repairedRowsCount, 2);
  assert.equal(plan.batchesToUpdate.length, 1);

  const fixed0 = plan.batchesToUpdate[0].rows[0];
  assert.equal(fixed0.efectivo, 45000);
  assert.equal(fixed0.precioUnitario, 45000);

  const fixed1 = plan.batchesToUpdate[0].rows[1];
  assert.equal(fixed1.mercadoPago, 60000);
  assert.equal(fixed1.credito, 0);
  assert.equal(fixed1.codigo, '3122');
  assert.equal(fixed1.detalle, 'Botín Seguridad');
  assert.equal(fixed1.cantidad, 2);
  assert.equal(fixed1.precioUnitario, 30000);
});

test('parseBaseGeneralMatrix supports manual columnOverrides to remap custom headers and clear unwanted columns', () => {
  const matrix: unknown[][] = [
    ['FECHA', 'LOCAL', 'FACTURA', 'CLIENTE', 'EFECTIVO', 'BILLETERA DIGITAL', 'TOTAL'],
    ['12/12/2026', 'Maipú', 'FCV B 0002-0010', 'Carlos', 10000, 25000, 35000],
  ];

  // Without override, BILLETERA DIGITAL isn't automatically mapped to mercadoPago
  const autoRes = parseBaseGeneralMatrix(matrix, { createdBy: 'test' });
  assert.equal(autoRes.rows[0].mercadoPago, 0);
  assert.equal(autoRes.diagnostics.detectedHeaders.length, 7);

  // With manual override: map col 5 -> mercadoPago and clear col 4 (efectivo -> null)
  const overrideRes = parseBaseGeneralMatrix(matrix, {
    createdBy: 'test',
    columnOverrides: {
      mercadoPago: 5,
      efectivo: null,
    },
  });
  assert.equal(overrideRes.rows[0].mercadoPago, 25000);
  assert.equal(overrideRes.rows[0].efectivo, 0);
});

test('parseFlexDateToIso preserves exact calendar date for UTC-midnight SheetJS Date objects regardless of negative timezone', async () => {
  const { parseFlexDateToIso } = await import('./salesHelpers');
  assert.equal(parseFlexDateToIso(new Date('2026-12-10T00:00:00.000Z')), '2026-12-10');
  assert.equal(parseFlexDateToIso(new Date('2026-01-01T00:00:00.000Z')), '2026-01-01');
  // Excel serial number for 2026-12-10 = 46366
  assert.equal(parseFlexDateToIso(46366), '2026-12-10');
});

test('planReplaceHistoricalPreserveLiveClosings replaces ONLY historical batches, preserves live publico/empresas closings, and avoids overlapping duplicates', async () => {
  const { planReplaceHistoricalPreserveLiveClosings } = await import('./salesBaseMaintenance');

  const excelMatrix: unknown[][] = [
    ['FECHA', 'LOCAL', 'FACTURA', 'CLIENTE', 'DETALLE', 'EFECTIVO', 'MERCADO PAGO', 'TOTAL'],
    ['10/12/2026', 'CIUDAD', 'FCV B 0001-0001', 'Cliente Viejo', 'Camisa', 0, 50000, 50000],
    ['11/12/2026', 'MAIPU', 'FCV B 0002-0002', 'Cliente Viejo 2', 'Pantalon', 40000, 0, 40000],
    // This row ALSO already exists in a live publico closing on the page — must be skipped to prevent duplicates!
    ['15/12/2026', 'CIUDAD', 'FCV B 0001-0900', 'Cliente Solapado', 'Botin', 0, 75000, 75000],
  ];
  const excelParsed = parseBaseGeneralMatrix(excelMatrix, { createdBy: 'excel' });

  const oldCorruptedHistBatch: SalesBatchRecord = {
    id: 'hist-1700000000000-c0',
    source: 'historico',
    branch: 'CIUDAD',
    dateIso: '2026-12-09',
    rows: [
      {
        ...excelParsed.rows[0],
        id: 'old-corrupt-1',
        batchId: 'hist-1700000000000-c0',
        credito: 50000,
        mercadoPago: 0,
      },
    ],
    createdBy: 'admin',
    createdAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-10T10:00:00.000Z',
  };

  const livePublicoBatch: SalesBatchRecord = {
    id: 'pub-2026-12-15-ciudad',
    source: 'publico',
    branch: 'CIUDAD',
    dateIso: '2026-12-15',
    rows: [
      {
        ...excelParsed.rows[2],
        id: 'live-pub-1',
        batchId: 'pub-2026-12-15-ciudad',
      },
      {
        ...excelParsed.rows[2],
        id: 'live-pub-2',
        batchId: 'pub-2026-12-15-ciudad',
        dateIso: '2026-12-16',
        fecha: '16/12/2026',
        factura: 'FCV B 0001-0999',
        efectivo: 90000,
        mercadoPago: 0,
        total: 90000,
      },
    ],
    createdBy: 'vendedor@pampero.com',
    createdAt: '2026-12-16T18:00:00.000Z',
    updatedAt: '2026-12-16T18:00:00.000Z',
  };

  const liveEmpresasBatch: SalesBatchRecord = {
    id: 'emp-2026-12-17-maipu',
    source: 'empresas',
    branch: 'MAIPU',
    dateIso: '2026-12-17',
    rows: [
      {
        ...excelParsed.rows[1],
        id: 'live-emp-1',
        batchId: 'emp-2026-12-17-maipu',
        dateIso: '2026-12-17',
        fecha: '17/12/2026',
        factura: 'FCV A 0002-0555',
        cuentaCorriente: 320000,
        efectivo: 0,
        total: 320000,
      },
    ],
    createdBy: 'admin@pampero.com',
    createdAt: '2026-12-17T11:00:00.000Z',
    updatedAt: '2026-12-17T11:00:00.000Z',
  };

  const plan = planReplaceHistoricalPreserveLiveClosings(
    [oldCorruptedHistBatch, livePublicoBatch, liveEmpresasBatch],
    excelParsed.rows,
    { createdBy: 'admin@pampero.com', now: new Date('2026-12-17T12:00:00.000Z') }
  );

  // ONLY the historical batch is marked for deletion — live publico & empresas are 100% untouched!
  assert.deepEqual(plan.historicalBatchIdsToDelete, ['hist-1700000000000-c0']);
  assert.equal(plan.historicalBatchesCount, 1);
  assert.equal(plan.historicalRowsCount, 1);
  assert.equal(plan.preservedLiveBatchesCount, 2);
  assert.equal(plan.preservedLiveRowsCount, 3);
  assert.equal(plan.preservedPublicoCount, 1);
  assert.equal(plan.preservedEmpresasCount, 1);
  assert.equal(plan.preservedDateMin, '2026-12-15');
  assert.equal(plan.preservedDateMax, '2026-12-17');

  // Overlapping row from 15/12 was automatically skipped so we import only the 2 clean historical rows!
  assert.equal(plan.skippedAlreadyInLiveCount, 1);
  assert.equal(plan.excelRowsToImport.length, 2);
  assert.equal(plan.excelRowsToImport[0].mercadoPago, 50000);
  assert.equal(plan.excelRowsToImport[0].credito, 0);
  assert.equal(plan.newHistoricalBatches.length, 1);
  assert.ok(plan.newHistoricalBatches[0].id.startsWith('hist-rep-'));
  assert.notEqual(plan.newHistoricalBatches[0].id, oldCorruptedHistBatch.id);
});

test('normalizeNoVentaLocal and parseNoVentasMatrix map missing or Sin local entries to CIUDAD while preserving Maipú and Luján', async () => {
  const { normalizeNoVentaLocal, isMissingNoVentaLocal } = await import('./salesHelpers');
  const { parseNoVentasMatrix } = await import('./noVentasImport');

  assert.equal(isMissingNoVentaLocal(''), true);
  assert.equal(isMissingNoVentaLocal('Sin local'), true);
  assert.equal(isMissingNoVentaLocal('SIN LOCAL'), true);
  assert.equal(isMissingNoVentaLocal('GENERAL'), true);
  assert.equal(isMissingNoVentaLocal('Sin asignar'), true);
  assert.equal(isMissingNoVentaLocal('Maipú'), false);

  assert.equal(normalizeNoVentaLocal(''), 'CIUDAD');
  assert.equal(normalizeNoVentaLocal(undefined), 'CIUDAD');
  assert.equal(normalizeNoVentaLocal('Sin local'), 'CIUDAD');
  assert.equal(normalizeNoVentaLocal('SIN LOCAL'), 'CIUDAD');
  assert.equal(normalizeNoVentaLocal('GENERAL'), 'CIUDAD');
  assert.equal(normalizeNoVentaLocal('-'), 'CIUDAD');
  assert.equal(normalizeNoVentaLocal('Pampero Maipú'), 'MAIPU');
  assert.equal(normalizeNoVentaLocal('Luján de Cuyo'), 'LUJAN DE CUYO');

  const parsed = parseNoVentasMatrix(
    [
      ['FECHA', 'HORA', 'HORA GRAF', 'LOCAL', 'VENDEDOR', 'CODIGO', 'ARTICULO', 'SECTOR', 'RAZON'],
      ['18/12/2026', '10:30', 10, '', 'Romina', '101', 'Camisa', 'INDUSTRIA', 'NO HAY TALLE'],
      ['18/12/2026', '11:00', 11, 'Sin local', 'Lucas', '102', 'Botin', 'CALZADOS', 'MUY CARO'],
      ['18/12/2026', '11:30', 11, 'Maipú', 'Luz', '103', 'Pantalon', 'RURAL', 'FALTA DE STOCK'],
    ],
    { createdBy: 'test' }
  );

  assert.equal(parsed.records.length, 3);
  assert.equal(parsed.records[0].local, 'CIUDAD');
  assert.equal(parsed.records[1].local, 'CIUDAD');
  assert.equal(parsed.records[2].local, 'MAIPU');
});


