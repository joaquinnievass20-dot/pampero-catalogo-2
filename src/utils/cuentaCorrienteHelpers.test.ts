import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRMOrder,
  SalesBatchRecord,
  SalesCuentaCorrienteRecord,
  SalesGeneralRow,
  SalesHistorialCobroRecord,
} from '../types';
import {
  getVoidedComprobanteSet,
  isVoidedHistoryRecord,
  planVoidCuentaCorrienteInvoice,
} from './cuentaCorrienteHelpers';

const makeRow = (id: string, batchId: string, factura: string, total: number): SalesGeneralRow => ({
  id,
  batchId,
  dateIso: '2026-12-10',
  fecha: '10/12/2026',
  local: 'Pampero Maipú',
  vendedor: 'General',
  factura,
  tipoCliente: 'Empresa',
  cliente: 'BODEGA TEST SA',
  codigo: '111',
  detalle: 'BOMBACHA DE CAMPO',
  cantidad: 2,
  precioUnitario: total / 2,
  efectivo: 0,
  debito: 0,
  credito: 0,
  mercadoPago: 0,
  modo: 0,
  cuentaCorriente: total,
  cheque: 0,
  tipoEmpresa: 'EMPRESA NUEVA',
  fechaPago: '-',
  mesAnioPago: '-',
  hora: '10:00',
  horaGraf: '10',
  mesAnio: 'diciembre 2026',
  dia: '4-Jueves',
  total,
});

test('planVoidCuentaCorrienteInvoice removes matching Base_General rows, deletes empty batches, keeps sibling rows, and updates linked CRM order', () => {
  const ccRow: SalesCuentaCorrienteRecord = {
    id: 'cc-1',
    cuit: '30-71111111-9',
    cliente: 'BODEGA TEST SA',
    fechaFactura: '10/12/2026',
    fechaFacturaIso: '2026-12-10',
    comprobante: 'FCV A 0001-00001234',
    origen: 'Empresa',
    montoDeuda: 150000,
    linkedCrmOrderId: 'crm-1',
    createdAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-10T10:00:00.000Z',
  };

  const batches: SalesBatchRecord[] = [
    {
      id: 'batch-mixed',
      source: 'empresas',
      branch: 'Pampero Maipú',
      dateIso: '2026-12-10',
      rows: [
        makeRow('r1', 'batch-mixed', 'FCV A 0001-00001234', 100000),
        makeRow('r2', 'batch-mixed', 'FCV A 0001-00009999', 80000),
      ],
      createdBy: 'Lucas',
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    },
    {
      id: 'batch-only-voided',
      source: 'empresas',
      branch: 'Pampero Maipú',
      dateIso: '2026-12-10',
      rows: [makeRow('r3', 'batch-only-voided', 'fcv a 0001-00001234', 50000)],
      createdBy: 'Lucas',
      createdAt: '2026-12-10T11:00:00.000Z',
      updatedAt: '2026-12-10T11:00:00.000Z',
    },
  ];

  const crmOrders: CRMOrder[] = [
    {
      id: 'crm-1',
      orderNumber: 'P-1',
      clientName: 'BODEGA TEST SA',
      date: '2026-12-10',
      status: 'facturado',
      branch: 'Pampero Maipú',
      totalInvoiced: 200000,
      linkedSalesInvoices: [
        { comprobante: 'FCV A 0001-00001234', montoTotal: 150000, montoPagado: 0, fecha: '10/12/2026' },
        { comprobante: 'FCV A 0001-00009999', montoTotal: 50000, montoPagado: 50000, fecha: '10/12/2026' },
      ],
      items: [],
    } as unknown as CRMOrder,
  ];

  const plan = planVoidCuentaCorrienteInvoice({
    ccRow,
    batches,
    crmOrders,
    actorName: 'Joaquín Nievas',
    reason: 'Rechazada por el cliente',
    now: new Date('2026-12-11T15:00:00.000Z'),
  });

  assert.equal(plan.removedBaseGeneralRows, 2);
  assert.equal(plan.batchesToUpdate.length, 1);
  assert.equal(plan.batchesToUpdate[0].id, 'batch-mixed');
  assert.equal(plan.batchesToUpdate[0].rows.length, 1);
  assert.equal(plan.batchesToUpdate[0].rows[0].id, 'r2');

  assert.deepEqual(plan.batchIdsToDelete, ['batch-only-voided']);

  assert.equal(plan.historyRecord.recordType, 'anulada');
  assert.equal(plan.historyRecord.medioPago, 'ANULADA');
  assert.equal(plan.historyRecord.settledBy, 'Joaquín Nievas');
  assert.ok(plan.historyRecord.observaciones?.includes('Rechazada por el cliente'));
  assert.equal(isVoidedHistoryRecord(plan.historyRecord), true);

  assert.equal(plan.updatedCrmOrders.length, 1);
  assert.equal(plan.updatedCrmOrders[0].totalInvoiced, 50000);
  assert.equal(plan.updatedCrmOrders[0].linkedSalesInvoices?.length, 1);
});

