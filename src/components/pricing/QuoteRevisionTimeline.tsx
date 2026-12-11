import React from 'react';
import { History, PlusCircle, MinusCircle, RefreshCw, FileEdit, Building2, Calculator, ShieldAlert } from 'lucide-react';
import { PriceQuoteRevisionEntry } from '../../types';

interface QuoteRevisionTimelineProps {
  revisions?: PriceQuoteRevisionEntry[];
  currentVersion?: number;
  compact?: boolean;
}

function formatMoney(val: number): string {
  return `$${Math.round(Number(val) || 0).toLocaleString('es-AR')}`;
}

function formatRevDate(iso?: string): string {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
    return d.toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 16);
  }
}

export const QuoteRevisionTimeline: React.FC<QuoteRevisionTimelineProps> = ({
  revisions,
  currentVersion = 1,
  compact = false,
}) => {
  const list = Array.isArray(revisions) ? revisions : [];

  if (list.length === 0) {
    return (
      <div className="p-3 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[11px] text-[#6F6860] flex items-center gap-2">
        <History className="w-3.5 h-3.5 text-[#8C827A] shrink-0" />
        <span>
          Versión original <strong>v{currentVersion}</strong> — todavía no registra modificaciones posteriores.
        </span>
      </div>
    );
  }

  return (
    <div className={`space-y-2.5 ${compact ? 'max-h-64 overflow-y-auto pr-1' : ''}`}>
      {list.map((rev) => {
        const deltaTotal = (rev.newTotal || 0) - (rev.previousTotal || 0);
        const deltaUnits = (rev.newUnits || 0) - (rev.previousUnits || 0);
        const isFromCompany = rev.source === 'ficha_empresa';
        const wentToControl =
          rev.newStatus === 'pendiente_aprobacion' && rev.previousStatus !== 'pendiente_aprobacion';

        return (
          <div
            key={rev.id}
            className="bg-white border border-[#DCD4C9] rounded-xs p-3 space-y-2 shadow-2xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECE5DC] pb-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="px-1.5 py-0.5 rounded-xs bg-[#18231C] text-[#FDB813] font-mono font-black text-[10px]">
                  v{rev.version}
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs text-[10px] font-bold border ${
                    isFromCompany
                      ? 'bg-indigo-50 text-indigo-900 border-indigo-200'
                      : 'bg-amber-50 text-amber-900 border-amber-200'
                  }`}
                >
                  {isFromCompany ? (
                    <Building2 className="w-2.5 h-2.5" />
                  ) : (
                    <Calculator className="w-2.5 h-2.5" />
                  )}
                  {isFromCompany ? 'Ficha de Empresa' : 'Cotizador'}
                </span>
                <span className="text-[11px] font-bold text-[#18231C]">{rev.editedBy}</span>
                <span className="text-[10px] font-mono text-[#6F6860]">{formatRevDate(rev.editedAt)}</span>
                {wentToControl && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs text-[10px] font-bold bg-amber-100 text-amber-950 border border-amber-300">
                    <ShieldAlert className="w-2.5 h-2.5" />
                    Re-enviada a Control
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
                <span className="text-[#6F6860]">
                  {rev.previousUnits} → <strong className="text-[#18231C]">{rev.newUnits} u.</strong>
                  {deltaUnits !== 0 && (
                    <span className={`ml-1 font-bold ${deltaUnits > 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      ({deltaUnits > 0 ? `+${deltaUnits}` : deltaUnits})
                    </span>
                  )}
                </span>
                <span className="text-[#DCD4C9]">|</span>
                <span className="text-[#6F6860]">
                  {formatMoney(rev.previousTotal)} →{' '}
                  <strong className="text-[#18231C]">{formatMoney(rev.newTotal)}</strong>
                  {deltaTotal !== 0 && (
                    <span className={`ml-1 font-bold ${deltaTotal > 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      ({deltaTotal > 0 ? `+${formatMoney(deltaTotal)}` : `-${formatMoney(Math.abs(deltaTotal))}`})
                    </span>
                  )}
                </span>
              </div>
            </div>

            {rev.reason && (
              <div className="text-[11px] italic text-[#4A453F] bg-[#FAF8F5] border-l-2 border-[#FDB813] px-2.5 py-1">
                Motivo: "{rev.reason}"
              </div>
            )}

            <ul className="space-y-1">
              {(rev.changes || []).map((chg, idx) => {
                const style =
                  chg.type === 'added'
                    ? { icon: <PlusCircle className="w-3 h-3 text-emerald-600 shrink-0" />, cls: 'text-emerald-900 bg-emerald-50/60' }
                    : chg.type === 'removed'
                      ? { icon: <MinusCircle className="w-3 h-3 text-rose-600 shrink-0" />, cls: 'text-rose-900 bg-rose-50/60' }
                      : chg.type === 'qty_changed'
                        ? { icon: <RefreshCw className="w-3 h-3 text-amber-700 shrink-0" />, cls: 'text-amber-950 bg-amber-50/60' }
                        : { icon: <FileEdit className="w-3 h-3 text-slate-600 shrink-0" />, cls: 'text-slate-800 bg-slate-50' };
                return (
                  <li
                    key={`${rev.id}-${idx}`}
                    className={`flex items-center gap-1.5 text-[11px] px-2 py-1 rounded-xs ${style.cls}`}
                  >
                    {style.icon}
                    <span>{chg.summary}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
};
