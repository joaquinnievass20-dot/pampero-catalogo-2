import test from 'node:test';
import assert from 'node:assert/strict';
import { CRMOrder, PriceQuoteRecord } from '../types';
import {
  buildUpdatedQuoteWithRevision,
  computeQuoteRevisionDiff,
  findLinkedQuoteForOrder,
  syncCRMOrderFromRevisedQuote,
} from './quoteRevisionEngine';
import { DEFAULT_SECTOR_RULES, recalculateQuoteTotals } from './pricingEngine';

function makeBaseQuote(): PriceQuoteRecord {
  const draft: PriceQuoteRecord = {
    id: 'PQ-100',
    quoteNumber: '000100',
    dateIso: '2026-12-10',
    createdBySeller: 'Camila',
    validityText: '15 DÍAS',
    companyName: 'Bodega Andes SA',
    priceMode: 'empresa_base',
    defaultLogoUnitCost: 0,
    applyIva: true,
    ivaRate: 0.21,
    advancePct: 0.5,
    advanceAmount: 0,
    totalUnits: 0,
    subtotal: 0,
    ivaAmount: 0,
    total: 0,
    balanceAmount: 0,
    items: [
      {
        id: 'L1',
        code: 'CAM-01',
        name: 'Camisa Grafa',
        sector: '1-INDUSTRIA',
        sectorCode: 1,
        sizeMatrixType: 'letters',
        sizes: { M: 5, L: 5 },
        quantity: 10,
        unitPrice: 20000,
        logoUnitCost: 0,
        totalLine: 200000,
        baseEmpSinIva: 20000,
        basePublico: 25000,
        baseLista: 25000,
      },
      {
        id: 'L2',
        code: 'PANT-02',
        name: 'Pantalón Cargo',
        sector: '1-INDUSTRIA',
        sectorCode: 1,
        sizeMatrixType: 'pants',
        sizes: {},
        quantity: 4,
        unitPrice: 30000,
        logoUnitCost: 0,
        totalLine: 120000,
        baseEmpSinIva: 30000,
        basePublico: 38000,
        baseLista: 38000,
      },
    ],
    conditionsText: 'Entrega 10 días',
    status: 'aprobada',
    approvedBy: 'Joaquín Nievas',
    approvedAt: '2026-12-10T12:00:00.000Z',
    linkedCrmOrderId: 'ORD-55',
    createdAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-10T12:00:00.000Z',
  };
  return recalculateQuoteTotals(draft, DEFAULT_SECTOR_RULES);
}

test('computeQuoteRevisionDiff detects added, removed, and quantity-changed items accurately', () => {
  const prev = makeBaseQuote();
  const next: PriceQuoteRecord = recalculateQuoteTotals(
    {
      ...prev,
      items: [
        { ...prev.items[0], sizes: { M: 10, L: 5 }, quantity: 15 },
        // L2 removed
        {
          id: 'L3',
          code: 'BOT-09',
          name: 'Botín Seguridad',
          sector: '2-CALZADO',
          sectorCode: 2,
          sizeMatrixType: 'footwear',
          sizes: {},
          quantity: 6,
          unitPrice: 50000,
          logoUnitCost: 0,
          totalLine: 300000,
          baseEmpSinIva: 50000,
          basePublico: 65000,
          baseLista: 65000,
        },
      ],
    },
    DEFAULT_SECTOR_RULES
  );

  const diff = computeQuoteRevisionDiff(prev, next);
  assert.equal(diff.some((c) => c.type === 'qty_changed' && c.code === 'CAM-01' && c.newQty === 15), true);
  assert.equal(diff.some((c) => c.type === 'removed' && c.code === 'PANT-02'), true);
  assert.equal(diff.some((c) => c.type === 'added' && c.code === 'BOT-09' && c.newQty === 6), true);
});

