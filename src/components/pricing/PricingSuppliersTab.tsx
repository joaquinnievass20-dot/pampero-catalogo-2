import React, { useMemo, useState } from 'react';
import {
  CRMContactRecord,
  PriceListItem,
  PriceSectorKey,
  PricingModuleConfig,
  PricingSupplier,
  Product,
  UserSession,
} from '../../types';
import {
  applyListPricesToCatalogProducts,
  buildCatalogPriceSyncPreview,
  computeGrossMarginPct,
  DEFAULT_SECTOR_RULES,
  formatArs,
  getOrderedPriceSectors,
  recalculatePriceListItem,
} from '../../utils/pricingEngine';
import {
  getSyncedItemPrice,
  getSyncPriceColumnMeta,
  resolveSyncPriceColumn,
} from '../../utils/pricingSyncColumn';
import {
  deletePriceSupplier,
  savePriceListItemsBatch,
  savePriceSupplier,
} from '../../services/pricingFirebase';
import {
  ArrowRight,
  Building,
  Check,
  DollarSign,
  Edit3,
  Link2,
  Percent,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Trash2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';

interface PricingSuppliersTabProps {
  priceItems: PriceListItem[];
  suppliers: PricingSupplier[];
  contacts: CRMContactRecord[];
  products: Product[];
  config: PricingModuleConfig;
  userSession: UserSession;
  onSyncCatalogProducts: (updatedProducts: Product[]) => void;
}

export const PricingSuppliersTab: React.FC<PricingSuppliersTabProps> = ({
  priceItems,
  suppliers,
  contacts,
  products,
  config,
  userSession,
  onSyncCatalogProducts,
}) => {
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('');
  const [searchSupplier, setSearchSupplier] = useState('');

  // Modal Crear / Editar Proveedor
  const [editingSupplier, setEditingSupplier] = useState<PricingSupplier | null>(null);

  // Modal Asociar Artículos a Proveedor
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [linkSearch, setLinkSearch] = useState('');
  const [linkSectorFilter, setLinkSectorFilter] = useState<'TODOS' | PriceSectorKey>('TODOS');
  const [selectedLinkItemIds, setSelectedLinkItemIds] = useState<Set<string>>(new Set());

  // Panel Ajuste Masivo por Proveedor
  const [adjustMode, setAdjustMode] = useState<'pct' | 'fixed_ars' | 'usd_rate'>('pct');
  const [adjustValue, setAdjustValue] = useState<string>('10');
  const [adjustSectorFilter, setAdjustSectorFilter] = useState<'TODOS' | PriceSectorKey>('TODOS');
  const [applyingBulk, setApplyingBulk] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const appearance = config.appearance;
  const actorName =
    userSession.clientData?.fullName ||
    userSession.sellerName ||
    userSession.email ||
    'Operador';

  const notify = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  };

  // Combinar proveedores registrados + nombres detectados en artículos sin ficha
  const supplierStats = useMemo(() => {
    const map = new Map<
      string,
      {
        supplier: PricingSupplier;
        items: PriceListItem[];
        avgMarginLista: number;
        avgMarginEmp: number;
        isVirtual?: boolean;
      }
    >();

    suppliers.forEach((sup) => {
      map.set(sup.id, {
        supplier: sup,
        items: [],
        avgMarginLista: 0,
        avgMarginEmp: 0,
      });
    });

    priceItems.forEach((item) => {
      const directMatch = item.supplierId ? map.get(item.supplierId) : undefined;
      if (directMatch) {
        directMatch.items.push(item);
        return;
      }
      const byName = item.supplierName
        ? Array.from(map.values()).find(
            (v) => v.supplier.name.trim().toLowerCase() === item.supplierName!.trim().toLowerCase()
          )
        : undefined;
      if (byName) {
        byName.items.push(item);
        return;
      }
      const fallbackName = item.supplierName?.trim() || 'Sin Proveedor Asignado';
      const vId = `VIRTUAL_${fallbackName.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`;
      if (!map.has(vId)) {
        map.set(vId, {
          isVirtual: true,
          supplier: {
            id: vId,
            name: fallbackName,
            active: true,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          items: [],
          avgMarginLista: 0,
          avgMarginEmp: 0,
        });
      }
      map.get(vId)!.items.push(item);
    });

    const syncCol = resolveSyncPriceColumn(config);
    map.forEach((entry) => {
      const validCostItems = entry.items.filter((i) => Number(i.costo || 0) > 0);
      if (validCostItems.length > 0) {
        const sumLista = validCostItems.reduce((acc, i) => {
          const refLista = getSyncedItemPrice(i, syncCol) || Number(i.lista || 0);
          return acc + computeGrossMarginPct(i.costo, refLista);
        }, 0);
        const sumEmp = validCostItems.reduce(
          (acc, i) => acc + computeGrossMarginPct(i.costo, i.empSinIva),
          0
        );
        entry.avgMarginLista = Number((sumLista / validCostItems.length).toFixed(1));
        entry.avgMarginEmp = Number((sumEmp / validCostItems.length).toFixed(1));
      }
    });

    return Array.from(map.values()).sort((a, b) =>
      a.supplier.name.localeCompare(b.supplier.name, 'es')
    );
  }, [suppliers, priceItems, config]);

  const filteredSuppliers = useMemo(() => {
    const q = searchSupplier.trim().toLowerCase();
    if (!q) return supplierStats;
    return supplierStats.filter(
      (s) =>
        s.supplier.name.toLowerCase().includes(q) ||
        (s.supplier.cuit || '').toLowerCase().includes(q) ||
        (s.supplier.category || '').toLowerCase().includes(q)
    );
  }, [supplierStats, searchSupplier]);

  const activeSupplierEntry = useMemo(() => {
    if (selectedSupplierId) {
      const found = supplierStats.find((s) => s.supplier.id === selectedSupplierId);
      if (found) return found;
    }
    return supplierStats[0] || null;
  }, [supplierStats, selectedSupplierId]);

  const crmProveedorContacts = useMemo(
    () => contacts.filter((c) => c.category === 'proveedor'),
    [contacts]
  );

  const handleImportSuppliersFromCRM = async () => {
    if (crmProveedorContacts.length === 0) {
      notify('No hay contactos marcados en categoría "Proveedor" dentro de Contactos.');
      return;
    }
    const existingNames = new Set(suppliers.map((s) => s.name.trim().toLowerCase()));
    let createdCount = 0;
    for (const c of crmProveedorContacts) {
      const candidateName = (c.companyOrOrg || c.name || '').trim();
      if (!candidateName || existingNames.has(candidateName.toLowerCase())) continue;
      existingNames.add(candidateName.toLowerCase());
      await savePriceSupplier({
        id: `SUP-CRM-${c.id}`,
        name: candidateName,
        cuit: c.cuitOrDni || '',
        contactName: c.name || '',
        phone: c.whatsapp || c.phone || '',
        email: c.email || '',
        category: c.subCategory || 'Indumentaria / Insumos',
        defaultPriceListType: 'COSTO',
        notes: c.notes || 'Importado desde Directorio de Contactos',
        active: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      createdCount++;
    }
    notify(
      createdCount > 0
        ? `Se importaron ${createdCount} proveedores desde Contactos.`
        : 'Todos los proveedores del directorio de Gestión ya estaban cargados.'
    );
  };

  const handlePromoteVirtualSupplier = async (entry: (typeof supplierStats)[number]) => {
    const newId = `SUP-${Date.now()}`;
    await savePriceSupplier({
      id: newId,
      name: entry.supplier.name,
      defaultPriceListType:
        entry.supplier.name.toLowerCase().includes('transnet')
          ? 'USD'
          : entry.supplier.name.toLowerCase().includes('maip')
            ? 'TALLER'
            : 'COSTO',
      active: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    if (entry.items.length > 0) {
      const updated = entry.items.map((it) => ({
        ...it,
        supplierId: newId,
        supplierName: entry.supplier.name,
      }));
      await savePriceListItemsBatch(updated, `Formalización proveedor ${entry.supplier.name}`);
    }
    setSelectedSupplierId(newId);
    notify(`Ficha oficial creada para "${entry.supplier.name}" con ${entry.items.length} artículos.`);
  };

  const handleSaveSupplierForm = async () => {
    if (!editingSupplier || !editingSupplier.name.trim()) {
      notify('Ingresá el nombre del proveedor.');
      return;
    }
    const res = await savePriceSupplier(editingSupplier);
    if (res.success) {
      setSelectedSupplierId(res.id);
      setEditingSupplier(null);
      notify(`Proveedor "${editingSupplier.name}" guardado.`);
    } else {
      notify(`Error: ${res.error || 'No se pudo guardar'}`);
    }
  };

  const handleDeleteSupplier = async (sup: PricingSupplier) => {
    if (sup.id.startsWith('VIRTUAL_')) return;
    await deletePriceSupplier(sup.id);
    if (selectedSupplierId === sup.id) setSelectedSupplierId('');
    notify(`Proveedor "${sup.name}" eliminado del directorio.`);
  };

  // Previsualización de ajuste masivo sobre el proveedor seleccionado
  const bulkPreview = useMemo(() => {
    if (!activeSupplierEntry) return [];
    const val = Number(adjustValue || 0);
    if (!Number.isFinite(val)) return [];

    const targetItems = activeSupplierEntry.items.filter(
      (it) => adjustSectorFilter === 'TODOS' || it.sector === adjustSectorFilter
    );

    return targetItems.map((it) => {
      let nextCosto = Number(it.costo || 0);
      let nextItem: PriceListItem = { ...it };

      if (adjustMode === 'pct') {
        nextCosto = Math.round(nextCosto * (1 + val / 100));
        nextItem = {
          ...nextItem,
          costo: Math.max(0, nextCosto),
          useAutoFormula: true,
        };
      } else if (adjustMode === 'fixed_ars') {
        nextCosto = Math.max(0, Math.round(nextCosto + val));
        nextItem = {
          ...nextItem,
          costo: nextCosto,
          useAutoFormula: true,
        };
      } else if (adjustMode === 'usd_rate') {
        nextItem = {
          ...nextItem,
          customUsdRate: Math.max(1, val),
          useAutoFormula: true,
        };
      }

      const recalculated = recalculatePriceListItem(nextItem, config);
      return {
        before: it,
        after: recalculated,
      };
    });
  }, [activeSupplierEntry, adjustMode, adjustValue, adjustSectorFilter, config]);

  const handleApplyBulkUpdate = async (alsoSyncCatalog: boolean) => {
    if (!activeSupplierEntry || bulkPreview.length === 0) return;
    const val = Number(adjustValue || 0);
    if (!Number.isFinite(val) || (adjustMode !== 'usd_rate' && val === 0)) {
      notify('Ingresá un valor distinto de 0 para aplicar el ajuste.');
      return;
    }

    setApplyingBulk(true);
    try {
      const nowIso = new Date().toISOString();
      const updatedItems = bulkPreview.map((p) => ({
        ...p.after,
        costUpdatedAt: nowIso,
        updatedAt: nowIso,
        updatedBy: actorName,
      }));
      const res = await savePriceListItemsBatch(
        updatedItems,
        `Ajuste masivo proveedor "${activeSupplierEntry.supplier.name}" (${adjustMode}: ${val})`
      );

      if (!activeSupplierEntry.isVirtual) {
        await savePriceSupplier({
          ...activeSupplierEntry.supplier,
          lastBulkUpdatePct: adjustMode === 'pct' ? val : activeSupplierEntry.supplier.lastBulkUpdatePct,
          lastBulkUpdateAt: new Date().toISOString(),
        });
      }

      if (alsoSyncCatalog && products.length > 0) {
        const syncCol = resolveSyncPriceColumn(config);
        const syncColLabel = getSyncPriceColumnMeta(syncCol).label;
        const previewCatalog = buildCatalogPriceSyncPreview(updatedItems, products, syncCol);
        const changed = previewCatalog.filter((m) => m.changed);
        if (changed.length > 0) {
          const nextCatalog = applyListPricesToCatalogProducts(changed, products);
          onSyncCatalogProducts(nextCatalog);
          notify(
            `Actualizados ${res.count} artículos del proveedor y sincronizados ${changed.length} precios (${syncColLabel}) en el Catálogo.`
          );
        } else {
          notify(`Actualizados ${res.count} artículos del proveedor (sin diferencias nuevas en Catálogo).`);
        }
      } else {
        notify(`Actualizados ${res.count} artículos de "${activeSupplierEntry.supplier.name}".`);
      }
    } finally {
      setApplyingBulk(false);
    }
  };

  // Modal asociar artículos
  const linkCandidates = useMemo(() => {
    const q = linkSearch.trim().toLowerCase();
    return priceItems.filter((it) => {
      if (linkSectorFilter !== 'TODOS' && it.sector !== linkSectorFilter) return false;
      if (
        q &&
        !it.code.toLowerCase().includes(q) &&
        !it.name.toLowerCase().includes(q) &&
        !(it.supplierName || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [priceItems, linkSearch, linkSectorFilter]);

  const handleConfirmLinkItems = async () => {
    if (!activeSupplierEntry || selectedLinkItemIds.size === 0) return;
    let targetSupplierId = activeSupplierEntry.supplier.id;
    const targetSupplierName = activeSupplierEntry.supplier.name;

    if (activeSupplierEntry.isVirtual) {
      const created = await savePriceSupplier({
        id: `SUP-${Date.now()}`,
        name: targetSupplierName,
        active: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      targetSupplierId = created.id;
    }

    const toUpdate = priceItems
      .filter((it) => selectedLinkItemIds.has(it.id))
      .map((it) => ({
        ...it,
        supplierId: targetSupplierId,
        supplierName: targetSupplierName,
        updatedBy: actorName,
      }));

    await savePriceListItemsBatch(
      toUpdate,
      `Asociados ${toUpdate.length} artículos al proveedor ${targetSupplierName}`
    );
    setSelectedLinkItemIds(new Set());
    setShowLinkModal(false);
    setSelectedSupplierId(targetSupplierId);
    notify(`Se asociaron ${toUpdate.length} artículos a "${targetSupplierName}".`);
  };

  return (
    <div className="space-y-4">
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#18231C] text-[#FDB813] border border-[#FDB813] px-4 py-3 rounded-xs shadow-xl text-xs font-bold flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Encabezado Proveedores & Aumentos Masivos */}
      <div
        style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
        className="border rounded-xs p-3.5 shadow-2xs flex flex-wrap items-center justify-between gap-3"
      >
        <div>
          <h4 className="text-xs font-black uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
            <Building className="w-4 h-4 text-[#B9522F]" />
            Proveedores, Asociación de Artículos & Aumentos Masivos ({supplierStats.length})
          </h4>
          <p className="text-[11px] text-[#6F6860] mt-0.5">
            Asociá productos por proveedor para actualizar costos en bloque. El análisis de márgenes y rentabilidad por rubro se consulta desde el módulo <strong>Costos</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {crmProveedorContacts.length > 0 && (
            <button
              type="button"
              onClick={handleImportSuppliersFromCRM}
              className="px-3 py-1.5 rounded-xs border border-[#DCD4C9] bg-[#FAF8F5] hover:bg-neutral-100 text-[#18231C] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Users className="w-3.5 h-3.5 text-teal-700" />
              Importar desde Contactos ({crmProveedorContacts.length})
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              setEditingSupplier({
                id: '',
                name: '',
                cuit: '',
                contactName: '',
                phone: '',
                email: '',
                category: 'Indumentaria / EPP',
                paymentTerms: 'Contado / Cta. Cte. 30 días',
                defaultPriceListType: 'COSTO',
                active: true,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              })
            }
            style={{ backgroundColor: appearance.buttonBgColor, color: appearance.buttonTextColor }}
            className="px-3.5 py-1.5 rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer hover:brightness-110"
          >
            <Plus className="w-3.5 h-3.5" />
            Nuevo Proveedor
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Columna Izquierda: Lista de Proveedores */}
          <div
            style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
            className="lg:col-span-4 border rounded-xs shadow-2xs overflow-hidden"
          >
            <div className="p-3 border-b border-[#DCD4C9] bg-[#FAF8F5]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#6F6860] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchSupplier}
                  onChange={(e) => setSearchSupplier(e.target.value)}
                  placeholder="Buscar proveedor, CUIT o rubro..."
                  className="w-full pl-8 pr-3 py-1.5 bg-white border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] outline-none focus:border-[#18231C]"
                />
              </div>
            </div>

            {filteredSuppliers.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <p className="text-xs font-bold text-[#18231C]">Sin proveedores cargados aún</p>
                <p className="text-[11px] text-[#6F6860]">
                  Creá un proveedor nuevo, importá tus proveedores desde Contactos o subí tu Excel de listas de precios.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#DCD4C9]/70 max-h-[68vh] overflow-y-auto">
                {filteredSuppliers.map((entry) => {
                  const isActive = activeSupplierEntry?.supplier.id === entry.supplier.id;
                  return (
                    <button
                      key={entry.supplier.id}
                      type="button"
                      onClick={() => setSelectedSupplierId(entry.supplier.id)}
                      className={`w-full text-left p-3 transition-colors cursor-pointer flex items-start justify-between gap-2 ${
                        isActive ? 'bg-[#18231C] text-[#F5F2EC]' : 'hover:bg-[#FAF8F5] text-[#18231C]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-black truncate">{entry.supplier.name}</span>
                          {entry.isVirtual && (
                            <span
                              className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-xs border ${
                                isActive
                                  ? 'bg-amber-400/20 text-amber-300 border-amber-400/40'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              Detectado
                            </span>
                          )}
                        </div>
                        <p
                          className={`text-[11px] truncate mt-0.5 ${
                            isActive ? 'text-[#DCD4C9]' : 'text-[#6F6860]'
                          }`}
                        >
                          {entry.supplier.category || 'Sin categoría'}
                          {entry.supplier.cuit ? ` · CUIT ${entry.supplier.cuit}` : ''}
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <span
                          className={`text-xs font-mono font-black tabular-nums block ${
                            isActive ? 'text-[#FDB813]' : 'text-[#18231C]'
                          }`}
                        >
                          {entry.items.length} art.
                        </span>
                        {entry.avgMarginLista > 0 && (
                          <span
                            className={`text-[10px] font-mono tabular-nums ${
                              isActive ? 'text-emerald-300' : 'text-emerald-700'
                            }`}
                          >
                            {entry.avgMarginLista}% mg.
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Columna Derecha: Detalle del Proveedor + Ajuste Masivo + Artículos Asociados */}
          <div className="lg:col-span-8 space-y-4">
            {activeSupplierEntry ? (
              <>
                {/* Cabecera del Proveedor */}
                <div
                  style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
                  className="border rounded-xs p-4 shadow-2xs space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base font-black text-[#18231C] uppercase tracking-wide">
                          {activeSupplierEntry.supplier.name}
                        </h3>
                        <span className="px-2 py-0.5 rounded-xs text-[10px] font-bold uppercase bg-[#FAF8F5] border border-[#DCD4C9] text-[#6F6860]">
                          Base: {activeSupplierEntry.supplier.defaultPriceListType || 'COSTO'}
                        </span>
                        {activeSupplierEntry.supplier.lastBulkUpdateAt && (
                          <span className="px-2 py-0.5 rounded-xs text-[10px] font-mono font-bold bg-emerald-50 border border-emerald-200 text-emerald-800">
                            Último ajuste:{' '}
                            {activeSupplierEntry.supplier.lastBulkUpdatePct !== undefined
                              ? `${activeSupplierEntry.supplier.lastBulkUpdatePct > 0 ? '+' : ''}${activeSupplierEntry.supplier.lastBulkUpdatePct}% · `
                              : ''}
                            {activeSupplierEntry.supplier.lastBulkUpdateAt.slice(0, 10)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#6F6860] mt-1">
                        {[
                          activeSupplierEntry.supplier.contactName && `Contacto: ${activeSupplierEntry.supplier.contactName}`,
                          activeSupplierEntry.supplier.phone && `Tel: ${activeSupplierEntry.supplier.phone}`,
                          activeSupplierEntry.supplier.paymentTerms && `Condición: ${activeSupplierEntry.supplier.paymentTerms}`,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Sin datos de contacto cargados'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {activeSupplierEntry.isVirtual ? (
                        <button
                          type="button"
                          onClick={() => handlePromoteVirtualSupplier(activeSupplierEntry)}
                          className="px-3 py-1.5 rounded-xs bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Guardar como Proveedor Oficial
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => setEditingSupplier(activeSupplierEntry.supplier)}
                            className="px-2.5 py-1.5 rounded-xs border border-[#DCD4C9] bg-white hover:bg-[#FAF8F5] text-xs font-bold text-[#18231C] flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSupplier(activeSupplierEntry.supplier)}
                            className="px-2.5 py-1.5 rounded-xs border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-bold text-red-700 flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedLinkItemIds(new Set());
                          setLinkSearch('');
                          setShowLinkModal(true);
                        }}
                        className="px-3 py-1.5 rounded-xs bg-[#18231C] text-[#FDB813] text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer hover:brightness-110"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        Asociar Artículos
                      </button>
                    </div>
                  </div>

                  {/* KPIs rápidos del proveedor */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-[#DCD4C9]/70">
                    <div className="p-2.5 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9]">
                      <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Artículos Asociados</span>
                      <span className="text-lg font-mono font-black tabular-nums text-[#18231C]">
                        {activeSupplierEntry.items.length}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9]">
                      <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Costo Promedio</span>
                      <span className="text-lg font-mono font-black tabular-nums text-[#18231C]">
                        {activeSupplierEntry.items.length > 0
                          ? formatArs(
                              activeSupplierEntry.items.reduce((a, i) => a + Number(i.costo || 0), 0) /
                                activeSupplierEntry.items.length
                            )
                          : '$0'}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9]">
                      <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Margen Bruto Lista</span>
                      <span className="text-lg font-mono font-black tabular-nums text-emerald-700">
                        {activeSupplierEntry.avgMarginLista}%
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9]">
                      <span className="text-[10px] font-bold uppercase text-[#6F6860] block">Margen Emp. s/IVA</span>
                      <span
                        className={`text-lg font-mono font-black tabular-nums ${
                          activeSupplierEntry.avgMarginEmp < 20 ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {activeSupplierEntry.avgMarginEmp}%
                      </span>
                    </div>
                  </div>
                </div>

                {/* Motor de Ajuste Masivo por Proveedor */}
                <div
                  style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
                  className="border rounded-xs p-4 shadow-2xs space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-black uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
                        <TrendingUp className="w-4 h-4 text-[#B9522F]" />
                        Actualización Masiva de Precios por Proveedor
                      </h4>
                      <p className="text-[11px] text-[#6F6860]">
                        Modificá costos por % o monto fijo y recalculá automáticamente Público, Lista, Empresa s/IVA y Mayorista. Al catálogo solo se sincroniza Precio Lista.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end bg-[#FAF8F5] p-3 rounded-xs border border-[#DCD4C9]">
                    <div>
                      <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
                        Tipo de Ajuste
                      </label>
                      <select
                        value={adjustMode}
                        onChange={(e) => setAdjustMode(e.target.value as any)}
                        className="w-full px-2.5 py-2 bg-white border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
                      >
                        <option value="pct">Porcentaje sobre Costo (%)</option>
                        <option value="fixed_ars">Monto Fijo sobre Costo ($)</option>
                        <option value="usd_rate">Cotización Dólar Transnet ($)</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
                        {adjustMode === 'pct'
                          ? 'Variación (% ej: 12 o -5)'
                          : adjustMode === 'fixed_ars'
                            ? 'Importe ARS (+ o -)'
                            : 'Valor Dólar (U$S)'}
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          step={adjustMode === 'pct' ? '0.5' : '1'}
                          value={adjustValue}
                          onChange={(e) => setAdjustValue(e.target.value)}
                          className="w-full px-2.5 py-2 bg-white border border-[#DCD4C9] rounded-xs text-xs font-mono font-bold text-[#18231C]"
                        />
                        {adjustMode === 'pct' ? (
                          <Percent className="w-3.5 h-3.5 text-[#6F6860] absolute right-2.5 top-1/2 -translate-y-1/2" />
                        ) : (
                          <DollarSign className="w-3.5 h-3.5 text-[#6F6860] absolute right-2.5 top-1/2 -translate-y-1/2" />
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
                        Filtrar Rubro (opcional)
                      </label>
                      <select
                        value={adjustSectorFilter}
                        onChange={(e) => setAdjustSectorFilter(e.target.value as any)}
                        className="w-full px-2.5 py-2 bg-white border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
                      >
                        <option value="TODOS">Todos los rubros ({activeSupplierEntry.items.length})</option>
                        {getOrderedPriceSectors(config).map((sec) => {
                          const r = config.sectorRules?.[sec] || DEFAULT_SECTOR_RULES[sec];
                          return (
                            <option key={sec} value={sec}>
                              {r?.label || sec}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <button
                        type="button"
                        disabled={applyingBulk || bulkPreview.length === 0}
                        onClick={() => handleApplyBulkUpdate(true)}
                        className="w-full px-3 py-2 rounded-xs bg-[#18231C] text-[#FDB813] text-[11px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 hover:brightness-110"
                      >
                        <ShoppingBag className="w-3.5 h-3.5" />
                        Aplicar + Sync Catálogo
                      </button>
                      <button
                        type="button"
                        disabled={applyingBulk || bulkPreview.length === 0}
                        onClick={() => handleApplyBulkUpdate(false)}
                        className="w-full px-3 py-1.5 rounded-xs border border-[#18231C] bg-white text-[#18231C] text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 hover:bg-neutral-50"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Solo Guardar Listas ({bulkPreview.length})
                      </button>
                    </div>
                  </div>

                  {/* Tabla de Previsualización en Vivo */}
                  {bulkPreview.length === 0 ? (
                    <div className="p-5 text-center border border-dashed border-[#DCD4C9] rounded-xs text-xs text-[#6F6860]">
                      Este proveedor todavía no tiene artículos asociados para ese filtro. Usá &ldquo;Asociar Artículos&rdquo; para vincular productos.
                    </div>
                  ) : (
                    <div className="overflow-x-auto border border-[#DCD4C9] rounded-xs max-h-[380px] overflow-y-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead className="bg-[#FAF8F5] text-[#6F6860] sticky top-0 border-b border-[#DCD4C9]">
                          <tr>
                            <th className="text-left p-2 font-black uppercase text-[10px]">Código / Artículo</th>
                            <th className="text-left p-2 font-black uppercase text-[10px]">Rubro</th>
                            <th className="text-right p-2 font-black uppercase text-[10px]">Costo Actual → Nuevo</th>
                            <th className="text-right p-2 font-black uppercase text-[10px]">Precio Lista Actual → Nuevo</th>
                            <th className="text-right p-2 font-black uppercase text-[10px]">Emp. s/IVA Nuevo</th>
                            <th className="text-right p-2 font-black uppercase text-[10px]">Margen Lista</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#DCD4C9]/60">
                          {bulkPreview.map(({ before, after }) => {
                            const syncCol = resolveSyncPriceColumn(config);
                            const beforeLista = getSyncedItemPrice(before, syncCol) || Number(before.lista || 0);
                            const afterLista = getSyncedItemPrice(after, syncCol) || Number(after.lista || 0);
                            const marginLista = computeGrossMarginPct(after.costo, afterLista);
                            return (
                              <tr key={before.id} className="hover:bg-[#FAF8F5]/80">
                                <td className="p-2">
                                  <span className="font-mono font-bold text-[11px] text-[#18231C] block">
                                    {before.code}
                                  </span>
                                  <span className="text-[11px] text-[#6F6860] line-clamp-1">{before.name}</span>
                                </td>
                                <td className="p-2 text-[11px] font-semibold text-[#6F6860]">
                                  {config.sectorRules?.[before.sector]?.shortLabel ||
                                    DEFAULT_SECTOR_RULES[before.sector]?.shortLabel ||
                                    before.sector}
                                </td>
                                <td className="p-2 text-right font-mono tabular-nums whitespace-nowrap">
                                  <span className="text-[#6F6860] line-through mr-1.5">{formatArs(before.costo)}</span>
                                  <ArrowRight className="w-3 h-3 inline text-[#B9522F] mr-1" />
                                  <span className="font-bold text-[#18231C]">{formatArs(after.costo)}</span>
                                </td>
                                <td className="p-2 text-right font-mono tabular-nums whitespace-nowrap">
                                  <span className="text-[#6F6860] mr-1.5">{formatArs(beforeLista)}</span>
                                  <ArrowRight className="w-3 h-3 inline text-emerald-700 mr-1" />
                                  <span className="font-black text-emerald-800">{formatArs(afterLista)}</span>
                                </td>
                                <td className="p-2 text-right font-mono tabular-nums font-bold text-[#18231C]">
                                  {formatArs(after.empSinIva)}
                                </td>
                                <td className="p-2 text-right font-mono tabular-nums">
                                  <span
                                    className={`px-1.5 py-0.5 rounded-xs text-[10px] font-bold border ${
                                      marginLista >= 35
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                        : marginLista >= 20
                                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                                          : 'bg-red-50 text-red-700 border-red-200'
                                    }`}
                                  >
                                    {marginLista}%
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div
                style={{ backgroundColor: appearance.cardBgColor, borderColor: appearance.cardBorderColor }}
                className="border rounded-xs p-8 text-center text-xs text-[#6F6860]"
              >
                Seleccioná o creá un proveedor para gestionar sus artículos asociados y aumentos masivos.
              </div>
            )}
          </div>
        </div>

      {/* Modal Crear / Editar Proveedor */}
      {editingSupplier && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#DCD4C9] rounded-xs max-w-lg w-full shadow-2xl overflow-hidden">
            <div className="bg-[#18231C] text-[#F5F2EC] px-4 py-3 flex items-center justify-between">
              <h3 className="text-xs font-black uppercase tracking-wider">
                {editingSupplier.id ? 'Editar Proveedor' : 'Nuevo Proveedor'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingSupplier(null)}
                className="text-neutral-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
                    Razón Social / Marca *
                  </label>
                  <input
                    type="text"
                    value={editingSupplier.name}
                    onChange={(e) => setEditingSupplier({ ...editingSupplier, name: e.target.value })}
                    placeholder="Ej: Pampero Central / Transnet / Funcional"
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">CUIT</label>
                  <input
                    type="text"
                    value={editingSupplier.cuit || ''}
                    onChange={(e) => setEditingSupplier({ ...editingSupplier, cuit: e.target.value })}
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
                    Lista Base
                  </label>
                  <select
                    value={editingSupplier.defaultPriceListType || 'COSTO'}
                    onChange={(e) =>
                      setEditingSupplier({
                        ...editingSupplier,
                        defaultPriceListType: e.target.value as any,
                      })
                    }
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs text-xs font-bold"
                  >
                    <option value="COSTO">Pesos ARS (Costo directo)</option>
                    <option value="USD">Dólares U$S (ej. Transnet)</option>
                    <option value="TALLER">Confección / Taller Propio</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
                    Contacto Comercial
                  </label>
                  <input
                    type="text"
                    value={editingSupplier.contactName || ''}
                    onChange={(e) =>
                      setEditingSupplier({ ...editingSupplier, contactName: e.target.value })
                    }
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
                    Teléfono / WhatsApp
                  </label>
                  <input
                    type="text"
                    value={editingSupplier.phone || ''}
                    onChange={(e) => setEditingSupplier({ ...editingSupplier, phone: e.target.value })}
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[10px] font-bold uppercase text-[#6F6860] block mb-1">
                    Condición de Pago Habitual
                  </label>
                  <input
                    type="text"
                    value={editingSupplier.paymentTerms || ''}
                    onChange={(e) =>
                      setEditingSupplier({ ...editingSupplier, paymentTerms: e.target.value })
                    }
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs text-xs"
                  />
                </div>
              </div>
            </div>
            <div className="p-3 bg-[#FAF8F5] border-t border-[#DCD4C9] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingSupplier(null)}
                className="px-3 py-1.5 rounded-xs border border-[#DCD4C9] bg-white text-xs font-bold text-[#6F6860] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveSupplierForm}
                className="px-4 py-1.5 rounded-xs bg-[#18231C] text-[#FDB813] text-xs font-black uppercase tracking-wider cursor-pointer"
              >
                Guardar Proveedor
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Asociar Artículos al Proveedor */}
      {showLinkModal && activeSupplierEntry && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#DCD4C9] rounded-xs max-w-3xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="bg-[#18231C] text-[#F5F2EC] px-4 py-3 flex items-center justify-between">
              <div>
                <h3 className="text-xs font-black uppercase tracking-wider">
                  Asociar Artículos a {activeSupplierEntry.supplier.name}
                </h3>
                <p className="text-[10px] text-[#DCD4C9]">
                  Marcá los artículos que compra/provee esta firma para habilitar actualizaciones de costos en lote.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLinkModal(false)}
                className="text-neutral-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 bg-[#FAF8F5] border-b border-[#DCD4C9] flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-[#6F6860] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={linkSearch}
                  onChange={(e) => setLinkSearch(e.target.value)}
                  placeholder="Buscar código, artículo o proveedor actual..."
                  className="w-full pl-8 pr-3 py-1.5 bg-white border border-[#DCD4C9] rounded-xs text-xs"
                />
              </div>
              <select
                value={linkSectorFilter}
                onChange={(e) => setLinkSectorFilter(e.target.value as any)}
                className="px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs text-xs font-bold"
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
              <button
                type="button"
                onClick={() => {
                  const next = new Set(selectedLinkItemIds);
                  linkCandidates.forEach((c) => next.add(c.id));
                  setSelectedLinkItemIds(next);
                }}
                className="px-2.5 py-1.5 rounded-xs border border-[#DCD4C9] bg-white text-[11px] font-bold cursor-pointer hover:bg-neutral-100"
              >
                Seleccionar Visibles ({linkCandidates.length})
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#DCD4C9]/60">
              {linkCandidates.map((it) => {
                const checked = selectedLinkItemIds.has(it.id);
                return (
                  <label
                    key={it.id}
                    className={`flex items-center justify-between gap-3 px-4 py-2 text-xs cursor-pointer ${
                      checked ? 'bg-amber-50/70' : 'hover:bg-[#FAF8F5]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = new Set(selectedLinkItemIds);
                          if (next.has(it.id)) next.delete(it.id);
                          else next.add(it.id);
                          setSelectedLinkItemIds(next);
                        }}
                        className="accent-[#18231C]"
                      />
                      <span className="font-mono font-bold text-[#18231C] shrink-0">{it.code}</span>
                      <span className="truncate font-semibold text-[#18231C]">{it.name}</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 text-[11px] text-[#6F6860]">
                      <span>{it.supplierName || 'Sin proveedor'}</span>
                      <span className="font-mono font-bold text-[#18231C]">{formatArs(it.costo)}</span>
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="p-3 bg-[#FAF8F5] border-t border-[#DCD4C9] flex items-center justify-between">
              <span className="text-xs font-bold text-[#6F6860]">
                {selectedLinkItemIds.size} artículos seleccionados
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowLinkModal(false)}
                  className="px-3 py-1.5 rounded-xs border border-[#DCD4C9] bg-white text-xs font-bold text-[#6F6860] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={selectedLinkItemIds.size === 0}
                  onClick={handleConfirmLinkItems}
                  className="px-4 py-1.5 rounded-xs bg-[#18231C] text-[#FDB813] text-xs font-black uppercase tracking-wider disabled:opacity-50 cursor-pointer"
                >
                  Asociar Seleccionados
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
