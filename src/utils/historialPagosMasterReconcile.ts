import {
  SalesBatchRecord,
  SalesClientType,
  SalesCuentaCorrienteRecord,
  SalesGeneralRow,
  SalesHistorialCobroRecord,
} from '../types';
import {
  classifySalesPaymentBucket,
  formatSalesMesAnioPago,
  parseFlexDateToIso,
  SalesPaymentBucket,
  toSalesDisplayDate,
} from './salesHelpers';
import { normalizeComprobanteKey } from './cuentaCorrienteHelpers';

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

const parseArgAmount = (raw: string): number => {
  const s = String(raw || '').replace(/[^0-9,.-]/g, '').trim();
  if (!s) return 0;
  // Formato argentino: $2.022.822,10 -> 2022822.10
  if (s.includes(',') && s.includes('.')) {
    return parseFloat(s.replace(/\./g, '').replace(',', '.')) || 0;
  }
  if (s.includes(',')) {
    return parseFloat(s.replace(',', '.')) || 0;
  }
  return parseFloat(s) || 0;
};

export type MasterPaymentKind =
  | Exclude<SalesPaymentBucket, 'cuentaCorriente'>
  | 'canje'
  | 'anulada';

export interface MasterHistorialPagoEntry {
  id: string;
  cuit: string;
  cliente: string;
  fechaFactura: string;
  fechaFacturaIso: string;
  comprobante: string;
  origen: SalesClientType;
  monto: number;
  fechaPagoDisplay: string;
  fechaPagoIso: string;
  mesAnioPago: string;
  medioPagoRaw: string;
  medioPagoCanonical: string;
  paymentKind: MasterPaymentKind;
}

export interface MasterReconcileInvoiceReport {
  comprobante: string;
  cliente: string;
  origen: SalesClientType;
  monto: number;
  medioPagoCanonical: string;
  paymentKind: MasterPaymentKind;
  fechaPagoDisplay: string;
  status: 'update_base' | 'void_base' | 'already_exact' | 'not_found_in_base';
  matchedRowsCount: number;
  previousBaseSummary: string;
  newBaseSummary: string;
}

export interface ApplyHistorialPagosMasterPlan {
  entries: MasterHistorialPagoEntry[];
  duplicateRowsSkipped: number;
  batchesToUpdate: SalesBatchRecord[];
  batchIdsToDelete: string[];
  historialToSave: SalesHistorialCobroRecord[];
  ccIdsToDelete: string[];
  reports: MasterReconcileInvoiceReport[];
  stats: {
    totalMasterInvoices: number;
    baseInvoicesToUpdate: number;
    baseRowsToUpdate: number;
    voidedInvoicesRemovedFromBase: number;
    voidedRowsRemovedFromBase: number;
    alreadyExactInvoices: number;
    notFoundInBaseCount: number;
    historialToUpsertCount: number;
    activeCCToClearCount: number;
  };
}

/**
 * Planilla oficial de Historial de Pagos enviada por Administración.
 * Se puede aplicar en 1 clic o reemplazar pegando/subiendo una versión más nueva.
 */
