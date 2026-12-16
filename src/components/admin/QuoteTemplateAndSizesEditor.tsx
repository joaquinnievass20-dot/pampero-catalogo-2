import React, { useEffect, useMemo, useState } from 'react';
import {
  PricingModuleConfig,
  QuoteSheetHeaderConfig,
  QuoteSizeMatricesConfig,
  QuoteSizeMatrixGroupKey,
} from '../../types';
import {
  buildExcelQuoteSizeRows,
  DEFAULT_PRICING_MODULE_CONFIG,
  DEFAULT_QUOTE_SHEET_HEADER,
  DEFAULT_QUOTE_SIZE_MATRICES,
  insertQuoteSize,
  moveQuoteSize,
  normalizeQuoteSizeToken,
  removeQuoteSize,
  resolveQuoteSheetHeader,
  resolveQuoteSizeMatricesConfig,
} from '../../utils/pricingEngine';
import {
  savePricingModuleConfig,
  subscribeToPricingModuleConfig,
} from '../../services/pricingFirebase';
import { getStoredSizes, saveStoredSizes } from '../../utils/sizeUtils';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileText,
  Plus,
  RotateCcw,
  Ruler,
  Save,
  Trash2,
} from 'lucide-react';

interface QuoteTemplateAndSizesEditorProps {
  /** Si se pasa `config` externo (por ej. desde PricingRulesTab), se sincroniza con ese estado. */
  externalConfig?: PricingModuleConfig;
  /** Callback opcional al guardar con éxito */
  onSaved?: (savedConfig: PricingModuleConfig) => void;
  /** Muestra u oculta el editor de encabezado y condiciones de la hoja de cotización */
  showHeaderEditor?: boolean;
}

const SIZE_GROUP_TABS: Array<{
  key: QuoteSizeMatrixGroupKey;
  label: string;
  placeholder: string;
  hint: string;
}> = [
  {
    key: 'letters',
    label: 'Letras',
    placeholder: 'Ej: 2MCH, MMCH, 5MG...',
    hint: 'Ordenadas de menor a mayor (el primero es el más chico, ej. 2MCH → MMCH → MCH → CH → M → G...).',
  },
  {
    key: 'pants',
    label: 'Pantalones / Bombachas',
    placeholder: 'Ej: 62, 64, 70...',
    hint: 'Curva numérica par para pantalones, bombachas y mamelucos (incluye 62, 64, 66, 68...).',
  },
  {
    key: 'kids',
    label: 'Niños / Pares',
    placeholder: 'Ej: 18, 20...',
    hint: 'Curva infantil en fila 4 a la izquierda de las letras.',
  },
  {
    key: 'footwear',
    label: 'Calzado',
    placeholder: 'Ej: 47, 48...',
    hint: 'Numeración de calzado y borcegos en fila 2 de la hoja oficial.',
  },
  {
    key: 'gloves',
    label: 'Guantes / Chicos',
    placeholder: 'Ej: 31, 32...',
    hint: 'Talles chicos / guantes en fila 1 de la hoja oficial.',
  },
];

