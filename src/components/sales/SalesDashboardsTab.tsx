import React, { useEffect, useMemo, useState } from 'react';
import {
  CustomSalesChartConfig,
  CustomSalesChartGroupBy,
  PriceListItem,
  SalesCuentaCorrienteRecord,
  SalesGeneralRow,
  SalesHistorialCobroRecord,
  SalesLiqColaboradorProfile,
  SalesModuleAppearanceConfig,
  SalesNoVentaRecord,
  SyncablePriceColumnKey,
} from '../../types';
import { subscribeToCustomSalesCharts } from '../../services/firebase';
import {
  DEFAULT_SALES_APPEARANCE_CONFIG,
  formatARS,
  formatARSCompact,
  getTodayIsoLocal,
  normalizeNoVentaLocal,
  normalizeSalesLocal,
} from '../../utils/salesHelpers';
import {
  BarChart3,
  CalendarRange,
  Clock,
  Filter,
  Layers,
  MousePointerClick,
  RotateCcw,
  ShoppingBag,
  Tag,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { SalesPlantilla3Tab } from './SalesPlantilla3Tab';
import { SalesPlantilla4Tab } from './SalesPlantilla4Tab';
import { CustomSalesChartBody } from './CustomSalesChartRenderer';
import { useRealStaffAccounts } from '../../utils/staffHelpers';
import { resolveCanonicalSellerName } from '../../utils/teamAccountsRules';
import { SyncPriceColumnSource } from '../../utils/pricingSyncColumn';

interface SalesDashboardsTabProps {
  allRows: SalesGeneralRow[];
  noVentas: SalesNoVentaRecord[];
  branchNames: string[];
  appearanceConfig?: SalesModuleAppearanceConfig;
  cuentaCorriente?: SalesCuentaCorrienteRecord[];
  historialCobros?: SalesHistorialCobroRecord[];
  liqProfiles?: SalesLiqColaboradorProfile[];
  priceListItems?: PriceListItem[];
  syncPriceColumn?: SyncPriceColumnSource;
}

type TemplateMode = 'plantilla1' | 'plantilla2' | 'plantilla3' | 'plantilla4';
type PeriodPreset = 'all' | 'today' | 'last7' | 'this_month' | 'prev_month' | 'this_year' | 'custom';

interface DashboardSubFilters {
  local?: string;
  tipoCliente?: 'Salón' | 'Empresa';
  vendedor?: string;
  medioPagoKey?: keyof SalesGeneralRow;
  dia?: string;
  mesYm?: string;
  producto?: string;
  horaGraf?: string;
  razonNoVenta?: string;
  sectorNoVenta?: string;
}

const BRANCH_COLORS: Record<string, string> = {
  CIUDAD: '#FDB813',
  'LUJAN DE CUYO': '#FFE066',
  MAIPU: '#FFF3B0',
};
const FALLBACK_BRANCH_PALETTE = ['#FDB813', '#F59E0B', '#D97706', '#38BDF8', '#34D399', '#F472B6'];

const getBranchColor = (
  branch: string,
  idx: number,
  customMap?: Record<string, string>
): string => {
  const norm = normalizeSalesLocal(branch);
  return (
    customMap?.[norm] ||
    BRANCH_COLORS[norm] ||
    FALLBACK_BRANCH_PALETTE[idx % FALLBACK_BRANCH_PALETTE.length]
  );
};

const PAYMENT_KEYS: Array<{
  key: keyof SalesGeneralRow;
  label: string;
  color: string;
}> = [
  { key: 'cuentaCorriente', label: 'CUENTA CORRIENTE', color: '#EAB308' },
  { key: 'debito', label: 'DÉBITO', color: '#FACC15' },
  { key: 'credito', label: 'CRÉDITO', color: '#FDE047' },
  { key: 'efectivo', label: 'EFECTIVO', color: '#FEF08A' },
  { key: 'mercadoPago', label: 'MERCADO PAGO', color: '#FEF9C3' },
  { key: 'modo', label: 'MODO', color: '#FDBA74' },
  { key: 'cheque', label: 'CHEQUE', color: '#9CA3AF' },
];

const PAYMENT_LABEL_MAP = new Map<keyof SalesGeneralRow, string>(
  PAYMENT_KEYS.map((p) => [p.key, p.label])
);

const WEEKDAY_ORDER = [
  '1-Lunes',
  '2-Martes',
  '3-Miércoles',
  '4-Jueves',
  '5-Viernes',
  '6-Sábado',
  '7-Domingo',
];

const WEEKDAY_SHORT: Record<string, string> = {
  '1-Lunes': 'lunes',
  '2-Martes': 'martes',
  '3-Miércoles': 'miércoles',
  '4-Jueves': 'jueves',
  '5-Viernes': 'viernes',
  '6-Sábado': 'sábado',
  '7-Domingo': 'domingo',
};

const MONTH_SHORT_ES = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sept',
  'oct',
  'nov',
  'dic',
];

const formatMonthShort = (ym: string): string => {
  const m = ym.match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym;
  const idx = Number(m[2]) - 1;
  return `${MONTH_SHORT_ES[idx] || m[2]} ${m[1]}`;
};

const formatDisplayNumber = (val: number, decimals = 2): string => {
  return new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val);
};

interface PieSlice {
  label: string;
  value: number;
  color: string;
}

