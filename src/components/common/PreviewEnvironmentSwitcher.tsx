import React, { useMemo, useState } from 'react';
import { Monitor, Smartphone, Globe, X } from 'lucide-react';
import {
  isPreviewOrDevEnvironment,
  isRealNativeRuntime,
  switchAppEnvironment,
  useAppEnvironment,
} from '../../utils/appEnvironment';

/**
 * Discrete floating mode switcher visible strictly in development / preview / iframe.
 * Never rendered inside installed Android APK or Windows EXE apps or on production `sigredmedoquessua.com`.
 */
export const PreviewEnvironmentSwitcher: React.FC = () => {
  const show = useMemo(() => isPreviewOrDevEnvironment() && !isRealNativeRuntime(), []);
  const env = useAppEnvironment();
  const [minimized, setMinimized] = useState(false);

  if (!show || isRealNativeRuntime()) return null;

  if (minimized) {
    return (
      <button
        id="preview-env-switcher-expand"
        type="button"
        onClick={() => setMinimized(false)}
        title="Alternar modo de visualização (Web / APK / EXE)"
        className="no-print print:hidden fixed bottom-[calc(88px+env(safe-area-inset-bottom,0px))] md:bottom-4 left-3 z-[70] h-9 px-3 rounded-full bg-[#232529]/90 text-white text-[11.5px] font-semibold shadow-lg backdrop-blur-sm flex items-center gap-1.5 hover:bg-[#232529] transition-colors cursor-pointer"
      >
        {env.platformType === 'apk' ? (
          <Smartphone className="w-3.5 h-3.5" />
        ) : env.platformType === 'exe' ? (
          <Monitor className="w-3.5 h-3.5" />
        ) : (
          <Globe className="w-3.5 h-3.5" />
        )}
        <span className="uppercase">{env.platformType}</span>
      </button>
    );
  }

  const options: Array<{
    id: 'web' | 'apk' | 'exe';
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'web', label: 'Site Web', icon: Globe },
    { id: 'apk', label: 'APK', icon: Smartphone },
    { id: 'exe', label: 'EXE', icon: Monitor },
  ];

  return (
    <div
      id="preview-env-switcher"
      role="group"
      aria-label="Alternar modo de visualização"
      className="no-print print:hidden fixed bottom-[calc(88px+env(safe-area-inset-bottom,0px))] md:bottom-4 left-3 z-[70] inline-flex items-center gap-1 p-1 rounded-full bg-[#232529]/92 text-white shadow-xl backdrop-blur-md border border-white/10"
    >
      {options.map((opt) => {
        const Icon = opt.icon;
        const active =
          (opt.id === 'web' && !env.isNativeAppShell) ||
          (opt.id !== 'web' && env.isNativeAppShell && env.platformType === opt.id);
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => switchAppEnvironment(opt.id)}
            aria-pressed={active}
            className={`h-7 px-2.5 rounded-full text-[11.5px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
              active
                ? 'bg-[#f75142] text-white'
                : 'text-white/75 hover:text-white hover:bg-white/10'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span>{opt.label}</span>
          </button>
        );
      })}
      <button
        type="button"
        onClick={() => setMinimized(true)}
        aria-label="Minimizar seletor de modo"
        className="w-6 h-6 rounded-full text-white/60 hover:text-white hover:bg-white/10 inline-flex items-center justify-center transition-colors cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
