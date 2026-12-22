import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applySupplierProfileDefaults,
  buildFreightAllocationFromPurchaseInvoice,
  findDuplicateInvoice,
  findSupplierCostProfile,
  matchScannedItemsToPriceList,
  parseNonMerchandiseInvoiceRows,
} from './supplierCostProfiles';
import {
  collectEffectiveCostEntries,
  resolveAdditiveProductDirectCosts,
} from './directCostingEngine';
import type { ExpenseInvoiceRecord, PriceListItem, SupplierCostProfile } from '../types';

const SAMPLE_PROFILES: SupplierCostProfile[] = [
  {
    id: 'sup-prof-transporte-andino',
    supplierName: 'Transporte Andino S.R.L.',
    cuit: '30-71122334-9',
    defaultInvoiceRole: 'transporte_flete',
    defaultInvoiceType: 'Factura A',
    defaultCategory: 'Logística / Fletes',
    defaultCostType: 'Variable',
    defaultCostNature: 'directo',
    defaultBranch: 'Maipú',
    defaultPaymentTermDays: 15,
    defaultPaymentMethod: 'Transferencia',
    defaultAccountCode: '5.1.02',
    defaultExcludeVat21: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'sup-prof-edemsa',
    supplierName: 'EDEMSA',
    cuit: '30-69725408-5',
    defaultInvoiceRole: 'gasto_servicio',
    defaultInvoiceType: 'Servicio / Impuesto',
    defaultCategory: 'Servicios (Luz / Agua / Gas / Internet)',
    defaultCostType: 'Fijo',
    defaultCostNature: 'indirecto',
    defaultBranch: 'Ciudad',
    defaultPaymentTermDays: 20,
    defaultPaymentMethod: 'Transferencia',
    defaultAccountCode: '5.2.02',
    defaultExcludeVat21: false,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

describe('supplierCostProfiles & freight-to-purchase linking', () => {
  it('encuentra perfil de proveedor por CUIT o nombre normalizado y calcula vencimiento automático', () => {
    const byCuit = findSupplierCostProfile(SAMPLE_PROFILES, 'Otro Nombre', '30711223349');
    assert.ok(byCuit);
    assert.equal(byCuit.supplierName, 'Transporte Andino S.R.L.');

    const defaults = applySupplierProfileDefaults(byCuit, '2026-12-01');
    assert.equal(defaults.invoiceRole, 'transporte_flete');
    assert.equal(defaults.category, 'Logística / Fletes');
    assert.equal(defaults.costNature, 'directo');
    assert.equal(defaults.dueDate, '2026-12-16');
    assert.equal(defaults.accountCode, '5.1.02');
    assert.equal(defaults.excludeVat21, true);
  });

  it('prorratea el flete EXCLUSIVAMENTE sobre los productos de la factura de compra relacionada y deja $0 en el resto', () => {
    const priceItems: PriceListItem[] = [
      {
        id: 'item-bombacha',
        code: 'PAMP-001',
        name: 'Bombacha de Campo Clásica',
        supplierName: 'Pampero S.A.',
        sector: 'rural',
        costo: 20000,
        lista: 45000,
        publico: 42000,
        empSinIva: 36000,
        updatedAt: '2026-12-01',
      } as unknown as PriceListItem,
      {
        id: 'item-camisa',
        code: 'PAMP-002',
        name: 'Camisa Trabajo Grafa',
        supplierName: 'Pampero S.A.',
        sector: 'trabajo',
        costo: 15000,
        lista: 35000,
        publico: 32000,
        empSinIva: 28000,
        updatedAt: '2026-12-01',
      } as unknown as PriceListItem,
      {
        id: 'item-bota-no-incluida',
        code: 'PAMP-999',
        name: 'Bota de Goma NO incluida en esta factura',
        supplierName: 'Pampero S.A.',
        sector: 'calzado',
        costo: 30000,
        lista: 65000,
        publico: 60000,
        empSinIva: 52000,
        updatedAt: '2026-12-01',
      } as unknown as PriceListItem,
    ];

    const purchaseInvoice: ExpenseInvoiceRecord = {
      id: 'inv-compra-1',
      invoiceType: 'Factura A',
      invoiceNumber: '0001-00005500',
      invoiceRole: 'compra_mercaderia',
      supplierOrEntity: 'Pampero S.A.',
      category: 'Mercadería / Proveedores',
      costType: 'Variable',
      costNature: 'indirecto',
      branch: 'Maipú',
      issueDate: '2026-12-10',
      dueDate: '2026-12-30',
      amount: 1200000,
      status: 'pendiente',
      purchasedItems: [
        { priceItemId: 'item-bombacha', code: 'PAMP-001', name: 'Bombacha de Campo Clásica', units: 60 },
        { priceItemId: 'item-camisa', code: 'PAMP-002', name: 'Camisa Trabajo Grafa', units: 40 },
      ],
      createdAt: '2026-12-10T10:00:00Z',
      updatedAt: '2026-12-10T10:00:00Z',
    };

    // Flete por $121.000 con IVA 21% -> neto computable = $100.000 dividido 100 unidades (60 + 40) = $1.000/u
    const freightLink = buildFreightAllocationFromPurchaseInvoice({
      freightAmount: 121000,
      freightSupplierOrConcept: 'Transporte Andino',
      purchaseInvoice,
      excludeVat21: true,
    });

    assert.equal(freightLink.ok, true);
    assert.ok(freightLink.allocation);
    assert.equal(freightLink.allocation.scope, 'products');
    assert.equal(freightLink.allocation.totalUnits, 100);
    assert.equal(freightLink.allocation.computableAmount, 100000);
    assert.equal(freightLink.allocation.unitCost, 1000);

    const freightInvoice: ExpenseInvoiceRecord = {
      id: 'inv-flete-1',
      invoiceType: 'Factura A',
      invoiceNumber: '0003-00001234',
      invoiceRole: 'transporte_flete',
      supplierOrEntity: 'Transporte Andino',
      category: 'Logística / Fletes',
      costType: 'Variable',
      costNature: 'directo',
      linkedPurchaseInvoiceId: purchaseInvoice.id,
      linkedPurchaseInvoiceLabel: freightLink.label,
      directAllocation: freightLink.allocation,
      branch: 'Maipú',
      issueDate: '2026-12-12',
      dueDate: '2026-12-27',
      amount: 121000,
      status: 'pendiente',
      createdAt: '2026-12-12T10:00:00Z',
      updatedAt: '2026-12-12T10:00:00Z',
    };

    const collected = collectEffectiveCostEntries([], [purchaseInvoice, freightInvoice], {
      periodFilter: 'all',
      branchFilter: 'todas',
    });
    const resolved = resolveAdditiveProductDirectCosts(priceItems, collected.directEntries, 'weighted_avg');

    assert.equal(resolved['item-bombacha'].totalDirectUnitCost, 1000);
    assert.equal(resolved['item-camisa'].totalDirectUnitCost, 1000);
    // El producto que NO venía en esa factura de compra tiene $0 de costo de flete
    assert.equal(resolved['item-bota-no-incluida'].totalDirectUnitCost, 0);
    assert.match(resolved['item-bombacha'].breakdown[0].targetLabel, /Flete de Factura A #0001-00005500/);
  });

  it('parsea Excel masivo de facturas no-mercadería aplicando perfiles de proveedor automáticamente', () => {
    const rows = parseNonMerchandiseInvoiceRows(
      [
        {
          'Proveedor / Entidad': 'EDEMSA',
          'Nro Comprobante': '0001-998877',
          'Fecha Emision (YYYY-MM-DD)': '05/12/2026',
          'Monto Total': '$ 185.450,50',
        },
        {
          'Proveedor / Entidad': 'Inmobiliaria Sur',
          'Tipo Comprobante': 'Factura C',
          'Nro Comprobante': '0002-000044',
          'Fecha Emision (YYYY-MM-DD)': '2026-12-01',
          'Fecha Vencimiento (YYYY-MM-DD)': '2026-12-10',
          'Monto Total': 600000,
          Sucursal: 'Luján',
          'Rubro / Categoria': 'Alquiler y expensas',
          'Estado (pendiente/pagada)': 'pagada',
        },
      ],
      SAMPLE_PROFILES,
      { todayIso: '2026-12-15', defaultBranch: 'Maipú' }
    );

    assert.equal(rows.length, 2);
    assert.equal(rows[0].profileApplied, true);
    assert.equal(rows[0].issueDate, '2026-12-05');
    assert.equal(rows[0].dueDate, '2026-12-25'); // +20 días del perfil EDEMSA
    assert.equal(rows[0].branch, 'Ciudad');
    assert.equal(rows[0].amount, 185450.5);
    assert.equal(rows[0].accountCode, '5.2.02');
    assert.equal(rows[0].error, undefined);

    assert.equal(rows[1].profileApplied, false);
    assert.equal(rows[1].status, 'pagada');
    assert.equal(rows[1].accountCode, '5.2.01');
  });

  it('empareja ítems escaneados por IA contra el catálogo de lista de precios', () => {
    const items: PriceListItem[] = [
      { id: 'p1', code: 'BOMB-100', name: 'Bombacha Campo Azul', sector: 'rural' } as PriceListItem,
    ];
    const matched = matchScannedItemsToPriceList(
      [
        { code: 'bomb 100', description: 'Bombacha', quantity: 25, unitPrice: 18000 },
        { code: 'EXT-99', description: 'Faja Gaucha', quantity: 10, unitPrice: 5000 },
      ],
      items
    );
    assert.equal(matched.length, 2);
    assert.equal(matched[0].priceItemId, 'p1');
    assert.equal(matched[0].units, 25);
    assert.equal(matched[1].code, 'EXT-99');
  });

  it('detecta facturas duplicadas por CUIT/proveedor + tipo + número e ignora anuladas', () => {
    const existing: ExpenseInvoiceRecord[] = [
      {
        id: 'inv-1',
        invoiceType: 'Factura A',
        invoiceNumber: '0001-00001234',
        supplierOrEntity: 'EDEMSA',
        cuit: '30-69725408-5',
        category: 'Servicios (Luz / Agua / Gas / Internet)',
        costType: 'Fijo',
        branch: 'Ciudad',
        issueDate: '2026-12-01',
        dueDate: '2026-12-20',
        amount: 150000,
        status: 'pendiente',
        createdAt: '2026-12-01T10:00:00Z',
        updatedAt: '2026-12-01T10:00:00Z',
      },
      {
        id: 'inv-void',
        invoiceType: 'Factura A',
        invoiceNumber: '0001-00009999',
        supplierOrEntity: 'EDEMSA',
        cuit: '30-69725408-5',
        category: 'Servicios (Luz / Agua / Gas / Internet)',
        costType: 'Fijo',
        branch: 'Ciudad',
        issueDate: '2026-12-01',
        dueDate: '2026-12-20',
        amount: 150000,
        status: 'anulada',
        createdAt: '2026-12-01T10:00:00Z',
        updatedAt: '2026-12-01T10:00:00Z',
      },
    ];

    const dup = findDuplicateInvoice(existing, {
      cuit: '30697254085',
      supplierOrEntity: 'Edemsa S.A.',
      invoiceType: 'Factura A',
      invoiceNumber: '0001 00001234',
    });
    assert.ok(dup);
    assert.equal(dup.id, 'inv-1');

    // Al editar la misma factura (excludeId) no debe marcar duplicado
    const selfEdit = findDuplicateInvoice(existing, {
      cuit: '30697254085',
      supplierOrEntity: 'EDEMSA',
      invoiceType: 'Factura A',
      invoiceNumber: '0001-00001234',
      excludeId: 'inv-1',
    });
    assert.equal(selfEdit, undefined);

    // Anulada no cuenta como duplicada
    const voidCheck = findDuplicateInvoice(existing, {
      cuit: '30697254085',
      supplierOrEntity: 'EDEMSA',
      invoiceType: 'Factura A',
      invoiceNumber: '0001-00009999',
    });
    assert.equal(voidCheck, undefined);

    // En carga masiva Excel marca duplicadas contra existentes y contra filas repetidas del mismo archivo
    const parsed = parseNonMerchandiseInvoiceRows(
      [
        {
          'Proveedor / Entidad': 'EDEMSA',
          'Tipo Comprobante': 'Factura A',
          'Nro Comprobante': '0001-00001234',
          'Fecha Emision (YYYY-MM-DD)': '2026-12-05',
          'Monto Total': 150000,
        },
        {
          'Proveedor / Entidad': 'Aguas Mendocinas',
          'Tipo Comprobante': 'Servicio / Impuesto',
          'Nro Comprobante': '2026-12',
          'Fecha Emision (YYYY-MM-DD)': '2026-12-05',
          'Monto Total': 45000,
        },
        {
          'Proveedor / Entidad': 'Aguas Mendocinas',
          'Tipo Comprobante': 'Servicio / Impuesto',
          'Nro Comprobante': '2026-12',
          'Fecha Emision (YYYY-MM-DD)': '2026-12-05',
          'Monto Total': 45000,
        },
      ],
      SAMPLE_PROFILES,
      { todayIso: '2026-12-15', defaultBranch: 'Maipú', existingInvoices: existing }
    );
    assert.equal(parsed[0].isDuplicate, true);
    assert.equal(parsed[1].isDuplicate, false);
    assert.equal(parsed[2].isDuplicate, true);
  });
});

