import { useState, useEffect, useCallback } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface PWAInstallState {
  isInstalled: boolean;
  isIOS: boolean;
  isIPad: boolean;
  isAndroid: boolean;
  isIOSChrome: boolean;
  canPromptNatively: boolean;
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

export function usePWAInstall(): PWAInstallState {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [deviceInfo, setDeviceInfo] = useState({
    isIOS: false,
    isIPad: false,
    isAndroid: false,
    isIOSChrome: false,
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const ua = window.navigator.userAgent.toLowerCase();
    const isIPadOS =
      /ipad/.test(ua) ||
      (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
    const isIPhoneOrPod = /iphone|ipod/.test(ua);
    const isIOS = isIPadOS || isIPhoneOrPod;
    const isAndroid = /android/.test(ua);
    const isIOSChrome = isIOS && /crios|fxios|edgios/.test(ua);

    setDeviceInfo({
      isIOS,
      isIPad: isIPadOS,
      isAndroid,
      isIOSChrome,
    });

    const checkStandalone = () => {
      const standalone =
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches ||
        (window.navigator as { standalone?: boolean }).standalone === true;
      setIsInstalled(standalone);
    };

    checkStandalone();

    const mql = window.matchMedia('(display-mode: standalone)');
    const onDisplayModeChange = () => checkStandalone();
    if (mql.addEventListener) {
      mql.addEventListener('change', onDisplayModeChange);
    }

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);

    return () => {
      if (mql.removeEventListener) {
        mql.removeEventListener('change', onDisplayModeChange);
      }
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) return 'unavailable';
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
      return outcome;
    } catch {
      return 'unavailable';
    }
  }, [deferredPrompt]);

  return {
    isInstalled,
    isIOS: deviceInfo.isIOS,
    isIPad: deviceInfo.isIPad,
    isAndroid: deviceInfo.isAndroid,
    isIOSChrome: deviceInfo.isIOSChrome,
    canPromptNatively: !!deferredPrompt,
    promptInstall,
  };
}
