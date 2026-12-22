import {
  DirectCostAllocation,
  DirectCostProductAllocation,
  ExpenseCostNature,
  ExpenseInvoiceRecord,
  ExpenseInvoiceRole,
  ExpenseType,
  PriceListItem,
  SupplierCostProfile,
} from '../types';
import { buildDirectCostAllocation } from './directCostingEngine';
import { inferAccountCodeForCategory } from './accountingEngine';

export function normalizeSupplierProfileKey(name: string): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeCuitDigits(cuit?: string): string {
  return String(cuit || '').replace(/\D/g, '');
}

export function buildSupplierProfileId(supplierName: string): string {
  const key = normalizeSupplierProfileKey(supplierName).replace(/\s+/g, '-');
  return key ? `sup-prof-${key.slice(0, 60)}` : `sup-prof-${Date.now()}`;
}

/**
 * Busca el perfil parametrizado de un proveedor por CUIT o por nombre normalizado.
 */
export function findSupplierCostProfile(
  profiles: SupplierCostProfile[],
  supplierName?: string,
  cuit?: string
): SupplierCostProfile | undefined {
  if (!Array.isArray(profiles) || profiles.length === 0) return undefined;
  const cuitDigits = normalizeCuitDigits(cuit);
  if (cuitDigits.length >= 10) {
    const byCuit = profiles.find((p) => normalizeCuitDigits(p.cuit) === cuitDigits);
    if (byCuit) return byCuit;
  }
  const targetKey = normalizeSupplierProfileKey(supplierName || '');
  if (!targetKey) return undefined;
  const exact = profiles.find((p) => normalizeSupplierProfileKey(p.supplierName) === targetKey);
  if (exact) return exact;
  return profiles.find((p) => {
    const pk = normalizeSupplierProfileKey(p.supplierName);
    return pk.length >= 4 && (targetKey.includes(pk) || pk.includes(targetKey));
  });
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const parsed = new Date(`${isoDate}T12:00:00Z`);
  if (isNaN(parsed.getTime())) return isoDate;
  parsed.setUTCDate(parsed.getUTCDate() + Math.round(Number(days) || 0));
  return parsed.toISOString().split('T')[0];
}

export interface AppliedSupplierDefaults {
  invoiceRole: ExpenseInvoiceRole;
  invoiceType?: string;
  category: string;
  costType: ExpenseType;
  costNature: ExpenseCostNature;
  branch?: string;
  dueDate?: string;
  paymentMethod?: string;
  accountCode?: string;
  excludeVat21: boolean;
  cuit?: string;
}

export function applySupplierProfileDefaults(
  profile: SupplierCostProfile,
  issueDate: string
): AppliedSupplierDefaults {
  const termDays =
    typeof profile.defaultPaymentTermDays === 'number' && !isNaN(profile.defaultPaymentTermDays)
      ? Math.max(0, profile.defaultPaymentTermDays)
      : undefined;

  return {
    invoiceRole: profile.defaultInvoiceRole || 'gasto_servicio',
    invoiceType: profile.defaultInvoiceType || undefined,
    category: profile.defaultCategory || 'Otros Gastos',
    costType: profile.defaultCostType || 'Variable',
    costNature: profile.defaultCostNature || (profile.defaultInvoiceRole === 'transporte_flete' ? 'directo' : 'indirecto'),
    branch: profile.defaultBranch || undefined,
    dueDate: termDays !== undefined && issueDate ? addDaysToIsoDate(issueDate, termDays) : undefined,
    paymentMethod: profile.defaultPaymentMethod || undefined,
    accountCode:
      profile.defaultAccountCode ||
      inferAccountCodeForCategory(profile.defaultCategory, profile.defaultInvoiceRole),
    excludeVat21: Boolean(profile.defaultExcludeVat21),
    cuit: profile.cuit || undefined,
  };
}

/**
 * Construye una etiqueta legible de una factura de compra para referenciarla desde un flete.
 */
export function formatPurchaseInvoiceLabel(inv: ExpenseInvoiceRecord): string {
  const totalUnits = (inv.purchasedItems || []).reduce((acc, p) => acc + (Number(p.units) || 0), 0);
  const itemsLabel = totalUnits > 0 ? ` · ${totalUnits} u.` : '';
  return `${inv.invoiceType || 'Factura'} #${inv.invoiceNumber || inv.id.slice(-6)} · ${inv.supplierOrEntity}${itemsLabel}`;
}

