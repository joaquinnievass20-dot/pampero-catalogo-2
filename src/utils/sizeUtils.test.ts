import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SIZES, migrateStoredSizes } from './sizeUtils';

test('DEFAULT_SIZES starts letters with 2MCH, MMCH, MCH before CH and includes 62, 64 in pants', () => {
  assert.equal(DEFAULT_SIZES.letters[0], '2MCH');
  assert.equal(DEFAULT_SIZES.letters[1], 'MMCH');
  assert.equal(DEFAULT_SIZES.letters[2], 'MCH');
  assert.equal(DEFAULT_SIZES.letters[3], 'CH');

  assert.ok(DEFAULT_SIZES.pants.includes('60'));
  assert.ok(DEFAULT_SIZES.pants.includes('62'));
  assert.ok(DEFAULT_SIZES.pants.includes('64'));
  assert.equal(DEFAULT_SIZES.pants.indexOf('62'), DEFAULT_SIZES.pants.indexOf('60') + 1);
  assert.equal(DEFAULT_SIZES.pants.indexOf('64'), DEFAULT_SIZES.pants.indexOf('62') + 1);
});

test('migrateStoredSizes upgrades legacy v2 catalogs without dropping custom sizes', () => {
  const legacyV2 = {
    letters: ['CH', 'M', 'G', 'MG', 'CUSTOM_BIG'],
    pants: ['38', '40', '58', '60', '70_ESP'],
    shoes: ['38', '39', '40'],
    unique: ['Talle Único'],
  };

  const migrated = migrateStoredSizes(legacyV2);
  assert.deepEqual(migrated.letters.slice(0, 4), ['2MCH', 'MMCH', 'MCH', 'CH']);
  assert.ok(migrated.letters.includes('CUSTOM_BIG'));

  const idx60 = migrated.pants.indexOf('60');
  assert.equal(migrated.pants[idx60 + 1], '62');
  assert.equal(migrated.pants[idx60 + 2], '64');
  assert.ok(migrated.pants.includes('70_ESP'));
});

test('migrateStoredSizes inserts 2MCH and MMCH before existing MCH when MCH already exists', () => {
  const migrated = migrateStoredSizes({
    letters: ['MCH', 'CH', 'M', 'G'],
    pants: ['36', '38', '60'],
  });
  assert.deepEqual(migrated.letters, ['2MCH', 'MMCH', 'MCH', 'CH', 'M', 'G']);
  assert.deepEqual(migrated.pants, ['36', '38', '60', '62', '64']);
});
