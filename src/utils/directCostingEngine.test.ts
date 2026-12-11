import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDirectCostAllocation,
  collectEffectiveCostEntries,
  computeDirectAllocationMath,
  computeRealProfitabilityReport,
  matchSalesToPriceItems,
  resolveAdditiveProductDirectCosts,
  validateDirectAllocationInput,
} from './directCostingEngine';
import {
  CRMExpense,
  ExpenseInvoiceRecord,
  PriceListItem,
  SalesBatchRecord,
} from '../types';

const makePriceItem = (overrides: Partial<PriceListItem>): PriceListItem => ({
  id: 'item-1',
  code: 'PAMP-001',
  name: 'Pantalón Cargo Pampero',
  sector: 'PAMPERO',
  sectorCode: 1,
  supplierName: 'Pampero Oficial',
  costo: 20000,
  publico: 42000,
  lista: 45000,
  lista1: 48600,
  empresa: 38000,
  empSinIva: 31400,
  mayorSinIva: 29000,
  useAutoFormula: true,
  updatedAt: '2026-12-01T10:00:00Z',
  ...overrides,
});

test('computeDirectAllocationMath calcula distribución por unidad con y sin descuento de 21% IVA', () => {
  const sinDescuento = computeDirectAllocationMath({
    amount: 100000,
    excludeVat21: false,
    totalUnits: 80,
  });
  assert.equal(sinDescuento.computableAmount, 100000);
  assert.equal(sinDescuento.vatDiscountedAmount, 0);
  assert.equal(sinDescuento.unitCost, 1250);

  const conDescuentoIva = computeDirectAllocationMath({
    amount: 121000,
    excludeVat21: true,
    totalUnits: 80,
  });
  assert.equal(conDescuentoIva.computableAmount, 100000);
  assert.equal(conDescuentoIva.vatDiscountedAmount, 21000);
  assert.equal(conDescuentoIva.unitCost, 1250);
});

test('resolveAdditiveProductDirectCosts acumula capas (Proveedor + Producto puntual + Rubro) sin pisarse', () => {
  const itemA = makePriceItem({
    id: 'item-a',
    code: 'PAMP-001',
    name: 'Camisa Trabajo',
    sector: 'PAMPERO',
    supplierName: 'Pampero Oficial',
    costo: 20000,
  });
  const itemB = makePriceItem({
    id: 'item-b',
    code: 'CALZ-002',
    name: 'Botín Seguridad',
    sector: 'OMBU',
    supplierName: 'Ombú SA',
    costo: 35000,
  });

  const expFleteProveedor: CRMExpense = {
    id: 'exp-1',
    date: '2026-12-05',
    branch: 'Maipú',
    type: 'Variable',
    costNature: 'directo',
    category: 'Fletes y Logística',
    amount: 121000, // Con descuento 21% IVA => $100.000 / 100 u = $1.000/u
    detail: 'Flete Transporte Andino',
    directAllocation: buildDirectCostAllocation({
      amount: 121000,
      scope: 'supplier',
      transportOrConcept: 'Transporte Andino',
      supplierName: 'Pampero Oficial',
      totalUnits: 100,
      excludeVat21: true,
    }),
  };

  const expBordadoProducto: CRMExpense = {
    id: 'exp-2',
    date: '2026-12-06',
    branch: 'Maipú',
    type: 'Variable',
    costNature: 'directo',
    category: 'Otros Gastos',
    amount: 16000, // Sin IVA => $16.000 / 20 u = $800/u solo para itemA
    detail: 'Bordado pecho logo',
    directAllocation: buildDirectCostAllocation({
      amount: 16000,
      scope: 'products',
      transportOrConcept: 'Bordado',
      products: [{ priceItemId: 'item-a', code: 'PAMP-001', name: 'Camisa Trabajo', units: 20 }],
      totalUnits: 20,
      excludeVat21: false,
    }),
  };

  const expEmbalajeRubro: CRMExpense = {
    id: 'exp-3',
    date: '2026-12-07',
    branch: 'Maipú',
    type: 'Variable',
    costNature: 'directo',
    category: 'Embalaje por prenda',
    amount: 20000, // $20.000 / 100 u = $200/u para rubro PAMPERO
    detail: 'Bolsas y cajas',
    directAllocation: buildDirectCostAllocation({
      amount: 20000,
      scope: 'sector',
      transportOrConcept: 'Embalaje',
      sector: 'PAMPERO',
      totalUnits: 100,
      excludeVat21: false,
    }),
  };

  const { directEntries } = collectEffectiveCostEntries(
    [expFleteProveedor, expBordadoProducto, expEmbalajeRubro],
    [],
    { periodFilter: '2026-12', branchFilter: 'todas', todayIso: '2026-12-11' }
  );

  const resolved = resolveAdditiveProductDirectCosts([itemA, itemB], directEntries, 'weighted_avg');

  // itemA recibe Proveedor ($1000) + Producto ($800) + Rubro ($200) = $2000/u
  assert.equal(resolved['item-a'].layerTotals.supplier, 1000);
  assert.equal(resolved['item-a'].layerTotals.products, 800);
  assert.equal(resolved['item-a'].layerTotals.sector, 200);
  assert.equal(resolved['item-a'].totalDirectUnitCost, 2000);
  assert.equal(resolved['item-a'].breakdown.length, 3);

  // itemB no coincide con ningún costo directo
  assert.equal(resolved['item-b'].totalDirectUnitCost, 0);
});

