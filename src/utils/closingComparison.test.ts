import test from 'node:test';
import assert from 'node:assert/strict';
import { SalesBatchRecord, SalesGeneralRow } from '../types';
import {
  buildClosingComparisonSummaries,
  formatClosingSummaryForWhatsApp,
} from './closingComparison';

function makeRow(overrides: Partial<SalesGeneralRow>): SalesGeneralRow {
  const efectivo = overrides.efectivo ?? 0;
  const debito = overrides.debito ?? 0;
  const credito = overrides.credito ?? 0;
  const mercadoPago = overrides.mercadoPago ?? 0;
  const modo = overrides.modo ?? 0;
  const cuentaCorriente = overrides.cuentaCorriente ?? 0;
  const cheque = overrides.cheque ?? 0;
  const sum = efectivo + debito + credito + mercadoPago + modo + cuentaCorriente + cheque;

  return {
    id: overrides.id || `row-${Math.random().toString(36).slice(2)}`,
    batchId: overrides.batchId || 'b1',
    dateIso: overrides.dateIso || '2026-12-14',
    fecha: overrides.fecha || '14/12/2026',
    local: overrides.local || 'MAIPU',
    vendedor: overrides.vendedor || 'General',
    factura: overrides.factura || 'FCV B 0001-00001001',
    tipoCliente: 'Salón',
    cliente: 'Consumidor Final',
    codigo: overrides.codigo || '11111001',
    detalle: overrides.detalle || 'CAMISA DE TRABAJO',
    cantidad: overrides.cantidad ?? 1,
    precioUnitario: overrides.precioUnitario ?? sum,
    efectivo,
    debito,
    credito,
    mercadoPago,
    modo,
    cuentaCorriente,
    cheque,
    tipoEmpresa: '',
    fechaPago: overrides.fecha || '14/12/2026',
    mesAnioPago: '2026-12',
    mesAnio: 'diciembre 2026',
    dia: '1-Lunes',
    total: overrides.total ?? sum,
    hora: '18:00:00',
    horaGraf: '18',
  };
}

function makeBatch(
  id: string,
  branch: string,
  dateIso: string,
  rows: SalesGeneralRow[],
  source: SalesBatchRecord['source'] = 'publico'
): SalesBatchRecord {
  return {
    id,
    source,
    branch,
    dateIso,
    rows: rows.map((r) => ({ ...r, batchId: id, dateIso, local: branch })),
    createdBy: 'Guadalupe',
    createdAt: `${dateIso}T21:00:00.000Z`,
    updatedAt: `${dateIso}T21:05:00.000Z`,
  };
}

