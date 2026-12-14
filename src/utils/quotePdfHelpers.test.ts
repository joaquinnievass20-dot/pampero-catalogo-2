import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSyncedColorOptionsForLine,
  buildVerticalSpineChars,
  buildVerticalSpineLabel,
  formatCompactQuoteNumber,
  formatQuoteColorText,
  formatQuoteDateShort,
  formatQuoteHeaderMaker,
  formatQuoteMoneyExcel,
  getPopulatedQuoteItems,
  resolveQuoteConditionsText,
} from './quotePdfHelpers';
import { PriceQuoteLineItem } from '../types';

const makeLine = (overrides: Partial<PriceQuoteLineItem> = {}): PriceQuoteLineItem => ({
  id: 'line-1',
  code: '',
  name: '',
  sector: 'trabajo',
  sectorCode: 1,
  sizeMatrixType: 'letters',
  sizes: {},
  quantity: 0,
  unitPrice: 0,
  logoUnitCost: 0,
  totalLine: 0,
  baseEmpSinIva: 0,
  basePublico: 0,
  baseLista: 0,
  ...overrides,
});

describe('quotePdfHelpers', () => {
  it('filters out completely empty rows and keeps only populated items', () => {
    const items: PriceQuoteLineItem[] = [
      makeLine({ id: '1', code: '111138002', name: 'CHOMBA PIQUE', quantity: 10, unitPrice: 26142.72, totalLine: 261427.2 }),
      makeLine({ id: '2', code: 'P76', name: 'ZAPATO CUERO', quantity: 0, unitPrice: 113578, totalLine: 0 }),
      makeLine({ id: 'empty-1', code: '   ', name: '', quantity: 0, unitPrice: 0, totalLine: 0 }),
      makeLine({ id: 'empty-2' }),
    ];

    const populated = getPopulatedQuoteItems(items);
    assert.equal(populated.length, 2);
    assert.deepEqual(
      populated.map((it) => it.id),
      ['1', '2']
    );
  });

  it('strips leading zeros from numeric quote numbers while preserving alphanumeric ones', () => {
    assert.equal(formatCompactQuoteNumber('000035'), '35');
    assert.equal(formatCompactQuoteNumber('001076'), '1076');
    assert.equal(formatCompactQuoteNumber('0000'), '0');
    assert.equal(formatCompactQuoteNumber('P-035'), 'P-035');
    assert.equal(formatCompactQuoteNumber(''), '');
  });

  it('builds uppercase vertical spine label and character stack with quote number and company name', () => {
    assert.equal(buildVerticalSpineLabel('000035', 'ilrep'), '35 - ILREP');
    assert.deepEqual(buildVerticalSpineChars('000035', 'ILREP'), [
      '3',
      '5',
      ' ',
      '-',
      ' ',
      'I',
      'L',
      'R',
      'E',
      'P',
    ]);
    assert.equal(buildVerticalSpineLabel('001076', '  Cavagnaro  S.A. '), '1076 - CAVAGNARO S.A.');
    assert.equal(buildVerticalSpineLabel('000035', ''), '35');
  });

  it('truncates overly long vertical spine labels cleanly without overflow', () => {
    const label = buildVerticalSpineLabel('001076', 'CONSTRUCTORA Y SERVICIOS INDUSTRIALES MENDOZA SA', 24);
    assert.ok(label.length <= 24);
    assert.ok(label.startsWith('1076 - CONSTRUCTORA'));
  });

  it('formats Argentine peso values cleanly with decimals only when present', () => {
    const intVal = formatQuoteMoneyExcel(28296);
    assert.ok(intVal.startsWith('$ '));
    assert.ok(intVal.includes('28') && intVal.includes('296') && !intVal.includes(','));

    const decVal = formatQuoteMoneyExcel(26142.72);
    assert.ok(decVal.startsWith('$ '));
    assert.ok(decVal.includes('26') && decVal.includes('142') && decVal.includes('72'));
  });

  it('formats ISO dates into compact DD/MM/YY matching the Excel template', () => {
    assert.equal(formatQuoteDateShort('2026-12-11'), '11/12/26');
    assert.equal(formatQuoteDateShort('2026-01-05'), '05/01/26');
    assert.equal(formatQuoteDateShort(''), '');
  });

  it('injects validityText into empty Validez de la oferta placeholder and formats maker with branch', () => {
    const resolved = resolveQuoteConditionsText(
      'Validez de la oferta: . El precio se congela.',
      '',
      '1 día'
    );
    assert.equal(resolved, 'Validez de la oferta: 1 día. El precio se congela.');

    assert.equal(formatQuoteHeaderMaker('Guadalupe', 'Ciudad'), 'GUADALUPE · CIUDAD');
    assert.equal(formatQuoteHeaderMaker('SUC. CIUDAD', 'Ciudad'), 'SUC. CIUDAD');
    assert.equal(formatQuoteHeaderMaker('Guadalupe', ''), 'GUADALUPE');
  });

  it('formats synchronized colors strictly as CODE - NAME and prioritizes product colors', () => {
    assert.equal(formatQuoteColorText('C4'), 'C4 - Azul Francia');
    assert.equal(formatQuoteColorText('Azul Francia'), 'C4 - Azul Francia');
    assert.equal(formatQuoteColorText('C3 · Negro'), 'C3 - Negro');
    assert.equal(formatQuoteColorText(''), '');

    const options = buildSyncedColorOptionsForLine('111138002', 'CHOMBA PIQUE', [
      {
        id: 'p1',
        code: '111138002',
        name: 'CHOMBA PIQUE',
        availableColors: ['C8', 'C3'],
      } as any,
    ]);
    assert.equal(options[0].value, 'C8 - Azul Trabajo / Marino');
    assert.equal(options[0].isProductColor, true);
    assert.equal(options[1].value, 'C3 - Negro');
    assert.equal(options[1].isProductColor, true);
    // Global catalog colors follow without duplicating C8 or C3
    assert.equal(options.filter((o) => o.value === 'C3 - Negro').length, 1);
    assert.ok(options.some((o) => o.value === 'C4 - Azul Francia' && !o.isProductColor));
  });
});