test('buildUpdatedQuoteWithRevision increments version, records source, and requires re-approval for sellers on approved quote', () => {
  const prev = makeBaseQuote();
  const draft: PriceQuoteRecord = {
    ...prev,
    items: [
      { ...prev.items[0], sizes: { M: 8, L: 4 }, quantity: 12 },
      prev.items[1],
    ],
  };

  const res = buildUpdatedQuoteWithRevision({
    previousQuote: prev,
    updatedDraft: draft,
    sectorRules: DEFAULT_SECTOR_RULES,
    editedBy: 'Camila',
    source: 'ficha_empresa',
    reason: 'Cliente pidió sumar 2 camisas M',
    isApprover: false,
    nowIso: '2026-12-11T15:00:00.000Z',
  });

  assert.equal(res.requiresReapproval, true);
  assert.equal(res.quote.status, 'pendiente_aprobacion');
  assert.equal(res.quote.revisionNumber, 2);
  assert.equal(res.revisionEntry?.version, 2);
  assert.equal(res.revisionEntry?.source, 'ficha_empresa');
  assert.equal(res.revisionEntry?.reason, 'Cliente pidió sumar 2 camisas M');
  assert.equal(res.quote.revisionHistory?.length, 1);
  assert.equal(res.quote.totalUnits, 16);
});

test('syncCRMOrderFromRevisedQuote updates totals, items, and appends observation history', () => {
  const prev = makeBaseQuote();
  const order: CRMOrder = {
    id: 'ORD-55',
    orderNumber: 'P-000100',
    date: '2026-12-10',
    quoteId: 'PQ-100',
    clientName: 'Bodega Andes SA',
    clientType: 'empresa',
    status: 'cotizacion',
    seller: 'Camila',
    branch: 'Pampero Ciudad de Mendoza',
    totalUnits: 14,
    totalEstimated: prev.total,
    updatedAt: '2026-12-10T12:00:00.000Z',
  };

  assert.equal(findLinkedQuoteForOrder(order, [prev])?.id, 'PQ-100');

  const rev = buildUpdatedQuoteWithRevision({
    previousQuote: prev,
    updatedDraft: { ...prev, items: [prev.items[0]] }, // removed L2
    sectorRules: DEFAULT_SECTOR_RULES,
    editedBy: 'Joaquín Nievas',
    source: 'ficha_empresa',
    reason: 'Sacó pantalones',
    isApprover: true,
    nowIso: '2026-12-11T16:00:00.000Z',
  });

  const synced = syncCRMOrderFromRevisedQuote(order, rev.quote, rev.revisionEntry, 'Joaquín Nievas', '2026-12-11T16:00:00.000Z');
  assert.equal(synced.totalUnits, 10);
  assert.equal(synced.totalEstimated, rev.quote.total);
  assert.equal(synced.items?.length, 1);
  assert.equal(synced.observationHistory?.length, 1);
  assert.match(synced.observations || '', /v2/);
});

test('computeQuoteRevisionDiff and syncCRMOrderFromRevisedQuote track and propagate expectedPaymentMethod and notes', () => {
  const prev: PriceQuoteRecord = {
    ...makeBaseQuote(),
    expectedPaymentMethod: 'transferencia',
    expectedPaymentNotes: 'Pago al contado',
  };
  const next: PriceQuoteRecord = {
    ...prev,
    expectedPaymentMethod: 'cheque_diferido',
    expectedPaymentNotes: '30 y 60 días',
  };

  const diff = computeQuoteRevisionDiff(prev, next);
  assert.equal(diff.some((c) => c.type === 'conditions_changed' && /Medio de pago/i.test(c.summary)), true);

  const order: CRMOrder = {
    id: 'ORD-55',
    orderNumber: 'P-000100',
    date: '2026-12-10',
    quoteId: 'PQ-100',
    clientName: 'Bodega Andes SA',
    clientType: 'empresa',
    status: 'cotizacion',
    seller: 'Camila',
    branch: 'Pampero Ciudad de Mendoza',
    totalUnits: 14,
    totalEstimated: prev.total,
    updatedAt: '2026-12-10T12:00:00.000Z',
  };

  const rev = buildUpdatedQuoteWithRevision({
    previousQuote: prev,
    updatedDraft: next,
    sectorRules: DEFAULT_SECTOR_RULES,
    editedBy: 'Joaquín Nievas',
    source: 'cotizador',
    reason: 'Empresa pidió pagar con e-cheq diferido',
    isApprover: true,
    nowIso: '2026-12-12T10:00:00.000Z',
  });

  const synced = syncCRMOrderFromRevisedQuote(order, rev.quote, rev.revisionEntry, 'Joaquín Nievas', '2026-12-12T10:00:00.000Z');
  assert.equal(synced.expectedPaymentMethod, 'cheque_diferido');
  assert.equal(synced.expectedPaymentNotes, '30 y 60 días');
  assert.equal(synced.paymentMethod, 'Cheque diferido');
});

