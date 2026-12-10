import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNoVentasMatrix } from './noVentasImport';
import {
  DEFAULT_CLOSING_SUMMARY_TEMPLATE,
  formatSalesLocalDisplay,
  normalizeClosingSummaryWording,
  renderClosingSummaryTemplate,
} from './salesHelpers';

test('parseNoVentasMatrix parses standard 9-column export with Excel date/time values and product autofill', () => {
  const dict = new Map([
    [
      '412541013',
      {
        code: '412541013',
        name: 'Bombacha de Campo Pampero',
        sector: 'RURAL',
      },
    ],
  ]);

  const matrix = [
    [
      'FECHA',
      'HORA',
      'HORA GRAF',
      'LOCAL',
      'VENDEDOR',
      'CÓDIGO',
      'ARTICULO',
      'SECTOR',
      'RAZÓN DE NO COMPRA',
    ],
    [
      '10/12/2026',
      0.625, // 15:00
      '',
      'Pampero Ciudad de Mendoza',
      'Romina',
      '412541013',
      '',
      '',
      'NO HAY TALLE',
    ],
    ['', '', '', '', '', '', '', '', ''],
    [
      '2026-12-09',
      '10:30:00',
      10,
      'maipú',
      'Lucas',
      '',
      'Botín de seguridad',
      'calzados',
      'muy caro',
    ],
  ];

  const { records } = parseNoVentasMatrix(matrix, {
    createdBy: 'Joaquín Nievas',
    productDictByCode: dict,
    now: new Date('2026-12-10T15:00:00.000Z'),
  });

  assert.equal(records.length, 2);
  assert.equal(records[0].dateIso, '2026-12-10');
  assert.equal(records[0].hora, '15:00');
  assert.equal(records[0].horaGraf, 15);
  assert.equal(records[0].local, 'CIUDAD');
  assert.equal(records[0].articulo, 'Bombacha de Campo Pampero');
  assert.equal(records[0].sector, 'RURAL');
  assert.equal(records[0].razon, 'NO HAY TALLE');

  assert.equal(records[1].dateIso, '2026-12-09');
  assert.equal(records[1].hora, '10:30');
  assert.equal(records[1].local, 'MAIPU');
  assert.equal(records[1].sector, 'CALZADOS');
  assert.equal(records[1].razon, 'MUY CARO');
});

test('parseNoVentasMatrix supports reordered columns by header name', () => {
  const matrix = [
    ['Sucursal', 'Motivo', 'Fecha', 'Vendedor', 'Sector'],
    ['Luján de Cuyo', 'Falta de stock', '05/12/2026', 'Luz', 'Industria'],
  ];

  const { records } = parseNoVentasMatrix(matrix, {
    createdBy: 'Joaquín Nievas',
  });

  assert.equal(records.length, 1);
  assert.equal(records[0].local, 'LUJAN DE CUYO');
  assert.equal(records[0].razon, 'FALTA DE STOCK');
  assert.equal(records[0].vendedor, 'Luz');
  assert.equal(records[0].sector, 'INDUSTRIA');
  assert.equal(records[0].dateIso, '2026-12-05');
});

test('formatSalesLocalDisplay synchronizes uppercase/lowercase variants to configured Sucursales names', () => {
  const configured = [
    'Pampero Ciudad de Mendoza',
    'Pampero Luján de Cuyo',
    'Pampero Maipú',
    'Pampero Godoy Cruz',
  ];

  assert.equal(formatSalesLocalDisplay('CIUDAD', configured), 'Pampero Ciudad de Mendoza');
  assert.equal(formatSalesLocalDisplay('ciudad', configured), 'Pampero Ciudad de Mendoza');
  assert.equal(formatSalesLocalDisplay('Pampero Ciudad de Mendoza', configured), 'Pampero Ciudad de Mendoza');
  assert.equal(formatSalesLocalDisplay('MAIPU', configured), 'Pampero Maipú');
  assert.equal(formatSalesLocalDisplay('maipú', configured), 'Pampero Maipú');
  assert.equal(formatSalesLocalDisplay('LUJAN DE CUYO', configured), 'Pampero Luján de Cuyo');
  assert.equal(formatSalesLocalDisplay('godoy cruz', configured), 'Pampero Godoy Cruz');
});

test('closing summary wording replaces ítems with artículos even on legacy stored templates', () => {
  assert.ok(DEFAULT_CLOSING_SUMMARY_TEMPLATE.includes('artículos'));
  assert.equal(DEFAULT_CLOSING_SUMMARY_TEMPLATE.toLowerCase().includes('ítem'), false);

  const legacyTpl = '📅 Fecha: {fecha} · {comprobantes} comprobantes ({items} ítems)';
  const rendered = renderClosingSummaryTemplate(legacyTpl, {
    fecha: '10/12/2026',
    comprobantes: 12,
    items: 34,
  });
  assert.equal(rendered, '📅 Fecha: 10/12/2026 · 12 comprobantes (34 artículos)');
  assert.equal(normalizeClosingSummaryWording('1 ítem y 5 Ítems'), '1 artículo y 5 Artículos');
});
