import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ShieldAlert, Lock, Settings, Download, ExternalLink, CheckCircle2 } from 'lucide-react';
import type { UserAccount } from '../../../types';
import { BrandFlameIcon } from '../../ui/BrandFlameIcon';
import { SigreIcon } from '../../ui/SigreIcon';
import {
  NativeActionButton,
  NativeActionButtons,
  NativeBottomSheet,
  NativeOutlinedInput,
  NativeOutlinedTextarea,
  NativeSnackbar,
} from '../../mobile-native';
import {
  SIGRE_APK_ENTRY_URL,
  SIGRE_EXE_ENTRY_URL,
  SIGRE_PRODUCTION_ORIGIN,
  useAppEnvironment,
} from '../../../utils/appEnvironment';
import { safeArray } from '../../../utils/gradeDataSanitizer';
import { isSupabaseConfigured, supabaseGetDoc, supabaseSetDoc } from '../../../utils/supabaseSync';

export const EXCLUSIVE_APPS_ADMIN_EMAIL = 'dmedoquessua@gmail.com';
const DOWNLOAD_ACCESS_CODE = '4116';
const STORAGE_KEY_PACKAGES = 'sigre_native_app_packages_v1';
const SUPABASE_CONFIG_COLLECTION = 'stats';
const SUPABASE_CONFIG_DOC_ID = 'native_apps_config';

export interface NativeAppsConfig {
  apkUrl: string;
  exeUrl: string;
  version: string;
  releaseNotes: string;
  updatedAt?: string;
  updatedBy?: string;
}

const DEFAULT_CONFIG: NativeAppsConfig = {
  apkUrl: '',
  exeUrl: '',
  version: '2.4.0',
  releaseNotes: 'Aplicação oficial SIGRE com sincronização direta ao portal do Quêssua.',
};

interface AppCardSpec {
  id: 'apk' | 'exe';
  name: string;
  meta: string;
  platformLabel: string;
  platformIcon: string;
  entryUrl: string;
  previewQuery: string;
  buttonLabel: string;
  downloadUrl: string;
  fileName: string;
}

export function isExclusiveAppsAdmin(user?: UserAccount | null): boolean {
  if (!user) return false;
  const email = String(user?.email || '').trim().toLowerCase();
  const role = String(user?.role || '').trim().toLowerCase();
  return role === 'admin' && email === EXCLUSIVE_APPS_ADMIN_EMAIL;
}

export interface AdminAplicativosPageProps {
  currentUser: UserAccount | null;
  onNavigateView: (viewId: string) => void;
  onOpenGoogleSheets?: () => void;
  onOpenBackupManager?: () => void;
  onOpenChat?: () => void;
  onOpenSettings?: () => void;
  onGoHome?: () => void;
}

function normalizeVersionLabel(raw: string): string {
  const cleaned = String(raw || '').trim().replace(/^v+/i, '');
  return cleaned || DEFAULT_CONFIG.version;
}

function isValidHttpUrl(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function readLocalConfig(): NativeAppsConfig {
  if (typeof window === 'undefined') return DEFAULT_CONFIG;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_PACKAGES);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<NativeAppsConfig> | null;
    if (!parsed || typeof parsed !== 'object') return DEFAULT_CONFIG;
    return {
      apkUrl: typeof parsed.apkUrl === 'string' ? parsed.apkUrl.trim() : '',
      exeUrl: typeof parsed.exeUrl === 'string' ? parsed.exeUrl.trim() : '',
      version: normalizeVersionLabel(parsed.version || DEFAULT_CONFIG.version),
      releaseNotes:
        typeof parsed.releaseNotes === 'string' && parsed.releaseNotes.trim().length > 0
          ? parsed.releaseNotes.trim()
          : DEFAULT_CONFIG.releaseNotes,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
      updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : undefined,
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

function writeLocalConfig(config: NativeAppsConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY_PACKAGES, JSON.stringify(config));
  } catch {
    // ignore storage quota or privacy-mode restrictions
  }
}