test('múltiples envíos del mismo transporte soportan promedio ponderado vs último envío', () => {
  const item = makePriceItem({ id: 'item-1', supplierName: 'Pampero Oficial' });

  const env1: CRMExpense = {
    id: 'e-1',
    date: '2026-12-01',
    branch: 'Maipú',
    type: 'Variable',
    costNature: 'directo',
    category: 'Fletes y Logística',
    amount: 100000, // 100u => $1.000/u
    detail: 'Envío 1',
    directAllocation: buildDirectCostAllocation({
      amount: 100000,
      scope: 'supplier',
      transportOrConcept: 'Vía Cargo',
      supplierName: 'Pampero Oficial',
      totalUnits: 100,
    }),
  };

  const env2: CRMExpense = {
    id: 'e-2',
    date: '2026-12-10',
    branch: 'Maipú',
    type: 'Variable',
    costNature: 'directo',
    category: 'Fletes y Logística',
    amount: 40000, // 20u => $2.000/u
    detail: 'Envío 2',
    directAllocation: buildDirectCostAllocation({
      amount: 40000,
      scope: 'supplier',
      transportOrConcept: 'Vía Cargo',
      supplierName: 'Pampero Oficial',
      totalUnits: 20,
    }),
  };

  const { directEntries } = collectEffectiveCostEntries([env1, env2], [], {
    periodFilter: '2026-12',
    branchFilter: 'todas',
    todayIso: '2026-12-11',
  });

  // Ponderado: (1000*100 + 2000*20) / 120 = 140000 / 120 = 1166.67
  const weighted = resolveAdditiveProductDirectCosts([item], directEntries, 'weighted_avg');
  assert.equal(weighted['item-1'].totalDirectUnitCost, 1166.67);

  // Último envío: 2026-12-10 => $2.000/u
  const latest = resolveAdditiveProductDirectCosts([item], directEntries, 'latest');
  assert.equal(latest['item-1'].totalDirectUnitCost, 2000);
});

