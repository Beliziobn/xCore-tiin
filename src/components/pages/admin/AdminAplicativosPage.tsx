import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  Settings,
  ShieldAlert,
  Upload,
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
import { useAppEnvironment } from '../../../utils/appEnvironment';
import { isExpressApiAvailable, resolveApiUrl } from '../../../utils/apiAvailability';
import { buildSigreAuthHeaders } from '../../../utils/authHeaders';
import {
  isSafeHttpOrSameOriginDownloadUrl,
  NATIVE_APP_VERSION,
  NATIVE_FILENAMES,
  verifyRemotePackageBeforeDownload,
  type NativePackagePlatform,
  type PackagesCatalogResponse,
  type RemoteVerificationResult,
  type VerifiedNativePackageInfo,
} from '../../../utils/nativePackageValidator';
import { safeArray } from '../../../utils/gradeDataSanitizer';
import { isSupabaseConfigured, supabaseGetDoc, supabaseSetDoc } from '../../../utils/supabaseSync';

export const EXCLUSIVE_APPS_ADMIN_EMAIL = 'dmedoquessua@gmail.com';
const STORAGE_KEY_PACKAGES = 'sigre_native_app_packages_v1';
const SUPABASE_CONFIG_COLLECTION = 'stats';
const SUPABASE_CONFIG_DOC_ID = 'native_apps_config';
const BRAND_ACCENT = '#E05A4F';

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
  compatibility: string;
  summary: string;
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
  customMirrorError?: string | null;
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
    if (!clean || clean.startsWith('/')) return '';
    return isSafeHttpOrSameOriginDownloadUrl(clean) ? clean : '';
  } catch {
    return '';
  }
}

function sanitizeCustomMirrorUrl(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  // Never persist or trust stale relative '/downloads/...' URLs; those must come strictly from serverCatalog.
  if (clean.startsWith('/')) return '';
  return isSafeHttpOrSameOriginDownloadUrl(clean) ? clean : '';
}