export const DEFAULT_HISTORIAL_PAGOS_MASTER_TSV = `CUIT\tCliente\tFecha Factura\tComprobante\tOrigen\tMonto\tFecha Pago\tMedio de Pago
-\tConsumidor Final\t2/7/2026\tFCV B 0001-00002659\tSalón\t$350.000,00\t1/6/2026\tMP
-\tNUÑEZ MARCELO\t23/6/2026\tFCV B 0001-00002584\tSalón\t$327.500,00\t1/6/2026\tMP
-\tARROYO ANDRES\t16/6/2026\tFCV B 0001-00002521\tSalón\t$350.000,00\t1/6/2026\tMP
-\tDELIA LEIVA\t18/6/2026\tFCV B 0001-00002533\tSalón\t$64.800,00\t3/6/2026\tEFECTIVO
-\tMARCELO MURUA\t20/6/2026\tFCV B 0001-00002557\tSalón\t$43.000,00\t20/6/2026\tEFECTIVO
30678199997\tPIZZOLON PIETRO SASA\t13/8/2026\tF A 0001-00000043\tEmpresa\t$2.022.822,10\t13/8/2026\tMP
30714277495\tARECSU S.A\t13/8/2026\tF A 0001-00000002\tEmpresa\t$286.600,01\t14/8/2026\tCHEQUE
33708070489\tINDUSTRIAS ALESPI S A \t19/8/2026\tF A 0001-00000047\tEmpresa\t$241.562,17\t19/8/2026\tEFECTIVO
30717663078\tPLANTAUNO SAS\t13/8/2026\tF A 0001-00000044\tEmpresa\t$70.000,00\t18/8/2026\tMP
-\tCEMPPSA\t6/8/2026\tF A 0001-00000041\tEmpresa\t$2.368.117,86\t21/8/2026\tMP
30677018670\tFRADINAGUA\t3/8/2026\tF A 0001-00000039\tEmpresa\t$2.503.125,97\t10/8/2026\tCHEQUE
475\tCLIENTE PAMPERO\t14/5/2026\tFCV B 0001-00005012\tSalón\t$9,00\t24/5/2026\tMP
30544857815\tLA IGLESIA DE JESUCRISTO DE LOS SANTOS DE LOS ULTIMOS DIAS\t28/8/2026\tF A 0001-00000046\tEmpresa\t$185.499,97\t\tDÉBITO
30709789879\tBEI EMPRENDIMIENTOS S.A\t18/8/2026\tF A 00002-00000003\tEmpresa\t$507.496,02\t\tMP
3532\tSEBASTIAN\t28/8/2026\tFCV B 0001-00002996\tSalón\t$70.000,00\t19/8/2026\tMP
30717505855\tVDG S.A.S.\t6/8/2026\tF A  0001-00000040\tEmpresa\t$290.446,59\t7/8/2026\tMP
96315041\tMARTIN CASTRO\t25/8/2026\tFCV B 0001-00002982\tSalón\t$70.000,00\t19/8/2026\tMP
3523\tLILIANA VIDELA\t24/8/2026\tFCV B 0001-00002978\tSalón\t$95.000,00\t4/8/2026\tMP
3124\tDe Blasi S A\t6/2/2026\tFEN A 0009-00000260\tSalón\t$54.800,00\t9/2/2026\tMP
25443060\tJOSE LUIS ALVAREZ\t10/8/2026\tFCV B 0001-00002917\tSalón\t$350.000,00\t11/6/2026\tMP
8228474\tJORBA EDGARDO\t13/7/2026\tFCV B 0001-00002737\tSalón\t$34.300,00\t27/6/2026\tEFECTIVO
3103\tDamatec S.A.\t27/1/2026\tFEN A 0009-00000255\tSalón\t$47.200,02\t27/1/2026\tEFECTIVO
-\tCUELLO LUCIA\t4/8/2026\tFCV B 0001-00002876\tSalón\t$200.000,00\t20/7/2026\tMP
33710600339\tDESARROLLOS MAIPU SAS\t16/7/2026\tFEN A 0009-00000377\tSalón\t$111.800,01\t17/7/2026\tMP
-\tCLIENTE\t23/6/2026\tFCV B 0001-00002589\tSalón\t$87.000,00\t23/6/2026\tDÉBITO
-\tCARLOS\t23/6/2026\tFCV B 0001-00002583\tSalón\t$133.590,00\t23/6/2026\tEFECTIVO
33712093469\tBARROS Y DI MATTEO SRL\t11/9/2026\t"F A 0001-00000064\t"\tEmpresa\t$304.678,00\t11/9/2026\tMP
33689238519\tDE BLASI\t8/9/2026\tF A 00001 00000061\tEmpresa\t$1.762.129,05\t9/9/2026\tCHEQUE
30533820383\tASOCIACION CLUB SPORTIVO INDEPENDIENTE RIVADAVIA\t3/9/2026\tF A 00001-00000059\tEmpresa\t$163.600,01\t4/9/2026\tMP
30533820383\tASOCIACION CLUB SPORTIVO INDEPENDIENTE RIVADAVIA\t15/7/2026\tF A 0001-00000028\tEmpresa\t$2.321.035,85\t16-07 y 23-07\tMP
30709107891\tHALPERN SRL\t27/8/2026\tF A 0001-00000053\tEmpresa\t$612.018,00\t4/9/2026\tMP
-\tMARIA\t30/6/2026\tFEN B 0009-00003377\tSalón\t$117.700,00\t30/6/2026\tEFECTIVO
27090617\tEMILIO LAFALLA\t15/9/2026\tFCV B 0001-00003099\tSalón\t$25.000,00\t2/3/2026\tMODO
30710920075\tSIMPLOT ARGENTINA SRL\t9/9/2026\tF A 00001 00000063\tEmpresa\t$477.470,26\t18/9/2026\tCHEQUE
2319\tViña Las Perdices S A\t23/9/2026\tFEN A 0009-00000429\tSalón\t$121.605,00\t-\tANULADA
30710087292\tROLLAND WINE AND CONSULTING SA\t28/6/2026\tF A 0001-00000054       \tEmpresa\t$59.000,13\t8/9/2026\tMP
30710087292\tROLLAND WINE AND CONSULTING SA\t28/6/2026\tF A 0001-00000054       \tEmpresa\t$59.000,13\t8/9/2026\tMP
33710600339\tDESARROLLO MAIPU SOCIEDAD ANONIMA\t17/9/2026\tFA 00001 00000070\tEmpresa\t$60.599,99\t17/9/2026\tMP
30678199997\tPIZZOLON PIETRO\t30/9/2026\tF A 0001 00000089\tEmpresa\t$2.022.822,16\t30/9/2026\tMP
20253491117\tFUNEZ ERNESTO MARTIN\t18/9/2026\tFA Nº 00001 00000074\tEmpresa\t$142.799,99\t18/9/2026\tMP
20253491117\tFUNEZ ERNESTO MARTIN\t17/9/2026\tFA Nº 00001 00000073\tEmpresa\t$323.799,98\t17/9/2026\tMP
30719451973\tARCO DORADO AGRO S.A.S.\t6/10/2026\tF A 00001 00000095\tEmpresa\t$448.700,00\t6/10/2026\tEFECTIVO
30710034407\tALFRIO SRL\t17/9/2026\tF A 00001 00000072\tEmpresa\t$442.299,67\t1/10/2026\tCHEQUE
30713045000\tPREVENCION SALUD S. A. \t17/9/2026\tF A 00001 00000071\tEmpresa\t$431.953,16\t7/10/2026\tMP
30709318329\tVIÑA LAS PERDICES SA\t25/9/2026\tF A 00001 00000083\tEmpresa\t$121.605,00\t2/10/2026\tMP
30683199938\tMULTIMODAL SACIA\t3/11/2026\tF A 00001-00000113\tEmpresa\t$134.400,00\t4/11/2026\tDÉBITO
30999130700\tPODER JUDICIAL MENDOZA\t7/10/2026\tF B 00001-00000003\tEmpresa\t$2.728.600,00\t15/10/2026\tMP
30630053761\tAS. DE MAGISTRADOS MZA\t16/10/2026\tF B 00001-00000006\tEmpresa\t$5.067.400,00\t15/10/2026\tMP
30715336843\tFINCA BANDINI SAU\t16/10/2026\tF A 00001-00000103\tEmpresa\t$527.045,80\t26/10/2026\tMP
30708421592\tBELASCO DE BAQUEDANO\t14/10/2026\tF A 0001-00000098\tEmpresa\t$62.024,60\t14/10/2026\tMP
30719019281\tRED ELECTRIC S.A.S.\t14/10/2026\tF A 0001-00000097\tEmpresa\t$222.466,15\t14/10/2026\tCANJE
3652\tBarros Y Di Matteo S.R.L.\t14/10/2026\tFEN A 0009-00000444\tSalón\t$61.100,00\t19/10/2026\tMP
30707751599\tTERRA PUMPIDA SA\t23/9/2026\tFA Nº 00001 00000082\tEmpresa\t$550.804,02\t30/9/2026\tMP
30707751599\tTERRA PUMPIDA S.A\t23/9/2026\tFA Nº 00001 00000081\tEmpresa\t$297.478,61\t30/9/2026\tMP
-\tFRANCO AUTOMOTORES\t8/10/2026\tR 00001 00004062\tEmpresa\t$403.359,11\t29/10/2026\tMP
30708421592\tBELASCO DE BAQUEDANO S.A.\t22/9/2026\tF A 00001 00000080\tEmpresa\t$62.024,60\t23/9/2026\tMP
30719480876\tPAYUN CONSULTORA AMBIENTAL S.A.S.\t10/10/2026\tF A 00001 00000086\tEmpresa\t$99.825,00\t23/10/2026\tDÉBITO
3071830053\tSVE\t29/9/2026\tF A 00001 00000088\tEmpresa\t$110.242,82\t9/10/2026\tMP
30707258051\tINSTITUTO ZALDIVAR\t30/9/2026\tF A 00001 00000090\tEmpresa\t$228.963,70\t9/10/2026\tMP
30999130638\tMINISTERIO DE GOBIERNO, INFRAESTRUCTURA Y DESARROLLO TERRITORIAL\t24/9/2026\tF B 0001-00000001\tEmpresa\t$2.728.600,34\t24/9/2026\tANULADA
30708697040\tMZA VINEYARDS\t16/9/2026\tF A 00001 00000067\tEmpresa\t$68.483,87\t30/10/2026\tMP
30712293779\tINFAMAC S A \t31/8/2026\tF A 0001-00000056\tEmpresa\t$6.064.087,45\t15/10/2026\tCHEQUE
2013996612\tMorresi Hector Orlando\t3/1/2026\tFEN A 0009-00000245\tSalón\t$24.600,00\t3/1/2026\tEFECTIVO
-\tMorresi Hector Orlando\t24/6/2026\tFEN A 0009-00000361\tSalón\t$26.000,00\t24/9/2206\tEFECTIVO
-\tMorresi Hector Orlando\t28/5/2026\tFEN A 0009-00000340\tSalón\t$25.800,00\t28/5/2026\tEFECTIVO
30719019281\tRED ELECTRICS\t25/9/2026\tF A 00001 00000087\tEmpresa\t$318.134,36\t25/9/2026\tCANJE
30677018670\tFRADINAGUA SRL\t22/9/2026\tF A 00001 00000076\tEmpresa\t$71.763,20\t13/11/2026\tCHEQUE
30677018670\tFRADINAGUA S.R.L.\t15/10/2026\tF A 00001-00000101\tEmpresa\t$104.300,02\t13/11/2026\tCHEQUE
1411\tJOAQUIN NIEVAS\t15/10/2026\tFCV B 0001-00006985\tSalón\t$61.300,00\t15/10/2026\tANULADA
30694346827\tYESOS KNAUF\t8/9/2026\tF A 00001 00000062\tEmpresa\t$2.510.627,28\t30/10/2026\tMP
20368761827\tTURESSO CESAR ANDRES\t15/9/2026\tF A 00001 00000065\tEmpresa\t$703.800,02\t29/9/2026\tMP
30705171218\tAB LOGISTICA\t4/11/2026\tF A 00001-00000114\tEmpresa\t$3.201.583,38\t27/11/2026\tMP
30717256588\tSALJUL SAS\t20/11/2026\tF A 00001-00000125\tEmpresa\t$348.923,01\t20/11/2026\tCHEQUE
30711475776\tBCM CAPITAL MARKETS SA\t19/11/2026\tF A 0001-00000121\tEmpresa\t$411.729,39\t19/11/2026\tMP
30708829206\tARGENCERES S.A.\t3/11/2026\tF A 00001-00000115\tEmpresa\t$489.741,01\t11/11/2026\tMP
30711376433\tRAEL S. A. (YUDICA)\t26/10/2026\tF A 00001 00000110\tEmpresa\t$355.100,02\t16/11/2026\tEFECTIVO
3069499475\tDON CAYETANO S.A.\t26/10/2026\tF A 00001-00000108\tEmpresa\t$328.799,97\t11/11/2026\tCHEQUE
30716742497\tRMC FOTOCOPIADORAS S.A.S\t27/10/2026\tF A 00001 00000111\tEmpresa\t$176.762,12\t27/10/2026\tDÉBITO
30536216584\tFUNDACION UNIVERSIDAD CATOLICA ARGENTINA\t25/9/2026\tFA Nº 00002 0000005\tEmpresa\t$819.500,10\t28/9/2026\tMP
3566\tGrand Bar S.a\t9/9/2026\tFEN A 0009-00000409\tSalón\t$116.300,00\t9/9/2026\tANULADA
30707751599\tTERRA PUMPIDA\t11/9/2026\tF A 00001 00000060\tEmpresa\t$353.634,64\t5/10/2026\tMP
33689238519\tDE BLASI SA\t22/9/2026\tF A 00001 00000078\tEmpresa\t$97.516,32\t22/10/2026\tCHEQUE
30672016335\tTRANSPORTE MORTALONI\t26/10/2026\tF A 00001 00000109\tEmpresa\t$193.600,02\t26/10/2026\tMP
30712455388\tSOLUCIONES LOGISTICAS OVERLAND S.A.\t20/8/2026\tF A 0001-00000048\tEmpresa\t$412.677,00\t20/8/2026\tCHEQUE
23149624619\tGimenez Angel Omar\t3/10/2026\tF B 00001 00000002\tEmpresa\t$206.829,66\t3/10/2026\tEFECTIVO
20237120079\tROSELLO MAURICIO HERNAN\t22/9/2026\tF A 00001 00000077\tEmpresa\t$154.200,17\t22/9/2026\tCRÉDITO
30719371902\tRIVER BIRDS S.A.S\t19/10/2026\tFA Nº 00002 00000009\tEmpresa\t$387.327,68\t19/10/2026\tMP
30719547253\tGIPOT INTERNACIONAL SA\t29/9/2026\tFA Nº 00002 00000007\tEmpresa\t$759.053,03\t26/9/2026\tCRÉDITO
2022614881\tSUCESION DE LOMBARDO ANTONIO\t18/9/2026\tF A 00001 00000075\tEmpresa\t$583.400,01\t18/9/2026\tEFECTIVO
30719399963\tFENICIA S.A.S.\t27/8/2026\tFA 0002-00000004\tEmpresa\t$365.584,37\t28/8/2026\tMP
30700740796\tM D AUTOELEVADORES Y EQUIPOS SRL\t16/9/2026\tF A 00001 00000066\tEmpresa\t$74.415,00\t16/9/2026\tANULADA
30694346827\tYESOS KNAUF GMBH SUC. EMP. EXT \t24/8/2026\tF  A 001_00001_00000049\tEmpresa\t$3.223.052,97\t9/10/2026\tMP
33716508299\tBYRNE CONSTRUCCIONES S.A.S\t25/8/2026\tF A  0001-00000051\tEmpresa\t$65.000,00\t25/8/2026\tEFECTIVO
30716613417\tTECNOLOGIA GRAFICA S R L\t27/11/2026\tF A 00001 00000129\tEmpresa\t$411.400,00\t1/12/2026\tMP`;

