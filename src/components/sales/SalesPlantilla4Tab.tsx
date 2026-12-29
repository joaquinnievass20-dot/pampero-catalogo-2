import React, { useEffect, useMemo, useState } from 'react';
import {
  PriceListItem,
  SalesCuentaCorrienteRecord,
  SalesGeneralRow,
  SalesHistorialCobroRecord,
  SalesLiqColaboradorProfile,
  SalesModuleAppearanceConfig,
  SalesNoVentaRecord,
  SyncablePriceColumnKey,
} from '../../types';
import {
  DEFAULT_SALES_APPEARANCE_CONFIG,
  formatARS,
  formatARSCompact,
  getTodayIsoLocal,
  normalizeNoVentaLocal,
  normalizeSalesLocal,
} from '../../utils/salesHelpers';
import {
  DEFAULT_SYNC_PRICE_COLUMN,
  getSyncedItemPrice,
  SyncPriceColumnSource,
} from '../../utils/pricingSyncColumn';
import { fixUtf8Encoding } from '../../utils/encodingUtils';
import {
  resolveCanonicalSellerName,
  TeamAccountMember,
} from '../../utils/teamAccountsRules';
import {
  AlertTriangle,
  Building2,
  Clock,
  DollarSign,
  Download,
  PackageX,
  Percent,
  Receipt,
  Search,
  Store,
  TrendingUp,
  Users,
} from 'lucide-react';

interface SalesPlantilla4TabProps {
  allRows: SalesGeneralRow[];
  filteredRows: SalesGeneralRow[];
  filteredNoVentas: SalesNoVentaRecord[];
  cuentaCorriente: SalesCuentaCorrienteRecord[];
  historialCobros: SalesHistorialCobroRecord[];
  liqProfiles: SalesLiqColaboradorProfile[];
  priceListItems: PriceListItem[];
  syncPriceColumn?: SyncPriceColumnSource;
  branchNames?: string[];
  selectedGlobalBranch?: string;
  appearanceConfig?: SalesModuleAppearanceConfig;
  staffAccounts?: TeamAccountMember[];
}

const MONTH_SHORT_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const formatYmLabel = (ym: string): string => {
  const [y, m] = (ym || '').split('-');
  const idx = Number(m) - 1;
  if (!y || idx < 0 || idx > 11) return ym;
  return `${MONTH_SHORT_ES[idx]} ${y.slice(-2)}`;
};

const daysBetweenIso = (fromIso: string, toIso: string): number => {
  if (!fromIso || !toIso) return 0;
  const a = new Date(`${fromIso.slice(0, 10)}T00:00:00`).getTime();
  const b = new Date(`${toIso.slice(0, 10)}T00:00:00`).getTime();
  if (isNaN(a) || isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / (1000 * 60 * 60 * 24)));
};

const getTicketKey = (r: SalesGeneralRow): string => {
  const f = (r.factura || '').trim();
  if (f && f !== '-' && f.toLowerCase() !== 's/n') {
    return `${normalizeSalesLocal(r.local)}::${f}`;
  }
  return `${normalizeSalesLocal(r.local)}::${r.dateIso}::${(r.hora || '').slice(0, 5)}::${(r.vendedor || '').trim()}::${(r.cliente || '').trim()}`;
};

