import React, { useEffect, useMemo, useState } from 'react';
import { PriceListItem, PriceSectorKey, PricingModuleConfig } from '../../types';
import {
  subscribeToPriceListItems,
  subscribeToPricingModuleConfig,
} from '../../services/pricingFirebase';
import {
  computeGrossMarginPct,
  computeMarkupPct,
  DEFAULT_PRICING_MODULE_CONFIG,
  DEFAULT_SECTOR_RULES,
  formatArs,
  getOrderedPriceSectors,
} from '../../utils/pricingEngine';
import { AlertTriangle, BarChart2, Search, X } from 'lucide-react';

interface CostsMarginAnalysisTabProps {
  cardBg?: string;
  cardBorder?: string;
}

export const CostsMarginAnalysisTab: React.FC<CostsMarginAnalysisTabProps> = ({
  cardBg = '#FFFFFF',
  cardBorder = '#DCD4C9',
}) => {
  const [priceItems, setPriceItems] = useState<PriceListItem[]>([]);
  const [config, setConfig] = useState<PricingModuleConfig>(DEFAULT_PRICING_MODULE_CONFIG);

  const [searchQuery, setSearchQuery] = useState('');
  const [sectorFilter, setSectorFilter] = useState<'TODOS' | PriceSectorKey>('TODOS');
  const [supplierFilter, setSupplierFilter] = useState<string>('TODOS');
  const [onlyLowMargin, setOnlyLowMargin] = useState(false);
  const [includeHiddenItems, setIncludeHiddenItems] = useState(false);

  useEffect(() => {
    const unsubItems = subscribeToPriceListItems(setPriceItems);
    const unsubCfg = subscribeToPricingModuleConfig(setConfig);
    return () => {
      unsubItems();
      unsubCfg();
    };
  }, []);

  const scopedItems = useMemo(
    () =>
      priceItems.filter(
        (i) => Number(i.costo || 0) > 0 && (includeHiddenItems || !i.hidden)
      ),
    [priceItems, includeHiddenItems]
  );

  const supplierOptions = useMemo(() => {
    const set = new Set<string>();
    scopedItems.forEach((i) => {
      if (i.supplierName) set.add(i.supplierName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [scopedItems]);

  const analytics = useMemo(() => {
    const bySector: Record<
      string,
      {
        sector: PriceSectorKey;
        label: string;
        count: number;
        avgLista: number;
        avgEmp: number;
        lowCount: number;
      }
    > = {};

    const bySupplier: Record<
      string,
      {
        name: string;
        count: number;
        avgLista: number;
        avgEmp: number;
        lowCount: number;
      }
    > = {};

    let sumLista = 0;
    let sumEmp = 0;
    let lowMarginCount = 0;

    scopedItems.forEach((it) => {
      const rule = config.sectorRules?.[it.sector] || DEFAULT_SECTOR_RULES[it.sector];
      const mLista = computeGrossMarginPct(it.costo, it.lista);
      const mEmp = computeGrossMarginPct(it.costo, it.empSinIva);
      sumLista += mLista;
      sumEmp += mEmp;
      if (mEmp < 20) lowMarginCount += 1;

      if (!bySector[it.sector]) {
        bySector[it.sector] = {
          sector: it.sector,
          label: rule?.shortLabel || it.sector,
          count: 0,
          avgLista: 0,
          avgEmp: 0,
          lowCount: 0,
        };
      }
      bySector[it.sector].count += 1;
      bySector[it.sector].avgLista += mLista;
      bySector[it.sector].avgEmp += mEmp;
      if (mEmp < 20) bySector[it.sector].lowCount += 1;

      const supName = (it.supplierName || 'Sin Proveedor').trim() || 'Sin Proveedor';
      if (!bySupplier[supName]) {
        bySupplier[supName] = {
          name: supName,
          count: 0,
          avgLista: 0,
          avgEmp: 0,
          lowCount: 0,
        };
      }
      bySupplier[supName].count += 1;
      bySupplier[supName].avgLista += mLista;
      bySupplier[supName].avgEmp += mEmp;
      if (mEmp < 20) bySupplier[supName].lowCount += 1;
    });

    const sectorSummary = Object.values(bySector)
      .map((s) => ({
        ...s,
        avgLista: Number((s.avgLista / s.count).toFixed(1)),
        avgEmp: Number((s.avgEmp / s.count).toFixed(1)),
      }))
      .sort((a, b) => a.avgEmp - b.avgEmp);

    const supplierSummary = Object.values(bySupplier)
      .map((s) => ({
        ...s,
        avgLista: Number((s.avgLista / s.count).toFixed(1)),
        avgEmp: Number((s.avgEmp / s.count).toFixed(1)),
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    return {
      totalWithCost: scopedItems.length,
      globalAvgLista: scopedItems.length > 0 ? Number((sumLista / scopedItems.length).toFixed(1)) : 0,
      globalAvgEmp: scopedItems.length > 0 ? Number((sumEmp / scopedItems.length).toFixed(1)) : 0,
      lowMarginCount,
      sectorSummary,
      supplierSummary,
    };
  }, [scopedItems, config.sectorRules]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedItems
      .filter((it) => {
        if (sectorFilter !== 'TODOS' && it.sector !== sectorFilter) return false;
        if (supplierFilter !== 'TODOS' && (it.supplierName || 'Sin Proveedor') !== supplierFilter) {
          return false;
        }
        if (onlyLowMargin && computeGrossMarginPct(it.costo, it.empSinIva) >= 20) return false;
        if (
          q &&
          !(it.code || '').toLowerCase().includes(q) &&
          !(it.name || '').toLowerCase().includes(q) &&
          !(it.supplierName || '').toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          computeGrossMarginPct(a.costo, a.empSinIva) -
          computeGrossMarginPct(b.costo, b.empSinIva)
      );
  }, [scopedItems, sectorFilter, supplierFilter, onlyLowMargin, searchQuery]);

  const hasActiveFilters =
    sectorFilter !== 'TODOS' ||
    supplierFilter !== 'TODOS' ||
    onlyLowMargin ||
    searchQuery.trim() !== '';

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* Header */}
      <div
        style={{ backgroundColor: cardBg, borderColor: cardBorder }}
        className="border rounded-xs p-4 flex flex-wrap items-center justify-between gap-3"
      >
        <div>
          <h3 className="text-xs font-black uppercase tracking-wider text-[#18231C] flex items-center gap-2">
            <BarChart2 className="w-4 h-4 text-[#B9522F]" />
            Análisis de Costos, Márgenes Brutos & Rentabilidad por Rubro / Proveedor
          </h3>
          <p className="text-[11px] text-[#6F6860] mt-0.5">
            Sincronizado en vivo con las Listas de Precios del Panel de Control. Detectá artículos con margen menor al 20% y compará rentabilidad por rubro o proveedor.
          </p>
        </div>
        <label className="flex items-center gap-1.5 text-xs font-semibold text-[#4A453F] cursor-pointer">
          <input
            type="checkbox"
            checked={includeHiddenItems}
            onChange={(e) => setIncludeHiddenItems(e.target.checked)}
            className="accent-[#18231C]"
          />
          Incluir artículos ocultos en lista
        </label>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div
          style={{ backgroundColor: cardBg, borderColor: cardBorder }}
          className="border rounded-xs p-4 space-y-1"
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] block">
            Artículos con Costo Cargado
          </span>
          <span className="text-2xl font-mono font-black tabular-nums text-[#18231C] block">
            {analytics.totalWithCost}
          </span>
        </div>

        <div
          style={{ backgroundColor: cardBg, borderColor: cardBorder }}
          className="border rounded-xs p-4 space-y-1"
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] block">
            Margen Bruto Promedio (Lista)
          </span>
          <span className="text-2xl font-mono font-black tabular-nums text-emerald-700 block">
            {analytics.globalAvgLista}%
          </span>
        </div>

        <div
          style={{ backgroundColor: cardBg, borderColor: cardBorder }}
          className="border rounded-xs p-4 space-y-1"
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] block">
            Margen Promedio Emp. s/IVA
          </span>
          <span className="text-2xl font-mono font-black tabular-nums text-[#18231C] block">
            {analytics.globalAvgEmp}%
          </span>
        </div>

        <button
          type="button"
          onClick={() => setOnlyLowMargin((prev) => !prev)}
          style={{ backgroundColor: cardBg, borderColor: onlyLowMargin ? '#B9522F' : cardBorder }}
          className="border rounded-xs p-4 space-y-1 text-left cursor-pointer hover:bg-rose-50/30 transition-colors"
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] block">
            Alertas Margen &lt; 20% (Emp.)
          </span>
          <span
            className={`text-2xl font-mono font-black tabular-nums block ${
              analytics.lowMarginCount > 0 ? 'text-rose-700' : 'text-emerald-700'
            }`}
          >
            {analytics.lowMarginCount}
          </span>
          <span className="text-[10px] text-[#6F6860] block">
            {onlyLowMargin ? 'Filtro activo · clic para ver todos' : 'Clic para filtrar alertas'}
          </span>
        </button>
      </div>

      {/* Rentabilidad por Rubro (clickable cross-filter) */}
      {analytics.sectorSummary.length > 0 && (
        <div
          style={{ backgroundColor: cardBg, borderColor: cardBorder }}
          className="border rounded-xs p-4 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-black uppercase tracking-wider text-[#18231C]">
              Rentabilidad Promedio por Rubro (clic para filtrar)
            </h4>
            {sectorFilter !== 'TODOS' && (
              <button
                type="button"
                onClick={() => setSectorFilter('TODOS')}
                className="text-[11px] font-bold text-[#B9522F] hover:underline cursor-pointer"
              >
                Ver todos los rubros
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {analytics.sectorSummary.map((sec) => {
              const isSelected = sectorFilter === sec.sector;
              return (
                <button
                  key={sec.sector}
                  type="button"
                  onClick={() => setSectorFilter(isSelected ? 'TODOS' : sec.sector)}
                  className={`p-2.5 rounded-xs border text-left cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[#18231C] text-white border-[#18231C]'
                      : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:bg-neutral-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-black truncate">{sec.label}</span>
                    <span
                      className={`text-[10px] font-mono tabular-nums ${
                        isSelected ? 'text-[#FDB813]' : 'text-[#6F6860]'
                      }`}
                    >
                      {sec.count}u
                    </span>
                  </div>
                  <div className="mt-1.5 text-[11px] font-mono tabular-nums space-y-0.5">
                    <div className="flex justify-between">
                      <span className={isSelected ? 'text-[#DCD4C9]' : 'text-[#6F6860]'}>Lista:</span>
                      <span className={`font-bold ${isSelected ? 'text-emerald-300' : 'text-emerald-700'}`}>
                        {sec.avgLista}%
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className={isSelected ? 'text-[#DCD4C9]' : 'text-[#6F6860]'}>Emp.:</span>
                      <span className="font-bold">{sec.avgEmp}%</span>
                    </div>
                    {sec.lowCount > 0 && (
                      <div className={`text-[10px] font-bold ${isSelected ? 'text-rose-300' : 'text-rose-700'}`}>
                        {sec.lowCount} alerta(s) &lt;20%
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Rentabilidad por Proveedor (clickable cross-filter) */}
      {analytics.supplierSummary.length > 0 && (
        <div
          style={{ backgroundColor: cardBg, borderColor: cardBorder }}
          className="border rounded-xs p-4 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-black uppercase tracking-wider text-[#18231C]">
              Rentabilidad por Proveedor Principal (clic para filtrar)
            </h4>
            {supplierFilter !== 'TODOS' && (
              <button
                type="button"
                onClick={() => setSupplierFilter('TODOS')}
                className="text-[11px] font-bold text-[#B9522F] hover:underline cursor-pointer"
              >
                Ver todos los proveedores
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {analytics.supplierSummary.map((sup) => {
              const isSelected = supplierFilter === sup.name;
              return (
                <button
                  key={sup.name}
                  type="button"
                  onClick={() => setSupplierFilter(isSelected ? 'TODOS' : sup.name)}
                  className={`p-2.5 rounded-xs border text-left cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[#18231C] text-white border-[#18231C]'
                      : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:bg-neutral-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-black truncate">{sup.name}</span>
                    <span
                      className={`text-[10px] font-mono tabular-nums ${
                        isSelected ? 'text-[#FDB813]' : 'text-[#6F6860]'
                      }`}
                    >
                      {sup.count} art.
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className={isSelected ? 'text-emerald-300 font-bold' : 'text-emerald-700 font-bold'}>
                      Lista {sup.avgLista}%
                    </span>
                    <span className="font-semibold">Emp. {sup.avgEmp}%</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Tabla Detallada */}
      <div
        style={{ backgroundColor: cardBg, borderColor: cardBorder }}
        className="border rounded-xs p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative min-w-[220px] flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#6F6860] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar código, artículo o proveedor..."
                className="w-full pl-8 pr-3 py-1.5 border border-[#DCD4C9] rounded-xs text-xs bg-white text-[#18231C]"
              />
            </div>

            <select
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value as any)}
              className="px-2.5 py-1.5 border border-[#DCD4C9] rounded-xs text-xs font-bold bg-white text-[#18231C]"
            >
              <option value="TODOS">Todos los rubros</option>
              {getOrderedPriceSectors(config).map((s) => {
                const r = config.sectorRules?.[s] || DEFAULT_SECTOR_RULES[s];
                return (
                  <option key={s} value={s}>
                    {r?.label || s}
                  </option>
                );
              })}
            </select>

            <select
              value={supplierFilter}
              onChange={(e) => setSupplierFilter(e.target.value)}
              className="px-2.5 py-1.5 border border-[#DCD4C9] rounded-xs text-xs font-bold bg-white text-[#18231C]"
            >
              <option value="TODOS">Todos los proveedores</option>
              {supplierOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <label className="flex items-center gap-1.5 text-xs font-bold text-[#18231C] cursor-pointer">
              <input
                type="checkbox"
                checked={onlyLowMargin}
                onChange={(e) => setOnlyLowMargin(e.target.checked)}
                className="accent-[#B9522F]"
              />
              Solo margen Emp. &lt; 20%
            </label>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSectorFilter('TODOS');
                  setSupplierFilter('TODOS');
                  setOnlyLowMargin(false);
                }}
                className="px-2.5 py-1.5 rounded-xs border border-[#DCD4C9] bg-[#FAF8F5] text-[11px] font-bold text-[#6F6860] hover:text-[#18231C] flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3 h-3" />
                Limpiar filtros
              </button>
            )}
          </div>

          <span className="text-[11px] font-mono text-[#6F6860] tabular-nums">
            {filteredRows.length} artículo(s)
          </span>
        </div>

        <div className="overflow-x-auto border border-[#DCD4C9] rounded-xs max-h-[540px] overflow-y-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[#18231C] text-[#F5F2EC] sticky top-0">
              <tr>
                <th className="text-left p-2.5 text-[10px] font-black uppercase">Código / Artículo</th>
                <th className="text-left p-2.5 text-[10px] font-black uppercase">Rubro</th>
                <th className="text-left p-2.5 text-[10px] font-black uppercase">Proveedor</th>
                <th className="text-right p-2.5 text-[10px] font-black uppercase">Costo</th>
                <th className="text-right p-2.5 text-[10px] font-black uppercase">Emp. s/IVA</th>
                <th className="text-right p-2.5 text-[10px] font-black uppercase">Mg. Emp.</th>
                <th className="text-right p-2.5 text-[10px] font-black uppercase">Público</th>
                <th className="text-right p-2.5 text-[10px] font-black uppercase">Lista</th>
                <th className="text-right p-2.5 text-[10px] font-black uppercase">Mg. Lista</th>
                <th className="text-right p-2.5 text-[10px] font-black uppercase">Markup Lista</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCD4C9]/60">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="p-8 text-center text-xs text-[#6F6860]">
                    No hay artículos con costo cargado para este filtro. Cargá costos desde Panel de Control → Precios & Descuentos.
                  </td>
                </tr>
              ) : (
                filteredRows.slice(0, 400).map((it) => {
                  const mgEmp = computeGrossMarginPct(it.costo, it.empSinIva);
                  const mgLista = computeGrossMarginPct(it.costo, it.lista);
                  const mkLista = computeMarkupPct(it.costo, it.lista);
                  const isLow = mgEmp < 20;
                  const secLabel =
                    config.sectorRules?.[it.sector]?.shortLabel ||
                    DEFAULT_SECTOR_RULES[it.sector]?.shortLabel ||
                    it.sector;
                  return (
                    <tr key={it.id} className={isLow ? 'bg-rose-50/50' : 'hover:bg-[#FAF8F5]'}>
                      <td className="p-2">
                        <span className="font-mono font-bold text-[#18231C]">{it.code}</span>
                        <span className="block text-[11px] text-[#6F6860] line-clamp-1">{it.name}</span>
                      </td>
                      <td className="p-2 text-[11px] font-semibold text-[#6F6860] whitespace-nowrap">
                        {secLabel}
                      </td>
                      <td className="p-2 text-[11px] text-[#6F6860] whitespace-nowrap">
                        {it.supplierName || '—'}
                      </td>
                      <td className="p-2 text-right font-mono tabular-nums font-bold text-[#18231C]">
                        {formatArs(it.costo)}
                      </td>
                      <td className="p-2 text-right font-mono tabular-nums">{formatArs(it.empSinIva)}</td>
                      <td className="p-2 text-right font-mono tabular-nums">
                        <span
                          className={`px-1.5 py-0.5 rounded-xs text-[10px] font-bold border inline-flex items-center gap-1 ${
                            isLow
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          }`}
                        >
                          {isLow && <AlertTriangle className="w-3 h-3" />}
                          {mgEmp}%
                        </span>
                      </td>
                      <td className="p-2 text-right font-mono tabular-nums">{formatArs(it.publico)}</td>
                      <td className="p-2 text-right font-mono tabular-nums font-black text-[#18231C]">
                        {formatArs(it.lista)}
                      </td>
                      <td className="p-2 text-right font-mono tabular-nums font-bold text-emerald-700">
                        {mgLista}%
                      </td>
                      <td className="p-2 text-right font-mono tabular-nums text-[#6F6860]">+{mkLista}%</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
