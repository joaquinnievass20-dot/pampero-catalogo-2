import test from 'node:test';
import assert from 'node:assert/strict';
import { PriceListItem } from '../types';
import { DEFAULT_PRICING_MODULE_CONFIG } from './pricingEngine';
import {
  buildSectorFormulaSimulation,
  buildStalePriceSectorSummaries,
  describePriceCellFormula,
  getCostStalenessInfo,
  matchesCostStalenessFilter,
  parseCostDateCell,
  parseExpressCostText,
} from './pricingFormulaHelpers';

const NOW = new Date('2026-12-22T12:00:00.000Z');

function makeItem(overrides: Partial<PriceListItem>): PriceListItem {
  return {
    id: overrides.id || 'item-1',
    code: overrides.code || '10001',
    name: overrides.name || 'Pantalón Cargo',
    sector: overrides.sector || '1-INDUSTRIA',
    sectorCode: overrides.sectorCode ?? 1,
    costo: overrides.costo ?? 20000,
    publico: overrides.publico ?? 42000,
    lista: overrides.lista ?? 50820,
    lista1: overrides.lista1 ?? 50820,
    empresa: overrides.empresa ?? 32428,
    empSinIva: overrides.empSinIva ?? 26800,
    mayorSinIva: overrides.mayorSinIva ?? 24000,
    useAutoFormula: overrides.useAutoFormula ?? true,
    updatedAt: overrides.updatedAt || '2026-12-22T00:00:00.000Z',
    ...overrides,
  };
}

test('parseCostDateCell parses Google Sheets dd/MM/yyyy HH:mm:ss, dd/MM/yyyy, ISO and Excel serials', () => {
  const d1 = parseCostDateCell('15/06/2026 14:30:05');
  assert.ok(d1 && d1.startsWith('2026-06-15'));

  const d2 = parseCostDateCell('01/03/2026');
  assert.ok(d2 && d2.startsWith('2026-03-01'));

  const d3 = parseCostDateCell('2026-09-10T10:00:00.000Z');
  assert.ok(d3 && d3.startsWith('2026-09-10'));

  // Excel serial date (46000 -> Dec 2025)
  const d4 = parseCostDateCell(46000);
  assert.ok(d4 && d4.startsWith('2025-12-'));

  assert.equal(parseCostDateCell(''), undefined);
  assert.equal(parseCostDateCell('no es fecha'), undefined);
});

test('getCostStalenessInfo replicates exact 5-tier Google Sheets traffic-light colors and days', () => {
  const noDate = getCostStalenessInfo(undefined, NOW);
  assert.equal(noDate.tier, 'sin_fecha');
  assert.equal(noDate.bgHex, null);
  assert.equal(noDate.days, null);

  // <= 30 días (#C6EFCE)
  const fresh = getCostStalenessInfo('2026-12-05T10:00:00.000Z', NOW);
  assert.equal(fresh.tier, 'fresh');
  assert.equal(fresh.days, 17);
  assert.equal(fresh.bgHex, '#C6EFCE');

  // 31..60 días (#A9D18E)
  const ok = getCostStalenessInfo('2026-11-05T10:00:00.000Z', NOW);
  assert.equal(ok.tier, 'ok');
  assert.equal(ok.days, 47);
  assert.equal(ok.bgHex, '#A9D18E');

  // 61..90 días (#FFE699)
  const warn = getCostStalenessInfo('2026-10-05T10:00:00.000Z', NOW);
  assert.equal(warn.tier, 'warn');
  assert.equal(warn.days, 78);
  assert.equal(warn.bgHex, '#FFE699');

  // 91..120 días (#FDC38B)
  const old = getCostStalenessInfo('2026-09-05T10:00:00.000Z', NOW);
  assert.equal(old.tier, 'old');
  assert.equal(old.days, 108);
  assert.equal(old.bgHex, '#FDC38B');

  // > 120 días (#FFCCCC)
  const critical = getCostStalenessInfo('2026-07-01T10:00:00.000Z', NOW);
  assert.equal(critical.tier, 'critical');
  assert.equal(critical.bgHex, '#FFCCCC');
  assert.ok((critical.days || 0) > 120);
});

test('matchesCostStalenessFilter filters accurately across all buckets', () => {
  assert.equal(matchesCostStalenessFilter('2026-12-10T00:00:00.000Z', 'fresh', NOW), true);
  assert.equal(matchesCostStalenessFilter('2026-10-01T00:00:00.000Z', 'gt60', NOW), true);
  assert.equal(matchesCostStalenessFilter('2026-12-10T00:00:00.000Z', 'gt60', NOW), false);
  assert.equal(matchesCostStalenessFilter('2026-07-01T00:00:00.000Z', 'gt120', NOW), true);
  assert.equal(matchesCostStalenessFilter(undefined, 'sin_fecha', NOW), true);
  assert.equal(matchesCostStalenessFilter(undefined, 'gt60', NOW), false);
});

