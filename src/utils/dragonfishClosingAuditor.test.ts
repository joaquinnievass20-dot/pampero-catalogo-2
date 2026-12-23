import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditDragonfishClosing,
  closingTextToMatrix,
  parseExpectedTotalInput,
} from './dragonfishClosingAuditor';

// Cierre real 22/12/26 (con FCV B 0001-00007253 ORNELLA MAGNONI: SEÑA + Recibido $92.400 vs Total $79.500 -> Δ $12.900)
const SAMPLE_TSV_CIERRE = [
  'Fecha\tComprobante\tCliente\tCliente desc.\tSubtotal bruto\tDtos.\tHora alta\tNombre',
  '22/12/26\tFCV B 0001-00007251\t34405463\tARCE ELIANA\t27.800,00\t\t12:05:58\tguadalupe gonzalez',
  'Artículo\tArtículo descripción\tBruto\tCantidad\tPrecio con impuestos\tRecargos con impuestos\tTotal',
  '811166082\tBLUSA JILGUERA\t32.300,00\t1,00\t32.300,00\t\t32.300,00',
  '811140064\tREMERA ALGODONILLO\t-39.200,00\t-1,00\t39.200,00\t\t-39.200,00',
  'U44134000\tCINTO TACHAS\t34.700,00\t1,00\t34.700,00\t\t34.700,00',
  'Totales\t\t\t1,00',
  '% Rec\tDescripción\tRecargo\tRecibido\tTotal\tValor',
  '\tMASTERCARD\t\t27.800,00\t27.800,00\tMA',
  'Totales\t0,00\t\t\t27.800,00',
  'Fecha\tComprobante\tCliente\tCliente desc.\tSubtotal bruto\tDtos.\tHora alta\tNombre',
  '22/12/26\tFCV B 0001-00007252\t14267202\tESTELA NIEVAS\t35.000,00\t\t12:11:14\tDANA FERNANDEZ',
  'Artículo\tArtículo descripción\tBruto\tCantidad\tPrecio con impuestos\tRecargos con impuestos\tTotal',
  '22121306M\tALPARGATA INYECTADA SIMIL YUTE\t35.000,00\t1,00\t35.000,00\t\t35.000,00',
  'Totales\t\t\t1,00',
  '% Rec\tDescripción\tRecargo\tRecibido\tTotal\tValor',
  '\tMERCADOPAGO\t\t35.000,00\t35.000,00\tMP',
  'Totales\t0,00\t\t\t35.000,00',
  'Fecha\tComprobante\tCliente\tCliente desc.\tSubtotal bruto\tDtos.\tHora alta\tNombre',
  '22/12/26\tFCV B 0001-00007253\t42013960\tORNELLA MAGNONI\t92.400,00\t\t12:14:18\tguadalupe gonzalez',
  'Artículo\tArtículo descripción\tBruto\tCantidad\tPrecio con impuestos\tRecargos con impuestos\tTotal',
  '412506003\tPANTALÓN JUNIN CHINO CORTE AJUSTADO\t129.000,00\t1,00\t129.000,00\t\t129.000,00',
  'SEÑA\tFCV B 0001-00007217\t-100.000,00\t100.000,00\t\t\t-100.000,00',
  '411138027\tPOLO YACANTO\t63.400,00\t1,00\t63.400,00\t\t63.400,00',
  'Totales\t\t\t2,00',
  '% Rec\tDescripción\tRecargo\tRecibido\tTotal\tValor',
  '\tMERCADOPAGO\t\t92.400,00\t79.500,00\tMP',
  'Totales\t0,00\t\t\t79.500,00',
  'Fecha\tComprobante\tCliente\tCliente desc.\tSubtotal bruto\tDtos.\tHora alta\tNombre',
  '22/12/26\tFCV B 0001-00007254\t0000001371\tEUGENIA GIL\t38.000,00\t\t12:53:41\tRAMIRO ANGELINO',
  'Artículo\tArtículo descripción\tBruto\tCantidad\tPrecio con impuestos\tRecargos con impuestos\tTotal',
  '824116002\tPANCHA ULTRALIVIANA M.\t38.000,00\t1,00\t38.000,00\t\t38.000,00',
  '824116002\tPANCHA ULTRALIVIANA M.\t\t1,00\t\t\t',
  'Totales\t\t\t2,00',
  // Salto de página con cabecera repetida del mismo comprobante 7254
  'Fecha\tComprobante\tCliente\tCliente desc.\tSubtotal bruto\tDtos.\tHora alta\tNombre',
  '22/12/26\tFCV B 0001-00007254\t0000001371\tEUGENIA GIL\t38.000,00\t\t12:53:41\tRAMIRO ANGELINO',
  '% Rec\tDescripción\tRecargo\tRecibido\tTotal\tValor',
  '\tEFECTIVO\t\t38.000,00\t38.000,00\tPE',
  'Totales\t0,00\t\t\t38.000,00',
  'Fecha\tComprobante\tCliente\tCliente desc.\tSubtotal bruto\tDtos.\tHora alta\tNombre',
  '22/12/26\tFCV B 0001-00007260\t30123456\tJUAN PEREZ\t96.100,00\t-2.883,00\t15:00:00\tRAMIRO ANGELINO',
  'Artículo\tArtículo descripción\tBruto\tCantidad\tPrecio con impuestos\tRecargos con impuestos\tTotal',
  '412506003\tPANTALÓN JUNIN\t96.100,00\t1,00\t96.100,00\t\t96.100,00',
  'Totales\t\t\t1,00',
  '% Rec\tDescripción\tRecargo\tRecibido\tTotal\tValor',
  '\tEFECTIVO\t\t93.217,00\t93.217,00\tPE',
  'Totales\t0,00\t\t\t93.217,00',
  'Totales\t289.300,00\t-2.883,00',
].join('\n');

