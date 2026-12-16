import type { FullSystemBackupFile } from './firebase';
import {
  BackupMediaAsset,
  BackupMediaFolderKey,
  BackupSheetTable,
  buildBackupExcelArrayBuffer,
  buildTabularBackupSheets,
  extractBackupMediaAssets,
} from '../utils/backupExportEngine';
import { validateAllowedPamperoMediaUrl } from '../utils/mediaProxyAllowlist';

export class GoogleWorkspaceAuthExpiredError extends Error {
  constructor(message = 'La sesión de Google Drive venció. Volvé a conectar tu cuenta para continuar.') {
    super(message);
    this.name = 'GoogleWorkspaceAuthExpiredError';
  }
}

export interface GoogleDriveSyncOptions {
  syncMasterSheet: boolean;
  uploadExcelSnapshot: boolean;
  uploadJsonSnapshot: boolean;
  syncMediaFiles: boolean;
}

export interface GoogleDriveSyncProgress {
  stage: string;
  detail: string;
  percent: number;
}

export interface GoogleDriveSyncResult {
  syncedAt: string;
  connectedEmail: string;
  rootFolderId: string;
  rootFolderUrl: string;
  masterSheetId?: string;
  masterSheetUrl?: string;
  sheetsUpdated: number;
  totalRowsWritten: number;
  excelFileName?: string;
  jsonFileName?: string;
  mediaTotal: number;
  mediaUploaded: number;
  mediaAlreadyExisted: number;
  mediaSkippedCors: number;
}

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';

const ROOT_FOLDER_NAME = 'Pampero Gran Mendoza - Base Secundaria';
const EXCEL_FOLDER_NAME = 'Backups_Excel_Historicos';
const JSON_FOLDER_NAME = 'Backups_JSON_Restauracion';
const MEDIA_ROOT_FOLDER_NAME = 'Fotos_y_Archivos';
const MASTER_SHEET_TITLE = 'Pampero_Base_Maestra_Datos';

const MEDIA_SUBFOLDERS: BackupMediaFolderKey[] = [
  'Fotos_Catalogo',
  'Fotos_Tareas',
  'Fotos_Pedidos_CRM',
  'Logos_y_PDFs_Empresas',
  'Comprobantes_y_RRHH',
];

async function googleFetch(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<Response> {
  const maxAttempts = 3;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const headers = new Headers(init.headers || {});
    headers.set('Authorization', `Bearer ${accessToken}`);
    const res = await fetch(url, { ...init, headers });
    if (res.status === 401) {
      throw new GoogleWorkspaceAuthExpiredError();
    }
    if (res.status === 429 && attempt < maxAttempts - 1) {
      await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
      continue;
    }
    return res;
  }
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${accessToken}`);
  return fetch(url, { ...init, headers });
}

function escapeDriveQuery(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function findFileInFolder(
  accessToken: string,
  name: string,
  mimeType: string,
  parentId?: string
): Promise<{ id: string; name: string } | null> {
  const parts = [
    `name = '${escapeDriveQuery(name)}'`,
    `mimeType = '${escapeDriveQuery(mimeType)}'`,
    'trashed = false',
  ];
  if (parentId) {
    parts.push(`'${escapeDriveQuery(parentId)}' in parents`);
  }
  const q = encodeURIComponent(parts.join(' and '));
  const res = await googleFetch(
    `${DRIVE_API}/files?q=${q}&fields=files(id,name)&pageSize=5`,
    accessToken
  );
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Error buscando en Google Drive (${res.status}): ${txt.slice(0, 180)}`);
  }
  const json = (await res.json()) as { files?: Array<{ id: string; name: string }> };
  return json.files && json.files.length > 0 ? json.files[0] : null;
}

async function ensureDriveFolder(
  accessToken: string,
  name: string,
  parentId?: string
): Promise<string> {
  const existing = await findFileInFolder(
    accessToken,
    name,
    'application/vnd.google-apps.folder',
    parentId
  );
  if (existing) return existing.id;

  const body: Record<string, unknown> = {
    name,
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId) body.parents = [parentId];

  const res = await googleFetch(`${DRIVE_API}/files?fields=id`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`No se pudo crear carpeta "${name}" en Drive (${res.status}): ${txt.slice(0, 180)}`);
  }
  const created = (await res.json()) as { id: string };
  return created.id;
}

