import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCanonicalCompanyContactPayload,
  buildCrmOrderPayloadFromQuote,
  buildDeduplicatedCompanyCandidates,
  filterMatchingCrmOrdersForCompany,
  findExactCompanyCandidate,
  findLikelyDuplicateCompany,
  findMatchingCrmOrderForQuote,
  normalizeCompanyKey,
  searchCompanyCandidates,
} from './companyDirectorySync';
import { CRMOrder, PriceQuoteRecord } from '../types';

describe('companyDirectorySync', () => {
  it('normalizes accents, punctuation, casing, and Argentine legal suffixes identically', () => {
    assert.equal(normalizeCompanyKey('Bodegas Norton S.A.'), 'bodegas norton');
    assert.equal(normalizeCompanyKey('BODEGAS NORTON SA'), 'bodegas norton');
    assert.equal(normalizeCompanyKey('  Bódegas  Norton  S.R.L. '), 'bodegas norton');
    assert.equal(normalizeCompanyKey('ILREP S.A.S.'), 'ilrep');
    assert.equal(normalizeCompanyKey('ilrep'), 'ilrep');
  });

  it('deduplicates directory entries prioritizing canonical Contactos records and merging missing fields', () => {
    const candidates = buildDeduplicatedCompanyCandidates([
      {
        uid: 'ord-1',
        source: 'cliente',
        category: 'cliente',
        name: 'ILREP S.A.',
        companyOrOrg: 'ILREP S.A.',
        phone: '2612144477',
      },
      {
        uid: 'custom-1',
        source: 'custom',
        editableRecord: {
          id: 'cnt-ilrep',
          category: 'cliente',
          name: 'Juan Gómez',
          companyOrOrg: 'ILREP',
          cuitOrDni: '30-71234567-9',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
        category: 'cliente',
        name: 'Juan Gómez',
        companyOrOrg: 'ILREP',
        cuitOrDni: '30-71234567-9',
      },
    ]);

    assert.equal(candidates.length, 1);
    assert.equal(candidates[0].companyName, 'ILREP');
    assert.equal(candidates[0].contactId, 'cnt-ilrep');
    assert.equal(candidates[0].isCanonicalContact, true);
    assert.equal(candidates[0].buyerName, 'Juan Gómez');
    assert.equal(candidates[0].phone, '2612144477');
    assert.equal(candidates[0].cuit, '30-71234567-9');
  });

  it('matches exact companies by normalized name or CUIT and detects likely duplicates', () => {
    const candidates = buildDeduplicatedCompanyCandidates([
      {
        uid: 'custom-norton',
        source: 'custom',
        editableRecord: {
          id: 'cnt-norton',
          category: 'cliente',
          name: 'Compras Norton',
          companyOrOrg: 'Bodega Norton S.A.',
          cuitOrDni: '30-50000001-2',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
        category: 'cliente',
        name: 'Compras Norton',
        companyOrOrg: 'Bodega Norton S.A.',
        cuitOrDni: '30-50000001-2',
      },
    ]);

    const exactByName = findExactCompanyCandidate('bodega norton', candidates);
    assert.equal(exactByName?.contactId, 'cnt-norton');

    const exactByCuit = findExactCompanyCandidate('Otro Nombre', candidates, '30500000012');
    assert.equal(exactByCuit?.contactId, 'cnt-norton');

    const likelyDup = findLikelyDuplicateCompany('Norton', candidates);
    assert.equal(likelyDup?.companyName, 'Bodega Norton S.A.');

    const noDup = findLikelyDuplicateCompany('Constructora Los Andes', candidates);
    assert.equal(noDup, null);
  });

  it('ranks exact and prefix matches first in autocomplete search', () => {
    const candidates = buildDeduplicatedCompanyCandidates([
      { uid: '1', source: 'cliente', category: 'cliente', name: 'Constructora Andes', companyOrOrg: 'Constructora Andes' },
      { uid: '2', source: 'custom', category: 'cliente', name: 'Andes Logística', companyOrOrg: 'Andes Logística' },
      { uid: '3', source: 'cliente', category: 'cliente', name: 'Bodega Sur', companyOrOrg: 'Bodega Sur' },
    ]);

    const results = searchCompanyCandidates('andes', candidates);
    assert.equal(results.length, 2);
    assert.equal(results[0].companyName, 'Andes Logística');
  });

  it('builds a clean canonical Contactos payload preserving existing data without duplicating', () => {
    const payload = buildCanonicalCompanyContactPayload({
      companyName: '  Cavagnaro  S.A. ',
      buyerName: 'Santiago Moyano',
      activity: 'Logística',
      cuit: '30-70999888-1',
      phone: '2615557196',
      email: 'compras@cavagnaro.com',
      branch: 'Ciudad (San Martín 477)',
      actorName: 'Guadalupe',
      nowIso: '2026-12-14T15:00:00.000Z',
    });

    assert.equal(payload.category, 'cliente');
    assert.equal(payload.companyOrOrg, 'Cavagnaro S.A.');
    assert.equal(payload.name, 'Santiago Moyano');
    assert.equal(payload.subCategory, 'Logística');
    assert.equal(payload.cuitOrDni, '30-70999888-1');
    assert.equal(payload.whatsapp, '2615557196');
  });

  it('matches active Gestión orders across legal suffix variations and ignores archived orders', () => {
    const orders: CRMOrder[] = [
      {
        id: 'ORD-OLD',
        orderNumber: 'P-000010',
        date: '2025-01-10',
        clientName: 'ILREP S.A.',
        clientType: 'empresa',
        channel: 'Web',
        status: 'entregado',
        columnId: 'retirado',
        seller: 'Guada',
        branch: 'Pampero Ciudad',
        items: [],
        totalUnits: 0,
        totalEstimated: 0,
        updatedAt: '2025-01-15T10:00:00Z',
      },
      {
        id: 'ORD-ACTIVE',
        orderNumber: 'P-000035',
        date: '2026-12-10',
        clientName: 'Ilrep S.A.',
        clientType: 'empresa',
        channel: 'Web',
        status: 'cotizacion',
        columnId: 'cotizacion',
        seller: 'Guada',
        branch: 'Pampero Ciudad',
        items: [],
        totalUnits: 15,
        totalEstimated: 822509,
        updatedAt: '2026-12-10T10:00:00Z',
      },
    ];

    const match = findMatchingCrmOrderForQuote(
      { id: 'Q-99', quoteNumber: '000099', companyName: 'ILREP' },
      orders
    );
    assert.equal(match?.id, 'ORD-ACTIVE');

    const newPayload = buildCrmOrderPayloadFromQuote({
      quote: {
        id: 'Q-99',
        quoteNumber: '000099',
        dateIso: '2026-12-14',
        createdBySeller: 'Guadalupe',
        validityText: '15 días',
        companyName: 'ILREP',
        companyPhone: '2612144477',
        priceMode: 'auto_escala',
        defaultLogoUnitCost: 0,
        applyIva: true,
        ivaRate: 0.21,
        advancePct: 0.5,
        advanceAmount: 50000,
        totalUnits: 10,
        subtotal: 82644.63,
        ivaAmount: 17355.37,
        total: 100000,
        balanceAmount: 50000,
        items: [],
        conditionsText: '',
        status: 'aprobada',
        approvedBy: 'Joaquín',
        expectedPaymentMethod: 'cheque_diferido',
        expectedPaymentNotes: '30/60 días',
        createdAt: '2026-12-14T10:00:00Z',
        updatedAt: '2026-12-14T10:00:00Z',
      } as PriceQuoteRecord,
      existingOrder: match,
      pdfDataUrl: 'data:application/pdf;base64,AAA',
      pdfFileName: 'Presupuesto_000099_ILREP.pdf',
      actorName: 'Joaquín',
      fallbackBranch: 'Pampero Ciudad',
      nowIso: '2026-12-14T12:00:00Z',
    });

    assert.equal(newPayload.id, 'ORD-ACTIVE');
    assert.equal(newPayload.clientName, 'ILREP');
    assert.equal(newPayload.quoteId, 'Q-99');
    assert.equal(newPayload.totalEstimated, 100000);
    assert.equal(newPayload.expectedPaymentMethod, 'cheque_diferido');
    assert.equal(newPayload.expectedPaymentNotes, '30/60 días');
    assert.equal(newPayload.paymentMethod, 'Cheque diferido');
  });

  it('filterMatchingCrmOrdersForCompany returns ONLY active orders matching the quote company name', () => {
    const orders: CRMOrder[] = [
      {
        id: 'ORD-ILREP-1',
        orderNumber: 'P-001',
        date: '2026-12-01',
        clientName: 'ILREP S.A.',
        clientType: 'empresa',
        channel: 'Web',
        status: 'cotizacion',
        seller: 'Guada',
        branch: 'Pampero Ciudad',
        items: [],
        totalUnits: 10,
        totalEstimated: 100000,
        updatedAt: '2026-12-01T10:00:00Z',
      },
      {
        id: 'ORD-ILREP-2',
        orderNumber: 'P-002',
        date: '2026-12-10',
        clientName: 'ilrep',
        clientType: 'empresa',
        channel: 'Web',
        status: 'cotizacion',
        seller: 'Guada',
        branch: 'Pampero Ciudad',
        items: [],
        totalUnits: 5,
        totalEstimated: 50000,
        updatedAt: '2026-12-10T10:00:00Z',
      },
      {
        id: 'ORD-OTHER',
        orderNumber: 'P-003',
        date: '2026-12-12',
        clientName: 'Bodegas Norton S.A.',
        clientType: 'empresa',
        channel: 'Web',
        status: 'cotizacion',
        seller: 'Guada',
        branch: 'Pampero Ciudad',
        items: [],
        totalUnits: 20,
        totalEstimated: 300000,
        updatedAt: '2026-12-12T10:00:00Z',
      },
      {
        id: 'ORD-ARCHIVED',
        orderNumber: 'P-004',
        date: '2026-10-01',
        clientName: 'ILREP S.A.',
        clientType: 'empresa',
        channel: 'Web',
        status: 'entregado',
        archivedToHistory: true,
        seller: 'Guada',
        branch: 'Pampero Ciudad',
        items: [],
        totalUnits: 5,
        totalEstimated: 50000,
        updatedAt: '2026-10-01T10:00:00Z',
      },
      {
        id: 'ORD-CANCELLED',
        orderNumber: 'P-005',
        date: '2026-11-01',
        clientName: 'ILREP S.A.',
        clientType: 'empresa',
        channel: 'Web',
        status: 'cancelado',
        seller: 'Guada',
        branch: 'Pampero Ciudad',
        items: [],
        totalUnits: 5,
        totalEstimated: 50000,
        updatedAt: '2026-11-01T10:00:00Z',
      },
    ];

    const filtered = filterMatchingCrmOrdersForCompany(orders, 'ILREP S.R.L.');
    assert.deepEqual(
      filtered.map((o) => o.id),
      ['ORD-ILREP-2', 'ORD-ILREP-1']
    );

    const noMatches = filterMatchingCrmOrdersForCompany(orders, 'Empresa Sin Fichas S.A.');
    assert.deepEqual(noMatches, []);

    const emptyName = filterMatchingCrmOrdersForCompany(orders, '');
    assert.deepEqual(emptyName, []);
  });
});