test('getVoidedComprobanteSet identifies voided invoices and ignores normal settled payments', () => {
  const history: SalesHistorialCobroRecord[] = [
    {
      id: 'h1',
      cuit: '-',
      cliente: 'A',
      fechaFactura: '10/12/2026',
      comprobante: 'FCV A 0001-000001',
      origen: 'Empresa',
      monto: 10000,
      fechaPago: '11/12/2026',
      fechaPagoIso: '2026-12-11',
      medioPago: 'TRANSFERENCIA',
      settledAt: '2026-12-11T12:00:00.000Z',
    },
    {
      id: 'h2',
      cuit: '-',
      cliente: 'B',
      fechaFactura: '10/12/2026',
      comprobante: 'fcv a 0001-000002',
      origen: 'Empresa',
      monto: 20000,
      fechaPago: '11/12/2026',
      fechaPagoIso: '2026-12-11',
      medioPago: 'ANULADA',
      recordType: 'anulada',
      settledAt: '2026-12-11T12:00:00.000Z',
    },
  ];

  const set = getVoidedComprobanteSet(history);
  assert.equal(set.has('FCV A 0001-000001'), false);
  assert.equal(set.has('FCV A 0001-000002'), true);
});

test('planSettleCuentaCorrientePayments routes MERCADO PAGO, MP, and TRANSFERENCIA to mercadoPago (never credito) and guards invalid methods', async () => {
  const { classifySalesPaymentBucket } = await import('./salesHelpers');
  const { planSettleCuentaCorrientePayments } = await import('./cuentaCorrienteHelpers');

  assert.equal(classifySalesPaymentBucket('MERCADO PAGO'), 'mercadoPago');
  assert.equal(classifySalesPaymentBucket('MP'), 'mercadoPago');
  assert.equal(classifySalesPaymentBucket('TRANSFERENCIA'), 'mercadoPago');
  assert.equal(classifySalesPaymentBucket('VALOR MERCADO PAGO'), 'mercadoPago');
  assert.equal(classifySalesPaymentBucket('PAGO EFECTIVO'), 'efectivo');
  assert.equal(classifySalesPaymentBucket('VISA DEBITO'), 'debito');
  assert.equal(classifySalesPaymentBucket('TEXTO DESCONOCIDO XYZ'), null);

  const batches: SalesBatchRecord[] = [
    {
      id: 'b-emp-1',
      source: 'empresas',
      branch: 'Pampero Maipú',
      dateIso: '2026-12-10',
      rows: [
        makeRow('r1', 'b-emp-1', 'FCV A 0001-00005001', 120000),
        makeRow('r2', 'b-emp-1', 'FCV A 0001-00005002', 80000),
      ],
      createdBy: 'Lucas',
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    },
  ];

  const toSettle: SalesCuentaCorrienteRecord[] = [
    {
      id: 'cc-mp',
      cuit: '30-11111111-1',
      cliente: 'EMPRESA UNO SA',
      fechaFactura: '10/12/2026',
      fechaFacturaIso: '2026-12-10',
      // Extra spacing in comprobante must still match Base_General!
      comprobante: '  fcv a  0001-00005001 ',
      origen: 'Empresa',
      montoDeuda: 120000,
      medioPago: 'TRANSFERENCIA',
      fechaPagoIso: '2026-12-15',
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    },
    {
      id: 'cc-legacy-mp',
      cuit: '30-22222222-2',
      cliente: 'EMPRESA DOS SA',
      fechaFactura: '10/12/2026',
      fechaFacturaIso: '2026-12-10',
      comprobante: 'FCV A 0001-00005002',
      origen: 'Empresa',
      montoDeuda: 80000,
      medioPago: 'MP',
      fechaPagoIso: '2026-12-15',
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    },
    {
      id: 'cc-invalid',
      cuit: '30-33333333-3',
      cliente: 'EMPRESA TRES SA',
      fechaFactura: '10/12/2026',
      fechaFacturaIso: '2026-12-10',
      comprobante: 'FCV A 0001-00009999',
      origen: 'Empresa',
      montoDeuda: 50000,
      medioPago: 'OTRO DESCONOCIDO',
      fechaPagoIso: '2026-12-15',
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    },
  ];

  const plan = planSettleCuentaCorrientePayments({
    toSettle,
    batches,
    actorName: 'Joaquín Nievas',
    now: new Date('2026-12-15T14:00:00.000Z'),
  });

  assert.equal(plan.invalidPaymentRows.length, 1);
  assert.equal(plan.invalidPaymentRows[0].id, 'cc-invalid');
  assert.equal(plan.settledCCIds.length, 2);
  assert.equal(plan.matchedInvoicesCount, 2);
  assert.equal(plan.matchedBaseRowsCount, 2);
  assert.equal(plan.settledBucketTotals.mercadoPago, 200000);
  assert.equal(plan.settledBucketTotals.credito, 0);

  const updatedRows = plan.batchesToUpdate[0].rows;
  assert.equal(updatedRows[0].mercadoPago, 120000);
  assert.equal(updatedRows[0].credito, 0);
  assert.equal(updatedRows[0].cuentaCorriente, 0);
  assert.equal(updatedRows[1].mercadoPago, 80000);
  assert.equal(updatedRows[1].credito, 0);
  assert.equal(updatedRows[1].cuentaCorriente, 0);
  assert.equal(plan.settledHistory[1].medioPago, 'MERCADO PAGO');
});

