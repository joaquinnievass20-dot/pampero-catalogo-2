import test from 'node:test';
import assert from 'node:assert/strict';
import { SalesBatchRecord, SalesNoVentaRecord, UserSession } from '../types';
import {
  findLatestHistoricalSalesBatches,
  findLatestNoVentasImportBatch,
  isSalesBaseAdmin,
  parseBaseGeneralMatrix,
  parseBaseProductoMatrix,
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
