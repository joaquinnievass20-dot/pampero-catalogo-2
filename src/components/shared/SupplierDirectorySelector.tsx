import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  Search,
  Sparkles,
  Truck,
  X,
} from 'lucide-react';
import { saveCRMContact } from '../../services/firebase';
import { useUnifiedDirectory } from '../../utils/useUnifiedDirectory';
import { normalizeCompanyKey } from '../../utils/companyDirectorySync';
import {
  QUICK_SUPPLIER_RUBRO_PRESETS,
  DirectorySupplierCandidate,
  buildCanonicalSupplierContactPayload,
  buildDeduplicatedSupplierCandidates,
  findExactSupplierCandidate,
  findLikelyDuplicateSupplier,
  searchSupplierCandidates,
} from '../../utils/supplierDirectorySync';

export interface SupplierDirectoryPrefill {
  cuit?: string;
  activity?: string;
  contactName?: string;
  phone?: string;
  email?: string;
  address?: string;
  branch?: string;
}

interface SupplierDirectorySelectorProps {
  value: string;
  onChange: (nextName: string) => void;
  onSelectSupplier: (supplier: DirectorySupplierCandidate) => void;
  prefill?: SupplierDirectoryPrefill;
  actorName?: string;
  branchOptions?: string[];
  extraSupplierOptions?: Array<{ name: string; articleCount?: number }>;
  placeholder?: string;
  required?: boolean;
  inputClassName?: string;
  inputId?: string;
  testIdPrefix?: string;
  onCreatedNotice?: (message: string) => void;
}

