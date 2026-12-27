import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share, PlusSquare, Smartphone, Tablet, X, MoreVertical, CheckCircle2 } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'full' | 'compact' | 'sidebar';
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'full',
  className = '',
}) => {
  const { isInstalled, isIOS, isIPad, isAndroid, isIOSChrome, canPromptNatively, promptInstall } =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (canPromptNatively) {
      const outcome = await promptInstall();
      if (outcome === 'unavailable') {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  const buttonLabel = isIPad
    ? 'Install on iPad'
    : isIOS
      ? 'Install on iPhone'
      : isAndroid
        ? 'Install Android App'
        : 'Install App';

  const shortLabel = isIOS ? 'Install' : 'App';

  return (
    <>
      {variant === 'compact' ? (
        <button
          type="button"
          onClick={handleClick}
          aria-label={buttonLabel}
          title={buttonLabel}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold transition-colors cursor-pointer shrink-0 active:scale-[0.98] ${className}`}
        >
          <Download size={14} />
          <span>{shortLabel}</span>
        </button>
      ) : variant === 'sidebar' ? (
        <button
          type="button"
          onClick={handleClick}
          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-100 transition-colors cursor-pointer active:scale-[0.98] ${className}`}
        >
          <Download size={15} />
          <span>{buttonLabel}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className={`w-full border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-50 text-indigo-800 h-11 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer active:scale-[0.99] ${className}`}
        >
          {isIPad ? (
            <Tablet size={15} className="text-indigo-600" />
          ) : (
            <Smartphone size={15} className="text-indigo-600" />
          )}
          <span>{buttonLabel}</span>
        </button>
      )}

      {showGuide &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            onClick={() => setShowGuide(false)}
          >
            <div
              className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="pwa-install-guide-title"
            >
              <div className="bg-gradient-to-br from-indigo-900 to-indigo-700 text-white px-5 py-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src="/apple-touch-icon.png"
                    alt="CLASS App Icon"
                    className="w-11 h-11 rounded-xl shadow-md shrink-0"
                  />
                  <div className="min-w-0">
                    <h3 id="pwa-install-guide-title" className="text-sm font-bold leading-tight">
                      Install CLASS App
                    </h3>
                    <p className="text-[11px] text-indigo-100/90 mt-0.5">
                      Use full-screen on Android, iPhone &amp; iPad
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="p-1.5 rounded-lg text-indigo-100 hover:text-white hover:bg-white/15 transition-colors cursor-pointer shrink-0"
                  aria-label="Close install instructions"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs text-slate-700">
                {isIOS ? (
                  <>
                    <div className="font-semibold text-slate-900 text-sm">
                      {isIPad ? 'Add to your iPad Home Screen:' : 'Add to your iPhone Home Screen:'}
                    </div>
                    {isIOSChrome && (
                      <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 px-3 py-2 text-[11px] leading-relaxed">
                        On iPhone and iPad, installing works best from <strong>Safari</strong>. Copy this link into Safari if you do not see &ldquo;Add to Home Screen.&rdquo;
                      </div>
                    )}
                    <ol className="space-y-3">
                      <li className="flex items-start gap-3">
                        <span className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 font-bold flex items-center justify-center shrink-0">
                          1
                        </span>
                        <div className="pt-0.5 leading-relaxed">
                          Tap the <Share size={13} className="inline mx-0.5 text-indigo-600" />{' '}
                          <strong>Share</strong> button{' '}
                          {isIPad ? 'in the top-right Safari toolbar.' : 'at the bottom of Safari.'}
                        </div>
                      </li>
                      <li className="flex items-start gap-3">
                        <span className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 font-bold flex items-center justify-center shrink-0">
                          2
                        </span>
                        <div className="pt-0.5 leading-relaxed">
                          Scroll down and tap{' '}
                          <PlusSquare size={13} className="inline mx-0.5 text-indigo-600" />{' '}
                          <strong>Add to Home Screen</strong>.
                        </div>
                      </li>
                      <li className="flex items-start gap-3">
                        <span className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 font-bold flex items-center justify-center shrink-0">
                          3
                        </span>
                        <div className="pt-0.5 leading-relaxed">
                          Tap <strong>Add</strong> in the top-right corner to launch{' '}
                          <strong>CLASS</strong> like a native app.
                        </div>
                      </li>
                    </ol>
                  </>
                ) : (
                  <>
                    <div className="font-semibold text-slate-900 text-sm">
                      Install on Android, Tablet, or Desktop:
                    </div>
                    <ol className="space-y-3">
                      <li className="flex items-start gap-3">
                        <span className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 font-bold flex items-center justify-center shrink-0">
                          1
                        </span>
                        <div className="pt-0.5 leading-relaxed">
                          Open this page in <strong>Chrome</strong> or <strong>Edge</strong> and tap
                          the <MoreVertical size={13} className="inline mx-0.5 text-indigo-600" />{' '}
                          <strong>Menu</strong> button in the browser bar.
                        </div>
                      </li>
                      <li className="flex items-start gap-3">
                        <span className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 font-bold flex items-center justify-center shrink-0">
                          2
                        </span>
                        <div className="pt-0.5 leading-relaxed">
                          Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                        </div>
                      </li>
                      <li className="flex items-start gap-3">
                        <span className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 font-bold flex items-center justify-center shrink-0">
                          3
                        </span>
                        <div className="pt-0.5 leading-relaxed">
                          Confirm <strong>Install</strong> to place the <strong>CLASS</strong> icon
                          on your home screen or app drawer.
                        </div>
                      </li>
                    </ol>
                  </>
                )}

                <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5 flex items-start gap-2 text-[11px] text-slate-600">
                  <CheckCircle2 size={14} className="text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    Opens full-screen without browser bars, caches app assets for faster loading, and
                    updates automatically.
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="w-full h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs transition-colors cursor-pointer"
                >
                  Got it
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