test('buildStalePriceSectorSummaries groups stale active items by sector and respects config thresholds', () => {
  const items: PriceListItem[] = [
    makeItem({ id: 'a1', code: 'A1', sector: '5-CALZADO', costUpdatedAt: '2026-07-01T00:00:00.000Z' }), // >120d
    makeItem({ id: 'a2', code: 'A2', sector: '5-CALZADO', costUpdatedAt: '2026-10-01T00:00:00.000Z' }), // 82d
    makeItem({ id: 'a3', code: 'A3', sector: '5-CALZADO', hidden: true, costUpdatedAt: '2026-06-01T00:00:00.000Z' }), // hidden ignored
    makeItem({ id: 'b1', code: 'B1', sector: '1-INDUSTRIA', costUpdatedAt: '2026-12-10T00:00:00.000Z' }), // 12d fresh
    makeItem({ id: 'c1', code: 'C1', sector: 'LIQ_VERANO', costUpdatedAt: '2026-05-01T00:00:00.000Z' }), // not in monitored sectors
  ];

  const summaries = buildStalePriceSectorSummaries(
    items,
    {
      ...DEFAULT_PRICING_MODULE_CONFIG,
      stalePriceAlertEnabled: true,
      stalePriceAlertDays: 60,
      stalePriceAlertSectors: ['1-INDUSTRIA', '5-CALZADO'],
    },
    NOW
  );

  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].sector, '5-CALZADO');
  assert.equal(summaries[0].staleCount, 2);
  assert.equal(summaries[0].criticalCount, 1);
  assert.equal(summaries[0].thresholdDays, 60);

  // Disabled returns empty
  const disabled = buildStalePriceSectorSummaries(
    items,
    { ...DEFAULT_PRICING_MODULE_CONFIG, stalePriceAlertEnabled: false },
    NOW
  );
  assert.equal(disabled.length, 0);
});

test('parseExpressCostText parses 2-col and 3-col pasted lists, recalculates formulas, and stamps costUpdatedAt', () => {
  const items: PriceListItem[] = [
    makeItem({
      id: 'i1',
      code: '10001',
      sector: '1-INDUSTRIA',
      costo: 20000,
      useAutoFormula: false,
    }),
    makeItem({
      id: 'i2',
      code: 'CAL-42',
      sector: '5-CALZADO',
      costo: 50000,
      useAutoFormula: true,
    }),
  ];

  const pasted = [
    'CODIGO\tCOSTO',
    '10001\t$ 25.000',
    'CAL-42;Botin Seguridad;60000',
    'NO-EXISTE\t15000',
  ].join('\n');

  const res = parseExpressCostText(pasted, items, DEFAULT_PRICING_MODULE_CONFIG, {
    nowIso: '2026-12-22T15:00:00.000Z',
    updatedBy: 'Joaquín',
    forceAutoFormula: true,
  });

  assert.equal(res.ignoredRows, 1); // header
  assert.equal(res.unmatched.length, 1);
  assert.equal(res.unmatched[0].code, 'NO-EXISTE');
  assert.equal(res.matched.length, 2);

  const m1 = res.matched.find((m) => m.code === '10001')!;
  assert.equal(m1.after.costo, 25000);
  assert.equal(m1.after.useAutoFormula, true);
  assert.equal(m1.after.costUpdatedAt, '2026-12-22T15:00:00.000Z');
  assert.equal(m1.after.publico, Math.round(25000 * 2.1));
  assert.equal(m1.deltaPct, 25);

  const m2 = res.matched.find((m) => m.code === 'CAL-42')!;
  assert.equal(m2.after.costo, 60000);
  assert.equal(m2.deltaPct, 20);
});

test('parseExpressCostText clears stale manualColumnLocks so all derived columns recalculate from Costo', () => {
  const lockedItem = makeItem({
    id: 'i-locked',
    code: 'LOCK-1',
    sector: '1-INDUSTRIA',
    costo: 10000,
    publico: 55555,
    lista: 66666,
    useAutoFormula: true,
    manualColumnLocks: { publico: true, lista: true },
  });

  const res = parseExpressCostText('LOCK-1\t20000', [lockedItem], DEFAULT_PRICING_MODULE_CONFIG, {
    forceAutoFormula: true,
    nowIso: '2026-12-31T10:00:00.000Z',
  });

  assert.equal(res.matched.length, 1);
  const after = res.matched[0].after;
  assert.equal(after.costo, 20000);
  assert.equal(after.manualColumnLocks, undefined);
  assert.equal(after.publico, Math.round(20000 * 2.1));
  assert.equal(after.lista, Math.round(20000 * 1.936));
});

