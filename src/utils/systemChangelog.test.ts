import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURRENT_APP_VERSION,
  PENDING_SYSTEM_RELEASE_DRAFTS,
  SYSTEM_CHANGELOG,
  compareReleaseVersions,
  formatTodayReleaseDate,
  getPendingReleaseDrafts,
  mergeSystemReleases,
  suggestNextReleaseVersion,
} from './systemChangelog';

test('compareReleaseVersions orders versions numerically', () => {
  assert.ok(compareReleaseVersions('6.16', '6.10') > 0);
  assert.ok(compareReleaseVersions('6.09', '6.10') < 0);
  assert.ok(compareReleaseVersions('7.00', '6.99') > 0);
  assert.equal(compareReleaseVersions('v6.16', '6.16'), 0);
});

test('mergeSystemReleases puts newly published custom releases first even with custom numbering', () => {
  const custom = [
    {
      id: 'upd-older',
      version: '3.4',
      date: '18/12/2026',
      title: 'Versión numerada por Joaquín',
      summary: 'Primera carga',
      highlights: [],
      isCustom: true,
      createdAt: '2026-12-18T12:00:00.000Z',
    },
    {
      id: 'upd-newer',
      version: '3.5',
      date: '19/12/2026',
      title: 'Última numerada por Joaquín',
      summary: 'Segunda carga',
      highlights: [],
      isCustom: true,
      createdAt: '2026-12-19T12:00:00.000Z',
    },
    {
      id: 'dismiss-draft-1',
      draftId: 'draft-dismissed',
      dismissed: true,
      version: '',
      date: '',
      title: '',
      summary: '',
      highlights: [],
      isCustom: true,
      createdAt: '2026-12-19T13:00:00.000Z',
    },
  ];

  const merged = mergeSystemReleases(custom, SYSTEM_CHANGELOG);
  assert.equal(merged[0].version, '3.5');
  assert.equal(merged[1].version, '3.4');
  assert.equal(merged[2].version, CURRENT_APP_VERSION);
  assert.equal(merged.some((r) => r.dismissed), false);
});

test('getPendingReleaseDrafts hides drafts once published or dismissed', () => {
  const sampleDrafts = [
    PENDING_SYSTEM_RELEASE_DRAFTS[0],
    {
      draftId: 'draft-extra',
      date: '20/12/2026',
      title: 'Otra mejora',
      summary: 'Resumen',
      highlights: [],
    },
  ];

  const publishedDraftId = PENDING_SYSTEM_RELEASE_DRAFTS[0].draftId;
  const remaining = getPendingReleaseDrafts(sampleDrafts, [
    {
      id: 'upd-1',
      draftId: publishedDraftId,
      version: '8.1',
      date: '19/12/2026',
      title: 'Publicada',
      summary: 'Ok',
      highlights: [],
      isCustom: true,
    },
  ]);

  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].draftId, 'draft-extra');

  const afterDismiss = getPendingReleaseDrafts(sampleDrafts, [
    {
      id: 'dismiss-1',
      draftId: publishedDraftId,
      dismissed: true,
      version: '',
      date: '',
      title: '',
      summary: '',
      highlights: [],
    },
    {
      id: 'dismiss-2',
      draftId: 'draft-extra',
      dismissed: true,
      version: '',
      date: '',
      title: '',
      summary: '',
      highlights: [],
    },
  ]);
  assert.equal(afterDismiss.length, 0);
});

test('suggestNextReleaseVersion preserves 1-digit or 2-digit minor padding from latest release', () => {
  assert.equal(
    suggestNextReleaseVersion([
      { version: '3.5', date: '19/12/2026', title: 'A', summary: '', highlights: [] },
    ]),
    '3.6'
  );
  assert.equal(
    suggestNextReleaseVersion([
      { version: '6.09', date: '10/12/2026', title: 'B', summary: '', highlights: [] },
    ]),
    '6.10'
  );
  assert.equal(
    suggestNextReleaseVersion([
      { version: '7.01', date: '19/12/2026', title: 'C', summary: '', highlights: [] },
    ]),
    '7.02'
  );
});

test('formatTodayReleaseDate formats DD/MM/YYYY with leading zeros', () => {
  const d = new Date(2026, 0, 5);
  assert.equal(formatTodayReleaseDate(d), '05/01/2026');
});
