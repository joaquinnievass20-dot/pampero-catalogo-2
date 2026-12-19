import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURRENT_APP_VERSION,
  SYSTEM_CHANGELOG,
  compareReleaseVersions,
  formatTodayReleaseDate,
  mergeSystemReleases,
  suggestNextReleaseVersion,
} from './systemChangelog';

test('compareReleaseVersions orders versions numerically', () => {
  assert.ok(compareReleaseVersions('6.16', '6.10') > 0);
  assert.ok(compareReleaseVersions('6.09', '6.10') < 0);
  assert.ok(compareReleaseVersions('7.00', '6.99') > 0);
  assert.equal(compareReleaseVersions('v6.16', '6.16'), 0);
});

test('mergeSystemReleases puts newer custom releases first and overrides matching versions', () => {
  const custom = [
    {
      id: 'upd-617',
      version: '6.17',
      date: '20/12/2026',
      title: 'Nueva versión manual',
      summary: 'Cargada por admin',
      highlights: [],
      isCustom: true,
    },
    {
      id: 'upd-616-override',
      version: '6.16',
      date: '19/12/2026',
      title: 'Título editado manualmente',
      summary: 'Override',
      highlights: [],
      isCustom: true,
    },
  ];

  const merged = mergeSystemReleases(custom, SYSTEM_CHANGELOG);
  assert.equal(merged[0].version, '6.17');
  assert.equal(merged[0].isCustom, true);
  assert.equal(merged[1].version, '6.16');
  assert.equal(merged[1].title, 'Título editado manualmente');
  assert.equal(merged[1].isCustom, true);
  assert.equal(merged[2].version, '6.15');
});

test('suggestNextReleaseVersion increments minor version with two-digit padding', () => {
  assert.equal(
    suggestNextReleaseVersion([
      { version: '6.09', date: '10/12/2026', title: 'A', summary: '', highlights: [] },
    ]),
    '6.10'
  );
  assert.equal(
    suggestNextReleaseVersion([
      { version: CURRENT_APP_VERSION, date: '19/12/2026', title: 'B', summary: '', highlights: [] },
    ]),
    '6.17'
  );
});

test('formatTodayReleaseDate formats DD/MM/YYYY with leading zeros', () => {
  const d = new Date(2026, 0, 5); // 05/01/2026
  assert.equal(formatTodayReleaseDate(d), '05/01/2026');
});