test('planSyncReceivablesFromBaseGeneral brings missing debts without resurrecting voided or already-settled invoices', async () => {
  const { planSyncReceivablesFromBaseGeneral } = await import('./cuentaCorrienteHelpers');

  const allRows: SalesGeneralRow[] = [
    makeRow('r-new', 'b1', 'FCV A 0001-00001001', 90000),
    makeRow('r-existing', 'b1', 'FCV A 0001-00001002', 40000),
    makeRow('r-voided', 'b1', 'FCV A 0001-00001003', 30000),
    makeRow('r-settled', 'b1', 'FCV A 0001-00001004', 70000),
  ];

  const cuentaCorriente: SalesCuentaCorrienteRecord[] = [
    {
      id: 'cc-existing',
      cuit: '-',
      cliente: 'BODEGA TEST SA',
      fechaFactura: '10/12/2026',
      fechaFacturaIso: '2026-12-10',
      comprobante: 'FCV A 0001-00001002',
      origen: 'Empresa',
      montoDeuda: 40000,
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    },
  ];

  const historialCobros: SalesHistorialCobroRecord[] = [
    {
      id: 'h-void',
      cuit: '-',
      cliente: 'BODEGA TEST SA',
      fechaFactura: '10/12/2026',
      comprobante: 'FCV A 0001-00001003',
      origen: 'Empresa',
      monto: 30000,
      fechaPago: '11/12/2026',
      fechaPagoIso: '2026-12-11',
      medioPago: 'ANULADA',
      recordType: 'anulada',
      settledAt: '2026-12-11T10:00:00.000Z',
    },
    {
      id: 'h-paid',
      cuit: '-',
      cliente: 'BODEGA TEST SA',
      fechaFactura: '10/12/2026',
      comprobante: 'FCV A 0001-00001004',
      origen: 'Empresa',
      monto: 70000,
      fechaPago: '11/12/2026',
      fechaPagoIso: '2026-12-11',
      medioPago: 'MERCADO PAGO',
      recordType: 'cobro',
      settledAt: '2026-12-11T10:00:00.000Z',
    },
  ];

  const plan = planSyncReceivablesFromBaseGeneral({
    allRows,
    cuentaCorriente,
    historialCobros,
  });

  assert.equal(plan.toAdd.length, 1);
  assert.equal(plan.toAdd[0].comprobante, 'FCV A 0001-00001001');
  assert.equal(plan.toAdd[0].montoDeuda, 90000);
  assert.equal(plan.alreadySettledStillInBase.length, 1);
  assert.equal(plan.alreadySettledStillInBase[0].comprobante, 'FCV A 0001-00001004');
});