const SvgDonutChart: React.FC<{
  slices: PieSlice[];
  title: string;
  activeLabel?: string;
  onSelectSlice?: (label: string) => void;
}> = ({ slices, title, activeLabel, onSelectSlice }) => {
  const positiveSlices = slices.filter((s) => s.value > 0);
  const total = positiveSlices.reduce((acc, s) => acc + s.value, 0);

  let cumulative = 0;
  const radius = 58;
  const cx = 74;
  const cy = 74;

  const describeArc = (startFraction: number, endFraction: number) => {
    const startAngle = startFraction * 2 * Math.PI - Math.PI / 2;
    const endAngle = endFraction * 2 * Math.PI - Math.PI / 2;
    const x1 = cx + radius * Math.cos(startAngle);
    const y1 = cy + radius * Math.sin(startAngle);
    const x2 = cx + radius * Math.cos(endAngle);
    const y2 = cy + radius * Math.sin(endAngle);
    const largeArc = endFraction - startFraction > 0.5 ? 1 : 0;
    return `M ${cx} ${cy} L ${x1} ${y1} A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2} Z`;
  };

  return (
    <div className="bg-[#252525] border border-white/10 rounded-xs p-4 flex flex-col justify-between h-full">
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="text-[11px] font-black uppercase tracking-wider text-white">{title}</div>
        {activeLabel && onSelectSlice && (
          <button
            type="button"
            onClick={() => onSelectSlice(activeLabel)}
            className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-[#FDB813]/20 text-[#FDB813] border border-[#FDB813]/40 cursor-pointer"
          >
            {activeLabel} ×
          </button>
        )}
      </div>
      {total <= 0 ? (
        <div className="py-10 text-center text-xs text-neutral-400">Sin datos en el período</div>
      ) : (
        <div className="flex flex-col items-center gap-3.5">
          <svg viewBox="0 0 148 148" className="w-32 h-32 sm:w-36 sm:h-36 shrink-0">
            {positiveSlices.length === 1 ? (
              <circle
                cx={cx}
                cy={cy}
                r={radius}
                fill={positiveSlices[0].color}
                className={onSelectSlice ? 'cursor-pointer hover:brightness-110' : ''}
                onClick={() => onSelectSlice && onSelectSlice(positiveSlices[0].label)}
              />
            ) : (
              positiveSlices.map((s) => {
                const frac = s.value / total;
                const start = cumulative;
                const end = cumulative + frac;
                cumulative = end;
                const midAngle = ((start + end) / 2) * 2 * Math.PI - Math.PI / 2;
                const lx = cx + radius * 0.62 * Math.cos(midAngle);
                const ly = cy + radius * 0.62 * Math.sin(midAngle);
                const pct = frac * 100;
                const isSelected = activeLabel === s.label;
                const isDimmed = Boolean(activeLabel && !isSelected);
                return (
                  <g
                    key={s.label}
                    className={onSelectSlice ? 'cursor-pointer transition-opacity' : ''}
                    style={{ opacity: isDimmed ? 0.35 : 1 }}
                    onClick={() => onSelectSlice && onSelectSlice(s.label)}
                  >
                    <path
                      d={describeArc(start, end)}
                      fill={s.color}
                      stroke={isSelected ? '#FFFFFF' : '#252525'}
                      strokeWidth={isSelected ? '2.5' : '1.5'}
                    />
                    {pct >= 7 && (
                      <text
                        x={lx}
                        y={ly}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="#18231C"
                        fontSize="9"
                        fontWeight="800"
                      >
                        {pct.toFixed(1)}%
                      </text>
                    )}
                    <title>
                      {s.label}: {formatARS(s.value)} ({pct.toFixed(1)}%) — Clic para filtrar
                    </title>
                  </g>
                );
              })
            )}
            {positiveSlices.length === 1 && (
              <text
                x={cx}
                y={cy}
                textAnchor="middle"
                dominantBaseline="central"
                fill="#18231C"
                fontSize="11"
                fontWeight="900"
                className="pointer-events-none"
              >
                100%
              </text>
            )}
          </svg>
          <div className="space-y-1 flex-1 min-w-0 w-full max-h-44 overflow-y-auto pr-1">
            {positiveSlices.map((s) => {
              const pct = total > 0 ? (s.value / total) * 100 : 0;
              const isSelected = activeLabel === s.label;
              return (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => onSelectSlice && onSelectSlice(s.label)}
                  title={`${s.label}: ${formatARS(s.value)} (${pct.toFixed(1)}%)`}
                  className={`w-full flex items-center justify-between gap-2 text-[11px] px-2 py-1 rounded-xs transition-colors text-left ${
                    onSelectSlice ? 'cursor-pointer hover:bg-white/10' : ''
                  } ${isSelected ? 'bg-[#FDB813]/20 ring-1 ring-[#FDB813]' : ''}`}
                >
                  <span className="flex items-center gap-1.5 text-neutral-200 min-w-0 truncate">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: s.color }}
                    />
                    <span className="truncate font-semibold">{s.label}</span>
                  </span>
                  <span className="text-[#FDB813] font-black tabular-nums shrink-0 whitespace-nowrap">
                    {pct.toFixed(1)}% · {formatARSCompact(s.value)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export const SalesDashboardsTab: React.FC<SalesDashboardsTabProps> = ({
  allRows,
  noVentas,
  branchNames,
  appearanceConfig,
  cuentaCorriente = [],
  historialCobros = [],
  liqProfiles = [],
  priceListItems = [],
  syncPriceColumn,
}) => {
  const app = appearanceConfig || DEFAULT_SALES_APPEARANCE_CONFIG;
  const dashboardBg = app.dashboardBgColor || '#1B1B1B';
  const cardBg = app.dashboardCardBgColor || '#252525';
  const primaryColor = app.chartPrimaryColor || app.accentColor || '#FDB813';
  const secondaryColor = app.chartSecondaryColor || '#FFE066';

  const [template, setTemplate] = useState<TemplateMode>('plantilla1');
  const [branchFilter, setBranchFilter] = useState<string>('TODOS');
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('all');
  const [customFrom, setCustomFrom] = useState<string>(() => {
    const today = getTodayIsoLocal();
    return `${today.slice(0, 7)}-01`;
  });
  const [customTo, setCustomTo] = useState<string>(() => getTodayIsoLocal());
  const [mesAnioFilter, setMesAnioFilter] = useState<string>('TODOS');
  const [hourlySalesMetric, setHourlySalesMetric] = useState<'tickets' | 'amount'>('tickets');
  const [customCharts, setCustomCharts] = useState<CustomSalesChartConfig[]>([]);
  const { staffAccounts } = useRealStaffAccounts();

  const resolveSellerDisplay = React.useCallback(
    (rawSeller?: string, fallback = 'General') =>
      resolveCanonicalSellerName(rawSeller, staffAccounts, {
        fallback,
        includeBranchLabels: false,
      }),
    [staffAccounts]
  );

  useEffect(() => {
    const unsub = subscribeToCustomSalesCharts(setCustomCharts);
    return () => unsub();
  }, []);

  const plantilla1Charts = useMemo(
    () => customCharts.filter((c) => c.targetTemplate === 'plantilla1'),
    [customCharts]
  );
  const plantilla2Charts = useMemo(
    () => customCharts.filter((c) => c.targetTemplate === 'plantilla2'),
    [customCharts]
  );
  const plantilla3Charts = useMemo(
    () => customCharts.filter((c) => !c.targetTemplate || c.targetTemplate === 'plantilla3'),
    [customCharts]
  );

  // Subfiltros interactivos tipo Looker Data Studio (Cross-filtering)
  const [subFilters, setSubFilters] = useState<DashboardSubFilters>({});

  const triggerCustomCrossFilter = (groupBy: CustomSalesChartGroupBy, itemKey: string) => {
    if (groupBy === 'local') toggleSubFilter('local', itemKey);
    else if (groupBy === 'vendedor') toggleSubFilter('vendedor', itemKey);
    else if (groupBy === 'mesYm') toggleSubFilter('mesYm', itemKey);
    else if (groupBy === 'producto') toggleSubFilter('producto', itemKey);
    else if (groupBy === 'tipoCliente') {
      toggleSubFilter('tipoCliente', itemKey === 'Empresa' ? 'Empresa' : 'Salón');
    } else if (groupBy === 'dia') toggleSubFilter('dia', itemKey);
    else if (groupBy === 'horaGraf') toggleSubFilter('horaGraf', itemKey);
    else if (groupBy === 'razon') toggleSubFilter('razonNoVenta', itemKey);
    else if (groupBy === 'sector') toggleSubFilter('sectorNoVenta', itemKey);
  };

  const toggleSubFilter = <K extends keyof DashboardSubFilters>(
    key: K,
    value: DashboardSubFilters[K]
  ) => {
    setSubFilters((prev) => {
      if (prev[key] === value) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: value };
    });
  };

  const activeSubFilterEntries = useMemo(() => {
    const items: Array<{ key: keyof DashboardSubFilters; label: string; valueText: string }> = [];
    if (subFilters.local) items.push({ key: 'local', label: 'Local', valueText: subFilters.local });
    if (subFilters.tipoCliente) items.push({ key: 'tipoCliente', label: 'Tipo', valueText: subFilters.tipoCliente });
    if (subFilters.vendedor) items.push({ key: 'vendedor', label: 'Vendedor', valueText: subFilters.vendedor });
    if (subFilters.medioPagoKey) {
      items.push({
        key: 'medioPagoKey',
        label: 'Medio Pago',
        valueText: PAYMENT_LABEL_MAP.get(subFilters.medioPagoKey) || String(subFilters.medioPagoKey),
      });
    }
    if (subFilters.dia) {
      items.push({ key: 'dia', label: 'Día', valueText: WEEKDAY_SHORT[subFilters.dia] || subFilters.dia });
    }
    if (subFilters.mesYm) {
      items.push({ key: 'mesYm', label: 'Mes', valueText: formatMonthShort(subFilters.mesYm) });
    }
    if (subFilters.producto) items.push({ key: 'producto', label: 'Artículo', valueText: subFilters.producto });
    if (subFilters.horaGraf) items.push({ key: 'horaGraf', label: 'Hora', valueText: `${subFilters.horaGraf}hs` });
    if (subFilters.razonNoVenta) items.push({ key: 'razonNoVenta', label: 'Razón No Venta', valueText: subFilters.razonNoVenta });
    if (subFilters.sectorNoVenta) items.push({ key: 'sectorNoVenta', label: 'Sector No Venta', valueText: subFilters.sectorNoVenta });
    return items;
  }, [subFilters]);

  const localOptions = useMemo(() => {
    const set = new Set<string>(['CIUDAD', 'LUJAN DE CUYO', 'MAIPU']);
    branchNames.forEach((b) => set.add(normalizeSalesLocal(b)));
    allRows.forEach((r) => {
      if (r.local) set.add(normalizeSalesLocal(r.local));
    });
    noVentas.forEach((nv) => {
      set.add(normalizeNoVentaLocal(nv.local));
    });
    return Array.from(set);
  }, [branchNames, allRows, noVentas]);

  const availableMesAnio = useMemo(() => {
    const map = new Map<string, string>();
    allRows.forEach((r) => {
      const ym = r.dateIso?.slice(0, 7);
      if (ym && /^\d{4}-\d{2}$/.test(ym)) {
        map.set(ym, r.mesAnio || formatMonthShort(ym));
      }
    });
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [allRows]);

  const dateRangeBounds = useMemo((): { from?: string; to?: string } => {
    const today = getTodayIsoLocal();
    const [y, m] = today.split('-').map(Number);

    if (periodPreset === 'today') return { from: today, to: today };
    if (periodPreset === 'last7') {
      const dt = new Date(y, m - 1, Number(today.split('-')[2]));
      dt.setDate(dt.getDate() - 6);
      const from = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      return { from, to: today };
    }
    if (periodPreset === 'this_month') {
      return { from: `${today.slice(0, 7)}-01`, to: today };
    }
    if (periodPreset === 'prev_month') {
      const prev = new Date(y, m - 2, 1);
      const last = new Date(y, m - 1, 0);
      const ymPrev = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
      return {
        from: `${ymPrev}-01`,
        to: `${ymPrev}-${String(last.getDate()).padStart(2, '0')}`,
      };
    }
    if (periodPreset === 'this_year') {
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    }
    if (periodPreset === 'custom') {
      return { from: customFrom || undefined, to: customTo || undefined };
    }
    return {};
  }, [periodPreset, customFrom, customTo]);

  const filteredRows = useMemo(() => {
    return allRows.filter((r) => {
      const rowLocal = normalizeSalesLocal(r.local);
      if (branchFilter !== 'TODOS' && rowLocal !== branchFilter) return false;
      if (mesAnioFilter !== 'TODOS' && !r.dateIso.startsWith(mesAnioFilter)) return false;
      if (dateRangeBounds.from && r.dateIso < dateRangeBounds.from) return false;
      if (dateRangeBounds.to && r.dateIso > dateRangeBounds.to) return false;

      // Cross-filters activos
      if (subFilters.local && rowLocal !== subFilters.local) return false;
      if (subFilters.tipoCliente && r.tipoCliente !== subFilters.tipoCliente) return false;
      if (subFilters.vendedor && resolveSellerDisplay(r.vendedor, 'General') !== subFilters.vendedor) return false;
      if (subFilters.dia && (r.dia || '') !== subFilters.dia) return false;
      if (subFilters.mesYm && !r.dateIso.startsWith(subFilters.mesYm)) return false;
      if (subFilters.horaGraf && String(r.horaGraf || '').trim().padStart(2, '0') !== subFilters.horaGraf) {
        return false;
      }
      if (subFilters.producto) {
        const prodLabel = (r.detalle || r.codigo || 'Sin detalle').trim().toUpperCase();
        if (prodLabel !== subFilters.producto) return false;
      }
      if (subFilters.medioPagoKey) {
        const amt = Math.abs(Number(r[subFilters.medioPagoKey]) || 0);
        if (amt <= 0.001) return false;
      }
      return true;
    });
  }, [allRows, branchFilter, mesAnioFilter, dateRangeBounds, subFilters, resolveSellerDisplay]);

  const filteredNoVentas = useMemo(() => {
    return noVentas.filter((nv) => {
      const nvLocal = normalizeNoVentaLocal(nv.local);
      if (branchFilter !== 'TODOS' && nvLocal !== branchFilter) return false;
      if (mesAnioFilter !== 'TODOS' && !nv.dateIso.startsWith(mesAnioFilter)) return false;
      if (dateRangeBounds.from && nv.dateIso < dateRangeBounds.from) return false;
      if (dateRangeBounds.to && nv.dateIso > dateRangeBounds.to) return false;

      // Cross-filters activos
      if (subFilters.local && nvLocal !== subFilters.local) return false;
      if (subFilters.mesYm && !nv.dateIso.startsWith(subFilters.mesYm)) return false;
      if (subFilters.vendedor && resolveSellerDisplay(nv.vendedor, '') !== subFilters.vendedor) return false;
      if (subFilters.horaGraf && String(nv.horaGraf || '').trim().padStart(2, '0') !== subFilters.horaGraf) {
        return false;
      }
      if (subFilters.razonNoVenta && (nv.razon || 'SIN MOTIVO').trim().toUpperCase() !== subFilters.razonNoVenta) {
        return false;
      }
      if (subFilters.sectorNoVenta && (nv.sector || 'GENERAL').trim().toUpperCase() !== subFilters.sectorNoVenta) {
        return false;
      }
      return true;
    });
  }, [noVentas, branchFilter, mesAnioFilter, dateRangeBounds, subFilters, resolveSellerDisplay]);

  // ============================================
  // MÉTRICAS COMUNES Y PLANTILLA 1
  // ============================================
  const kpis = useMemo(() => {
    let totalVentas = 0;
    let prendasVendidas = 0;
    const invoices = new Set<string>();

    filteredRows.forEach((r) => {
      totalVentas += Number(r.total) || 0;
      prendasVendidas += Number(r.cantidad) || 0;
      const fac = (r.factura || '').trim();
      if (fac) invoices.add(`${normalizeSalesLocal(r.local)}|${r.dateIso}|${fac}`);
    });

    const ticketsCerrados = invoices.size || (filteredRows.length > 0 ? filteredRows.length : 0);
    const ticketPromedio = ticketsCerrados > 0 ? totalVentas / ticketsCerrados : 0;

    return {
      totalVentas,
      prendasVendidas,
      ticketsCerrados,
      ticketPromedio,
    };
  }, [filteredRows]);

  const branchPieSlices = useMemo(() => {
    const map = new Map<string, number>();
    filteredRows.forEach((r) => {
      const loc = normalizeSalesLocal(r.local);
      map.set(loc, (map.get(loc) || 0) + (Number(r.total) || 0));
    });
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([label, value], i) => ({
        label,
        value,
        color: getBranchColor(label, i, app.branchColors),
      }));
  }, [filteredRows, app.branchColors]);

  const clientTypePieSlices = useMemo(() => {
    let salon = 0;
    let empresa = 0;
    filteredRows.forEach((r) => {
      if (r.tipoCliente === 'Empresa') empresa += Number(r.total) || 0;
      else salon += Number(r.total) || 0;
    });
    return [
      { label: 'Salón', value: salon, color: primaryColor },
      { label: 'Empresa', value: empresa, color: secondaryColor },
    ];
  }, [filteredRows, primaryColor, secondaryColor]);

  const sellerRanking = useMemo(() => {
    const map = new Map<string, number>();
    filteredRows.forEach((r) => {
      const seller = resolveSellerDisplay(r.vendedor, 'General');
      map.set(seller, (map.get(seller) || 0) + (Number(r.total) || 0));
    });
    return Array.from(map.entries())
      .map(([name, total]) => ({ name, total }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 12);
  }, [filteredRows, resolveSellerDisplay]);

  const paymentByBranch = useMemo(() => {
    const map = new Map<string, Record<string, number>>();
    filteredRows.forEach((r) => {
      const loc = normalizeSalesLocal(r.local);
      if (!map.has(loc)) {
        map.set(loc, {
          cuentaCorriente: 0,
          debito: 0,
          credito: 0,
          efectivo: 0,
          mercadoPago: 0,
          modo: 0,
          cheque: 0,
        });
      }
      const entry = map.get(loc)!;
      PAYMENT_KEYS.forEach((p) => {
        entry[p.key as string] += Number(r[p.key]) || 0;
      });
    });

    return Array.from(map.entries()).map(([branch, sums]) => {
      const totalAbs = PAYMENT_KEYS.reduce((acc, p) => acc + Math.abs(sums[p.key as string] || 0), 0);
      const netTotal = PAYMENT_KEYS.reduce((acc, p) => acc + (sums[p.key as string] || 0), 0);
      return {
        branch,
        sums,
        totalAbs,
        netTotal,
      };
    });
  }, [filteredRows]);

  const salesByWeekday = useMemo(() => {
    const map = new Map<string, number>();
    WEEKDAY_ORDER.forEach((d) => map.set(d, 0));
    filteredRows.forEach((r) => {
      const d = r.dia || '';
      if (map.has(d)) {
        map.set(d, (map.get(d) || 0) + (Number(r.total) || 0));
      }
    });
    return WEEKDAY_ORDER.map((d) => ({
      day: d,
      short: WEEKDAY_SHORT[d] || d,
      total: map.get(d) || 0,
    }));
  }, [filteredRows]);

  const monthlySeries = useMemo(() => {
    const byMonth = new Map<
      string,
      {
        ym: string;
        label: string;
        total: number;
        byBranch: Record<string, number>;
      }
    >();

    filteredRows.forEach((r) => {
      const ym = r.dateIso?.slice(0, 7);
      if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return;
      if (!byMonth.has(ym)) {
        byMonth.set(ym, {
          ym,
          label: r.mesAnio || formatMonthShort(ym),
          total: 0,
          byBranch: {},
        });
      }
      const bucket = byMonth.get(ym)!;
      const amt = Number(r.total) || 0;
      const loc = normalizeSalesLocal(r.local);
      bucket.total += amt;
      bucket.byBranch[loc] = (bucket.byBranch[loc] || 0) + amt;
    });

    return Array.from(byMonth.values()).sort((a, b) => a.ym.localeCompare(b.ym));
  }, [filteredRows]);

  const top10ByQty = useMemo(() => {
    const map = new Map<string, { label: string; qty: number }>();
    filteredRows.forEach((r) => {
      const label = (r.detalle || r.codigo || 'Sin detalle').trim().toUpperCase();
      if (!label || label === 'SIN DETALLE') return;
      const prev = map.get(label) || { label, qty: 0 };
      prev.qty += Number(r.cantidad) || 0;
      map.set(label, prev);
    });
    return Array.from(map.values())
      .filter((x) => x.qty > 0)
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 10);
  }, [filteredRows]);

  const top10ByAmount = useMemo(() => {
    const map = new Map<string, { label: string; total: number }>();
    filteredRows.forEach((r) => {
      const label = (r.detalle || r.codigo || 'Sin detalle').trim().toUpperCase();
      if (!label || label === 'SIN DETALLE') return;
      const prev = map.get(label) || { label, total: 0 };
      prev.total += Number(r.total) || 0;
      map.set(label, prev);
    });
    return Array.from(map.values())
      .filter((x) => x.total > 0)
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);
  }, [filteredRows]);

  // ============================================
  // PLANTILLA 2: VENTAS VS NO VENTAS POR HORA
  // ============================================
  const hourlyHours = useMemo(() => {
    const hoursSet = new Set<string>();
    for (let h = 9; h <= 20; h++) {
      hoursSet.add(String(h).padStart(2, '0'));
    }
    filteredRows.forEach((r) => {
      const hg = String(r.horaGraf || '').trim().padStart(2, '0');
      if (/^\d{2}$/.test(hg) && Number(hg) >= 7 && Number(hg) <= 22) hoursSet.add(hg);
    });
    filteredNoVentas.forEach((nv) => {
      const hg = String(nv.horaGraf || '').trim().padStart(2, '0');
      if (/^\d{2}$/.test(hg) && Number(hg) >= 7 && Number(hg) <= 22) hoursSet.add(hg);
    });
    return Array.from(hoursSet).sort();
  }, [filteredRows, filteredNoVentas]);

  const hourlySalesByBranch = useMemo(() => {
    const activeBranches =
      subFilters.local
        ? [subFilters.local]
        : branchFilter !== 'TODOS'
          ? [branchFilter]
          : localOptions;
    const series = new Map<string, Record<string, { tickets: Set<string>; amount: number }>>();

    activeBranches.forEach((b) => {
      const mapHours: Record<string, { tickets: Set<string>; amount: number }> = {};
      hourlyHours.forEach((h) => {
        mapHours[h] = { tickets: new Set<string>(), amount: 0 };
      });
      series.set(b, mapHours);
    });

    filteredRows.forEach((r) => {
      const hg = String(r.horaGraf || '').trim().padStart(2, '0');
      if (!hg || !hourlyHours.includes(hg)) return;
      const loc = normalizeSalesLocal(r.local);
      if (!series.has(loc)) return;
      const bucket = series.get(loc)![hg];
      const fac = (r.factura || r.id).trim();
      bucket.tickets.add(`${r.dateIso}|${fac}`);
      bucket.amount += Number(r.total) || 0;
    });

    return activeBranches.map((branch, idx) => {
      const hourMap = series.get(branch)!;
      return {
        branch,
        color: getBranchColor(branch, idx, app.branchColors),
        points: hourlyHours.map((h) => ({
          hour: h,
          value:
            hourlySalesMetric === 'tickets'
              ? hourMap[h]?.tickets.size || 0
              : Math.round(hourMap[h]?.amount || 0),
        })),
      };
    });
  }, [filteredRows, branchFilter, subFilters.local, localOptions, hourlyHours, hourlySalesMetric, app.branchColors]);

  const hourlyNoVentasByBranch = useMemo(() => {
    const activeBranches =
      subFilters.local
        ? [subFilters.local]
        : branchFilter !== 'TODOS'
          ? [branchFilter]
          : localOptions;
    const series = new Map<string, Record<string, number>>();

    activeBranches.forEach((b) => {
      const mapHours: Record<string, number> = {};
      hourlyHours.forEach((h) => {
        mapHours[h] = 0;
      });
      series.set(b, mapHours);
    });

    filteredNoVentas.forEach((nv) => {
      const hg = String(nv.horaGraf || '').trim().padStart(2, '0');
      if (!hg || !hourlyHours.includes(hg)) return;
      const loc = normalizeSalesLocal(nv.local);
      if (!series.has(loc)) return;
      series.get(loc)![hg] = (series.get(loc)![hg] || 0) + 1;
    });

    return activeBranches.map((branch, idx) => {
      const hourMap = series.get(branch)!;
      return {
        branch,
        color: getBranchColor(branch, idx, app.branchColors),
        points: hourlyHours.map((h) => ({
          hour: h,
          value: hourMap[h] || 0,
        })),
      };
    });
  }, [filteredNoVentas, branchFilter, subFilters.local, localOptions, hourlyHours, app.branchColors]);

  const noVentasByReason = useMemo(() => {
    const map = new Map<string, number>();
    filteredNoVentas.forEach((nv) => {
      const key = (nv.razon || 'SIN MOTIVO').trim().toUpperCase();
      map.set(key, (map.get(key) || 0) + 1);
    });
    return Array.from(map.entries())
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count);
  }, [filteredNoVentas]);

  const noVentasBySector = useMemo(() => {
    const map = new Map<string, number>();
    filteredNoVentas.forEach((nv) => {
      const key = (nv.sector || 'GENERAL').trim().toUpperCase();
      map.set(key, (map.get(key) || 0) + 1);
    });
    return Array.from(map.entries())
      .map(([sector, count]) => ({ sector, count }))
      .sort((a, b) => b.count - a.count);
  }, [filteredNoVentas]);

  // Helper para Gráfico SVG de Líneas Múltiples (Plantilla 2)
  const renderMultiLineChart = (
    title: string,
    subtitle: string,
    seriesList: Array<{ branch: string; color: string; points: Array<{ hour: string; value: number }> }>,
    isCurrency = false
  ) => {
    const maxVal = Math.max(
      1,
      ...seriesList.flatMap((s) => s.points.map((p) => p.value))
    );
    const padL = 72;
    const padR = 24;
    const padT = 22;
    const padB = 34;
    const width = Math.max(580, hourlyHours.length * 46 + padL + padR);
    const height = 250;
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;

    const gridSteps = 4;

    return (
      <div className="bg-[#252525] border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h4 className="text-xs font-black uppercase tracking-wider text-white">{title}</h4>
            <p className="text-[11px] text-neutral-400">{subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {seriesList.map((s) => {
              const active = subFilters.local === s.branch;
              return (
                <button
                  key={s.branch}
                  type="button"
                  onClick={() => toggleSubFilter('local', s.branch)}
                  className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded-xs cursor-pointer transition-colors ${
                    active ? 'bg-[#FDB813]/20 text-[#FDB813] ring-1 ring-[#FDB813]' : 'text-neutral-200 hover:bg-white/10'
                  }`}
                  title={`Filtrar por ${s.branch}`}
                >
                  <span className="w-3 h-0.5 inline-block" style={{ backgroundColor: s.color }} />
                  {s.branch}
                </button>
              );
            })}
          </div>
        </div>

        <div className="overflow-x-auto pb-1">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            style={{ width: hourlyHours.length > 12 ? `${width}px` : '100%', minWidth: `${Math.min(width, 540)}px` }}
            className="h-auto block"
          >
            {Array.from({ length: gridSteps + 1 }).map((_, idx) => {
              const frac = idx / gridSteps;
              const y = padT + innerH - frac * innerH;
              const tickVal = Math.round(maxVal * frac);
              return (
                <g key={idx}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={width - padR}
                    y2={y}
                    stroke="rgba(255,255,255,0.1)"
                    strokeWidth="1"
                  />
                  <text
                    x={padL - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fill="#9CA3AF"
                    fontSize="10"
                    fontWeight="700"
                  >
                    {isCurrency ? formatARSCompact(tickVal) : formatDisplayNumber(tickVal, 0)}
                  </text>
                </g>
              );
            })}

            {hourlyHours.map((h, i) => {
              const x =
                hourlyHours.length > 1
                  ? padL + (i / (hourlyHours.length - 1)) * innerW
                  : padL + innerW / 2;
              const isActiveHour = subFilters.horaGraf === h;
              return (
                <g
                  key={h}
                  className="cursor-pointer"
                  onClick={() => toggleSubFilter('horaGraf', h)}
                >
                  <text
                    x={x}
                    y={height - 10}
                    textAnchor="middle"
                    fill={isActiveHour ? '#FDB813' : '#9CA3AF'}
                    fontSize="10"
                    fontWeight={isActiveHour ? '900' : '700'}
                  >
                    {h}h
                  </text>
                  <title>Clic para filtrar por las {h}hs</title>
                </g>
              );
            })}

            {seriesList.map((s) => {
              const pts = s.points.map((p, i) => {
                const x =
                  hourlyHours.length > 1
                    ? padL + (i / (hourlyHours.length - 1)) * innerW
                    : padL + innerW / 2;
                const y = padT + innerH - (p.value / maxVal) * innerH;
                return { x, y, value: p.value, hour: p.hour };
              });
              const d = pts.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ');
              return (
                <g key={s.branch}>
                  <path d={d} fill="none" stroke={s.color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                  {pts.map((pt) => (
                    <g
                      key={`${s.branch}-${pt.hour}`}
                      className="cursor-pointer"
                      onClick={() => toggleSubFilter('horaGraf', pt.hour)}
                    >
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={subFilters.horaGraf === pt.hour ? '5.5' : '3.5'}
                        fill={s.color}
                        stroke={subFilters.horaGraf === pt.hour ? '#FFFFFF' : '#1B1B1B'}
                        strokeWidth="1.2"
                      />
                      <title>
                        {s.branch} · {pt.hour}hs: {isCurrency ? formatARS(pt.value) : pt.value} (clic para filtrar por hora)
                      </title>
                    </g>
                  ))}
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    );
  };

  // Evolución mensual SVG chart (auto-expande horizontalmente si hay muchos meses)
  const renderMonthlyEvolutionChart = () => {
    if (monthlySeries.length === 0) {
      return (
        <div className="bg-[#252525] border border-white/10 rounded-xs p-4 text-center text-xs text-neutral-400 py-14">
          Cargá cierres diarios o facturas para visualizar la evolución mensual.
        </div>
      );
    }

    const maxVal = Math.max(1, ...monthlySeries.map((m) => m.total));
    const padL = 76;
    const padR = 32;
    const padT = 28;
    const padB = 40;
    const minPointSpacing = 74;
    const width = Math.max(820, monthlySeries.length * minPointSpacing + padL + padR);
    const height = 260;
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;

    const pts = monthlySeries.map((m, idx) => {
      const x =
        monthlySeries.length > 1
          ? padL + (idx / (monthlySeries.length - 1)) * innerW
          : padL + innerW / 2;
      const y = padT + innerH - (Math.max(0, m.total) / maxVal) * innerH;
      return { ...m, x, y };
    });

    const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
    const areaPath = `${linePath} L ${pts[pts.length - 1].x} ${padT + innerH} L ${pts[0].x} ${padT + innerH} Z`;

    return (
      <div className="bg-[#252525] border border-white/10 rounded-xs p-4 space-y-2.5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-black uppercase tracking-wider text-white">
              EVOLUCIÓN MENSUAL ({monthlySeries.length} {monthlySeries.length === 1 ? 'mes' : 'meses'})
            </h4>
            {monthlySeries.length > 10 && (
              <p className="text-[10px] text-neutral-400">
                Deslizá horizontalmente para recorrer todos los meses sin compresión.
              </p>
            )}
          </div>
          <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-[#FDB813]">
            <span className="w-3 h-1 bg-[#FDB813] inline-block" /> TOTAL FACTURADO
          </span>
        </div>

        <div className="overflow-x-auto pb-1">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            style={{
              width: monthlySeries.length > 10 ? `${width}px` : '100%',
              minWidth: `${Math.min(width, 640)}px`,
            }}
            className="h-auto max-h-[290px] block"
          >
            {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
              const y = padT + innerH - frac * innerH;
              return (
                <g key={idx}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={width - padR}
                    y2={y}
                    stroke="rgba(255,255,255,0.1)"
                    strokeWidth="1"
                  />
                  <text x={padL - 8} y={y + 3.5} textAnchor="end" fill="#9CA3AF" fontSize="10" fontWeight="700">
                    {formatARSCompact(maxVal * frac)}
                  </text>
                </g>
              );
            })}

            {pts.length > 1 && <path d={areaPath} fill="rgba(253, 184, 19, 0.16)" />}
            <path d={linePath} fill="none" stroke="#FDB813" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />

            {pts.map((p) => {
              const isSelected = subFilters.mesYm === p.ym;
              return (
                <g
                  key={p.ym}
                  className="cursor-pointer"
                  onClick={() => toggleSubFilter('mesYm', p.ym)}
                >
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={isSelected ? '6' : '4.2'}
                    fill="#FDB813"
                    stroke={isSelected ? '#FFFFFF' : '#18231C'}
                    strokeWidth="1.5"
                  />
                  <text
                    x={p.x}
                    y={Math.max(13, p.y - 9)}
                    textAnchor="middle"
                    fill="#FFE066"
                    fontSize="9"
                    fontWeight="800"
                  >
                    {formatARSCompact(p.total)}
                  </text>
                  <text
                    x={p.x}
                    y={height - 12}
                    textAnchor="middle"
                    fill={isSelected ? '#FDB813' : '#D1D5DB'}
                    fontSize="9.5"
                    fontWeight={isSelected ? '900' : '700'}
                  >
                    {formatMonthShort(p.ym)}
                  </text>
                  <title>
                    {p.label}: {formatARS(p.total)} — Clic para filtrar por este mes
                  </title>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    );
  };

  return (
    <div
      style={{ backgroundColor: dashboardBg }}
      className="dark-chart-surface text-[#F5F2EC] rounded-xs border border-[#18231C] p-4 sm:p-6 space-y-5 shadow-md"
    >
      {/* Header + Selector de Plantilla 1 / Plantilla 2 */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <span style={{ color: primaryColor }} className="text-[10px] font-black uppercase tracking-[0.22em] block">
            TABLEROS COMERCIALES · FILTROS CRUZADOS INTERACTIVOS
          </span>
          <h3 className="text-lg font-display font-bold uppercase tracking-wider text-white">
            {template === 'plantilla1'
              ? 'Plantilla 1 · Análisis Comercial General'
              : template === 'plantilla2'
                ? 'Plantilla 2 · Ventas vs No Ventas por Hora'
                : template === 'plantilla3'
                  ? 'Plantilla 3 · Variación %, Comparativas Anuales y Proyecciones'
                  : 'Plantilla 4 · Conversión Real, Ticket Promedio, Cartera & Rotación'}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTemplate('plantilla1')}
            style={
              template === 'plantilla1'
                ? { backgroundColor: primaryColor, color: '#18231C', borderColor: primaryColor }
                : { backgroundColor: cardBg }
            }
            className={`px-3.5 py-2 rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-2 border cursor-pointer transition-colors ${
              template === 'plantilla1'
                ? ''
                : 'text-neutral-300 border-white/15 hover:bg-white/10'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            Plantilla 1: Comercial
          </button>
          <button
            type="button"
            onClick={() => setTemplate('plantilla2')}
            style={
              template === 'plantilla2'
                ? { backgroundColor: primaryColor, color: '#18231C', borderColor: primaryColor }
                : { backgroundColor: cardBg }
            }
            className={`px-3.5 py-2 rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-2 border cursor-pointer transition-colors ${
              template === 'plantilla2'
                ? ''
                : 'text-neutral-300 border-white/15 hover:bg-white/10'
            }`}
          >
            <Clock className="w-4 h-4" />
            Plantilla 2: Ventas vs No Ventas
          </button>
          <button
            type="button"
            onClick={() => setTemplate('plantilla3')}
            style={
              template === 'plantilla3'
                ? { backgroundColor: primaryColor, color: '#18231C', borderColor: primaryColor }
                : { backgroundColor: cardBg }
            }
            className={`px-3.5 py-2 rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-2 border cursor-pointer transition-colors ${
              template === 'plantilla3'
                ? ''
                : 'text-neutral-300 border-white/15 hover:bg-white/10'
            }`}
          >
            <CalendarRange className="w-4 h-4" />
            Comparativas &amp; Variación %
          </button>
          <button
            type="button"
            onClick={() => setTemplate('plantilla4')}
            style={
              template === 'plantilla4'
                ? { backgroundColor: primaryColor, color: '#18231C', borderColor: primaryColor }
                : { backgroundColor: cardBg }
            }
            className={`px-3.5 py-2 rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-2 border cursor-pointer transition-colors ${
              template === 'plantilla4'
                ? ''
                : 'text-neutral-300 border-white/15 hover:bg-white/10'
            }`}
          >
            <Layers className="w-4 h-4" />
            Conversión, Cartera &amp; Rotación
          </button>
        </div>
      </div>

      {/* Filtros + Scorecards Superiores */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        <div className="xl:col-span-6 bg-[#252525] border border-white/10 rounded-xs p-3.5 flex flex-wrap items-center gap-3">
          <Filter className="w-4 h-4 text-[#FDB813] shrink-0" />
          <div className="flex flex-col min-w-[140px]">
            <label className="text-[9px] font-black uppercase tracking-wider text-neutral-400">
              LOCAL
            </label>
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="mt-1 px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-white outline-none"
            >
              <option value="TODOS">Todos los locales</option>
              {localOptions.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col min-w-[165px]">
            <label className="text-[9px] font-black uppercase tracking-wider text-neutral-400">
              Selecciona un período
            </label>
            <select
              value={periodPreset}
              onChange={(e) => setPeriodPreset(e.target.value as PeriodPreset)}
              className="mt-1 px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-white outline-none"
            >
              <option value="all">Todo el historial</option>
              <option value="today">Hoy</option>
              <option value="last7">Últimos 7 días</option>
              <option value="this_month">Este mes</option>
              <option value="prev_month">Mes anterior</option>
              <option value="this_year">Este año</option>
              <option value="custom">Rango personalizado</option>
            </select>
          </div>

          {template === 'plantilla1' && (
            <div className="flex flex-col min-w-[155px]">
              <label className="text-[9px] font-black uppercase tracking-wider text-neutral-400">
                MES / AÑO
              </label>
              <select
                value={mesAnioFilter}
                onChange={(e) => setMesAnioFilter(e.target.value)}
                className="mt-1 px-2.5 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs font-bold text-white outline-none"
              >
                <option value="TODOS">Todos los meses</option>
                {availableMesAnio.map(([ym, label]) => (
                  <option key={ym} value={ym}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {periodPreset === 'custom' && (
            <div className="flex items-center gap-2 pt-3 sm:pt-0">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="px-2 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs text-white"
              />
              <span className="text-xs text-neutral-400">a</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="px-2 py-1.5 bg-[#1B1B1B] border border-white/15 rounded-xs text-xs text-white"
              />
            </div>
          )}
        </div>

        {/* 3 Scorecards */}
        <div className="xl:col-span-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div
            className="bg-[#252525] border border-white/15 rounded-xs p-3.5 flex flex-col justify-center min-w-0"
            title={formatARS(kpis.totalVentas)}
          >
            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-[#FDB813] shrink-0" />
              <span className="truncate">{template === 'plantilla1' ? 'TOTAL VENTAS' : 'TOTAL FACTURADO'}</span>
            </span>
            <span className="text-base sm:text-lg font-black text-white tabular-nums mt-1 break-words leading-tight">
              $ {formatDisplayNumber(kpis.totalVentas, 0)}
            </span>
          </div>

          <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5 flex flex-col justify-center min-w-0">
            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 flex items-center gap-1.5">
              <ShoppingBag className="w-3.5 h-3.5 text-[#FDB813] shrink-0" />
              <span className="truncate">{template === 'plantilla1' ? 'PRENDAS VENDIDAS' : 'TICKETS CERRADOS'}</span>
            </span>
            <span className="text-base sm:text-lg font-black text-white tabular-nums mt-1 break-words leading-tight">
              {template === 'plantilla1'
                ? formatDisplayNumber(kpis.prendasVendidas, 0)
                : formatDisplayNumber(kpis.ticketsCerrados, 0)}
            </span>
          </div>

          <div
            className="bg-[#252525] border border-white/15 rounded-xs p-3.5 flex flex-col justify-center min-w-0"
            title={template === 'plantilla1' ? formatARS(kpis.ticketPromedio) : undefined}
          >
            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-[#FDB813] shrink-0" />
              <span className="truncate">{template === 'plantilla1' ? 'TICKET PROMEDIO' : 'OPORTUNIDADES (NO VENTA)'}</span>
            </span>
            <span className="text-base sm:text-lg font-black text-[#FDB813] tabular-nums mt-1 break-words leading-tight">
              {template === 'plantilla1'
                ? `$ ${formatDisplayNumber(kpis.ticketPromedio, 0)}`
                : formatDisplayNumber(filteredNoVentas.length, 0)}
            </span>
          </div>
        </div>
      </div>

      {/* Barra de Subfiltros Cruzados estilo Data Studio */}
      <div className="bg-[#252525] border border-white/10 rounded-xs px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        {activeSubFilterEntries.length === 0 ? (
          <div className="flex items-center gap-2 text-[11px] text-neutral-400">
            <MousePointerClick className="w-3.5 h-3.5 text-[#FDB813] shrink-0" />
            <span>
              <strong className="text-neutral-200">Modo Data Studio:</strong> Hacé clic sobre cualquier barra, porción de torta, vendedor, producto, medio de pago o mes para filtrar todo el tablero en vivo.
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 w-full justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-[#FDB813] mr-1">
                Subfiltros activos:
              </span>
              {activeSubFilterEntries.map((entry) => (
                <button
                  key={entry.key}
                  type="button"
                  onClick={() =>
                    setSubFilters((prev) => {
                      const next = { ...prev };
                      delete next[entry.key];
                      return next;
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-[#FDB813] text-[#18231C] text-[11px] font-black cursor-pointer hover:brightness-105"
                  title="Clic para quitar este subfiltro"
                >
                  <span className="opacity-75 font-bold">{entry.label}:</span>
                  <span className="truncate max-w-[180px]">{entry.valueText}</span>
                  <X className="w-3 h-3 stroke-[3]" />
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setSubFilters({})}
              className="px-2.5 py-1 rounded-xs bg-white/10 hover:bg-white/20 text-white text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              Limpiar subfiltros
            </button>
          </div>
        )}
      </div>

      {/* ============================================ */}
      {/* CONTENIDO PLANTILLA 1 */}
      {/* ============================================ */}
      {template === 'plantilla1' && (
        <div className="space-y-5">
          {/* Fila 1: Tortas + Ranking Vendedores */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-3">
              <SvgDonutChart
                slices={branchPieSlices}
                title="LOCALES"
                activeLabel={subFilters.local}
                onSelectSlice={(lbl) => toggleSubFilter('local', lbl)}
              />
            </div>
            <div className="lg:col-span-3">
              <SvgDonutChart
                slices={clientTypePieSlices}
                title="LOCAL VS EMPRESAS"
                activeLabel={subFilters.tipoCliente}
                onSelectSlice={(lbl) =>
                  toggleSubFilter('tipoCliente', lbl === 'Empresa' ? 'Empresa' : 'Salón')
                }
              />
            </div>
            <div className="lg:col-span-6 bg-[#252525] border border-white/10 rounded-xs p-4 space-y-2.5 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#FDB813]" />
                  RANKING VENDEDORES
                </h4>
                <span className="text-[10px] text-[#FDB813] font-bold shrink-0">TOTAL ($)</span>
              </div>
              {sellerRanking.length === 0 ? (
                <div className="py-8 text-center text-xs text-neutral-400">Sin vendedores registrados</div>
              ) : (
                <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                  {sellerRanking.map((s) => {
                    const max = Math.max(1, sellerRanking[0].total);
                    const pct = Math.max(2, (Math.max(0, s.total) / max) * 100);
                    const isSelected = subFilters.vendedor === s.name;
                    const isDimmed = Boolean(subFilters.vendedor && !isSelected);
                    return (
                      <button
                        key={s.name}
                        type="button"
                        onClick={() => toggleSubFilter('vendedor', s.name)}
                        className={`w-full text-left space-y-0.5 p-1 rounded-xs cursor-pointer transition-all hover:bg-white/5 ${
                          isSelected ? 'ring-1 ring-[#FDB813] bg-[#FDB813]/10' : ''
                        }`}
                        style={{ opacity: isDimmed ? 0.4 : 1 }}
                        title={`Clic para filtrar tablero por ${s.name} (${formatARS(s.total)})`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold text-neutral-200 truncate min-w-0">{s.name}</span>
                          <span className="font-mono text-[#FDB813] font-bold shrink-0 whitespace-nowrap">
                            {formatARS(s.total)}
                          </span>
                        </div>
                        <div className="w-full h-3.5 bg-[#1B1B1B] rounded-xs overflow-hidden">
                          <div
                            className="h-full bg-[#FDB813] rounded-xs transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Fila 2A: Medios de Pago por Local + Venta por Día (amplios, sin amontonamiento) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Medios de Pago por Local (100% Stacked Columns con scroll si hay muchos locales) */}
            <div className="bg-[#252525] border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
              <h4 className="text-xs font-black uppercase tracking-wider text-white">
                MEDIOS DE PAGO POR LOCAL
              </h4>
              <div className="flex flex-wrap gap-1.5 text-[9.5px] font-bold">
                {PAYMENT_KEYS.map((p) => {
                  const isSel = subFilters.medioPagoKey === p.key;
                  return (
                    <button
                      key={p.key as string}
                      type="button"
                      onClick={() => toggleSubFilter('medioPagoKey', p.key)}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs cursor-pointer transition-colors ${
                        isSel ? 'bg-[#FDB813]/25 text-[#FDB813] ring-1 ring-[#FDB813]' : 'text-neutral-300 hover:bg-white/10'
                      }`}
                      title={`Filtrar ventas que incluyen ${p.label}`}
                    >
                      <span className="w-2.5 h-2.5 rounded-xs inline-block" style={{ backgroundColor: p.color }} />
                      {p.label}
                    </button>
                  );
                })}
              </div>
              {paymentByBranch.length === 0 ? (
                <div className="py-8 text-center text-xs text-neutral-400">Sin datos de medios de pago</div>
              ) : (
                <div className="flex items-end gap-4 pt-2 overflow-x-auto pb-2 min-h-[215px]">
                  {paymentByBranch.map((item) => {
                    const denom = item.totalAbs > 0 ? item.totalAbs : 1;
                    const isLocalSel = subFilters.local === item.branch;
                    return (
                      <div key={item.branch} className="flex-1 min-w-[88px] flex flex-col items-center gap-1.5 h-full justify-end">
                        <div className="w-full max-w-[74px] h-44 bg-[#1B1B1B] border border-white/10 rounded-xs overflow-hidden flex flex-col">
                          {PAYMENT_KEYS.map((p) => {
                            const val = Math.abs(item.sums[p.key as string] || 0);
                            const pct = (val / denom) * 100;
                            if (pct < 0.8) return null;
                            const isPaySel = subFilters.medioPagoKey === p.key;
                            return (
                              <button
                                key={p.key as string}
                                type="button"
                                onClick={() => toggleSubFilter('medioPagoKey', p.key)}
                                style={{
                                  height: `${pct}%`,
                                  backgroundColor: p.color,
                                  opacity: subFilters.medioPagoKey && !isPaySel ? 0.35 : 1,
                                }}
                                className="w-full flex items-center justify-center text-[9.5px] font-black text-[#18231C] overflow-hidden border-b border-black/15 cursor-pointer hover:brightness-105"
                                title={`${p.label}: ${formatARS(item.sums[p.key as string] || 0)} (${pct.toFixed(1)}%) — Clic para filtrar`}
                              >
                                {pct >= 11 ? `${pct.toFixed(0)}%` : ''}
                              </button>
                            );
                          })}
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleSubFilter('local', item.branch)}
                          className={`text-[10px] font-black text-center leading-tight px-1.5 py-0.5 rounded-xs cursor-pointer whitespace-nowrap ${
                            isLocalSel ? 'bg-[#FDB813] text-[#18231C]' : 'text-neutral-200 hover:text-[#FDB813]'
                          }`}
                        >
                          {item.branch}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Venta por Día */}
            <div className="bg-[#252525] border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
              <h4 className="text-xs font-black uppercase tracking-wider text-white">
                VENTA POR DÍA DE LA SEMANA
              </h4>
              {(() => {
                const maxDay = Math.max(1, ...salesByWeekday.map((d) => d.total));
                return (
                  <div className="h-56 flex items-end gap-2 pt-4 overflow-x-auto pb-1">
                    {salesByWeekday.map((d) => {
                      const hPct = Math.max(3, (Math.max(0, d.total) / maxDay) * 100);
                      const isSel = subFilters.dia === d.day;
                      const isDimmed = Boolean(subFilters.dia && !isSel);
                      return (
                        <button
                          key={d.day}
                          type="button"
                          onClick={() => toggleSubFilter('dia', d.day)}
                          className="flex-1 min-w-[60px] flex flex-col items-center gap-1.5 h-full justify-end cursor-pointer group"
                          style={{ opacity: isDimmed ? 0.4 : 1 }}
                          title={`${d.short}: ${formatARS(d.total)} — Clic para filtrar por ${d.short}`}
                        >
                          <span className="text-[9.5px] font-bold text-neutral-300 tabular-nums whitespace-nowrap">
                            {d.total > 0 ? formatARSCompact(d.total) : '-'}
                          </span>
                          <div
                            className={`w-full max-w-[44px] bg-[#1B1B1B] rounded-t-xs h-36 flex items-end overflow-hidden ${
                              isSel ? 'ring-1 ring-white' : ''
                            }`}
                          >
                            <div
                              className="w-full bg-[#FDB813] group-hover:brightness-110 rounded-t-xs transition-all"
                              style={{ height: `${d.total > 0 ? hPct : 0}%` }}
                            />
                          </div>
                          <span
                            className={`text-[10px] font-bold capitalize whitespace-nowrap ${
                              isSel ? 'text-[#FDB813] font-black' : 'text-neutral-300'
                            }`}
                          >
                            {d.short.slice(0, 3)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Fila 2B: Evolución Mensual a ancho completo */}
          <div>{renderMonthlyEvolutionChart()}</div>

          {/* Fila 3: Tabla Cruzada MES/AÑO x LOCAL + Venta Total por Local */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            {/* Crosstab MES / AÑO x LOCAL */}
            <div className="xl:col-span-6 bg-[#252525] border border-white/10 rounded-xs overflow-hidden min-w-0">
              <div className="bg-[#FDB813] text-[#18231C] px-3 py-1.5 text-[10px] font-black uppercase tracking-wider flex justify-between gap-2">
                <span>LOCAL / TOTAL POR MES</span>
                <span>CLIC EN MES PARA FILTRAR</span>
              </div>
              <div className="overflow-x-auto max-h-[300px]">
                <table className="w-full text-xs">
                  <thead className="bg-[#1B1B1B] text-[10px] font-black uppercase text-neutral-300 sticky top-0 z-10">
                    <tr>
                      <th className="py-2 px-3 text-left whitespace-nowrap">MES / AÑO</th>
                      {localOptions.map((loc) => (
                        <th key={loc} className="py-2 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => toggleSubFilter('local', loc)}
                            className={`cursor-pointer hover:text-[#FDB813] ${
                              subFilters.local === loc ? 'text-[#FDB813] underline' : ''
                            }`}
                          >
                            {loc}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {monthlySeries.length === 0 ? (
                      <tr>
                        <td colSpan={localOptions.length + 1} className="py-8 text-center text-neutral-400">
                          Sin meses registrados.
                        </td>
                      </tr>
                    ) : (
                      [...monthlySeries].reverse().map((m) => {
                        const isSel = subFilters.mesYm === m.ym;
                        return (
                          <tr
                            key={m.ym}
                            onClick={() => toggleSubFilter('mesYm', m.ym)}
                            className={`cursor-pointer transition-colors ${
                              isSel ? 'bg-[#FDB813]/20' : 'hover:bg-white/5'
                            }`}
                            title={`Clic para filtrar por ${m.label}`}
                          >
                            <td className="py-2 px-3 font-bold text-white capitalize whitespace-nowrap">{m.label}</td>
                            {localOptions.map((loc) => {
                              const val = m.byBranch[loc] || 0;
                              return (
                                <td key={loc} className="py-2 px-3 text-right font-mono tabular-nums text-neutral-200 whitespace-nowrap">
                                  {val !== 0 ? formatDisplayNumber(val, 2) : '-'}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Venta Total por Local (Stacked Bar por Mes con scroll horizontal automático) */}
            <div className="xl:col-span-6 bg-[#252525] border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-black uppercase tracking-wider text-white">
                  VENTA TOTAL POR LOCAL ({monthlySeries.length} {monthlySeries.length === 1 ? 'mes' : 'meses'})
                </h4>
                <div className="flex flex-wrap gap-2 text-[9.5px] font-bold text-neutral-300">
                  {localOptions.map((loc, idx) => (
                    <button
                      key={loc}
                      type="button"
                      onClick={() => toggleSubFilter('local', loc)}
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs cursor-pointer ${
                        subFilters.local === loc ? 'bg-[#FDB813]/25 text-[#FDB813] ring-1 ring-[#FDB813]' : 'hover:bg-white/10'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-xs inline-block"
                        style={{ backgroundColor: getBranchColor(loc, idx, app.branchColors) }}
                      />
                      {loc}
                    </button>
                  ))}
                </div>
              </div>
              {monthlySeries.length === 0 ? (
                <div className="py-10 text-center text-xs text-neutral-400">Sin datos</div>
              ) : (
                (() => {
                  const maxMonthTotal = Math.max(1, ...monthlySeries.map((m) => Math.max(0, m.total)));
                  return (
                    <div className="h-56 flex items-end gap-2.5 pt-3 overflow-x-auto pb-2">
                      {monthlySeries.map((m) => {
                        const totalH = (Math.max(0, m.total) / maxMonthTotal) * 100;
                        const isSel = subFilters.mesYm === m.ym;
                        return (
                          <button
                            key={m.ym}
                            type="button"
                            onClick={() => toggleSubFilter('mesYm', m.ym)}
                            className="flex-1 min-w-[66px] shrink-0 flex flex-col items-center gap-1.5 h-full justify-end cursor-pointer"
                            title={`${m.label}: ${formatARS(m.total)} — Clic para filtrar mes`}
                          >
                            <span className="text-[9px] text-neutral-300 font-bold tabular-nums whitespace-nowrap">
                              {formatARSCompact(m.total)}
                            </span>
                            <div
                              className={`w-full max-w-[38px] h-36 bg-[#1B1B1B] rounded-t-xs flex flex-col-reverse overflow-hidden ${
                                isSel ? 'ring-1 ring-white' : ''
                              }`}
                            >
                              {localOptions.map((loc, idx) => {
                                const bVal = Math.max(0, m.byBranch[loc] || 0);
                                if (bVal <= 0 || m.total <= 0) return null;
                                const segPct = (bVal / Math.max(1, m.total)) * totalH;
                                return (
                                  <div
                                    key={loc}
                                    style={{
                                      height: `${segPct}%`,
                                      backgroundColor: getBranchColor(loc, idx, app.branchColors),
                                    }}
                                    className="w-full border-t border-black/20"
                                  />
                                );
                              })}
                            </div>
                            <span
                              className={`text-[9.5px] font-bold whitespace-nowrap ${
                                isSel ? 'text-[#FDB813] font-black' : 'text-neutral-300'
                              }`}
                            >
                              {formatMonthShort(m.ym)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })()
              )}
            </div>
          </div>

          {/* Fila 4: Top 10 Cantidad & Top 10 Monto */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#252525] border border-white/10 rounded-xs p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-black uppercase tracking-wider text-white">
                  TOP 10 VENDIDOS POR CANTIDAD
                </h4>
                <span className="text-[10px] font-bold text-[#FDB813]">UNIDADES</span>
              </div>
              {top10ByQty.length === 0 ? (
                <div className="py-8 text-center text-xs text-neutral-400">Sin artículos vendidos</div>
              ) : (
                <div className="space-y-1.5">
                  {top10ByQty.map((item) => {
                    const max = Math.max(1, top10ByQty[0].qty);
                    const pct = Math.max(3, (item.qty / max) * 100);
                    const isSel = subFilters.producto === item.label;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => toggleSubFilter('producto', item.label)}
                        className={`w-full text-left space-y-0.5 p-1 rounded-xs cursor-pointer transition-colors hover:bg-white/5 ${
                          isSel ? 'ring-1 ring-[#FDB813] bg-[#FDB813]/10' : ''
                        }`}
                        title={`Clic para filtrar tablero por ${item.label}`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-neutral-200 font-semibold truncate">{item.label}</span>
                          <span className="font-mono font-black text-[#FDB813] shrink-0">
                            {formatDisplayNumber(item.qty, 0)} u.
                          </span>
                        </div>
                        <div className="w-full h-3 bg-[#1B1B1B] rounded-xs overflow-hidden">
                          <div className="h-full bg-[#FDB813] rounded-xs" style={{ width: `${pct}%` }} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-[#252525] border border-white/10 rounded-xs p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-black uppercase tracking-wider text-white">
                  TOP 10 VENDIDOS POR MONTO
                </h4>
                <span className="text-[10px] font-bold text-[#FDB813]">TOTAL ($)</span>
              </div>
              {top10ByAmount.length === 0 ? (
                <div className="py-8 text-center text-xs text-neutral-400">Sin artículos vendidos</div>
              ) : (
                <div className="space-y-1.5">
                  {top10ByAmount.map((item) => {
                    const max = Math.max(1, top10ByAmount[0].total);
                    const pct = Math.max(3, (item.total / max) * 100);
                    const isSel = subFilters.producto === item.label;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => toggleSubFilter('producto', item.label)}
                        className={`w-full text-left space-y-0.5 p-1 rounded-xs cursor-pointer transition-colors hover:bg-white/5 ${
                          isSel ? 'ring-1 ring-[#FDB813] bg-[#FDB813]/10' : ''
                        }`}
                        title={`Clic para filtrar tablero por ${item.label}`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-neutral-200 font-semibold truncate">{item.label}</span>
                          <span className="font-mono font-black text-[#FDB813] shrink-0">
                            {formatARS(item.total)}
                          </span>
                        </div>
                        <div className="w-full h-3 bg-[#1B1B1B] rounded-xs overflow-hidden">
                          <div className="h-full bg-[#FFE066] rounded-xs" style={{ width: `${pct}%` }} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {plantilla1Charts.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {plantilla1Charts.map((cfg) => (
                <div
                  key={cfg.id}
                  style={{ backgroundColor: cardBg }}
                  className={`border border-white/10 rounded-xs p-4 space-y-2.5 ${
                    cfg.width === 'full' ? 'lg:col-span-2' : ''
                  }`}
                >
                  <div className="border-b border-white/10 pb-2">
                    <h4 className="text-xs font-black uppercase tracking-wider text-white">{cfg.title}</h4>
                    {cfg.subtitle && <p className="text-[11px] text-neutral-400">{cfg.subtitle}</p>}
                  </div>
                  <CustomSalesChartBody
                    cfg={cfg}
                    salesRows={filteredRows}
                    noVentaRows={filteredNoVentas}
                    appearanceConfig={app}
                    onCrossFilter={triggerCustomCrossFilter}
                    staffAccounts={staffAccounts}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ============================================ */}
      {/* CONTENIDO PLANTILLA 2: VENTAS VS NO VENTAS */}
      {/* ============================================ */}
      {template === 'plantilla2' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#252525] border border-white/10 rounded-xs px-4 py-2.5">
            <span className="text-xs font-bold text-neutral-300">
              Comparativa horaria por sucursal (09hs a 20hs) — Hacé clic en un local, hora, razón o sector para filtrar
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setHourlySalesMetric('tickets')}
                className={`px-2.5 py-1 rounded-xs text-[10px] font-black uppercase cursor-pointer ${
                  hourlySalesMetric === 'tickets'
                    ? 'bg-[#FDB813] text-[#18231C]'
                    : 'bg-[#1B1B1B] text-neutral-300 border border-white/10'
                }`}
              >
                Ver Tickets
              </button>
              <button
                type="button"
                onClick={() => setHourlySalesMetric('amount')}
                className={`px-2.5 py-1 rounded-xs text-[10px] font-black uppercase cursor-pointer ${
                  hourlySalesMetric === 'amount'
                    ? 'bg-[#FDB813] text-[#18231C]'
                    : 'bg-[#1B1B1B] text-neutral-300 border border-white/10'
                }`}
              >
                Ver Montos ($)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {renderMultiLineChart(
              'VENTAS',
              hourlySalesMetric === 'tickets'
                ? 'Cantidad de comprobantes cerrados por hora y local'
                : 'Facturación acumulada por hora y local',
              hourlySalesByBranch,
              hourlySalesMetric === 'amount'
            )}

            {renderMultiLineChart(
              'NO VENTAS',
              'Registros de no compra cargados por hora y local',
              hourlyNoVentasByBranch,
              false
            )}
          </div>

          {/* Desglose de Razones y Sectores */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#252525] border border-white/10 rounded-xs p-4 space-y-2.5">
              <h4 className="text-xs font-black uppercase tracking-wider text-white">
                RAZONES DE NO COMPRA ({filteredNoVentas.length})
              </h4>
              {noVentasByReason.length === 0 ? (
                <div className="py-6 text-center text-xs text-neutral-400">
                  Sin registros de No Venta en este período.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {noVentasByReason.map((r) => {
                    const max = Math.max(1, noVentasByReason[0].count);
                    const pctTotal =
                      filteredNoVentas.length > 0 ? (r.count / filteredNoVentas.length) * 100 : 0;
                    const isSel = subFilters.razonNoVenta === r.reason;
                    return (
                      <button
                        key={r.reason}
                        type="button"
                        onClick={() => toggleSubFilter('razonNoVenta', r.reason)}
                        className={`w-full text-left space-y-0.5 p-1 rounded-xs cursor-pointer transition-colors hover:bg-white/5 ${
                          isSel ? 'ring-1 ring-[#FDB813] bg-[#FDB813]/10' : ''
                        }`}
                        title={`Clic para filtrar No Ventas por: ${r.reason}`}
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-neutral-200">{r.reason}</span>
                          <span className="font-mono text-[#FDB813] font-bold">
                            {r.count} ({pctTotal.toFixed(1)}%)
                          </span>
                        </div>
                        <div className="w-full h-3 bg-[#1B1B1B] rounded-xs overflow-hidden">
                          <div
                            className="h-full bg-[#FDB813] rounded-xs"
                            style={{ width: `${Math.max(4, (r.count / max) * 100)}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-[#252525] border border-white/10 rounded-xs p-4 space-y-2.5">
              <h4 className="text-xs font-black uppercase tracking-wider text-white">
                SECTORES CON MAYOR NO VENTA
              </h4>
              {noVentasBySector.length === 0 ? (
                <div className="py-6 text-center text-xs text-neutral-400">
                  Sin sectores registrados en este período.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {noVentasBySector.map((s) => {
                    const max = Math.max(1, noVentasBySector[0].count);
                    const pctTotal =
                      filteredNoVentas.length > 0 ? (s.count / filteredNoVentas.length) * 100 : 0;
                    const isSel = subFilters.sectorNoVenta === s.sector;
                    return (
                      <button
                        key={s.sector}
                        type="button"
                        onClick={() => toggleSubFilter('sectorNoVenta', s.sector)}
                        className={`w-full text-left space-y-0.5 p-1 rounded-xs cursor-pointer transition-colors hover:bg-white/5 ${
                          isSel ? 'ring-1 ring-[#FFE066] bg-[#FFE066]/10' : ''
                        }`}
                        title={`Clic para filtrar No Ventas por sector: ${s.sector}`}
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-neutral-200">{s.sector}</span>
                          <span className="font-mono text-[#FFE066] font-bold">
                            {s.count} ({pctTotal.toFixed(1)}%)
                          </span>
                        </div>
                        <div className="w-full h-3 bg-[#1B1B1B] rounded-xs overflow-hidden">
                          <div
                            className="h-full bg-[#FFE066] rounded-xs"
                            style={{ width: `${Math.max(4, (s.count / max) * 100)}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {plantilla2Charts.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {plantilla2Charts.map((cfg) => (
                <div
                  key={cfg.id}
                  style={{ backgroundColor: cardBg }}
                  className={`border border-white/10 rounded-xs p-4 space-y-2.5 ${
                    cfg.width === 'full' ? 'lg:col-span-2' : ''
                  }`}
                >
                  <div className="border-b border-white/10 pb-2">
                    <h4 className="text-xs font-black uppercase tracking-wider text-white">{cfg.title}</h4>
                    {cfg.subtitle && <p className="text-[11px] text-neutral-400">{cfg.subtitle}</p>}
                  </div>
                  <CustomSalesChartBody
                    cfg={cfg}
                    salesRows={filteredRows}
                    noVentaRows={filteredNoVentas}
                    appearanceConfig={app}
                    onCrossFilter={triggerCustomCrossFilter}
                    staffAccounts={staffAccounts}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ============================================ */}
      {/* CONTENIDO PLANTILLA 3: VARIACIÓN %, COMPARATIVAS & GRÁFICOS */}
      {/* ============================================ */}
      {template === 'plantilla3' && (
        <SalesPlantilla3Tab
          allRows={allRows}
          filteredRows={filteredRows}
          noVentas={noVentas}
          filteredNoVentas={filteredNoVentas}
          localOptions={localOptions}
          branchFilter={branchFilter}
          subFilters={subFilters}
          onToggleSubFilter={toggleSubFilter}
          appearanceConfig={app}
          customCharts={plantilla3Charts}
          staffAccounts={staffAccounts}
        />
      )}

      {/* ============================================ */}
      {/* CONTENIDO PLANTILLA 4: CONVERSIÓN, CARTERA & ROTACIÓN */}
      {/* ============================================ */}
      {template === 'plantilla4' && (
        <SalesPlantilla4Tab
          allRows={allRows}
          filteredRows={filteredRows}
          filteredNoVentas={filteredNoVentas}
          cuentaCorriente={cuentaCorriente}
          historialCobros={historialCobros}
          liqProfiles={liqProfiles}
          priceListItems={priceListItems}
          syncPriceColumn={syncPriceColumn}
          branchNames={localOptions}
          selectedGlobalBranch={branchFilter}
          appearanceConfig={app}
          staffAccounts={staffAccounts}
        />
      )}
    </div>
  );
};
