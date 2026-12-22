import * as XLSX from 'xlsx';
import type { FullSystemBackupFile } from '../services/firebase';

export interface BackupSheetTable {
  sheetName: string;
  moduleGroup: string;
  sourceCollection: string;
  headers: string[];
  rows: (string | number | boolean)[][];
  recordCount: number;
}

export type BackupMediaFolderKey =
  | 'Fotos_Catalogo'
  | 'Fotos_Tareas'
  | 'Fotos_Pedidos_CRM'
  | 'Logos_y_PDFs_Empresas'
  | 'Comprobantes_y_RRHH';

export interface BackupMediaAsset {
  id: string;
  folder: BackupMediaFolderKey;
  fileName: string;
  mimeType: string;
  sourceUrl: string;
  isDataUrl: boolean;
  sourceCollection: string;
  sourceDocId: string;
  label: string;
}

const MAX_CELL_LENGTH = 30000;

export function sanitizeSheetName(raw: string, usedNames: Set<string>): string {
  const cleaned = String(raw || 'Hoja')
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31);
  const base = cleaned || 'Hoja';
  if (!usedNames.has(base.toLowerCase())) {
    usedNames.add(base.toLowerCase());
    return base;
  }
  for (let i = 2; i < 99; i++) {
    const suffix = `_${i}`;
    const candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    if (!usedNames.has(candidate.toLowerCase())) {
      usedNames.add(candidate.toLowerCase());
      return candidate;
    }
  }
  const fallback = `Hoja_${usedNames.size + 1}`;
  usedNames.add(fallback.toLowerCase());
  return fallback;
}

export function sanitizeCellValue(value: unknown): string | number | boolean {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : '';
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^data:image\//i.test(trimmed)) {
      return '[Imagen embebida — respaldada en carpeta Fotos_y_Archivos]';
    }
    if (/^data:application\/pdf/i.test(trimmed)) {
      return '[PDF embebido — respaldado en carpeta Fotos_y_Archivos]';
    }
    if (/^data:/i.test(trimmed) && trimmed.length > 200) {
      return '[Archivo embebido — respaldado en carpeta Fotos_y_Archivos]';
    }
    if (trimmed.length > MAX_CELL_LENGTH) {
      return `${trimmed.slice(0, MAX_CELL_LENGTH - 3)}...`;
    }
    return trimmed;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '';
    const allPrimitives = value.every(
      (v) => v === null || v === undefined || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
    );
    if (allPrimitives) {
      return sanitizeCellValue(value.map((v) => sanitizeCellValue(v)).filter(Boolean).join(', '));
    }
    try {
      const stripped = JSON.stringify(value, (_k, v) => {
        if (typeof v === 'string' && /^data:/i.test(v) && v.length > 160) {
          return '[Archivo embebido]';
        }
        return v;
      });
      return sanitizeCellValue(stripped);
    } catch {
      return `[Lista: ${value.length} elementos]`;
    }
  }
  if (typeof value === 'object') {
    const asObj = value as Record<string, unknown>;
    if (typeof asObj.seconds === 'number' && typeof asObj.nanoseconds === 'number') {
      try {
        return new Date(asObj.seconds * 1000).toISOString();
      } catch {
        return '';
      }
    }
    try {
      const stripped = JSON.stringify(value, (_k, v) => {
        if (typeof v === 'string' && /^data:/i.test(v) && v.length > 160) {
          return '[Archivo embebido]';
        }
        return v;
      });
      return sanitizeCellValue(stripped);
    } catch {
      return '[Objeto]';
    }
  }
  return String(value);
}

function getCollectionDocs(
  backup: FullSystemBackupFile,
  primaryKey: string,
  fallbackKey?: string
): Array<{ id: string; data: Record<string, unknown> }> {
  const primary = backup.collections?.[primaryKey];
  const entries = primary ? Object.entries(primary) : [];
  if (entries.length > 0 || !fallbackKey) {
    return entries.map(([id, data]) => ({ id, data: data || {} }));
  }
  const fallback = backup.collections?.[fallbackKey];
  return fallback ? Object.entries(fallback).map(([id, data]) => ({ id, data: data || {} })) : [];
}