/**
 * Vincula una factura de transporte/flete a una factura de compra puntual:
 * prorratea el costo del transporte (neto de IVA 21% si corresponde) EXCLUSIVAMENTE
 * entre los productos incluidos en esa factura de compra.
 */
export function buildFreightAllocationFromPurchaseInvoice(params: {
  freightAmount: number;
  freightSupplierOrConcept: string;
  purchaseInvoice: ExpenseInvoiceRecord;
  excludeVat21: boolean;
}): { ok: boolean; allocation?: DirectCostAllocation; error?: string; label?: string } {
  const items = (params.purchaseInvoice.purchasedItems || []).filter(
    (p) => Number(p.units) > 0 && (p.priceItemId || p.code)
  );
  if (items.length === 0) {
    return {
      ok: false,
      error:
        'La factura de compra seleccionada todavía no tiene productos cargados. Editá esa factura para cargar los productos y cantidades recibidas.',
    };
  }
  const totalUnits = items.reduce((acc, p) => acc + (Number(p.units) || 0), 0);
  if (!(totalUnits > 0)) {
    return {
      ok: false,
      error: 'La factura de compra seleccionada no tiene unidades válidas (> 0).',
    };
  }
  const label = formatPurchaseInvoiceLabel(params.purchaseInvoice);
  const allocation = buildDirectCostAllocation({
    amount: Math.max(0, Number(params.freightAmount) || 0),
    scope: 'products',
    transportOrConcept: params.freightSupplierOrConcept.trim() || 'Transporte / Flete',
    products: items,
    linkedPurchaseInvoiceId: params.purchaseInvoice.id,
    linkedPurchaseInvoiceLabel: label,
    totalUnits,
    excludeVat21: params.excludeVat21,
  });
  return { ok: true, allocation, label };
}

/**
 * Empareja ítems escaneados por IA contra la lista de precios del catálogo.
 */
export function matchScannedItemsToPriceList(
  scannedItems: Array<{ code?: string; description?: string; quantity?: number; unitPrice?: number }>,
  priceItems: PriceListItem[]
): DirectCostProductAllocation[] {
  const norm = (s: string) =>
    String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');

  const byCode = new Map<string, PriceListItem>();
  priceItems.forEach((p) => {
    const k = norm(p.code);
    if (k) byCode.set(k, p);
  });

  const out: DirectCostProductAllocation[] = [];
  for (const row of scannedItems || []) {
    const qty = Math.max(0, Number(row.quantity) || 0);
    if (!(qty > 0)) continue;
    const rawCode = String(row.code || '').trim();
    const rawDesc = String(row.description || '').trim();
    const codeKey = norm(rawCode);

    let matched: PriceListItem | undefined = codeKey ? byCode.get(codeKey) : undefined;
    if (!matched && rawDesc) {
      const descNorm = norm(rawDesc);
      matched = priceItems.find((p) => {
        const pn = norm(p.name);
        return pn.length >= 6 && (descNorm.includes(pn) || pn.includes(descNorm));
      });
    }

    out.push({
      priceItemId: matched ? matched.id : `scanned-${codeKey || out.length + 1}`,
      code: matched ? matched.code : rawCode || `ITEM-${out.length + 1}`,
      name: matched ? matched.name : rawDesc || rawCode || 'Artículo escaneado',
      units: qty,
      ...(typeof row.unitPrice === 'number' && row.unitPrice > 0 ? { unitPrice: row.unitPrice } : {}),
    });
  }
  return out;
}

// --- IMPORTACIÓN MASIVA DESDE EXCEL PARA FACTURAS NO-MERCADERÍA (SERVICIOS / GASTOS) ---

export interface BulkInvoiceRowDraft {
  rowIndex: number;
  invoiceType: string;
  invoiceNumber: string;
  supplierOrEntity: string;
  cuit: string;
  category: string;
  costType: ExpenseType;
  costNature: ExpenseCostNature;
  branch: string;
  issueDate: string;
  dueDate: string;
  amount: number;
  status: 'pendiente' | 'pagada';
  paymentMethod: string;
  accountCode: string;
  notes: string;
  profileApplied: boolean;
  isDuplicate?: boolean;
  duplicateOfLabel?: string;
  warnings: string[];
  error?: string;
}