function triggerDirectDownload(url: string, fallbackFileName: string): void {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.rel = 'noopener noreferrer';
  anchor.setAttribute('download', fallbackFileName);
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export const AdminAplicativosPage: React.FC<AdminAplicativosPageProps> = ({
  currentUser,
  onGoHome,
}) => {
  const env = useAppEnvironment();
  const isNative = env.isNativeAppShell;
  const isAdmin = isExclusiveAppsAdmin(currentUser);

  const [config, setConfig] = useState<NativeAppsConfig>(() => readLocalConfig());
  const [configSheetOpen, setConfigSheetOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Download PIN verification state
  const [pinTargetCard, setPinTargetCard] = useState<AppCardSpec | null>(null);
  const [pinValue, setPinValue] = useState('');
  const [pinError, setPinError] = useState('');
  const pinInputRef = useRef<HTMLInputElement | null>(null);

  // Config draft state
  const [draftApkUrl, setDraftApkUrl] = useState(config.apkUrl);
  const [draftExeUrl, setDraftExeUrl] = useState(config.exeUrl);
  const [draftVersion, setDraftVersion] = useState(config.version);
  const [draftNotes, setDraftNotes] = useState(config.releaseNotes);
  const [formErrors, setFormErrors] = useState<{ apkUrl?: string; exeUrl?: string; version?: string }>({});

  const [snackbar, setSnackbar] = useState<{
    open: boolean;
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  }>({ open: false, message: '' });

  const showSnackbar = (
    message: string,
    action?: { label: string; onClick: () => void }
  ) => {
    setSnackbar({
      open: true,
      message,
      actionLabel: action?.label,
      onAction: action?.onClick,
    });
  };

  useEffect(() => {
    let active = true;
    if (!isSupabaseConfigured()) return;

    supabaseGetDoc<Partial<NativeAppsConfig>>(SUPABASE_CONFIG_COLLECTION, SUPABASE_CONFIG_DOC_ID)
      .then((remote) => {
        if (!active || !remote || typeof remote !== 'object') return;
        const merged: NativeAppsConfig = {
          apkUrl: typeof remote.apkUrl === 'string' ? remote.apkUrl.trim() : config.apkUrl,
          exeUrl: typeof remote.exeUrl === 'string' ? remote.exeUrl.trim() : config.exeUrl,
          version: normalizeVersionLabel(remote.version || config.version),
          releaseNotes:
            typeof remote.releaseNotes === 'string' && remote.releaseNotes.trim().length > 0
              ? remote.releaseNotes.trim()
              : config.releaseNotes,
          updatedAt: typeof remote.updatedAt === 'string' ? remote.updatedAt : undefined,
          updatedBy: typeof remote.updatedBy === 'string' ? remote.updatedBy : undefined,
        };
        setConfig(merged);
        writeLocalConfig(merged);
      })
      .catch(() => {
        // Fallback silencioso para localStorage
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!pinTargetCard) return;
    const timer = window.setTimeout(() => {
      pinInputRef.current?.focus();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [pinTargetCard]);

  const versionBadge = `v${normalizeVersionLabel(config.version)}`;

  const appCards = useMemo<ReadonlyArray<AppCardSpec>>(
    () => [
      {
        id: 'apk',
        name: 'SIGRE Android',
        meta: `${versionBadge} · Android 8.0+`,
        platformLabel: 'APK',
        platformIcon: 'android',
        entryUrl: SIGRE_APK_ENTRY_URL,
        previewQuery: '?platform=apk',
        buttonLabel: 'Transferir (.apk)',
        downloadUrl: String(config.apkUrl || '').trim(),
        fileName: `SIGRE-Quessua-${versionBadge}.apk`,
      },
      {
        id: 'exe',
        name: 'SIGRE Windows',
        meta: `${versionBadge} · Win 10 / 11 (64-bit)`,
        platformLabel: 'EXE',
        platformIcon: 'desktop_windows',
        entryUrl: SIGRE_EXE_ENTRY_URL,
        previewQuery: '?platform=exe',
        buttonLabel: 'Transferir (.exe)',
        downloadUrl: String(config.exeUrl || '').trim(),
        fileName: `SIGRE-Quessua-Setup-${versionBadge}.exe`,
      },
    ],
    [config.apkUrl, config.exeUrl, versionBadge]
  );

  const openConfigSheet = () => {
    setDraftApkUrl(config.apkUrl);
    setDraftExeUrl(config.exeUrl);
    setDraftVersion(config.version);
    setDraftNotes(config.releaseNotes);
    setFormErrors({});
    setConfigSheetOpen(true);
  };

  const handleSaveConfig = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const nextErrors: { apkUrl?: string; exeUrl?: string; version?: string } = {};

    const cleanApk = String(draftApkUrl || '').trim();
    const cleanExe = String(draftExeUrl || '').trim();
    const cleanVersion = normalizeVersionLabel(draftVersion);
    const cleanNotes = String(draftNotes || '').trim() || DEFAULT_CONFIG.releaseNotes;

    if (!isValidHttpUrl(cleanApk)) {
      nextErrors.apkUrl = 'Introduza um link válido (https:// ou http://).';
    }
    if (!isValidHttpUrl(cleanExe)) {
      nextErrors.exeUrl = 'Introduza um link válido (https:// ou http://).';
    }
    if (!cleanVersion) {
      nextErrors.version = 'Indique a versão (ex: 2.4.0).';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFormErrors(nextErrors);
      return;
    }

    setSaving(true);
    const nextConfig: NativeAppsConfig = {
      apkUrl: cleanApk,
      exeUrl: cleanExe,
      version: cleanVersion,
      releaseNotes: cleanNotes,
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser?.email || EXCLUSIVE_APPS_ADMIN_EMAIL,
    };

    writeLocalConfig(nextConfig);
    setConfig(nextConfig);

    let syncedRemote = false;
    if (isSupabaseConfigured()) {
      try {
        syncedRemote = await supabaseSetDoc(
          SUPABASE_CONFIG_COLLECTION,
          SUPABASE_CONFIG_DOC_ID,
          nextConfig,
          true
        );
      } catch {
        syncedRemote = false;
      }
    }

    setSaving(false);
    setConfigSheetOpen(false);
    showSnackbar(syncedRemote ? 'Links guardados e sincronizados.' : 'Links guardados neste dispositivo.');
  };

  const executeDownload = (card: AppCardSpec) => {
    if (card.downloadUrl && isValidHttpUrl(card.downloadUrl)) {
      triggerDirectDownload(card.downloadUrl, card.fileName);
      showSnackbar(`A iniciar transferência de ${card.name}...`);
      return;
    }

    showSnackbar(
      `O ficheiro .${card.id} ainda não tem link configurado.`,
      isAdmin ? { label: 'Configurar', onClick: openConfigSheet } : undefined
    );
  };

  const requestDownloadWithCode = (card: AppCardSpec) => {
    setPinValue('');
    setPinError('');
    setPinTargetCard(card);
  };

  const closePinSheet = () => {
    setPinTargetCard(null);
    setPinValue('');
    setPinError('');
  };

  const verifyAndDownload = (rawCode: string) => {
    if (!pinTargetCard) return;
    const digits = rawCode.replace(/\D/g, '').slice(0, 4);
    if (digits.length < 4) {
      setPinError('Introduza os 4 dígitos do código.');
      return;
    }
    if (digits !== DOWNLOAD_ACCESS_CODE) {
      setPinError('Código incorreto. Tente novamente.');
      setPinValue('');
      window.setTimeout(() => pinInputRef.current?.focus(), 40);
      return;
    }
    const target = pinTargetCard;
    closePinSheet();
    executeDownload(target);
  };

  const handlePinChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
    setPinValue(digits);
    if (pinError) setPinError('');
    if (digits.length === 4) {
      window.setTimeout(() => verifyAndDownload(digits), 80);
    }
  };

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    verifyAndDownload(pinValue);
  };

  const handlePreviewAppMode = (card: AppCardSpec) => {
    if (typeof window === 'undefined') return;
    window.location.assign(`${window.location.origin}/${card.previewQuery}`);
  };

  if (!isAdmin) {
    return (
      <div className={`min-h-[70vh] flex items-center justify-center px-4 py-12 pb-24 ${isNative ? 'bg-[#FFFFFF]' : 'bg-[#F2F2F7]'}`}>
        <div className="w-full max-w-sm rounded-[24px] border border-[#E1E3E8] bg-white p-7 text-center space-y-4 shadow-[var(--shadow-soft-card)]">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#FDECEB] text-[#E05A4F] flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h1 className="text-[19px] font-semibold text-[#1F1F1F]">Acesso Restrito</h1>
            <p className="text-[13.5px] text-[#5F6368] leading-relaxed">
              Exclusivo para <strong className="text-[#1F1F1F]">{EXCLUSIVE_APPS_ADMIN_EMAIL}</strong>.
            </p>
          </div>
          {onGoHome && (
            <NativeActionButton variant="primary" fullWidth onClick={onGoHome}>
              Voltar ao Início
            </NativeActionButton>
          )}
        </div>
      </div>
    );
  }

  const accentColor = isNative ? '#E05A4F' : '#f75142';

  return (
    <div
      className={`min-h-[calc(100vh-72px)] pb-24 md:pb-16 ${
        isNative ? 'bg-[#FFFFFF] text-[#1F1F1F]' : 'bg-[#F2F2F7] text-[#232529]'
      }`}
    >
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-10 sm:pt-14 space-y-8">
        {/* Cabeçalho limpo e focado */}
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-[16px] bg-[#FDECEB] flex items-center justify-center shrink-0">
              <BrandFlameIcon size={30} flameColor={accentColor} />
            </div>
            <div className="min-w-0">
              <h1 className="text-[22px] sm:text-[26px] font-semibold tracking-tight leading-tight truncate">
                Aplicações SIGRE
              </h1>
              <p className="text-[14px] text-[#5F6368] mt-0.5 truncate">
                Escolha a plataforma para transferir.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {env.isNativeAppShell && (
              <button
                type="button"
                onClick={() => window.location.assign(`${window.location.origin}/?mode=web`)}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-full border border-[#E1E3E8] bg-white hover:bg-[#F3F5F8] text-[13px] font-medium text-[#1F1F1F] transition-colors cursor-pointer"
              >
                <SigreIcon name="public" size={16} hoverEffect="none" />
                <span className="hidden sm:inline">Site</span>
              </button>
            )}

            <button
              type="button"
              onClick={openConfigSheet}
              aria-label="Configurar links de transferência"
              className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-full border border-[#E1E3E8] bg-white hover:bg-[#F3F5F8] text-[13px] font-medium text-[#1F1F1F] transition-colors cursor-pointer"
            >
              <Settings className="w-4 h-4 text-[#5F6368]" />
              <span className="hidden sm:inline">Configurar</span>
            </button>
          </div>
        </header>

        {/* Cartões limpos e minimalistas (2 colunas desktop / empilhado mobile) */}
        <section
          aria-label="Aplicações disponíveis"
          className="grid grid-cols-1 sm:grid-cols-2 gap-5"
        >
          {safeArray(appCards).map((card) => {
            const hasLink = Boolean(card.downloadUrl && isValidHttpUrl(card.downloadUrl));
            return (
              <article
                key={card.id}
                className={`rounded-[24px] p-6 flex flex-col gap-6 transition-all ${
                  isNative
                    ? 'bg-[#F8F9FA] border border-[#E1E3E8]'
                    : 'bg-white border border-black/[0.04] shadow-[var(--shadow-soft-card)]'
                }`}
              >
                {/* Identidade */}
                <div className="flex items-center gap-3.5">
                  <div
                    className={`w-12 h-12 rounded-[14px] flex items-center justify-center shrink-0 ${
                      card.id === 'apk'
                        ? 'bg-[#FDECEB] text-[#C94237]'
                        : 'bg-[#F3F5F8] text-[#1F1F1F]'
                    }`}
                  >
                    <SigreIcon name={card.platformIcon} size={24} hoverEffect="none" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[18px] font-semibold leading-snug tracking-tight truncate">
                      {card.name}
                    </h2>
                    <p className="text-[13px] text-[#5F6368] mt-0.5 truncate">{card.meta}</p>
                  </div>
                </div>

                {/* Ação única de download + link discreto */}
                <div className="space-y-3 mt-auto">
                  <button
                    type="button"
                    onClick={() => requestDownloadWithCode(card)}
                    className={`w-full h-12 rounded-full text-white font-semibold text-[14.5px] inline-flex items-center justify-center gap-2 hover:brightness-95 active:scale-[0.98] transition-all cursor-pointer shadow-sm ${
                      isNative ? 'bg-[#E05A4F]' : 'bg-[#f75142]'
                    }`}
                  >
                    <Download className="w-[18px] h-[18px]" strokeWidth={2.2} />
                    <span>{card.buttonLabel}</span>
                  </button>

                  <div className="flex items-center justify-between px-1 text-[12.5px]">
                    <span className="inline-flex items-center gap-1.5 text-[#5F6368]">
                      {hasLink ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Pronto</span>
                        </>
                      ) : (
                        <span>Link pendente</span>
                      )}
                    </span>

                    <button
                      type="button"
                      onClick={() => handlePreviewAppMode(card)}
                      className="inline-flex items-center gap-1 text-[#5F6368] hover:text-[#1F1F1F] font-medium transition-colors cursor-pointer"
                    >
                      <span>Testar app</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </section>

        {/* Rodapé discreto */}
        <p className="text-center text-[12.5px] text-[#5F6368] pt-2">
          Protegido por código de acesso · Sincronizado com{' '}
          <span className="font-medium text-[#1F1F1F]">
            {SIGRE_PRODUCTION_ORIGIN.replace(/^https?:\/\//, '')}
          </span>
        </p>
      </div>

      {/* Modal/Sheet simples do Código de 4 Dígitos (4116) */}
      <NativeBottomSheet
        id="sigre-apps-pin-sheet"
        isOpen={Boolean(pinTargetCard)}
        onClose={closePinSheet}
        title={pinTargetCard ? `Transferir ${pinTargetCard.name}` : 'Código de acesso'}
        subtitle="Introduza o código de 4 dígitos para iniciar a transferência."
        desktopMaxWidth="md:max-w-sm"
      >
        <form onSubmit={handlePinSubmit} className="space-y-5 py-1">
          <div className="flex flex-col items-center gap-3">
            <div className="w-12 h-12 rounded-full bg-[#FDECEB] text-[#E05A4F] flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>

            <input
              ref={pinInputRef}
              id="sigre-download-pin-input"
              type="password"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={4}
              value={pinValue}
              onChange={handlePinChange}
              placeholder="••••"
              aria-label="Código de acesso de 4 dígitos"
              className={`w-48 h-14 text-center text-[26px] font-semibold tracking-[0.55em] pl-[0.55em] rounded-[18px] border bg-[#F8F9FA] text-[#1F1F1F] focus:outline-none focus:ring-2 transition-all ${
                pinError
                  ? 'border-[#C94237] focus:ring-[#C94237]/25'
                  : 'border-[#E1E3E8] focus:border-[#E05A4F] focus:ring-[#E05A4F]/20'
              }`}
            />

            {pinError && (
              <p role="alert" className="text-[13px] font-medium text-[#C94237] text-center">
                {pinError}
              </p>
            )}
          </div>

          <NativeActionButtons direction="row">
            <NativeActionButton
              type="button"
              variant="outlined"
              fullWidth
              onClick={closePinSheet}
            >
              Cancelar
            </NativeActionButton>
            <NativeActionButton
              type="submit"
              variant="primary"
              fullWidth
              disabled={pinValue.length < 4}
              icon="download"
            >
              Transferir
            </NativeActionButton>
          </NativeActionButtons>
        </form>
      </NativeBottomSheet>

      {/* Sheet de Configuração dos Links & Versão */}
      <NativeBottomSheet
        id="sigre-apps-config-sheet"
        isOpen={configSheetOpen}
        onClose={() => setConfigSheetOpen(false)}
        title="Configurar Links"
        subtitle="Defina os links diretos do .apk e do .exe"
        desktopMaxWidth="md:max-w-lg"
        footer={
          <NativeActionButtons direction="responsive">
            <NativeActionButton
              variant="outlined"
              disabled={saving}
              onClick={() => setConfigSheetOpen(false)}
              className="sm:w-auto"
            >
              Cancelar
            </NativeActionButton>
            <NativeActionButton
              variant="primary"
              busy={saving}
              busyLabel="A guardar..."
              onClick={handleSaveConfig}
              icon="save"
              className="sm:w-auto"
            >
              Guardar
            </NativeActionButton>
          </NativeActionButtons>
        }
      >
        <form onSubmit={handleSaveConfig} className="space-y-4">
          <NativeOutlinedInput
            label="Link direto do .apk (Android)"
            type="url"
            inputMode="url"
            value={draftApkUrl}
            onChange={(e) => {
              setDraftApkUrl(e.target.value);
              if (formErrors.apkUrl) setFormErrors((prev) => ({ ...prev, apkUrl: undefined }));
            }}
            placeholder="https://github.com/.../SIGRE-Quessua.apk"
            error={formErrors.apkUrl}
            leftIcon={<SigreIcon name="android" size={20} hoverEffect="none" />}
          />

          <NativeOutlinedInput
            label="Link direto do .exe (Windows)"
            type="url"
            inputMode="url"
            value={draftExeUrl}
            onChange={(e) => {
              setDraftExeUrl(e.target.value);
              if (formErrors.exeUrl) setFormErrors((prev) => ({ ...prev, exeUrl: undefined }));
            }}
            placeholder="https://github.com/.../SIGRE-Quessua-Setup.exe"
            error={formErrors.exeUrl}
            leftIcon={<SigreIcon name="desktop_windows" size={20} hoverEffect="none" />}
          />

          <NativeOutlinedInput
            label="Versão"
            type="text"
            value={draftVersion}
            onChange={(e) => {
              setDraftVersion(e.target.value);
              if (formErrors.version) setFormErrors((prev) => ({ ...prev, version: undefined }));
            }}
            placeholder="2.4.0"
            error={formErrors.version}
            required
            leftIcon={<SigreIcon name="tag" size={20} hoverEffect="none" />}
          />

          <NativeOutlinedTextarea
            label="Notas (opcional)"
            rows={2}
            maxLength={240}
            value={draftNotes}
            onChange={(e) => setDraftNotes(e.target.value)}
            placeholder="Resumo breve da versão..."
          />
        </form>
      </NativeBottomSheet>

      <NativeSnackbar
        isOpen={snackbar.open}
        message={snackbar.message}
        actionLabel={snackbar.actionLabel}
        onAction={snackbar.onAction}
        onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
};
