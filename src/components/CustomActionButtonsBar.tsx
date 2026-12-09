import React from 'react';
import { ModuleCustomButton } from '../types';
import {
  buildSafeExternalUrl,
  buildWhatsAppHref,
  dispatchInternalModuleNavigate,
} from '../utils/customOrderHelpers';
import { ArrowUpRight, Compass, ExternalLink, MessageCircle } from 'lucide-react';

interface CustomActionButtonsBarProps {
  buttons?: ModuleCustomButton[];
  fallbackWhatsapp?: string;
  onDarkBackground?: boolean;
  compact?: boolean;
  className?: string;
}

export const CustomActionButtonsBar: React.FC<CustomActionButtonsBarProps> = ({
  buttons,
  fallbackWhatsapp,
  onDarkBackground = false,
  compact = true,
  className = '',
}) => {
  const visibleButtons = (buttons || []).filter(
    (b) => b && b.visible !== false && String(b.label || '').trim().length > 0
  );

  if (visibleButtons.length === 0) return null;

  const sizeClass = compact
    ? 'px-3 py-1.5 text-[11px]'
    : 'px-3.5 py-2 text-xs';

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {visibleButtons.map((btn) => {
        const styleMode = btn.style || 'primary';
        const defaultBg =
          styleMode === 'outline'
            ? 'transparent'
            : styleMode === 'secondary'
              ? onDarkBackground
                ? 'rgba(255,255,255,0.12)'
                : '#FAF8F5'
              : '#18231C';
        const defaultText =
          styleMode === 'outline'
            ? onDarkBackground
              ? '#FFFFFF'
              : '#18231C'
            : styleMode === 'secondary'
              ? onDarkBackground
                ? '#FFFFFF'
                : '#18231C'
              : '#FDB813';
        const bg = btn.bgColor || defaultBg;
        const text = btn.textColor || defaultText;
        const borderColor =
          styleMode === 'outline'
            ? btn.bgColor || (onDarkBackground ? 'rgba(255,255,255,0.35)' : '#18231C')
            : styleMode === 'secondary'
              ? onDarkBackground
                ? 'rgba(255,255,255,0.2)'
                : '#DCD4C9'
              : bg;

        const sharedClass = `inline-flex items-center gap-1.5 rounded-xs font-bold uppercase tracking-wider transition-all hover:brightness-110 whitespace-nowrap shrink-0 cursor-pointer border ${sizeClass}`;
        const sharedStyle: React.CSSProperties = {
          backgroundColor: styleMode === 'outline' ? 'transparent' : bg,
          color: text,
          borderColor,
        };

        if (btn.actionType === 'whatsapp') {
          return (
            <a
              key={btn.id}
              href={buildWhatsAppHref(btn.actionValue, fallbackWhatsapp)}
              target="_blank"
              rel="noopener noreferrer"
              style={sharedStyle}
              className={sharedClass}
              title={btn.label}
            >
              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{btn.label}</span>
            </a>
          );
        }

        if (btn.actionType === 'module') {
          return (
            <button
              key={btn.id}
              type="button"
              onClick={() => dispatchInternalModuleNavigate(btn.actionValue || 'hub')}
              style={sharedStyle}
              className={sharedClass}
              title={btn.label}
            >
              <Compass className="w-3.5 h-3.5 shrink-0" />
              <span>{btn.label}</span>
              <ArrowUpRight className="w-3 h-3 shrink-0 opacity-80" />
            </button>
          );
        }

        return (
          <a
            key={btn.id}
            href={buildSafeExternalUrl(btn.actionValue)}
            target="_blank"
            rel="noopener noreferrer"
            style={sharedStyle}
            className={sharedClass}
            title={btn.label}
          >
            <span>{btn.label}</span>
            <ExternalLink className="w-3 h-3 shrink-0 opacity-80" />
          </a>
        );
      })}
    </div>
  );
};
