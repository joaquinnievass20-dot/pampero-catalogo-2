import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { saveCRMContact } from '../../services/firebase';
import { useUnifiedDirectory } from '../../utils/useUnifiedDirectory';
import {
  buildCanonicalCompanyContactPayload,
  buildDeduplicatedCompanyCandidates,
  DirectoryCompanyCandidate,
  findExactCompanyCandidate,
  findLikelyDuplicateCompany,
  normalizeCompanyKey,
  searchCompanyCandidates,
} from '../../utils/companyDirectorySync';

export interface CompanyDirectoryPrefill {
  buyerName?: string;
  activity?: string;
  cuit?: string;
  address?: string;
  phone?: string;
  email?: string;
  branch?: string;
}

interface CompanyDirectorySelectorProps {
  value: string;
  onChange: (nextName: string) => void;
  onSelectCompany: (company: DirectoryCompanyCandidate) => void;
  prefill?: CompanyDirectoryPrefill;
  actorName?: string;
  branchOptions?: string[];
  placeholder?: string;
  required?: boolean;
  inputClassName?: string;
  compact?: boolean;
  onCreatedNotice?: (message: string) => void;
}

export const CompanyDirectorySelector: React.FC<CompanyDirectorySelectorProps> = ({
  value,
  onChange,
  onSelectCompany,
  prefill,
  actorName = 'Equipo Pampero',
  branchOptions,
  placeholder = 'Buscar o escribir empresa / razón social...',
  required = false,
  inputClassName,
  compact = false,
  onCreatedNotice,
}) => {
  const { entries, customContacts, configuredBranchNames } = useUnifiedDirectory();
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Estado del modal de alta rápida en Contactos
  const [modalCompanyName, setModalCompanyName] = useState('');
  const [modalCuit, setModalCuit] = useState('');
  const [modalActivity, setModalActivity] = useState('');
  const [modalBuyerName, setModalBuyerName] = useState('');
  const [modalPhone, setModalPhone] = useState('');
  const [modalEmail, setModalEmail] = useState('');
  const [modalAddress, setModalAddress] = useState('');
  const [modalBranch, setModalBranch] = useState('Todas');
  const [savingContact, setSavingContact] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const availableBranches = useMemo(
    () => (branchOptions && branchOptions.length > 0 ? branchOptions : configuredBranchNames),
    [branchOptions, configuredBranchNames]
  );

  const candidates = useMemo(
    () => buildDeduplicatedCompanyCandidates(entries),
    [entries]
  );

  const suggestions = useMemo(
    () => searchCompanyCandidates(value, candidates, 8),
    [value, candidates]
  );

  const exactMatch = useMemo(
    () => findExactCompanyCandidate(value, candidates, prefill?.cuit),
    [value, candidates, prefill?.cuit]
  );

  const likelyDuplicate = useMemo(() => {
    if (exactMatch) return null;
    return findLikelyDuplicateCompany(value, candidates, prefill?.cuit);
  }, [exactMatch, value, candidates, prefill?.cuit]);

  // Validación anti-duplicados dentro del modal de alta rápida
  const modalExistingMatch = useMemo(() => {
    if (!showCreateModal) return null;
    return findExactCompanyCandidate(modalCompanyName, candidates, modalCuit);
  }, [showCreateModal, modalCompanyName, modalCuit, candidates]);

  const modalSimilarMatch = useMemo(() => {
    if (!showCreateModal || modalExistingMatch) return null;
    return findLikelyDuplicateCompany(modalCompanyName, candidates, modalCuit);
  }, [showCreateModal, modalExistingMatch, modalCompanyName, modalCuit, candidates]);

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
    setModalCompanyName(value.trim());
    setModalCuit(prefill?.cuit || exactMatch?.cuit || '');
    setModalActivity(prefill?.activity || exactMatch?.activity || '');
    setModalBuyerName(prefill?.buyerName || exactMatch?.buyerName || '');
    setModalPhone(prefill?.phone || exactMatch?.phone || '');
    setModalEmail(prefill?.email || exactMatch?.email || '');
    setModalAddress(prefill?.address || exactMatch?.address || '');
    setModalBranch(prefill?.branch || exactMatch?.branch || 'Todas');
    setShowCreateModal(true);
  };

  const handleChooseCandidate = (cand: DirectoryCompanyCandidate) => {
    onChange(cand.companyName);
    onSelectCompany(cand);
    setDropdownOpen(false);
    setShowCreateModal(false);
  };

  const handleCreateOrPromoteContact = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const cleanCompany = modalCompanyName.trim().replace(/\s+/g, ' ');
    if (!cleanCompany) {
      setModalError('Ingresá el nombre oficial de la empresa / razón social.');
      return;
    }

    // Si ya existe en Contactos con el mismo CUIT o nombre normalizado, evitar duplicado y actualizar/vincular
    const existingCanonical = customContacts.find(
      (c) =>
        c.category === 'cliente' &&
        (normalizeCompanyKey(c.companyOrOrg || c.name) === normalizeCompanyKey(cleanCompany) ||
          (modalCuit.replace(/\D/g, '').length >= 8 &&
            (c.cuitOrDni || '').replace(/\D/g, '') === modalCuit.replace(/\D/g, '')))
    );

    setSavingContact(true);
    setModalError(null);
    try {
      const payload = buildCanonicalCompanyContactPayload({
        existingRecord: existingCanonical || null,
        companyName: cleanCompany,
        buyerName: modalBuyerName,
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
        setModalError(res.error || 'No se pudo guardar la empresa en Contactos.');
        return;
      }

      const createdCandidate: DirectoryCompanyCandidate = {
        uid: `custom-${res.id}`,
        source: 'custom',
        contactId: res.id,
        companyName: payload.companyOrOrg || cleanCompany,
        buyerName:
          payload.name &&
          normalizeCompanyKey(payload.name) !== normalizeCompanyKey(payload.companyOrOrg || cleanCompany)
            ? payload.name
            : modalBuyerName.trim() || undefined,
        activity: payload.subCategory,
        cuit: payload.cuitOrDni,
        address: payload.address,
        phone: payload.phone,
        whatsapp: payload.whatsapp,
        email: payload.email,
        branch: payload.branch,
        isCanonicalContact: true,
      };

      onChange(createdCandidate.companyName);
      onSelectCompany(createdCandidate);
      setShowCreateModal(false);
      onCreatedNotice?.(
        existingCanonical
          ? `Empresa "${createdCandidate.companyName}" actualizada y vinculada con Contactos.`
          : `Empresa "${createdCandidate.companyName}" creada en Contactos y sincronizada.`
      );
    } catch (err: any) {
      setModalError(err?.message || 'Error al guardar la empresa en Contactos.');
    } finally {
      setSavingContact(false);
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
              'w-full pl-2.5 pr-7 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C] outline-none focus:border-[#18231C]'
            }
          />
          <button
            type="button"
            onClick={() => setDropdownOpen((v) => !v)}
            title="Buscar empresa registrada en Contactos y Gestión"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-[#6F6860] hover:text-[#18231C] cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Acceso directo en la casilla para crear o registrar la empresa en Contactos */}
        <button
          type="button"
          onClick={openQuickCreateModal}
          title={
            isCanonicalSynced
              ? 'Editar o ver datos oficiales en Contactos'
              : 'Crear empresa directamente en Contactos para sincronizar Cotizador y Gestión'
          }
          className={`shrink-0 px-2.5 py-1.5 rounded-xs text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors border ${
            isCanonicalSynced
              ? 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
              : 'bg-[#18231C] text-[#FDB813] border-[#18231C] hover:bg-[#243429]'
          }`}
        >
          {isCanonicalSynced ? (
            <>
              <CheckCircle2 className="w-3 h-3 text-emerald-700" />
              {!compact && <span className="hidden sm:inline">En Contactos</span>}
            </>
          ) : (
            <>
              <Plus className="w-3 h-3" />
              <span>{compact ? 'Contactos' : 'Crear en Contactos'}</span>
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
              Sincronizada con Contactos · mismo nombre en Cotizador y Gestión
            </span>
          ) : likelyDuplicate ? (
            <div className="w-full p-1.5 bg-amber-50 border border-amber-300 rounded-xs flex flex-wrap items-center justify-between gap-2 text-amber-950">
              <span className="inline-flex items-center gap-1 font-semibold">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                Posible duplicado: ya existe <strong>{likelyDuplicate.companyName}</strong>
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
                  ? 'Figura en Gestión pero aún no tiene ficha oficial en Contactos.'
                  : 'Empresa nueva: creala en Contactos para evitar duplicados y vincularla con Gestión.'}
              </span>
              <button
                type="button"
                onClick={openQuickCreateModal}
                className="text-[10px] font-black uppercase text-[#B9522F] hover:underline cursor-pointer"
              >
                {exactMatch ? 'Guardar en Contactos →' : '+ Crear ahora →'}
              </button>
            </div>
          ) : null}
        </div>
      )}

      {/* Dropdown de autocompletado en tiempo real */}
      {dropdownOpen && (
        <div className="absolute left-0 right-0 mt-1 bg-white border-2 border-[#18231C] rounded-xs shadow-xl z-40 overflow-hidden">
          <div className="px-2.5 py-1.5 bg-[#FAF8F5] border-b border-[#DCD4C9] flex items-center justify-between text-[10px] font-bold uppercase text-[#6F6860]">
            <span>Empresas en Contactos y Gestión ({candidates.length})</span>
            <button
              type="button"
              onClick={() => setDropdownOpen(false)}
              className="text-[#6F6860] hover:text-[#18231C] cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>

          <div className="max-h-56 overflow-y-auto divide-y divide-[#ECE7DF]">
            {suggestions.length === 0 ? (
              <div className="px-3 py-2.5 text-[11px] text-[#6F6860]">
                No encontramos coincidencias para "{trimmedValue}".
              </div>
            ) : (
              suggestions.map((cand) => {
                const isSelected =
                  normalizeCompanyKey(cand.companyName) === normalizeCompanyKey(value);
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
                        <span className="truncate">{cand.companyName}</span>
                        {cand.isCanonicalContact ? (
                          <span className="px-1.5 py-0.2 bg-emerald-100 text-emerald-900 border border-emerald-300 rounded-xs text-[9px] font-black uppercase">
                            Contactos
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.2 bg-neutral-100 text-neutral-700 border border-neutral-300 rounded-xs text-[9px] font-bold uppercase">
                            Gestión
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-[#6F6860] truncate mt-0.5">
                        {[
                          cand.cuit ? `CUIT ${cand.cuit}` : '',
                          cand.buyerName ? `Contacto: ${cand.buyerName}` : '',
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
              ? `Crear "${trimmedValue}" en Contactos`
              : 'Crear nueva empresa en Contactos'}
          </button>
        </div>
      )}

      {/* Modal de Alta / Actualización Directa en Contactos (vía Portal para evitar forms anidados) */}
      {showCreateModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowCreateModal(false);
            }}
          >
          <div className="bg-white rounded-xs border-2 border-[#18231C] shadow-2xl max-w-lg w-full overflow-hidden">
            <div className="bg-[#18231C] text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#FDB813]" />
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider">
                    Alta Directa de Empresa en Contactos
                  </h4>
                  <p className="text-[10px] text-[#DCD4C9]">
                    Queda sincronizada automáticamente con Cotizador, Gestión y Visitas.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateOrPromoteContact} className="p-5 space-y-3 text-xs">
              {modalError && (
                <div className="p-2.5 bg-red-50 border border-red-300 text-red-900 rounded-xs text-[11px] font-semibold">
                  {modalError}
                </div>
              )}

              {modalExistingMatch?.isCanonicalContact && (
                <div className="p-2.5 bg-emerald-50 border border-emerald-300 text-emerald-950 rounded-xs flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span>
                    Ya existe en Contactos como <strong>{modalExistingMatch.companyName}</strong>. Al guardar se actualizará sin duplicarla.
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
                    Atención: existe una empresa muy parecida llamada{' '}
                    <strong>{modalSimilarMatch.companyName}</strong>. ¿Es la misma?
                  </span>
                  <button
                    type="button"
                    onClick={() => handleChooseCandidate(modalSimilarMatch)}
                    className="px-2 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-xs text-[10px] font-black uppercase cursor-pointer"
                  >
                    Usar "{modalSimilarMatch.companyName}"
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Razón Social / Nombre Oficial *
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={modalCompanyName}
                    onChange={(e) => setModalCompanyName(e.target.value)}
                    placeholder="Ej: Bodegas Norton S.A."
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C]"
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
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-mono text-[#18231C]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Rubro / Actividad
                  </label>
                  <input
                    type="text"
                    value={modalActivity}
                    onChange={(e) => setModalActivity(e.target.value)}
                    placeholder="Bodega / Constructora / Agro..."
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Encargado de Compras / Contacto
                  </label>
                  <input
                    type="text"
                    value={modalBuyerName}
                    onChange={(e) => setModalBuyerName(e.target.value)}
                    placeholder="Nombre del contacto"
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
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
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-mono text-[#18231C]"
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
                    placeholder="compras@empresa.com"
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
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
                    placeholder="Dirección completa y localidad"
                    className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Sucursal
                  </label>
                  <select
                    value={modalBranch}
                    onChange={(e) => setModalBranch(e.target.value)}
                    className="w-full px-2 py-1.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs text-[#18231C]"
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
                  disabled={savingContact || !modalCompanyName.trim()}
                  className="px-4 py-2 bg-[#18231C] hover:bg-[#243429] text-[#FDB813] rounded-xs text-[11px] font-black uppercase tracking-wider cursor-pointer disabled:opacity-50"
                >
                  {savingContact
                    ? 'Guardando...'
                    : modalExistingMatch?.isCanonicalContact
                      ? 'Actualizar y Vincular'
                      : 'Guardar en Contactos y Usar'}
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
