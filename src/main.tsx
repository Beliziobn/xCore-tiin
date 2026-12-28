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
    const msg = args.map((a) => String(a)).join(' ');
    const isStorageQuotaError =
      msg.includes("on 'Storage'") ||
      msg.includes('firestore_') ||
      msg.includes('localStorage');
    if (!isStorageQuotaError && (msg.includes('OverQuotaMapError') || msg.includes('Maps'))) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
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


