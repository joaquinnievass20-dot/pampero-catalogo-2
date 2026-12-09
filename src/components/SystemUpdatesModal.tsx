import React, { useEffect } from 'react';
import {
  CURRENT_APP_VERSION,
  CURRENT_RELEASE_DATE,
  SYSTEM_CHANGELOG,
  markSystemUpdateAsSeen,
} from '../utils/systemChangelog';
import { Calendar, CheckCircle2, Sparkles, X } from 'lucide-react';

interface SystemUpdatesModalProps {
  open: boolean;
  onClose: () => void;
}

export const SystemUpdatesModal: React.FC<SystemUpdatesModalProps> = ({
  open,
  onClose,
}) => {
  useEffect(() => {
    if (open) {
      markSystemUpdateAsSeen();
    }
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[88vh] bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="bg-[#18231C] text-[#F5F2EC] px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-[#FDB813] text-[#18231C] text-[10px] font-black uppercase tracking-widest">
                <Sparkles className="w-3 h-3" />
                <span>Actualización {CURRENT_APP_VERSION}</span>
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-neutral-300 font-semibold tabular-nums">
                <Calendar className="w-3 h-3 text-[#FDB813]" />
                <span>Publicado: {CURRENT_RELEASE_DATE}</span>
              </span>
            </div>
            <h2 className="font-display font-bold text-lg sm:text-xl uppercase tracking-wider text-white mt-1">
              Novedades del Sistema Pampero
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xs bg-white/10 hover:bg-white/20 text-white cursor-pointer transition-colors shrink-0"
            title="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Release Timeline */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {SYSTEM_CHANGELOG.map((release, idx) => {
            const isLatest = idx === 0;
            return (
              <section
                key={release.version}
                className={`rounded-xs border bg-white shadow-2xs overflow-hidden ${
                  isLatest ? 'border-[#18231C]' : 'border-[#DCD4C9]'
                }`}
              >
                <div
                  className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${
                    isLatest
                      ? 'bg-[#18231C]/5 border-[#DCD4C9]'
                      : 'bg-[#FAF8F5] border-[#ECE5DC]'
                  }`}
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`px-2 py-0.5 rounded-xs text-[11px] font-mono font-black uppercase tracking-wider ${
                        isLatest
                          ? 'bg-[#18231C] text-[#FDB813]'
                          : 'bg-[#ECE5DC] text-[#18231C]'
                      }`}
                    >
                      {release.version}
                    </span>
                    {isLatest && (
                      <span className="px-2 py-0.5 rounded-xs bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-black uppercase tracking-wider">
                        Versión Actual
                      </span>
                    )}
                    <h3 className="text-sm font-black uppercase tracking-wide text-[#18231C]">
                      {release.title}
                    </h3>
                  </div>
                  <span className="text-[11px] font-mono font-semibold text-[#6F6860] tabular-nums">
                    {release.date}
                  </span>
                </div>

                <div className="p-4 space-y-3">
                  <p className="text-xs text-[#4A453F] leading-relaxed">
                    {release.summary}
                  </p>

                  <div className="grid grid-cols-1 gap-2.5">
                    {release.highlights.map((item, i) => (
                      <div
                        key={`${release.version}_${i}`}
                        className="p-3 rounded-xs bg-[#FAF8F5] border border-[#ECE5DC] flex items-start gap-2.5"
                      >
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-1.5 py-0.5 rounded-xs bg-white border border-[#DCD4C9] text-[10px] font-black uppercase tracking-wider text-[#B9522F]">
                              {item.area}
                            </span>
                            <span className="text-xs font-bold text-[#18231C]">
                              {item.title}
                            </span>
                          </div>
                          <p className="text-xs text-[#6F6860] mt-1 leading-relaxed">
                            {item.detail}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-white border-t border-[#DCD4C9] flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-[#6F6860] font-medium">
            Pampero Gran Mendoza · Versión activa <strong className="text-[#18231C]">{CURRENT_APP_VERSION}</strong>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xs bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-black uppercase tracking-wider cursor-pointer transition-colors"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
};
