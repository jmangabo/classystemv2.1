import {createRoot} from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { OfflineIndicator } from './components/OfflineIndicator';
import './index.css';

if (typeof window !== 'undefined') {
  registerSW({
    immediate: true,
    onRegisterError(error) {
      console.warn('Service worker registration skipped:', error);
    },
  });

  const originalConsoleWarn = console.warn;
  const originalConsoleError = console.error;
  const isTransientFirestoreOfflineLog = (args: any[]) => {
    const msg = args.map((a) => (typeof a === 'string' ? a : a?.message || String(a))).join(' ');
    return (
      msg.includes('Could not reach Cloud Firestore backend') &&
      msg.includes('Connection failed 1 times') &&
      msg.includes('code=unavailable')
    ) || msg.includes('Firestore is operating in offline mode');
  };
  console.warn = (...args: any[]) => {
    if (isTransientFirestoreOfflineLog(args)) {
      return;
    }
    originalConsoleWarn(...args);
  };
  console.error = (...args: any[]) => {
    if (isTransientFirestoreOfflineLog(args)) {
      originalConsoleWarn(...args);
      return;
    }
    originalConsoleError(...args);
  };

  window.addEventListener('error', (event) => {
    if (event.message?.includes('inorderTraversal') || event.message?.includes('reading \'uid\'') || event.message?.includes('Cloud Firestore backend')) {
      event.preventDefault();
      console.warn('Caught non-fatal internal Firestore/Auth error:', event.message);
    }
  });

  window.addEventListener('unhandledrejection', (event) => {
    const msg = event.reason?.message || String(event.reason);
    if (msg.includes('inorderTraversal') || msg.includes('reading \'uid\'') || msg.includes('Cloud Firestore backend')) {
      event.preventDefault();
      console.warn('Caught non-fatal unhandled rejection:', msg);
    }
  });
}

createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <OfflineIndicator />
  </>
);
