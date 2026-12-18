import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export interface ActionDropdownItem {
  id: string;
  label: string;
  onClick: () => void;
  icon?: React.ReactNode;
  badge?: string | number;
  tone?: 'default' | 'accent' | 'danger' | 'success';
  disabled?: boolean;
  dividerBefore?: boolean;
  title?: string;
}

interface ActionDropdownMenuProps {
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
  items: ActionDropdownItem[];
  variant?: 'neutral' | 'dark' | 'accent';
  align?: 'left' | 'right';
  disabled?: boolean;
  className?: string;
}

/**
 * Menú desplegable agrupado con estética Pampero para reducir sobrecarga de botones
 * en todas las barras de herramientas internas.
 */
export const ActionDropdownMenu: React.FC<ActionDropdownMenuProps> = ({
  label,
  icon,
  badge,
  items,
  variant = 'neutral',
  align = 'right',
  disabled = false,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (items.length === 0) return null;

  const triggerCls =
    variant === 'dark'
      ? 'bg-[#18231C] hover:bg-[#24362B] text-white border-[#18231C]'
      : variant === 'accent'
        ? 'bg-[#FDB813] hover:bg-amber-400 text-[#18231C] border-[#18231C]/30'
        : 'bg-[#FAF8F5] hover:bg-[#ECE5DC] text-[#18231C] border-[#DCD4C9]';

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        disabled={disabled}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`px-2.5 py-1.5 rounded-xs border text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${triggerCls}`}
      >
        {icon}
        <span>{label}</span>
        {badge !== undefined && badge !== '' && badge !== 0 && (
          <span className="px-1.5 py-0.5 rounded-xs bg-[#FDB813] text-[#18231C] text-[9px] font-mono font-black leading-none tabular-nums">
            {badge}
          </span>
        )}
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} mt-1.5 min-w-[230px] bg-white border border-[#18231C] rounded-xs shadow-xl z-[130] py-1 text-xs`}
        >
          {items.map((item) => {
            const toneCls =
              item.tone === 'danger'
                ? 'text-rose-700 hover:bg-rose-50'
                : item.tone === 'accent'
                  ? 'text-[#9A4B16] hover:bg-amber-50'
                  : item.tone === 'success'
                    ? 'text-emerald-800 hover:bg-emerald-50'
                    : 'text-[#18231C] hover:bg-[#FAF8F5]';
            return (
              <React.Fragment key={item.id}>
                {item.dividerBefore && <div className="my-1 border-t border-[#ECE5DC]" />}
                <button
                  type="button"
                  disabled={item.disabled}
                  title={item.title}
                  onClick={() => {
                    if (item.disabled) return;
                    setOpen(false);
                    item.onClick();
                  }}
                  className={`w-full px-3 py-2 text-left font-bold flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${toneCls}`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge !== undefined && item.badge !== '' && item.badge !== 0 && (
                    <span className="px-1.5 py-0.5 rounded-xs bg-[#18231C] text-[#FDB813] text-[10px] font-mono font-black leading-none tabular-nums shrink-0">
                      {item.badge}
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
};
