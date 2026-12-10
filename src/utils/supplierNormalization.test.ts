import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dedupeSupplierNames,
  groupShortagesBySupplierNormalized,
  normalizeSupplierKey,
  resolveCanonicalSupplierName,
  suppliersMatch,
} from './supplierNormalization';

test('normalizeSupplierKey and suppliersMatch ignore case, accents, and extra spaces', () => {
  assert.equal(normalizeSupplierKey('PAMPERO'), 'pampero');
  assert.equal(normalizeSupplierKey('  pampero  '), 'pampero');
  assert.equal(normalizeSupplierKey('Pampero'), 'pampero');
  assert.equal(suppliersMatch('MACATA', 'macata'), true);
  assert.equal(suppliersMatch('Textil   Córdoba', 'TEXTIL CORDOBA'), true);
  assert.equal(suppliersMatch('Macata', 'Pampero'), false);
});

test('dedupeSupplierNames collapses uppercase and lowercase variants into one readable label', () => {
  const result = dedupeSupplierNames([
    'macata',
    'MACATA',
    'Macata',
    'PAMPERO',
    'pampero',
    'Pampero',
    'BORIS',
    'boris',
    '  Boris  ',
  ]);

  assert.equal(
    result.filter((s) => normalizeSupplierKey(s) === 'macata').length,
    1
  );
  assert.equal(
    result.filter((s) => normalizeSupplierKey(s) === 'pampero').length,
    1
  );
  assert.equal(
    result.filter((s) => normalizeSupplierKey(s) === 'boris').length,
    1
  );
  assert.ok(result.includes('Macata'));
  assert.ok(result.includes('Pampero'));
  assert.ok(result.includes('Boris'));
});

test('groupShortagesBySupplierNormalized merges uppercase and lowercase suppliers into a single group', () => {
  const items = [
    { id: '1', supplier: 'PAMPERO' },
    { id: '2', supplier: 'pampero' },
    { id: '3', supplier: 'Pampero ' },
    { id: '4', supplier: 'macata' },
    { id: '5', supplier: 'MACATA' },
    { id: '6', supplier: '  ' },
  ];

  const grouped = groupShortagesBySupplierNormalized(items, ['Macata', 'Pampero Central']);
  assert.equal(grouped.length, 3);

  const [firstLabel, firstItems] = grouped[0];
  assert.equal(firstLabel, 'Pampero');
  assert.deepEqual(
    firstItems.map((i) => i.id),
    ['1', '2', '3']
  );

  const [secondLabel, secondItems] = grouped[1];
  assert.equal(secondLabel, 'Macata');
  assert.deepEqual(
    secondItems.map((i) => i.id),
    ['4', '5']
  );

  const [thirdLabel, thirdItems] = grouped[2];
  assert.equal(thirdLabel, 'Sin Proveedor');
  assert.deepEqual(
    thirdItems.map((i) => i.id),
    ['6']
  );
});

test('resolveCanonicalSupplierName matches existing known supplier regardless of casing', () => {
  const known = ['Macata', 'Pampero Central', 'Boris Calzados'];
  assert.equal(resolveCanonicalSupplierName('macata', known), 'Macata');
  assert.equal(resolveCanonicalSupplierName('BORIS CALZADOS', known), 'Boris Calzados');
  assert.equal(resolveCanonicalSupplierName('  Ombu  ', known), 'Ombu');
});
