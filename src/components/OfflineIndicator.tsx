import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-16 left-4 z-40 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 shadow-md lg:bottom-4">
      <WifiOff className="h-3.5 w-3.5 text-amber-700 shrink-0" />
      <span>오프라인 모드 — 저장된 앱으로 작업 중</span>
    </div>
  );
};