export function normalizeInvoiceNumberKey(invoiceNumber?: string): string {
  const raw = String(invoiceNumber || '')
    .trim()
    .toUpperCase();
  if (!raw) return '';
  if (raw === 'S/N' || raw.startsWith('EXCEL-')) return raw;
  const parts = raw
    .split(/[\s\-\/]+/)
    .filter(Boolean)
    .map((part) => (/^\d+$/.test(part) ? String(Number(part)) : part));
  return parts.join('-');
}

export function findDuplicateInvoice(
  existingInvoices: ExpenseInvoiceRecord[],
  candidate: {
    cuit?: string;
    supplierOrEntity?: string;
    invoiceType?: string;
    invoiceNumber?: string;
    excludeId?: string;
  }
): ExpenseInvoiceRecord | undefined {
  const numKey = normalizeInvoiceNumberKey(candidate.invoiceNumber);
  if (!numKey || numKey === 'S/N' || numKey.startsWith('EXCEL-')) return undefined;

  const cuitDigits = normalizeCuitDigits(candidate.cuit);
  const supKey = normalizeSupplierProfileKey(candidate.supplierOrEntity || '');
  const typeKey = normalizeSupplierProfileKey(candidate.invoiceType || '');

  return (existingInvoices || []).find((inv) => {
    if (!inv || inv.status === 'anulada') return false;
    if (candidate.excludeId && inv.id === candidate.excludeId) return false;

    const invNumKey = normalizeInvoiceNumberKey(inv.invoiceNumber);
    if (!invNumKey || invNumKey !== numKey) return false;

    const invTypeKey = normalizeSupplierProfileKey(inv.invoiceType || '');
    if (typeKey && invTypeKey && typeKey !== invTypeKey) return false;

    const invCuit = normalizeCuitDigits(inv.cuit);
    if (cuitDigits.length >= 10 && invCuit.length >= 10) {
      return cuitDigits === invCuit;
    }

    const invSupKey = normalizeSupplierProfileKey(inv.supplierOrEntity || '');
    return Boolean(supKey && invSupKey && supKey === invSupKey);
  });
}

