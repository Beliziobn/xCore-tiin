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
import { isAplicativosPageEnabled, useAppEnvironment } from '../../../utils/appEnvironment';
import { isExpressApiAvailable, resolveApiUrl } from '../../../utils/apiAvailability';
import { buildSigreAuthHeaders } from '../../../utils/authHeaders';
import {
  isBinaryDownloadContentType,
  isSafeHttpOrSameOriginDownloadUrl,
  isValidApkBytes,
  isValidExeBytes,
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
    'Aplicativos nativos independentes SIGRE (.apk e .exe) com sistema completo embutido no próprio executável e ligação direta à base de dados na nuvem.',
};

interface StaticProbeState {
  apk: { available: boolean; sizeBytes: number | null; url: string };
  exe: { available: boolean; sizeBytes: number | null; url: string };
  exePortable: { available: boolean; sizeBytes: number | null; url: string };
}

interface AppCardSpec {
  id: NativePackagePlatform;
  name: string;
  compatibility: string;
  summary: string;
  platformIcon: string;
  highlights: string[];
  binaryButtonLabel: string;
  downloadUrl: string;
  portableDownloadUrl?: string | null;
  portableFileName?: string;
  fileName: string;
  sizeBytes: number | null;
  sha256: string | null;
  source: VerifiedNativePackageInfo['source'] | 'custom-mirror' | 'build-env' | 'static-host';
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

function sanitizeCustomMirrorUrl(raw: string | null | undefined, platform: NativePackagePlatform): string {
  const clean = String(raw || '').trim();
  if (!clean || clean.startsWith('/')) return '';
  if (!isSafeHttpOrSameOriginDownloadUrl(clean)) return '';
  try {
    const parsed = new URL(clean);
    if (!parsed.pathname.toLowerCase().endsWith(`.${platform}`)) {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

function getBuildEnvDownloadUrl(platform: NativePackagePlatform): string {
  try {
    const envVars = (import.meta as any).env || {};
    const raw =
      platform === 'apk'
        ? envVars.VITE_APK_DOWNLOAD_URL
        : envVars.VITE_EXE_DOWNLOAD_URL;
    return sanitizeCustomMirrorUrl(raw, platform);
  } catch {
    return '';
  }
}

function describeConfigUrlError(
  reason: RemoteVerificationResult['reason'] | undefined,
  platform: NativePackagePlatform
): string {
  switch (reason) {
    case 'invalid_binary':
      return `O ficheiro indicado não tem assinatura binária .${platform} válida.`;
    case 'not_found':
      return `Ficheiro .${platform} não encontrado (HTTP 404) no endereço indicado.`;
    default:
      return `Introduza um endereço HTTPS direto que aponte para um ficheiro .${platform} compilado.`;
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
      apkUrl: sanitizeCustomMirrorUrl(parsed.apkUrl, 'apk'),
      exeUrl: sanitizeCustomMirrorUrl(parsed.exeUrl, 'exe'),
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

function triggerBlobOrDirectDownload(href: string, fileName: string, openInNewTab = false): void {
  const anchor = document.createElement('a');
  anchor.href = href;
  if (openInNewTab) {
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
  } else {
    anchor.setAttribute('download', fileName);
  }
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

async function probeStaticPackageViaHead(
  url: string
): Promise<{ available: boolean; sizeBytes: number | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return { available: false, sizeBytes: null };
    const ct = res.headers.get('content-type') || '';
    if (!isBinaryDownloadContentType(ct)) return { available: false, sizeBytes: null };
    const len = Number(res.headers.get('content-length') || '0');
    return { available: true, sizeBytes: Number.isFinite(len) && len > 0 ? len : null };
  } catch {
    return { available: false, sizeBytes: null };
  } finally {
    clearTimeout(timer);
  }
}

export const AdminAplicativosPage: React.FC<AdminAplicativosPageProps> = ({
  currentUser,
  onGoHome,
}) => {
  const env = useAppEnvironment();
  const isNative = env.isNativeAppShell;
  const pageEnabled = isAplicativosPageEnabled(env);
  const isAdmin = isExclusiveAppsAdmin(currentUser);
  const expressAvailable = isExpressApiAvailable();

  useEffect(() => {
    if (!pageEnabled) {
      onGoHome?.();
    }
  }, [pageEnabled, onGoHome]);

  const [config, setConfig] = useState<NativeAppsConfig>(() => readLocalConfig());
  const [serverCatalog, setServerCatalog] = useState<PackagesCatalogResponse | null>(null);
  const [staticProbe, setStaticProbe] = useState<StaticProbeState>({
    apk: { available: false, sizeBytes: null, url: `/downloads/${NATIVE_FILENAMES.apk}` },
    exe: { available: false, sizeBytes: null, url: `/downloads/${NATIVE_FILENAMES.exe}` },
    exePortable: { available: false, sizeBytes: null, url: `/downloads/${NATIVE_FILENAMES.exePortable}` },
  });
  const [loadingCatalog, setLoadingCatalog] = useState<boolean>(true);
  const [verifyingDownloadId, setVerifyingDownloadId] = useState<string | null>(null);
  const [uploadingPlatform, setUploadingPlatform] = useState<NativePackagePlatform | null>(null);
  const [configSheetOpen, setConfigSheetOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const apkFileInputRef = useRef<HTMLInputElement | null>(null);
  const exeFileInputRef = useRef<HTMLInputElement | null>(null);
  const downloadInFlightRef = useRef<boolean>(false);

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
      } else {
        // On static hosts (e.g. Cloudflare sigredmedoquessua.com), probe with HEAD (never GET Range, which triggers download managers)
        const apkPath = `/downloads/${NATIVE_FILENAMES.apk}`;
        const exePath = `/downloads/${NATIVE_FILENAMES.exe}`;
        const exePortPath = `/downloads/${NATIVE_FILENAMES.exePortable}`;
        const [apkRes, exeRes, exePortRes] = await Promise.all([
          probeStaticPackageViaHead(apkPath),
          probeStaticPackageViaHead(exePath),
          probeStaticPackageViaHead(exePortPath),
        ]);
        if (active) {
          setStaticProbe({
            apk: { available: apkRes.available, sizeBytes: apkRes.sizeBytes, url: apkPath },
            exe: { available: exeRes.available, sizeBytes: exeRes.sizeBytes, url: exePath },
            exePortable: {
              available: exePortRes.available,
              sizeBytes: exePortRes.sizeBytes,
              url: exePortPath,
            },
          });
        }
      }

      if (remoteCfg && typeof remoteCfg === 'object') {
        setConfig((prev) => {
          const merged: NativeAppsConfig = {
            apkUrl: sanitizeCustomMirrorUrl(remoteCfg.apkUrl, 'apk') || prev.apkUrl,
            exeUrl: sanitizeCustomMirrorUrl(remoteCfg.exeUrl, 'exe') || prev.exeUrl,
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
      sizeBytes: number | null;
    } => {
      if (serverPkg?.available && serverPkg.downloadUrl) {
        return {
          url: resolveApiUrl(serverPkg.downloadUrl),
          source: serverPkg.source,
          portableUrl: serverPkg.portableDownloadUrl ? resolveApiUrl(serverPkg.portableDownloadUrl) : null,
          portableName: serverPkg.portableFilename,
          sizeBytes: serverPkg.sizeBytes ?? null,
        };
      }

      if (platform === 'apk' && staticProbe.apk.available) {
        return {
          url: staticProbe.apk.url,
          source: 'static-host',
          portableUrl: null,
          sizeBytes: staticProbe.apk.sizeBytes,
        };
      }

      if (platform === 'exe' && staticProbe.exe.available) {
        return {
          url: staticProbe.exe.url,
          source: 'static-host',
          portableUrl: staticProbe.exePortable.available ? staticProbe.exePortable.url : null,
          portableName: NATIVE_FILENAMES.exePortable,
          sizeBytes: staticProbe.exe.sizeBytes,
        };
      }

      const cleanCustom = sanitizeCustomMirrorUrl(customUrl, platform);
      const envFallback = getBuildEnvDownloadUrl(platform);
      const candidate = cleanCustom || envFallback;

      if (candidate) {
        return {
          url: candidate,
          source: cleanCustom ? 'custom-mirror' : 'build-env',
          portableUrl: null,
          sizeBytes: null,
        };
      }

      return { url: '', source: 'unbuilt', portableUrl: null, sizeBytes: null };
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
        summary: 'Aplicação Android independente (.apk assinado) com sistema e recursos integrados localmente e sincronização em tempo real com a base de dados.',
        platformIcon: 'android',
        highlights: [
          'Executável nativo autónomo (.apk) sem depender do navegador nem de PWA',
          'Impressão digital, Face ID, permissões nativas e notificações com ícone do SIGRE',
          'Contactos (WhatsApp, chamadas, e-mail) e gravação de PDFs nativos no telemóvel',
        ],
        binaryButtonLabel: 'Transferir APK',
        downloadUrl: apkResolved.url,
        fileName: apkServer?.filename || NATIVE_FILENAMES.apk,
        sizeBytes: apkResolved.sizeBytes,
        sha256: apkServer?.sha256 ?? null,
        source: apkResolved.source,
      },
      {
        id: 'exe',
        name: 'SIGRE para Windows',
        compatibility: 'Windows 10 e 11 (64-bit)',
        summary: 'Aplicação Windows independente (.exe executável) com instalação local no sistema, atalhos automáticos e ligação direta à base de dados.',
        platformIcon: 'desktop_windows',
        highlights: [
          'Executável nativo autónomo (.exe) instalado no PC com atalhos e desinstalador',
          'Notificações nativas no Windows, abertura direta e experiência sem navegador',
          'Impressão A4 direta, exportação para Transferências e contactos nativos',
        ],
        binaryButtonLabel: 'Transferir EXE',
        downloadUrl: exeResolved.url,
        portableDownloadUrl: exeResolved.portableUrl,
        portableFileName: exeResolved.portableName || NATIVE_FILENAMES.exePortable,
        fileName: exeServer?.filename || NATIVE_FILENAMES.exe,
        sizeBytes: exeResolved.sizeBytes,
        sha256: exeServer?.sha256 ?? null,
        source: exeResolved.source,
      },
    ];
  }, [config.apkUrl, config.exeUrl, serverCatalog, staticProbe]);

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

    const rawApk = String(draftApkUrl || '').trim();
    const rawExe = String(draftExeUrl || '').trim();
    const cleanApk = sanitizeCustomMirrorUrl(rawApk, 'apk');
    const cleanExe = sanitizeCustomMirrorUrl(rawExe, 'exe');
    const cleanVersion = normalizeVersionLabel(draftVersion);
    const cleanNotes = String(draftNotes || '').trim() || DEFAULT_CONFIG.releaseNotes;

    if (rawApk && !cleanApk) {
      nextErrors.apkUrl = 'Introduza um endereço HTTPS direto terminado em .apk.';
    }
    if (rawExe && !cleanExe) {
      nextErrors.exeUrl = 'Introduza um endereço HTTPS direto terminado em .exe.';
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
        setFormErrors({ apkUrl: describeConfigUrlError(checkApk.reason, 'apk') });
        return;
      }
    }

    if (cleanExe) {
      const checkExe = await verifyRemotePackageBeforeDownload(cleanExe, 'exe', { serverVerifyUrl });
      if (!checkExe.ok && checkExe.reason !== 'verification_unavailable') {
        setSaving(false);
        setFormErrors({ exeUrl: describeConfigUrlError(checkExe.reason, 'exe') });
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

      if (!targetUrl || downloadInFlightRef.current) return;
      if (!isSafeHttpOrSameOriginDownloadUrl(targetUrl)) {
        showSnackbar(describeConfigUrlError('invalid_url', card.id));
        return;
      }

      downloadInFlightRef.current = true;
      setVerifyingDownloadId(card.id);

      const isSameOrigin = targetUrl.startsWith('/') || (
        typeof window !== 'undefined' && targetUrl.startsWith(window.location.origin)
      );

      try {
        // Pedido ÚNICO: descarrega o ficheiro real com sessão autenticada (evita 403 do proxy e ficheiros parciais de Range)
        const resp = await fetch(targetUrl, {
          method: 'GET',
          credentials: isSameOrigin ? 'same-origin' : 'omit',
          cache: 'no-store',
        });

        if (resp.status === 403) {
          showSnackbar('Acesso recusado (403) ao instalador. Atualize a página ou contacte o administrador.');
          return;
        }
        if (!resp.ok) {
          showSnackbar(describeConfigUrlError('not_found', card.id));
          return;
        }

        const ct = resp.headers.get('content-type') || '';
        if (!isBinaryDownloadContentType(ct)) {
          showSnackbar(describeConfigUrlError('invalid_binary', card.id));
          return;
        }

        const blob = await resp.blob();
        const headerBytes = new Uint8Array(await blob.slice(0, 4096).arrayBuffer());
        const magicOk =
          card.id === 'exe'
            ? isValidExeBytes(headerBytes, blob.size)
            : isValidApkBytes(headerBytes, blob.size);

        if (!magicOk) {
          showSnackbar(describeConfigUrlError('invalid_binary', card.id));
          return;
        }

        const blobUrl = URL.createObjectURL(blob);
        triggerBlobOrDirectDownload(blobUrl, fileName, false);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
        showSnackbar(`Transferência iniciada: ${fileName}`);
      } catch {
        // Para links externos HTTPS sem CORS, abre diretamente o instalador oficial numa nova aba
        if (!isSameOrigin) {
          triggerBlobOrDirectDownload(targetUrl, fileName, true);
          showSnackbar(`A abrir transferência oficial: ${fileName}`);
        } else {
          showSnackbar(`Não foi possível transferir ${fileName} neste momento. Tente novamente.`);
        }
      } finally {
        downloadInFlightRef.current = false;
        setVerifyingDownloadId(null);
      }
    },
    [showSnackbar]
  );

  const handleUploadCompiledPackage = useCallback(
    async (platform: NativePackagePlatform, file: File | null) => {
      if (!file) return;
      if (!isExpressApiAvailable()) {
        showSnackbar('Carregamento direto disponível apenas com o servidor Express ativo.');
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

        showSnackbar(`${expectedFilename} validado e publicado para transferência direta.`);
      } catch {
        showSnackbar(`Erro ao enviar o instalador .${platform} para o servidor.`);
      } finally {
        setUploadingPlatform(null);
      }
    },
    [currentUser?.email, fetchServerCatalog, showSnackbar]
  );

  if (!pageEnabled) {
    return null;
  }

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
                <span>Atualização automática sincronizada</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={openConfigSheet}
            title="Publicar binário compilado (.apk / .exe)"
            aria-label="Publicar binário compilado"
            className="w-10 h-10 rounded-xl border border-[#E1E3E8] bg-white hover:bg-[#F8F9FA] text-[#5F6368] hover:text-[#1F1F1F] inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <Settings className="w-[18px] h-[18px]" />
          </button>
        </header>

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

        <section
          aria-label="Aplicativos nativos SIGRE"
          className="grid grid-cols-1 md:grid-cols-2 gap-6"
        >
          {safeArray(appCards).map((card) => {
            const isBinaryReady = Boolean(card.downloadUrl);
            const sizeLabel = formatPackageBytes(card.sizeBytes);
            const isVerifying = verifyingDownloadId === card.id;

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
                  {isBinaryReady ? (
                    <>
                      <button
                        type="button"
                        disabled={isVerifying}
                        onClick={() => void executeVerifiedDownload(card)}
                        className="w-full h-11 rounded-xl bg-[#E05A4F] hover:bg-[#cf4d42] active:scale-[0.99] text-white font-semibold text-[14px] inline-flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        <Download className="w-4 h-4" strokeWidth={2.2} />
                        <span>{isVerifying ? 'A preparar...' : card.binaryButtonLabel}</span>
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
                  ) : officialReleasesUrl ? (
                    <button
                      type="button"
                      disabled={loadingCatalog}
                      onClick={() => {
                        triggerBlobOrDirectDownload(officialReleasesUrl, card.fileName, true);
                      }}
                      className="w-full h-11 rounded-xl bg-[#E05A4F] hover:bg-[#cf4d42] active:scale-[0.99] text-white font-semibold text-[14px] inline-flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap"
                    >
                      <ExternalLink className="w-4 h-4" strokeWidth={2.2} />
                      <span>Abrir lançamentos oficiais</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={loadingCatalog}
                      onClick={openConfigSheet}
                      className="w-full h-11 rounded-xl border border-[#E1E3E8] bg-[#F8F9FA] hover:bg-[#F1F3F5] text-[#1F1F1F] font-medium text-[13.5px] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                    >
                      <Upload className="w-4 h-4 text-[#5F6368]" />
                      <span>{loadingCatalog ? 'A verificar instalador...' : `Publicar instalador .${card.id}`}</span>
                    </button>
                  )}

                  <div className="flex items-center justify-between gap-2 text-[12px] text-[#5F6368] tabular-nums">
                    <span className="truncate font-mono">{card.fileName}</span>
                    <span className="shrink-0">
                      {isBinaryReady
                        ? sizeLabel
                          ? `Validado · ${sizeLabel}`
                          : `Pronto · v${activeVersion}`
                        : loadingCatalog
                        ? 'A verificar...'
                        : `v${activeVersion}`}
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </section>

        <p className="text-[12.5px] text-[#5F6368] leading-relaxed">
          Os executáveis oficiais (.apk assinado para Android e .exe instalador para Windows) correm de forma independente nos dispositivos dos utilizadores sem depender de navegador web, com sincronização direta à nuvem.
        </p>
      </div>

      <NativeBottomSheet
        id="sigre-apps-config-sheet"
        isOpen={configSheetOpen}
        onClose={() => setConfigSheetOpen(false)}
        title="Publicar Instaladores Compilados"
        subtitle="Carregue o ficheiro .apk ou .exe compilado para distribuição imediata ou indique um endereço HTTPS direto."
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
                <span>{uploadingPlatform === 'apk' ? 'A enviar APK...' : 'Carregar .apk compilado'}</span>
              </button>
              <button
                type="button"
                disabled={uploadingPlatform !== null}
                onClick={() => exeFileInputRef.current?.click()}
                className="h-10 px-3.5 rounded-xl border border-[#E1E3E8] bg-[#F8F9FA] hover:bg-[#F1F3F5] text-[12.5px] font-medium text-[#1F1F1F] inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-4 h-4 text-[#1F1F1F]" />
                <span>{uploadingPlatform === 'exe' ? 'A enviar EXE...' : 'Carregar .exe compilado'}</span>
              </button>
            </div>
          )}

          <NativeOutlinedInput
            label="Endereço direto Android (.apk — opcional)"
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
            label="Endereço direto Windows (.exe — opcional)"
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