test('describePriceCellFormula returns readable short and detailed formulas across sectors, overrides, and locks', () => {
  const indItem = makeItem({
    code: 'IND-1',
    sector: '1-INDUSTRIA',
    costo: 20000,
    useAutoFormula: true,
  });

  const pub = describePriceCellFormula(indItem, 'publico', DEFAULT_PRICING_MODULE_CONFIG);
  assert.equal(pub.shortFormula, '= Costo × 2.1');
  assert.equal(pub.expectedValue, 42000);
  assert.equal(pub.isFormulaDriven, true);
  assert.equal(pub.isCustomOrLocked, false);

  const l1 = describePriceCellFormula(indItem, 'lista1', DEFAULT_PRICING_MODULE_CONFIG);
  assert.equal(l1.shortFormula, '= Lista (+0%)');
  assert.equal(l1.expectedValue, Math.round(20000 * 1.936));

  const trab = describePriceCellFormula(indItem, 'trabajo', DEFAULT_PRICING_MODULE_CONFIG);
  assert.ok(trab.shortFormula.startsWith('= Costo × '));
  assert.equal(trab.isFormulaDriven, true);

  // 5-CALZADO uses publico_mult for Lista and +8% for Lista 1
  const calzItem = makeItem({
    code: 'CAL-1',
    sector: '5-CALZADO',
    costo: 50000,
    useAutoFormula: true,
  });
  const calzLista = describePriceCellFormula(calzItem, 'lista', DEFAULT_PRICING_MODULE_CONFIG);
  assert.ok(calzLista.shortFormula.startsWith('= Púb × '));
  const calzL1 = describePriceCellFormula(calzItem, 'lista1', DEFAULT_PRICING_MODULE_CONFIG);
  assert.equal(calzL1.shortFormula, '= Lista + 8%');

  // MAIPU costo formula
  const maipuItem = makeItem({
    code: 'MAI-1',
    sector: 'MAIPU',
    costo: 0,
    fabricPricePerMeter: 10000,
    fabricMeters: 2,
    sewingCost: 3000,
    talleresExtraCost: 650,
    useAutoFormula: true,
  });
  const maipuCosto = describePriceCellFormula(maipuItem, 'costo', DEFAULT_PRICING_MODULE_CONFIG);
  assert.equal(maipuCosto.isFormulaDriven, true);
  assert.ok(maipuCosto.detailedFormula.includes('Costo Taller'));

  // TRANSNET USD formula
  const transItem = makeItem({
    code: 'TRN-1',
    sector: 'TRANSNET',
    costo: 0,
    usdCost: 10,
    kgPerUnit: 2,
    useAutoFormula: true,
  });
  const transCosto = describePriceCellFormula(transItem, 'costo', DEFAULT_PRICING_MODULE_CONFIG);
  assert.equal(transCosto.isFormulaDriven, true);
  assert.ok(transCosto.shortFormula.includes('US$10'));

  // Overrides & manual locks
  const customItem = makeItem({
    code: 'CUS-1',
    sector: '1-INDUSTRIA',
    costo: 10000,
    useAutoFormula: true,
    formulaOverrides: { costSurchargePct: 10, publicoMult: 2.5 },
    manualColumnLocks: { empresa: true },
  });
  const customPub = describePriceCellFormula(customItem, 'publico', DEFAULT_PRICING_MODULE_CONFIG);
  assert.equal(customPub.isCustomOrLocked, true);
  assert.equal(customPub.shortFormula, '= (Costo+10%) × 2.5*');

  const lockedEmp = describePriceCellFormula(customItem, 'empresa', DEFAULT_PRICING_MODULE_CONFIG);
  assert.equal(lockedEmp.shortFormula, 'Fijado manual');
  assert.equal(lockedEmp.isFormulaDriven, false);
  assert.equal(lockedEmp.isCustomOrLocked, true);

  // Manual mode item
  const manualItem = makeItem({ code: 'MAN-1', useAutoFormula: false });
  const manualPub = describePriceCellFormula(manualItem, 'publico', DEFAULT_PRICING_MODULE_CONFIG);
  assert.equal(manualPub.shortFormula, 'Manual (fijo)');
  assert.equal(manualPub.isFormulaDriven, false);
});

test('buildSectorFormulaSimulation computes all derived columns and readable formulas for standard and liquidation sectors', () => {
  const indRows = buildSectorFormulaSimulation('1-INDUSTRIA', 20000, DEFAULT_PRICING_MODULE_CONFIG);
  assert.equal(indRows.length, 7); // 6 core + trabajo
  const pubRow = indRows.find((r) => r.colKey === 'publico')!;
  assert.equal(pubRow.value, 42000);
  assert.equal(pubRow.shortFormula, '= Costo × 2.1');

  const liqRows = buildSectorFormulaSimulation('LIQ_INVIERNO', 20000, DEFAULT_PRICING_MODULE_CONFIG);
  assert.ok(liqRows.some((r) => r.colKey === 'promo'));
  const promoRow = liqRows.find((r) => r.colKey === 'promo')!;
  assert.ok(promoRow.shortFormula.startsWith('= Lista − '));
  assert.ok(promoRow.value > 0);
});


