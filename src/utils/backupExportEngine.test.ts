import test from 'node:test';
import assert from 'node:assert/strict';
import type { FullSystemBackupFile } from '../services/firebase';
import {
  buildBackupExcelArrayBuffer,
  buildTabularBackupSheets,
  extractBackupMediaAssets,
  sanitizeCellValue,
  sanitizeSheetName,
} from './backupExportEngine';

function createSampleBackup(): FullSystemBackupFile {
  return {
    app: 'pampero_gran_mendoza',
    schemaVersion: 1,
    exportedAt: '2026-12-15T12:00:00.000Z',
    exportedBy: 'joaquinnievass20@gmail.com',
    totalDocuments: 5,
    counts: {
      productos: 1,
      sales_batches: 1,
      price_quotes: 1,
      crm_tareas: 1,
      crm_contacts: 1,
    },
    collections: {
      productos: {
        p1: {
          code: '11111001',
          name: 'Camisa de Trabajo',
          category: 'Hombre',
          price: 28296,
          imageUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
          images: [
            'https://firebasestorage.googleapis.com/v0/b/pampero-catalogo/o/camisa.jpg?alt=media',
          ],
        },
      },
      sales_batches: {
        b1: {
          source: 'publico',
          branch: 'MAIPU',
          dateIso: '2026-12-14',
          createdBy: 'Guadalupe',
          rows: [
            {
              dateIso: '2026-12-14',
              fecha: '14/12/2026',
              local: 'MAIPU',
              vendedor: 'General',
              factura: 'FCV B 0001-00001001',
              tipoCliente: 'Salón',
              cliente: 'Consumidor Final',
              codigo: '11111001',
              detalle: 'CAMISA DE TRABAJO',
              cantidad: 2,
              precioUnitario: 28296,
              efectivo: 56592,
              debito: 0,
              credito: 0,
              mercadoPago: 0,
              modo: 0,
              cuentaCorriente: 0,
              cheque: 0,
              total: 56592,
              hora: '17:40:00',
            },
          ],
        },
      },
      price_quotes: {
        q1: {
          quoteNumber: '001076',
          companyName: 'CAVAGNARO',
          branch: 'Ciudad',
          createdBySeller: 'Santiago',
          status: 'aprobada',
          subtotal: 100000,
          ivaAmount: 21000,
          total: 121000,
          items: [
            {
              code: '11111001',
              name: 'CAMISA',
              colorName: 'AZUL MARINO',
              quantity: 4,
              unitPrice: 25000,
              lineTotal: 100000,
            },
          ],
        },
      },
      crm_tareas: {
        t1: {
          title: 'Revisar vidriera',
          branch: 'Todas',
          photos: [
            {
              id: 'ph1',
              branch: 'Maipú',
              url: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/',
            },
          ],
        },
      },
      crm_contacts: {
        c1: {
          category: 'Empresa',
          name: 'CAVAGNARO',
          logoSpec: {
            pdfUrl: 'data:application/pdf;base64,JVBERi0xLjQK',
          },
        },
      },
    },
  };
}

test('buildTabularBackupSheets generates Resumen_General, unpacked sales rows, quote details, and sanitizes data URLs', () => {
  const backup = createSampleBackup();
  const sheets = buildTabularBackupSheets(backup);

  assert.equal(sheets[0].sheetName, 'Resumen_General');
  const salesSheet = sheets.find((s) => s.sheetName === 'Ventas_Base_General');
  assert.ok(salesSheet);
  assert.equal(salesSheet.rows.length, 1);
  assert.equal(salesSheet.rows[0][2], 'MAIPU');
  assert.equal(salesSheet.rows[0][18], 56592);

  const productsSheet = sheets.find((s) => s.sheetName === 'Catalogo_Productos');
  assert.ok(productsSheet);
  assert.equal(productsSheet.rows.length, 1);
  assert.match(String(productsSheet.rows[0][11]), /Imagen embebida/);

  const quoteDetail = sheets.find((s) => s.sheetName === 'Cotizaciones_Detalle');
  assert.ok(quoteDetail);
  assert.equal(quoteDetail.rows.length, 1);
  assert.equal(quoteDetail.rows[0][5], 'AZUL MARINO');
});

test('extractBackupMediaAssets discovers photos and PDFs across modules and classifies into Drive folders', () => {
  const backup = createSampleBackup();
  const assets = extractBackupMediaAssets(backup);

  assert.equal(assets.length, 4);
  assert.ok(assets.some((a) => a.folder === 'Fotos_Catalogo' && a.isDataUrl && a.mimeType === 'image/png'));
  assert.ok(assets.some((a) => a.folder === 'Fotos_Catalogo' && !a.isDataUrl && a.sourceUrl.includes('firebasestorage')));
  assert.ok(assets.some((a) => a.folder === 'Fotos_Tareas' && a.fileName.toLowerCase().includes('maipu')));
  assert.ok(assets.some((a) => a.folder === 'Logos_y_PDFs_Empresas' && a.mimeType === 'application/pdf'));
});

test('sanitizeSheetName and sanitizeCellValue enforce Excel/Sheets safety limits', () => {
  const used = new Set<string>();
  const s1 = sanitizeSheetName('Mi/Hoja:Muy*Larga?Con[Caracteres]Prohibidos12345', used);
  const s2 = sanitizeSheetName('Mi/Hoja:Muy*Larga?Con[Caracteres]Prohibidos12345', used);
  assert.ok(s1.length <= 31);
  assert.ok(s2.length <= 31);
  assert.notEqual(s1, s2);
  assert.equal(/[\\/?*[\]:]/.test(s1), false);

  const longText = 'A'.repeat(40000);
  const sanitized = String(sanitizeCellValue(longText));
  assert.ok(sanitized.length <= 30000);
});

test('buildBackupExcelArrayBuffer produces a valid non-empty XLSX binary buffer', () => {
  const backup = createSampleBackup();
  const buf = buildBackupExcelArrayBuffer(backup);
  assert.ok(buf.byteLength > 1000);
  // ZIP header "PK" for .xlsx
  const header = new Uint8Array(buf.slice(0, 2));
  assert.equal(header[0], 0x50);
  assert.equal(header[1], 0x4b);
});