test('compares a branch closing against its previous closing skipping closed days (e.g. Sunday)', () => {
  // Saturday 2026-12-12 vs Monday 2026-12-14 (Sunday 13th closed)
  const satBatch = makeBatch('b-sat', 'MAIPU', '2026-12-12', [
    makeRow({
      id: 's1',
      factura: 'FCV B 0001-00000100',
      codigo: 'P41',
      detalle: 'BOTÍN CUERO MARRON',
      cantidad: 1,
      efectivo: 100000,
    }),
    makeRow({
      id: 's2',
      factura: 'FCV B 0001-00000101',
      codigo: '11111001',
      detalle: 'CAMISA DE TRABAJO',
      cantidad: 2,
      credito: 100000,
    }),
  ]);

  const monBatch = makeBatch('b-mon', 'MAIPU', '2026-12-14', [
    makeRow({
      id: 'm1',
      factura: 'FCV B 0001-00000200',
      codigo: '11111001',
      detalle: 'CAMISA DE TRABAJO',
      cantidad: 3,
      efectivo: 180000,
    }),
    makeRow({
      id: 'm2',
      factura: 'FCV B 0001-00000201',
      codigo: '11218001',
      detalle: 'PANTALON DE TRABAJO',
      cantidad: 2,
      mercadoPago: 90000,
      credito: 30000,
    }),
  ]);

  const summaries = buildClosingComparisonSummaries([satBatch, monBatch]);
  const monSummary = summaries.find((s) => s.dateIso === '2026-12-14' && s.branchKey === 'MAIPU');
  assert.ok(monSummary, 'Monday closing summary should exist');
  assert.equal(monSummary.hasPrevious, true);
  assert.equal(monSummary.previousDateIso, '2026-12-12');
  assert.equal(monSummary.total, 300000);
  assert.equal(monSummary.previousTotal, 200000);
  assert.equal(monSummary.deltaAmount, 100000);
  assert.equal(monSummary.deltaPct, 50);
  assert.equal(monSummary.invoicesCount, 2);
  assert.equal(monSummary.avgTicket, 150000);
  assert.equal(monSummary.avgTicketDeltaPct, 50);
  assert.equal(monSummary.totalUnits, 5);

  // Payment improvements: Mercado Pago (+90k) and Efectivo (+80k)
  assert.deepEqual(
    monSummary.improvedPayments.map((p) => p.key),
    ['mercadoPago', 'efectivo']
  );
  assert.equal(monSummary.improvedPayments[0].delta, 90000);
  assert.equal(monSummary.improvedPayments[0].deltaPct, null); // previous was 0
  assert.equal(monSummary.improvedPayments[1].delta, 80000);
  assert.equal(monSummary.improvedPayments[1].deltaPct, 80);

  // Payment declines: Crédito (-70k, -70%)
  assert.deepEqual(
    monSummary.declinedPayments.map((p) => p.key),
    ['credito']
  );
  assert.equal(monSummary.declinedPayments[0].delta, -70000);
  assert.equal(monSummary.declinedPayments[0].deltaPct, -70);

  // Top articles sorted by total desc
  assert.equal(monSummary.topArticles[0].code, '11111001');
  assert.equal(monSummary.topArticles[0].qty, 3);
  assert.equal(monSummary.topArticles[0].total, 180000);
});

test('builds consolidated multi-branch summary when 2+ branches upload on the same date', () => {
  const prevCiudad = makeBatch('b-c1', 'CIUDAD', '2026-12-12', [
    makeRow({ id: 'c1', factura: 'FCV-1', codigo: 'A1', detalle: 'CAMISA', cantidad: 1, efectivo: 50000 }),
  ]);
  const prevMaipu = makeBatch('b-m1', 'MAIPU', '2026-12-12', [
    makeRow({ id: 'm1', factura: 'FCV-2', codigo: 'A2', detalle: 'PANTALON', cantidad: 1, debito: 50000 }),
  ]);

  const curCiudad = makeBatch('b-c2', 'CIUDAD', '2026-12-14', [
    makeRow({ id: 'c2', factura: 'FCV-3', codigo: 'A1', detalle: 'CAMISA', cantidad: 2, efectivo: 80000 }),
  ]);
  const curMaipu = makeBatch('b-m2', 'MAIPU', '2026-12-14', [
    makeRow({ id: 'm2', factura: 'FCV-4', codigo: 'A1', detalle: 'CAMISA', cantidad: 1, debito: 40000 }),
  ]);

  const summaries = buildClosingComparisonSummaries([prevCiudad, prevMaipu, curCiudad, curMaipu]);
  const consolidated = summaries.find((s) => s.dateIso === '2026-12-14' && s.isConsolidated);

  assert.ok(consolidated, 'Consolidated summary should be created for 2026-12-14');
  assert.equal(consolidated.branchesIncluded.length, 2);
  assert.equal(consolidated.total, 120000);
  assert.equal(consolidated.previousTotal, 100000);
  assert.equal(consolidated.deltaAmount, 20000);
  assert.equal(consolidated.deltaPct, 20);
  // Aggregates same article A1 across both branches (2 + 1 = 3 units, 120k)
  assert.equal(consolidated.topArticles[0].code, 'A1');
  assert.equal(consolidated.topArticles[0].qty, 3);
  assert.equal(consolidated.topArticles[0].total, 120000);
  // Consolidated summary appears first for the date
  assert.equal(summaries[0].id, consolidated.id);
});