const stripAccents = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

/**
 * Parsea una línea TSV/CSV respetando comillas dobles que contengan tabuladores o separadores
 * (ej. `"F A 0001-00000064\t"` en exportaciones de Google Sheets / Excel).
 */
export const parseDelimitedLine = (line: string, delimiter: string): string[] => {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
};

export interface ComprobanteStructuralKey {
  exactKey: string;
  familyKey: string; // e.g. F|A|1|74, FEN|A|9|260, FCV|B|1|2659, R||1|4062
  looseInvoiceKey: string; // e.g. A|1|74 (permite cruzar F/FA/FCV cuando el origen coincide)
}

/**
 * Extrae claves canónicas de comprobante que absorben variaciones reales de carga:
 * - `F A 0001-00000043`, `F A 00001 00000061`, `FA Nº 00001 00000074`, `FA 0002-00000004`,
 * - `FA Nº 00002 0000005` (sin cero adelante), `F  A 001_00001_00000049` (con prefijo 001_),
 * - `"F A 0001-00000064\t"` (comillas + tab final).
 */
export const extractComprobanteStructuralKey = (raw?: string): ComprobanteStructuralKey => {
  const cleanedRaw = String(raw || '')
    .replace(/["'`]/g, '')
    .replace(/[\t\r\n]+/g, ' ')
    .trim();
  const exactKey = normalizeComprobanteKey(cleanedRaw);
  if (!exactKey) {
    return { exactKey: '', familyKey: '', looseInvoiceKey: '' };
  }

  const norm = stripAccents(cleanedRaw)
    .replace(/\bN[O°º.]*\b/g, ' ')
    .replace(/[_/]+/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Detectar familia de documento
  let family = 'F';
  if (/^FEN\b/.test(norm)) family = 'FEN';
  else if (/^FCV\b/.test(norm)) family = 'FCV';
  else if (/^NC\b/.test(norm)) family = 'NC';
  else if (/^ND\b/.test(norm)) family = 'ND';
  else if (/^(REM|REC|R)\b/.test(norm)) family = 'R';
  else if (/^(F|FA|FB|FC|FAC|FCE)\b/.test(norm)) family = 'F';

  // Detectar letra A / B / C (soporta "FA", "FB", "F A", "FCV B", "FEN A")
  let letter = '';
  const mergedLetterMatch = norm.match(/^(?:F|FA|FB|FC|FAC|FCE|FCV|FEN|NC|ND)\s*([ABC])\b/);
  if (mergedLetterMatch) {
    letter = mergedLetterMatch[1];
  } else if (/^FA\b/.test(norm)) {
    letter = 'A';
  } else if (/^FB\b/.test(norm)) {
    letter = 'B';
  } else if (/^FC\b/.test(norm)) {
    letter = 'C';
  }

  // Extraer bloques numéricos; si hay 3 (ej. 001_00001_00000049), usar los últimos 2 (ptoVta + numero)
  const digitGroups = norm.match(/\d+/g) || [];
  let ptoVta = 0;
  let num = 0;
  if (digitGroups.length >= 2) {
    ptoVta = parseInt(digitGroups[digitGroups.length - 2], 10) || 0;
    num = parseInt(digitGroups[digitGroups.length - 1], 10) || 0;
  } else if (digitGroups.length === 1) {
    num = parseInt(digitGroups[0], 10) || 0;
  }

  if (num <= 0) {
    return { exactKey, familyKey: exactKey, looseInvoiceKey: exactKey };
  }

  const familyKey = `${family}|${letter}|${ptoVta}|${num}`;
  const looseFamily = family === 'FEN' || family === 'R' || family === 'NC' || family === 'ND' ? family : 'FACT';
  const looseInvoiceKey = `${looseFamily}|${letter}|${ptoVta}|${num}`;
  return { exactKey, familyKey, looseInvoiceKey };
};

export const normalizeMasterPaymentMethod = (
  raw: string
): { kind: MasterPaymentKind; canonical: string } | null => {
  const norm = stripAccents(raw);
  if (!norm) return null;
  if (norm.includes('ANULAD')) return { kind: 'anulada', canonical: 'ANULADA' };
  if (norm.includes('CANJE')) return { kind: 'canje', canonical: 'CANJE' };

  const bucket = classifySalesPaymentBucket(norm);
  if (!bucket || bucket === 'cuentaCorriente') return null;
  const labelMap: Record<Exclude<SalesPaymentBucket, 'cuentaCorriente'>, string> = {
    efectivo: 'EFECTIVO',
    debito: 'DEBITO',
    credito: 'CREDITO',
    mercadoPago: 'MERCADO PAGO',
    modo: 'MODO',
    cheque: 'CHEQUE',
  };
  return { kind: bucket, canonical: labelMap[bucket] };
};

/**
 * Parsea la fecha de pago de la planilla maestra respetando fechas exactas,
 * corrigiendo años tipeados como `2206` -> `2026` y soportando pagos en dos fechas (`16-07 y 23-07`).
 */
export const parseMasterPaymentDate = (
  rawDate: string,
  fallbackInvoiceIso: string
): { display: string; iso: string; mesAnioPago: string } => {
  const trimmed = String(rawDate || '').trim();
  if (!trimmed || trimmed === '-') {
    return { display: '-', iso: '', mesAnioPago: '-' };
  }

  // Corregir tipeo obvio de año transpuesto (ej. 24/9/2206 -> 24/9/2026)
  const fixedYearRaw = trimmed.replace(/(\b\d{1,2}[/-]\d{1,2}[/-])220(\d\b)/, '$1202$2');
  const isSingleDate =
    /^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(fixedYearRaw) ||
    /^\d{4}-\d{2}-\d{2}$/.test(fixedYearRaw);
  if (isSingleDate) {
    const directIso = parseFlexDateToIso(fixedYearRaw);
    if (directIso) {
      return {
        display: toSalesDisplayDate(directIso),
        iso: directIso,
        mesAnioPago: formatSalesMesAnioPago(directIso),
      };
    }
  }

  // Soportar textos con múltiples fechas parciales sin año (ej. "16-07 y 23-07")
  const partialMatches = Array.from(fixedYearRaw.matchAll(/(\d{1,2})[/-](\d{1,2})(?!\d)/g));
  if (partialMatches.length > 0) {
    const last = partialMatches[partialMatches.length - 1];
    const day = parseInt(last[1], 10);
    const month = parseInt(last[2], 10);
    const yearMatch = fallbackInvoiceIso.match(/^(\d{4})-/);
    const year = yearMatch ? parseInt(yearMatch[1], 10) : new Date().getFullYear();
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      return {
        display: fixedYearRaw,
        iso,
        mesAnioPago: formatSalesMesAnioPago(iso),
      };
    }
  }

  return { display: fixedYearRaw, iso: '', mesAnioPago: '-' };
};

export const parseHistorialPagosMasterText = (
  rawText: string
): { entries: MasterHistorialPagoEntry[]; duplicateRowsSkipped: number } => {
  const lines = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);

  if (lines.length === 0) {
    return { entries: [], duplicateRowsSkipped: 0 };
  }

  // Detectar separador predominante (TSV de Google Sheets/Excel, ; o ,)
  const firstLine = lines[0];
  const delimiter = firstLine.includes('\t')
    ? '\t'
    : firstLine.includes(';')
    ? ';'
    : ',';

  let headerIdx = 0;
  let colMap = {
    cuit: 0,
    cliente: 1,
    fechaFactura: 2,
    comprobante: 3,
    origen: 4,
    monto: 5,
    fechaPago: 6,
    medioPago: 7,
  };

  for (let i = 0; i < Math.min(5, lines.length); i += 1) {
    const cells = parseDelimitedLine(lines[i], delimiter).map(stripAccents);
    const compCol =
      cells.findIndex((c) => c.includes('COMPROBANTE')) >= 0
        ? cells.findIndex((c) => c.includes('COMPROBANTE'))
        : cells.findIndex((c) => c.includes('FACTURA') && !c.includes('FECHA'));
    const medioCol = cells.findIndex(
      (c) => (c.includes('MEDIO') || c.includes('FORMA') || c.includes('MODO')) && !c.includes('FECHA')
    );
    if (compCol >= 0 && cells.some((c) => c.includes('CLIENTE') || c.includes('CUIT'))) {
      headerIdx = i + 1;
      const findCol = (matcher: (c: string) => boolean, fallback: number) => {
        const idx = cells.findIndex(matcher);
        return idx >= 0 ? idx : fallback;
      };
      colMap = {
        cuit: findCol((c) => c.includes('CUIT'), 0),
        cliente: findCol((c) => c.includes('CLIENTE'), 1),
        fechaFactura: findCol((c) => c.includes('FECHA') && c.includes('FACT'), 2),
        comprobante: compCol,
        origen: findCol((c) => c.includes('ORIGEN'), 4),
        monto: findCol((c) => c.includes('MONTO') || c.includes('IMPORTE') || c.includes('TOTAL'), 5),
        fechaPago: findCol((c) => c.includes('FECHA') && c.includes('PAGO'), 6),
        medioPago: medioCol >= 0 ? medioCol : 7,
      };
      break;
    }
  }

  const seenKeys = new Set<string>();
  let duplicateRowsSkipped = 0;
  const entries: MasterHistorialPagoEntry[] = [];

  for (let i = headerIdx; i < lines.length; i += 1) {
    const cells = parseDelimitedLine(lines[i], delimiter);
    const rawComp = (cells[colMap.comprobante] || '').replace(/["'`]/g, '').trim();
    const rawMedio = (cells[colMap.medioPago] || '').trim();
    if (!rawComp || !rawMedio) continue;

    const method = normalizeMasterPaymentMethod(rawMedio);
    if (!method) continue;

    const rawOrigen = stripAccents(cells[colMap.origen] || '');
    const origen: SalesClientType = rawOrigen.includes('SALON') ? 'Salón' : 'Empresa';

    const structKey = extractComprobanteStructuralKey(rawComp);
    const dedupKey = `${structKey.familyKey || structKey.exactKey}|${origen}|${method.canonical}`;
    if (seenKeys.has(dedupKey)) {
      duplicateRowsSkipped += 1;
      continue;
    }
    seenKeys.add(dedupKey);

    const rawFechaFactura = (cells[colMap.fechaFactura] || '').trim();
    const fechaFacturaIso = parseFlexDateToIso(rawFechaFactura);
    const fechaFactura = fechaFacturaIso ? toSalesDisplayDate(fechaFacturaIso) : rawFechaFactura || '-';

    const payDate = parseMasterPaymentDate(cells[colMap.fechaPago] || '', fechaFacturaIso);
    const monto = round2(Math.abs(parseArgAmount(cells[colMap.monto] || '0')));

    entries.push({
      id: `hist-master-${(structKey.familyKey || structKey.exactKey).replace(/[^A-Z0-9]+/gi, '_').toLowerCase()}`,
      cuit: (cells[colMap.cuit] || '-').trim() || '-',
      cliente: (cells[colMap.cliente] || 'Consumidor Final').trim() || 'Consumidor Final',
      fechaFactura,
      fechaFacturaIso,
      comprobante: rawComp.replace(/\s+/g, ' ').trim(),
      origen,
      monto,
      fechaPagoDisplay: payDate.display,
      fechaPagoIso: payDate.iso,
      mesAnioPago: payDate.mesAnioPago,
      medioPagoRaw: rawMedio,
      medioPagoCanonical: method.canonical,
      paymentKind: method.kind,
    });
  }

  return { entries, duplicateRowsSkipped };
};

const describeCurrentRow = (r: SalesGeneralRow): string => {
  const parts: string[] = [];
  if (Math.abs(Number(r.efectivo) || 0) > 0.01) parts.push('EFECTIVO');
  if (Math.abs(Number(r.debito) || 0) > 0.01) parts.push('DEBITO');
  if (Math.abs(Number(r.credito) || 0) > 0.01) parts.push('CREDITO');
  if (Math.abs(Number(r.mercadoPago) || 0) > 0.01) parts.push('MERCADO PAGO');
  if (Math.abs(Number(r.modo) || 0) > 0.01) parts.push('MODO');
  if (Math.abs(Number(r.cuentaCorriente) || 0) > 0.01) parts.push('CTA CTE');
  if (Math.abs(Number(r.cheque) || 0) > 0.01) parts.push('CHEQUE');
  const payLabel = parts.length > 0 ? parts.join(' + ') : 'SIN MEDIO';
  return `${payLabel} (${r.fechaPago || '-'})`;
};

interface MasterLookupIndex {
  byExact: Map<string, MasterHistorialPagoEntry>;
  byFamilyAndOrigen: Map<string, MasterHistorialPagoEntry>;
  byFamily: Map<string, MasterHistorialPagoEntry>;
  byLooseAndOrigen: Map<string, MasterHistorialPagoEntry>;
}

const buildMasterLookupIndex = (entries: MasterHistorialPagoEntry[]): MasterLookupIndex => {
  const byExact = new Map<string, MasterHistorialPagoEntry>();
  const byFamilyAndOrigen = new Map<string, MasterHistorialPagoEntry>();
  const byFamily = new Map<string, MasterHistorialPagoEntry>();
  const byLooseAndOrigen = new Map<string, MasterHistorialPagoEntry>();

  entries.forEach((entry) => {
    const k = extractComprobanteStructuralKey(entry.comprobante);
    if (k.exactKey && !byExact.has(k.exactKey)) byExact.set(k.exactKey, entry);
    if (k.familyKey) {
      const famOrig = `${k.familyKey}|${entry.origen}`;
      if (!byFamilyAndOrigen.has(famOrig)) byFamilyAndOrigen.set(famOrig, entry);
      if (!byFamily.has(k.familyKey)) byFamily.set(k.familyKey, entry);
    }
    if (k.looseInvoiceKey) {
      const looseOrig = `${k.looseInvoiceKey}|${entry.origen}`;
      if (!byLooseAndOrigen.has(looseOrig)) byLooseAndOrigen.set(looseOrig, entry);
    }
  });

  return { byExact, byFamilyAndOrigen, byFamily, byLooseAndOrigen };
};

export const matchMasterEntry = (
  index: MasterLookupIndex,
  comprobante: string,
  origen?: SalesClientType
): MasterHistorialPagoEntry | null => {
  const k = extractComprobanteStructuralKey(comprobante);
  if (!k.exactKey) return null;

  const exact = index.byExact.get(k.exactKey);
  if (exact) return exact;

  if (k.familyKey && origen) {
    const famOrig = index.byFamilyAndOrigen.get(`${k.familyKey}|${origen}`);
    if (famOrig) return famOrig;
  }

  if (k.familyKey) {
    const fam = index.byFamily.get(k.familyKey);
    if (fam) return fam;
  }

  if (k.looseInvoiceKey && origen) {
    const looseOrig = index.byLooseAndOrigen.get(`${k.looseInvoiceKey}|${origen}`);
    if (looseOrig) return looseOrig;
  }

  return null;
};

/**
 * Construye el plan atómico de sincronización contra la planilla oficial de Historial de Pagos:
 * 1. Base_General: deja CADA factura coincidente exactamente con el mismo medio de pago y fecha de pago
 *    (y elimina de Base_General las facturas marcadas ANULADA). No toca ninguna otra factura.
 * 2. Historial_Cobros: actualiza o agrega cada registro de la planilla con medioPago y fechaPago exactos.
 * 3. Cuenta_Corriente Activas: limpia cualquier deuda que figure paga o ANULADA en la planilla.
 */
export const planApplyHistorialPagosMaster = (params: {
  rawMasterText: string;
  batches: SalesBatchRecord[];
  historialCobros: SalesHistorialCobroRecord[];
  cuentaCorriente: SalesCuentaCorrienteRecord[];
  actorName: string;
  now?: Date;
}): ApplyHistorialPagosMasterPlan => {
  const { rawMasterText, batches, historialCobros, cuentaCorriente, actorName, now = new Date() } = params;
  const nowIso = now.toISOString();

  const { entries, duplicateRowsSkipped } = parseHistorialPagosMasterText(rawMasterText);
  const index = buildMasterLookupIndex(entries);

  const batchesToUpdate: SalesBatchRecord[] = [];
  const batchIdsToDelete: string[] = [];

  const matchedEntryState = new Map<
    string,
    {
      rowsMatched: number;
      rowsUpdated: number;
      rowsVoided: number;
      previousLabels: Set<string>;
    }
  >();

  let baseRowsToUpdate = 0;
  let voidedRowsRemovedFromBase = 0;

  (batches || []).forEach((batch) => {
    let batchChanged = false;
    const nextRows: SalesGeneralRow[] = [];

    (batch.rows || []).forEach((row) => {
      const entry = matchMasterEntry(index, row.factura, row.tipoCliente);
      if (!entry) {
        nextRows.push(row);
        return;
      }

      const st = matchedEntryState.get(entry.id) || {
        rowsMatched: 0,
        rowsUpdated: 0,
        rowsVoided: 0,
        previousLabels: new Set<string>(),
      };
      st.rowsMatched += 1;
      st.previousLabels.add(describeCurrentRow(row));
      matchedEntryState.set(entry.id, st);

      if (entry.paymentKind === 'anulada') {
        batchChanged = true;
        st.rowsVoided += 1;
        voidedRowsRemovedFromBase += 1;
        // Se elimina de Base_General porque está ANULADA
        return;
      }

      const curEf = Number(row.efectivo) || 0;
      const curDb = Number(row.debito) || 0;
      const curCr = Number(row.credito) || 0;
      const curMp = Number(row.mercadoPago) || 0;
      const curMd = Number(row.modo) || 0;
      const curCc = Number(row.cuentaCorriente) || 0;
      const curCh = Number(row.cheque) || 0;
      const sumBuckets = round2(curEf + curDb + curCr + curMp + curMd + curCc + curCh);
      const rowAmount = round2(Number(row.total) || sumBuckets);

      const expected = {
        efectivo: entry.paymentKind === 'efectivo' ? rowAmount : 0,
        debito: entry.paymentKind === 'debito' ? rowAmount : 0,
        credito: entry.paymentKind === 'credito' ? rowAmount : 0,
        mercadoPago: entry.paymentKind === 'mercadoPago' ? rowAmount : 0,
        modo: entry.paymentKind === 'modo' ? rowAmount : 0,
        cuentaCorriente: 0,
        cheque: entry.paymentKind === 'cheque' ? rowAmount : 0,
      };

      const paymentDiffers =
        Math.abs(curCc) > 0.5 ||
        Math.abs(curEf - expected.efectivo) > 0.5 ||
        Math.abs(curDb - expected.debito) > 0.5 ||
        Math.abs(curCr - expected.credito) > 0.5 ||
        Math.abs(curMp - expected.mercadoPago) > 0.5 ||
        Math.abs(curMd - expected.modo) > 0.5 ||
        Math.abs(curCh - expected.cheque) > 0.5;

      const curPayIso = row.paymentDateIso || parseFlexDateToIso(row.fechaPago || '');
      const curPayDisplay = (row.fechaPago || '-').trim() || '-';
      const dateDiffers = entry.fechaPagoIso
        ? curPayIso !== entry.fechaPagoIso || curPayDisplay !== entry.fechaPagoDisplay
        : curPayDisplay !== entry.fechaPagoDisplay;

      if (!paymentDiffers && !dateDiffers) {
        nextRows.push(row);
        return;
      }

      batchChanged = true;
      st.rowsUpdated += 1;
      baseRowsToUpdate += 1;

      nextRows.push({
        ...row,
        efectivo: expected.efectivo,
        debito: expected.debito,
        credito: expected.credito,
        mercadoPago: expected.mercadoPago,
        modo: expected.modo,
        cuentaCorriente: 0,
        cheque: expected.cheque,
        total: rowAmount,
        paymentDateIso: entry.fechaPagoIso,
        fechaPago: entry.fechaPagoDisplay,
        mesAnioPago: entry.mesAnioPago,
      });
    });

    if (batchChanged) {
      if (nextRows.length === 0) {
        batchIdsToDelete.push(batch.id);
      } else {
        batchesToUpdate.push({
          ...batch,
          rows: nextRows,
          updatedAt: nowIso,
        });
      }
    }
  });

  // 2. Sincronizar Historial_Cobros (actualizar existentes o agregar los que falten de la planilla)
  const existingHistByKey = new Map<string, SalesHistorialCobroRecord>();
  (historialCobros || []).forEach((h) => {
    const k = extractComprobanteStructuralKey(h.comprobante);
    if (k.exactKey && !existingHistByKey.has(k.exactKey)) existingHistByKey.set(k.exactKey, h);
    if (k.familyKey) {
      const famOrig = `${k.familyKey}|${h.origen}`;
      if (!existingHistByKey.has(famOrig)) existingHistByKey.set(famOrig, h);
      if (!existingHistByKey.has(k.familyKey)) existingHistByKey.set(k.familyKey, h);
    }
    if (k.looseInvoiceKey) {
      const looseOrig = `${k.looseInvoiceKey}|${h.origen}`;
      if (!existingHistByKey.has(looseOrig)) existingHistByKey.set(looseOrig, h);
    }
  });

  const historialToSave: SalesHistorialCobroRecord[] = [];
  entries.forEach((entry) => {
    const k = extractComprobanteStructuralKey(entry.comprobante);
    const existing =
      existingHistByKey.get(k.exactKey) ||
      existingHistByKey.get(`${k.familyKey}|${entry.origen}`) ||
      existingHistByKey.get(k.familyKey) ||
      existingHistByKey.get(`${k.looseInvoiceKey}|${entry.origen}`);

    const targetRecordType: 'cobro' | 'anulada' =
      entry.paymentKind === 'anulada' ? 'anulada' : 'cobro';

    const alreadySynced =
      existing &&
      existing.medioPago === entry.medioPagoCanonical &&
      (existing.recordType || 'cobro') === targetRecordType &&
      (existing.fechaPago || '-') === entry.fechaPagoDisplay &&
      (existing.fechaPagoIso || '') === entry.fechaPagoIso;

    if (!alreadySynced) {
      historialToSave.push({
        id: existing ? existing.id : entry.id,
        cuit: entry.cuit !== '-' ? entry.cuit : existing?.cuit || '-',
        cliente: entry.cliente || existing?.cliente || 'Consumidor Final',
        fechaFactura: entry.fechaFactura || existing?.fechaFactura || '-',
        fechaFacturaIso: entry.fechaFacturaIso || existing?.fechaFacturaIso || '',
        comprobante: existing?.comprobante || entry.comprobante,
        origen: entry.origen,
        monto: entry.monto > 0 ? entry.monto : existing?.monto || 0,
        fechaPago: entry.fechaPagoDisplay,
        fechaPagoIso: entry.fechaPagoIso,
        medioPago: entry.medioPagoCanonical,
        recordType: targetRecordType,
        ...(targetRecordType === 'anulada'
          ? { voidReason: existing?.voidReason || 'Anulada según planilla oficial de Historial de Pagos' }
          : {}),
        observaciones: existing?.observaciones || '',
        settledBy: existing?.settledBy || actorName,
        settledAt: existing?.settledAt || nowIso,
      });
    }
  });

  // 3. Limpiar de Cuenta_Corriente Activas las facturas que figuran cobradas o anuladas en la planilla
  const ccIdsToDelete: string[] = [];
  (cuentaCorriente || []).forEach((cc) => {
    const matched = matchMasterEntry(index, cc.comprobante, cc.origen);
    if (matched) {
      ccIdsToDelete.push(cc.id);
    }
  });

  // 4. Armar reporte por factura
  let baseInvoicesToUpdate = 0;
  let voidedInvoicesRemovedFromBase = 0;
  let alreadyExactInvoices = 0;
  let notFoundInBaseCount = 0;

  const reports: MasterReconcileInvoiceReport[] = entries.map((entry) => {
    const st = matchedEntryState.get(entry.id);
    const newBaseSummary =
      entry.paymentKind === 'anulada'
        ? 'ELIMINAR DE BASE_GENERAL (ANULADA)'
        : `${entry.medioPagoCanonical} (${entry.fechaPagoDisplay})`;

    if (!st || st.rowsMatched === 0) {
      notFoundInBaseCount += 1;
      return {
        comprobante: entry.comprobante,
        cliente: entry.cliente,
        origen: entry.origen,
        monto: entry.monto,
        medioPagoCanonical: entry.medioPagoCanonical,
        paymentKind: entry.paymentKind,
        fechaPagoDisplay: entry.fechaPagoDisplay,
        status: 'not_found_in_base',
        matchedRowsCount: 0,
        previousBaseSummary: 'No está en Base_General',
        newBaseSummary,
      };
    }

    const prevSummary = Array.from(st.previousLabels).join(' / ');

    if (st.rowsVoided > 0) {
      voidedInvoicesRemovedFromBase += 1;
      return {
        comprobante: entry.comprobante,
        cliente: entry.cliente,
        origen: entry.origen,
        monto: entry.monto,
        medioPagoCanonical: entry.medioPagoCanonical,
        paymentKind: entry.paymentKind,
        fechaPagoDisplay: entry.fechaPagoDisplay,
        status: 'void_base',
        matchedRowsCount: st.rowsMatched,
        previousBaseSummary: prevSummary,
        newBaseSummary,
      };
    }

    if (st.rowsUpdated > 0) {
      baseInvoicesToUpdate += 1;
      return {
        comprobante: entry.comprobante,
        cliente: entry.cliente,
        origen: entry.origen,
        monto: entry.monto,
        medioPagoCanonical: entry.medioPagoCanonical,
        paymentKind: entry.paymentKind,
        fechaPagoDisplay: entry.fechaPagoDisplay,
        status: 'update_base',
        matchedRowsCount: st.rowsMatched,
        previousBaseSummary: prevSummary,
        newBaseSummary,
      };
    }

    alreadyExactInvoices += 1;
    return {
      comprobante: entry.comprobante,
      cliente: entry.cliente,
      origen: entry.origen,
      monto: entry.monto,
      medioPagoCanonical: entry.medioPagoCanonical,
      paymentKind: entry.paymentKind,
      fechaPagoDisplay: entry.fechaPagoDisplay,
      status: 'already_exact',
      matchedRowsCount: st.rowsMatched,
      previousBaseSummary: prevSummary,
      newBaseSummary,
    };
  });

  return {
    entries,
    duplicateRowsSkipped,
    batchesToUpdate,
    batchIdsToDelete,
    historialToSave,
    ccIdsToDelete,
    reports,
    stats: {
      totalMasterInvoices: entries.length,
      baseInvoicesToUpdate,
      baseRowsToUpdate,
      voidedInvoicesRemovedFromBase,
      voidedRowsRemovedFromBase,
      alreadyExactInvoices,
      notFoundInBaseCount,
      historialToUpsertCount: historialToSave.length,
      activeCCToClearCount: ccIdsToDelete.length,
    },
  };
};