function buildGenericTable(
  sheetName: string,
  moduleGroup: string,
  sourceCollection: string,
  docs: Array<{ id: string; data: Record<string, unknown> }>,
  preferredHeaders?: string[]
): BackupSheetTable {
  const keySet = new Set<string>();
  const orderedKeys: string[] = [];

  if (preferredHeaders) {
    preferredHeaders.forEach((h) => {
      if (!keySet.has(h)) {
        keySet.add(h);
        orderedKeys.push(h);
      }
    });
  }

  docs.forEach(({ data }) => {
    Object.keys(data || {}).forEach((k) => {
      if (k === 'id' || keySet.has(k)) return;
      keySet.add(k);
      orderedKeys.push(k);
    });
  });

  const headers = ['ID', ...orderedKeys];
  const rows = docs.map(({ id, data }) => [
    id,
    ...orderedKeys.map((k) => sanitizeCellValue(data?.[k])),
  ]);

  return {
    sheetName,
    moduleGroup,
    sourceCollection,
    headers,
    rows,
    recordCount: rows.length,
  };
}

function safeFileSegment(raw: string, maxLen = 40): string {
  return String(raw || 'archivo')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen) || 'archivo';
}

function inferMimeAndExtension(url: string): { mimeType: string; ext: string } {
  const dataMatch = url.match(/^data:([^;]+);base64,/i);
  if (dataMatch) {
    const mime = dataMatch[1].toLowerCase();
    if (mime.includes('png')) return { mimeType: 'image/png', ext: 'png' };
    if (mime.includes('webp')) return { mimeType: 'image/webp', ext: 'webp' };
    if (mime.includes('gif')) return { mimeType: 'image/gif', ext: 'gif' };
    if (mime.includes('svg')) return { mimeType: 'image/svg+xml', ext: 'svg' };
    if (mime.includes('pdf')) return { mimeType: 'application/pdf', ext: 'pdf' };
    return { mimeType: 'image/jpeg', ext: 'jpg' };
  }
  const cleanUrl = url.split('?')[0].toLowerCase();
  if (cleanUrl.endsWith('.png')) return { mimeType: 'image/png', ext: 'png' };
  if (cleanUrl.endsWith('.webp')) return { mimeType: 'image/webp', ext: 'webp' };
  if (cleanUrl.endsWith('.gif')) return { mimeType: 'image/gif', ext: 'gif' };
  if (cleanUrl.endsWith('.svg')) return { mimeType: 'image/svg+xml', ext: 'svg' };
  if (cleanUrl.endsWith('.pdf')) return { mimeType: 'application/pdf', ext: 'pdf' };
  return { mimeType: 'image/jpeg', ext: 'jpg' };
}

function looksLikeMediaUrl(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const s = val.trim();
  if (!s) return false;
  if (/^data:(image\/|application\/pdf)/i.test(s)) return true;
  if (/^https?:\/\//i.test(s)) {
    if (
      /firebasestorage\.googleapis\.com/i.test(s) ||
      /storage\.googleapis\.com/i.test(s) ||
      /\.(png|jpe?g|webp|gif|svg|pdf)(\?|$)/i.test(s) ||
      /\/uploads\//i.test(s)
    ) {
      return true;
    }
  }
  return false;
}

function mapCollectionToMediaFolder(colKey: string, fieldHint: string): BackupMediaFolderKey {
  const hint = `${colKey} ${fieldHint}`.toLowerCase();
  if (colKey === 'crm_tareas' || hint.includes('task')) return 'Fotos_Tareas';
  if (colKey === 'crm_contacts' || hint.includes('logospec') || hint.includes('.pdf')) {
    return 'Logos_y_PDFs_Empresas';
  }
  if (
    colKey.startsWith('crm_') &&
    colKey !== 'crm_tareas' &&
    colKey !== 'crm_contacts'
  ) {
    return 'Fotos_Pedidos_CRM';
  }
  if (
    colKey.startsWith('rrhh_') ||
    colKey.startsWith('finance_') ||
    colKey.startsWith('sales_')
  ) {
    return 'Comprobantes_y_RRHH';
  }
  return 'Fotos_Catalogo';
}

