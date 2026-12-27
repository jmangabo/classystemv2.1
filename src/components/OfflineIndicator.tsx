import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export const OfflineIndicator: React.FC = () => {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-[10000] pointer-events-none px-3 w-full max-w-sm flex justify-center print:hidden"
      role="status"
      aria-live="polite"
    >
      <div className="inline-flex items-center gap-2 rounded-full bg-slate-900/95 text-white px-4 py-2 text-xs font-medium shadow-lg border border-white/10">
        <WifiOff size={14} className="text-amber-400 shrink-0" />
        <span>You are offline — showing cached data</span>
      </div>
    </div>
  );
};