export const SupplierDirectorySelector: React.FC<SupplierDirectorySelectorProps> = ({
  value,
  onChange,
  onSelectSupplier,
  prefill,
  actorName = 'Equipo Pampero',
  branchOptions,
  extraSupplierOptions,
  placeholder = 'Elegí un proveedor sincronizado o escribí uno nuevo...',
  required = false,
  inputClassName,
  inputId,
  testIdPrefix = 'invoice-quick-add-supplier',
  onCreatedNotice,
}) => {
  const { entries, customContacts, configuredBranchNames } = useUnifiedDirectory();
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Estado del modal de guía rápida de alta de proveedor en Contactos
  const [modalSupplierName, setModalSupplierName] = useState('');
  const [modalCuit, setModalCuit] = useState('');
  const [modalActivity, setModalActivity] = useState('');
  const [modalContactName, setModalContactName] = useState('');
  const [modalPhone, setModalPhone] = useState('');
  const [modalEmail, setModalEmail] = useState('');
  const [modalAddress, setModalAddress] = useState('');
  const [modalBranch, setModalBranch] = useState('Todas');
  const [savingSupplier, setSavingSupplier] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const availableBranches = useMemo(
    () => (branchOptions && branchOptions.length > 0 ? branchOptions : configuredBranchNames),
    [branchOptions, configuredBranchNames]
  );

  const articleCountBySupplierKey = useMemo(() => {
    const map = new Map<string, number>();
    (extraSupplierOptions || []).forEach((opt) => {
      const k = normalizeCompanyKey(opt.name);
      if (k && typeof opt.articleCount === 'number' && opt.articleCount > 0) {
        map.set(k, (map.get(k) || 0) + opt.articleCount);
      }
    });
    return map;
  }, [extraSupplierOptions]);

  const candidates = useMemo(() => {
    const base = buildDeduplicatedSupplierCandidates(entries);
    if (!extraSupplierOptions || extraSupplierOptions.length === 0) return base;

    const existingKeys = new Set(base.map((c) => normalizeCompanyKey(c.supplierName)));
    const extras: DirectorySupplierCandidate[] = [];
    for (const opt of extraSupplierOptions) {
      const nm = String(opt.name || '').trim();
      const k = normalizeCompanyKey(nm);
      if (!k || existingKeys.has(k)) continue;
      existingKeys.add(k);
      extras.push({
        uid: `extra-sup-${k}`,
        source: 'proveedor_precios',
        supplierName: nm,
        activity:
          opt.articleCount && opt.articleCount > 0
            ? `${opt.articleCount} art. en lista de precios`
            : 'Lista de precios',
        isCanonicalContact: false,
      });
    }
    return [...base, ...extras].sort((a, b) => {
      const aCount = articleCountBySupplierKey.get(normalizeCompanyKey(a.supplierName)) || 0;
      const bCount = articleCountBySupplierKey.get(normalizeCompanyKey(b.supplierName)) || 0;
      if (bCount !== aCount) return bCount - aCount;
      if (a.isCanonicalContact !== b.isCanonicalContact) {
        return a.isCanonicalContact ? -1 : 1;
      }
      return a.supplierName.localeCompare(b.supplierName, 'es', { sensitivity: 'base' });
    });
  }, [entries, extraSupplierOptions, articleCountBySupplierKey]);

  const suggestions = useMemo(
    () => searchSupplierCandidates(value, candidates, 8),
    [value, candidates]
  );

  const exactMatch = useMemo(
    () => findExactSupplierCandidate(value, candidates, prefill?.cuit),
    [value, candidates, prefill?.cuit]
  );

  const likelyDuplicate = useMemo(() => {
    if (exactMatch) return null;
    return findLikelyDuplicateSupplier(value, candidates, prefill?.cuit);
  }, [exactMatch, value, candidates, prefill?.cuit]);

  const modalExistingMatch = useMemo(() => {
    if (!showCreateModal) return null;
    return findExactSupplierCandidate(modalSupplierName, candidates, modalCuit);
  }, [showCreateModal, modalSupplierName, modalCuit, candidates]);

  const modalSimilarMatch = useMemo(() => {
    if (!showCreateModal || modalExistingMatch) return null;
    return findLikelyDuplicateSupplier(modalSupplierName, candidates, modalCuit);
  }, [showCreateModal, modalExistingMatch, modalSupplierName, modalCuit, candidates]);

  useEffect(() => {
    const handleClickOutside = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const openQuickCreateModal = () => {
    setDropdownOpen(false);
    setModalError(null);
    setModalSupplierName(value.trim());
    setModalCuit(prefill?.cuit || exactMatch?.cuit || '');
    setModalActivity(prefill?.activity || exactMatch?.activity || '');
    setModalContactName(prefill?.contactName || exactMatch?.contactName || '');
    setModalPhone(prefill?.phone || exactMatch?.phone || '');
    setModalEmail(prefill?.email || exactMatch?.email || '');
    setModalAddress(prefill?.address || exactMatch?.address || '');
    setModalBranch(prefill?.branch || exactMatch?.branch || 'Todas');
    setShowCreateModal(true);
  };

  const handleChooseCandidate = (cand: DirectorySupplierCandidate) => {
    onChange(cand.supplierName);
    onSelectSupplier(cand);
    setDropdownOpen(false);
    setShowCreateModal(false);
  };

  const handleCreateOrPromoteSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const cleanSupplier = modalSupplierName.trim().replace(/\s+/g, ' ');
    if (!cleanSupplier) {
      setModalError('Ingresá el nombre oficial del proveedor o ente emisor.');
      return;
    }

    const existingCanonical = customContacts.find(
      (c) =>
        c.category === 'proveedor' &&
        (normalizeCompanyKey(c.companyOrOrg || c.name) === normalizeCompanyKey(cleanSupplier) ||
          (modalCuit.replace(/\D/g, '').length >= 8 &&
            (c.cuitOrDni || '').replace(/\D/g, '') === modalCuit.replace(/\D/g, '')))
    );

    setSavingSupplier(true);
    setModalError(null);
    try {
      const payload = buildCanonicalSupplierContactPayload({
        existingRecord: existingCanonical || null,
        supplierName: cleanSupplier,
        contactName: modalContactName,
        activity: modalActivity,
        cuit: modalCuit,
        address: modalAddress,
        phone: modalPhone,
        email: modalEmail,
        branch: modalBranch,
        actorName,
      });

      const res = await saveCRMContact(payload);
      if (!res.success) {
        setModalError(res.error || 'No se pudo guardar el proveedor en Contactos.');
        return;
      }

      const createdCandidate: DirectorySupplierCandidate = {
        uid: `custom-${res.id}`,
        source: 'custom',
        contactId: res.id,
        supplierName: payload.name,
        contactName: modalContactName.trim() || undefined,
        activity: payload.subCategory,
        cuit: payload.cuitOrDni,
        address: payload.address,
        phone: payload.phone,
        whatsapp: payload.whatsapp,
        email: payload.email,
        branch: payload.branch,
        notes: payload.notes,
        isCanonicalContact: true,
      };

      onChange(createdCandidate.supplierName);
      onSelectSupplier(createdCandidate);
      setShowCreateModal(false);
      onCreatedNotice?.(
        existingCanonical
          ? `Proveedor "${createdCandidate.supplierName}" actualizado y vinculado con Contactos.`
          : `Proveedor "${createdCandidate.supplierName}" cargado en Contactos y listo en esta factura.`
      );
    } catch (err: any) {
      setModalError(err?.message || 'Error al guardar el proveedor en Contactos.');
    } finally {
      setSavingSupplier(false);
    }
  };

  const trimmedValue = value.trim();
  const isCanonicalSynced = Boolean(exactMatch?.isCanonicalContact);
  const needsContactRegistration = trimmedValue.length > 0 && !isCanonicalSynced;

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-stretch gap-1.5">
        <div className="relative flex-1 min-w-0">
          <input
            type="text"
            id={inputId}
            required={required}
            value={value}
            onFocus={() => setDropdownOpen(true)}
            onChange={(e) => {
              onChange(e.target.value);
              setDropdownOpen(true);
            }}
            placeholder={placeholder}
            autoComplete="off"
            className={
              inputClassName ||
              'w-full pl-3 pr-8 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none focus:border-[#18231C]'
            }
          />
          <button
            type="button"
            onClick={() => setDropdownOpen((v) => !v)}
            title="Buscar proveedor registrado en Contactos y Precios"
            aria-label="Buscar proveedor registrado"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-[#6F6860] hover:text-[#18231C] cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Botón + directo en la casilla para cargar proveedor nuevo con guía rápida */}
        <button
          type="button"
          onClick={openQuickCreateModal}
          data-testid={`${testIdPrefix}-btn`}
          title={
            isCanonicalSynced
              ? 'Ver o editar proveedor en Contactos'
              : 'Cargar nuevo proveedor en Contactos (guía rápida)'
          }
          aria-label={
            isCanonicalSynced
              ? 'Editar proveedor en Contactos'
              : 'Cargar nuevo proveedor'
          }
          className={`shrink-0 px-3 py-2 rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors border ${
            isCanonicalSynced
              ? 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
              : 'bg-[#18231C] text-[#FDB813] border-[#18231C] hover:bg-[#243429]'
          }`}
        >
          {isCanonicalSynced ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
              <span className="hidden sm:inline">En Contactos</span>
            </>
          ) : (
            <>
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Proveedor</span>
            </>
          )}
        </button>
      </div>

      {/* Estado de sincronización y alerta anti-duplicados debajo del campo */}
      {trimmedValue.length > 0 && (
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px]">
          {isCanonicalSynced ? (
            <span className="inline-flex items-center gap-1 text-emerald-800 font-semibold">
              <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
              Sincronizado con Contactos · mismo proveedor en Facturas, Costos y Compras
            </span>
          ) : likelyDuplicate ? (
            <div className="w-full p-1.5 bg-amber-50 border border-amber-300 rounded-xs flex flex-wrap items-center justify-between gap-2 text-amber-950">
              <span className="inline-flex items-center gap-1 font-semibold">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                Posible duplicado: ya existe <strong>{likelyDuplicate.supplierName}</strong>
                {likelyDuplicate.cuit ? ` (CUIT ${likelyDuplicate.cuit})` : ''}.
              </span>
              <button
                type="button"
                onClick={() => handleChooseCandidate(likelyDuplicate)}
                className="px-2 py-0.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xs font-black uppercase text-[9.5px] cursor-pointer"
              >
                Usar existente
              </button>
            </div>
          ) : needsContactRegistration ? (
            <div className="w-full flex flex-wrap items-center justify-between gap-1.5 text-amber-900">
              <span className="inline-flex items-center gap-1 font-medium">
                <Sparkles className="w-3 h-3 text-amber-600 shrink-0" />
                {exactMatch
                  ? 'Figura en Precios/Compras pero todavía no tiene ficha oficial en Contactos.'
                  : 'Proveedor nuevo: cargalo con el botón + para guardarlo en Contactos y evitar duplicados.'}
              </span>
              <button
                type="button"
                onClick={openQuickCreateModal}
                className="text-[10px] font-black uppercase text-[#B9522F] hover:underline cursor-pointer"
              >
                {exactMatch ? 'Guardar en Contactos →' : '+ Cargar proveedor ahora →'}
              </button>
            </div>
          ) : null}
        </div>
      )}

      {/* Dropdown de autocompletado en tiempo real */}
      {dropdownOpen && (
        <div className="absolute left-0 right-0 mt-1 bg-white border-2 border-[#18231C] rounded-xs shadow-xl z-40 overflow-hidden">
          <div className="px-2.5 py-1.5 bg-[#FAF8F5] border-b border-[#DCD4C9] flex items-center justify-between text-[10px] font-bold uppercase text-[#6F6860]">
            <span>Proveedores registrados ({candidates.length})</span>
            <button
              type="button"
              onClick={() => setDropdownOpen(false)}
              aria-label="Cerrar sugerencias"
              className="text-[#6F6860] hover:text-[#18231C] cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>

          <div className="max-h-56 overflow-y-auto divide-y divide-[#ECE7DF]">
            {suggestions.length === 0 ? (
              <div className="px-3 py-2.5 text-[11px] text-[#6F6860]">
                No encontramos proveedores que coincidan con "{trimmedValue}".
              </div>
            ) : (
              suggestions.map((cand) => {
                const isSelected =
                  normalizeCompanyKey(cand.supplierName) === normalizeCompanyKey(value);
                return (
                  <button
                    key={cand.uid}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleChooseCandidate(cand)}
                    className={`w-full text-left px-2.5 py-2 hover:bg-amber-50/80 cursor-pointer flex items-start justify-between gap-2 ${
                      isSelected ? 'bg-emerald-50/70' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#18231C] flex items-center gap-1.5 flex-wrap">
                        <span className="truncate">{cand.supplierName}</span>
                        {(() => {
                          const artCount = articleCountBySupplierKey.get(
                            normalizeCompanyKey(cand.supplierName)
                          );
                          return artCount && artCount > 0 ? (
                            <span className="px-1.5 py-0.2 bg-amber-100 text-amber-900 border border-amber-300 rounded-xs text-[9px] font-bold">
                              {artCount} art. en lista
                            </span>
                          ) : null;
                        })()}
                        {cand.isCanonicalContact ? (
                          <span className="px-1.5 py-0.2 bg-emerald-100 text-emerald-900 border border-emerald-300 rounded-xs text-[9px] font-black uppercase">
                            Contactos
                          </span>
                        ) : cand.source === 'proveedor_precios' ? (
                          <span className="px-1.5 py-0.2 bg-cyan-100 text-cyan-900 border border-cyan-300 rounded-xs text-[9px] font-bold uppercase">
                            Precios
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.2 bg-neutral-100 text-neutral-700 border border-neutral-300 rounded-xs text-[9px] font-bold uppercase">
                            Compras
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-[#6F6860] truncate mt-0.5">
                        {[
                          cand.cuit ? `CUIT ${cand.cuit}` : '',
                          cand.activity || '',
                          cand.phone || cand.email || '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Sin datos adicionales'}
                      </div>
                    </div>
                    {isSelected && <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />}
                  </button>
                );
              })
            )}
          </div>

          {/* Acción rápida fija al pie del buscador */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={openQuickCreateModal}
            className="w-full px-3 py-2 bg-[#18231C] hover:bg-[#233228] text-[#FDB813] text-[11px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer border-t border-[#18231C]"
          >
            <Plus className="w-3.5 h-3.5" />
            {trimmedValue
              ? `Cargar "${trimmedValue}" como Proveedor`
              : 'Cargar nuevo proveedor en Contactos'}
          </button>
        </div>
      )}

      {/* Modal de Guía Rápida de Alta de Proveedor (vía Portal para evitar forms anidados) */}
      {showCreateModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[85] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Alta rápida de proveedor en Contactos"
            data-testid="quick-supplier-modal"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowCreateModal(false);
            }}
          >
            <div className="bg-white rounded-xs border-2 border-[#18231C] shadow-2xl max-w-lg w-full overflow-hidden">
              <div className="bg-[#18231C] text-white px-5 py-3.5 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-xs bg-[#FDB813] text-[#18231C] flex items-center justify-center shrink-0">
                    <Truck className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-black uppercase tracking-wider">
                      Alta Rápida de Proveedor en Contactos
                    </h4>
                    <p className="text-[10px] text-[#DCD4C9]">
                      Queda sincronizado automáticamente con Facturas, Costos, Compras y Contactos.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  aria-label="Cerrar alta rápida de proveedor"
                  className="text-white/70 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleCreateOrPromoteSupplier} className="p-5 space-y-3 text-xs">
                {/* Mini guía rápida de 3 pasos */}
                <div className="px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[11px] text-[#4A453F] flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-[#B9522F] shrink-0" />
                  <span>
                    <strong>Guía rápida:</strong> cargá el <strong>Nombre</strong> y el <strong>CUIT</strong> (los demás datos son opcionales). Al guardar se completa solo en esta factura.
                  </span>
                </div>

                {modalError && (
                  <div className="p-2.5 bg-red-50 border border-red-300 text-red-900 rounded-xs text-[11px] font-semibold">
                    {modalError}
                  </div>
                )}

                {modalExistingMatch?.isCanonicalContact && (
                  <div className="p-2.5 bg-emerald-50 border border-emerald-300 text-emerald-950 rounded-xs flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span>
                      Ya existe en Contactos como <strong>{modalExistingMatch.supplierName}</strong>. Al guardar se actualizará sin duplicarlo.
                    </span>
                    <button
                      type="button"
                      onClick={() => handleChooseCandidate(modalExistingMatch)}
                      className="px-2 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xs text-[10px] font-black uppercase cursor-pointer"
                    >
                      Usar sin editar
                    </button>
                  </div>
                )}

                {modalSimilarMatch && (
                  <div className="p-2.5 bg-amber-50 border border-amber-300 text-amber-950 rounded-xs flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span>
                      Atención: existe un proveedor muy parecido llamado{' '}
                      <strong>{modalSimilarMatch.supplierName}</strong>. ¿Es el mismo?
                    </span>
                    <button
                      type="button"
                      onClick={() => handleChooseCandidate(modalSimilarMatch)}
                      className="px-2 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-xs text-[10px] font-black uppercase cursor-pointer"
                    >
                      Usar "{modalSimilarMatch.supplierName}"
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                      Razón Social / Proveedor *
                    </label>
                    <input
                      type="text"
                      required
                      autoFocus
                      value={modalSupplierName}
                      onChange={(e) => setModalSupplierName(e.target.value)}
                      placeholder="Ej: Macata S.A. / EDEMSA / Fletes Cuyo"
                      className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C] outline-none focus:border-[#18231C]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                      CUIT
                    </label>
                    <input
                      type="text"
                      value={modalCuit}
                      onChange={(e) => setModalCuit(e.target.value)}
                      placeholder="30-XXXXXXXX-X"
                      className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-mono text-[#18231C] outline-none focus:border-[#18231C]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                      Rubro / Tipo de Proveedor
                    </label>
                    <input
                      type="text"
                      list="quick-supplier-rubros"
                      value={modalActivity}
                      onChange={(e) => setModalActivity(e.target.value)}
                      placeholder="Textil / Servicios / Flete / Insumos..."
                      className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] outline-none focus:border-[#18231C]"
                    />
                    <datalist id="quick-supplier-rubros">
                      {QUICK_SUPPLIER_RUBRO_PRESETS.map((r) => (
                        <option key={r} value={r} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                      Contacto / Vendedor
                    </label>
                    <input
                      type="text"
                      value={modalContactName}
                      onChange={(e) => setModalContactName(e.target.value)}
                      placeholder="Nombre de quien atiende"
                      className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] outline-none focus:border-[#18231C]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                      Teléfono / WhatsApp
                    </label>
                    <input
                      type="text"
                      value={modalPhone}
                      onChange={(e) => setModalPhone(e.target.value)}
                      placeholder="261..."
                      className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-mono text-[#18231C] outline-none focus:border-[#18231C]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                      E-Mail
                    </label>
                    <input
                      type="email"
                      value={modalEmail}
                      onChange={(e) => setModalEmail(e.target.value)}
                      placeholder="facturacion@proveedor.com"
                      className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] outline-none focus:border-[#18231C]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                      Domicilio
                    </label>
                    <input
                      type="text"
                      value={modalAddress}
                      onChange={(e) => setModalAddress(e.target.value)}
                      placeholder="Dirección y localidad (opcional)"
                      className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] outline-none focus:border-[#18231C]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                      Sucursal
                    </label>
                    <select
                      value={modalBranch}
                      onChange={(e) => setModalBranch(e.target.value)}
                      className="w-full px-2 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] outline-none focus:border-[#18231C]"
                    >
                      <option value="Todas">Todas</option>
                      {availableBranches.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="pt-2 border-t border-[#DCD4C9] flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="px-3.5 py-2 border border-[#DCD4C9] text-[#6F6860] hover:text-[#18231C] rounded-xs text-[11px] font-bold uppercase cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingSupplier || !modalSupplierName.trim()}
                    className="px-4 py-2 bg-[#18231C] hover:bg-[#243429] text-[#FDB813] rounded-xs text-[11px] font-black uppercase tracking-wider cursor-pointer disabled:opacity-50"
                  >
                    {savingSupplier
                      ? 'Guardando...'
                      : modalExistingMatch?.isCanonicalContact
                        ? 'Actualizar y Usar'
                        : 'Guardar Proveedor y Usar'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
