import React, { useEffect, useState } from 'react';
import { ProductMetric, SalesModuleAppearanceConfig } from '../../types';
import { FunnelMetrics, getLocalFunnelMetrics } from '../../utils/analytics';
import { DEFAULT_SALES_APPEARANCE_CONFIG } from '../../utils/salesHelpers';
import {
  Download,
  Eye,
  MessageSquare,
  MousePointerClick,
  RotateCcw,
  Search,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';

interface SearchMetric {
  term: string;
  count: number;
  lastSearched: string;
}

interface CatalogDarkDashboardTabProps {
  appearanceConfig?: SalesModuleAppearanceConfig;
}

export const CatalogDarkDashboardTab: React.FC<CatalogDarkDashboardTabProps> = ({
  appearanceConfig,
}) => {
  const app = appearanceConfig || DEFAULT_SALES_APPEARANCE_CONFIG;
  const dashboardBg = app.dashboardBgColor || '#1B1B1B';
  const cardBg = app.cardBgColor || '#121212';
  const primaryColor = app.primaryColor || '#FDB813';

  const [searchMetrics, setSearchMetrics] = useState<SearchMetric[]>([]);
  const [productMetrics, setProductMetrics] = useState<ProductMetric[]>([]);
  const [funnel, setFunnel] = useState<FunnelMetrics>({
    productClicks: 0,
    cartAdditions: 0,
    whatsappQuotes: 0,
    lastUpdated: new Date().toISOString(),
  });

  const loadMetrics = () => {
    if (typeof window === 'undefined') return;
    setFunnel(getLocalFunnelMetrics());
    try {
      const rawSearch = localStorage.getItem('pampero_search_analytics');
      if (rawSearch) {
        const parsed = JSON.parse(rawSearch);
        const list: SearchMetric[] = Object.entries(parsed).map(([term, data]: [string, any]) => ({
          term,
          count: typeof data === 'number' ? data : data.count || 1,
          lastSearched: typeof data === 'object' && data.lastSearched ? data.lastSearched : new Date().toISOString(),
        }));
        list.sort((a, b) => b.count - a.count);
        setSearchMetrics(list);
      } else {
        setSearchMetrics([]);
      }

      const rawProduct = localStorage.getItem('pampero_product_metrics');
      if (rawProduct) {
        const parsed = JSON.parse(rawProduct);
        const list: ProductMetric[] = Object.values(parsed);
        list.sort((a, b) => b.clickCount - a.clickCount);
        setProductMetrics(list);
      } else {
        setProductMetrics([]);
      }
    } catch {
      setSearchMetrics([]);
      setProductMetrics([]);
    }
  };

  useEffect(() => {
    loadMetrics();
  }, []);

  const totalSearches = searchMetrics.reduce((acc, s) => acc + s.count, 0);
  const totalClicks = productMetrics.reduce((acc, p) => acc + p.clickCount, 0);
  const convToCart = funnel.productClicks > 0 ? (funnel.cartAdditions / funnel.productClicks) * 100 : 0;
  const convToWa = funnel.productClicks > 0 ? (funnel.whatsappQuotes / funnel.productClicks) * 100 : 0;

  const handleExportCSV = () => {
    let csv = 'Tipo,Identificador,Nombre,Cantidad,Fecha\n';
    searchMetrics.forEach((s) => {
      csv += `Busqueda,"${s.term}","-",${s.count},"${s.lastSearched}"\n`;
    });
    productMetrics.forEach((p) => {
      csv += `ClicArticulo,"${p.productCode}","${p.productName}",${p.clickCount},"${p.lastInteracted}"\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `pampero_catalogo_metricas_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleClear = () => {
    localStorage.removeItem('pampero_search_analytics');
    localStorage.removeItem('pampero_product_metrics');
    localStorage.removeItem('pampero_funnel_analytics');
    loadMetrics();
  };

  return (
    <div
      style={{ backgroundColor: dashboardBg }}
      className="dark-chart-surface text-[#F5F2EC] rounded-xs border border-[#18231C] p-4 sm:p-6 space-y-5 shadow-md"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <span style={{ color: primaryColor }} className="text-[10px] font-black uppercase tracking-[0.22em] block">
            ANALÍTICAS TIENDA &amp; CATÁLOGO WEB
          </span>
          <h3 className="text-lg font-display font-bold uppercase tracking-wider text-white">
            Embudo de Consultas, Productos Más Vistos &amp; Búsquedas
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCSV}
            className="px-3 py-1.5 bg-[#252525] hover:bg-white/10 border border-white/15 text-xs font-bold uppercase tracking-wider text-white rounded-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#FDB813]" />
            Exportar CSV
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="px-3 py-1.5 bg-[#252525] hover:bg-rose-950/60 border border-white/15 text-xs font-bold uppercase tracking-wider text-neutral-300 hover:text-rose-300 rounded-xs flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reiniciar
          </button>
        </div>
      </div>

      {/* 4 Scorecards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5">
          <div className="flex items-center justify-between text-[10px] font-black uppercase text-neutral-400">
            <span>Vistas de Productos</span>
            <Eye className="w-3.5 h-3.5 text-[#FDB813]" />
          </div>
          <p className="text-lg font-black text-white font-mono tabular-nums mt-1">{funnel.productClicks}</p>
          <p className="text-[11px] text-neutral-400 mt-0.5">{totalClicks} interacciones detalladas</p>
        </div>
        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5">
          <div className="flex items-center justify-between text-[10px] font-black uppercase text-neutral-400">
            <span>Agregados al Carrito</span>
            <ShoppingBag className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <p className="text-lg font-black text-sky-400 font-mono tabular-nums mt-1">{funnel.cartAdditions}</p>
          <p className="text-[11px] text-neutral-400 mt-0.5">Conversión: {convToCart.toFixed(1)}%</p>
        </div>
        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5">
          <div className="flex items-center justify-between text-[10px] font-black uppercase text-neutral-400">
            <span>Consultas WhatsApp</span>
            <MessageSquare className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <p className="text-lg font-black text-emerald-400 font-mono tabular-nums mt-1">{funnel.whatsappQuotes}</p>
          <p className="text-[11px] text-neutral-400 mt-0.5">Conversión: {convToWa.toFixed(1)}%</p>
        </div>
        <div className="bg-[#252525] border border-white/15 rounded-xs p-3.5">
          <div className="flex items-center justify-between text-[10px] font-black uppercase text-neutral-400">
            <span>Búsquedas Realizadas</span>
            <Search className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <p className="text-lg font-black text-[#FDB813] font-mono tabular-nums mt-1">{totalSearches}</p>
          <p className="text-[11px] text-neutral-400 mt-0.5">{searchMetrics.length} términos únicos</p>
        </div>
      </div>

      {/* Embudo visual + Top Productos & Búsquedas */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div style={{ backgroundColor: cardBg }} className="xl:col-span-6 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <h4 className="text-xs font-black uppercase tracking-wider text-white border-b border-white/10 pb-2 flex items-center gap-1.5">
            <MousePointerClick className="w-4 h-4 text-[#FDB813]" />
            Top Productos Más Consultados
          </h4>
          {productMetrics.length === 0 ? (
            <p className="text-xs text-neutral-500 py-8 text-center">Sin clics registrados en el catálogo aún.</p>
          ) : (
            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {productMetrics.slice(0, 12).map((p) => {
                const maxC = Math.max(1, productMetrics[0].clickCount);
                return (
                  <div key={p.productCode} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-neutral-200 truncate">
                        <span className="font-mono text-neutral-500 mr-1.5">{p.productCode}</span>
                        {p.productName}
                      </span>
                      <span className="font-mono text-[11px] font-bold text-[#FDB813] tabular-nums shrink-0">
                        {p.clickCount} clics
                      </span>
                    </div>
                    <div className="w-full h-2 bg-[#1B1B1B] rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-[#FDB813]"
                        style={{ width: `${Math.max(5, (p.clickCount / maxC) * 100)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div style={{ backgroundColor: cardBg }} className="xl:col-span-6 border border-white/10 rounded-xs p-4 space-y-3 min-w-0">
          <h4 className="text-xs font-black uppercase tracking-wider text-white border-b border-white/10 pb-2 flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-sky-400" />
            Términos Más Buscados por Clientes
          </h4>
          {searchMetrics.length === 0 ? (
            <p className="text-xs text-neutral-500 py-8 text-center">Sin búsquedas registradas todavía.</p>
          ) : (
            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {searchMetrics.slice(0, 12).map((s) => {
                const maxC = Math.max(1, searchMetrics[0].count);
                return (
                  <div key={s.term} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-neutral-200 truncate">"{s.term}"</span>
                      <span className="font-mono text-[11px] font-bold text-sky-400 tabular-nums shrink-0">
                        {s.count} búsquedas
                      </span>
                    </div>
                    <div className="w-full h-2 bg-[#1B1B1B] rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-sky-400"
                        style={{ width: `${Math.max(5, (s.count / maxC) * 100)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