test('collectEffectiveCostEntries evita doble conteo de facturas vinculadas y excluye anuladas', () => {
  const syncedExpense: CRMExpense = {
    id: 'exp-inv-inv-1',
    date: '2026-12-08',
    branch: 'Maipú',
    type: 'Variable',
    costNature: 'directo',
    category: 'Fletes y Logística',
    amount: 50000,
    detail: 'Factura A #0001 · Transporte Andino',
    directAllocation: buildDirectCostAllocation({
      amount: 50000,
      scope: 'supplier',
      transportOrConcept: 'Transporte Andino',
      supplierName: 'Pampero Oficial',
      totalUnits: 50,
    }),
  };

  const linkedInvoice: ExpenseInvoiceRecord = {
    id: 'inv-1',
    invoiceType: 'Factura A',
    invoiceNumber: '0001',
    supplierOrEntity: 'Transporte Andino',
    category: 'Fletes y Logística',
    costType: 'Variable',
    costNature: 'directo',
    directAllocation: syncedExpense.directAllocation,
    branch: 'Maipú',
    issueDate: '2026-12-08',
    dueDate: '2026-12-18',
    amount: 50000,
    status: 'pagada',
    linkedExpenseId: 'exp-inv-inv-1',
    createdAt: '2026-12-08T10:00:00Z',
    updatedAt: '2026-12-08T10:00:00Z',
  };

  const pendingUnlinkedInvoice: ExpenseInvoiceRecord = {
    id: 'inv-2',
    invoiceType: 'Factura A',
    invoiceNumber: '0002',
    supplierOrEntity: 'Inmobiliaria',
    category: 'Alquiler y expensas',
    costType: 'Fijo',
    costNature: 'indirecto',
    branch: 'Maipú',
    issueDate: '2026-12-05',
    dueDate: '2026-12-15',
    amount: 300000,
    status: 'pendiente',
    createdAt: '2026-12-05T10:00:00Z',
    updatedAt: '2026-12-05T10:00:00Z',
  };

  const annulledInvoice: ExpenseInvoiceRecord = {
    ...pendingUnlinkedInvoice,
    id: 'inv-3',
    invoiceNumber: '0003',
    amount: 999999,
    status: 'anulada',
  };

  const res = collectEffectiveCostEntries(
    [syncedExpense],
    [linkedInvoice, pendingUnlinkedInvoice, annulledInvoice],
    { periodFilter: '2026-12', branchFilter: 'todas', todayIso: '2026-12-11' }
  );

  assert.equal(res.directEntries.length, 1);
  assert.equal(res.indirectEntries.length, 1);
  assert.equal(res.indirectEntries[0].rawAmount, 300000);
  assert.equal(res.ignoredLinkedInvoicesCount, 1);
  assert.equal(res.ignoredAnnulledInvoicesCount, 1);
});