export function extractBackupMediaAssets(backup: FullSystemBackupFile): BackupMediaAsset[] {
  const assets: BackupMediaAsset[] = [];
  const seenSources = new Set<string>();
  const usedFileNames = new Map<BackupMediaFolderKey, Set<string>>();

  const registerAsset = (
    colKey: string,
    docId: string,
    fieldPath: string,
    url: string,
    labelHint?: string
  ) => {
    const clean = url.trim();
    const dedupeKey = clean.length > 180 ? `${clean.slice(0, 90)}#${clean.length}#${clean.slice(-40)}` : clean;
    if (seenSources.has(dedupeKey)) return;
    seenSources.add(dedupeKey);

    const folder = mapCollectionToMediaFolder(colKey, fieldPath);
    const { mimeType, ext } = inferMimeAndExtension(clean);
    let folderNames = usedFileNames.get(folder);
    if (!folderNames) {
      folderNames = new Set<string>();
      usedFileNames.set(folder, folderNames);
    }

    const baseName = [
      safeFileSegment(colKey.replace(/^(crm_|sales_|rrhh_|finance_)/, ''), 18),
      safeFileSegment(labelHint || docId, 32),
      safeFileSegment(fieldPath.split('.').slice(-2).join('_'), 24),
    ]
      .filter(Boolean)
      .join('_');

    let fileName = `${baseName}.${ext}`;
    let counter = 2;
    while (folderNames.has(fileName.toLowerCase())) {
      fileName = `${baseName}_${counter}.${ext}`;
      counter++;
    }
    folderNames.add(fileName.toLowerCase());

    assets.push({
      id: `${folder}/${fileName}`,
      folder,
      fileName,
      mimeType,
      sourceUrl: clean,
      isDataUrl: /^data:/i.test(clean),
      sourceCollection: colKey,
      sourceDocId: docId,
      label: labelHint || `${colKey} / ${docId}`,
    });
  };

  const skipMirrors = new Set<string>();
  if (Object.keys(backup.collections?.employees || {}).length > 0) skipMirrors.add('empleados');
  if (Object.keys(backup.collections?.users || {}).length > 0) skipMirrors.add('usuarios');

  const walk = (
    node: unknown,
    colKey: string,
    docId: string,
    path: string,
    labelHint: string,
    depth: number
  ) => {
    if (depth > 6 || node === null || node === undefined) return;
    if (typeof node === 'string') {
      if (looksLikeMediaUrl(node)) {
        registerAsset(colKey, docId, path, node, labelHint);
      }
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item, idx) => {
        const subHint =
          item && typeof item === 'object' && 'branch' in item && typeof (item as Record<string, unknown>).branch === 'string'
            ? `${labelHint}_${String((item as Record<string, unknown>).branch)}`
            : labelHint;
        walk(item, colKey, docId, `${path}_${idx + 1}`, subHint, depth + 1);
      });
      return;
    }
    if (typeof node === 'object') {
      Object.entries(node as Record<string, unknown>).forEach(([k, v]) => {
        walk(v, colKey, docId, path ? `${path}.${k}` : k, labelHint, depth + 1);
      });
    }
  };

  Object.entries(backup.collections || {}).forEach(([colKey, docs]) => {
    if (skipMirrors.has(colKey)) return;
    Object.entries(docs || {}).forEach(([docId, docData]) => {
      if (!docData || typeof docData !== 'object') return;
      const d = docData as Record<string, unknown>;
      const isCatalogCol = colKey === 'productos' || colKey === 'products';
      const codePart = String(d.code || '').trim();
      const namePart = String(d.name || '').trim();
      const labelHint = isCatalogCol && codePart && namePart
        ? `${codePart}_${namePart}`
        : String(
            d.code || d.name || d.title || d.clientName || d.companyName || d.fullName || docId
          ).trim();
      walk(d, colKey, docId, '', labelHint, 0);
    });
  });

  return assets;
}

