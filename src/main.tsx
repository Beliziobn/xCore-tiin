import { installStaticCdnApiGuard } from './utils/apiAvailability.ts';
import { installChunkLoadErrorRecovery } from './utils/runtimeRecovery.ts';
import { initPwaInstallCapture, registerSigreServiceWorker } from './utils/pwaInstall.ts';

installStaticCdnApiGuard();
installChunkLoadErrorRecovery();
initPwaInstallCapture();
registerSigreServiceWorker();

// Google Maps Platform Tier 1 Quota Defense (Demo Key)
if (typeof window !== 'undefined') {
  (window as any).gm_authFailure = () => {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  };
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    origConsoleError.apply(console, args);
    try {
      const msg = args
        .map((a) => {
          try {
            if (typeof a === 'string') return a;
            if (a instanceof Error) return a.message || a.name;
            return String(a);
          } catch {
            return '';
          }
        })
        .join(' ');
      const isStorageQuotaError =
        msg.includes("on 'Storage'") ||
        msg.includes('firestore_') ||
        msg.includes('localStorage');
      const isMapsQuotaErr =
        msg.includes('OverQuotaMapError') ||
        msg.includes('Google Maps JavaScript API error: OverQuota') ||
        msg.includes('Google Maps JavaScript API warning: NoApiKeys') ||
        (msg.includes('Google Maps') && msg.includes('Quota'));
      if (!isStorageQuotaError && isMapsQuotaErr) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    } catch {
      // Never let the error monitor itself throw
    }
  };
}

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ClientProtectionProvider } from './components/security/ClientProtectionProvider.tsx';
import { GlobalErrorBoundary } from './components/common/GlobalErrorBoundary.tsx';
import { SaveFeedbackProvider } from './components/ui/SaveFeedbackProvider.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <GlobalErrorBoundary>
      <ClientProtectionProvider>
        <SaveFeedbackProvider>
          <App />
        </SaveFeedbackProvider>
      </ClientProtectionProvider>
    </GlobalErrorBoundary>
  </StrictMode>
);