test('matchSalesToPriceItems cruza por código/nombre y aísla ventas sin vincular + devoluciones sin romper márgenes', () => {
  const item1 = makePriceItem({ id: 'i1', code: '811147008', name: 'Musculosa Alumine', costo: 15000 });
  const item2 = makePriceItem({ id: 'i2', code: '842106015', name: 'Pañuelo Bianca', costo: 8000 });

  const batch: SalesBatchRecord = {
    id: 'b-1',
    source: 'publico',
    branch: 'Pampero Maipú',
    dateIso: '2026-12-09',
    createdAt: '2026-12-09T12:00:00Z',
    updatedAt: '2026-12-09T12:00:00Z',
    rows: [
      {
        id: 'r1',
        batchId: 'b-1',
        dateIso: '2026-12-09',
        fecha: '9/12/2026',
        local: 'Pampero Maipú',
        vendedor: 'General',
        factura: 'F1',
        tipoCliente: 'Salón',
        cliente: 'CF',
        codigo: '811147008',
        detalle: 'MUSCULOSA ALUMINE',
        cantidad: 2,
        precioUnitario: 35000,
        efectivo: 70000,
        debito: 0,
        credito: 0,
        mercadoPago: 0,
        modo: 0,
        cuentaCorriente: 0,
        cheque: 0,
        tipoEmpresa: '',
        fechaPago: '9/12/2026',
        mesAnioPago: '2026-12',
        mesAnio: 'diciembre 2026',
        dia: '3-Miércoles',
        total: 70000,
        hora: '10:00:00',
        horaGraf: '10',
      },
      {
        id: 'r2',
        batchId: 'b-1',
        dateIso: '2026-12-09',
        fecha: '9/12/2026',
        local: 'Pampero Maipú',
        vendedor: 'General',
        factura: 'F2',
        tipoCliente: 'Salón',
        cliente: 'CF',
        codigo: '',
        detalle: 'PAÑUELO BIANCA',
        cantidad: 1,
        precioUnitario: 18000,
        efectivo: 18000,
        debito: 0,
        credito: 0,
        mercadoPago: 0,
        modo: 0,
        cuentaCorriente: 0,
        cheque: 0,
        tipoEmpresa: '',
        fechaPago: '9/12/2026',
        mesAnioPago: '2026-12',
        mesAnio: 'diciembre 2026',
        dia: '3-Miércoles',
        total: 18000,
        hora: '11:00:00',
        horaGraf: '11',
      },
      {
        id: 'r3',
        batchId: 'b-1',
        dateIso: '2026-12-09',
        fecha: '9/12/2026',
        local: 'Pampero Maipú',
        vendedor: 'General',
        factura: 'F3',
        tipoCliente: 'Salón',
        cliente: 'CF',
        codigo: 'EXT-999',
        detalle: 'ARTICULO FUERA DE LISTA',
        cantidad: 3,
        precioUnitario: 10000,
        efectivo: 30000,
        debito: 0,
        credito: 0,
        mercadoPago: 0,
        modo: 0,
        cuentaCorriente: 0,
        cheque: 0,
        tipoEmpresa: '',
        fechaPago: '9/12/2026',
        mesAnioPago: '2026-12',
        mesAnio: 'diciembre 2026',
        dia: '3-Miércoles',
        total: 30000,
        hora: '12:00:00',
        horaGraf: '12',
      },
      {
        id: 'r4',
        batchId: 'b-1',
        dateIso: '2026-12-09',
        fecha: '9/12/2026',
        local: 'Pampero Maipú',
        vendedor: 'General',
        factura: 'F4',
        tipoCliente: 'Salón',
        cliente: 'CF',
        codigo: 'DEV',
        detalle: 'DEVOLUCIÓN / SALDO A FAVOR',
        cantidad: 1,
        precioUnitario: 22000,
        efectivo: 0,
        debito: 0,
        credito: 22000,
        mercadoPago: 0,
        modo: 0,
        cuentaCorriente: 0,
        cheque: 0,
        tipoEmpresa: '',
        fechaPago: '9/12/2026',
        mesAnioPago: '2026-12',
        mesAnio: 'diciembre 2026',
        dia: '3-Miércoles',
        total: 22000,
        hora: '12:30:00',
        horaGraf: '12',
      },
    ],
  };

  const matched = matchSalesToPriceItems([batch], [item1, item2], {
    periodFilter: '2026-12',
    branchFilter: 'todas',
    todayIso: '2026-12-11',
  });

  assert.equal(matched.linkedRowCount, 2);
  assert.equal(matched.linkedUnits, 3);
  assert.equal(matched.linkedRevenue, 88000);
  assert.equal(matched.matchedByItemId['i1'].soldUnits, 2);
  assert.equal(matched.matchedByItemId['i2'].soldUnits, 1);

  assert.equal(matched.unlinkedSales.rowCount, 2);
  assert.equal(matched.unlinkedSales.totalRevenue, 52000);
  assert.equal(matched.unlinkedSales.rows.some((r) => r.isReturnOrAdjustment && r.codigo === 'DEV'), true);
});

