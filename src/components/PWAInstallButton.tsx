import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  onDarkBackground?: boolean;
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  onDarkBackground = false,
  compact = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const baseClasses = onDarkBackground
    ? 'bg-[#FDB813]/15 hover:bg-[#FDB813]/25 text-[#FDB813] border-[#FDB813]/40'
    : 'bg-[#18231C] hover:bg-black text-[#FDB813] border-[#18231C]';

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        aria-label="Instalar aplicación Pampero Gran Mendoza"
        title="Instalar Pampero Gran Mendoza como aplicación en tu dispositivo"
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xs border text-xs font-black uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${baseClasses}`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className={compact ? 'hidden xl:inline' : 'hidden sm:inline'}>Instalar App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Cómo instalar aplicación en iPhone o iPad"
          title="Instalar en pantalla de inicio (iPhone / iPad)"
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xs border text-xs font-black uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap shrink-0 ${baseClasses}`}
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          <span className={compact ? 'hidden xl:inline' : 'hidden sm:inline'}>Instalar App</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Instalar en iPhone o iPad"
            className="fixed inset-0 z-[140] flex items-center justify-center bg-black/65 p-4"
          >
            <div className="w-full max-w-sm rounded-xs bg-white text-[#18231C] border-2 border-[#18231C] shadow-2xl overflow-hidden">
              <div className="bg-[#18231C] text-[#F5F2EC] px-4 py-3 flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-wider text-[#FDB813]">
                  Instalar en iPhone / iPad
                </span>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Cerrar instrucciones de instalación"
                  className="text-neutral-300 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-3 text-xs leading-relaxed">
                <p>
                  Para usar <strong>Pampero Gran Mendoza</strong> como aplicación en pantalla completa:
                </p>
                <ol className="list-decimal list-inside space-y-1.5 text-[#4A453F]">
                  <li>
                    Tocá el botón <strong>Compartir</strong> en la barra inferior de Safari.
                  </li>
                  <li>
                    Deslizá hacia abajo y elegí <strong>Agregar a inicio</strong>.
                  </li>
                  <li>
                    Confirmá tocando <strong>Agregar</strong> arriba a la derecha.
                  </li>
                </ol>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="mt-2 w-full py-2 bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-black uppercase tracking-wider rounded-xs cursor-pointer"
                >
                  Entendido
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
