import React, { useState, useEffect } from 'react';
import { ReceivedQuote } from '../../types';
import { QuoteTemplateAndSizesEditor } from './QuoteTemplateAndSizesEditor';
import {
  ShoppingBag,
  Search,
  User,
  MapPin,
  RefreshCw,
  Building2,
  MessageCircle,
  Copy,
  Check,
  Ruler,
  Edit3,
  Save,
  Trash2,
  Plus,
} from 'lucide-react';

export const AdminQuotesTab: React.FC = () => {
  const [subTab, setSubTab] = useState<'template_sizes' | 'inbox'>('template_sizes');
  const [quotes, setQuotes] = useState<ReceivedQuote[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedQuote, setSelectedQuote] = useState<ReceivedQuote | null>(null);
  const [isEditingSelected, setIsEditingSelected] = useState(false);
  const [editDraft, setEditDraft] = useState<ReceivedQuote | null>(null);
  const [copied, setCopied] = useState(false);

  const fetchQuotes = async () => {
    setLoading(true);
    try {
      const local = localStorage.getItem('pampero_received_quotes');
      if (local) {
        setQuotes(JSON.parse(local));
      }
    } catch {}
    setLoading(false);
  };

  useEffect(() => {
    fetchQuotes();
  }, []);

  const filteredQuotes = quotes.filter((q) => {
    const s = search.toLowerCase();
    return (
      (q.id || '').toLowerCase().includes(s) ||
      (q.clientName || '').toLowerCase().includes(s) ||
      (q.clientEmail || '').toLowerCase().includes(s) ||
      (q.clientPhone || '').toLowerCase().includes(s) ||
      (q.clientAddress || '').toLowerCase().includes(s)
    );
  });

  const totalRevenue = quotes.reduce((acc, q) => acc + (q.totalEstimated || 0), 0);
  const totalUnits = quotes.reduce((acc, q) => acc + (q.totalUnits || 0), 0);

  const openQuoteModal = (q: ReceivedQuote, startEditing = false) => {
    setSelectedQuote(q);
    if (startEditing) {
      setEditDraft(JSON.parse(JSON.stringify(q)));
      setIsEditingSelected(true);
    } else {
      setEditDraft(null);
      setIsEditingSelected(false);
    }
  };

  const handleSaveEditedQuote = () => {
    if (!editDraft) return;
    const normalizedItems = (editDraft.items || []).map((it: any) => ({
      ...it,
      quantity: Math.max(1, Number(it.quantity) || 1),
      unitPrice: Math.max(0, Number(it.unitPrice ?? it.product?.price ?? 0) || 0),
    }));
    const totalUnitsCalc = normalizedItems.reduce((acc: number, it: any) => acc + (Number(it.quantity) || 0), 0);
    const totalEstCalc = normalizedItems.reduce(
      (acc: number, it: any) => acc + (Number(it.unitPrice ?? it.product?.price ?? 0) || 0) * (Number(it.quantity) || 0),
      0
    );
    const updatedQuote: ReceivedQuote = {
      ...editDraft,
      items: normalizedItems,
      totalUnits: totalUnitsCalc,
      totalEstimated: totalEstCalc,
    };
    const nextList = quotes.map((q) => (q.id === updatedQuote.id ? updatedQuote : q));
    setQuotes(nextList);
    try {
      localStorage.setItem('pampero_received_quotes', JSON.stringify(nextList));
    } catch {}
    setSelectedQuote(updatedQuote);
    setEditDraft(null);
    setIsEditingSelected(false);
  };

  const handleCopyQuoteSummary = (q: ReceivedQuote) => {
    let text = `COTIZACIÓN #${q.id}\nCliente: ${q.clientName}\nEmail: ${q.clientEmail}\nTel: ${q.clientPhone}\nDirección: ${q.clientAddress}\n\nARTÍCULOS:\n`;
    q.items?.forEach((it: any, idx) => {
      const pName = it.name || it.product?.name || 'Artículo';
      const pCode = it.code || it.product?.code || '-';
      const pSize = it.size || it.selectedSize || '-';
      const pColor = it.color || it.selectedColor || '-';
      const pPrice = it.unitPrice || it.product?.price || 0;
      text += `${idx + 1}. ${pName} (${pCode}) - ${it.quantity} un. - Talle: ${pSize} | Color: ${pColor} - $${pPrice.toLocaleString('es-AR')}\n`;
    });
    text += `\nTOTAL ESTIMADO: $${(q.totalEstimated || 0).toLocaleString('es-AR')}`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="p-4 sm:p-6 space-y-5">
      {/* Sub-navigation: Editor de Plantilla & Talles vs Bandeja Web */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#DCD4C9] pb-3">
        <button
          type="button"
          onClick={() => setSubTab('template_sizes')}
          className={`px-4 py-2 rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-2 border transition-colors cursor-pointer ${
            subTab === 'template_sizes'
              ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
              : 'bg-white text-[#18231C] border-[#DCD4C9] hover:bg-[#FAF8F5]'
          }`}
        >
          <Ruler className="w-4 h-4" />
          Editar Cotización & Curvas de Talles
        </button>
        <button
          type="button"
          onClick={() => setSubTab('inbox')}
          className={`px-4 py-2 rounded-xs text-xs font-black uppercase tracking-wider flex items-center gap-2 border transition-colors cursor-pointer ${
            subTab === 'inbox'
              ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
              : 'bg-white text-[#18231C] border-[#DCD4C9] hover:bg-[#FAF8F5]'
          }`}
        >
          <ShoppingBag className="w-4 h-4" />
          Bandeja de Solicitudes Web ({quotes.length})
        </button>
      </div>

      {subTab === 'template_sizes' ? (
        <QuoteTemplateAndSizesEditor showHeaderEditor={true} />
      ) : (
        <div className="space-y-6">
          {/* Header */}
          <div className="bg-white p-5 rounded-xs border border-[#DCD4C9] shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 bg-[#18231C] text-[#F5F2EC] rounded-xs shrink-0 mt-0.5">
                <ShoppingBag className="w-6 h-6 text-[#B9522F]" />
              </div>
              <div>
                <h3 className="font-bold text-base text-[#18231C] uppercase tracking-wider">
                  Bandeja de Cotizaciones Recibidas
                </h3>
                <p className="text-xs text-[#6F6860] mt-0.5">
                  Todas las solicitudes enviadas automáticamente por los clientes a <strong>ventas@pamperomaipu.com.ar</strong> quedan registradas aquí y pueden editarse.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={fetchQuotes}
              disabled={loading}
              className="px-4 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#B9522F] ${loading ? 'animate-spin' : ''}`} />
              Actualizar Lista
            </button>
          </div>

          {/* Metrics overview */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white p-4 rounded-xs border border-[#DCD4C9] shadow-2xs">
              <span className="text-[10px] uppercase font-bold text-[#6F6860]">Cotizaciones Totales</span>
              <div className="text-2xl font-bold font-display text-[#18231C] mt-1">{quotes.length}</div>
            </div>
            <div className="bg-white p-4 rounded-xs border border-[#DCD4C9] shadow-2xs">
              <span className="text-[10px] uppercase font-bold text-[#6F6860]">Prendas Solicitadas</span>
              <div className="text-2xl font-bold font-display text-[#B9522F] mt-1">{totalUnits} un.</div>
            </div>
            <div className="bg-white p-4 rounded-xs border border-[#DCD4C9] shadow-2xs">
              <span className="text-[10px] uppercase font-bold text-[#6F6860]">Monto Estimado en Cartera</span>
              <div className="text-2xl font-bold font-display text-emerald-700 mt-1">
                ${totalRevenue.toLocaleString('es-AR')}
              </div>
            </div>
          </div>

          {/* Quotes list */}
          <div className="bg-white p-5 rounded-xs border border-[#DCD4C9] shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-[#6F6860] absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Buscar por cliente, cotización, email o dirección..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs bg-[#FAF8F5] rounded-xs border border-[#DCD4C9] outline-none"
                />
              </div>
              <span className="text-xs font-bold text-[#6F6860] uppercase">
                {filteredQuotes.length} cotizaciones
              </span>
            </div>

            <div className="overflow-x-auto border border-[#DCD4C9] rounded-xs">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAF8F5] text-[#18231C] uppercase font-bold tracking-wider border-b border-[#DCD4C9]">
                  <tr>
                    <th className="p-3">ID / Fecha</th>
                    <th className="p-3">Cliente</th>
                    <th className="p-3">Contacto</th>
                    <th className="p-3 text-center">Prendas</th>
                    <th className="p-3 text-right">Total Estimado</th>
                    <th className="p-3 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCD4C9]">
                  {filteredQuotes.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-10 text-center text-[#6F6860]">
                        No hay cotizaciones registradas aún. Cuando los clientes envíen solicitudes desde el catálogo, aparecerán aquí automáticamente.
                      </td>
                    </tr>
                  ) : (
                    filteredQuotes.map((q) => (
                      <tr key={q.id} className="hover:bg-[#FAF8F5]">
                        <td className="p-3 font-mono">
                          <div className="font-bold text-[#18231C]">{q.id}</div>
                          <div className="text-[10px] text-[#6F6860]">{q.date}</div>
                        </td>
                        <td className="p-3 font-bold text-[#18231C]">
                          <div className="flex items-center gap-1.5">
                            {q.clientType === 'empresa' ? (
                              <Building2 className="w-3.5 h-3.5 text-amber-600" />
                            ) : (
                              <User className="w-3.5 h-3.5 text-emerald-600" />
                            )}
                            <span>{q.clientName}</span>
                          </div>
                          {q.clientAddress && (
                            <div className="text-[10px] text-[#6F6860] font-normal flex items-center gap-1 mt-0.5">
                              <MapPin className="w-3 h-3 text-[#B9522F]" />
                              {q.clientAddress}
                            </div>
                          )}
                        </td>
                        <td className="p-3">
                          <div className="text-[#18231C]">{q.clientEmail}</div>
                          <div className="text-[10px] text-[#6F6860]">{q.clientPhone || 'Sin teléfono'}</div>
                        </td>
                        <td className="p-3 text-center font-bold text-[#B9522F]">
                          {q.totalUnits} un.
                        </td>
                        <td className="p-3 text-right font-bold text-emerald-700">
                          ${(q.totalEstimated || 0).toLocaleString('es-AR')}
                        </td>
                        <td className="p-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openQuoteModal(q, true)}
                              className="px-2.5 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => openQuoteModal(q, false)}
                              className="px-3 py-1 bg-[#18231C] hover:bg-black text-white rounded-xs font-bold text-[11px] transition-colors cursor-pointer"
                            >
                              Ver Detalle
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Quote Detail / Edit Modal */}
      {selectedQuote && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xl max-w-2xl w-full overflow-hidden flex flex-col max-h-[90vh]">
            <div className="bg-[#18231C] px-6 py-4 flex items-center justify-between text-white">
              <div>
                <h4 className="font-display text-base uppercase tracking-wider font-bold">
                  {isEditingSelected ? 'Editar ' : ''}Cotización #{selectedQuote.id}
                </h4>
                <p className="text-[11px] text-[#DCD4C9]/70">
                  Fecha: {selectedQuote.date} · Destinatario: ventas@pamperomaipu.com.ar
                </p>
              </div>
              <div className="flex items-center gap-2">
                {!isEditingSelected && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditDraft(JSON.parse(JSON.stringify(selectedQuote)));
                      setIsEditingSelected(true);
                    }}
                    className="px-2.5 py-1 bg-[#FDB813] text-[#18231C] rounded-xs text-[11px] font-black uppercase flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                    Editar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedQuote(null);
                    setIsEditingSelected(false);
                    setEditDraft(null);
                  }}
                  className="text-white/60 hover:text-white cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>

            {isEditingSelected && editDraft ? (
              <div className="p-6 overflow-y-auto space-y-4 text-xs">
                <div className="p-4 bg-[#FAF8F5] rounded-xs border border-[#DCD4C9] space-y-3">
                  <h5 className="font-bold uppercase tracking-wider text-[#18231C]">Datos del Cliente</h5>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-0.5">Nombre / Razón Social</label>
                      <input
                        type="text"
                        value={editDraft.clientName || ''}
                        onChange={(e) => setEditDraft({ ...editDraft, clientName: e.target.value })}
                        className="w-full px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-0.5">Email</label>
                      <input
                        type="text"
                        value={editDraft.clientEmail || ''}
                        onChange={(e) => setEditDraft({ ...editDraft, clientEmail: e.target.value })}
                        className="w-full px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-0.5">Teléfono</label>
                      <input
                        type="text"
                        value={editDraft.clientPhone || ''}
                        onChange={(e) => setEditDraft({ ...editDraft, clientPhone: e.target.value })}
                        className="w-full px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-0.5">Dirección</label>
                      <input
                        type="text"
                        value={editDraft.clientAddress || ''}
                        onChange={(e) => setEditDraft({ ...editDraft, clientAddress: e.target.value })}
                        className="w-full px-2.5 py-1.5 bg-white border border-[#DCD4C9] rounded-xs"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h5 className="font-bold uppercase tracking-wider text-[#18231C]">Artículos</h5>
                    <button
                      type="button"
                      onClick={() =>
                        setEditDraft({
                          ...editDraft,
                          items: [
                            ...(editDraft.items || []),
                            { name: 'Nuevo artículo', code: '', size: 'M', color: 'Estándar', quantity: 1, unitPrice: 0 } as any,
                          ],
                        })
                      }
                      className="px-2.5 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Sumar ítem
                    </button>
                  </div>
                  <div className="space-y-2">
                    {(editDraft.items || []).map((it: any, idx: number) => (
                      <div key={idx} className="p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs grid grid-cols-12 gap-2 items-center">
                        <input
                          type="text"
                          value={it.name || it.product?.name || ''}
                          onChange={(e) => {
                            const items = [...editDraft.items];
                            items[idx] = { ...it, name: e.target.value };
                            setEditDraft({ ...editDraft, items });
                          }}
                          placeholder="Artículo"
                          className="col-span-4 px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-bold"
                        />
                        <input
                          type="text"
                          value={it.size || it.selectedSize || ''}
                          onChange={(e) => {
                            const items = [...editDraft.items];
                            items[idx] = { ...it, size: e.target.value, selectedSize: e.target.value };
                            setEditDraft({ ...editDraft, items });
                          }}
                          placeholder="Talle"
                          className="col-span-2 px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs font-mono text-center"
                        />
                        <input
                          type="text"
                          value={it.color || it.selectedColor || ''}
                          onChange={(e) => {
                            const items = [...editDraft.items];
                            items[idx] = { ...it, color: e.target.value, selectedColor: e.target.value };
                            setEditDraft({ ...editDraft, items });
                          }}
                          placeholder="Color"
                          className="col-span-2 px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs"
                        />
                        <input
                          type="number"
                          min={1}
                          value={it.quantity || 1}
                          onChange={(e) => {
                            const items = [...editDraft.items];
                            items[idx] = { ...it, quantity: Math.max(1, Number(e.target.value) || 1) };
                            setEditDraft({ ...editDraft, items });
                          }}
                          className="col-span-1 px-1.5 py-1 bg-white border border-[#DCD4C9] rounded-xs text-center font-mono font-bold"
                        />
                        <input
                          type="number"
                          min={0}
                          value={it.unitPrice ?? it.product?.price ?? 0}
                          onChange={(e) => {
                            const items = [...editDraft.items];
                            items[idx] = { ...it, unitPrice: Math.max(0, Number(e.target.value) || 0) };
                            setEditDraft({ ...editDraft, items });
                          }}
                          className="col-span-2 px-2 py-1 bg-white border border-[#DCD4C9] rounded-xs text-right font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const items = editDraft.items.filter((_, i) => i !== idx);
                            setEditDraft({ ...editDraft, items });
                          }}
                          className="col-span-1 p-1 text-red-600 hover:text-red-800 flex justify-center cursor-pointer"
                          title="Quitar ítem"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">Observaciones</label>
                  <textarea
                    rows={3}
                    value={editDraft.observations || ''}
                    onChange={(e) => setEditDraft({ ...editDraft, observations: e.target.value })}
                    className="w-full p-2.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DCD4C9]">
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditingSelected(false);
                      setEditDraft(null);
                    }}
                    className="px-4 py-2 bg-[#FAF8F5] border border-[#DCD4C9] text-[#18231C] rounded-xs font-bold text-xs cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveEditedQuote}
                    className="px-4 py-2 bg-[#18231C] hover:bg-black text-[#FDB813] rounded-xs font-black uppercase text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Guardar Cambios
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-6 overflow-y-auto space-y-4 text-xs">
                {/* Client info */}
                <div className="p-4 bg-[#FAF8F5] rounded-xs border border-[#DCD4C9] space-y-2">
                  <h5 className="font-bold uppercase tracking-wider text-[#18231C] flex items-center gap-2">
                    <User className="w-4 h-4 text-[#B9522F]" />
                    Datos del Cliente
                  </h5>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[#4A453F]">
                    <div><strong>Nombre/Razón Social:</strong> {selectedQuote.clientName}</div>
                    <div><strong>Tipo de Cuenta:</strong> {selectedQuote.clientType}</div>
                    <div><strong>Email:</strong> {selectedQuote.clientEmail}</div>
                    <div><strong>Teléfono:</strong> {selectedQuote.clientPhone || '-'}</div>
                    <div className="sm:col-span-2">
                      <strong>Dirección:</strong> {selectedQuote.clientAddress || 'No especificada'}
                    </div>
                  </div>
                </div>

                {/* Items List */}
                <div className="space-y-2">
                  <h5 className="font-bold uppercase tracking-wider text-[#18231C]">
                    Artículos Solicitados ({selectedQuote.totalUnits} un.)
                  </h5>
                  <div className="border border-[#DCD4C9] rounded-xs divide-y divide-[#DCD4C9]">
                    {selectedQuote.items?.map((it: any, idx) => {
                      const name = it.name || it.product?.name || 'Artículo';
                      const code = it.code || it.product?.code || '-';
                      const size = it.size || it.selectedSize || 'Estándar';
                      const color = it.color || it.selectedColor || 'Estándar';
                      const price = it.unitPrice || it.product?.price || 0;
                      return (
                        <div key={idx} className="p-3 flex items-center justify-between">
                          <div>
                            <div className="font-bold text-[#18231C]">
                              {name} ({code})
                            </div>
                            <div className="text-[11px] text-[#6F6860] mt-0.5">
                              Talle: <span className="font-bold">{size}</span> ·{' '}
                              Color: <span className="font-bold">{color}</span> ·{' '}
                              Cantidad: <span className="font-bold">{it.quantity} un.</span>
                            </div>
                          </div>
                          <div className="text-right font-bold text-[#18231C]">
                            ${(price * it.quantity).toLocaleString('es-AR')}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Observations if any */}
                {selectedQuote.observations && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xs text-[#4A453F]">
                    <strong className="block text-[#18231C] mb-1 uppercase font-bold text-[10px]">
                      Observaciones del Cliente:
                    </strong>
                    {selectedQuote.observations}
                  </div>
                )}

                {/* Totals */}
                <div className="p-4 bg-[#18231C] text-white rounded-xs flex items-center justify-between">
                  <div>
                    <div className="text-[10px] uppercase font-bold text-[#DCD4C9]/70">Total Estimado</div>
                    <div className="text-xs text-[#DCD4C9]/60">{selectedQuote.totalUnits} prendas totales</div>
                  </div>
                  <div className="text-xl font-bold font-display text-emerald-400">
                    ${(selectedQuote.totalEstimated || 0).toLocaleString('es-AR')}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                  {selectedQuote.clientPhone && (
                    <a
                      href={`https://wa.me/${selectedQuote.clientPhone.replace(/\D/g, '')}?text=Hola%20${encodeURIComponent(selectedQuote.clientName)},%20te%20escribimos%20de%20Pampero%20Gran%20Mendoza%20por%20tu%20cotización%20%23${selectedQuote.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xs font-bold text-xs flex items-center gap-1.5"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Contactar por WhatsApp
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => handleCopyQuoteSummary(selectedQuote)}
                    className="px-4 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? '¡Copiado!' : 'Copiar Resumen'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