export const SalesPlantilla4Tab: React.FC<SalesPlantilla4TabProps> = ({
  allRows,
  filteredRows,
  filteredNoVentas,
  cuentaCorriente,
  historialCobros,
  liqProfiles,
  priceListItems,
  syncPriceColumn = DEFAULT_SYNC_PRICE_COLUMN,
  branchNames = [],
  selectedGlobalBranch = 'TODOS',
  appearanceConfig,
  staffAccounts = [],
}) => {
  const app = appearanceConfig || DEFAULT_SALES_APPEARANCE_CONFIG;
  const cardBg = app.cardBgColor || '#121212';
  const primaryColor = app.primaryColor || '#FDB813';
  const todayIso = getTodayIsoLocal();

  const [deadStockDays, setDeadStockDays] = useState<30 | 60 | 90 | 180 | 0>(60);
  const [deadStockLocal, setDeadStockLocal] = useState<string>(
    selectedGlobalBranch && selectedGlobalBranch !== 'TODOS'
      ? normalizeSalesLocal(selectedGlobalBranch)
      : 'TODOS'
  );
  const [deadStockStatus, setDeadStockStatus] = useState<'all_slow' | 'zero' | 'low'>('all_slow');
  const [lowSalesThreshold, setLowSalesThreshold] = useState<number>(3);
  const [deadStockSector, setDeadStockSector] = useState<string>('TODOS');
  const [deadStockSearch, setDeadStockSearch] = useState<string>('');
  const [deadStockSort, setDeadStockSort] = useState<'units_asc' | 'days_desc' | 'price_desc'>('units_asc');
  const [deadStockVisibleCount, setDeadStockVisibleCount] = useState<number>(50);
  const [selectedLiqProfileId, setSelectedLiqProfileId] = useState<string>(liqProfiles[0]?.id || '');

  useEffect(() => {
    if (selectedGlobalBranch && selectedGlobalBranch !== 'TODOS') {
      setDeadStockLocal(normalizeSalesLocal(selectedGlobalBranch));
    } else {
      setDeadStockLocal('TODOS');
    }
  }, [selectedGlobalBranch]);

  // =========================================================================
  // 1. TICKET PROMEDIO, UPT (PRENDAS POR TICKET) Y TASA DE CONVERSIÓN REAL
  // =========================================================================
  const commercialStats = useMemo(() => {
    const ticketMap = new Map<
      string,
      { total: number; units: number; local: string; vendedor: string; ym: string; hour: string }
    >();

    filteredRows.forEach((r) => {
      const tk = getTicketKey(r);
      const local = normalizeSalesLocal(r.local || 'SIN LOCAL');
      const vendedor = resolveCanonicalSellerName(
        fixUtf8Encoding(r.vendedor || ''),
        staffAccounts,
        { fallback: 'General', includeBranchLabels: false }
      );
      const ym = (r.dateIso || '').slice(0, 7);
      const hour = String(r.horaGraf || (r.hora || '').slice(0, 2) || '').padStart(2, '0');
      const cur = ticketMap.get(tk) || { total: 0, units: 0, local, vendedor, ym, hour };
      cur.total += Number(r.total) || 0;
      cur.units += Math.max(0, Number(r.cantidad) || 0);
      ticketMap.set(tk, cur);
    });

    const totalTickets = ticketMap.size;
    let totalAmount = 0;
    let totalUnits = 0;

    const byLocal = new Map<string, { tickets: number; amount: number; units: number; noVentas: number }>();
    const bySeller = new Map<string, { tickets: number; amount: number; units: number; noVentas: number }>();
    const byMonth = new Map<string, { tickets: number; amount: number; units: number }>();
    const byHour = new Map<string, { tickets: number; noVentas: number }>();

    ticketMap.forEach((t) => {
      totalAmount += t.total;
      totalUnits += t.units;

      const loc = byLocal.get(t.local) || { tickets: 0, amount: 0, units: 0, noVentas: 0 };
      loc.tickets += 1;
      loc.amount += t.total;
      loc.units += t.units;
      byLocal.set(t.local, loc);

      const sel = bySeller.get(t.vendedor) || { tickets: 0, amount: 0, units: 0, noVentas: 0 };
      sel.tickets += 1;
      sel.amount += t.total;
      sel.units += t.units;
      bySeller.set(t.vendedor, sel);

      if (t.ym) {
        const m = byMonth.get(t.ym) || { tickets: 0, amount: 0, units: 0 };
        m.tickets += 1;
        m.amount += t.total;
        m.units += t.units;
        byMonth.set(t.ym, m);
      }

      if (t.hour && Number(t.hour) >= 8 && Number(t.hour) <= 21) {
        const h = byHour.get(t.hour) || { tickets: 0, noVentas: 0 };
        h.tickets += 1;
        byHour.set(t.hour, h);
      }
    });

    const stockOrSizeReasons = new Map<string, number>();
    let stockOrSizeNoVentas = 0;

    filteredNoVentas.forEach((nv) => {
      const local = normalizeNoVentaLocal(nv.local);
      const loc = byLocal.get(local) || { tickets: 0, amount: 0, units: 0, noVentas: 0 };
      loc.noVentas += 1;
      byLocal.set(local, loc);

      const vendedor = resolveCanonicalSellerName(
        fixUtf8Encoding(nv.vendedor || ''),
        staffAccounts,
        { fallback: 'General', includeBranchLabels: false }
      );
      const sel = bySeller.get(vendedor) || { tickets: 0, amount: 0, units: 0, noVentas: 0 };
      sel.noVentas += 1;
      bySeller.set(vendedor, sel);

      const hr = String(nv.horaGraf || (nv.hora || '').slice(0, 2) || '').padStart(2, '0');
      if (hr && Number(hr) >= 8 && Number(hr) <= 21) {
        const h = byHour.get(hr) || { tickets: 0, noVentas: 0 };
        h.noVentas += 1;
        byHour.set(hr, h);
      }

      const reason = fixUtf8Encoding(nv.razon || 'Sin motivo').trim();
      stockOrSizeReasons.set(reason, (stockOrSizeReasons.get(reason) || 0) + 1);
      const normR = reason.toLowerCase();
      if (normR.includes('talle') || normR.includes('stock') || normR.includes('faltante') || normR.includes('sin')) {
        stockOrSizeNoVentas += 1;
      }
    });

    const avgTicket = totalTickets > 0 ? totalAmount / totalTickets : 0;
    const avgUpt = totalTickets > 0 ? totalUnits / totalTickets : 0;
    const totalInteractions = totalTickets + filteredNoVentas.length;
    const conversionPct = totalInteractions > 0 ? (totalTickets / totalInteractions) * 100 : 0;
    const estimatedLostTotal = filteredNoVentas.length * avgTicket;
    const estimatedLostStock = stockOrSizeNoVentas * avgTicket;

    const localList = Array.from(byLocal.entries())
      .map(([local, v]) => {
        const interactions = v.tickets + v.noVentas;
        const avgTk = v.tickets > 0 ? v.amount / v.tickets : 0;
        return {
          local,
          tickets: v.tickets,
          noVentas: v.noVentas,
          avgTicket: avgTk,
          upt: v.tickets > 0 ? v.units / v.tickets : 0,
          conversionPct: interactions > 0 ? (v.tickets / interactions) * 100 : 0,
          lostEst: v.noVentas * (avgTk || avgTicket),
        };
      })
      .sort((a, b) => b.avgTicket - a.avgTicket);

    const sellerList = Array.from(bySeller.entries())
      .map(([vendedor, v]) => {
        const interactions = v.tickets + v.noVentas;
        return {
          vendedor,
          tickets: v.tickets,
          noVentas: v.noVentas,
          avgTicket: v.tickets > 0 ? v.amount / v.tickets : 0,
          upt: v.tickets > 0 ? v.units / v.tickets : 0,
          conversionPct: interactions > 0 ? (v.tickets / interactions) * 100 : 0,
          amount: v.amount,
        };
      })
      .filter((s) => s.tickets + s.noVentas > 0)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 10);

    const monthlyTickets = Array.from(byMonth.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-12)
      .map(([ym, v]) => ({
        ym,
        label: formatYmLabel(ym),
        avgTicket: v.tickets > 0 ? v.amount / v.tickets : 0,
        upt: v.tickets > 0 ? v.units / v.tickets : 0,
        tickets: v.tickets,
      }));

    const hoursRange = ['09', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20'];
    const hourlyConversion = hoursRange.map((hr) => {
      const h = byHour.get(hr) || { tickets: 0, noVentas: 0 };
      const tot = h.tickets + h.noVentas;
      return {
        hour: `${hr}h`,
        tickets: h.tickets,
        noVentas: h.noVentas,
        pct: tot > 0 ? (h.tickets / tot) * 100 : 0,
      };
    });

    const topLostReasons = Array.from(stockOrSizeReasons.entries())
      .map(([reason, count]) => ({
        reason,
        count,
        lostEst: count * avgTicket,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    return {
      totalTickets,
      avgTicket,
      avgUpt,
      conversionPct,
      estimatedLostTotal,
      estimatedLostStock,
      stockOrSizeNoVentas,
      localList,
      sellerList,
      monthlyTickets,
      hourlyConversion,
      topLostReasons,
    };
  }, [filteredRows, filteredNoVentas, staffAccounts]);

  // =========================================================================
  // 2. MIX SALÓN VS EMPRESAS & CARTERA NUEVA VS CARTERA VIEJA
  // =========================================================================
  const mixStats = useMemo(() => {
    let salonTotal = 0;
    let empresaTotal = 0;
    let carteraNueva = 0;
    let carteraVieja = 0;
    let carteraSinClasificar = 0;

    const byMonth = new Map<string, { salon: number; empresa: number; nueva: number; vieja: number }>();

    filteredRows.forEach((r) => {
      const amt = Number(r.total) || 0;
      const ym = (r.dateIso || '').slice(0, 7);
      const isEmp = (r.tipoCliente || '').toLowerCase().includes('empresa');
      const m = ym ? byMonth.get(ym) || { salon: 0, empresa: 0, nueva: 0, vieja: 0 } : null;

      if (isEmp) {
        empresaTotal += amt;
        if (m) m.empresa += amt;
        const te = (r.tipoEmpresa || '').toLowerCase();
        if (te.includes('nueva')) {
          carteraNueva += amt;
          if (m) m.nueva += amt;
        } else if (te.includes('vieja') || te.includes('recurrente') || te.includes('cartera')) {
          carteraVieja += amt;
          if (m) m.vieja += amt;
        } else {
          carteraSinClasificar += amt;
        }
      } else {
        salonTotal += amt;
        if (m) m.salon += amt;
      }

      if (ym && m) byMonth.set(ym, m);
    });

    const grandTotal = salonTotal + empresaTotal;
    const empClassified = carteraNueva + carteraVieja + carteraSinClasificar;
    const series = Array.from(byMonth.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-12)
      .map(([ym, v]) => ({
        ym,
        label: formatYmLabel(ym),
        salon: v.salon,
        empresa: v.empresa,
        total: v.salon + v.empresa,
      }));

    return {
      salonTotal,
      empresaTotal,
      salonPct: grandTotal > 0 ? (salonTotal / grandTotal) * 100 : 0,
      empresaPct: grandTotal > 0 ? (empresaTotal / grandTotal) * 100 : 0,
      carteraNueva,
      carteraVieja,
      carteraSinClasificar,
      nuevaPct: empClassified > 0 ? (carteraNueva / empClassified) * 100 : 0,
      viejaPct: empClassified > 0 ? (carteraVieja / empClassified) * 100 : 0,
      series,
      maxMonthly: Math.max(1, ...series.map((s) => s.total)),
    };
  }, [filteredRows]);

  // =========================================================================
  // 3. ANTIGÜEDAD DE DEUDA (AGING CTA CTE) & DÍAS PROMEDIO DE COBRO (DSO)
  // =========================================================================
  const agingStats = useMemo(() => {
    const buckets = [
      { key: '0_15', label: '0–15 días', color: '#10B981', amount: 0, count: 0 },
      { key: '16_30', label: '16–30 días', color: '#FDB813', amount: 0, count: 0 },
      { key: '31_60', label: '31–60 días', color: '#F97316', amount: 0, count: 0 },
      { key: '60_plus', label: '+60 días', color: '#EF4444', amount: 0, count: 0 },
    ];

    const clientDebt = new Map<string, { amount: number; count: number; maxDays: number }>();
    let totalDebt = 0;

    cuentaCorriente.forEach((cc) => {
      const amt = Number(cc.montoDeuda) || 0;
      if (amt <= 0) return;
      totalDebt += amt;
      const age = daysBetweenIso(cc.fechaFacturaIso || cc.createdAt || todayIso, todayIso);
      if (age <= 15) {
        buckets[0].amount += amt;
        buckets[0].count += 1;
      } else if (age <= 30) {
        buckets[1].amount += amt;
        buckets[1].count += 1;
      } else if (age <= 60) {
        buckets[2].amount += amt;
        buckets[2].count += 1;
      } else {
        buckets[3].amount += amt;
        buckets[3].count += 1;
      }

      const cli = fixUtf8Encoding(cc.cliente || 'Sin cliente').trim();
      const cur = clientDebt.get(cli) || { amount: 0, count: 0, maxDays: 0 };
      cur.amount += amt;
      cur.count += 1;
      cur.maxDays = Math.max(cur.maxDays, age);
      clientDebt.set(cli, cur);
    });

    // DSO desde Historial_Cobros
    const dsoByClient = new Map<string, { totalDays: number; count: number; totalPaid: number }>();
    let totalDsoDays = 0;
    let totalDsoCount = 0;

    historialCobros.forEach((hc) => {
      const fIso = hc.fechaFacturaIso || '';
      const pIso = hc.fechaPagoIso || '';
      if (!fIso || !pIso) return;
      const d = daysBetweenIso(fIso, pIso);
      totalDsoDays += d;
      totalDsoCount += 1;
      const cli = fixUtf8Encoding(hc.cliente || 'Sin cliente').trim();
      const cur = dsoByClient.get(cli) || { totalDays: 0, count: 0, totalPaid: 0 };
      cur.totalDays += d;
      cur.count += 1;
      cur.totalPaid += Number(hc.monto) || 0;
      dsoByClient.set(cli, cur);
    });

    const avgDso = totalDsoCount > 0 ? Math.round((totalDsoDays / totalDsoCount) * 10) / 10 : 0;
    const topDebtors = Array.from(clientDebt.entries())
      .map(([cliente, v]) => ({ cliente, ...v }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 8);

    const clientDsoList = Array.from(dsoByClient.entries())
      .map(([cliente, v]) => ({
        cliente,
        avgDays: Math.round((v.totalDays / v.count) * 10) / 10,
        count: v.count,
        totalPaid: v.totalPaid,
      }))
      .sort((a, b) => b.avgDays - a.avgDays)
      .slice(0, 8);

    return {
      buckets,
      totalDebt,
      avgDso,
      totalDsoCount,
      topDebtors,
      clientDsoList,
    };
  }, [cuentaCorriente, historialCobros, todayIso]);

  // =========================================================================
  // 4. PRODUCTOS SIN VENTA O MUY POCA VENTA POR LOCAL
  // =========================================================================
  const deadStockStats = useMemo(() => {
    // 1) Locales disponibles (combinando branchNames configurados + locales presentes en ventas)
    const localsSet = new Set<string>();
    branchNames.forEach((b) => {
      const n = normalizeSalesLocal(b);
      if (n && n !== 'SIN LOCAL') localsSet.add(n);
    });
    allRows.forEach((r) => {
      const n = normalizeSalesLocal(r.local || '');
      if (n && n !== 'SIN LOCAL') localsSet.add(n);
    });
    if (localsSet.size === 0) {
      localsSet.add('CIUDAD');
      localsSet.add('LUJAN DE CUYO');
      localsSet.add('MAIPU');
    }
    const availableLocals = Array.from(localsSet).sort((a, b) => a.localeCompare(b, 'es'));

    // 2) Universo completo de productos: Lista de Precios / Base Producto + cualquier producto vendido en historial
    interface CatalogEntry {
      key: string;
      code: string;
      codeNorm: string;
      name: string;
      nameNorm: string;
      sector: string;
      lista: number;
    }

    const catalogMap = new Map<string, CatalogEntry>();
    const codeToCatalogKey = new Map<string, string>();
    const nameToCatalogKey = new Map<string, string>();

    priceListItems
      .filter((item) => !item.hidden)
      .forEach((item) => {
        const code = String(item.code || '').trim();
        const codeNorm = code.toUpperCase();
        const name = fixUtf8Encoding(item.name || '').trim();
        const nameNorm = name.toUpperCase();
        if (!codeNorm && !nameNorm) return;
        const key = codeNorm || `NAME::${nameNorm}`;
        if (!catalogMap.has(key)) {
          catalogMap.set(key, {
            key,
            code: code || '—',
            codeNorm,
            name: name || code || 'Sin nombre',
            nameNorm,
            sector: fixUtf8Encoding(String(item.sector || 'OTROS')).trim() || 'OTROS',
            lista: getSyncedItemPrice(item, syncPriceColumn) || Number(item.lista || item.publico || 0),
          });
          if (codeNorm) codeToCatalogKey.set(codeNorm, key);
          if (nameNorm) nameToCatalogKey.set(nameNorm, key);
        }
      });

    // Incorporar artículos que hayan tenido ventas históricas aunque no estén cargados en lista de precios
    allRows.forEach((r) => {
      const code = String(r.codigo || '').trim();
      const codeNorm = code.toUpperCase();
      const name = fixUtf8Encoding(r.detalle || '').trim();
      const nameNorm = name.toUpperCase();
      if (!codeNorm && !nameNorm) return;
      if (
        (codeNorm && codeToCatalogKey.has(codeNorm)) ||
        (nameNorm && nameToCatalogKey.has(nameNorm))
      ) {
        return;
      }
      const key = codeNorm || `NAME::${nameNorm}`;
      if (!catalogMap.has(key)) {
        const qty = Math.max(1, Number(r.cantidad) || 1);
        const unitPrice = (Number(r.total) || 0) / qty;
        catalogMap.set(key, {
          key,
          code: code || '—',
          codeNorm,
          name: name || code || 'Artículo histórico',
          nameNorm,
          sector: 'HISTÓRICO VENTAS',
          lista: unitPrice > 0 ? Math.round(unitPrice) : 0,
        });
        if (codeNorm) codeToCatalogKey.set(codeNorm, key);
        if (nameNorm) nameToCatalogKey.set(nameNorm, key);
      }
    });

    const allCatalog = Array.from(catalogMap.values());
    const sectors = Array.from(new Set(allCatalog.map((i) => i.sector))).sort((a, b) =>
      a.localeCompare(b, 'es')
    );

    // 3) Indexar ventas por producto y por local (unidades en ventana, facturación y última venta)
    interface SalesBucket {
      units: number;
      revenue: number;
      lastSaleDate: string;
    }

    const salesByProductLocal = new Map<string, Map<string, SalesBucket>>();
    const salesByProductGlobal = new Map<string, SalesBucket>();

    allRows.forEach((r) => {
      const codeNorm = String(r.codigo || '').trim().toUpperCase();
      const nameNorm = fixUtf8Encoding(r.detalle || '').trim().toUpperCase();
      const productKey =
        (codeNorm && codeToCatalogKey.get(codeNorm)) ||
        (nameNorm && nameToCatalogKey.get(nameNorm));
      if (!productKey) return;

      const local = normalizeSalesLocal(r.local || '');
      const d = (r.dateIso || '').slice(0, 10);
      const qty = Math.max(0, Number(r.cantidad) || 0);
      const rev = Math.max(0, Number(r.total) || 0);
      const inWindow = deadStockDays === 0 || (d ? daysBetweenIso(d, todayIso) <= deadStockDays : false);

      // Global bucket
      const gCur = salesByProductGlobal.get(productKey) || { units: 0, revenue: 0, lastSaleDate: '' };
      if (d && (!gCur.lastSaleDate || d > gCur.lastSaleDate)) gCur.lastSaleDate = d;
      if (inWindow) {
        gCur.units += qty;
        gCur.revenue += rev;
      }
      salesByProductGlobal.set(productKey, gCur);

      // Local bucket
      if (local && local !== 'SIN LOCAL') {
        let localMap = salesByProductLocal.get(productKey);
        if (!localMap) {
          localMap = new Map<string, SalesBucket>();
          salesByProductLocal.set(productKey, localMap);
        }
        const lCur = localMap.get(local) || { units: 0, revenue: 0, lastSaleDate: '' };
        if (d && (!lCur.lastSaleDate || d > lCur.lastSaleDate)) lCur.lastSaleDate = d;
        if (inWindow) {
          lCur.units += qty;
          lCur.revenue += rev;
        }
        localMap.set(local, lCur);
      }
    });

    const sectorFilteredCatalog = allCatalog.filter(
      (i) => deadStockSector === 'TODOS' || i.sector === deadStockSector
    );

    // 4) Resumen gráfico por local (Sin venta / Muy poca venta / Rotación activa)
    const branchSummary = availableLocals.map((local) => {
      let zeroCount = 0;
      let lowCount = 0;
      let activeCount = 0;
      sectorFilteredCatalog.forEach((item) => {
        const u = salesByProductLocal.get(item.key)?.get(local)?.units || 0;
        if (u === 0) zeroCount += 1;
        else if (u <= lowSalesThreshold) lowCount += 1;
        else activeCount += 1;
      });
      const total = sectorFilteredCatalog.length;
      return {
        local,
        zeroCount,
        lowCount,
        activeCount,
        total,
        zeroPct: total > 0 ? (zeroCount / total) * 100 : 0,
        lowPct: total > 0 ? (lowCount / total) * 100 : 0,
        activePct: total > 0 ? (activeCount / total) * 100 : 0,
      };
    });

    // 5) Lista detallada según local seleccionado, estado, umbral y búsqueda
    const q = deadStockSearch.trim().toLowerCase();
    const isSpecificLocal = deadStockLocal !== 'TODOS' && availableLocals.includes(deadStockLocal);

    const rows: Array<{
      key: string;
      code: string;
      name: string;
      sector: string;
      lista: number;
      units: number;
      revenue: number;
      otherLocalsUnits: number;
      unitsByLocal: Record<string, number>;
      lastSaleDate: string;
      daysSinceSale: number | null;
      status: 'zero' | 'low' | 'active';
    }> = [];

    let zeroCountScope = 0;
    let lowCountScope = 0;
    let activeCountScope = 0;

    sectorFilteredCatalog.forEach((item) => {
      const localMap = salesByProductLocal.get(item.key);
      const gBucket = salesByProductGlobal.get(item.key);
      const unitsByLocal: Record<string, number> = {};
      availableLocals.forEach((loc) => {
        unitsByLocal[loc] = localMap?.get(loc)?.units || 0;
      });

      const targetBucket = isSpecificLocal ? localMap?.get(deadStockLocal) : gBucket;
      const units = targetBucket?.units || 0;
      const revenue = targetBucket?.revenue || 0;
      const lastSaleDate = targetBucket?.lastSaleDate || '';
      const otherLocalsUnits = isSpecificLocal
        ? Math.max(0, (gBucket?.units || 0) - units)
        : 0;

      const status: 'zero' | 'low' | 'active' =
        units === 0 ? 'zero' : units <= lowSalesThreshold ? 'low' : 'active';

      if (status === 'zero') zeroCountScope += 1;
      else if (status === 'low') lowCountScope += 1;
      else activeCountScope += 1;

      if (deadStockStatus === 'all_slow' && status === 'active') return;
      if (deadStockStatus === 'zero' && status !== 'zero') return;
      if (deadStockStatus === 'low' && status !== 'low') return;

      if (q) {
        const hay = `${item.code} ${item.name} ${item.sector}`.toLowerCase();
        if (!hay.includes(q)) return;
      }

      rows.push({
        key: item.key,
        code: item.code,
        name: item.name,
        sector: item.sector,
        lista: item.lista,
        units,
        revenue,
        otherLocalsUnits,
        unitsByLocal,
        lastSaleDate,
        daysSinceSale: lastSaleDate ? daysBetweenIso(lastSaleDate, todayIso) : null,
        status,
      });
    });

    rows.sort((a, b) => {
      if (deadStockSort === 'units_asc') {
        if (a.units !== b.units) return a.units - b.units;
        return (b.daysSinceSale ?? 99999) - (a.daysSinceSale ?? 99999);
      }
      if (deadStockSort === 'days_desc') {
        const da = a.daysSinceSale ?? 99999;
        const db = b.daysSinceSale ?? 99999;
        if (da !== db) return db - da;
        return a.units - b.units;
      }
      if (b.lista !== a.lista) return b.lista - a.lista;
      return a.units - b.units;
    });

    return {
      availableLocals,
      sectors,
      branchSummary,
      totalCatalog: sectorFilteredCatalog.length,
      zeroCountScope,
      lowCountScope,
      activeCountScope,
      rotationPct:
        sectorFilteredCatalog.length > 0
          ? ((activeCountScope + lowCountScope) / sectorFilteredCatalog.length) * 100
          : 0,
      isSpecificLocal,
      allFilteredRows: rows,
      items: rows.slice(0, deadStockVisibleCount),
    };
  }, [
    priceListItems,
    syncPriceColumn,
    allRows,
    branchNames,
    deadStockDays,
    deadStockLocal,
    deadStockStatus,
    lowSalesThreshold,
    deadStockSector,
    deadStockSearch,
    deadStockSort,
    deadStockVisibleCount,
    todayIso,
  ]);

  const handleExportSlowProductsCsv = () => {
    if (deadStockStats.allFilteredRows.length === 0) return;
    const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const periodLabel = deadStockDays === 0 ? 'Todo_el_historial' : `Ultimos_${deadStockDays}d`;
    const localLabel = deadStockLocal === 'TODOS' ? 'Todos_los_locales' : deadStockLocal.replace(/\s+/g, '_');

    const headers = deadStockStats.isSpecificLocal
      ? [
          'Código',
          'Artículo',
          'Rubro',
          'Estado',
          `Unidades (${deadStockLocal})`,
          `Facturación (${deadStockLocal})`,
          'Unidades Otros Locales',
          'Precio Lista',
          `Última Venta (${deadStockLocal})`,
        ]
      : [
          'Código',
          'Artículo',
          'Rubro',
          'Estado',
          'Unidades Totales',
          ...deadStockStats.availableLocals.map((l) => `Unidades ${l}`),
          'Precio Lista',
          'Última Venta',
        ];

    const csvRows = [headers.map(esc).join(';')];
    deadStockStats.allFilteredRows.forEach((item) => {
      const estadoTxt = item.status === 'zero' ? 'Sin venta (0 u.)' : `Muy poca venta (${item.units} u.)`;
      const rowData = deadStockStats.isSpecificLocal
        ? [
            item.code,
            item.name,
            item.sector,
            estadoTxt,
            item.units,
            Math.round(item.revenue),
            item.otherLocalsUnits,
            Math.round(item.lista),
            item.lastSaleDate || 'Sin registro',
          ]
        : [
            item.code,
            item.name,
            item.sector,
            estadoTxt,
            item.units,
            ...deadStockStats.availableLocals.map((l) => item.unitsByLocal[l] || 0),
            Math.round(item.lista),
            item.lastSaleDate || 'Sin registro',
          ];
      csvRows.push(rowData.map(esc).join(';'));
    });

    const blob = new Blob(['\uFEFF' + csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Baja_Rotacion_${localLabel}_${periodLabel}_${todayIso}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // =========================================================================
  // 5. EVOLUCIÓN LIQ_COLABORADOR & AMORTIZACIÓN DE CAPITAL USD
  // =========================================================================
  const liqStats = useMemo(() => {
    const profile =
      liqProfiles.find((p) => p.id === selectedLiqProfileId) || liqProfiles[0] || null;
    if (!profile) return null;

    const divisor = Number(profile.ivaDivisor) || 1.21;
    const piso = Number(profile.pisoVentasArs) || 16_000_000;
    const targetBranch = normalizeSalesLocal(profile.branch || '');
    const monthlyNet = new Map<string, number>();

    allRows.forEach((r) => {
      if (targetBranch && normalizeSalesLocal(r.local) !== targetBranch) return;
      const ym = (r.dateIso || '').slice(0, 7);
      if (!ym) return;
      const sinIva = (Number(r.total) || 0) / divisor;
      monthlyNet.set(ym, (monthlyNet.get(ym) || 0) + sinIva);
    });

    const months = Array.from(monthlyNet.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-12)
      .map(([ym, netSinIva]) => {
        const rate = profile.monthlyUsdRates?.[ym] || profile.usdRateFallback || 1500;
        const aboveFloor = Math.max(0, netSinIva - piso);
        const underFloor = Math.min(netSinIva, piso);
        const estAmortArs =
          aboveFloor * (profile.pctSobrePiso ?? 0.02) +
          underFloor * (profile.pctBajoPiso ?? 0.005);
        const estAmortUsd = rate > 0 ? estAmortArs / rate : 0;
        return {
          ym,
          label: formatYmLabel(ym),
          netSinIva,
          pisoPct: piso > 0 ? Math.min(150, (netSinIva / piso) * 100) : 0,
          reachedFloor: netSinIva >= piso,
          estAmortUsd,
        };
      });

    const totalAmortUsd = months.reduce((acc, m) => acc + m.estAmortUsd, 0);
    const capitalInicialUsd = Number(profile.capitalInicialUsd) || 0;
    const remainingUsd = Math.max(0, capitalInicialUsd - totalAmortUsd);
    const amortPct = capitalInicialUsd > 0 ? Math.min(100, (totalAmortUsd / capitalInicialUsd) * 100) : 0;

    const totalPaidNet = (profile.paymentsHistory || []).reduce((acc, p) => acc + (Number(p.netoPagado) || 0), 0);
    const totalAdvances = (profile.advances || []).reduce((acc, a) => acc + (Number(a.amountArs) || 0), 0);

    return {
      profile,
      piso,
      months,
      maxNet: Math.max(piso * 1.15, ...months.map((m) => m.netSinIva), 1),
      capitalInicialUsd,
      totalAmortUsd,
      remainingUsd,
      amortPct,
      totalPaidNet,
      totalAdvances,
      payments: [...(profile.paymentsHistory || [])].slice(-6).reverse(),
    };
  }, [liqProfiles, selectedLiqProfileId, allRows]);

  return (
    <div className="space-y-5">
      {/* KPI Strip de Plantilla 4 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="bg-[#252525] border border-white/10 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Ticket Promedio</span>
            <DollarSign className="w-3.5 h-3.5 text-[#FDB813]" />
          </div>
          <p className="text-lg font-black text-white tabular-nums mt-1">
            {formatARS(commercialStats.avgTicket)}
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            UPT: <strong className="text-[#FDB813]">{commercialStats.avgUpt.toFixed(2)}</strong> prendas/ticket · {commercialStats.totalTickets} tickets
          </p>
        </div>

        <div className="bg-[#252525] border border-white/10 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Conversión Real</span>
            <Percent className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <p className="text-lg font-black text-emerald-400 tabular-nums mt-1">
            {commercialStats.conversionPct.toFixed(1)}%
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            {commercialStats.totalTickets} ventas vs {filteredNoVentas.length} no ventas
          </p>
        </div>

        <div className="bg-[#252525] border border-white/10 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Venta Estimada Perdida</span>
            <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
          </div>
          <p className="text-lg font-black text-rose-400 tabular-nums mt-1">
            {formatARSCompact(commercialStats.estimatedLostTotal)}
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            Por falta de talle/stock: <strong className="text-amber-300">{formatARSCompact(commercialStats.estimatedLostStock)}</strong> ({commercialStats.stockOrSizeNoVentas})
          </p>
        </div>

        <div className="bg-[#252525] border border-white/10 rounded-xs p-3.5 min-w-0">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-neutral-400">
            <span>Cuenta Corriente &amp; DSO</span>
            <Receipt className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <p className="text-lg font-black text-white tabular-nums mt-1">
            {formatARSCompact(agingStats.totalDebt)}
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5 tabular-nums">
            Plazo medio cobro: <strong className="text-sky-300">{agingStats.avgDso} días</strong> ({agingStats.totalDsoCount} cobros)
          </p>
        </div>
      </div>

      {/* FILA 1: TASA DE CONVERSIÓN POR LOCAL / FRANJA + MOTIVOS DE $ PERDIDO */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div style={{ backgroundColor: cardBg }} className="xl:col-span-7 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-white">
                Tasa de Conversión Real (%) por Franja Horaria y Local
              </h4>
              <p className="text-[11px] text-neutral-400">
                Porcentaje de atención cerrada en venta frente a oportunidades perdidas
              </p>
            </div>
            <span className="text-[11px] font-mono font-bold text-emerald-400 tabular-nums">
              Global: {commercialStats.conversionPct.toFixed(1)}%
            </span>
          </div>

          {/* Conversión por hora */}
          <div className="overflow-x-auto pb-1">
            <div className="min-w-[540px] flex items-end gap-2 h-40 pt-5 px-1 border-b border-white/10">
              {commercialStats.hourlyConversion.map((h) => {
                const barColor =
                  h.pct >= 75 ? '#10B981' : h.pct >= 50 ? primaryColor : h.tickets + h.noVentas > 0 ? '#F43F5E' : '#2A2A2A';
                return (
                  <div key={h.hour} className="flex-1 flex flex-col items-center justify-end h-full gap-1">
                    <span className="text-[9px] font-mono font-bold text-neutral-300 tabular-nums">
                      {h.tickets + h.noVentas > 0 ? `${Math.round(h.pct)}%` : '—'}
                    </span>
                    <div className="w-full max-w-[34px] h-28 bg-[#1B1B1B] rounded-t-xs flex items-end overflow-hidden border border-white/5">
                      <div
                        style={{
                          height: `${h.tickets + h.noVentas > 0 ? Math.max(6, h.pct) : 0}%`,
                          backgroundColor: barColor,
                        }}
                        className="w-full transition-all duration-300"
                        title={`${h.hour}: ${h.tickets} ventas / ${h.noVentas} no ventas (${h.pct.toFixed(1)}%)`}
                      />
                    </div>
                    <span className="text-[10px] font-mono text-neutral-400">{h.hour}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Conversión por Local */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
            {commercialStats.localList.map((loc) => (
              <div key={loc.local} className="bg-[#1B1B1B] border border-white/10 rounded-xs p-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-black text-white truncate">{loc.local}</span>
                  <span className="font-mono font-black text-emerald-400 tabular-nums">
                    {loc.conversionPct.toFixed(1)}%
                  </span>
                </div>
                <div className="w-full h-2 bg-black/60 rounded-xs overflow-hidden">
                  <div
                    className="h-full bg-emerald-500"
                    style={{ width: `${Math.min(100, loc.conversionPct)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] text-neutral-400 tabular-nums">
                  <span>Ticket: <strong className="text-white">{formatARSCompact(loc.avgTicket)}</strong></span>
                  <span>UPT: <strong className="text-[#FDB813]">{loc.upt.toFixed(1)}</strong></span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Valor Estimado Perdido por Motivo */}
        <div style={{ backgroundColor: cardBg }} className="xl:col-span-5 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2">
            <h4 className="text-xs font-black uppercase tracking-wider text-white">
              Impacto Económico de No Ventas (Estimado)
            </h4>
            <p className="text-[11px] text-neutral-400">
              Valorizado a ticket promedio ({formatARS(commercialStats.avgTicket)})
            </p>
          </div>
          {commercialStats.topLostReasons.length === 0 ? (
            <p className="text-xs text-neutral-500 py-8 text-center">Sin registros de no venta en el período.</p>
          ) : (
            <div className="space-y-2.5">
              {commercialStats.topLostReasons.map((r) => {
                const maxC = Math.max(1, commercialStats.topLostReasons[0].count);
                return (
                  <div key={r.reason} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-neutral-200 truncate">{r.reason}</span>
                      <span className="font-mono text-[11px] text-rose-400 font-black tabular-nums shrink-0">
                        {r.count} casos · {formatARSCompact(r.lostEst)}
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-[#1B1B1B] rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-rose-500/85"
                        style={{ width: `${Math.max(4, (r.count / maxC) * 100)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* FILA 2: TICKET PROMEDIO EVOLUCIÓN MENSUAL + RANKING VENDEDORES (TICKET / UPT / CONVERSIÓN) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div style={{ backgroundColor: cardBg }} className="xl:col-span-6 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-white">
                Evolución Mensual del Ticket Promedio &amp; UPT
              </h4>
              <p className="text-[11px] text-neutral-400">
                Facturación promedio y unidades por ticket en los últimos 12 meses
              </p>
            </div>
            <TrendingUp className="w-4 h-4 text-[#FDB813]" />
          </div>

          {commercialStats.monthlyTickets.length === 0 ? (
            <p className="text-xs text-neutral-500 py-8 text-center">Sin datos mensuales disponibles.</p>
          ) : (
            <div className="overflow-x-auto pb-1">
              <div className="min-w-[440px] flex items-end gap-2 h-44 pt-6 px-1 border-b border-white/10">
                {(() => {
                  const maxTk = Math.max(1, ...commercialStats.monthlyTickets.map((m) => m.avgTicket));
                  return commercialStats.monthlyTickets.map((m) => (
                    <div key={m.ym} className="flex-1 flex flex-col items-center justify-end h-full gap-1 min-w-[42px]">
                      <span className="text-[9px] font-mono font-bold text-[#FDB813] tabular-nums whitespace-nowrap">
                        {formatARSCompact(m.avgTicket)}
                      </span>
                      <div className="w-full max-w-[36px] h-28 bg-[#1B1B1B] rounded-t-xs flex items-end overflow-hidden">
                        <div
                          style={{
                            height: `${Math.max(6, (m.avgTicket / maxTk) * 100)}%`,
                            backgroundColor: primaryColor,
                          }}
                          className="w-full transition-all duration-300"
                          title={`${m.label}: Ticket ${formatARS(m.avgTicket)} · UPT ${m.upt.toFixed(2)} (${m.tickets} tickets)`}
                        />
                      </div>
                      <span className="text-[9.5px] font-mono text-neutral-400 whitespace-nowrap">{m.label}</span>
                      <span className="text-[9px] font-mono text-sky-300 tabular-nums">{m.upt.toFixed(1)}u</span>
                    </div>
                  ));
                })()}
              </div>
            </div>
          )}
        </div>

        <div style={{ backgroundColor: cardBg }} className="xl:col-span-6 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-white">
                Rendimiento por Vendedor · Ticket, UPT y Conversión
              </h4>
              <p className="text-[11px] text-neutral-400">Top 10 vendedores ordenados por volumen de venta</p>
            </div>
            <Users className="w-4 h-4 text-[#FDB813]" />
          </div>

          <div className="overflow-x-auto max-h-60 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#1B1B1B] text-[10px] font-black uppercase text-neutral-300 sticky top-0">
                <tr>
                  <th className="py-2 px-2.5 text-left">Vendedor</th>
                  <th className="py-2 px-2 text-right">Tickets</th>
                  <th className="py-2 px-2 text-right">Ticket Prom.</th>
                  <th className="py-2 px-2 text-right">UPT</th>
                  <th className="py-2 px-2.5 text-right">Conv. %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {commercialStats.sellerList.map((s) => (
                  <tr key={s.vendedor} className="hover:bg-white/5">
                    <td className="py-2 px-2.5 font-bold text-white truncate max-w-[140px]">{s.vendedor}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-neutral-300">{s.tickets}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-[#FDB813] font-bold">
                      {formatARSCompact(s.avgTicket)}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-sky-300">
                      {s.upt.toFixed(2)}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono tabular-nums font-bold text-emerald-400">
                      {s.conversionPct.toFixed(1)}%
                    </td>
                  </tr>
                ))}
                {commercialStats.sellerList.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-neutral-500">
                      Sin ventas cargadas en el período.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* FILA 3: MIX SALÓN VS EMPRESAS + CARTERA NUEVA VS CARTERA VIEJA */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div style={{ backgroundColor: cardBg }} className="xl:col-span-7 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-white">
                Evolución Mensual: Mix Salón (B2C) vs Empresas (B2B)
              </h4>
              <p className="text-[11px] text-neutral-400">
                Salón {mixStats.salonPct.toFixed(1)}% ({formatARSCompact(mixStats.salonTotal)}) · Empresas{' '}
                {mixStats.empresaPct.toFixed(1)}% ({formatARSCompact(mixStats.empresaTotal)})
              </p>
            </div>
            <div className="flex items-center gap-3 text-[10px] font-bold">
              <span className="flex items-center gap-1 text-neutral-300">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#FDB813] inline-block" /> Salón
              </span>
              <span className="flex items-center gap-1 text-neutral-300">
                <span className="w-2.5 h-2.5 rounded-xs bg-sky-400 inline-block" /> Empresas
              </span>
            </div>
          </div>

          <div className="overflow-x-auto pb-1">
            <div className="min-w-[460px] flex items-end gap-2 h-44 pt-5 px-1 border-b border-white/10">
              {mixStats.series.map((m) => {
                const totalH = (m.total / mixStats.maxMonthly) * 100;
                const salonShare = m.total > 0 ? (m.salon / m.total) * 100 : 0;
                const empShare = 100 - salonShare;
                return (
                  <div key={m.ym} className="flex-1 flex flex-col items-center justify-end h-full gap-1 min-w-[40px]">
                    <span className="text-[9px] font-mono text-neutral-300 tabular-nums">
                      {formatARSCompact(m.total)}
                    </span>
                    <div className="w-full max-w-[36px] h-28 bg-[#1B1B1B] rounded-t-xs flex items-end overflow-hidden">
                      <div
                        style={{ height: `${Math.max(4, totalH)}%` }}
                        className="w-full flex flex-col-reverse overflow-hidden"
                        title={`${m.label} — Salón: ${formatARS(m.salon)} | Empresas: ${formatARS(m.empresa)}`}
                      >
                        <div style={{ height: `${salonShare}%` }} className="w-full bg-[#FDB813]" />
                        <div style={{ height: `${empShare}%` }} className="w-full bg-sky-400" />
                      </div>
                    </div>
                    <span className="text-[9.5px] font-mono text-neutral-400 whitespace-nowrap">{m.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div style={{ backgroundColor: cardBg }} className="xl:col-span-5 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-white">
                Cartera Nueva vs Cartera Vieja (Empresas)
              </h4>
              <p className="text-[11px] text-neutral-400">Peso de clientes corporativos nuevos frente a recurrentes</p>
            </div>
            <Building2 className="w-4 h-4 text-sky-400" />
          </div>

          <div className="space-y-3 pt-1">
            <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-emerald-400">Cartera Nueva</span>
                <span className="font-mono font-black text-white tabular-nums">
                  {formatARS(mixStats.carteraNueva)} ({mixStats.nuevaPct.toFixed(1)}%)
                </span>
              </div>
              <div className="w-full h-2.5 bg-black/60 rounded-xs overflow-hidden">
                <div className="h-full bg-emerald-500" style={{ width: `${mixStats.nuevaPct}%` }} />
              </div>
            </div>

            <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-sky-400">Cartera Vieja / Recurrente</span>
                <span className="font-mono font-black text-white tabular-nums">
                  {formatARS(mixStats.carteraVieja)} ({mixStats.viejaPct.toFixed(1)}%)
                </span>
              </div>
              <div className="w-full h-2.5 bg-black/60 rounded-xs overflow-hidden">
                <div className="h-full bg-sky-400" style={{ width: `${mixStats.viejaPct}%` }} />
              </div>
            </div>

            {mixStats.carteraSinClasificar > 0 && (
              <div className="text-[11px] text-neutral-400 flex items-center justify-between px-1 tabular-nums">
                <span>Empresas sin etiqueta Nueva/Vieja</span>
                <span className="font-mono font-bold text-neutral-300">
                  {formatARS(mixStats.carteraSinClasificar)}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* FILA 4: ANTIGÜEDAD DE DEUDA (AGING CTA CTE) & DÍAS PROMEDIO DE COBRO (DSO) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div style={{ backgroundColor: cardBg }} className="xl:col-span-6 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-white">
                Antigüedad de Deuda · Cuenta Corriente (Aging)
              </h4>
              <p className="text-[11px] text-neutral-400">
                Total pendiente: <strong className="text-white">{formatARS(agingStats.totalDebt)}</strong>
              </p>
            </div>
            <Clock className="w-4 h-4 text-rose-400" />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {agingStats.buckets.map((b) => {
              const pct = agingStats.totalDebt > 0 ? (b.amount / agingStats.totalDebt) * 100 : 0;
              return (
                <div key={b.key} className="bg-[#1B1B1B] border border-white/10 rounded-xs p-2.5 space-y-1">
                  <span className="text-[10px] font-black uppercase text-neutral-400 block">{b.label}</span>
                  <span style={{ color: b.color }} className="text-sm font-black font-mono tabular-nums block">
                    {formatARSCompact(b.amount)}
                  </span>
                  <div className="w-full h-1.5 bg-black/60 rounded-xs overflow-hidden">
                    <div style={{ width: `${pct}%`, backgroundColor: b.color }} className="h-full" />
                  </div>
                  <span className="text-[10px] text-neutral-400 tabular-nums block">
                    {b.count} fact. · {pct.toFixed(0)}%
                  </span>
                </div>
              );
            })}
          </div>

          {agingStats.topDebtors.length > 0 && (
            <div className="overflow-x-auto max-h-48 overflow-y-auto pt-1">
              <table className="w-full text-xs">
                <thead className="bg-[#1B1B1B] text-[10px] uppercase text-neutral-400 sticky top-0">
                  <tr>
                    <th className="py-1.5 px-2 text-left">Cliente Empresa</th>
                    <th className="py-1.5 px-2 text-right">Fact.</th>
                    <th className="py-1.5 px-2 text-right">Máx. Días</th>
                    <th className="py-1.5 px-2 text-right">Deuda</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {agingStats.topDebtors.map((d) => (
                    <tr key={d.cliente} className="hover:bg-white/5">
                      <td className="py-1.5 px-2 font-semibold text-white truncate max-w-[160px]">{d.cliente}</td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums text-neutral-400">{d.count}</td>
                      <td
                        className={`py-1.5 px-2 text-right font-mono tabular-nums font-bold ${
                          d.maxDays > 60 ? 'text-rose-400' : d.maxDays > 30 ? 'text-amber-400' : 'text-emerald-400'
                        }`}
                      >
                        {d.maxDays}d
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums font-bold text-[#FDB813]">
                        {formatARS(d.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Plazo promedio de cobro por empresa (DSO) */}
        <div style={{ backgroundColor: cardBg }} className="xl:col-span-6 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <div className="border-b border-white/10 pb-2 flex items-center justify-between">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-white">
                Plazo Promedio de Cobro por Empresa (DSO)
              </h4>
              <p className="text-[11px] text-neutral-400">
                Días reales entre fecha de factura y fecha de cobro en Historial
              </p>
            </div>
            <span className="text-xs font-mono font-black text-sky-400 tabular-nums">
              Promedio: {agingStats.avgDso}d
            </span>
          </div>

          {agingStats.clientDsoList.length === 0 ? (
            <p className="text-xs text-neutral-500 py-8 text-center">
              Aún no hay cobros liquidados con fechas de factura y pago para calcular DSO.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {agingStats.clientDsoList.map((c) => {
                const maxD = Math.max(1, agingStats.clientDsoList[0].avgDays);
                const barCol = c.avgDays > 45 ? '#EF4444' : c.avgDays > 25 ? '#FDB813' : '#10B981';
                return (
                  <div key={c.cliente} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-neutral-200 truncate">{c.cliente}</span>
                      <span className="font-mono text-[11px] font-black tabular-nums shrink-0" style={{ color: barCol }}>
                        {c.avgDays} días · {formatARSCompact(c.totalPaid)} ({c.count})
                      </span>
                    </div>
                    <div className="w-full h-2 bg-[#1B1B1B] rounded-xs overflow-hidden">
                      <div
                        style={{ width: `${Math.max(5, (c.avgDays / maxD) * 100)}%`, backgroundColor: barCol }}
                        className="h-full"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* FILA 5: PRODUCTOS SIN VENTA O MUY POCA VENTA POR LOCAL */}
      <div style={{ backgroundColor: cardBg }} className="border border-white/10 rounded-xs p-4 space-y-4 min-w-0">
        {/* Header + Export */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-3">
          <div>
            <h4 className="text-xs sm:text-sm font-black uppercase tracking-wider text-white flex items-center gap-2">
              <PackageX className="w-4 h-4 text-[#FDB813]" />
              Productos Sin Venta o Muy Poca Venta por Local
            </h4>
            <p className="text-[11px] text-neutral-400 tabular-nums mt-0.5">
              {deadStockLocal === 'TODOS' ? 'Consolidado de todos los locales' : `Local ${deadStockLocal}`} ·{' '}
              <strong className="text-rose-400">{deadStockStats.zeroCountScope} sin venta (0 u.)</strong> ·{' '}
              <strong className="text-amber-300">
                {deadStockStats.lowCountScope} con muy poca venta (1–{lowSalesThreshold} u.)
              </strong>{' '}
              · <strong className="text-emerald-400">{deadStockStats.activeCountScope} con rotación activa</strong>{' '}
              ({deadStockDays === 0 ? 'todo el historial' : `últimos ${deadStockDays} días`})
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* Período */}
            <div className="flex items-center bg-[#1B1B1B] border border-white/15 rounded-xs p-0.5 text-[10px] font-black">
              {([
                { v: 30 as const, l: '30d' },
                { v: 60 as const, l: '60d' },
                { v: 90 as const, l: '90d' },
                { v: 180 as const, l: '180d' },
                { v: 0 as const, l: 'Todo' },
              ]).map((p) => (
                <button
                  key={p.v}
                  type="button"
                  onClick={() => setDeadStockDays(p.v)}
                  className={`px-2 py-1 rounded-xs cursor-pointer transition-colors ${
                    deadStockDays === p.v ? 'bg-[#FDB813] text-[#18231C]' : 'text-neutral-300 hover:text-white'
                  }`}
                >
                  {p.l}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExportSlowProductsCsv}
              disabled={deadStockStats.allFilteredRows.length === 0}
              className="px-2.5 py-1.5 rounded-xs bg-[#252525] hover:bg-white/15 disabled:opacity-40 border border-white/15 text-[10px] font-black uppercase tracking-wider text-[#FDB813] flex items-center gap-1.5 cursor-pointer transition-colors"
              title="Descargar esta lista en formato Excel / CSV"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar CSV ({deadStockStats.allFilteredRows.length})</span>
            </button>
          </div>
        </div>

        {/* Gráfico Comparativo por Local (clickeable para filtrar la tabla) */}
        <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-300 flex items-center gap-1.5">
              <Store className="w-3.5 h-3.5 text-[#FDB813]" />
              Comparativo de Baja Rotación por Local (clic en un local para filtrar la lista)
            </span>
            <div className="flex flex-wrap items-center gap-3 text-[10px] font-bold">
              <span className="flex items-center gap-1 text-rose-300">
                <span className="w-2.5 h-2.5 rounded-xs bg-rose-500 inline-block" /> Sin venta (0 u.)
              </span>
              <span className="flex items-center gap-1 text-amber-300">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 inline-block" /> Muy poca venta (1–{lowSalesThreshold} u.)
              </span>
              <span className="flex items-center gap-1 text-emerald-300">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" /> Rotación activa (&gt;{lowSalesThreshold} u.)
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {deadStockStats.branchSummary.map((b) => {
              const isSelected = deadStockLocal === b.local;
              return (
                <button
                  key={b.local}
                  type="button"
                  onClick={() => {
                    setDeadStockLocal(isSelected ? 'TODOS' : b.local);
                    setDeadStockVisibleCount(50);
                  }}
                  className={`text-left p-3 rounded-xs border transition-all cursor-pointer space-y-2 ${
                    isSelected
                      ? 'bg-[#252525] border-[#FDB813] shadow-sm'
                      : 'bg-[#121212] border-white/10 hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black uppercase text-white truncate">{b.local}</span>
                    <span className="text-[10px] font-mono font-bold text-neutral-400 tabular-nums shrink-0">
                      {b.zeroCount + b.lowCount} de {b.total} art.
                    </span>
                  </div>

                  {/* Barra apilada Rojo / Ámbar / Verde */}
                  <div className="w-full h-3 bg-black/60 rounded-xs overflow-hidden flex">
                    {b.zeroPct > 0 && (
                      <div
                        style={{ width: `${b.zeroPct}%` }}
                        className="h-full bg-rose-500/90"
                        title={`Sin venta: ${b.zeroCount} artículos (${b.zeroPct.toFixed(1)}%)`}
                      />
                    )}
                    {b.lowPct > 0 && (
                      <div
                        style={{ width: `${b.lowPct}%` }}
                        className="h-full bg-amber-400/90"
                        title={`Muy poca venta (1–${lowSalesThreshold} u.): ${b.lowCount} artículos (${b.lowPct.toFixed(1)}%)`}
                      />
                    )}
                    {b.activePct > 0 && (
                      <div
                        style={{ width: `${b.activePct}%` }}
                        className="h-full bg-emerald-500/85"
                        title={`Rotación activa: ${b.activeCount} artículos (${b.activePct.toFixed(1)}%)`}
                      />
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
                    <span className="text-rose-400 font-bold">0 u.: {b.zeroCount}</span>
                    <span className="text-amber-300 font-bold">
                      1–{lowSalesThreshold} u.: {b.lowCount}
                    </span>
                    <span className="text-emerald-400 font-bold">
                      &gt;{lowSalesThreshold} u.: {b.activeCount}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Barra de Filtros de la Lista */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Selector de Local */}
          <select
            value={deadStockLocal}
            onChange={(e) => {
              setDeadStockLocal(e.target.value);
              setDeadStockVisibleCount(50);
            }}
            className="px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-white outline-none cursor-pointer"
          >
            <option value="TODOS">Local: Todos (comparar columnas)</option>
            {deadStockStats.availableLocals.map((loc) => (
              <option key={loc} value={loc}>
                Local: {loc}
              </option>
            ))}
          </select>

          {/* Selector de Estado */}
          <div className="flex items-center bg-[#1B1B1B] border border-white/15 rounded-xs p-0.5 text-[10px] font-black">
            {([
              { id: 'all_slow' as const, label: 'Sin venta + Muy poca' },
              { id: 'zero' as const, label: 'Solo 0 ventas' },
              { id: 'low' as const, label: `Solo 1–${lowSalesThreshold} u.` },
            ]).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  setDeadStockStatus(st.id);
                  setDeadStockVisibleCount(50);
                }}
                className={`px-2 py-1 rounded-xs cursor-pointer transition-colors ${
                  deadStockStatus === st.id ? 'bg-[#FDB813] text-[#18231C]' : 'text-neutral-300 hover:text-white'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {/* Umbral de "Muy poca venta" */}
          <select
            value={lowSalesThreshold}
            onChange={(e) => setLowSalesThreshold(Number(e.target.value) || 3)}
            className="px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-amber-300 outline-none cursor-pointer"
            title="Definir cuántas unidades se consideran muy poca venta"
          >
            <option value={1}>Poca venta: ≤ 1 u.</option>
            <option value={2}>Poca venta: ≤ 2 u.</option>
            <option value={3}>Poca venta: ≤ 3 u.</option>
            <option value={5}>Poca venta: ≤ 5 u.</option>
            <option value={10}>Poca venta: ≤ 10 u.</option>
          </select>

          {/* Rubro */}
          <select
            value={deadStockSector}
            onChange={(e) => {
              setDeadStockSector(e.target.value);
              setDeadStockVisibleCount(50);
            }}
            className="px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-white outline-none cursor-pointer"
          >
            <option value="TODOS">Todos los rubros</option>
            {deadStockStats.sectors.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          {/* Orden */}
          <select
            value={deadStockSort}
            onChange={(e) => setDeadStockSort(e.target.value as any)}
            className="px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-neutral-200 outline-none cursor-pointer"
          >
            <option value="units_asc">Orden: Menos vendidos primero</option>
            <option value="days_desc">Orden: Más días sin vender</option>
            <option value="price_desc">Orden: Mayor precio lista</option>
          </select>

          {/* Buscador */}
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-2" />
            <input
              type="text"
              value={deadStockSearch}
              onChange={(e) => setDeadStockSearch(e.target.value)}
              placeholder="Buscar código o artículo..."
              className="w-full pl-8 pr-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs text-white placeholder:text-neutral-500 outline-none focus:border-[#FDB813]"
            />
          </div>
        </div>

        {/* Tabla Detallada */}
        {deadStockStats.items.length === 0 ? (
          <p className="text-xs text-emerald-400 py-8 text-center font-bold bg-[#1B1B1B] rounded-xs border border-white/10">
            No se encontraron productos con ese criterio de baja rotación en el período seleccionado.
          </p>
        ) : (
          <div className="space-y-2">
            <div className="overflow-x-auto max-h-[380px] overflow-y-auto border border-white/10 rounded-xs">
              <table className="w-full text-xs">
                <thead className="bg-[#1B1B1B] text-[10px] font-black uppercase text-neutral-300 sticky top-0 z-10">
                  <tr>
                    <th className="py-2 px-2.5 text-left">Código</th>
                    <th className="py-2 px-2.5 text-left">Artículo</th>
                    <th className="py-2 px-2 text-left">Rubro</th>
                    <th className="py-2 px-2 text-center">Estado</th>
                    {deadStockStats.isSpecificLocal ? (
                      <>
                        <th className="py-2 px-2 text-right">Unid. {deadStockLocal}</th>
                        <th className="py-2 px-2 text-right">Ventas $</th>
                        <th className="py-2 px-2 text-right" title="Unidades vendidas en los otros locales durante el mismo período">
                          Otros Locales
                        </th>
                      </>
                    ) : (
                      <>
                        <th className="py-2 px-2 text-right">Total Unid.</th>
                        {deadStockStats.availableLocals.map((loc) => (
                          <th key={loc} className="py-2 px-2 text-right whitespace-nowrap">
                            {loc}
                          </th>
                        ))}
                      </>
                    )}
                    <th className="py-2 px-2 text-right">Precio Lista</th>
                    <th className="py-2 px-2.5 text-right">Última Venta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {deadStockStats.items.map((item) => (
                    <tr key={item.key} className="hover:bg-white/5">
                      <td className="py-1.5 px-2.5 font-mono text-neutral-300 whitespace-nowrap">
                        {item.code}
                      </td>
                      <td className="py-1.5 px-2.5 font-semibold text-white max-w-[230px] truncate" title={item.name}>
                        {item.name}
                      </td>
                      <td className="py-1.5 px-2 text-neutral-400 whitespace-nowrap">{item.sector}</td>
                      <td className="py-1.5 px-2 text-center whitespace-nowrap">
                        {item.status === 'zero' ? (
                          <span className="px-1.5 py-0.5 rounded-xs bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[10px] font-black uppercase">
                            Sin venta
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded-xs bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-black uppercase">
                            Muy poca ({item.units} u.)
                          </span>
                        )}
                      </td>
                      {deadStockStats.isSpecificLocal ? (
                        <>
                          <td
                            className={`py-1.5 px-2 text-right font-mono font-black tabular-nums ${
                              item.units === 0 ? 'text-rose-400' : 'text-amber-300'
                            }`}
                          >
                            {item.units}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums text-neutral-300">
                            {item.revenue > 0 ? formatARSCompact(item.revenue) : '—'}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                            {item.otherLocalsUnits > 0 ? (
                              <span
                                className="px-1.5 py-0.5 rounded-xs bg-sky-500/20 text-sky-300 border border-sky-500/30 font-bold"
                                title="Se vendió en otros locales: oportunidad de transferencia de stock"
                              >
                                {item.otherLocalsUnits} u.
                              </span>
                            ) : (
                              <span className="text-neutral-500">0 u.</span>
                            )}
                          </td>
                        </>
                      ) : (
                        <>
                          <td
                            className={`py-1.5 px-2 text-right font-mono font-black tabular-nums ${
                              item.units === 0 ? 'text-rose-400' : 'text-amber-300'
                            }`}
                          >
                            {item.units}
                          </td>
                          {deadStockStats.availableLocals.map((loc) => {
                            const lu = item.unitsByLocal[loc] || 0;
                            return (
                              <td
                                key={loc}
                                className={`py-1.5 px-2 text-right font-mono tabular-nums ${
                                  lu === 0
                                    ? 'text-rose-400/80 font-bold'
                                    : lu <= lowSalesThreshold
                                      ? 'text-amber-300 font-bold'
                                      : 'text-emerald-400 font-bold'
                                }`}
                              >
                                {lu}
                              </td>
                            );
                          })}
                        </>
                      )}
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums text-[#FDB813]">
                        {item.lista > 0 ? formatARS(item.lista) : '—'}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-neutral-400 whitespace-nowrap">
                        {item.lastSaleDate
                          ? `Hace ${item.daysSinceSale}d (${item.lastSaleDate})`
                          : 'Sin registro'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {deadStockStats.allFilteredRows.length > deadStockStats.items.length && (
              <div className="flex items-center justify-between text-[11px] text-neutral-400 pt-1">
                <span>
                  Mostrando {deadStockStats.items.length} de {deadStockStats.allFilteredRows.length} productos
                </span>
                <button
                  type="button"
                  onClick={() => setDeadStockVisibleCount((prev) => prev + 100)}
                  className="px-3 py-1 rounded-xs bg-[#252525] hover:bg-white/15 border border-white/15 text-[#FDB813] font-black uppercase text-[10px] tracking-wider cursor-pointer"
                >
                  Mostrar más (+100)
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* FILA 6: EVOLUCIÓN LIQ_COLABORADOR & AMORTIZACIÓN DE CAPITAL USD */}
      {liqStats && (
        <div style={{ backgroundColor: cardBg }} className="border border-white/10 rounded-xs p-4 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-2.5">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-white">
                Evolución Liq_Colaborador · Piso Mensual &amp; Amortización USD
              </h4>
              <p className="text-[11px] text-neutral-400">
                {liqStats.profile.collaboratorName} · Sucursal {liqStats.profile.branch} · Piso sin IVA: {formatARS(liqStats.piso)}
              </p>
            </div>
            {liqProfiles.length > 1 && (
              <select
                value={liqStats.profile.id}
                onChange={(e) => setSelectedLiqProfileId(e.target.value)}
                className="px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-white outline-none"
              >
                {liqProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.collaboratorName} ({p.branch})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Progreso Piso Mensual */}
            <div className="lg:col-span-7 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-neutral-400">
                <span>Ventas Netas sin IVA vs Piso ({formatARSCompact(liqStats.piso)})</span>
                <span className="text-emerald-400 font-bold">Verde = superó el piso</span>
              </div>
              <div className="overflow-x-auto pb-1">
                <div className="min-w-[420px] flex items-end gap-2 h-40 pt-5 px-1 border-b border-white/10 relative">
                  {/* Línea de piso */}
                  <div
                    style={{ bottom: `${Math.min(92, (liqStats.piso / liqStats.maxNet) * 100)}%` }}
                    className="absolute inset-x-0 border-t border-dashed border-[#FDB813]/70 pointer-events-none"
                  />
                  {liqStats.months.map((m) => (
                    <div key={m.ym} className="flex-1 flex flex-col items-center justify-end h-full gap-1 min-w-[38px]">
                      <span className="text-[9px] font-mono text-neutral-300 tabular-nums">
                        {formatARSCompact(m.netSinIva)}
                      </span>
                      <div className="w-full max-w-[34px] h-28 bg-[#1B1B1B] rounded-t-xs flex items-end overflow-hidden">
                        <div
                          style={{
                            height: `${Math.max(5, (m.netSinIva / liqStats.maxNet) * 100)}%`,
                            backgroundColor: m.reachedFloor ? '#10B981' : '#F59E0B',
                          }}
                          className="w-full"
                          title={`${m.label}: ${formatARS(m.netSinIva)} (${m.pisoPct.toFixed(0)}% del piso)`}
                        />
                      </div>
                      <span className="text-[9.5px] font-mono text-neutral-400">{m.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Amortización USD + Resumen Pagos */}
            <div className="lg:col-span-5 space-y-3">
              <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-neutral-300">Amortización Capital USD</span>
                  <span className="font-mono font-black text-emerald-400 tabular-nums">
                    {liqStats.amortPct.toFixed(1)}%
                  </span>
                </div>
                <div className="w-full h-3 bg-black/60 rounded-xs overflow-hidden">
                  <div className="h-full bg-emerald-500" style={{ width: `${liqStats.amortPct}%` }} />
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1 text-[10px] font-mono tabular-nums">
                  <div>
                    <span className="text-neutral-500 block">Inicial</span>
                    <strong className="text-white">USD {liqStats.capitalInicialUsd.toLocaleString('es-AR')}</strong>
                  </div>
                  <div>
                    <span className="text-neutral-500 block">Devengado</span>
                    <strong className="text-emerald-400">USD {Math.round(liqStats.totalAmortUsd).toLocaleString('es-AR')}</strong>
                  </div>
                  <div>
                    <span className="text-neutral-500 block">Saldo</span>
                    <strong className="text-[#FDB813]">USD {Math.round(liqStats.remainingUsd).toLocaleString('es-AR')}</strong>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-2.5">
                  <span className="text-[10px] uppercase text-neutral-400 block">Neto Transferido</span>
                  <strong className="font-mono text-white tabular-nums">{formatARS(liqStats.totalPaidNet)}</strong>
                </div>
                <div className="bg-[#1B1B1B] border border-white/10 rounded-xs p-2.5">
                  <span className="text-[10px] uppercase text-neutral-400 block">Adelantos Reg.</span>
                  <strong className="font-mono text-amber-400 tabular-nums">{formatARS(liqStats.totalAdvances)}</strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