test('parseExpectedTotalInput handles Argentine currency formats and plain numbers', () => {
  assert.equal(parseExpectedTotalInput('$ 1.461.522,00'), 1461522);
  assert.equal(parseExpectedTotalInput('1.461.522,00'), 1461522);
  assert.equal(parseExpectedTotalInput('1461522'), 1461522);
  assert.equal(parseExpectedTotalInput(''), null);
});

test('auditDragonfishClosing pinpoints FCV B 0001-00007253 ($12.900 Recibido vs Total) and merges SEÑA + page breaks', () => {
  const matrix = closingTextToMatrix(SAMPLE_TSV_CIERRE);
  // Expected = 27800 + 35000 + 92400 + 38000 + (96100 - 2883) = 286417
  // App parsed = 27800 + 35000 + 79500 + 38000 + 93217 = 273517
  // Difference = 12900
  const result = auditDragonfishClosing({
    matrix,
    expectedTotal: 286417,
    branch: 'CIUDAD',
  });

  assert.equal(result.comprobantes.length, 5, 'Should have exactly 5 comprobantes (no ghost 7217, no duplicate 7254)');
  assert.equal(result.appParsedTotal, 273517);
  assert.equal(result.headerNetoGrandTotal, 286417);
  assert.equal(result.footerNeto, 286417);
  assert.equal(result.difference, 12900);
  assert.equal(result.isBalanced, false);

  assert.ok(result.culprit, 'Must return a culprit explanation');
  assert.equal(result.culprit?.matchType, 'exact_single');
  assert.deepEqual(result.culprit?.matchedComprobantes, ['FCV B 0001-00007253']);

  const comp7253 = result.comprobantes.find((c) => c.comprobante === 'FCV B 0001-00007253');
  assert.ok(comp7253);
  assert.equal(comp7253?.cliente, 'ORNELLA MAGNONI');
  assert.equal(comp7253?.headerSubtotalBruto, 92400);
  assert.equal(comp7253?.paymentsRecibidoSum, 92400);
  assert.equal(comp7253?.paymentsTotalSum, 79500);
  assert.equal(comp7253?.appParsedTotal, 79500);
  assert.equal(comp7253?.deltaHeaderVsApp, 12900);
  assert.equal(comp7253?.isExactCulprit, true);
  assert.equal(comp7253?.senaReferences.length, 1);
  assert.equal(comp7253?.senaReferences[0].comprobanteRef, 'FCV B 0001-00007217');

  // Verify no phantom FCV B 0001-00007217 in parseResult.invoices either!
  assert.equal(
    result.parseResult.invoices.some((i) => i.comprobante === 'FCV B 0001-00007217'),
    false,
    'SEÑA reference inside articles must NEVER create a phantom invoice'
  );

  // Verify page-break duplicate header 7254 was merged cleanly
  const comp7254 = result.comprobantes.find((c) => c.comprobante === 'FCV B 0001-00007254');
  assert.ok(comp7254);
  assert.equal(comp7254?.duplicateHeaderCount, 1);
  assert.equal(comp7254?.appParsedTotal, 38000);
  assert.equal(comp7254?.deltaHeaderVsApp, 0);
});

test('auditDragonfishClosing also works on single-space collapsed text copied from chat/PDF', () => {
  const collapsed = [
    'Fecha Comprobante Cliente Cliente desc. Subtotal bruto Dtos. Hora alta Nombre',
    '22/12/26 FCV B 0001-00007253 42013960 ORNELLA MAGNONI 92.400,00 12:14:18 guadalupe gonzalez',
    'Artículo Artículo descripción Bruto Cantidad Precio con impuestos Recargos con impuestos Total',
    '412506003 PANTALÓN JUNIN CHINO CORTE AJUSTADO 129.000,00 1,00 129.000,00 129.000,00',
    'SEÑA FCV B 0001-00007217 -100.000,00 100.000,00 -100.000,00',
    '411138027 POLO YACANTO 63.400,00 1,00 63.400,00 63.400,00',
    'Totales 2,00',
    '% Rec Descripción Recargo Recibido Total Valor',
    'MERCADOPAGO 92.400,00 79.500,00 MP',
    'Totales 0,00 79.500,00',
  ].join('\n');

  const matrix = closingTextToMatrix(collapsed);
  const result = auditDragonfishClosing({
    matrix,
    expectedTotal: 92400,
    branch: 'CIUDAD',
  });

  assert.equal(result.comprobantes.length, 1);
  assert.equal(result.appParsedTotal, 79500);
  assert.equal(result.difference, 12900);
  assert.equal(result.culprit?.matchType, 'exact_single');
  assert.deepEqual(result.culprit?.matchedComprobantes, ['FCV B 0001-00007253']);
});

