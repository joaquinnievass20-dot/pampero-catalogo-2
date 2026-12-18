import React, { useMemo, useState } from 'react';
import {
  DirectCostAllocation,
  DirectCostAllocationScope,
  DirectCostProductAllocation,
  ExpenseCostNature,
  PriceListItem,
  PriceSectorKey,
  PricingModuleConfig,
} from '../../types';
import {
  computeDirectAllocationMath,
  normalizeMatchText,
} from '../../utils/directCostingEngine';
import {
  DEFAULT_PRICING_MODULE_CONFIG,
  DEFAULT_SECTOR_RULES,
  getOrderedPriceSectors,
} from '../../utils/pricingEngine';
import {
  Layers,
  Package,
  Plus,
  Search,
  Trash2,
  Truck,
  Building2,
  Tag,
} from 'lucide-react';
import { SupplierDirectorySelector } from '../shared/SupplierDirectorySelector';

export interface DirectAllocationDraftState {
  costNature: ExpenseCostNature;
  scope: DirectCostAllocationScope;
  transportOrConcept: string;
  supplierName: string;
  sector: PriceSectorKey;
  products: DirectCostProductAllocation[];
  totalUnits: string;
  excludeVat21: boolean;
}

export const createEmptyDirectAllocationDraft = (
  defaultNature: ExpenseCostNature = 'indirecto'
): DirectAllocationDraftState => ({
  costNature: defaultNature,
  scope: 'supplier',
  transportOrConcept: '',
  supplierName: '',
  sector: 'PAMPERO',
  products: [],
  totalUnits: '',
  excludeVat21: false,
});

export const draftFromDirectAllocation = (
  costNature?: ExpenseCostNature,
  alloc?: DirectCostAllocation
): DirectAllocationDraftState => {
  const effectiveNature: ExpenseCostNature =
    costNature === 'directo' || (alloc && Number(alloc.totalUnits) > 0)
      ? 'directo'
      : 'indirecto';

  if (!alloc) {
    return createEmptyDirectAllocationDraft(effectiveNature);
  }

  return {
    costNature: effectiveNature,
    scope: alloc.scope || 'supplier',
    transportOrConcept: alloc.transportOrConcept || '',
    supplierName: alloc.supplierName || '',
    sector: alloc.sector || 'PAMPERO',
    products: Array.isArray(alloc.products) ? alloc.products.map((p) => ({ ...p })) : [],
    totalUnits: alloc.totalUnits > 0 ? String(alloc.totalUnits) : '',
    excludeVat21: Boolean(alloc.excludeVat21),
  };
};

interface DirectCostAllocationPanelProps {
  draft: DirectAllocationDraftState;
  onChange: (next: DirectAllocationDraftState) => void;
  amount: number;
  priceItems: PriceListItem[];
  pricingConfig?: PricingModuleConfig;
  extraSuppliers?: string[];
  compact?: boolean;
  idPrefix?: string;
}

const formatArsPrecise = (val: number): string => {
  const num = Number(val || 0);
  const hasDecimals = Math.abs(num - Math.round(num)) > 0.001;
  return `$ ${num.toLocaleString('es-AR', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  })}`;
};

