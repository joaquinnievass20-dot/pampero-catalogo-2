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

test('isSalesBaseAdmin allows only admins and blocks sellers, encargados, and branch accounts', () => {
  const master: UserSession = {
    id: 'master',
    name: 'Joaquín Nievas',
    email: 'joaquinnievass20@gmail.com',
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