test('auditDragonfishClosing detects unrecognized payment methods as exact cause', () => {
  const tsv = [
    'Fecha\tComprobante\tCliente\tCliente desc.\tSubtotal bruto\tDtos.\tHora alta\tNombre',
    '22/12/26\tFCV B 0001-00008001\t20111222\tCARLOS GOMEZ\t50.000,00\t\t10:00:00\tDANA FERNANDEZ',
    'Artículo\tArtículo descripción\tBruto\tCantidad\tPrecio con impuestos\tRecargos con impuestos\tTotal',
    '1001\tCAMISA\t50.000,00\t1,00\t50.000,00\t\t50.000,00',
    '% Rec\tDescripción\tRecargo\tRecibido\tTotal\tValor',
    '\tBILLETERA_DESCONOCIDA_XYZ\t\t50.000,00\t50.000,00\tXYZ',
    'Totales\t0,00\t\t\t50.000,00',
  ].join('\n');

  const result = auditDragonfishClosing({
    matrix: closingTextToMatrix(tsv),
    expectedTotal: 50000,
  });

  assert.equal(result.appParsedTotal, 0);
  assert.equal(result.difference, 50000);
  assert.equal(result.unrecognizedPaymentLines.length, 1);
  assert.equal(result.comprobantes[0].issues.some((i) => i.code === 'unrecognized_payment'), true);
  assert.deepEqual(result.culprit?.matchedComprobantes, ['FCV B 0001-00008001']);
});

test('auditDragonfishClosing reports balanced ($0 diff) when expected matches parsed total', () => {
  const matrix = closingTextToMatrix(SAMPLE_TSV_CIERRE);
  const result = auditDragonfishClosing({
    matrix,
    expectedTotal: 273517,
  });

  assert.equal(result.isBalanced, true);
  assert.equal(result.difference, 0);
  assert.equal(result.culprit, null);
});

test('auditDragonfishClosing handles Crystal Reports tab-shifted Excel paste (empty Recargo / Dtos columns)', () => {
  const shifted = [
    'Fecha\t\t\tComprobante\t\t\t\t\t\t\tCliente\tCliente desc.\tSubtotal bruto\tDtos.\t\tHora alta\t\t\tNombre',
    '22/12/26\t\t\tFCV B 0001-00007253\t\t\t\t\t\t\t42013960\tORNELLA MAGNONI\t92.400,00\t12:14:18\t\t\tguadalupe gonzalez',
    'Artículo\t\t\t\t\t\t\t\t\t\tArtículo descripción\tBruto\tCantidad\tPrecio con impuestos\t\t\t\tRecargos con impuestos\t\t\tTotal',
    '412506003\t\t\t\t\t\t\t\t\t\tPANTALÓN JUNIN CHINO CORTE AJUSTADO\t129.000,00\t1,00\t129.000,00\t\t\t\t\t\t129.000,00',
    'SEÑA\t\t\t\t\t\t\t\t\t\tFCV B 0001-00007217\t-100.000,00\t100.000,00\t\t\t\t\t\t\t-100.000,00',
    '411138027\t\t\t\t\t\t\t\t\t\tPOLO YACANTO\t63.400,00\t1,00\t63.400,00\t\t\t\t\t\t63.400,00',
    'Totales\t\t\t\t\t\t\t\t\t\t\t2,00',
    '% Rec\t\t\t\tDescripción\t\t\t\t\t\t\tRecargo\tRecibido\t\tTotal\t\t\t\tValor',
    '\t\t\t\tMERCADOPAGO\t\t\t\t\t\t\t92.400,00\t79.500,00\t\tMP',
    'Totales\t\t\t0,00\t\t\t\t\t\t\t\t79.500,00',
  ].join('\n');

  const result = auditDragonfishClosing({
    matrix: closingTextToMatrix(shifted),
    expectedTotal: 92400,
  });

  assert.equal(result.comprobantes.length, 1);
  assert.equal(result.comprobantes[0].comprobante, 'FCV B 0001-00007253');
  assert.equal(result.comprobantes[0].cliente, 'ORNELLA MAGNONI');
  assert.equal(result.comprobantes[0].vendedor, 'guadalupe gonzalez');
  assert.equal(result.comprobantes[0].headerSubtotalBruto, 92400);
  assert.equal(result.comprobantes[0].paymentsRecibidoSum, 92400);
  assert.equal(result.comprobantes[0].paymentsTotalSum, 79500);
  assert.equal(result.appParsedTotal, 79500);
  assert.equal(result.difference, 12900);
  assert.equal(result.culprit?.matchType, 'exact_single');
  assert.deepEqual(result.culprit?.matchedComprobantes, ['FCV B 0001-00007253']);
});