export const DirectCostAllocationPanel: React.FC<DirectCostAllocationPanelProps> = ({
  draft,
  onChange,
  amount,
  priceItems,
  pricingConfig = DEFAULT_PRICING_MODULE_CONFIG,
  extraSuppliers = [],
  compact = false,
  idPrefix = 'direct-alloc',
}) => {
  const [productSearch, setProductSearch] = useState('');

  const activePriceItems = useMemo(
    () => priceItems.filter((item) => !item.hidden),
    [priceItems]
  );

  // Suppliers present in PriceListItem (with article count) + extra directory suppliers
  const supplierOptions = useMemo(() => {
    const countMap = new Map<string, { name: string; count: number }>();
    activePriceItems.forEach((item) => {
      const sup = (item.supplierName || '').trim();
      if (!sup) return;
      const key = normalizeMatchText(sup);
      const existing = countMap.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        countMap.set(key, { name: sup, count: 1 });
      }
    });
    extraSuppliers.forEach((supRaw) => {
      const sup = (supRaw || '').trim();
      if (!sup) return;
      const key = normalizeMatchText(sup);
      if (!countMap.has(key)) {
        countMap.set(key, { name: sup, count: 0 });
      }
    });
    return Array.from(countMap.values()).sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.name.localeCompare(b.name, 'es');
    });
  }, [activePriceItems, extraSuppliers]);

  // Sectors with article counts
  const sectorOptions = useMemo(() => {
    const counts: Record<string, number> = {};
    activePriceItems.forEach((item) => {
      counts[item.sector] = (counts[item.sector] || 0) + 1;
    });
    return getOrderedPriceSectors(pricingConfig).map((sec) => {
      const rule = pricingConfig.sectorRules?.[sec] || DEFAULT_SECTOR_RULES[sec];
      return {
        key: sec,
        label: rule?.label || sec,
        count: counts[sec] || 0,
      };
    });
  }, [activePriceItems, pricingConfig]);

  // Product picker matches
  const productMatches = useMemo(() => {
    const q = normalizeMatchText(productSearch);
    const selectedIds = new Set(draft.products.map((p) => p.priceItemId));
    const pool = activePriceItems.filter((item) => !selectedIds.has(item.id));
    if (!q) return pool.slice(0, 8);
    return pool
      .filter(
        (item) =>
          normalizeMatchText(item.code).includes(q) ||
          normalizeMatchText(item.name).includes(q) ||
          normalizeMatchText(item.supplierName || '').includes(q)
      )
      .slice(0, 10);
  }, [activePriceItems, productSearch, draft.products]);

  const effectiveTotalUnits = useMemo(() => {
    if (draft.scope === 'products') {
      return draft.products.reduce((acc, p) => acc + (Number(p.units) || 0), 0);
    }
    return Math.max(0, Number(draft.totalUnits) || 0);
  }, [draft.scope, draft.products, draft.totalUnits]);

  const math = useMemo(
    () =>
      computeDirectAllocationMath({
        amount: Number(amount) || 0,
        excludeVat21: draft.excludeVat21,
        totalUnits: effectiveTotalUnits,
      }),
    [amount, draft.excludeVat21, effectiveTotalUnits]
  );

  const handleAddProduct = (item: PriceListItem) => {
    const nextProducts: DirectCostProductAllocation[] = [
      ...draft.products,
      {
        priceItemId: item.id,
        code: item.code,
        name: item.name,
        units: 1,
      },
    ];
    onChange({
      ...draft,
      products: nextProducts,
    });
    setProductSearch('');
  };

  const handleUpdateProductUnits = (priceItemId: string, rawVal: string) => {
    const parsed = Math.max(0, Number(rawVal) || 0);
    onChange({
      ...draft,
      products: draft.products.map((p) =>
        p.priceItemId === priceItemId ? { ...p, units: parsed } : p
      ),
    });
  };

  const handleRemoveProduct = (priceItemId: string) => {
    onChange({
      ...draft,
      products: draft.products.filter((p) => p.priceItemId !== priceItemId),
    });
  };

  return (
    <div className={`border border-[#DCD4C9] rounded-xs bg-[#FAF8F5] ${compact ? 'p-3 space-y-3' : 'p-3.5 space-y-3.5'}`}>
      {/* Header + Segmented Nature Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[#B9522F]" />
            Naturaleza de Costeo (Directo vs. Indirecto)
          </span>
          <p className="text-[11px] text-[#6F6860] mt-0.5">
            {draft.costNature === 'directo'
              ? 'Se suma de forma acumulativa al costo real unitario por cantidad de unidades del envío.'
              : 'Gasto de estructura o general: se muestra aparte en Gastos Indirectos sin alterar el costo unitario.'}
          </p>
        </div>

        <div className="inline-flex border border-[#DCD4C9] rounded-xs bg-white p-0.5 shrink-0">
          <button
            type="button"
            id={`${idPrefix}-nature-indirecto`}
            onClick={() => onChange({ ...draft, costNature: 'indirecto' })}
            className={`px-3 py-1.5 text-[11px] font-bold rounded-xs cursor-pointer transition-colors ${
              draft.costNature === 'indirecto'
                ? 'bg-[#18231C] text-white'
                : 'text-[#6F6860] hover:text-[#18231C]'
            }`}
          >
            Indirecto (Estructura)
          </button>
          <button
            type="button"
            id={`${idPrefix}-nature-directo`}
            onClick={() => onChange({ ...draft, costNature: 'directo' })}
            className={`px-3 py-1.5 text-[11px] font-bold rounded-xs cursor-pointer transition-colors ${
              draft.costNature === 'directo'
                ? 'bg-[#B9522F] text-white'
                : 'text-[#6F6860] hover:text-[#18231C]'
            }`}
          >
            Directo (A Productos)
          </button>
        </div>
      </div>

      {/* Direct Allocation Controls */}
      {draft.costNature === 'directo' && (
        <div className="pt-2.5 border-t border-[#DCD4C9] space-y-3">
          {/* Row 1: Concept/Transport + Scope Selector */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                Transporte / Concepto Directo
              </label>
              <div className="relative">
                <Truck className="w-3.5 h-3.5 text-[#6F6860] absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  id={`${idPrefix}-concept`}
                  list={`${idPrefix}-concept-suggestions`}
                  value={draft.transportOrConcept}
                  onChange={(e) =>
                    onChange({ ...draft, transportOrConcept: e.target.value })
                  }
                  placeholder="Ej: Transporte Andino, Vía Cargo, Bordado, Embalaje..."
                  className="w-full pl-8 pr-2.5 py-2 text-xs border border-[#DCD4C9] rounded-xs bg-white text-[#18231C] outline-none focus:border-[#B9522F]"
                />
                <datalist id={`${idPrefix}-concept-suggestions`}>
                  <option value="Transporte Andino" />
                  <option value="Vía Cargo" />
                  <option value="Andreani" />
                  <option value="Expreso Luján" />
                  <option value="Flete Propio" />
                  <option value="Bordado / Estampado" />
                  <option value="Embalaje y Etiquetas" />
                </datalist>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                Imputar Costo Directo A *
              </label>
              <div className="grid grid-cols-3 gap-1 bg-white border border-[#DCD4C9] rounded-xs p-0.5">
                {(
                  [
                    { key: 'products', label: 'Productos', icon: Package },
                    { key: 'supplier', label: 'Proveedor', icon: Building2 },
                    { key: 'sector', label: 'Rubro', icon: Tag },
                  ] as const
                ).map(({ key, label, icon: Icon }) => (
                  <button
                    key={key}
                    type="button"
                    id={`${idPrefix}-scope-${key}`}
                    onClick={() => onChange({ ...draft, scope: key })}
                    className={`py-1.5 px-2 text-[11px] font-bold rounded-xs flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                      draft.scope === key
                        ? 'bg-[#18231C] text-white'
                        : 'text-[#6F6860] hover:text-[#18231C]'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Row 2: Scope Target */}
          {draft.scope === 'supplier' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Proveedor de Lista de Precios *
                </label>
                <SupplierDirectorySelector
                  inputId={`${idPrefix}-supplier`}
                  testIdPrefix={`${idPrefix}-quick-supplier`}
                  value={draft.supplierName}
                  onChange={(nextName) => onChange({ ...draft, supplierName: nextName })}
                  onSelectSupplier={(sup) =>
                    onChange({ ...draft, supplierName: sup.supplierName })
                  }
                  extraSupplierOptions={supplierOptions.map((sup) => ({
                    name: sup.name,
                    articleCount: sup.count,
                  }))}
                  placeholder="Seleccioná un proveedor o tocá + para cargar uno nuevo..."
                  inputClassName="w-full pl-2.5 pr-8 py-2 text-xs border border-[#DCD4C9] rounded-xs bg-white font-semibold text-[#18231C] outline-none focus:border-[#B9522F]"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Unidades del Envío *
                </label>
                <input
                  type="number"
                  id={`${idPrefix}-units`}
                  min={1}
                  step="1"
                  value={draft.totalUnits}
                  onChange={(e) => onChange({ ...draft, totalUnits: e.target.value })}
                  placeholder="Ej: 80"
                  className="w-full px-2.5 py-2 text-xs border border-[#DCD4C9] rounded-xs bg-white font-mono font-bold tabular-nums text-[#18231C] outline-none focus:border-[#B9522F]"
                />
              </div>
            </div>
          )}

          {draft.scope === 'sector' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Rubro / Lista de Precios *
                </label>
                <select
                  id={`${idPrefix}-sector`}
                  value={draft.sector}
                  onChange={(e) =>
                    onChange({ ...draft, sector: e.target.value as PriceSectorKey })
                  }
                  className="w-full px-2.5 py-2 text-xs border border-[#DCD4C9] rounded-xs bg-white font-semibold text-[#18231C] outline-none focus:border-[#B9522F] cursor-pointer"
                >
                  {sectorOptions.map((sec) => (
                    <option key={sec.key} value={sec.key}>
                      {sec.label} ({sec.count} art.)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Unidades del Envío *
                </label>
                <input
                  type="number"
                  id={`${idPrefix}-units`}
                  min={1}
                  step="1"
                  value={draft.totalUnits}
                  onChange={(e) => onChange({ ...draft, totalUnits: e.target.value })}
                  placeholder="Ej: 120"
                  className="w-full px-2.5 py-2 text-xs border border-[#DCD4C9] rounded-xs bg-white font-mono font-bold tabular-nums text-[#18231C] outline-none focus:border-[#B9522F]"
                />
              </div>
            </div>
          )}

          {draft.scope === 'products' && (
            <div className="space-y-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Agregar Productos Puntuales de la Lista de Precios *
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#6F6860] absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    id={`${idPrefix}-product-search`}
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="Buscar por código, nombre de artículo o proveedor..."
                    className="w-full pl-8 pr-3 py-2 text-xs border border-[#DCD4C9] rounded-xs bg-white text-[#18231C] outline-none focus:border-[#B9522F]"
                  />
                </div>
                {productMatches.length > 0 && (
                  <div className="mt-1.5 border border-[#DCD4C9] rounded-xs bg-white max-h-40 overflow-y-auto divide-y divide-[#ECE5DC]">
                    {productMatches.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleAddProduct(item)}
                        className="w-full px-2.5 py-1.5 text-left hover:bg-[#FAF8F5] flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <span className="font-mono font-bold text-[#18231C] text-[11px]">
                            {item.code}
                          </span>
                          <span className="text-[11px] text-[#4A453F] ml-1.5 truncate">
                            {item.name}
                          </span>
                          <span className="text-[10px] text-[#6F6860] ml-1.5">
                            · {item.supplierName || item.sector}
                          </span>
                        </div>
                        <span className="text-[10px] font-bold text-[#B9522F] flex items-center gap-0.5 shrink-0">
                          <Plus className="w-3 h-3" /> Sumar
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {draft.products.length > 0 ? (
                <div className="border border-[#DCD4C9] rounded-xs bg-white overflow-hidden">
                  <table className="w-full text-xs">
                    <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] font-bold uppercase text-[#6F6860]">
                      <tr>
                        <th className="py-1.5 px-2.5 text-left">Código / Artículo</th>
                        <th className="py-1.5 px-2.5 text-right w-28">Unidades *</th>
                        <th className="py-1.5 px-2.5 text-right w-28">Imputado</th>
                        <th className="py-1.5 px-2 w-8" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECE5DC]">
                      {draft.products.map((p) => (
                        <tr key={p.priceItemId}>
                          <td className="py-1.5 px-2.5">
                            <span className="font-mono font-bold text-[#18231C]">{p.code}</span>
                            <span className="block text-[11px] text-[#6F6860] line-clamp-1">
                              {p.name}
                            </span>
                          </td>
                          <td className="py-1.5 px-2.5 text-right">
                            <input
                              type="number"
                              min={1}
                              step="1"
                              value={p.units || ''}
                              onChange={(e) =>
                                handleUpdateProductUnits(p.priceItemId, e.target.value)
                              }
                              className="w-20 px-2 py-1 text-right font-mono font-bold tabular-nums border border-[#DCD4C9] rounded-xs bg-[#FAF8F5] outline-none focus:border-[#B9522F]"
                            />
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-[#18231C]">
                            {math.unitCost > 0
                              ? formatArsPrecise(math.unitCost * (Number(p.units) || 0))
                              : '—'}
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveProduct(p.priceItemId)}
                              className="p-1 text-[#6F6860] hover:text-rose-700 cursor-pointer"
                              title="Quitar producto"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-2.5 bg-white border border-dashed border-[#DCD4C9] rounded-xs text-[11px] text-[#6F6860]">
                  Buscá y agregá uno o más productos arriba para indicar cuántas unidades entraron en este envío.
                </div>
              )}
            </div>
          )}

          {/* Row 3: VAT 21% Toggle + Live Unit Cost Readout */}
          <div className="bg-white border border-[#DCD4C9] rounded-xs p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                id={`${idPrefix}-exclude-vat`}
                checked={draft.excludeVat21}
                onChange={(e) =>
                  onChange({ ...draft, excludeVat21: e.target.checked })
                }
                className="mt-0.5 accent-[#18231C]"
              />
              <div>
                <span className="text-xs font-bold text-[#18231C] block">
                  Descontar 21% IVA (usar monto neto)
                </span>
                <span className="text-[11px] text-[#6F6860] block">
                  Conserva el monto facturado en caja/gastos, pero prorratea el valor neto (÷ 1,21) al costo unitario.
                </span>
              </div>
            </label>

            <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums border-t lg:border-t-0 lg:border-l border-[#ECE5DC] pt-2.5 lg:pt-0 lg:pl-4 shrink-0">
              <div>
                <span className="block text-[10px] font-sans font-bold uppercase text-[#6F6860]">
                  {draft.excludeVat21 ? 'Neto computable' : 'Monto computable'}
                </span>
                <span className="font-bold text-[#18231C]">
                  {formatArsPrecise(math.computableAmount)}
                </span>
                {draft.excludeVat21 && math.vatDiscountedAmount > 0 && (
                  <span className="block text-[10px] text-[#6F6860]">
                    IVA 21%: −{formatArsPrecise(math.vatDiscountedAmount)}
                  </span>
                )}
              </div>

              <div>
                <span className="block text-[10px] font-sans font-bold uppercase text-[#6F6860]">
                  Unidades
                </span>
                <span className="font-bold text-[#18231C]">
                  {effectiveTotalUnits.toLocaleString('es-AR')} u.
                </span>
              </div>

              <div>
                <span className="block text-[10px] font-sans font-bold uppercase text-[#B9522F]">
                  Costo Directo / u.
                </span>
                <span
                  id={`${idPrefix}-unit-cost-preview`}
                  className="text-sm font-black text-[#B9522F]"
                >
                  {math.unitCost > 0 ? `+${formatArsPrecise(math.unitCost)} / u.` : '—'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