test('handles first closing with no previous day cleanly and ignores non-publico batches', () => {
  const empresasBatch = makeBatch(
    'b-emp',
    'CIUDAD',
    '2026-12-13',
    [makeRow({ id: 'e1', efectivo: 999999 })],
    'empresas'
  );
  const firstPublico = makeBatch('b-pub', 'LUJAN DE CUYO', '2026-12-14', [
    makeRow({ id: 'p1', factura: 'FCV-10', codigo: 'B1', detalle: 'BOMBACHA', cantidad: 2, modo: 75000 }),
  ]);

  const summaries = buildClosingComparisonSummaries([empresasBatch, firstPublico]);
  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].hasPrevious, false);
  assert.equal(summaries[0].deltaAmount, null);
  assert.equal(summaries[0].deltaPct, null);
  assert.equal(summaries[0].improvedPayments.length, 0);
  assert.equal(summaries[0].declinedPayments.length, 0);
  assert.equal(summaries[0].total, 75000);
});

test('formats WhatsApp closing summary with comparison, payment trends, and top articles', () => {
  const prev = makeBatch('b1', 'MAIPU', '2026-12-12', [
    makeRow({ id: 'r1', factura: 'FCV-1', codigo: 'C1', detalle: 'CAMISA', cantidad: 1, debito: 100000 }),
  ]);
  const cur = makeBatch('b2', 'MAIPU', '2026-12-14', [
    makeRow({ id: 'r2', factura: 'FCV-2', codigo: 'C1', detalle: 'CAMISA', cantidad: 2, efectivo: 120000 }),
    makeRow({ id: 'r3', factura: 'FCV-3', codigo: 'P1', detalle: 'PANTALON', cantidad: 1, debito: 50000 }),
  ]);

  const [latest] = buildClosingComparisonSummaries([prev, cur]);
  const text = formatClosingSummaryForWhatsApp(latest);

  assert.match(text, /RESUMEN DE CIERRE/);
  assert.match(text, /PAMPERO MAIPÚ/i);
  assert.match(text, /14\/12\/2026/);
  assert.match(text, /12\/12\/2026/);
  assert.match(text, /\+70%/);
  assert.match(text, /MEJORARON/);
  assert.match(text, /Efectivo/);
  assert.match(text, /BAJARON/);
  assert.match(text, /Débito/);
  assert.match(text, /CAMISA \(2 u\.\)/);
});

test('buildHubNotifications emits cierres notifications only when canSeeClosingSummaries is true', async () => {
  const { buildHubNotifications } = await import('./hubNotifications');
  const prev = makeBatch('b-prev', 'MAIPU', '2026-12-12', [
    makeRow({ id: 'r1', factura: 'FCV-1', codigo: 'C1', detalle: 'CAMISA', cantidad: 1, efectivo: 80000 }),
  ]);
  const cur = makeBatch('b-cur', 'MAIPU', '2026-12-14', [
    makeRow({ id: 'r2', factura: 'FCV-2', codigo: 'C1', detalle: 'CAMISA', cantidad: 2, efectivo: 120000 }),
  ]);

  const baseParams = {
    activeOperator: null,
    employees: [],
    pendingWithdrawals: [],
    pendingApprovalQuotes: [],
    unreadChatThreads: [],
    crmOrders: [],
    crmTasks: [],
    companyColumns: [],
    salesBatches: [prev, cur],
    canSeeCRM: false,
    canSeePricing: false,
    isQuoteApprover: false,
  };

  const adminRes = buildHubNotifications({
    ...baseParams,
    userSession: { role: 'admin', name: 'Joaquín' } as any,
    canSeeClosingSummaries: true,
  });
  const closingNotifs = adminRes.items.filter((i) => i.group === 'cierres');
  assert.equal(closingNotifs.length, 2);
  assert.equal(closingNotifs[0].actionType, 'open_sales');
  assert.ok(closingNotifs[0].closingSummary);
  assert.match(closingNotifs[0].badgeText, /▲ \+50%/);

  const staffRes = buildHubNotifications({
    ...baseParams,
    userSession: { role: 'employee', name: 'Sucursal Maipú', branch: 'Maipú' } as any,
    canSeeClosingSummaries: false,
  });
  assert.equal(
    staffRes.items.filter((i) => i.group === 'cierres').length,
    0,
    'Regular branch users must not see closing summary notifications'
  );
});