function describeVerificationFailure(reason: RemoteVerificationResult['reason'] | undefined, platform: NativePackagePlatform): string {
  switch (reason) {
    case 'html_response':
      return `O endereço devolveu uma página HTML em vez de um ficheiro .${platform} válido.`;
    case 'invalid_binary':
      return `O ficheiro no endereço indicado não tem assinatura binária .${platform} válida.`;
    case 'not_found':
      return `O ficheiro .${platform} não foi encontrado (HTTP 404) no endereço configurado.`;
    case 'invalid_url':
      return `Endereço inválido para distribuição direta de .${platform} (utilize HTTPS direto).`;
    default:
      return `Não foi possível validar o ficheiro .${platform} neste endereço.`;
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
      apkUrl: sanitizeCustomMirrorUrl(parsed.apkUrl),
      exeUrl: sanitizeCustomMirrorUrl(parsed.exeUrl),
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
    // ignore storage quota restrictions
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
  const expressAvailable = isExpressApiAvailable();

  const [config, setConfig] = useState<NativeAppsConfig>(() => readLocalConfig());
  const [serverCatalog, setServerCatalog] = useState<PackagesCatalogResponse | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState<boolean>(true);
  const [verifyingDownloadId, setVerifyingDownloadId] = useState<string | null>(null);
  const [uploadingPlatform, setUploadingPlatform] = useState<NativePackagePlatform | null>(null);
  const [mirrorVerification, setMirrorVerification] = useState<
    Record<NativePackagePlatform, RemoteVerificationResult | null>
  >({
    apk: null,
    exe: null,
  });
  const [configSheetOpen, setConfigSheetOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const apkFileInputRef = useRef<HTMLInputElement | null>(null);
  const exeFileInputRef = useRef<HTMLInputElement | null>(null);

  // Mirror settings draft state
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

  const fetchServerCatalog = useCallback(async (): Promise<PackagesCatalogResponse | null> => {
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
  }, []);

  useEffect(() => {
    let active = true;

    const loadCatalogAndConfig = async () => {
      setLoadingCatalog(true);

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

      const [catalogRes, remoteCfg] = await Promise.all([fetchServerCatalog(), remoteConfigPromise]);
      if (!active) return;

      if (catalogRes?.success && catalogRes.packages) {
        setServerCatalog(catalogRes);
      }

      if (remoteCfg && typeof remoteCfg === 'object') {
        setConfig((prev) => {
          const merged: NativeAppsConfig = {
            apkUrl: sanitizeCustomMirrorUrl(remoteCfg.apkUrl) || prev.apkUrl,
            exeUrl: sanitizeCustomMirrorUrl(remoteCfg.exeUrl) || prev.exeUrl,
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
  }, [fetchServerCatalog]);

  // Pre-verify any configured external HTTPS mirrors when no local binary is built on server
  useEffect(() => {
    let active = true;
    const serverVerifyUrl = isExpressApiAvailable() ? resolveApiUrl('/api/apps/verify') : null;

    const validateCustomMirrors = async () => {
      const platforms: NativePackagePlatform[] = ['apk', 'exe'];
      for (const platform of platforms) {
        const serverPkg = serverCatalog?.packages?.[platform];
        if (serverPkg?.available) {
          if (active) {
            setMirrorVerification((prev) => ({ ...prev, [platform]: { ok: true } }));
          }
          continue;
        }
        const candidateUrl = sanitizeCustomMirrorUrl(platform === 'apk' ? config.apkUrl : config.exeUrl) || getBuildEnvDownloadUrl(platform);
        if (!candidateUrl) {
          if (active) {
            setMirrorVerification((prev) => ({ ...prev, [platform]: null }));
          }
          continue;
        }
        const check = await verifyRemotePackageBeforeDownload(candidateUrl, platform, {
          serverVerifyUrl,
        });
        if (active) {
          setMirrorVerification((prev) => ({ ...prev, [platform]: check }));
        }
      }
    };

    void validateCustomMirrors();
    return () => {
      active = false;
    };
  }, [config.apkUrl, config.exeUrl, serverCatalog]);

  const activeVersion = normalizeVersionLabel(serverCatalog?.version || config.version);
  const officialReleasesUrl = serverCatalog?.releasesUrl || null;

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
      customMirrorError?: string | null;
    } => {
      if (serverPkg?.available && serverPkg.downloadUrl) {
        return {
          url: resolveApiUrl(serverPkg.downloadUrl),
          source: serverPkg.source,
          portableUrl: serverPkg.portableDownloadUrl ? resolveApiUrl(serverPkg.portableDownloadUrl) : null,
          portableName: serverPkg.portableFilename,
          customMirrorError: null,
        };
      }

      const cleanCustom = sanitizeCustomMirrorUrl(customUrl);
      const envFallback = getBuildEnvDownloadUrl(platform);
      const candidate = cleanCustom || envFallback;

      if (candidate) {
        const verification = mirrorVerification[platform];
        // If pre-verification already proved this external mirror returns HTML or a broken binary,
        // do NOT mark the package as ready to download!
        if (verification && !verification.ok && verification.reason !== 'verification_unavailable') {
          return {
            url: '',
            source: 'unbuilt',
            portableUrl: null,
            customMirrorError: describeVerificationFailure(verification.reason, platform),
          };
        }
        return {
          url: candidate,
          source: cleanCustom ? 'custom-mirror' : 'build-env',
          portableUrl: null,
          customMirrorError: null,
        };
      }

      return { url: '', source: 'unbuilt', portableUrl: null, customMirrorError: null };
    };

    const apkServer = serverCatalog?.packages?.apk;
    const exeServer = serverCatalog?.packages?.exe;

    const apkResolved = resolveCardTarget('apk', config.apkUrl, apkServer);
    const exeResolved = resolveCardTarget('exe', config.exeUrl, exeServer);

    return [
      {
        id: 'apk',
        name: 'SIGRE para Android',
        compatibility: 'Android 8.0 ou superior',
        summary: 'Pacote instalável autónomo com interface nativa e ligação direta à nuvem.',
        platformIcon: 'android',
        highlights: [
          'Funciona de forma independente do navegador web',
          'Base de dados e autenticação já integradas',
          'Gravação direta de PDFs e exportações no telemóvel',
        ],
        buttonLabel: 'Transferir APK',
        downloadUrl: apkResolved.url,
        fileName: apkServer?.filename || NATIVE_FILENAMES.apk,
        sizeBytes: apkServer?.sizeBytes ?? null,
        sha256: apkServer?.sha256 ?? null,
        source: apkResolved.source,
        customMirrorError: apkResolved.customMirrorError,
      },
      {
        id: 'exe',
        name: 'SIGRE para Windows',
        compatibility: 'Windows 10 e 11 (64-bit)',
        summary: 'Aplicação desktop dedicada com instalação tradicional e impressão A4 nativa.',
        platformIcon: 'desktop_windows',
        highlights: [
          'Execução nativa em janela própria sem navegador',
          'Sessão persistente e sincronização automática em segundo plano',
          'Impressão A4 imediata e atalho no ambiente de trabalho',
        ],
        buttonLabel: 'Transferir EXE',
        downloadUrl: exeResolved.url,
        portableDownloadUrl: exeResolved.portableUrl,
        portableFileName: exeResolved.portableName || NATIVE_FILENAMES.exePortable,
        fileName: exeServer?.filename || NATIVE_FILENAMES.exe,
        sizeBytes: exeServer?.sizeBytes ?? null,
        sha256: exeServer?.sha256 ?? null,
        source: exeResolved.source,
        customMirrorError: exeResolved.customMirrorError,
      },
    ];
  }, [config.apkUrl, config.exeUrl, mirrorVerification, serverCatalog]);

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

    if (cleanApk && (cleanApk.startsWith('/') || !isSafeHttpOrSameOriginDownloadUrl(cleanApk))) {
      nextErrors.apkUrl = 'Introduza um endereço HTTPS direto válido para o ficheiro .apk.';
    }
    if (cleanExe && (cleanExe.startsWith('/') || !isSafeHttpOrSameOriginDownloadUrl(cleanExe))) {
      nextErrors.exeUrl = 'Introduza um endereço HTTPS direto válido para o ficheiro .exe.';
    }
    if (!cleanVersion) {
      nextErrors.version = 'Indique a versão (ex: 2.4.0).';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFormErrors(nextErrors);
      return;
    }

    setSaving(true);
    const serverVerifyUrl = isExpressApiAvailable() ? resolveApiUrl('/api/apps/verify') : null;

    if (cleanApk) {
      const checkApk = await verifyRemotePackageBeforeDownload(cleanApk, 'apk', { serverVerifyUrl });
      if (!checkApk.ok && checkApk.reason !== 'verification_unavailable') {
        setSaving(false);
        setFormErrors({ apkUrl: describeVerificationFailure(checkApk.reason, 'apk') });
        return;
      }
    }

    if (cleanExe) {
      const checkExe = await verifyRemotePackageBeforeDownload(cleanExe, 'exe', { serverVerifyUrl });
      if (!checkExe.ok && checkExe.reason !== 'verification_unavailable') {
        setSaving(false);
        setFormErrors({ exeUrl: describeVerificationFailure(checkExe.reason, 'exe') });
        return;
      }
    }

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

  const executeVerifiedDownload = useCallback(
    async (card: AppCardSpec, customUrl?: string, customFileName?: string) => {
      const targetUrl = customUrl || card.downloadUrl;
      const fileName = customFileName || card.fileName;

      if (!targetUrl) {
        showSnackbar(
          card.customMirrorError ||
            `O instalador ${fileName} ainda não foi compilado ou publicado neste servidor.`
        );
        return;
      }

      setVerifyingDownloadId(card.id);
      const verification = await verifyRemotePackageBeforeDownload(targetUrl, card.id, {
        serverVerifyUrl: isExpressApiAvailable() ? resolveApiUrl('/api/apps/verify') : null,
      });
      setVerifyingDownloadId(null);

      if (!verification.ok) {
        showSnackbar(describeVerificationFailure(verification.reason, card.id));
        return;
      }

      triggerDirectDownload(targetUrl, fileName);
      showSnackbar(`A transferir ${fileName}...`);
    },
    [showSnackbar]
  );

  const handleUploadCompiledPackage = useCallback(
    async (platform: NativePackagePlatform, file: File | null) => {
      if (!file) return;
      if (!isExpressApiAvailable()) {
        showSnackbar('Carregamento direto disponível apenas quando ligado ao servidor Express.');
        return;
      }

      const expectedFilename =
        platform === 'apk' ? NATIVE_FILENAMES.apk : NATIVE_FILENAMES.exe;

      setUploadingPlatform(platform);
      try {
        const arrayBuf = await file.arrayBuffer();
        const headers = await buildSigreAuthHeaders({
          'Content-Type': 'application/octet-stream',
          'x-admin-email': currentUser?.email || EXCLUSIVE_APPS_ADMIN_EMAIL,
          'x-package-filename': expectedFilename,
        });
        const res = await fetch(
          resolveApiUrl(`/api/apps/upload?filename=${encodeURIComponent(expectedFilename)}`),
          {
            method: 'POST',
            headers,
            body: arrayBuf,
          }
        );

        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) {
          showSnackbar(
            data?.error || `O ficheiro selecionado não é um instalador .${platform} válido.`
          );
          return;
        }

        if (data.catalog?.success && data.catalog?.packages) {
          setServerCatalog(data.catalog);
        } else {
          const fresh = await fetchServerCatalog();
          if (fresh?.success) setServerCatalog(fresh);
        }

        showSnackbar(`${expectedFilename} validado e publicado neste servidor.`);
      } catch {
        showSnackbar(`Erro ao enviar o instalador .${platform} para o servidor.`);
      } finally {
        setUploadingPlatform(null);
      }
    },
    [currentUser?.email, fetchServerCatalog, showSnackbar]
  );

  if (!isAdmin) {
    return (
      <div
        className={`min-h-[70vh] flex items-center justify-center px-4 py-12 pb-24 ${
          isNative ? 'bg-[#FFFFFF]' : 'bg-[#F2F2F7]'
        }`}
      >
        <div className="w-full max-w-sm rounded-2xl border border-[#E1E3E8] bg-white p-7 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#FDECEB] text-[#E05A4F] flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-[19px] font-semibold text-[#1F1F1F]">Acesso Restrito</h1>
            <p className="text-[14px] text-[#5F6368] leading-relaxed">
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

  return (
    <div
      className={`min-h-[calc(100vh-72px)] pb-24 md:pb-16 ${
        isNative ? 'bg-[#FFFFFF] text-[#1F1F1F]' : 'bg-[#F2F2F7] text-[#1F1F1F]'
      }`}
    >
      <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 space-y-8">
        {/* Cabeçalho institucional limpo sem badges nem ruído visual */}
        <header className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-white border border-[#E1E3E8] flex items-center justify-center shrink-0">
              <BrandFlameIcon size={28} flameColor={BRAND_ACCENT} />
            </div>
            <div className="min-w-0 space-y-1">
              <h1 className="text-[24px] sm:text-[28px] font-bold tracking-tight leading-tight text-[#1F1F1F]">
                Aplicativos Nativos
              </h1>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-[#5F6368] tabular-nums">
                <span>Versão {activeVersion}</span>
                <span aria-hidden="true">·</span>
                <span>Sigre Tech</span>
                <span aria-hidden="true">·</span>
                <span>Transferência direta e autónoma</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={openConfigSheet}
            title="Configurar endereços de publicação"
            aria-label="Configurar endereços de publicação"
            className="w-10 h-10 rounded-xl border border-[#E1E3E8] bg-white hover:bg-[#F8F9FA] text-[#5F6368] hover:text-[#1F1F1F] inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <Settings className="w-[18px] h-[18px]" />
          </button>
        </header>

        {/* Hidden file inputs for direct compiled binary publishing */}
        <input
          ref={apkFileInputRef}
          type="file"
          accept=".apk,application/vnd.android.package-archive"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0] || null;
            e.target.value = '';
            void handleUploadCompiledPackage('apk', file);
          }}
        />
        <input
          ref={exeFileInputRef}
          type="file"
          accept=".exe,application/vnd.microsoft.portable-executable"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0] || null;
            e.target.value = '';
            void handleUploadCompiledPackage('exe', file);
          }}
        />

        {/* Cartões das Plataformas (profundidade única, borda fina, tipografia clara) */}
        <section
          aria-label="Instaladores oficiais disponíveis"
          className="grid grid-cols-1 md:grid-cols-2 gap-6"
        >
          {safeArray(appCards).map((card) => {
            const isReady = Boolean(card.downloadUrl);
            const sizeLabel = formatPackageBytes(card.sizeBytes);
            const isVerifying = verifyingDownloadId === card.id;
            const isUploading = uploadingPlatform === card.id;

            return (
              <article
                key={card.id}
                className="rounded-2xl bg-white border border-[#E1E3E8] p-6 sm:p-7 flex flex-col justify-between gap-6"
              >
                <div className="space-y-5">
                  <div className="flex items-start gap-3.5">
                    <div
                      className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                        card.id === 'apk'
                          ? 'bg-[#FDECEB] text-[#E05A4F]'
                          : 'bg-[#F1F3F5] text-[#1F1F1F]'
                      }`}
                    >
                      <SigreIcon name={card.platformIcon} size={24} hoverEffect="none" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <h2 className="text-[18px] font-semibold tracking-tight text-[#1F1F1F] truncate">
                        {card.name}
                      </h2>
                      <p className="text-[13px] text-[#5F6368] truncate">
                        {card.compatibility}
                      </p>
                    </div>
                  </div>

                  <p className="text-[14px] text-[#444746] leading-relaxed">
                    {card.summary}
                  </p>

                  <ul className="space-y-2.5 text-[13.5px] text-[#444746]">
                    {card.highlights.map((item) => (
                      <li key={item} className="flex items-start gap-2.5 leading-snug">
                        <Check
                          className="w-4 h-4 mt-0.5 shrink-0"
                          style={{ color: BRAND_ACCENT }}
                          strokeWidth={2.2}
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-3 pt-4 border-t border-[#ECEEF2]">
                  {isReady ? (
                    <>
                      <button
                        type="button"
                        disabled={isVerifying}
                        onClick={() => void executeVerifiedDownload(card)}
                        className="w-full h-11 rounded-xl bg-[#E05A4F] hover:bg-[#cf4d42] active:scale-[0.99] text-white font-semibold text-[14px] inline-flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        <Download className="w-4 h-4" strokeWidth={2.2} />
                        <span>{isVerifying ? 'A verificar ficheiro...' : card.buttonLabel}</span>
                      </button>

                      {card.portableDownloadUrl && (
                        <button
                          type="button"
                          disabled={isVerifying}
                          onClick={() =>
                            void executeVerifiedDownload(
                              card,
                              card.portableDownloadUrl || undefined,
                              card.portableFileName
                            )
                          }
                          className="w-full h-10 rounded-xl border border-[#E1E3E8] bg-white hover:bg-[#F8F9FA] text-[13px] font-medium text-[#1F1F1F] transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Versão portátil Windows (.exe)
                        </button>
                      )}
                    </>
                  ) : (
                    <div className="space-y-2.5">
                      {card.customMirrorError && (
                        <p className="text-[12.5px] text-[#C94237] leading-snug">
                          {card.customMirrorError}
                        </p>
                      )}

                      {officialReleasesUrl ? (
                        <button
                          type="button"
                          disabled={loadingCatalog}
                          onClick={() => {
                            window.open(officialReleasesUrl, '_blank', 'noopener,noreferrer');
                          }}
                          className="w-full h-11 rounded-xl border border-[#E1E3E8] bg-[#F8F9FA] hover:bg-[#F1F3F5] text-[#1F1F1F] font-medium text-[13.5px] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                        >
                          <ExternalLink className="w-4 h-4 text-[#5F6368]" />
                          <span>Abrir lançamentos oficiais</span>
                        </button>
                      ) : expressAvailable ? (
                        <button
                          type="button"
                          disabled={isUploading || loadingCatalog}
                          onClick={() => {
                            if (card.id === 'apk') apkFileInputRef.current?.click();
                            else exeFileInputRef.current?.click();
                          }}
                          className="w-full h-11 rounded-xl border border-[#E1E3E8] bg-[#F8F9FA] hover:bg-[#F1F3F5] text-[#1F1F1F] font-medium text-[13.5px] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                        >
                          <Upload className="w-4 h-4 text-[#5F6368]" />
                          <span>
                            {isUploading
                              ? 'A publicar instalador...'
                              : `Publicar ficheiro .${card.id} compilado`}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={openConfigSheet}
                          className="w-full h-11 rounded-xl border border-[#E1E3E8] bg-[#F8F9FA] hover:bg-[#F1F3F5] text-[#1F1F1F] font-medium text-[13.5px] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Settings className="w-4 h-4 text-[#5F6368]" />
                          <span>Definir endereço do instalador .{card.id}</span>
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 text-[12px] text-[#5F6368] tabular-nums">
                    <span className="truncate font-mono">{card.fileName}</span>
                    <span className="shrink-0">
                      {isReady
                        ? sizeLabel
                          ? `Validado · ${sizeLabel}`
                          : 'Pronto para instalar'
                        : 'A aguardar binário válido'}
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </section>

        {/* Nota discreta sobre integridade */}
        <p className="text-[12.5px] text-[#5F6368] leading-relaxed">
          Cada instalador é transferido diretamente sem palavra-passe e validado na origem para garantir a assinatura binária real (.apk ou .exe) com base de dados integrada.
        </p>
      </div>

      {/* Definições de publicação (apenas para o administrador) */}
      <NativeBottomSheet
        id="sigre-apps-config-sheet"
        isOpen={configSheetOpen}
        onClose={() => setConfigSheetOpen(false)}
        title="Origens de Publicação"
        subtitle="Defina endereços HTTPS diretos para os instaladores compilados (.apk / .exe) ou carregue o ficheiro para este servidor."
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
              busyLabel="A validar..."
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
          {expressAvailable && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pb-2 border-b border-[#ECEEF2]">
              <button
                type="button"
                disabled={uploadingPlatform !== null}
                onClick={() => apkFileInputRef.current?.click()}
                className="h-10 px-3.5 rounded-xl border border-[#E1E3E8] bg-[#F8F9FA] hover:bg-[#F1F3F5] text-[12.5px] font-medium text-[#1F1F1F] inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-4 h-4 text-[#E05A4F]" />
                <span>{uploadingPlatform === 'apk' ? 'A enviar APK...' : 'Carregar .apk local'}</span>
              </button>
              <button
                type="button"
                disabled={uploadingPlatform !== null}
                onClick={() => exeFileInputRef.current?.click()}
                className="h-10 px-3.5 rounded-xl border border-[#E1E3E8] bg-[#F8F9FA] hover:bg-[#F1F3F5] text-[12.5px] font-medium text-[#1F1F1F] inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-4 h-4 text-[#1F1F1F]" />
                <span>{uploadingPlatform === 'exe' ? 'A enviar EXE...' : 'Carregar .exe local'}</span>
              </button>
            </div>
          )}

          <NativeOutlinedInput
            label="Ficheiro Android (.apk)"
            type="url"
            inputMode="url"
            value={draftApkUrl}
            onChange={(e) => {
              setDraftApkUrl(e.target.value);
              if (formErrors.apkUrl) setFormErrors((prev) => ({ ...prev, apkUrl: undefined }));
            }}
            placeholder={`https://.../SIGRE-Quessua-${activeVersion}.apk`}
            error={formErrors.apkUrl}
            leftIcon={<SigreIcon name="android" size={20} hoverEffect="none" />}
          />

          <NativeOutlinedInput
            label="Instalador Windows (.exe)"
            type="url"
            inputMode="url"
            value={draftExeUrl}
            onChange={(e) => {
              setDraftExeUrl(e.target.value);
              if (formErrors.exeUrl) setFormErrors((prev) => ({ ...prev, exeUrl: undefined }));
            }}
            placeholder={`https://.../SIGRE-Quessua-Setup-${activeVersion}.exe`}
            error={formErrors.exeUrl}
            leftIcon={<SigreIcon name="desktop_windows" size={20} hoverEffect="none" />}
          />

          <NativeOutlinedInput
            label="Versão publicada"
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
            label="Notas da versão"
            rows={2}
            maxLength={240}
            value={draftNotes}
            onChange={(e) => setDraftNotes(e.target.value)}
            placeholder="Resumo breve das melhorias..."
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