function normalizeHeaderKey(header: string): string {
  return String(header || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function parseFlexibleMoney(val: unknown): number {
  if (typeof val === 'number') return isFinite(val) ? val : 0;
  let str = String(val ?? '').trim();
  if (!str) return 0;
  str = str.replace(/[$ARS\s]/gi, '');
  // Formato argentino "125.430,50" -> "125430.50"
  if (str.includes(',') && str.includes('.')) {
    if (str.lastIndexOf(',') > str.lastIndexOf('.')) {
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      str = str.replace(/,/g, '');
    }
  } else if (str.includes(',')) {
    const parts = str.split(',');
    if (parts[parts.length - 1].length <= 2) {
      str = str.replace(',', '.');
    } else {
      str = str.replace(/,/g, '');
    }
  }
  const n = Number(str);
  return isFinite(n) ? n : 0;
}

export function parseFlexibleIsoDate(val: unknown, fallbackIso: string): string {
  if (val instanceof Date && !isNaN(val.getTime())) {
    return val.toISOString().split('T')[0];
  }
  if (typeof val === 'number' && val > 25000 && val < 80000) {
    // Excel serial date
    const utcMs = Math.round((val - 25569) * 86400 * 1000);
    const d = new Date(utcMs);
    if (!isNaN(d.getTime())) return d.toISOString().split('T')[0];
  }
  const str = String(val ?? '').trim();
  if (!str) return fallbackIso;
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    const yyyy = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${yyyy}-${mm}-${dd}`;
  }
  return fallbackIso;
}

export const BULK_NON_MERCHANDISE_EXCEL_COLUMNS = [
  'Proveedor / Entidad',
  'CUIT',
  'Tipo Comprobante',
  'Nro Comprobante',
  'Fecha Emision (YYYY-MM-DD)',
  'Fecha Vencimiento (YYYY-MM-DD)',
  'Monto Total',
  'Sucursal',
  'Rubro / Categoria',
  'Tipo Costo (Fijo/Variable)',
  'Estado (pendiente/pagada)',
  'Medio de Pago',
  'Cuenta Contable',
  'Observaciones',
] as const;

export function buildNonMerchandiseExcelTemplateRows(): Array<Record<string, string | number>> {
  const today = new Date().toISOString().split('T')[0];
  const due = addDaysToIsoDate(today, 15);
  return [
    {
      'Proveedor / Entidad': 'EDEMSA (Luz)',
      CUIT: '30-69725408-5',
      'Tipo Comprobante': 'Servicio / Impuesto',
      'Nro Comprobante': '0001-00458912',
      'Fecha Emision (YYYY-MM-DD)': today,
      'Fecha Vencimiento (YYYY-MM-DD)': due,
      'Monto Total': 148500,
      Sucursal: 'Maipú',
      'Rubro / Categoria': 'Servicios (Luz / Agua / Gas / Internet)',
      'Tipo Costo (Fijo/Variable)': 'Fijo',
      'Estado (pendiente/pagada)': 'pendiente',
      'Medio de Pago': 'Transferencia',
      'Cuenta Contable': '5.2.02',
      Observaciones: 'Factura bimestral local Maipú',
    },
    {
      'Proveedor / Entidad': 'Inmobiliaria Centro',
      CUIT: '20-28456123-4',
      'Tipo Comprobante': 'Factura C',
      'Nro Comprobante': '0002-00000184',
      'Fecha Emision (YYYY-MM-DD)': today,
      'Fecha Vencimiento (YYYY-MM-DD)': addDaysToIsoDate(today, 10),
      'Monto Total': 850000,
      Sucursal: 'Ciudad',
      'Rubro / Categoria': 'Alquiler y expensas',
      'Tipo Costo (Fijo/Variable)': 'Fijo',
      'Estado (pendiente/pagada)': 'pendiente',
      'Medio de Pago': 'Transferencia',
      'Cuenta Contable': '5.2.01',
      Observaciones: 'Alquiler mensual salón Ciudad',
    },
  ];
}

/**
 * Parsea filas provenientes de un Excel/CSV (objetos clave-valor) para facturas NO-mercadería
 * y aplica automáticamente los parámetros guardados de cada proveedor cuando faltan columnas.
 */
export function parseNonMerchandiseInvoiceRows(
  rawRows: Array<Record<string, unknown>>,
  profiles: SupplierCostProfile[],
  defaults: {
    todayIso?: string;
    defaultBranch?: string;
    existingInvoices?: ExpenseInvoiceRecord[];
  } = {}
): BulkInvoiceRowDraft[] {
  const todayIso = defaults.todayIso || new Date().toISOString().split('T')[0];
  const defaultBranch = defaults.defaultBranch || 'Maipú';
  const existingInvoices = defaults.existingInvoices || [];
  const seenKeysInBatch = new Set<string>();

  const pickCell = (row: Record<string, unknown>, aliases: string[]): unknown => {
    const entries = Object.entries(row);
    for (const alias of aliases) {
      const target = normalizeHeaderKey(alias);
      for (const [k, v] of entries) {
        if (normalizeHeaderKey(k) === target && v !== undefined && v !== null && String(v).trim() !== '') {
          return v;
        }
      }
    }
    for (const alias of aliases) {
      const target = normalizeHeaderKey(alias);
      for (const [k, v] of entries) {
        if (normalizeHeaderKey(k).includes(target) && v !== undefined && v !== null && String(v).trim() !== '') {
          return v;
        }
      }
    }
    return undefined;
  };

  return rawRows
    .map((raw, idx) => {
      const supplierOrEntity = String(
        pickCell(raw, ['proveedor entidad', 'proveedor', 'entidad', 'razon social', 'emisor']) || ''
      ).trim();
      const rawCuit = String(pickCell(raw, ['cuit', 'cuil']) || '').trim();
      const rawAmount = parseFlexibleMoney(
        pickCell(raw, ['monto total', 'monto', 'importe', 'total'])
      );
      const rawNumber = String(
        pickCell(raw, ['nro comprobante', 'numero', 'nro', 'comprobante', 'factura']) || ''
      ).trim();

      // Saltar filas completamente vacías
      if (!supplierOrEntity && !rawNumber && rawAmount === 0) {
        return null;
      }

      const matchedProfile = findSupplierCostProfile(profiles, supplierOrEntity, rawCuit);
      const issueDate = parseFlexibleIsoDate(
        pickCell(raw, ['fecha emision', 'emision', 'fecha']),
        todayIso
      );
      const profileDefaults = matchedProfile
        ? applySupplierProfileDefaults(matchedProfile, issueDate)
        : undefined;

      const rawDue = pickCell(raw, ['fecha vencimiento', 'vencimiento', 'vto']);
      const dueDate = rawDue
        ? parseFlexibleIsoDate(rawDue, issueDate)
        : profileDefaults?.dueDate || addDaysToIsoDate(issueDate, 15);

      const rawType = String(
        pickCell(raw, ['tipo comprobante', 'tipo factura', 'tipo']) || ''
      ).trim();
      const invoiceType = rawType || profileDefaults?.invoiceType || 'Servicio / Impuesto';

      const rawCategory = String(
        pickCell(raw, ['rubro categoria', 'rubro', 'categoria', 'concepto']) || ''
      ).trim();
      const category = rawCategory || profileDefaults?.category || 'Servicios (Luz / Agua / Gas / Internet)';

      const rawCostTypeStr = String(
        pickCell(raw, ['tipo costo', 'fijo variable', 'clasificacion']) || ''
      )
        .trim()
        .toLowerCase();
      const costType: ExpenseType = rawCostTypeStr.includes('var')
        ? 'Variable'
        : rawCostTypeStr.includes('fij')
        ? 'Fijo'
        : profileDefaults?.costType || 'Fijo';

      const branch =
        String(pickCell(raw, ['sucursal', 'local']) || '').trim() ||
        profileDefaults?.branch ||
        defaultBranch;

      const rawStatus = String(pickCell(raw, ['estado', 'pagada']) || '')
        .trim()
        .toLowerCase();
      const status: 'pendiente' | 'pagada' =
        rawStatus.includes('pag') || rawStatus === 'si' || rawStatus === 'sí'
          ? 'pagada'
          : 'pendiente';

      const paymentMethod =
        String(pickCell(raw, ['medio de pago', 'forma de pago', 'pago']) || '').trim() ||
        profileDefaults?.paymentMethod ||
        'Transferencia';

      const rawAccountCode = String(
        pickCell(raw, ['cuenta contable', 'cuenta', 'codigo cuenta']) || ''
      ).trim();
      const accountCode =
        rawAccountCode ||
        profileDefaults?.accountCode ||
        inferAccountCodeForCategory(category, 'gasto_servicio');

      const notes = String(
        pickCell(raw, ['observaciones', 'notas', 'detalle', 'descripcion']) || ''
      ).trim();

      const warnings: string[] = [];
      let error: string | undefined;

      if (!supplierOrEntity) {
        error = 'Falta el nombre del Proveedor / Entidad.';
      } else if (!(rawAmount > 0)) {
        error = 'El monto total debe ser mayor a $0.';
      }
      if (!rawNumber) {
        warnings.push('Sin nro. de comprobante (se asignará automático)');
      }

      const finalCuit = rawCuit || profileDefaults?.cuit || '';
      const finalNumber = rawNumber || `EXCEL-${todayIso.replace(/-/g, '')}-${idx + 1}`;
      let isDuplicate = false;
      let duplicateOfLabel: string | undefined;

      if (rawNumber) {
        const dup = findDuplicateInvoice(existingInvoices, {
          cuit: finalCuit,
          supplierOrEntity,
          invoiceType,
          invoiceNumber: finalNumber,
        });
        if (dup) {
          isDuplicate = true;
          duplicateOfLabel = `${dup.invoiceType} #${dup.invoiceNumber} (${dup.supplierOrEntity} · ${dup.issueDate})`;
          warnings.push(`Duplicada: ya existe ${duplicateOfLabel}`);
        } else {
          const batchKey = `${normalizeCuitDigits(finalCuit) || normalizeSupplierProfileKey(supplierOrEntity)}|${normalizeSupplierProfileKey(invoiceType)}|${normalizeInvoiceNumberKey(finalNumber)}`;
          if (seenKeysInBatch.has(batchKey)) {
            isDuplicate = true;
            duplicateOfLabel = 'Fila repetida dentro del mismo Excel';
            warnings.push('Duplicada dentro de este mismo archivo Excel');
          } else {
            seenKeysInBatch.add(batchKey);
          }
        }
      }

      return {
        rowIndex: idx + 2,
        invoiceType,
        invoiceNumber: finalNumber,
        supplierOrEntity,
        cuit: finalCuit,
        category,
        costType,
        costNature: profileDefaults?.costNature || 'indirecto',
        branch,
        issueDate,
        dueDate,
        amount: Math.round(rawAmount * 100) / 100,
        status,
        paymentMethod,
        accountCode,
        notes,
        profileApplied: Boolean(matchedProfile),
        isDuplicate,
        duplicateOfLabel,
        warnings,
        error,
      } as BulkInvoiceRowDraft;
    })
    .filter((r): r is BulkInvoiceRowDraft => r !== null);
}