export function buildTabularBackupSheets(backup: FullSystemBackupFile): BackupSheetTable[] {
  const usedNames = new Set<string>(['resumen_general']);
  const tables: BackupSheetTable[] = [];

  const pushTable = (table: BackupSheetTable) => {
    const safeName = sanitizeSheetName(table.sheetName, usedNames);
    tables.push({ ...table, sheetName: safeName });
  };

  // 1. VENTAS — BASE GENERAL (desempaquetando cada fila de cada lote)
  const salesBatches = getCollectionDocs(backup, 'sales_batches');
  const baseGeneralRows: (string | number | boolean)[][] = [];
  salesBatches.forEach(({ id, data }) => {
    const rows = Array.isArray(data.rows) ? (data.rows as Record<string, unknown>[]) : [];
    const batchSource = sanitizeCellValue(data.source || 'publico');
    const batchCreatedBy = sanitizeCellValue(data.createdBy || '');
    rows.forEach((r) => {
      baseGeneralRows.push([
        sanitizeCellValue(r.dateIso || data.dateIso),
        sanitizeCellValue(r.fecha),
        sanitizeCellValue(r.local || data.branch),
        sanitizeCellValue(r.vendedor),
        sanitizeCellValue(r.factura),
        sanitizeCellValue(r.tipoCliente),
        sanitizeCellValue(r.cliente),
        sanitizeCellValue(r.codigo),
        sanitizeCellValue(r.detalle),
        Number(r.cantidad) || 0,
        Number(r.precioUnitario) || 0,
        Number(r.efectivo) || 0,
        Number(r.debito) || 0,
        Number(r.credito) || 0,
        Number(r.mercadoPago) || 0,
        Number(r.modo) || 0,
        Number(r.cuentaCorriente) || 0,
        Number(r.cheque) || 0,
        Number(r.total) || 0,
        sanitizeCellValue(r.hora),
        batchSource,
        batchCreatedBy,
        id,
      ]);
    });
  });
  pushTable({
    sheetName: 'Ventas_Base_General',
    moduleGroup: 'Módulo Venta',
    sourceCollection: 'sales_batches',
    headers: [
      'Fecha ISO',
      'Fecha',
      'Local',
      'Vendedor',
      'Comprobante',
      'Tipo Cliente',
      'Cliente',
      'Código',
      'Detalle',
      'Cantidad',
      'Precio Unitario',
      'Efectivo',
      'Débito',
      'Crédito',
      'Mercado Pago',
      'MODO',
      'Cta. Cte.',
      'Cheque',
      'Total',
      'Hora',
      'Origen',
      'Cargado Por',
      'Lote ID',
    ],
    rows: baseGeneralRows,
    recordCount: baseGeneralRows.length,
  });

  // 2. RETIROS DE EFECTIVO
  const withdrawals = getCollectionDocs(backup, 'sales_cash_withdrawals');
  pushTable({
    sheetName: 'Ventas_Retiros_Caja',
    moduleGroup: 'Módulo Venta',
    sourceCollection: 'sales_cash_withdrawals',
    headers: [
      'ID',
      'Fecha',
      'Hora',
      'Local',
      'Monto',
      'Monto Original',
      'Motivo',
      'Apartado Por',
      'Estado',
      'Entregado Por',
      'Entregado A',
      'Fecha Entrega',
      'Confirmado Por',
      'Fecha Confirmación',
    ],
    rows: withdrawals.map(({ id, data }) => [
      id,
      sanitizeCellValue(data.fecha || data.dateIso),
      sanitizeCellValue(data.hora),
      sanitizeCellValue(data.local),
      Number(data.amount) || 0,
      Number(data.originalAmount ?? data.amount) || 0,
      sanitizeCellValue(data.concept),
      sanitizeCellValue(data.withdrawnBy || data.createdBy),
      sanitizeCellValue(data.status),
      sanitizeCellValue(data.deliveredBy),
      sanitizeCellValue(data.deliveredTo),
      sanitizeCellValue(data.deliveredFecha || data.deliveredAt),
      sanitizeCellValue(data.confirmedBy),
      sanitizeCellValue(data.confirmedAt),
    ]),
    recordCount: withdrawals.length,
  });

  // 3. RESTO DE MÓDULO VENTA
  pushTable(
    buildGenericTable('Ventas_No_Ventas', 'Módulo Venta', 'sales_no_ventas', getCollectionDocs(backup, 'sales_no_ventas'), [
      'dateIso', 'fecha', 'hora', 'local', 'vendedor', 'codigo', 'articulo', 'sector', 'razon',
    ])
  );
  pushTable(
    buildGenericTable('Ventas_Cta_Cte', 'Módulo Venta', 'sales_cuenta_corriente', getCollectionDocs(backup, 'sales_cuenta_corriente'), [
      'fechaFactura', 'cliente', 'cuit', 'comprobante', 'origen', 'montoDeuda', 'status', 'fechaPagoIso', 'medioPago', 'observaciones',
    ])
  );
  pushTable(
    buildGenericTable('Ventas_Cobros', 'Módulo Venta', 'sales_historial_cobros', getCollectionDocs(backup, 'sales_historial_cobros'))
  );
  pushTable(
    buildGenericTable('Ventas_Base_Prod', 'Módulo Venta', 'sales_product_base', getCollectionDocs(backup, 'sales_product_base'), [
      'code', 'name', 'sector', 'price', 'corpPrice', 'source',
    ])
  );
  pushTable(
    buildGenericTable('Ventas_Liq_Colab', 'Módulo Venta', 'sales_liq_colaborador', getCollectionDocs(backup, 'sales_liq_colaborador'))
  );

  // 4. CATÁLOGO & TIENDA
  const products = getCollectionDocs(backup, 'productos', 'products');
  pushTable({
    sheetName: 'Catalogo_Productos',
    moduleGroup: 'Catálogo & Tienda',
    sourceCollection: 'productos',
    headers: [
      'ID',
      'Código',
      'Nombre',
      'Categoría',
      'Sección',
      'Subcategoría',
      'Precio',
      'Precio Corporativo',
      'Colores',
      'Talles',
      'Visible',
      'URL Imagen Principal',
      'Cant. Imágenes',
      'Descripción',
    ],
    rows: products.map(({ id, data }) => {
      const imgs = Array.isArray(data.images) ? data.images : [];
      return [
        id,
        sanitizeCellValue(data.code),
        sanitizeCellValue(data.name),
        sanitizeCellValue(data.category),
        sanitizeCellValue(data.section),
        sanitizeCellValue(data.subCategory),
        Number(data.price) || 0,
        Number(data.corporatePrice) || 0,
        sanitizeCellValue(data.colors),
        sanitizeCellValue(data.sizes),
        data.hidden === true ? 'No' : 'Sí',
        sanitizeCellValue(data.imageUrl || imgs[0] || ''),
        imgs.length || (data.imageUrl ? 1 : 0),
        sanitizeCellValue(data.description),
      ];
    }),
    recordCount: products.length,
  });

  pushTable(
    buildGenericTable('Tienda_Sucursales', 'Catálogo & Tienda', 'branches', getCollectionDocs(backup, 'branches'), [
      'name', 'address', 'phone', 'whatsapp', 'hours', 'email',
    ])
  );
  pushTable(
    buildGenericTable('Tienda_Promociones', 'Catálogo & Tienda', 'promotions', getCollectionDocs(backup, 'promotions'), [
      'title', 'subtitle', 'discountPercent', 'active', 'startDate', 'endDate',
    ])
  );
  pushTable(
    buildGenericTable('Tienda_Lookbook', 'Catálogo & Tienda', 'lookbook', getCollectionDocs(backup, 'lookbook'))
  );

  // 5. PRECIOS & COTIZADOR
  const priceQuotes = getCollectionDocs(backup, 'price_quotes');
  pushTable({
    sheetName: 'Cotizaciones',
    moduleGroup: 'Precios & Cotizador',
    sourceCollection: 'price_quotes',
    headers: [
      'ID',
      'N° Presupuesto',
      'Fecha',
      'Empresa',
      'Contacto',
      'Teléfono',
      'Sucursal',
      'Vendedor',
      'Estado',
      'Cant. Items',
      'Unidades',
      'Subtotal',
      'IVA',
      'Total',
      'Observaciones',
    ],
    rows: priceQuotes.map(({ id, data }) => {
      const items = Array.isArray(data.items) ? (data.items as Record<string, unknown>[]) : [];
      const units = items.reduce((acc, it) => acc + (Number(it.quantity ?? it.qty) || 0), 0);
      return [
        id,
        sanitizeCellValue(data.quoteNumber),
        sanitizeCellValue(data.date || data.createdAt),
        sanitizeCellValue(data.companyName),
        sanitizeCellValue(data.contactName),
        sanitizeCellValue(data.phone),
        sanitizeCellValue(data.branch),
        sanitizeCellValue(data.createdBySeller || data.sellerName),
        sanitizeCellValue(data.status),
        items.length,
        units,
        Number(data.subtotal) || 0,
        Number(data.ivaAmount) || 0,
        Number(data.total) || 0,
        sanitizeCellValue(data.notes || data.observations),
      ];
    }),
    recordCount: priceQuotes.length,
  });

  const quoteDetailRows: (string | number | boolean)[][] = [];
  priceQuotes.forEach(({ id, data }) => {
    const items = Array.isArray(data.items) ? (data.items as Record<string, unknown>[]) : [];
    items.forEach((it) => {
      quoteDetailRows.push([
        sanitizeCellValue(data.quoteNumber),
        sanitizeCellValue(data.companyName),
        sanitizeCellValue(data.date || data.createdAt),
        sanitizeCellValue(it.code),
        sanitizeCellValue(it.name || it.description),
        sanitizeCellValue(it.colorCode || it.colorName || it.color),
        Number(it.quantity ?? it.qty) || 0,
        Number(it.unitPrice ?? it.price) || 0,
        Number(it.logoCost ?? it.embroideryCost) || 0,
        Number(it.lineTotal ?? it.total) || 0,
        id,
      ]);
    });
  });
  pushTable({
    sheetName: 'Cotizaciones_Detalle',
    moduleGroup: 'Precios & Cotizador',
    sourceCollection: 'price_quotes',
    headers: [
      'N° Presupuesto',
      'Empresa',
      'Fecha',
      'Código',
      'Descripción',
      'Color',
      'Cantidad',
      'Precio Unit.',
      'Logo / Bordado',
      'Subtotal Línea',
      'Cotización ID',
    ],
    rows: quoteDetailRows,
    recordCount: quoteDetailRows.length,
  });

  pushTable(
    buildGenericTable('Listas_Precios', 'Precios & Cotizador', 'price_list_items', getCollectionDocs(backup, 'price_list_items'), [
      'code', 'name', 'sector', 'supplier', 'costo', 'lista', 'publico', 'empresa', 'empSinIva', 'updatedAt',
    ])
  );
  pushTable(
    buildGenericTable('Proveedores_Precios', 'Precios & Cotizador', 'price_suppliers', getCollectionDocs(backup, 'price_suppliers'))
  );

  // 6. CRM & OPERACIONES
  pushTable(
    buildGenericTable('CRM_Pedidos', 'CRM & Operaciones', 'crm_orders', getCollectionDocs(backup, 'crm_orders'), [
      'trackingCode', 'orderNumber', 'clientName', 'branch', 'seller', 'columnId', 'status', 'totalUnits', 'totalAmount', 'date', 'updatedAt', 'observations',
    ])
  );
  pushTable(
    buildGenericTable('CRM_Pedidos_Hist', 'CRM & Operaciones', 'crm_deleted_orders', getCollectionDocs(backup, 'crm_deleted_orders'))
  );
  pushTable(
    buildGenericTable('CRM_Visitas', 'CRM & Operaciones', 'crm_leads_visitas', getCollectionDocs(backup, 'crm_leads_visitas'), [
      'companyName', 'contactName', 'phone', 'branch', 'seller', 'status', 'date', 'notes',
    ])
  );
  pushTable(
    buildGenericTable('CRM_Tareas', 'CRM & Operaciones', 'crm_tareas', getCollectionDocs(backup, 'crm_tareas'), [
      'title', 'description', 'columnId', 'branch', 'assignedTo', 'priority', 'dueDate', 'createdAt', 'updatedAt',
    ])
  );
  pushTable(
    buildGenericTable('CRM_Calendario', 'CRM & Operaciones', 'crm_calendar_events', getCollectionDocs(backup, 'crm_calendar_events'))
  );
  pushTable(
    buildGenericTable('CRM_Ped_Proveedor', 'CRM & Operaciones', 'crm_pedidos_proveedor', getCollectionDocs(backup, 'crm_pedidos_proveedor'))
  );
  pushTable(
    buildGenericTable('CRM_Faltantes', 'CRM & Operaciones', 'crm_order_shortages', getCollectionDocs(backup, 'crm_order_shortages'))
  );
  pushTable(
    buildGenericTable('CRM_Contactos', 'CRM & Operaciones', 'crm_contacts', getCollectionDocs(backup, 'crm_contacts'), [
      'category', 'subCategory', 'name', 'companyOrOrg', 'phone', 'whatsapp', 'email', 'cuitOrDni', 'branch', 'address', 'notes',
    ])
  );
  pushTable(
    buildGenericTable('CRM_Camp_Talles', 'CRM & Operaciones', 'crm_sizing_campaigns', getCollectionDocs(backup, 'crm_sizing_campaigns'))
  );
  pushTable(
    buildGenericTable('CRM_Talles_Empl', 'CRM & Operaciones', 'crm_employee_sizes', getCollectionDocs(backup, 'crm_employee_sizes'))
  );

  // 7. RRHH & COSTOS
  pushTable(
    buildGenericTable('RRHH_Legajos', 'RRHH & Costos', 'rrhh_legajos', getCollectionDocs(backup, 'rrhh_legajos'), [
      'fullName', 'dni', 'branch', 'role', 'phone', 'email', 'hireDate', 'active',
    ])
  );
  pushTable(
    buildGenericTable('RRHH_Fichajes', 'RRHH & Costos', 'rrhh_fichajes', getCollectionDocs(backup, 'rrhh_fichajes'), [
      'employeeName', 'branch', 'dateIso', 'time', 'type', 'status', 'distanceMeters',
    ])
  );
  pushTable(
    buildGenericTable('RRHH_Horarios_Cfg', 'RRHH & Costos', 'rrhh_settings', getCollectionDocs(backup, 'rrhh_settings'))
  );
  pushTable(
    buildGenericTable('Finanzas_Cheques', 'Finanzas & Tesorería', 'finance_checks', getCollectionDocs(backup, 'finance_checks'), [
      'direction', 'checkMode', 'checkNumber', 'bank', 'partyName', 'amount', 'issueDate', 'dueDate', 'status', 'branch',
    ])
  );
  pushTable(
    buildGenericTable('Costos_Facturas', 'Costos & Proveedores', 'finance_expense_invoices', getCollectionDocs(backup, 'finance_expense_invoices'))
  );
  pushTable(
    buildGenericTable('Costos_Param_Prov', 'Costos & Proveedores', 'finance_supplier_cost_profiles', getCollectionDocs(backup, 'finance_supplier_cost_profiles'))
  );
  pushTable(
    buildGenericTable('Finanzas_CajaChica', 'Finanzas & Tesorería', 'finance_petty_cash', getCollectionDocs(backup, 'finance_petty_cash'))
  );
  pushTable(
    buildGenericTable('Finanzas_Tarj_MP', 'Finanzas & Tesorería', 'finance_payment_settlements', getCollectionDocs(backup, 'finance_payment_settlements'), [
      'saleDate', 'expectedSettlementDate', 'actualSettlementDate', 'branch', 'category', 'providerName', 'cardOrBrand', 'installments', 'batchOrCouponNumber', 'grossAmount', 'totalFeeCost', 'netAmount', 'status',
    ])
  );
  pushTable(
    buildGenericTable('Finanzas_Reglas_MP', 'Finanzas & Tesorería', 'finance_payment_gateway_rules', getCollectionDocs(backup, 'finance_payment_gateway_rules'))
  );
  pushTable(
    buildGenericTable('Contab_PlanCuentas', 'Contabilidad', 'finance_accounting_accounts', getCollectionDocs(backup, 'finance_accounting_accounts'))
  );
  pushTable(
    buildGenericTable('Contab_Conciliac', 'Contabilidad', 'finance_accounting_reconciliations', getCollectionDocs(backup, 'finance_accounting_reconciliations'))
  );
  pushTable(
    buildGenericTable('Contab_AsientosMan', 'Contabilidad', 'finance_accounting_manual_entries', getCollectionDocs(backup, 'finance_accounting_manual_entries'))
  );
  pushTable(
    buildGenericTable('Costos_Gastos_CRM', 'Costos & Proveedores', 'crm_expenses', getCollectionDocs(backup, 'crm_expenses'))
  );
  pushTable(
    buildGenericTable('CRM_Cierres_Prev', 'CRM & Operaciones', 'crm_sales', getCollectionDocs(backup, 'crm_sales'))
  );

  // 8. EQUIPO & MENSAJES
  pushTable(
    buildGenericTable('Equipo_Colaboradores', 'Equipo & Mensajes', 'employees', getCollectionDocs(backup, 'employees', 'empleados'), [
      'name', 'sellerName', 'email', 'branch', 'sellerRole', 'isBranchAccount', 'active',
    ])
  );
  pushTable(
    buildGenericTable('Equipo_Usuarios', 'Equipo & Mensajes', 'users', getCollectionDocs(backup, 'users', 'usuarios'), [
      'fullName', 'companyName', 'email', 'phone', 'cuit', 'role', 'createdAt',
    ])
  );
  pushTable(
    buildGenericTable('Chat_Hilos', 'Equipo & Mensajes', 'internal_chat_threads', getCollectionDocs(backup, 'internal_chat_threads'))
  );
  pushTable(
    buildGenericTable('Chat_Mensajes', 'Equipo & Mensajes', 'internal_chat_messages', getCollectionDocs(backup, 'internal_chat_messages'))
  );

  // 9. ÍNDICE DE FOTOS Y ARCHIVOS
  const mediaAssets = extractBackupMediaAssets(backup);
  pushTable({
    sheetName: 'Indice_Fotos_Archivos',
    moduleGroup: 'Multimedia & Archivos',
    sourceCollection: 'media_index',
    headers: ['Carpeta Drive', 'Archivo', 'Tipo MIME', 'Módulo', 'Registro ID', 'Referencia', 'Origen'],
    rows: mediaAssets.map((a) => [
      a.folder,
      a.fileName,
      a.mimeType,
      a.sourceCollection,
      a.sourceDocId,
      a.label,
      a.isDataUrl ? 'Archivo embebido (subido a Drive)' : a.sourceUrl,
    ]),
    recordCount: mediaAssets.length,
  });

  // 0. RESUMEN GENERAL AL INICIO
  const summaryTable: BackupSheetTable = {
    sheetName: 'Resumen_General',
    moduleGroup: 'Resumen',
    sourceCollection: 'summary',
    headers: ['Módulo', 'Hoja', 'Registros', 'Colección Origen', 'Fecha Respaldo', 'Exportado Por'],
    rows: tables.map((t) => [
      t.moduleGroup,
      t.sheetName,
      t.recordCount,
      t.sourceCollection,
      backup.exportedAt || new Date().toISOString(),
      backup.exportedBy || 'admin',
    ]),
    recordCount: tables.length,
  };

  return [summaryTable, ...tables];
}

export function buildBackupExcelArrayBuffer(backup: FullSystemBackupFile): ArrayBuffer {
  const sheets = buildTabularBackupSheets(backup);
  const workbook = XLSX.utils.book_new();

  sheets.forEach((table) => {
    const aoa: (string | number | boolean)[][] = [table.headers, ...table.rows];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const colWidths = table.headers.map((h, colIdx) => {
      let maxLen = String(h || '').length;
      const sampleLimit = Math.min(table.rows.length, 60);
      for (let r = 0; r < sampleLimit; r++) {
        const valLen = String(table.rows[r]?.[colIdx] ?? '').length;
        if (valLen > maxLen) maxLen = valLen;
      }
      return { wch: Math.min(Math.max(maxLen + 3, 12), 48) };
    });
    ws['!cols'] = colWidths;
    XLSX.utils.book_append_sheet(workbook, ws, table.sheetName);
  });

  return XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
}
