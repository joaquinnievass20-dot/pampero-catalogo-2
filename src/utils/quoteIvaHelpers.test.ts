import test from 'node:test';
import assert from 'node:assert/strict';
import { formatIvaPercentNumber, resolveQuoteIvaSummary } from './quoteIvaHelpers';

test('formatIvaPercentNumber formats standard Argentine IVA rates cleanly', () => {
  assert.equal(formatIvaPercentNumber(0.21), 21);
  assert.equal(formatIvaPercentNumber(0.105), 10.5);
  assert.equal(formatIvaPercentNumber(0), 0);
  assert.equal(formatIvaPercentNumber(undefined), 21);
});

test('resolveQuoteIvaSummary identifies quotes WITH IVA (21% and 10,5%)', () => {
  const res21 = resolveQuoteIvaSummary({
    applyIva: true,
    ivaRate: 0.21,
    ivaAmount: 21000,
    subtotal: 100000,
    priceMode: 'auto_escala',
  });
  assert.equal(res21.hasIva, true);
  assert.equal(res21.ivaPct, 21);
  assert.equal(res21.ivaAmount, 21000);
  assert.equal(res21.shortLabel, 'CON IVA 21%');
  assert.equal(res21.possibleDoubleIvaWarning, false);

  const res105 = resolveQuoteIvaSummary({
    applyIva: true,
    ivaRate: 0.105,
    ivaAmount: 0,
    subtotal: 100000,
    priceMode: 'empresa_base',
  });
  assert.equal(res105.hasIva, true);
  assert.equal(res105.ivaPct, 10.5);
  assert.equal(res105.ivaAmount, 10500);
  assert.equal(res105.shortLabel, 'CON IVA 10,5%');
});

test('resolveQuoteIvaSummary identifies quotes WITHOUT IVA clearly', () => {
  const resSin = resolveQuoteIvaSummary({
    applyIva: false,
    ivaRate: 0.21,
    ivaAmount: 0,
    subtotal: 150000,
    priceMode: 'auto_escala',
  });
  assert.equal(resSin.hasIva, false);
  assert.equal(resSin.ivaPct, 0);
  assert.equal(resSin.ivaAmount, 0);
  assert.equal(resSin.shortLabel, 'SIN IVA');
  assert.equal(resSin.possibleDoubleIvaWarning, false);
});

test('resolveQuoteIvaSummary flags possible double IVA when gross Precio Lista mode has applyIva enabled', () => {
  const resGross = resolveQuoteIvaSummary({
    applyIva: true,
    ivaRate: 0.21,
    ivaAmount: 21000,
    subtotal: 100000,
    priceMode: 'lista_final',
  });
  assert.equal(resGross.hasIva, true);
  assert.equal(resGross.possibleDoubleIvaWarning, true);
});
