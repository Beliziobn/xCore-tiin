import React, { useEffect, useMemo, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import type { UserAccount } from '../../../types';
import { BrandFlameIcon } from '../../ui/BrandFlameIcon';
import { SigreIcon } from '../../ui/SigreIcon';
import {
  GroupedActionList,
  NativeActionButton,
  NativeActionButtons,
  NativeBottomSheet,
  NativeOutlinedInput,
  NativeOutlinedTextarea,
  NativeSnackbar,
  type GroupedActionItem,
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
  releaseNotes:
    'Experiência nativa Material Design 3 com arranque rápido, acesso offline resiliente e sincronização direta ao portal do Quêssua.',
};

interface AppMetricItem {
  id: string;
  value: string;
  label: string;
}

interface AppStoreCardSpec {
  id: 'apk' | 'exe';
  name: string;
  subtitle: string;
  badgeLabel: string;
  badgeClassName: string;
  platformIcon: string;
  entryUrl: string;
  previewQuery: string;
  downloadLabel: string;
  downloadUrl: string;
  metrics: ReadonlyArray<AppMetricItem>;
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
  const isAdmin = isExclusiveAppsAdmin(currentUser);

  const [config, setConfig] = useState<NativeAppsConfig>(() => readLocalConfig());
  const [sheetOpen, setSheetOpen] = useState(false);
  const [saving, setSaving] = useState(false);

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
        // Fallback silencioso para localStorage quando indisponível
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const versionBadge = `v${normalizeVersionLabel(config.version)}`;

  const appCards = useMemo<ReadonlyArray<AppStoreCardSpec>>(
    () => [
      {
        id: 'apk',
        name: 'SIGRE Mobile (Android)',
        subtitle: 'Direcção Municipal da Educação do Quêssua • Sigre Tech',
        badgeLabel: 'Android APK',
        badgeClassName: 'bg-[#FDECEB] text-[#C94237]',
        platformIcon: 'android',
        entryUrl: SIGRE_APK_ENTRY_URL,
        previewQuery: '?platform=apk',
        downloadLabel: 'Transferir APK (.apk)',
        downloadUrl: String(config.apkUrl || '').trim(),
        metrics: [
          { id: 'ver', value: versionBadge, label: 'Versão' },
          { id: 'os', value: 'Android 8.0+', label: 'Sistema' },
          { id: 'ui', value: 'Autónomo', label: 'Execução' },
        ],
      },
      {
        id: 'exe',
        name: 'SIGRE Desktop (Windows)',
        subtitle: 'Direcção Municipal da Educação do Quêssua • Sigre Tech',
        badgeLabel: 'Windows EXE',
        badgeClassName: 'bg-[#F3F5F8] text-[#1F1F1F]',
        platformIcon: 'desktop_windows',
        entryUrl: SIGRE_EXE_ENTRY_URL,
        previewQuery: '?platform=exe',
        downloadLabel: 'Transferir Instalador (.exe)',
        downloadUrl: String(config.exeUrl || '').trim(),
        metrics: [
          { id: 'ver', value: versionBadge, label: 'Versão' },
          { id: 'os', value: 'Win 10 / 11', label: 'Sistema' },
          { id: 'arch', value: 'Autónomo', label: '64-bit' },
        ],
      },
    ],
    [config.apkUrl, config.exeUrl, versionBadge]
  );

  const installGuideItems = useMemo<ReadonlyArray<GroupedActionItem>>(
    () => [
      {
        id: 'guide-android',
        icon: 'android',
        tone: 'accent',
        showChevron: false,
        title: 'Como instalar no Android (.apk)',
        subtitle: (
          <span className="whitespace-normal break-words block">
            Descarregue o ficheiro .apk, toque para abrir e permita a instalação de fontes
            desconhecidas nas definições.
          </span>
        ),
      },
      {
        id: 'guide-windows',
        icon: 'desktop_windows',
        showChevron: false,
        title: 'Como instalar no Windows (.exe)',
        subtitle: (
          <span className="whitespace-normal break-words block">
            Execute o instalador transferido no computador para criar automaticamente o atalho no
            Ambiente de Trabalho.
          </span>
        ),
      },
      {
        id: 'guide-sync',
        icon: 'sync',
        showChevron: false,
        title: 'Sincronização Automática',
        subtitle: (
          <span className="whitespace-normal break-words block">
            Todas as pautas, notas, declarações e aprovações sincronizam em tempo real com{' '}
            <strong className="font-semibold text-[#1F1F1F]">
              {SIGRE_PRODUCTION_ORIGIN.replace(/^https?:\/\//, '')}
            </strong>
            .
          </span>
        ),
      },
    ],
    []
  );

  const openConfigSheet = () => {
    setDraftApkUrl(config.apkUrl);
    setDraftExeUrl(config.exeUrl);
    setDraftVersion(config.version);
    setDraftNotes(config.releaseNotes);
    setFormErrors({});
    setSheetOpen(true);
  };

  const handleSaveConfig = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const nextErrors: { apkUrl?: string; exeUrl?: string; version?: string } = {};

    const cleanApk = String(draftApkUrl || '').trim();
    const cleanExe = String(draftExeUrl || '').trim();
    const cleanVersion = normalizeVersionLabel(draftVersion);
    const cleanNotes = String(draftNotes || '').trim() || DEFAULT_CONFIG.releaseNotes;

    if (!isValidHttpUrl(cleanApk)) {
      nextErrors.apkUrl = 'Introduza um link válido iniciado por https:// ou http://.';
    }
    if (!isValidHttpUrl(cleanExe)) {
      nextErrors.exeUrl = 'Introduza um link válido iniciado por https:// ou http://.';
    }
    if (!cleanVersion) {
      nextErrors.version = 'Indique a versão atual (ex: 2.4.0).';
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
    setSheetOpen(false);
    showSnackbar(
      syncedRemote
        ? 'Pacotes e links guardados e sincronizados com sucesso.'
        : 'Pacotes e links guardados neste dispositivo.'
    );
  };

  const handleDownloadPackage = (card: AppStoreCardSpec) => {
    if (card.downloadUrl && isValidHttpUrl(card.downloadUrl)) {
      const fileName =
        card.id === 'apk'
          ? `SIGRE-Quessua-${versionBadge}.apk`
          : `SIGRE-Quessua-Setup-${versionBadge}.exe`;
      triggerDirectDownload(card.downloadUrl, fileName);
      showSnackbar(`A iniciar transferência de ${card.name}...`);
      return;
    }

    showSnackbar(
      `O ficheiro ${card.id === 'apk' ? '.apk' : '.exe'} ainda está pendente de upload pelo administrador.`,
      isAdmin ? { label: 'Configurar', onClick: openConfigSheet } : undefined
    );
  };

  const handlePreviewAppMode = (card: AppStoreCardSpec) => {
    if (typeof window === 'undefined') return;
    const targetUrl = `${window.location.origin}/${card.previewQuery}`;
    window.location.assign(targetUrl);
  };

  const handleCopyOfficialUrl = async (card: AppStoreCardSpec) => {
    try {
      if (navigator?.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(card.entryUrl);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = card.entryUrl;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        textarea.remove();
      }
      showSnackbar(`URL oficial copiado: ${card.entryUrl}`);
    } catch {
      showSnackbar('Não foi possível copiar o URL neste navegador.');
    }
  };

  if (!isAdmin) {
    return (
      <div className="min-h-[70vh] bg-[#FFFFFF] flex items-center justify-center px-4 py-12 pb-24">
        <div className="w-full max-w-md rounded-[24px] border border-[#E1E3E8] bg-[#F3F5F8] p-6 sm:p-8 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-full bg-[#FDECEB] text-[#E05A4F] flex items-center justify-center">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-[20px] font-semibold text-[#1F1F1F]">Acesso Exclusivo</h1>
            <p className="text-[14px] text-[#5F6368] leading-relaxed">
              A página Aplicações é exclusiva da conta administrativa principal{' '}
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
    <div className="min-h-screen bg-[#FFFFFF] text-[#1F1F1F] pb-24 md:pb-12">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 space-y-6 sm:space-y-7">
        {/* 1. Cabeçalho Limpo estilo Google Play Store (MD3 Light) */}
        <header className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="rounded-[14px] bg-[#FDECEB] p-2 flex items-center justify-center shrink-0">
              <BrandFlameIcon size={40} />
            </div>
            <div className="min-w-0 space-y-1">
              <h1 className="text-[22px] sm:text-[26px] font-semibold tracking-tight text-[#1F1F1F] leading-tight">
                Aplicações Oficiais SIGRE
              </h1>
              <p className="text-[14px] text-[#5F6368] leading-relaxed max-w-2xl">
                Instale a experiência nativa no seu telemóvel Android ou computador Windows com
                sincronização direta ao portal do Quêssua.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
            {env.isNativeAppShell && (
              <button
                type="button"
                onClick={() => window.location.assign(`${window.location.origin}/?mode=web`)}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-full border border-[#E1E3E8] bg-[#FFFFFF] hover:bg-[#F3F5F8] text-[13px] font-medium text-[#1F1F1F] transition-colors cursor-pointer whitespace-nowrap"
              >
                <SigreIcon name="public" size={18} hoverEffect="none" />
                <span>Site Normal</span>
              </button>
            )}

            <button
              type="button"
              onClick={openConfigSheet}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-full border border-[#E1E3E8] bg-[#FFFFFF] hover:bg-[#F3F5F8] active:bg-[#E1E3E8]/60 text-[13.5px] font-semibold text-[#1F1F1F] transition-colors cursor-pointer whitespace-nowrap"
            >
              <SigreIcon name="edit" size={18} hoverEffect="none" className="text-[#E05A4F]" />
              <span>Configurar Pacotes / Links</span>
            </button>
          </div>
        </header>

        {/* 2. Cartões de Aplicação estilo "Ficha de App" */}
        <section
          aria-label="Aplicações disponíveis para transferência"
          className="grid grid-cols-1 lg:grid-cols-2 gap-5"
        >
          {safeArray(appCards).map((card) => (
            <article
              key={card.id}
              className="rounded-[24px] bg-[#FFFFFF] border border-[#E1E3E8] p-5 sm:p-6 flex flex-col gap-5"
            >
              {/* Cabeçalho da Ficha */}
              <div className="flex items-start gap-4">
                <div className="w-16 h-16 rounded-[18px] bg-[#FDECEB] border border-[#F5D2CE] flex items-center justify-center shrink-0">
                  <BrandFlameIcon size={36} />
                </div>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold ${card.badgeClassName}`}
                    >
                      <SigreIcon name={card.platformIcon} size={14} hoverEffect="none" />
                      {card.badgeLabel}
                    </span>
                    <span className="text-[11.5px] font-medium text-[#5F6368]">
                      {card.downloadUrl ? 'Link ativo' : 'Link pendente'}
                    </span>
                  </div>

                  <h2 className="text-[19px] sm:text-[20px] font-semibold text-[#1F1F1F] leading-snug tracking-tight">
                    {card.name}
                  </h2>

                  <p className="text-[12.5px] text-[#5F6368] leading-snug">{card.subtitle}</p>
                </div>
              </div>

              {/* Faixa de Métricas Horizontais com Divisórias Verticais */}
              <div className="grid grid-cols-3 divide-x divide-[#E1E3E8] py-3 border-y border-[#E1E3E8]">
                {safeArray(card.metrics).map((metric) => (
                  <div key={metric.id} className="px-2 first:pl-0 last:pr-0 text-center">
                    <div className="text-[14px] sm:text-[15px] font-semibold text-[#1F1F1F] leading-snug truncate">
                      {metric.value}
                    </div>
                    <div className="text-[11.5px] text-[#5F6368] mt-0.5 truncate">
                      {metric.label}
                    </div>
                  </div>
                ))}
              </div>

              {/* Notas da Versão / Endpoint Oficial */}
              <div className="rounded-[14px] bg-[#F3F5F8] px-3.5 py-2.5 flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5F6368]">
                    Endpoint Oficial
                  </p>
                  <p className="text-[12.5px] font-mono text-[#1F1F1F] truncate mt-0.5">
                    {card.entryUrl}
                  </p>
                </div>
                <SigreIcon
                  name="verified_user"
                  size={18}
                  hoverEffect="none"
                  className="text-[#E05A4F] shrink-0"
                />
              </div>

              {/* Ações Principais (Botões Pílula NativeActionButtons min-h-[46px]) */}
              <div className="mt-auto space-y-2.5">
                <NativeActionButtons direction="column">
                  <NativeActionButton
                    variant="primary"
                    fullWidth
                    icon="download"
                    onClick={() => handleDownloadPackage(card)}
                  >
                    {card.downloadLabel}
                  </NativeActionButton>
                </NativeActionButtons>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <NativeActionButton
                    variant="outlined"
                    fullWidth
                    icon="open_in_new"
                    onClick={() => handlePreviewAppMode(card)}
                    className="px-3 text-[13px] sm:text-[13.5px]"
                  >
                    Pré-visualizar Modo App
                  </NativeActionButton>

                  <NativeActionButton
                    variant="outlined"
                    fullWidth
                    icon="content_copy"
                    onClick={() => handleCopyOfficialUrl(card)}
                    className="px-3 text-[13px] sm:text-[13.5px]"
                  >
                    Copiar URL Oficial
                  </NativeActionButton>
                </div>
              </div>
            </article>
          ))}
        </section>

        {/* Novidades desta versão (quando configuradas) */}
        {config.releaseNotes && (
          <section className="rounded-[20px] bg-[#F3F5F8] border border-[#E1E3E8] px-4 py-3.5 sm:px-5 sm:py-4 flex items-start gap-3">
            <span className="w-9 h-9 rounded-full bg-[#FFFFFF] border border-[#E1E3E8] flex items-center justify-center shrink-0 text-[#E05A4F]">
              <SigreIcon name="wand_stars" size={18} hoverEffect="none" />
            </span>
            <div className="min-w-0 space-y-0.5">
              <p className="text-[13px] font-semibold text-[#1F1F1F]">
                Novidades da versão {versionBadge}
              </p>
              <p className="text-[13px] text-[#5F6368] leading-relaxed">{config.releaseNotes}</p>
            </div>
          </section>
        )}

        {/* 4. Secção Inferior: Guia Rápido de Instalação (GroupedActionList) */}
        <section aria-label="Guia rápido de instalação" className="pt-1">
          <GroupedActionList heading="Guia Rápido de Instalação" items={installGuideItems} />
        </section>
      </div>

      {/* 3. Gestão de Links & Versões (NativeBottomSheet exclusivo do Admin) */}
      <NativeBottomSheet
        id="sigre-apps-config-sheet"
        isOpen={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Configurar Pacotes / Links"
        subtitle="Defina os links diretos de transferência e a versão oficial"
        desktopMaxWidth="md:max-w-xl"
        footer={
          <NativeActionButtons direction="responsive">
            <NativeActionButton
              variant="outlined"
              disabled={saving}
              onClick={() => setSheetOpen(false)}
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
              Guardar Alterações
            </NativeActionButton>
          </NativeActionButtons>
        }
      >
        <form onSubmit={handleSaveConfig} className="space-y-4">
          <NativeOutlinedInput
            label="Link de Download direto do .apk"
            type="url"
            inputMode="url"
            value={draftApkUrl}
            onChange={(e) => {
              setDraftApkUrl(e.target.value);
              if (formErrors.apkUrl) setFormErrors((prev) => ({ ...prev, apkUrl: undefined }));
            }}
            placeholder="https://github.com/.../SIGRE-Quessua.apk"
            helperText="Google Drive, GitHub Releases ou Storage direto."
            error={formErrors.apkUrl}
            leftIcon={<SigreIcon name="android" size={20} hoverEffect="none" />}
          />

          <NativeOutlinedInput
            label="Link de Download direto do .exe"
            type="url"
            inputMode="url"
            value={draftExeUrl}
            onChange={(e) => {
              setDraftExeUrl(e.target.value);
              if (formErrors.exeUrl) setFormErrors((prev) => ({ ...prev, exeUrl: undefined }));
            }}
            placeholder="https://github.com/.../SIGRE-Quessua-Setup.exe"
            helperText="Instalador NSIS ou versão portável Windows 64-bit."
            error={formErrors.exeUrl}
            leftIcon={<SigreIcon name="desktop_windows" size={20} hoverEffect="none" />}
          />

          <NativeOutlinedInput
            label="Versão Atual"
            type="text"
            value={draftVersion}
            onChange={(e) => {
              setDraftVersion(e.target.value);
              if (formErrors.version) setFormErrors((prev) => ({ ...prev, version: undefined }));
            }}
            placeholder="2.4.0"
            helperText="Exibida na ficha das duas aplicações (ex: v2.4.0)."
            error={formErrors.version}
            required
            leftIcon={<SigreIcon name="tag" size={20} hoverEffect="none" />}
          />

          <NativeOutlinedTextarea
            label="Notas da Atualização"
            rows={3}
            maxLength={320}
            showCounter
            value={draftNotes}
            onChange={(e) => setDraftNotes(e.target.value)}
            placeholder="Descreva as melhorias e correções desta versão..."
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