test('planReconcileBaseGeneralFromHistorialCobros fixes misrouted MP/Transferencia/stuck CC and split payments without touching valid or voided rows', async () => {
  const { planReconcileBaseGeneralFromHistorialCobros } = await import('./cuentaCorrienteHelpers');

  const wrongMpInCredito: SalesGeneralRow = {
    ...makeRow('r-mp-wrong', 'b-emp', 'FCV A 0001-00006001', 120000),
    cuentaCorriente: 0,
    credito: 120000,
    fechaPago: '12/12/2026',
    mesAnioPago: 'diciembre 2026',
  };
  const stuckInCc: SalesGeneralRow = {
    ...makeRow('r-ef-stuck', 'b-emp', 'FCV A 0001-00006002', 50000),
    cuentaCorriente: 50000,
    efectivo: 0,
    fechaPago: '-',
    mesAnioPago: '-',
  };
  const wrongSplitInCredito: SalesGeneralRow = {
    ...makeRow('r-split-wrong', 'b-emp', 'FCV A 0001-00006003', 100000),
    cuentaCorriente: 0,
    credito: 100000,
    fechaPago: '13/12/2026',
    mesAnioPago: 'diciembre 2026',
  };
  const alreadyCorrect: SalesGeneralRow = {
    ...makeRow('r-ok', 'b-emp', 'FCV A 0001-00006004', 40000),
    cuentaCorriente: 0,
    mercadoPago: 40000,
    fechaPago: '13/12/2026',
    mesAnioPago: 'diciembre 2026',
  };
  const unrelatedSalonRow: SalesGeneralRow = {
    ...makeRow('r-salon', 'b-salon', 'FCV B 0001-00009001', 35000),
    tipoCliente: 'Salón',
    cuentaCorriente: 0,
    credito: 35000,
    fechaPago: '15/12/2026',
    mesAnioPago: 'diciembre 2026',
  };

  const batches: SalesBatchRecord[] = [
    {
      id: 'b-emp',
      source: 'empresas',
      branch: 'Pampero Maipú',
      dateIso: '2026-12-10',
      rows: [wrongMpInCredito, stuckInCc, wrongSplitInCredito, alreadyCorrect],
      createdBy: 'Lucas',
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T10:00:00.000Z',
    },
    {
      id: 'b-salon',
      source: 'publico',
      branch: 'Pampero Ciudad',
      dateIso: '2026-12-15',
      rows: [unrelatedSalonRow],
      createdBy: 'Romina',
      createdAt: '2026-12-15T20:00:00.000Z',
      updatedAt: '2026-12-15T20:00:00.000Z',
    },
  ];

  const historialCobros: SalesHistorialCobroRecord[] = [
    {
      id: 'h-mp',
      cuit: '30-11111111-1',
      cliente: 'EMPRESA MP SA',
      fechaFactura: '10/12/2026',
      comprobante: 'fcv a 0001-00006001',
      origen: 'Empresa',
      monto: 120000,
      fechaPago: '12/12/2026',
      fechaPagoIso: '2026-12-12',
      medioPago: 'TRANSFERENCIA',
      recordType: 'cobro',
      settledAt: '2026-12-12T12:00:00.000Z',
    },
    {
      id: 'h-ef',
      cuit: '30-22222222-2',
      cliente: 'EMPRESA EF SA',
      fechaFactura: '10/12/2026',
      comprobante: 'FCV A 0001-00006002',
      origen: 'Empresa',
      monto: 50000,
      fechaPago: '13/12/2026',
      fechaPagoIso: '2026-12-13',
      medioPago: 'EFECTIVO',
      recordType: 'cobro',
      settledAt: '2026-12-13T12:00:00.000Z',
    },
    {
      id: 'h-split-1',
      cuit: '30-33333333-3',
      cliente: 'EMPRESA SPLIT SA',
      fechaFactura: '10/12/2026',
      comprobante: 'FCV A 0001-00006003',
      origen: 'Empresa',
      monto: 60000,
      fechaPago: '13/12/2026',
      fechaPagoIso: '2026-12-13',
      medioPago: 'MERCADO PAGO',
      recordType: 'cobro',
      settledAt: '2026-12-13T13:00:00.000Z',
    },
    {
      id: 'h-split-2',
      cuit: '30-33333333-3',
      cliente: 'EMPRESA SPLIT SA',
      fechaFactura: '10/12/2026',
      comprobante: 'FCV A 0001-00006003',
      origen: 'Empresa',
      monto: 40000,
      fechaPago: '13/12/2026',
      fechaPagoIso: '2026-12-13',
      medioPago: 'EFECTIVO',
      recordType: 'cobro',
      settledAt: '2026-12-13T13:00:00.000Z',
    },
    {
      id: 'h-ok',
      cuit: '30-44444444-4',
      cliente: 'EMPRESA OK SA',
      fechaFactura: '10/12/2026',
      comprobante: 'FCV A 0001-00006004',
      origen: 'Empresa',
      monto: 40000,
      fechaPago: '13/12/2026',
      fechaPagoIso: '2026-12-13',
      medioPago: 'MERCADO PAGO',
      recordType: 'cobro',
      settledAt: '2026-12-13T14:00:00.000Z',
    },
    {
      id: 'h-void',
      cuit: '30-55555555-5',
      cliente: 'EMPRESA ANULADA SA',
      fechaFactura: '10/12/2026',
      comprobante: 'FCV A 0001-00006005',
      origen: 'Empresa',
      monto: 90000,
      fechaPago: '14/12/2026',
      fechaPagoIso: '2026-12-14',
      medioPago: 'ANULADA',
      recordType: 'anulada',
      settledAt: '2026-12-14T10:00:00.000Z',
    },
  ];

  const plan = planReconcileBaseGeneralFromHistorialCobros({
    batches,
    historialCobros,
    now: new Date('2026-12-17T12:00:00.000Z'),
  });

  assert.equal(plan.mismatchedInvoicesCount, 3);
  assert.equal(plan.mismatchedRowsCount, 3);
  assert.equal(plan.totalAmountAffected, 270000);
  // Only b-emp should be touched; b-salon must stay completely untouched!
  assert.equal(plan.batchesToUpdate.length, 1);
  assert.equal(plan.batchesToUpdate[0].id, 'b-emp');

  const updatedRows = plan.batchesToUpdate[0].rows;
  const fixedMp = updatedRows.find((r) => r.id === 'r-mp-wrong')!;
  assert.equal(fixedMp.mercadoPago, 120000);
  assert.equal(fixedMp.credito, 0);
  assert.equal(fixedMp.cuentaCorriente, 0);

  const fixedEf = updatedRows.find((r) => r.id === 'r-ef-stuck')!;
  assert.equal(fixedEf.efectivo, 50000);
  assert.equal(fixedEf.cuentaCorriente, 0);
  assert.equal(fixedEf.fechaPago, '13/12/2026');

  const fixedSplit = updatedRows.find((r) => r.id === 'r-split-wrong')!;
  assert.equal(fixedSplit.mercadoPago, 60000);
  assert.equal(fixedSplit.efectivo, 40000);
  assert.equal(fixedSplit.credito, 0);
  assert.equal(fixedSplit.cuentaCorriente, 0);

  const untouchedOk = updatedRows.find((r) => r.id === 'r-ok')!;
  assert.equal(untouchedOk.mercadoPago, 40000);
  assert.equal(untouchedOk.credito, 0);
});

