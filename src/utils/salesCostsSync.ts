import { CRMSale, SalesBatchRecord, SalesCashWithdrawalRecord } from '../types';
import { normalizeBranchKey } from './rrhhBranches';
import { formatARS, normalizeSalesLocal } from './salesHelpers';

export interface MergedSalesSyncResult {
  mergedSales: CRMSale[];
  ventaSyncedCount: number;
  ventaSyncedTotal: number;
  ventaTotalUnits: number;
  manualKeptCount: number;
  overriddenManualCount: number;
}

/**
 * Sincroniza las ventas consolidadas del Módulo Venta (Base_General / sales_batches)
 * hacia Costos & Finanzas (formato CRMSale agrupado por fecha y sucursal),
 * evitando duplicar con cargas manuales previas en crm_sales de la misma fecha y local.
 */
export function mergeSalesWithVentaBatches(
  manualSales: CRMSale[],
  salesBatches: SalesBatchRecord[],
  resolveBranchName?: (raw: string) => string
): MergedSalesSyncResult {
  const byDayBranch = new Map<
    string,
    {
      dateIso: string;
      branchKey: string;
      displayBranch: string;
      total: number;
      units: number;
      invoicesSet: Set<string>;
      rowCount: number;
      salonTotal: number;
      empresaTotal: number;
      ef: number;
      db: number;
      cr: number;
      mp: number;
      md: number;
      cc: number;
      ch: number;
      latestUpdatedAt: string;
      createdBy: string;
    }
  >();

  salesBatches.forEach((batch) => {
    (batch.rows || []).forEach((row) => {
      const dateIso = String(row.dateIso || batch.dateIso || '').slice(0, 10);
      if (!dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return;

      const rawBranch = row.local || batch.branch || 'CIUDAD';
      const normLocal = normalizeSalesLocal(rawBranch);
      const branchKey = normalizeBranchKey(normLocal) || normLocal.toLowerCase();
      const mapKey = `${dateIso}__${branchKey}`;

      const resolvedDisplay = resolveBranchName
        ? resolveBranchName(normLocal)
        : normLocal;

      let bucket = byDayBranch.get(mapKey);
      if (!bucket) {
        bucket = {
          dateIso,
          branchKey,
          displayBranch: resolvedDisplay || normLocal,
          total: 0,
          units: 0,
          invoicesSet: new Set<string>(),
          rowCount: 0,
          salonTotal: 0,
          empresaTotal: 0,
          ef: 0,
          db: 0,
          cr: 0,
          mp: 0,
          md: 0,
          cc: 0,
          ch: 0,
          latestUpdatedAt: batch.updatedAt || batch.createdAt || '',
          createdBy: batch.createdBy || 'Módulo Venta',
        };
        byDayBranch.set(mapKey, bucket);
      }

      const rowTotal = Number(row.total) || 0;
      const rowQty = Number(row.cantidad) || 0;
      bucket.total += rowTotal;
      bucket.units += rowQty;
      bucket.rowCount += 1;

      if (row.factura && String(row.factura).trim()) {
        bucket.invoicesSet.add(String(row.factura).trim().toUpperCase());
      }
      if (row.tipoCliente === 'Empresa') {
        bucket.empresaTotal += rowTotal;
      } else {
        bucket.salonTotal += rowTotal;
      }

      bucket.ef += Number(row.efectivo) || 0;
      bucket.db += Number(row.debito) || 0;
      bucket.cr += Number(row.credito) || 0;
      bucket.mp += Number(row.mercadoPago) || 0;
      bucket.md += Number(row.modo) || 0;
      bucket.cc += Number(row.cuentaCorriente) || 0;
      bucket.ch += Number(row.cheque) || 0;

      if ((batch.updatedAt || '') > bucket.latestUpdatedAt) {
        bucket.latestUpdatedAt = batch.updatedAt || '';
      }
    });
  });

  const syncedSales: CRMSale[] = [];
  let ventaSyncedTotal = 0;
  let ventaTotalUnits = 0;

  byDayBranch.forEach((b) => {
    const invCount = b.invoicesSet.size > 0 ? b.invoicesSet.size : b.rowCount;
    const roundedTotal = Math.round(b.total * 100) / 100;
    ventaSyncedTotal += roundedTotal;
    ventaTotalUnits += b.units;

    const breakdownParts: string[] = [];
    if (b.salonTotal > 0) breakdownParts.push(`Salón ${formatARS(b.salonTotal)}`);
    if (b.empresaTotal > 0) breakdownParts.push(`Empresas ${formatARS(b.empresaTotal)}`);

    syncedSales.push({
      id: `venta-sync-${b.dateIso}-${b.branchKey}`,
      date: b.dateIso,
      branch: b.displayBranch,
      period: 'Diario',
      amount: roundedTotal,
      totalDaily: roundedTotal,
      source: 'modulo_venta',
      unitsCount: b.units,
      invoicesCount: invCount,
      salonTotal: b.salonTotal,
      empresaTotal: b.empresaTotal,
      detail: `Sincronizado Módulo Venta · ${invCount} comp. · ${b.units} u.${breakdownParts.length ? ` (${breakdownParts.join(' / ')})` : ''}`,
      registeredBy: b.createdBy,
      updatedAt: b.latestUpdatedAt,
    });
  });

  // Mantener cargas manuales de crm_sales únicamente para fechas/sucursales que NO estén cubiertas por Módulo Venta
  let overriddenManualCount = 0;
  const keptManualSales: CRMSale[] = [];

  manualSales.forEach((ms) => {
    const d = String(ms.date || '').slice(0, 10);
    const bKey = normalizeBranchKey(ms.branch || '') || String(ms.branch || '').toLowerCase().trim();
    const isCovered = ms.period === 'Diario' || !ms.period ? byDayBranch.has(`${d}__${bKey}`) : false;
    if (isCovered) {
      overriddenManualCount += 1;
    } else {
      keptManualSales.push({
        ...ms,
        source: ms.source || 'manual',
      });
    }
  });

  const mergedSales = [...syncedSales, ...keptManualSales].sort((a, b) =>
    (b.date || '').localeCompare(a.date || '')
  );

  return {
    mergedSales,
    ventaSyncedCount: syncedSales.length,
    ventaSyncedTotal,
    ventaTotalUnits,
    manualKeptCount: keptManualSales.length,
    overriddenManualCount,
  };
}

/**
 * Agrupa retiros de efectivo firmados por fecha+local para cruzar con Control_Cierres y Carga_Público.
 */
export function groupWithdrawalsByDayBranch(
  withdrawals: SalesCashWithdrawalRecord[]
): Map<string, { total: number; count: number; items: SalesCashWithdrawalRecord[] }> {
  const map = new Map<string, { total: number; count: number; items: SalesCashWithdrawalRecord[] }>();
  withdrawals.forEach((w) => {
    const dateIso = String(w.dateIso || '').slice(0, 10);
    const localNorm = normalizeSalesLocal(w.local || '');
    if (!dateIso || !localNorm) return;
    const key = `${dateIso}__${localNorm}`;
    const existing = map.get(key) || { total: 0, count: 0, items: [] };
    existing.total += Number(w.amount) || 0;
    existing.count += 1;
    existing.items.push(w);
    map.set(key, existing);
  });
  return map;
}