test('computeRealProfitabilityReport mantiene Margen Bruto Real y Gastos Indirectos estrictamente separados', () => {
  const item = makePriceItem({
    id: 'i1',
    code: 'PAMP-001',
    name: 'Pantalón Cargo',
    supplierName: 'Pampero Oficial',
    costo: 20000,
    lista: 45000,
  });

  const directExp: CRMExpense = {
    id: 'd1',
    date: '2026-12-05',
    branch: 'Maipú',
    type: 'Variable',
    costNature: 'directo',
    category: 'Fletes y Logística',
    amount: 20000, // 10u => $2.000/u
    detail: 'Flete Andino',
    directAllocation: buildDirectCostAllocation({
      amount: 20000,
      scope: 'supplier',
      transportOrConcept: 'Transporte Andino',
      supplierName: 'Pampero Oficial',
      totalUnits: 10,
    }),
  };

  const indirectExp: CRMExpense = {
    id: 'in1',
    date: '2026-12-01',
    branch: 'Maipú',
    type: 'Fijo',
    costNature: 'indirecto',
    category: 'Alquiler y expensas',
    amount: 100000,
    detail: 'Alquiler local Maipú',
  };

  const salesBatch: SalesBatchRecord = {
    id: 'sb1',
    source: 'publico',
    branch: 'Pampero Maipú',
    dateIso: '2026-12-08',
    createdAt: '2026-12-08T10:00:00Z',
    updatedAt: '2026-12-08T10:00:00Z',
    rows: [
      {
        id: 'sr1',
        batchId: 'sb1',
        dateIso: '2026-12-08',
        fecha: '8/12/2026',
        local: 'Pampero Maipú',
        vendedor: 'General',
        factura: 'F100',
        tipoCliente: 'Salón',
        cliente: 'CF',
        codigo: 'PAMP-001',
        detalle: 'Pantalón Cargo',
        cantidad: 10,
        precioUnitario: 40000,
        efectivo: 400000,
        debito: 0,
        credito: 0,
        mercadoPago: 0,
        modo: 0,
        cuentaCorriente: 0,
        cheque: 0,
        tipoEmpresa: '',
        fechaPago: '8/12/2026',
        mesAnioPago: '2026-12',
        mesAnio: 'diciembre 2026',
        dia: '2-Martes',
        total: 400000,
        hora: '15:00:00',
        horaGraf: '15',
      },
    ],
  };

  const report = computeRealProfitabilityReport({
    priceItems: [item],
    expenses: [directExp, indirectExp],
    invoices: [],
    salesBatches: [salesBatch],
    periodFilter: '2026-12',
    branchFilter: 'todas',
    aggregationMode: 'weighted_avg',
    referencePriceColumn: 'lista',
    todayIso: '2026-12-11',
  });

  // Costo unitario real = $20.000 base + $2.000 directo = $22.000 (SIN alquiler prorrateado!)
  assert.equal(report.productRows[0].realUnitCost, 22000);
  // Ventas $400.000 - Costo base $200.000 - Costo directo $20.000 = Margen Bruto Real $180.000 (45%)
  assert.equal(report.incomeStatement.linkedSalesRevenue, 400000);
  assert.equal(report.incomeStatement.linkedBaseCost, 200000);
  assert.equal(report.incomeStatement.linkedDirectCost, 20000);
  assert.equal(report.incomeStatement.linkedGrossProfit, 180000);
  assert.equal(report.incomeStatement.linkedGrossMarginPct, 45);
  // Gastos indirectos separados = $100.000 => Ganancia Neta Real = $80.000 y cobertura = 180%
  assert.equal(report.incomeStatement.indirectTotal, 100000);
  assert.equal(report.incomeStatement.netOperatingProfit, 80000);
  assert.equal(report.incomeStatement.indirectCoveragePct, 180);
});

test('validateDirectAllocationInput bloquea imputaciones directas sin destino o sin unidades válidas', () => {
  assert.equal(
    validateDirectAllocationInput({
      costNature: 'indirecto',
      amount: 50000,
      scope: 'supplier',
      totalUnits: 0,
    }).ok,
    true
  );

  assert.equal(
    validateDirectAllocationInput({
      costNature: 'directo',
      amount: 50000,
      scope: 'supplier',
      supplierName: '',
      totalUnits: 10,
    }).ok,
    false
  );

  assert.equal(
    validateDirectAllocationInput({
      costNature: 'directo',
      amount: 50000,
      scope: 'products',
      products: [],
      totalUnits: 0,
    }).ok,
    false
  );

  assert.equal(
    validateDirectAllocationInput({
      costNature: 'directo',
      amount: 50000,
      scope: 'sector',
      sector: 'PAMPERO',
      totalUnits: 25,
    }).ok,
    true
  );
});