test('planSettleCuentaCorrientePayments matches structural comprobante variants without colliding Salon vs Empresa', async () => {
  const { planSettleCuentaCorrientePayments } = await import('./cuentaCorrienteHelpers');

  const empRow1 = makeRow('r-emp-1', 'b-emp', 'F A 0001-00000074', 142800);
  const empRow2 = makeRow('r-emp-2', 'b-emp', 'F A 0001-00000064', 304678);
  const empRow3 = makeRow('r-emp-3', 'b-emp', 'F B 00001-00000003', 500000);
  const salonRowSameNum: SalesGeneralRow = {
    ...makeRow('r-sal-3', 'b-sal', 'FCV B 0001-00000003', 35000),
    tipoCliente: 'Salón',
    cliente: 'CLIENTE SALON',
  };

  const batches: SalesBatchRecord[] = [
    {
      id: 'b-emp',
      source: 'empresas',
      branch: 'CIUDAD',
      dateIso: '2026-09-18',
      rows: [empRow1, empRow2, empRow3],
      createdAt: '2026-09-18T10:00:00.000Z',
      updatedAt: '2026-09-18T10:00:00.000Z',
    },
    {
      id: 'b-sal',
      source: 'publico',
      branch: 'CIUDAD',
      dateIso: '2026-09-18',
      rows: [salonRowSameNum],
      createdAt: '2026-09-18T10:00:00.000Z',
      updatedAt: '2026-09-18T10:00:00.000Z',
    },
  ];

  const toSettle: SalesCuentaCorrienteRecord[] = [
    {
      id: 'cc-1',
      cuit: '20253491117',
      cliente: 'FUNEZ ERNESTO MARTIN',
      fechaFactura: '18/9/2026',
      fechaFacturaIso: '2026-09-18',
      comprobante: 'FA Nº 00001 00000074',
      origen: 'Empresa',
      montoDeuda: 142800,
      medioPago: 'MP',
      fechaPagoIso: '20/9/2026',
      createdAt: '2026-09-18T10:00:00.000Z',
      updatedAt: '2026-09-18T10:00:00.000Z',
    },
    {
      id: 'cc-2',
      cuit: '33712093469',
      cliente: 'BARROS Y DI MATTEO SRL',
      fechaFactura: '11/9/2026',
      fechaFacturaIso: '2026-09-11',
      comprobante: '"F A 0001-00000064\t"',
      origen: 'Empresa',
      montoDeuda: 304678,
      medioPago: 'CHEQUE',
      fechaPagoIso: '2026-09-22T15:30:00.000Z',
      createdAt: '2026-09-11T10:00:00.000Z',
      updatedAt: '2026-09-11T10:00:00.000Z',
    },
    {
      id: 'cc-3',
      cuit: '30999130700',
      cliente: 'PODER JUDICIAL',
      fechaFactura: '18/9/2026',
      fechaFacturaIso: '2026-09-18',
      comprobante: 'F B 0001 00000003',
      origen: 'Empresa',
      montoDeuda: 500000,
      medioPago: 'DÉBITO',
      fechaPagoIso: '2026-09-25',
      createdAt: '2026-09-18T10:00:00.000Z',
      updatedAt: '2026-09-18T10:00:00.000Z',
    },
  ];

  const plan = planSettleCuentaCorrientePayments({
    toSettle,
    batches,
    actorName: 'Admin',
    now: new Date('2026-10-01T12:00:00.000Z'),
  });

  assert.equal(plan.unmatchedComprobantes.length, 0);
  assert.equal(plan.matchedInvoicesCount, 3);
  assert.equal(plan.matchedBaseRowsCount, 3);
  // Only b-emp should be updated; b-sal (Salón FCV B 0001-00000003) MUST remain untouched!
  assert.equal(plan.batchesToUpdate.length, 1);
  assert.equal(plan.batchesToUpdate[0].id, 'b-emp');

  const [u1, u2, u3] = plan.batchesToUpdate[0].rows;
  assert.equal(u1.mercadoPago, 142800);
  assert.equal(u1.cuentaCorriente, 0);
  assert.equal(u1.fechaPago, '20/9/2026');
  assert.equal(u1.mesAnioPago, '2026-09');
  assert.equal(u1.total, 142800);

  assert.equal(u2.cheque, 304678);
  assert.equal(u2.cuentaCorriente, 0);
  assert.equal(u2.fechaPago, '22/9/2026');
  assert.equal(u2.mesAnioPago, '2026-09');

  assert.equal(u3.debito, 500000);
  assert.equal(u3.cuentaCorriente, 0);
  assert.equal(u3.fechaPago, '25/9/2026');
  assert.equal(plan.settledHistory[2].medioPago, 'DEBITO');
});

