import React, { useMemo, useState } from 'react';
import {
  PriceListItem,
  SalesCuentaCorrienteRecord,
  SalesGeneralRow,
  SalesHistorialCobroRecord,
  SalesLiqColaboradorProfile,
  SalesModuleAppearanceConfig,
  SalesNoVentaRecord,
} from '../../types';
import {
  DEFAULT_SALES_APPEARANCE_CONFIG,
  formatARS,
  formatARSCompact,
  getTodayIsoLocal,
  normalizeSalesLocal,
} from '../../utils/salesHelpers';
import { fixUtf8Encoding } from '../../utils/encodingUtils';
import {
  AlertTriangle,
  Building2,
  Clock,
  DollarSign,
  PackageX,
  Percent,
  Receipt,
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
  appearanceConfig?: SalesModuleAppearanceConfig;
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
  appearanceConfig,
}) => {
  const app = appearanceConfig || DEFAULT_SALES_APPEARANCE_CONFIG;
  const cardBg = app.cardBgColor || '#121212';
  const primaryColor = app.primaryColor || '#FDB813';
  const todayIso = getTodayIsoLocal();

  const [deadStockDays, setDeadStockDays] = useState<30 | 60 | 90>(60);
  const [deadStockSector, setDeadStockSector] = useState<string>('TODOS');
  const [selectedLiqProfileId, setSelectedLiqProfileId] = useState<string>(liqProfiles[0]?.id || '');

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
      const vendedor = fixUtf8Encoding(r.vendedor || 'General').trim() || 'General';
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
      const local = normalizeSalesLocal(nv.local || 'SIN LOCAL');
      const loc = byLocal.get(local) || { tickets: 0, amount: 0, units: 0, noVentas: 0 };
      loc.noVentas += 1;
      byLocal.set(local, loc);

      const vendedor = fixUtf8Encoding(nv.vendedor || 'General').trim() || 'General';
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
  }, [filteredRows, filteredNoVentas]);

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
  // 4. PRODUCTOS SIN MOVIMIENTO / BAJA ROTACIÓN (30 / 60 / 90 DÍAS)
  // =========================================================================
  const deadStockStats = useMemo(() => {
    const activeItems = priceListItems.filter((item) => !item.hidden);
    const sectors = Array.from(new Set(activeItems.map((i) => String(i.sector || 'OTROS')))).sort();

    // Índice de última fecha de venta y unidades vendidas en el rango elegido
    const lastSaleByCode = new Map<string, string>();
    const lastSaleByName = new Map<string, string>();
    const unitsInWindowByCode = new Map<string, number>();
    const unitsInWindowByName = new Map<string, number>();

    allRows.forEach((r) => {
      const code = (r.codigo || '').trim().toUpperCase();
      const name = fixUtf8Encoding(r.detalle || '').trim().toUpperCase();
      const d = (r.dateIso || '').slice(0, 10);
      const qty = Math.max(0, Number(r.cantidad) || 0);
      const age = d ? daysBetweenIso(d, todayIso) : 9999;

      if (code) {
        if (!lastSaleByCode.has(code) || d > (lastSaleByCode.get(code) || '')) {
          lastSaleByCode.set(code, d);
        }
        if (age <= deadStockDays) {
          unitsInWindowByCode.set(code, (unitsInWindowByCode.get(code) || 0) + qty);
        }
      }
      if (name) {
        if (!lastSaleByName.has(name) || d > (lastSaleByName.get(name) || '')) {
          lastSaleByName.set(name, d);
        }
        if (age <= deadStockDays) {
          unitsInWindowByName.set(name, (unitsInWindowByName.get(name) || 0) + qty);
        }
      }
    });

    const filteredCatalog = activeItems.filter(
      (i) => deadStockSector === 'TODOS' || String(i.sector) === deadStockSector
    );

    const zeroMovement: Array<{
      code: string;
      name: string;
      sector: string;
      lista: number;
      lastSaleDate: string;
      daysSinceSale: number | null;
    }> = [];

    let withMovementCount = 0;

    filteredCatalog.forEach((item) => {
      const c = (item.code || '').trim().toUpperCase();
      const n = fixUtf8Encoding(item.name || '').trim().toUpperCase();
      const soldInWindow = (c ? unitsInWindowByCode.get(c) || 0 : 0) + (n ? unitsInWindowByName.get(n) || 0 : 0);
      if (soldInWindow > 0) {
        withMovementCount += 1;
      } else {
        const lastD = (c && lastSaleByCode.get(c)) || (n && lastSaleByName.get(n)) || '';
        zeroMovement.push({
          code: item.code || '—',
          name: fixUtf8Encoding(item.name || ''),
          sector: String(item.sector || 'OTROS'),
          lista: Number(item.lista || item.publico || 0),
          lastSaleDate: lastD,
          daysSinceSale: lastD ? daysBetweenIso(lastD, todayIso) : null,
        });
      }
    });

    zeroMovement.sort((a, b) => (b.daysSinceSale ?? 9999) - (a.daysSinceSale ?? 9999));

    return {
      sectors,
      totalCatalog: filteredCatalog.length,
      withMovementCount,
      zeroMovementCount: zeroMovement.length,
      rotationPct: filteredCatalog.length > 0 ? (withMovementCount / filteredCatalog.length) * 100 : 0,
      items: zeroMovement.slice(0, 40),
    };
  }, [priceListItems, allRows, deadStockDays, deadStockSector, todayIso]);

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

      {/* FILA 5: PRODUCTOS SIN MOVIMIENTO / BAJA ROTACIÓN */}
      <div style={{ backgroundColor: cardBg }} className="border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-2.5">
          <div>
            <h4 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-2">
              <PackageX className="w-4 h-4 text-amber-400" />
              Productos sin Movimiento / Baja Rotación
            </h4>
            <p className="text-[11px] text-neutral-400 tabular-nums">
              {deadStockStats.zeroMovementCount} de {deadStockStats.totalCatalog} artículos activos sin ventas en los últimos {deadStockDays} días (rotación activa: {deadStockStats.rotationPct.toFixed(1)}%)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center bg-[#1B1B1B] border border-white/15 rounded-xs p-0.5 text-[10px] font-black">
              {([30, 60, 90] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDeadStockDays(d)}
                  className={`px-2.5 py-1 rounded-xs cursor-pointer transition-colors ${
                    deadStockDays === d ? 'bg-[#FDB813] text-[#18231C]' : 'text-neutral-300 hover:text-white'
                  }`}
                >
                  {d} días
                </button>
              ))}
            </div>
            <select
              value={deadStockSector}
              onChange={(e) => setDeadStockSector(e.target.value)}
              className="px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-white outline-none"
            >
              <option value="TODOS">Todos los rubros</option>
              {deadStockStats.sectors.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        {deadStockStats.items.length === 0 ? (
          <p className="text-xs text-emerald-400 py-6 text-center font-bold">
            Todos los artículos de la lista registraron ventas en los últimos {deadStockDays} días.
          </p>
        ) : (
          <div className="overflow-x-auto max-h-60 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#1B1B1B] text-[10px] uppercase text-neutral-400 sticky top-0">
                <tr>
                  <th className="py-2 px-2.5 text-left">Código</th>
                  <th className="py-2 px-2.5 text-left">Artículo</th>
                  <th className="py-2 px-2.5 text-left">Rubro</th>
                  <th className="py-2 px-2.5 text-right">Precio Lista</th>
                  <th className="py-2 px-2.5 text-right">Última Venta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {deadStockStats.items.map((item, idx) => (
                  <tr key={`${item.code}_${idx}`} className="hover:bg-white/5">
                    <td className="py-1.5 px-2.5 font-mono text-neutral-300">{item.code}</td>
                    <td className="py-1.5 px-2.5 font-semibold text-white">{item.name}</td>
                    <td className="py-1.5 px-2.5 text-neutral-400">{item.sector}</td>
                    <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-[#FDB813]">
                      {formatARS(item.lista)}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-rose-400">
                      {item.lastSaleDate ? `Hace ${item.daysSinceSale}d (${item.lastSaleDate})` : 'Sin registro'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
