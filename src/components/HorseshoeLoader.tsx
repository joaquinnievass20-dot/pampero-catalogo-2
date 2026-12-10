import React from 'react';
import { HorseshoeLoaderVariant } from '../types';

export const HORSESHOE_STORAGE_KEY = 'pampero_loader_horseshoe_variant_v1';

export const HORSESHOE_LOADER_OPTIONS: Array<{
  id: HorseshoeLoaderVariant;
  number: string;
  name: string;
  description: string;
}> = [
  {
    id: 'geometric',
    number: '1',
    name: 'Contorno Geométrico',
    description: 'Línea negra continua con puntos de clavos bien limpios.',
  },
  {
    id: 'classic_solid',
    number: '2',
    name: 'Silueta Clásica Negra',
    description: 'Herradura sólida en negro puro con ranuras blancas.',
  },
  {
    id: 'fine_double',
    number: '3',
    name: 'Doble Línea Fina',
    description: 'Estilo minimalista arquitectónico con doble trazo liviano.',
  },
  {
    id: 'ring_modern',
    number: '4',
    name: 'Arco Moderno',
    description: 'Anillo abierto minimalista con remates cuadrados.',
  },
];

export function getSavedHorseshoeVariant(fallback: HorseshoeLoaderVariant = 'classic_solid'): HorseshoeLoaderVariant {
  if (typeof window === 'undefined') return fallback;
  try {
    const saved = localStorage.getItem(HORSESHOE_STORAGE_KEY) as HorseshoeLoaderVariant | null;
    if (
      saved === 'geometric' ||
      saved === 'classic_solid' ||
      saved === 'fine_double' ||
      saved === 'ring_modern'
    ) {
      return saved;
    }
  } catch {}
  return fallback;
}

export function persistHorseshoeVariantLocal(variant: HorseshoeLoaderVariant): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(HORSESHOE_STORAGE_KEY, variant);
  } catch {}
}

interface HorseshoeSvgProps {
  variant?: HorseshoeLoaderVariant;
  size?: number;
  className?: string;
}

export const HorseshoeIcon: React.FC<HorseshoeSvgProps> = ({
  variant = 'classic_solid',
  size = 44,
  className = '',
}) => {
  if (variant === 'geometric') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <path
          d="M17 13L11.5 16.5C8.5 23.5 8 34 11.5 42.5C15.2 51.3 22.8 56 32 56C41.2 56 48.8 51.3 52.5 42.5C56 34 55.5 23.5 52.5 16.5L47 13L42.8 18.8C45.3 24.4 45.6 32.5 43.2 38.8C41 44.6 36.9 47.6 32 47.6C27.1 47.6 23 44.6 20.8 38.8C18.4 32.5 18.7 24.4 21.2 18.8L17 13Z"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <circle cx="15" cy="24.5" r="1.7" fill="currentColor" />
        <circle cx="15.5" cy="34" r="1.7" fill="currentColor" />
        <circle cx="20.5" cy="44" r="1.7" fill="currentColor" />
        <circle cx="49" cy="24.5" r="1.7" fill="currentColor" />
        <circle cx="48.5" cy="34" r="1.7" fill="currentColor" />
        <circle cx="43.5" cy="44" r="1.7" fill="currentColor" />
      </svg>
    );
  }

  if (variant === 'fine_double') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <path
          d="M18 12L11 15.5C8.5 23 8.2 33.8 11.8 42.6C15.5 51.5 23 56 32 56C41 56 48.5 51.5 52.2 42.6C55.8 33.8 55.5 23 53 15.5L46 12L42.5 18.5C45 24 45.2 32.5 42.8 38.8C40.7 44.2 36.8 47.2 32 47.2C27.2 47.2 23.3 44.2 21.2 38.8C18.8 32.5 19 24 21.5 18.5L18 12Z"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path
          d="M15.4 20.5C13.8 27 14.2 35.5 17.5 42C19.5 46 22.8 48.8 26.5 50.3"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <path
          d="M48.6 20.5C50.2 27 49.8 35.5 46.5 42C44.5 46 41.2 48.8 37.5 50.3"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (variant === 'ring_modern') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <path
          d="M19.5 17.5A20.5 20.5 0 1 0 44.5 17.5"
          stroke="currentColor"
          strokeWidth="9"
          strokeLinecap="butt"
        />
        <path
          d="M19.5 17.5A20.5 20.5 0 1 0 44.5 17.5"
          stroke="#FFFFFF"
          strokeWidth="3.6"
          strokeLinecap="butt"
        />
        <rect
          x="13"
          y="10.5"
          width="8.5"
          height="5.5"
          rx="0.8"
          transform="rotate(36 17.2 13.2)"
          fill="currentColor"
        />
        <rect
          x="42.5"
          y="10.5"
          width="8.5"
          height="5.5"
          rx="0.8"
          transform="rotate(-36 46.7 13.2)"
          fill="currentColor"
        />
        <circle cx="12.5" cy="34" r="1.4" fill="currentColor" />
        <circle cx="18.2" cy="46.2" r="1.4" fill="currentColor" />
        <circle cx="51.5" cy="34" r="1.4" fill="currentColor" />
        <circle cx="45.8" cy="46.2" r="1.4" fill="currentColor" />
      </svg>
    );
  }

  // Default: 'classic_solid' (Option 2)
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M17.2 12L10.5 15.8C7.6 23.2 7.4 34.4 11.4 43.3C15.3 52 23 56.5 32 56.5C41 56.5 48.7 52 52.6 43.3C56.6 34.4 56.4 23.2 53.5 15.8L46.8 12L42.8 19.2C45.2 24.8 45.2 32.8 42.8 38.8C40.7 44 36.8 47 32 47C27.2 47 23.3 44 21.2 38.8C18.8 32.8 18.8 24.8 21.2 19.2L17.2 12ZM13.5 23.2L16.3 23.7L15.7 27.6L12.9 27.1L13.5 23.2ZM13.2 32.5L16.1 32.2L16.7 36.2L13.8 36.6L13.2 32.5ZM16.8 41.8L19.4 40.5L21.3 43.9L18.8 45.3L16.8 41.8ZM47.7 23.7L50.5 23.2L51.1 27.1L48.3 27.6L47.7 23.7ZM47.9 32.2L50.8 32.5L50.2 36.6L47.3 36.2L47.9 32.2ZM44.6 40.5L47.2 41.8L45.2 45.3L42.7 43.9L44.6 40.5Z"
        fill="currentColor"
      />
    </svg>
  );
};

interface HorseshoeLoaderProps {
  variant?: HorseshoeLoaderVariant;
  label?: string;
  size?: number;
}

export const HorseshoeLoader: React.FC<HorseshoeLoaderProps> = ({
  variant,
  label = 'Cargando módulo...',
  size = 44,
}) => {
  const activeVariant = variant || getSavedHorseshoeVariant('classic_solid');

  return (
    <div className="w-full min-h-[55vh] flex flex-col items-center justify-center gap-3.5 p-8 text-[#111111] pampero-fade-in">
      <div className="w-14 h-14 rounded-full bg-white border border-black/10 flex items-center justify-center shadow-2xs">
        <HorseshoeIcon
          variant={activeVariant}
          size={size}
          className="text-[#111111] horseshoe-spin"
        />
      </div>
      {label && (
        <span className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#5C534A]">
          {label}
        </span>
      )}
    </div>
  );
};