test('planSettleCuentaCorrientePayments stamps $0 sibling rows, preserves split payments, recovers unassigned/formatted rows, and uses batch.comprobante fallback', async () => {
  const { planSettleCuentaCorrientePayments } = await import('./cuentaCorrienteHelpers');

  // Multi-row Dragonfish invoice: row 1 has split Efectivo + CC, row 2 is $0 promo line
  const splitMainRow: SalesGeneralRow = {
    ...makeRow('r-split-1', 'b-mix', 'FCV B 0001-00003538', 20000),
    tipoCliente: 'Salón',
    efectivo: 10000,
    cuentaCorriente: 20000,
    total: 30000,
  };
  const promoZeroRow: SalesGeneralRow = {
    ...makeRow('r-split-2', 'b-mix', 'FCV B 0001-00003538', 0),
    tipoCliente: 'Salón',
    precioUnitario: 0,
    cuentaCorriente: 0,
    total: 0,
  };
  // Unassigned money row (all payment columns 0, total > 0) + empty r.factura rescued via batch.comprobante
  const unassignedRow: SalesGeneralRow = {
    ...makeRow('r-unassigned', 'b-emp-fallback', '', 0),
    factura: '',
    cuentaCorriente: 0,
    total: 95000,
  };
  // Row with Argentine-formatted string stored in cuentaCorriente
  const formattedStringRow = {
    ...makeRow('r-str', 'b-mix', 'FCV B 0001-00004000', 0),
    tipoCliente: 'Salón',
    cuentaCorriente: '350.000,50' as unknown as number,
    total: '350.000,50' as unknown as number,
  } as SalesGeneralRow;

  const batches: SalesBatchRecord[] = [
    {
      id: 'b-mix',
      source: 'publico',
      branch: 'CIUDAD',
      dateIso: '2026-12-15',
      rows: [splitMainRow, promoZeroRow, formattedStringRow],
      createdAt: '2026-12-15T12:00:00.000Z',
      updatedAt: '2026-12-15T12:00:00.000Z',
    },
    {
      id: 'b-emp-fallback',
      source: 'empresas',
      branch: 'MAIPU',
      dateIso: '2026-12-15',
      comprobante: 'F A 0001-00000199',
      rows: [unassignedRow],
      createdAt: '2026-12-15T12:00:00.000Z',
      updatedAt: '2026-12-15T12:00:00.000Z',
    },
  ];

  const toSettle: SalesCuentaCorrienteRecord[] = [
    {
      id: 'cc-split',
      cuit: '-',
      cliente: 'VERONICA RAINA',
      fechaFactura: '15/12/2026',
      fechaFacturaIso: '2026-12-15',
      comprobante: 'FCV B 0001-00003538',
      origen: 'Salón',
      montoDeuda: 20000,
      medioPago: 'MERCADO PAGO',
      fechaPagoIso: '2026-12-18',
      createdAt: '2026-12-15T12:00:00.000Z',
      updatedAt: '2026-12-15T12:00:00.000Z',
    },
    {
      id: 'cc-unassigned',
      cuit: '30-99999999-9',
      cliente: 'EMPRESA SIN BUCKET',
      fechaFactura: '15/12/2026',
      fechaFacturaIso: '2026-12-15',
      comprobante: 'FA 00001 00000199',
      origen: 'Empresa',
      montoDeuda: 95000,
      medioPago: 'MODO',
      fechaPagoIso: '2026-12-19',
      createdAt: '2026-12-15T12:00:00.000Z',
      updatedAt: '2026-12-15T12:00:00.000Z',
    },
    {
      id: 'cc-str',
      cuit: '-',
      cliente: 'CLIENTE FORMATO ARG',
      fechaFactura: '15/12/2026',
      fechaFacturaIso: '2026-12-15',
      comprobante: 'FCV B 0001-00004000',
      origen: 'Salón',
      montoDeuda: 350000.5,
      medioPago: 'EFECTIVO',
      fechaPagoIso: '2026-12-20',
      createdAt: '2026-12-15T12:00:00.000Z',
      updatedAt: '2026-12-15T12:00:00.000Z',
    },
  ];

  const plan = planSettleCuentaCorrientePayments({
    toSettle,
    batches,
    actorName: 'Admin',
    now: new Date('2026-12-20T12:00:00.000Z'),
  });

  assert.equal(plan.unmatchedComprobantes.length, 0);
  assert.equal(plan.matchedInvoicesCount, 3);
  assert.equal(plan.matchedBaseRowsCount, 4);

  const bMix = plan.batchesToUpdate.find((b) => b.id === 'b-mix')!;
  const uMain = bMix.rows.find((r) => r.id === 'r-split-1')!;
  assert.equal(uMain.efectivo, 10000);
  assert.equal(uMain.mercadoPago, 20000);
  assert.equal(uMain.cuentaCorriente, 0);
  assert.equal(uMain.total, 30000);
  assert.equal(uMain.fechaPago, '18/12/2026');

  const uPromo = bMix.rows.find((r) => r.id === 'r-split-2')!;
  assert.equal(uPromo.mercadoPago, 0);
  assert.equal(uPromo.total, 0);
  assert.equal(uPromo.fechaPago, '18/12/2026');
  assert.equal(uPromo.mesAnioPago, '2026-12');

  const uStr = bMix.rows.find((r) => r.id === 'r-str')!;
  assert.equal(uStr.efectivo, 350000.5);
  assert.equal(uStr.cuentaCorriente, 0);
  assert.equal(uStr.total, 350000.5);

  const bFallback = plan.batchesToUpdate.find((b) => b.id === 'b-emp-fallback')!;
  assert.equal(bFallback.rows[0].modo, 95000);
  assert.equal(bFallback.rows[0].cuentaCorriente, 0);
  assert.equal(bFallback.rows[0].total, 95000);
  assert.equal(bFallback.rows[0].fechaPago, '19/12/2026');
});

