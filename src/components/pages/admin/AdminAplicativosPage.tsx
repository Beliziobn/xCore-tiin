import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Lock,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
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
  SIGRE_PRODUCTION_ORIGIN,
  useAppEnvironment,
} from '../../../utils/appEnvironment';
import { isExpressApiAvailable, resolveApiUrl } from '../../../utils/apiAvailability';
import {
  isSafeHttpOrSameOriginDownloadUrl,
  NATIVE_APP_VERSION,
  NATIVE_FILENAMES,
  verifyRemotePackageBeforeDownload,
  type NativePackagePlatform,
  type PackagesCatalogResponse,
  type VerifiedNativePackageInfo,
} from '../../../utils/nativePackageValidator';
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
  version: NATIVE_APP_VERSION,
  releaseNotes:
    'Aplicativos autónomos SIGRE com armazenamento local, interface nativa e sincronização automática com a nuvem.',
};

interface AppCardSpec {
  id: NativePackagePlatform;
  name: string;
  subtitle: string;
  compatibility: string;
  platformIcon: string;
  highlights: string[];
  buttonLabel: string;
  downloadUrl: string;
  portableDownloadUrl?: string | null;
  portableFileName?: string;
  fileName: string;
  sizeBytes: number | null;
  sha256: string | null;
  source: VerifiedNativePackageInfo['source'] | 'custom-mirror' | 'build-env';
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

export function formatPackageBytes(bytes?: number | null): string | null {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return null;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function getBuildEnvDownloadUrl(platform: NativePackagePlatform): string {
  try {
    const envVars = (import.meta as any).env || {};
    const raw =
      platform === 'apk'
        ? envVars.VITE_APK_DOWNLOAD_URL
        : envVars.VITE_EXE_DOWNLOAD_URL;
    const clean = String(raw || '').trim();
    return isSafeHttpOrSameOriginDownloadUrl(clean) ? clean : '';
  } catch {
    return '';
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
  const [serverCatalog, setServerCatalog] = useState<PackagesCatalogResponse | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState<boolean>(true);
  const [verifyingDownloadId, setVerifyingDownloadId] = useState<string | null>(null);
  const [configSheetOpen, setConfigSheetOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Download PIN verification state
  const [pinTarget, setPinTarget] = useState<{
    card: AppCardSpec;
    url: string;
    fileName: string;
  } | null>(null);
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

  const showSnackbar = useCallback(
    (message: string, action?: { label: string; onClick: () => void }) => {
      setSnackbar({
        open: true,
        message,
        actionLabel: action?.label,
        onAction: action?.onClick,
      });
    },
    []
  );

  // Carrega estado real dos binários verificados no servidor + espelhos configurados no Supabase
  useEffect(() => {
    let active = true;

    const loadCatalogAndConfig = async () => {
      setLoadingCatalog(true);

      const catalogPromise = (async () => {
        if (!isExpressApiAvailable()) return null;
        try {
          const res = await fetch(resolveApiUrl('/api/apps/packages'), {
            method: 'GET',
            cache: 'no-store',
          });
          if (!res.ok) return null;
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (!ct.includes('application/json')) return null;
          return (await res.json()) as PackagesCatalogResponse;
        } catch {
          return null;
        }
      })();

      const remoteConfigPromise = (async () => {
        if (!isSupabaseConfigured()) return null;
        try {
          return await supabaseGetDoc<Partial<NativeAppsConfig>>(
            SUPABASE_CONFIG_COLLECTION,
            SUPABASE_CONFIG_DOC_ID
          );
        } catch {
          return null;
        }
      })();

      const [catalogRes, remoteCfg] = await Promise.all([catalogPromise, remoteConfigPromise]);
      if (!active) return;

      if (catalogRes?.success && catalogRes.packages) {
        setServerCatalog(catalogRes);
      }

      if (remoteCfg && typeof remoteCfg === 'object') {
        setConfig((prev) => {
          const merged: NativeAppsConfig = {
            apkUrl: typeof remoteCfg.apkUrl === 'string' ? remoteCfg.apkUrl.trim() : prev.apkUrl,
            exeUrl: typeof remoteCfg.exeUrl === 'string' ? remoteCfg.exeUrl.trim() : prev.exeUrl,
            version: normalizeVersionLabel(remoteCfg.version || catalogRes?.version || prev.version),
            releaseNotes:
              typeof remoteCfg.releaseNotes === 'string' && remoteCfg.releaseNotes.trim().length > 0
                ? remoteCfg.releaseNotes.trim()
                : prev.releaseNotes,
            updatedAt: typeof remoteCfg.updatedAt === 'string' ? remoteCfg.updatedAt : prev.updatedAt,
            updatedBy: typeof remoteCfg.updatedBy === 'string' ? remoteCfg.updatedBy : prev.updatedBy,
          };
          writeLocalConfig(merged);
          return merged;
        });
      }

      setLoadingCatalog(false);
    };

    void loadCatalogAndConfig();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!pinTarget) return;
    const timer = window.setTimeout(() => {
      pinInputRef.current?.focus();
    }, 100);
    return () => window.clearTimeout(timer);
  }, [pinTarget]);

  const activeVersion = normalizeVersionLabel(serverCatalog?.version || config.version);

  const appCards = useMemo<ReadonlyArray<AppCardSpec>>(() => {
    const resolveCardTarget = (
      platform: NativePackagePlatform,
      customUrl: string,
      serverPkg?: VerifiedNativePackageInfo
    ): {
      url: string;
      source: AppCardSpec['source'];
      portableUrl: string | null;
      portableName?: string;
    } => {
      if (serverPkg?.available && serverPkg.downloadUrl) {
        return {
          url: resolveApiUrl(serverPkg.downloadUrl),
          source: serverPkg.source,
          portableUrl: serverPkg.portableDownloadUrl ? resolveApiUrl(serverPkg.portableDownloadUrl) : null,
          portableName: serverPkg.portableFilename,
        };
      }
      const cleanCustom = String(customUrl || '').trim();
      if (cleanCustom && isSafeHttpOrSameOriginDownloadUrl(cleanCustom)) {
        return { url: cleanCustom, source: 'custom-mirror', portableUrl: null };
      }
      const envFallback = getBuildEnvDownloadUrl(platform);
      if (envFallback) {
        return { url: envFallback, source: 'build-env', portableUrl: null };
      }
      return { url: '', source: 'unbuilt', portableUrl: null };
    };

    const apkServer = serverCatalog?.packages?.apk;
    const exeServer = serverCatalog?.packages?.exe;

    const apkResolved = resolveCardTarget('apk', config.apkUrl, apkServer);
    const exeResolved = resolveCardTarget('exe', config.exeUrl, exeServer);

    return [
      {
        id: 'apk',
        name: 'SIGRE Android',
        subtitle: `v${activeVersion} · Pacote Instalável (.apk)`,
        compatibility: 'Android 8.0 ou superior',
        platformIcon: 'android',
        highlights: [
          'App autónomo com base de dados pré-ligada',
          'Exportação direta de Pautas e Declarações em PDF',
          'Funciona em telemóveis e tablets sem navegador',
        ],
        buttonLabel: 'Transferir APK',
        downloadUrl: apkResolved.url,
        fileName: apkServer?.filename || NATIVE_FILENAMES.apk,
        sizeBytes: apkServer?.sizeBytes ?? null,
        sha256: apkServer?.sha256 ?? null,
        source: apkResolved.source,
      },
      {
        id: 'exe',
        name: 'SIGRE Windows',
        subtitle: `v${activeVersion} · Instalador Desktop (.exe)`,
        compatibility: 'Windows 10 / 11 (64-bit)',
        platformIcon: 'desktop_windows',
        highlights: [
          'Aplicação desktop nativa sem navegador nem PWA',
          'Impressão A4 integrada e atalho no ambiente de trabalho',
          'Arranque imediato com configuração embutida',
        ],
        buttonLabel: 'Transferir EXE',
        downloadUrl: exeResolved.url,
        portableDownloadUrl: exeResolved.portableUrl,
        portableFileName: exeResolved.portableName || NATIVE_FILENAMES.exePortable,
        fileName: exeServer?.filename || NATIVE_FILENAMES.exe,
        sizeBytes: exeServer?.sizeBytes ?? null,
        sha256: exeServer?.sha256 ?? null,
        source: exeResolved.source,
      },
    ];
  }, [activeVersion, config.apkUrl, config.exeUrl, serverCatalog]);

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

    if (cleanApk && !isSafeHttpOrSameOriginDownloadUrl(cleanApk)) {
      nextErrors.apkUrl = 'Introduza um link HTTPS válido (ou /downloads/...).';
    }
    if (cleanExe && !isSafeHttpOrSameOriginDownloadUrl(cleanExe)) {
      nextErrors.exeUrl = 'Introduza um link HTTPS válido (ou /downloads/...).';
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
    showSnackbar(syncedRemote ? 'Configuração guardada na nuvem.' : 'Configuração guardada localmente.');
  };

  const executeVerifiedDownload = async (card: AppCardSpec, targetUrl: string, fileName: string) => {
    if (!targetUrl) {
      openConfigSheet();
      showSnackbar(
        `O instalador .${card.id} ainda não foi publicado neste ambiente. Configure o espelho ou compile via workflow.`
      );
      return;
    }

    setVerifyingDownloadId(card.id);
    const verification = await verifyRemotePackageBeforeDownload(targetUrl, card.id);
    setVerifyingDownloadId(null);

    if (!verification.ok) {
      const errorMessage =
        verification.reason === 'html_response' || verification.reason === 'invalid_binary'
          ? `Descarga bloqueada: o endereço devolveu um ficheiro inválido ou HTML em vez de .${card.id}.`
          : `O ficheiro ${fileName} ainda não está disponível para transferência direta.`;
      showSnackbar(errorMessage, {
        label: 'Ver Espelhos & Build',
        onClick: openConfigSheet,
      });
      return;
    }

    triggerDirectDownload(targetUrl, fileName);
    showSnackbar(`A transferir ${fileName} (binário validado)...`);
  };

  const requestDownloadWithCode = (card: AppCardSpec, customUrl?: string, customFileName?: string) => {
    const resolvedUrl = customUrl || card.downloadUrl;
    const resolvedFileName = customFileName || card.fileName;

    if (!resolvedUrl) {
      openConfigSheet();
      showSnackbar(
        `O pacote ${card.name} precisa de ser compilado ou ligado a um espelho de descarga.`
      );
      return;
    }

    setPinValue('');
    setPinError('');
    setPinTarget({ card, url: resolvedUrl, fileName: resolvedFileName });
  };

  const closePinSheet = () => {
    setPinTarget(null);
    setPinValue('');
    setPinError('');
  };

  const verifyAndDownload = (rawCode: string) => {
    if (!pinTarget) return;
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
    const target = pinTarget;
    closePinSheet();
    void executeVerifiedDownload(target.card, target.url, target.fileName);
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

  if (!isAdmin) {
    return (
      <div
        className={`min-h-[70vh] flex items-center justify-center px-4 py-12 pb-24 ${
          isNative ? 'bg-[#FFFFFF]' : 'bg-[#F2F2F7]'
        }`}
      >
        <div className="w-full max-w-sm rounded-[24px] border border-[#E1E3E8] bg-white p-7 text-center space-y-4 shadow-[var(--shadow-soft-card)]">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#FDECEB] text-[#E05A4F] flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h1 className="text-[19px] font-semibold text-[#1F1F1F]">Acesso Restrito</h1>
            <p className="text-[13.5px] text-[#5F6368] leading-relaxed">
              Esta secção é exclusiva do administrador principal{' '}
              <strong className="text-[#1F1F1F]">{EXCLUSIVE_APPS_ADMIN_EMAIL}</strong>.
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
      <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 space-y-7">
        {/* Cabeçalho institucional limpo */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`w-12 h-12 rounded-[16px] flex items-center justify-center shrink-0 ${
                isNative ? 'bg-[#FDECEB]' : 'bg-white shadow-sm border border-black/[0.05]'
              }`}
            >
              <BrandFlameIcon size={28} flameColor={accentColor} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight leading-tight truncate">
                  Aplicativos Nativos
                </h1>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11.5px] font-semibold bg-[#FDECEB] text-[#C94237]">
                  v{activeVersion}
                </span>
              </div>
              <p className="text-[13.5px] text-[#5F6368] mt-0.5">
                Instaladores autónomos para Android e Windows com configuração pré-integrada.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openConfigSheet}
              aria-label="Gerir espelhos e compilação"
              className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl border border-[#E1E3E8] bg-white hover:bg-[#F8F9FA] text-[13px] font-semibold text-[#1F1F1F] transition-colors cursor-pointer"
            >
              <Settings className="w-4 h-4 text-[#5F6368]" />
              <span>Espelhos e Builds</span>
            </button>
          </div>
        </header>

        {/* Cartões das Plataformas */}
        <section
          aria-label="Instaladores oficiais disponíveis"
          className="grid grid-cols-1 md:grid-cols-2 gap-5"
        >
          {safeArray(appCards).map((card) => {
            const isReady = Boolean(card.downloadUrl);
            const sizeLabel = formatPackageBytes(card.sizeBytes);
            const isVerifying = verifyingDownloadId === card.id;

            return (
              <article
                key={card.id}
                className={`rounded-[24px] p-6 sm:p-7 flex flex-col justify-between gap-6 transition-all ${
                  isNative
                    ? 'bg-[#F8F9FA] border border-[#E1E3E8]'
                    : 'bg-white border border-black/[0.04] shadow-[var(--shadow-soft-card)]'
                }`}
              >
                <div className="space-y-5">
                  {/* Identidade da plataforma */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div
                        className={`w-12 h-12 rounded-[16px] flex items-center justify-center shrink-0 ${
                          card.id === 'apk'
                            ? 'bg-[#FDECEB] text-[#C94237]'
                            : 'bg-[#EEF2F6] text-[#1F1F1F]'
                        }`}
                      >
                        <SigreIcon name={card.platformIcon} size={26} hoverEffect="none" />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-[19px] font-bold leading-snug tracking-tight truncate">
                          {card.name}
                        </h2>
                        <p className="text-[13px] text-[#5F6368] mt-0.5 truncate">
                          {card.compatibility}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11.5px] font-semibold shrink-0 ${
                        isReady
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                          : 'bg-amber-50 text-amber-800 border border-amber-200/70'
                      }`}
                    >
                      {isReady ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{sizeLabel ? `Verificado · ${sizeLabel}` : 'Pronto'}</span>
                        </>
                      ) : loadingCatalog ? (
                        <span>A verificar...</span>
                      ) : (
                        <span>Requer Build</span>
                      )}
                    </span>
                  </div>

                  {/* Benefícios principais (limpos e escaneáveis) */}
                  <ul className="space-y-2.5 text-[13.5px] text-[#444746]">
                    {card.highlights.map((item) => (
                      <li key={item} className="flex items-start gap-2.5 leading-snug">
                        <ShieldCheck
                          className="w-4 h-4 mt-0.5 shrink-0"
                          style={{ color: accentColor }}
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Ação de transferência validada */}
                <div className="space-y-2.5 pt-2 border-t border-black/[0.05]">
                  <button
                    type="button"
                    disabled={isVerifying}
                    onClick={() => requestDownloadWithCode(card)}
                    className={`w-full h-12 rounded-2xl text-white font-semibold text-[14.5px] inline-flex items-center justify-center gap-2 transition-all cursor-pointer shadow-sm disabled:opacity-60 ${
                      isReady
                        ? isNative
                          ? 'bg-[#E05A4F] hover:brightness-95 active:scale-[0.99]'
                          : 'bg-[#f75142] hover:brightness-95 active:scale-[0.99]'
                        : 'bg-[#232529] hover:bg-[#35383f]'
                    }`}
                  >
                    <Download className="w-[18px] h-[18px]" strokeWidth={2.2} />
                    <span>
                      {isVerifying
                        ? 'A validar pacote...'
                        : isReady
                        ? card.buttonLabel
                        : `Configurar ou Compilar .${card.id}`}
                    </span>
                  </button>

                  {card.portableDownloadUrl && (
                    <button
                      type="button"
                      disabled={isVerifying}
                      onClick={() =>
                        requestDownloadWithCode(
                          card,
                          card.portableDownloadUrl || undefined,
                          card.portableFileName
                        )
                      }
                      className="w-full h-10 rounded-xl border border-[#E1E3E8] bg-white hover:bg-[#F3F5F8] text-[13px] font-medium text-[#1F1F1F] transition-colors cursor-pointer"
                    >
                      Versão Portátil Windows (.exe sem instalação)
                    </button>
                  )}

                  <div className="flex items-center justify-between text-[12px] text-[#5F6368] px-0.5">
                    <span className="truncate font-mono">{card.fileName}</span>
                    {card.sha256 ? (
                      <span title={`SHA-256: ${card.sha256}`} className="shrink-0 font-mono">
                        SHA256 {card.sha256.slice(0, 8)}…
                      </span>
                    ) : (
                      <span className="shrink-0">Código: 4 dígitos</span>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </section>

        {/* Informação discreta de segurança */}
        <footer className="rounded-2xl bg-white/75 border border-black/[0.05] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px] text-[#5F6368]">
          <span>
            Todas as transferências validam o cabeçalho binário antes de guardar para impedir ficheiros danificados.
          </span>
          <span className="font-medium text-[#1F1F1F] shrink-0">
            Portal: {SIGRE_PRODUCTION_ORIGIN.replace(/^https?:\/\//, '')}
          </span>
        </footer>
      </div>

      {/* Modal do Código de 4 Dígitos (4116) */}
      <NativeBottomSheet
        id="sigre-apps-pin-sheet"
        isOpen={Boolean(pinTarget)}
        onClose={closePinSheet}
        title={pinTarget ? `Transferir ${pinTarget.card.name}` : 'Código de acesso'}
        subtitle="Introduza o código de 4 dígitos para iniciar a transferência segura."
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

      {/* Sheet de Espelhos & Instruções de Compilação */}
      <NativeBottomSheet
        id="sigre-apps-config-sheet"
        isOpen={configSheetOpen}
        onClose={() => setConfigSheetOpen(false)}
        title="Espelhos e Compilação Nativa"
        subtitle="Gere os binários oficiais ou ligue URLs externos validados (.apk / .exe)."
        desktopMaxWidth="md:max-w-lg"
        footer={
          <NativeActionButtons direction="responsive">
            <NativeActionButton
              variant="outlined"
              disabled={saving}
              onClick={() => setConfigSheetOpen(false)}
              className="sm:w-auto"
            >
              Fechar
            </NativeActionButton>
            <NativeActionButton
              variant="primary"
              busy={saving}
              busyLabel="A guardar..."
              onClick={handleSaveConfig}
              icon="save"
              className="sm:w-auto"
            >
              Guardar Espelhos
            </NativeActionButton>
          </NativeActionButtons>
        }
      >
        <form onSubmit={handleSaveConfig} className="space-y-4">
          <div className="rounded-2xl bg-[#F8F9FA] border border-[#E1E3E8] p-4 space-y-2 text-[12.5px] text-[#444746]">
            <div className="flex items-center gap-2 font-semibold text-[#1F1F1F]">
              <Terminal className="w-4 h-4 text-[#E05A4F]" />
              <span>Compilação local ou automática (GitHub Actions)</span>
            </div>
            <p className="leading-relaxed">
              Para gerar os ficheiros reais em <code className="font-mono text-[#1F1F1F]">downloads/</code>, execute o workflow{' '}
              <code className="font-mono text-[#1F1F1F]">.github/workflows/build-native-apps.yml</code> ou corra na sua máquina:
            </p>
            <div className="font-mono text-[11.5px] bg-white border border-[#E1E3E8] rounded-xl p-2.5 text-[#1F1F1F] space-y-1">
              <div>npm run native:sync</div>
              <div>./apps/android-apk/build-apk.sh release</div>
              <div>cd apps/windows-exe && npm install && npm run dist</div>
            </div>
          </div>

          <NativeOutlinedInput
            label="Espelho direto do .apk (opcional)"
            type="url"
            inputMode="url"
            value={draftApkUrl}
            onChange={(e) => {
              setDraftApkUrl(e.target.value);
              if (formErrors.apkUrl) setFormErrors((prev) => ({ ...prev, apkUrl: undefined }));
            }}
            placeholder={`https://.../releases/download/v${activeVersion}/${NATIVE_FILENAMES.apk}`}
            error={formErrors.apkUrl}
            leftIcon={<SigreIcon name="android" size={20} hoverEffect="none" />}
          />

          <NativeOutlinedInput
            label="Espelho direto do .exe (opcional)"
            type="url"
            inputMode="url"
            value={draftExeUrl}
            onChange={(e) => {
              setDraftExeUrl(e.target.value);
              if (formErrors.exeUrl) setFormErrors((prev) => ({ ...prev, exeUrl: undefined }));
            }}
            placeholder={`https://.../releases/download/v${activeVersion}/${NATIVE_FILENAMES.exe}`}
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
            placeholder={NATIVE_APP_VERSION}
            error={formErrors.version}
            required
            leftIcon={<SigreIcon name="info" size={20} hoverEffect="none" />}
          />

          <NativeOutlinedTextarea
            label="Notas da versão (opcional)"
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