async function listExistingFileNamesInFolder(
  accessToken: string,
  folderId: string
): Promise<Set<string>> {
  const names = new Set<string>();
  let pageToken = '';
  for (let page = 0; page < 10; page++) {
    const q = encodeURIComponent(`'${escapeDriveQuery(folderId)}' in parents and trashed = false`);
    const url = `${DRIVE_API}/files?q=${q}&fields=nextPageToken,files(name)&pageSize=500${
      pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''
    }`;
    const res = await googleFetch(url, accessToken);
    if (!res.ok) break;
    const data = (await res.json()) as {
      nextPageToken?: string;
      files?: Array<{ name?: string }>;
    };
    (data.files || []).forEach((f) => {
      if (f.name) names.add(f.name.toLowerCase());
    });
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return names;
}

async function uploadBlobToDrive(
  accessToken: string,
  fileName: string,
  mimeType: string,
  parentFolderId: string,
  blob: Blob
): Promise<{ id: string; name: string }> {
  const boundary = `pampero_boundary_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const metadata = JSON.stringify({
    name: fileName,
    mimeType,
    parents: [parentFolderId],
  });

  const prefix =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n`;
  const suffix = `\r\n--${boundary}--`;

  const multipartBody = new Blob([prefix, blob, suffix], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const res = await googleFetch(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name`,
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Error subiendo "${fileName}" a Drive (${res.status}): ${txt.slice(0, 180)}`);
  }
  return (await res.json()) as { id: string; name: string };
}

function dataUrlToBlob(dataUrl: string, fallbackMime: string): Blob | null {
  try {
    const match = dataUrl.match(/^data:([^;]+);base64,(.*)$/s);
    if (!match) return null;
    const mime = match[1] || fallbackMime;
    const b64 = match[2];
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

async function fetchValidBlob(url: string, init?: RequestInit): Promise<Blob | null> {
  try {
    const res = await fetch(url, init);
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    // Never mistake an SPA HTML fallback page for an image or PDF
    if (ct.includes('text/html') || ct.includes('application/json')) return null;
    const blob = await res.blob();
    if (!blob || blob.size === 0) return null;
    return blob;
  } catch {
    return null;
  }
}

async function resolveAssetBlob(asset: BackupMediaAsset): Promise<Blob | null> {
  if (asset.isDataUrl) {
    return dataUrlToBlob(asset.sourceUrl, asset.mimeType);
  }

  // Firebase Storage buckets without custom CORS headers block direct browser fetches;
  // route Pampero Storage URLs through our allowlisted same-origin /api/media-proxy first.
  const isPamperoStorageUrl = Boolean(validateAllowedPamperoMediaUrl(asset.sourceUrl));
  if (isPamperoStorageUrl) {
    const proxied = await fetchValidBlob(
      `/api/media-proxy?url=${encodeURIComponent(asset.sourceUrl)}`
    );
    if (proxied) return proxied;
  }

  return fetchValidBlob(asset.sourceUrl, { mode: 'cors' });
}

function escapeSheetTitleForA1(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

async function syncMasterGoogleSpreadsheet(
  accessToken: string,
  rootFolderId: string,
  tables: BackupSheetTable[],
  onProgress?: (detail: string) => void
): Promise<{ spreadsheetId: string; totalRowsWritten: number }> {
  const existing = await findFileInFolder(
    accessToken,
    MASTER_SHEET_TITLE,
    'application/vnd.google-apps.spreadsheet',
    rootFolderId
  );

  let spreadsheetId = existing?.id || '';

  if (!spreadsheetId) {
    onProgress?.('Creando Hoja de Cálculo Maestra en Google Sheets...');
    const createRes = await googleFetch(`${DRIVE_API}/files?fields=id`, accessToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: MASTER_SHEET_TITLE,
        mimeType: 'application/vnd.google-apps.spreadsheet',
        parents: [rootFolderId],
      }),
    });
    if (!createRes.ok) {
      const txt = await createRes.text().catch(() => '');
      throw new Error(`No se pudo crear la Hoja Maestra en Google Sheets (${createRes.status}): ${txt.slice(0, 180)}`);
    }
    const created = (await createRes.json()) as { id: string };
    spreadsheetId = created.id;
  }

  // Always inspect actual existing sheets + current grid sizes first (never hardcode "Sheet1")
  const metaRes = await googleFetch(
    `${SHEETS_API}/${spreadsheetId}?fields=sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))`,
    accessToken
  );
  if (!metaRes.ok) {
    const txt = await metaRes.text().catch(() => '');
    throw new Error(`No se pudo leer estructura de Google Sheets (${metaRes.status}): ${txt.slice(0, 180)}`);
  }
  const metaJson = (await metaRes.json()) as {
    sheets?: Array<{
      properties?: {
        sheetId?: number;
        title?: string;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }>;
  };
  const existingSheets = (metaJson.sheets || [])
    .map((s) => ({
      sheetId: s.properties?.sheetId ?? 0,
      title: s.properties?.title || '',
      rowCount: s.properties?.gridProperties?.rowCount ?? 1000,
      columnCount: s.properties?.gridProperties?.columnCount ?? 26,
    }))
    .filter((s) => Boolean(s.title));

  const existingTitleMap = new Map<
    string,
    { sheetId: number; rowCount: number; columnCount: number }
  >();
  existingSheets.forEach((s) =>
    existingTitleMap.set(s.title, {
      sheetId: s.sheetId,
      rowCount: s.rowCount,
      columnCount: s.columnCount,
    })
  );

  const computeGridTarget = (t: BackupSheetTable) => {
    let maxCols = t.headers.length;
    for (let r = 0; r < t.rows.length; r++) {
      if (t.rows[r].length > maxCols) maxCols = t.rows[r].length;
    }
    return {
      // +25 buffer rows so header + all data rows + chunk boundaries never exceed grid limits
      rowCount: Math.max(20, t.rows.length + 25),
      columnCount: Math.max(4, maxCols + 2),
    };
  };

  const structureRequests: Record<string, unknown>[] = [];
  const desiredTitles = new Set(tables.map((t) => t.sheetName));

  // If there's only one initial blank sheet (e.g. "Sheet1" / "Hoja 1") not in desiredTitles, rename it to Resumen_General
  const firstSheet = existingSheets[0];
  if (
    existingSheets.length === 1 &&
    firstSheet &&
    !desiredTitles.has(firstSheet.title) &&
    tables.length > 0 &&
    !existingTitleMap.has(tables[0].sheetName)
  ) {
    const firstGrid = computeGridTarget(tables[0]);
    structureRequests.push({
      updateSheetProperties: {
        properties: {
          sheetId: firstSheet.sheetId,
          title: tables[0].sheetName,
          gridProperties: {
            rowCount: firstGrid.rowCount,
            columnCount: firstGrid.columnCount,
          },
        },
        fields: 'title,gridProperties.rowCount,gridProperties.columnCount',
      },
    });
    existingTitleMap.delete(firstSheet.title);
    existingTitleMap.set(tables[0].sheetName, {
      sheetId: firstSheet.sheetId,
      rowCount: firstGrid.rowCount,
      columnCount: firstGrid.columnCount,
    });
  }

  tables.forEach((t, idx) => {
    const targetGrid = computeGridTarget(t);
    const existingInfo = existingTitleMap.get(t.sheetName);
    if (!existingInfo) {
      structureRequests.push({
        addSheet: {
          properties: {
            title: t.sheetName,
            index: idx,
            gridProperties: {
              rowCount: targetGrid.rowCount,
              columnCount: targetGrid.columnCount,
              frozenRowCount: 1,
            },
          },
        },
      });
    } else if (
      existingInfo.rowCount < targetGrid.rowCount ||
      existingInfo.columnCount < targetGrid.columnCount
    ) {
      // Ensure existing tabs (e.g. Ventas_Base_General with >2500 rows) expand BEFORE writing chunks
      structureRequests.push({
        updateSheetProperties: {
          properties: {
            sheetId: existingInfo.sheetId,
            gridProperties: {
              rowCount: Math.max(existingInfo.rowCount, targetGrid.rowCount),
              columnCount: Math.max(existingInfo.columnCount, targetGrid.columnCount),
            },
          },
          fields: 'gridProperties.rowCount,gridProperties.columnCount',
        },
      });
    }
  });

  if (structureRequests.length > 0) {
    onProgress?.(`Preparando y dimensionando ${tables.length} pestañas en Google Sheets...`);
    const structRes = await googleFetch(`${SHEETS_API}/${spreadsheetId}:batchUpdate`, accessToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: structureRequests }),
    });
    if (!structRes.ok) {
      const txt = await structRes.text().catch(() => '');
      throw new Error(`No se pudieron preparar las pestañas en Google Sheets (${structRes.status}): ${txt.slice(0, 180)}`);
    }
  }

  // Fetch refreshed sheet IDs so we can style headers nicely
  const refreshedMetaRes = await googleFetch(
    `${SHEETS_API}/${spreadsheetId}?fields=sheets(properties(sheetId,title))`,
    accessToken
  );
  const sheetIdByTitle = new Map<string, number>();
  if (refreshedMetaRes.ok) {
    const refreshed = (await refreshedMetaRes.json()) as {
      sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
    };
    (refreshed.sheets || []).forEach((s) => {
      if (s.properties?.title && typeof s.properties.sheetId === 'number') {
        sheetIdByTitle.set(s.properties.title, s.properties.sheetId);
      }
    });
  }

  // Clear existing sheets cleanly so stale rows are removed regardless of width/height
  const rangesToClear = tables.map((t) => escapeSheetTitleForA1(t.sheetName));
  await googleFetch(`${SHEETS_API}/${spreadsheetId}/values:batchClear`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ranges: rangesToClear }),
  });

  // Write data in safe chunks (every 5 sheets or max ~2500 rows per batch request)
  let totalRowsWritten = 0;
  let batchPayload: Array<{ range: string; values: (string | number | boolean)[][] }> = [];
  let batchRowAccumulator = 0;

  const flushValuesBatch = async () => {
    if (batchPayload.length === 0) return;
    const writeRes = await googleFetch(
      `${SHEETS_API}/${spreadsheetId}/values:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: batchPayload,
        }),
      }
    );
    if (!writeRes.ok) {
      const txt = await writeRes.text().catch(() => '');
      throw new Error(`Error escribiendo datos en Google Sheets (${writeRes.status}): ${txt.slice(0, 180)}`);
    }
    batchPayload = [];
    batchRowAccumulator = 0;
  };

  for (let i = 0; i < tables.length; i++) {
    const t = tables[i];
    onProgress?.(`Sincronizando pestaña (${i + 1}/${tables.length}): ${t.sheetName}...`);
    const values: (string | number | boolean)[][] = [t.headers, ...t.rows];
    totalRowsWritten += t.rows.length;

    // For very large tables (e.g. >3500 rows), chunk row ranges so each HTTP payload stays light
    const ROW_CHUNK = 2500;
    if (values.length > ROW_CHUNK) {
      await flushValuesBatch();
      for (let start = 0; start < values.length; start += ROW_CHUNK) {
        const chunk = values.slice(start, start + ROW_CHUNK);
        const startRow = start + 1;
        batchPayload.push({
          range: `${escapeSheetTitleForA1(t.sheetName)}!A${startRow}`,
          values: chunk,
        });
        await flushValuesBatch();
      }
    } else {
      batchPayload.push({
        range: `${escapeSheetTitleForA1(t.sheetName)}!A1`,
        values,
      });
      batchRowAccumulator += values.length;
      if (batchPayload.length >= 6 || batchRowAccumulator >= 2500) {
        await flushValuesBatch();
      }
    }
  }
  await flushValuesBatch();

  // Apply crisp header styling (Pampero dark forest green + gold bold text + frozen row 1)
  const styleRequests: Record<string, unknown>[] = [];
  tables.forEach((t) => {
    const sheetId = sheetIdByTitle.get(t.sheetName);
    if (sheetId === undefined) return;
    styleRequests.push(
      {
        updateSheetProperties: {
          properties: {
            sheetId,
            gridProperties: { frozenRowCount: 1 },
          },
          fields: 'gridProperties.frozenRowCount',
        },
      },
      {
        repeatCell: {
          range: {
            sheetId,
            startRowIndex: 0,
            endRowIndex: 1,
            startColumnIndex: 0,
            endColumnIndex: Math.max(t.headers.length, 1),
          },
          cell: {
            userEnteredFormat: {
              backgroundColor: { red: 0.094, green: 0.137, blue: 0.11 }, // #18231C
              textFormat: {
                foregroundColor: { red: 0.992, green: 0.722, blue: 0.075 }, // #FDB813
                bold: true,
              },
            },
          },
          fields: 'userEnteredFormat(backgroundColor,textFormat)',
        },
      }
    );
  });

  if (styleRequests.length > 0) {
    await googleFetch(`${SHEETS_API}/${spreadsheetId}:batchUpdate`, accessToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: styleRequests }),
    }).catch(() => {
      // Formatting is best-effort; data is already safely saved
    });
  }

  return { spreadsheetId, totalRowsWritten };
}

export async function syncFullBackupToGoogleDrive(params: {
  accessToken: string;
  connectedEmail: string;
  backup: FullSystemBackupFile;
  options: GoogleDriveSyncOptions;
  onProgress?: (p: GoogleDriveSyncProgress) => void;
}): Promise<GoogleDriveSyncResult> {
  const { accessToken, connectedEmail, backup, options, onProgress } = params;

  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(
    now.getMinutes()
  ).padStart(2, '0')}`;

  onProgress?.({
    stage: 'Carpetas de Drive',
    detail: 'Preparando estructura de carpetas en Google Drive...',
    percent: 10,
  });

  const rootFolderId = await ensureDriveFolder(accessToken, ROOT_FOLDER_NAME);
  const tables = buildTabularBackupSheets(backup);

  let masterSheetId: string | undefined;
  let totalRowsWritten = 0;
  let sheetsUpdated = 0;

  if (options.syncMasterSheet) {
    onProgress?.({
      stage: 'Google Sheets',
      detail: `Actualizando ${tables.length} hojas de cálculo por módulo...`,
      percent: 25,
    });
    const sheetRes = await syncMasterGoogleSpreadsheet(
      accessToken,
      rootFolderId,
      tables,
      (detail) => {
        onProgress?.({ stage: 'Google Sheets', detail, percent: 45 });
      }
    );
    masterSheetId = sheetRes.spreadsheetId;
    totalRowsWritten = sheetRes.totalRowsWritten;
    sheetsUpdated = tables.length;
  }

  let excelFileName: string | undefined;
  if (options.uploadExcelSnapshot) {
    onProgress?.({
      stage: 'Backup Excel (.xlsx)',
      detail: 'Generando y subiendo copia histórica en Excel...',
      percent: 62,
    });
    const excelFolderId = await ensureDriveFolder(accessToken, EXCEL_FOLDER_NAME, rootFolderId);
    const excelBuf = buildBackupExcelArrayBuffer(backup);
    excelFileName = `Pampero_Backup_Completo_${stamp}.xlsx`;
    const excelBlob = new Blob([excelBuf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    await uploadBlobToDrive(
      accessToken,
      excelFileName,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      excelFolderId,
      excelBlob
    );
  }

  let jsonFileName: string | undefined;
  if (options.uploadJsonSnapshot) {
    onProgress?.({
      stage: 'Backup Restaurable (.json)',
      detail: 'Subiendo respaldo técnico completo para restauración...',
      percent: 72,
    });
    const jsonFolderId = await ensureDriveFolder(accessToken, JSON_FOLDER_NAME, rootFolderId);
    jsonFileName = `pampero_backup_${stamp}.json`;
    const jsonBlob = new Blob([JSON.stringify(backup, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    await uploadBlobToDrive(
      accessToken,
      jsonFileName,
      'application/json',
      jsonFolderId,
      jsonBlob
    );
  }

  let mediaTotal = 0;
  let mediaUploaded = 0;
  let mediaAlreadyExisted = 0;
  let mediaSkippedCors = 0;

  if (options.syncMediaFiles) {
    const assets = extractBackupMediaAssets(backup);
    mediaTotal = assets.length;
    if (assets.length > 0) {
      onProgress?.({
        stage: 'Fotos y Archivos',
        detail: `Preparando ${assets.length} fotos/PDFs detectados en la base...`,
        percent: 78,
      });
      const mediaRootId = await ensureDriveFolder(
        accessToken,
        MEDIA_ROOT_FOLDER_NAME,
        rootFolderId
      );
      const subfolderIdMap = new Map<BackupMediaFolderKey, string>();
      const existingNamesByFolder = new Map<BackupMediaFolderKey, Set<string>>();

      for (const folderKey of MEDIA_SUBFOLDERS) {
        const hasAny = assets.some((a) => a.folder === folderKey);
        if (!hasAny) continue;
        const sfId = await ensureDriveFolder(accessToken, folderKey, mediaRootId);
        subfolderIdMap.set(folderKey, sfId);
        const existingNames = await listExistingFileNamesInFolder(accessToken, sfId);
        existingNamesByFolder.set(folderKey, existingNames);
      }

      const pendingAssets: BackupMediaAsset[] = [];
      for (const asset of assets) {
        const existingNames = existingNamesByFolder.get(asset.folder);
        if (existingNames?.has(asset.fileName.toLowerCase())) {
          mediaAlreadyExisted++;
        } else {
          pendingAssets.push(asset);
        }
      }

      const UPLOAD_CONCURRENCY = 3;
      let processedNew = 0;

      for (let start = 0; start < pendingAssets.length; start += UPLOAD_CONCURRENCY) {
        const batch = pendingAssets.slice(start, start + UPLOAD_CONCURRENCY);
        await Promise.all(
          batch.map(async (asset) => {
            const targetFolderId = subfolderIdMap.get(asset.folder);
            if (!targetFolderId) return;

            const blob = await resolveAssetBlob(asset);
            processedNew++;
            const pct =
              80 +
              Math.round(
                ((mediaAlreadyExisted + processedNew) / Math.max(assets.length, 1)) * 18
              );
            onProgress?.({
              stage: 'Fotos y Archivos',
              detail: `Respaldando foto/archivo (${processedNew}/${pendingAssets.length}): ${asset.fileName}...`,
              percent: pct,
            });

            if (!blob) {
              mediaSkippedCors++;
              return;
            }

            try {
              await uploadBlobToDrive(
                accessToken,
                asset.fileName,
                asset.mimeType || blob.type || 'application/octet-stream',
                targetFolderId,
                blob
              );
              mediaUploaded++;
              existingNamesByFolder.get(asset.folder)?.add(asset.fileName.toLowerCase());
            } catch (err) {
              if (err instanceof GoogleWorkspaceAuthExpiredError) throw err;
              mediaSkippedCors++;
            }
          })
        );
      }
    }
  }

  onProgress?.({
    stage: 'Completado',
    detail: '¡Sincronización completa con Google Drive y Google Sheets finalizada!',
    percent: 100,
  });

  return {
    syncedAt: new Date().toISOString(),
    connectedEmail,
    rootFolderId,
    rootFolderUrl: `https://drive.google.com/drive/folders/${rootFolderId}`,
    masterSheetId,
    masterSheetUrl: masterSheetId
      ? `https://docs.google.com/spreadsheets/d/${masterSheetId}`
      : undefined,
    sheetsUpdated,
    totalRowsWritten,
    excelFileName,
    jsonFileName,
    mediaTotal,
    mediaUploaded,
    mediaAlreadyExisted,
    mediaSkippedCors,
  };
}