test('normalizeCuentaCorrientePaymentMethodInput maps accents, MP, and casing to exact dropdown values', async () => {
  const { normalizeCuentaCorrientePaymentMethodInput } = await import('./cuentaCorrienteHelpers');
  assert.equal(normalizeCuentaCorrientePaymentMethodInput('MP'), 'MERCADO PAGO');
  assert.equal(normalizeCuentaCorrientePaymentMethodInput('  dÉbito '), 'DEBITO');
  assert.equal(normalizeCuentaCorrientePaymentMethodInput('CRÉDITO'), 'CREDITO');
  assert.equal(normalizeCuentaCorrientePaymentMethodInput('transf.'), 'TRANSFERENCIA');
  assert.equal(normalizeCuentaCorrientePaymentMethodInput('efectivo'), 'EFECTIVO');
  assert.equal(normalizeCuentaCorrientePaymentMethodInput('cheque'), 'CHEQUE');
  assert.equal(normalizeCuentaCorrientePaymentMethodInput('MODO'), 'MODO');
  assert.equal(normalizeCuentaCorrientePaymentMethodInput('OTRO RARO'), 'OTRO RARO');
});

test('planReconcileBaseGeneralFromHistorialCobros and planVoidCuentaCorrienteInvoice match structural comprobantes and detect wrong pay dates', async () => {
  const {
    planReconcileBaseGeneralFromHistorialCobros,
    planVoidCuentaCorrienteInvoice,
  } = await import('./cuentaCorrienteHelpers');

  const rowWrongDate: SalesGeneralRow = {
    ...makeRow('r-date', 'b-1', 'F A 0001-00000074', 0),
    mercadoPago: 142800,
    total: 142800,
    paymentDateIso: '2026-09-10',
    fechaPago: '10/9/2026',
    mesAnioPago: '2026-09',
  };
  const rowToVoid = makeRow('r-void', 'b-1', 'F A 0001-00000088', 50000);

  const batches: SalesBatchRecord[] = [
    {
      id: 'b-1',
      source: 'empresas',
      branch: 'MAIPU',
      dateIso: '2026-09-10',
      rows: [rowWrongDate, rowToVoid],
      createdAt: '2026-09-10T10:00:00.000Z',
      updatedAt: '2026-09-10T10:00:00.000Z',
    },
  ];

  const hist: SalesHistorialCobroRecord[] = [
    {
      id: 'h-struct',
      cuit: '-',
      cliente: 'FUNEZ',
      fechaFactura: '10/9/2026',
      comprobante: 'FA Nº 00001 00000074',
      origen: 'Empresa',
      monto: 142800,
      fechaPago: '18/9/2026',
      fechaPagoIso: '2026-09-18',
      medioPago: 'MP',
      recordType: 'cobro',
      settledAt: '2026-09-18T12:00:00.000Z',
    },
  ];

  const recPlan = planReconcileBaseGeneralFromHistorialCobros({
    batches,
    historialCobros: hist,
  });
  assert.equal(recPlan.mismatchedInvoicesCount, 1);
  assert.equal(recPlan.batchesToUpdate[0].rows[0].paymentDateIso, '2026-09-18');
  assert.equal(recPlan.batchesToUpdate[0].rows[0].fechaPago, '18/9/2026');

  const voidPlan = planVoidCuentaCorrienteInvoice({
    ccRow: {
      id: 'cc-void',
      cuit: '-',
      cliente: 'TEST',
      fechaFactura: '10/9/2026',
      fechaFacturaIso: '2026-09-10',
      comprobante: 'FA 00001 00000088',
      origen: 'Empresa',
      montoDeuda: 50000,
      createdAt: '2026-09-10T10:00:00.000Z',
      updatedAt: '2026-09-10T10:00:00.000Z',
    },
    batches,
    actorName: 'Admin',
  });
  assert.equal(voidPlan.removedBaseGeneralRows, 1);
  assert.equal(voidPlan.batchesToUpdate[0].rows.length, 1);
  assert.equal(voidPlan.batchesToUpdate[0].rows[0].id, 'r-date');
});


