import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUpdatedQuoteSeqConfig,
  formatQuoteSequenceNumber,
  normalizeBranchSeqKey,
  resolveNextQuoteSeqForBranch,
} from './quoteSequence';
import { DEFAULT_PRICING_MODULE_CONFIG } from './pricingEngine';
import { PriceQuoteRecord } from '../types';

const makeQuote = (id: string, branch: string, quoteNumber: string): PriceQuoteRecord =>
  ({
    id,
    branch,
    quoteNumber,
    companyName: 'Empresa Test',
    items: [],
  } as unknown as PriceQuoteRecord);

test('normalizeBranchSeqKey maps branch aliases to stable canonical keys', () => {
  assert.equal(normalizeBranchSeqKey('Pampero Maipú'), 'maipu');
  assert.equal(normalizeBranchSeqKey('Maipu'), 'maipu');
  assert.equal(normalizeBranchSeqKey('Pampero Ciudad de Mendoza'), 'ciudad_de_mendoza');
  assert.equal(normalizeBranchSeqKey('Ciudad'), 'ciudad_de_mendoza');
  assert.equal(normalizeBranchSeqKey('Pampero Luján de Cuyo'), 'lujan_de_cuyo');
});

test('modifying or creating a quote number in Maipu does NOT change Ciudad or Lujan sequence', () => {
  const quotes: PriceQuoteRecord[] = [
    makeQuote('q1', 'Pampero Maipú', '000010'),
    makeQuote('q2', 'Pampero Ciudad de Mendoza', '000003'),
  ];

  // Maipú edita manualmente su presupuesto a 500
  const updatedCfg = buildUpdatedQuoteSeqConfig(
    {
      ...DEFAULT_PRICING_MODULE_CONFIG,
      nextQuoteSeq: 10,
      nextQuoteSeqByBranch: { maipu: 11, ciudad_de_mendoza: 4, lujan_de_cuyo: 2 },
    },
    'Pampero Maipú',
    '000500'
  );

  // Maipú pasa a 501
  assert.equal(resolveNextQuoteSeqForBranch('Pampero Maipú', quotes, updatedCfg), 501);
  assert.equal(formatQuoteSequenceNumber(501), '000501');

  // Ciudad sigue en 4 y Luján sigue en 2 — COMPLETAMENTE AISLADOS
  assert.equal(resolveNextQuoteSeqForBranch('Pampero Ciudad de Mendoza', quotes, updatedCfg), 4);
  assert.equal(resolveNextQuoteSeqForBranch('Pampero Luján de Cuyo', quotes, updatedCfg), 2);
});

test('a branch with no prior quotes starts independently at 1 even if another branch is at 250', () => {
  const quotes: PriceQuoteRecord[] = [
    makeQuote('q1', 'Pampero Maipú', '000250'),
  ];
  const cfg = {
    ...DEFAULT_PRICING_MODULE_CONFIG,
    nextQuoteSeq: 251,
    nextQuoteSeqByBranch: { maipu: 251 },
  };
  assert.equal(resolveNextQuoteSeqForBranch('Pampero Luján de Cuyo', quotes, cfg), 1);
  assert.equal(resolveNextQuoteSeqForBranch('Pampero Maipú', quotes, cfg), 251);
});
