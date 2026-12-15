import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-[130] flex items-center gap-2 rounded-xs bg-[#18231C] border-2 border-[#FDB813] px-3.5 py-2 text-xs font-bold text-[#F5F2EC] shadow-xl"
    >
      <WifiOff className="w-4 h-4 text-[#FDB813] shrink-0" />
      <span>Sin conexión — Mostrando datos guardados</span>
    </div>
  );
};