export const QuoteTemplateAndSizesEditor: React.FC<QuoteTemplateAndSizesEditorProps> = ({
  externalConfig,
  onSaved,
  showHeaderEditor = true,
}) => {
  const [liveConfig, setLiveConfig] = useState<PricingModuleConfig>(
    externalConfig || DEFAULT_PRICING_MODULE_CONFIG
  );
  const [matrices, setMatrices] = useState<QuoteSizeMatricesConfig>(() =>
    resolveQuoteSizeMatricesConfig(externalConfig || DEFAULT_PRICING_MODULE_CONFIG)
  );
  const [header, setHeader] = useState<Required<QuoteSheetHeaderConfig>>(() =>
    resolveQuoteSheetHeader(externalConfig || DEFAULT_PRICING_MODULE_CONFIG)
  );
  const [defaultValidityText, setDefaultValidityText] = useState<string>(
    (externalConfig || DEFAULT_PRICING_MODULE_CONFIG).defaultValidityText || '15 DÍAS'
  );
  const [defaultConditionsText, setDefaultConditionsText] = useState<string>(
    (externalConfig || DEFAULT_PRICING_MODULE_CONFIG).defaultConditionsText ||
      DEFAULT_PRICING_MODULE_CONFIG.defaultConditionsText
  );

  const [activeGroup, setActiveGroup] = useState<QuoteSizeMatrixGroupKey>('letters');
  const [newSizeInput, setNewSizeInput] = useState('');
  const [insertPosition, setInsertPosition] = useState<string>('end'); // 'end' | 'start' | 'before:<size>' | 'after:<size>'
  const [syncWithCatalogSizes, setSyncWithCatalogSizes] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (externalConfig) {
      setLiveConfig(externalConfig);
      setMatrices(resolveQuoteSizeMatricesConfig(externalConfig));
      setHeader(resolveQuoteSheetHeader(externalConfig));
      setDefaultValidityText(externalConfig.defaultValidityText || '15 DÍAS');
      setDefaultConditionsText(
        externalConfig.defaultConditionsText || DEFAULT_PRICING_MODULE_CONFIG.defaultConditionsText
      );
      return;
    }
    const unsub = subscribeToPricingModuleConfig((cfg) => {
      setLiveConfig(cfg);
      setMatrices(resolveQuoteSizeMatricesConfig(cfg));
      setHeader(resolveQuoteSheetHeader(cfg));
      setDefaultValidityText(cfg.defaultValidityText || '15 DÍAS');
      setDefaultConditionsText(
        cfg.defaultConditionsText || DEFAULT_PRICING_MODULE_CONFIG.defaultConditionsText
      );
    });
    return () => unsub();
  }, [externalConfig]);

  const activeGroupMeta = useMemo(
    () => SIZE_GROUP_TABS.find((t) => t.key === activeGroup) || SIZE_GROUP_TABS[0],
    [activeGroup]
  );

  const currentSizes = matrices[activeGroup] || [];

  const previewGrid = useMemo(
    () => buildExcelQuoteSizeRows({ quoteSizeMatrices: matrices }),
    [matrices]
  );

  const showToast = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 4500);
  };

  const handleAddSize = (e: React.FormEvent) => {
    e.preventDefault();
    const rawTokens = newSizeInput
      .split(/[,;]+/)
      .map((s) => normalizeQuoteSizeToken(s))
      .filter(Boolean);
    if (rawTokens.length === 0) return;

    setMatrices((prev) => {
      let nextList = [...(prev[activeGroup] || [])];
      if (insertPosition === 'start') {
        // Si ingresa "2MCH, MMCH" al principio, respetar el orden ingresado (2MCH primero, luego MMCH)
        [...rawTokens].reverse().forEach((tok) => {
          nextList = insertQuoteSize(nextList, tok, 'start');
        });
      } else if (insertPosition === 'end') {
        rawTokens.forEach((tok) => {
          nextList = insertQuoteSize(nextList, tok, 'end');
        });
      } else if (insertPosition.startsWith('before:')) {
        const anchor = insertPosition.slice('before:'.length);
        rawTokens.forEach((tok) => {
          const anchorIdx = nextList.indexOf(anchor);
          nextList = insertQuoteSize(nextList, tok, anchorIdx >= 0 ? anchorIdx : 'start');
        });
      } else if (insertPosition.startsWith('after:')) {
        const anchor = insertPosition.slice('after:'.length);
        let offset = 1;
        rawTokens.forEach((tok) => {
          const anchorIdx = nextList.indexOf(anchor);
          nextList = insertQuoteSize(nextList, tok, anchorIdx >= 0 ? anchorIdx + offset : 'end');
          offset += 1;
        });
      }
      return { ...prev, [activeGroup]: nextList };
    });
    setNewSizeInput('');
  };

  const handleMoveSize = (index: number, delta: -1 | 1) => {
    setMatrices((prev) => ({
      ...prev,
      [activeGroup]: moveQuoteSize(prev[activeGroup] || [], index, delta),
    }));
  };

  const handleRemoveSize = (size: string) => {
    if (currentSizes.length <= 1) {
      showToast('err', 'Cada curva debe conservar al menos 1 talle.');
      return;
    }
    setMatrices((prev) => ({
      ...prev,
      [activeGroup]: removeQuoteSize(prev[activeGroup] || [], size),
    }));
  };

  const handleResetDefaultSizes = () => {
    setMatrices({
      letters: [...DEFAULT_QUOTE_SIZE_MATRICES.letters],
      pants: [...DEFAULT_QUOTE_SIZE_MATRICES.pants],
      kids: [...DEFAULT_QUOTE_SIZE_MATRICES.kids],
      footwear: [...DEFAULT_QUOTE_SIZE_MATRICES.footwear],
      gloves: [...DEFAULT_QUOTE_SIZE_MATRICES.gloves],
    });
    showToast(
      'ok',
      'Curvas restauradas con 2MCH, MMCH, MCH..4MG y 36..68 (recordá guardar para sincronizar).'
    );
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      const nextConfig: PricingModuleConfig = {
        ...liveConfig,
        quoteSizeMatrices: matrices,
        quoteSheetHeader: header,
        defaultValidityText: defaultValidityText.trim() || '15 DÍAS',
        defaultConditionsText,
      };
      const res = await savePricingModuleConfig(nextConfig);
      if (!res.success) {
        showToast('err', `Error guardando plantilla de cotización: ${res.error || 'Desconocido'}`);
        return;
      }

      if (syncWithCatalogSizes) {
        const stored = getStoredSizes();
        const extraLetters = stored.letters.filter(
          (s) =>
            s.toLowerCase() === 'especial' &&
            !matrices.letters.some((m) => m.toUpperCase() === s.toUpperCase())
        );
        saveStoredSizes({
          ...stored,
          letters: [...matrices.letters, ...extraLetters],
          pants: [...matrices.pants],
          shoes: [...matrices.footwear],
        });
      }

      setLiveConfig(nextConfig);
      onSaved?.(nextConfig);
      showToast(
        'ok',
        'Plantilla de cotización y curvas de talles guardadas en la nube. Ya están activas en Cotizador, PDF y Gestión.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header + Save Action */}
      <div className="bg-white p-4 sm:p-5 rounded-xs border border-[#DCD4C9] shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-[#18231C] text-[#FDB813] rounded-xs shrink-0">
            <Ruler className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-black uppercase tracking-wider text-[#18231C]">
              Editor de Cotización & Curvas de Talles
            </h3>
            <p className="text-xs text-[#6F6860] mt-0.5">
              Agregá, quitá o reordená talles (letras y números) y editá el encabezado y condiciones de la hoja oficial de cotización. Se sincroniza en vivo con el Cotizador, el PDF y Gestión.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleResetDefaultSizes}
            className="px-3 py-2 rounded-xs border border-[#DCD4C9] bg-[#FAF8F5] hover:bg-neutral-100 text-[#6F6860] hover:text-[#18231C] text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restaurar Talles Base
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveAll}
            className="px-4 py-2 rounded-xs bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Guardando...' : 'Guardar Cotización y Talles'}
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`px-4 py-2.5 rounded-xs border text-xs font-bold flex items-center gap-2 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
              : 'bg-rose-50 border-rose-300 text-rose-900'
          }`}
        >
          <Check className="w-4 h-4 shrink-0" />
          <span>{notice.text}</span>
        </div>
      )}

      {/* Curvas de Talles Editor */}
      <div className="bg-white p-4 sm:p-5 rounded-xs border border-[#DCD4C9] shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCD4C9] pb-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {SIZE_GROUP_TABS.map((tab) => {
              const count = (matrices[tab.key] || []).length;
              const isSelected = activeGroup === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setActiveGroup(tab.key);
                    setInsertPosition('end');
                  }}
                  className={`px-3 py-1.5 rounded-xs text-xs font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                      : 'bg-[#FAF8F5] text-[#18231C] border-[#DCD4C9] hover:bg-[#ECE5DC]'
                  }`}
                >
                  {tab.label} ({count})
                </button>
              );
            })}
          </div>
          <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-[#4A453F] cursor-pointer">
            <input
              type="checkbox"
              checked={syncWithCatalogSizes}
              onChange={(e) => setSyncWithCatalogSizes(e.target.checked)}
              className="accent-[#18231C]"
            />
            <span>Sincronizar también con Talles del Catálogo y Portal</span>
          </label>
        </div>

        <p className="text-[11px] text-[#6F6860]">{activeGroupMeta.hint}</p>

        {/* Ordered Size Chips with Left / Right Reorder + Delete */}
        <div className="flex flex-wrap gap-2">
          {currentSizes.map((sz, idx) => (
            <div
              key={`${activeGroup}-${sz}`}
              className="inline-flex items-center gap-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs px-2 py-1.5 shadow-2xs"
            >
              <span className="text-[10px] font-mono text-[#8C827A] mr-0.5 select-none">
                {idx + 1}.
              </span>
              <span className="text-xs font-black font-mono text-[#18231C] px-1">{sz}</span>
              <button
                type="button"
                onClick={() => handleMoveSize(idx, -1)}
                disabled={idx === 0}
                title={`Mover ${sz} a la izquierda (más chico)`}
                aria-label={`Mover talle ${sz} a la izquierda`}
                className="p-0.5 text-[#6F6860] hover:text-[#18231C] disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed"
              >
                <ArrowLeft className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => handleMoveSize(idx, 1)}
                disabled={idx === currentSizes.length - 1}
                title={`Mover ${sz} a la derecha (más grande)`}
                aria-label={`Mover talle ${sz} a la derecha`}
                className="p-0.5 text-[#6F6860] hover:text-[#18231C] disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed"
              >
                <ArrowRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => handleRemoveSize(sz)}
                title={`Quitar talle ${sz}`}
                aria-label={`Quitar talle ${sz}`}
                className="p-0.5 ml-0.5 text-[#8C827A] hover:text-red-600 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>

        {/* Add Size Form with Position Selector */}
        <form
          onSubmit={handleAddSize}
          className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-[#ECE5DC] items-end"
        >
          <div className="sm:col-span-5">
            <label
              htmlFor="quote-new-size-input"
              className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1"
            >
              Agregar talle(s) a {activeGroupMeta.label} (podés separar por coma)
            </label>
            <input
              id="quote-new-size-input"
              type="text"
              value={newSizeInput}
              onChange={(e) => setNewSizeInput(e.target.value)}
              placeholder={activeGroupMeta.placeholder}
              className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-xs font-mono font-bold uppercase text-[#18231C] outline-none focus:border-[#18231C]"
            />
          </div>
          <div className="sm:col-span-4">
            <label
              htmlFor="quote-size-insert-pos"
              className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1"
            >
              Posición en la curva
            </label>
            <select
              id="quote-size-insert-pos"
              value={insertPosition}
              onChange={(e) => setInsertPosition(e.target.value)}
              className="w-full px-2.5 py-2 bg-white border border-[#DCD4C9] rounded-xs text-xs font-bold text-[#18231C] outline-none cursor-pointer"
            >
              <option value="end">Al final (más grande)</option>
              <option value="start">Al principio (más chico)</option>
              <optgroup label="Insertar ANTES de...">
                {currentSizes.map((sz) => (
                  <option key={`before-${sz}`} value={`before:${sz}`}>
                    Antes de {sz}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Insertar DESPUÉS de...">
                {currentSizes.map((sz) => (
                  <option key={`after-${sz}`} value={`after:${sz}`}>
                    Después de {sz}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
          <div className="sm:col-span-3">
            <button
              type="submit"
              className="w-full px-3 py-2 bg-[#B9522F] hover:bg-[#9D4223] text-white rounded-xs text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Agregar Talle
            </button>
          </div>
        </form>

        {/* Live 4-Row Excel/PDF Header Preview */}
        <div className="pt-2 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#6F6860]">
            <span>Vista Previa en Vivo · Encabezado de Talles en Hoja de Cotización / PDF</span>
            <span className="font-mono text-[#18231C]">{previewGrid.colCount} columnas</span>
          </div>
          <div className="overflow-x-auto border border-[#DCD4C9] rounded-xs bg-white p-2">
            <table className="w-full border-collapse text-[9px] font-mono">
              <tbody>
                {[
                  { label: 'Guantes', row: previewGrid.row1, dark: false },
                  { label: 'Calzado', row: previewGrid.row2, dark: false },
                  { label: 'Pantalones', row: previewGrid.row3, dark: false },
                  { label: 'Niños + Letras', row: previewGrid.row4, dark: true },
                ].map((r) => (
                  <tr key={r.label}>
                    <td className="px-2 py-1 text-[9px] font-sans font-bold uppercase text-[#6F6860] bg-[#FAF8F5] border border-[#DCD4C9] whitespace-nowrap w-28">
                      {r.label}
                    </td>
                    {r.row.map((cell, cIdx) => (
                      <td
                        key={`${r.label}-${cIdx}`}
                        className={`px-1 py-1 text-center font-bold border whitespace-nowrap min-w-[28px] ${
                          r.dark
                            ? 'bg-[#111111] text-white border-[#383838]'
                            : cell
                              ? 'bg-[#333333] text-white border-[#707070]'
                              : 'bg-white border-[#ECE5DC]'
                        }`}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Sheet Header, Signatures & Default Conditions Editor */}
      {showHeaderEditor && (
        <div className="bg-white p-4 sm:p-5 rounded-xs border border-[#DCD4C9] shadow-2xs space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-[#DCD4C9] pb-2.5">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#B9522F]" />
              <h4 className="text-xs font-black uppercase tracking-wider text-[#18231C]">
                Datos de Encabezado, Firmas y Condiciones de la Cotización
              </h4>
            </div>
            <button
              type="button"
              onClick={() => {
                setHeader({ ...DEFAULT_QUOTE_SHEET_HEADER });
                setDefaultValidityText(DEFAULT_PRICING_MODULE_CONFIG.defaultValidityText);
                setDefaultConditionsText(DEFAULT_PRICING_MODULE_CONFIG.defaultConditionsText);
              }}
              className="text-[11px] font-bold text-[#6F6860] hover:text-[#18231C] underline cursor-pointer"
            >
              Restaurar textos base
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                Título / Razón Social
              </label>
              <input
                type="text"
                value={header.companyTitle}
                onChange={(e) => setHeader((p) => ({ ...p, companyTitle: e.target.value }))}
                className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs font-bold bg-[#FAF8F5]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                Direcciones de Sucursales
              </label>
              <input
                type="text"
                value={header.addressesLine}
                onChange={(e) => setHeader((p) => ({ ...p, addressesLine: e.target.value }))}
                className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-[#FAF8F5]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                Teléfonos / WhatsApp
              </label>
              <input
                type="text"
                value={header.phonesLine}
                onChange={(e) => setHeader((p) => ({ ...p, phonesLine: e.target.value }))}
                className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-[#FAF8F5]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                Email Comercial
              </label>
              <input
                type="text"
                value={header.emailLine}
                onChange={(e) => setHeader((p) => ({ ...p, emailLine: e.target.value }))}
                className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-[#FAF8F5]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                Validez por Defecto
              </label>
              <input
                type="text"
                value={defaultValidityText}
                onChange={(e) => setDefaultValidityText(e.target.value)}
                className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs font-bold bg-[#FAF8F5]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                Etiqueta Firma Izquierda
              </label>
              <input
                type="text"
                value={header.sellerSignatureLabel}
                onChange={(e) =>
                  setHeader((p) => ({ ...p, sellerSignatureLabel: e.target.value }))
                }
                className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-[#FAF8F5]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                Etiqueta Firma Derecha
              </label>
              <input
                type="text"
                value={header.clientSignatureLabel}
                onChange={(e) =>
                  setHeader((p) => ({ ...p, clientSignatureLabel: e.target.value }))
                }
                className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-[#FAF8F5]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
              Condiciones Comerciales por Defecto (Pie de Hoja)
            </label>
            <textarea
              rows={3}
              value={defaultConditionsText}
              onChange={(e) => setDefaultConditionsText(e.target.value)}
              className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs text-xs bg-[#FAF8F5] text-[#18231C]"
            />
          </div>
        </div>
      )}
    </div>
  );
};
