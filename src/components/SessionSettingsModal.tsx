import React, { useState, useEffect } from 'react';
import type { SessionProfile, SessionSettings } from '../types';
import { SigreIcon } from './ui/SigreIcon';
import { ModalShell, StatusPill } from './ui/SigrePrimitives';
import {
  GroupedActionList,
  NativeActionButton,
  NativeActionButtons,
  NativeOutlinedSelect,
  type GroupedActionItem,
} from './mobile-native';

interface SessionSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  session: SessionProfile;
  onSaveSettings: (updated: SessionSettings) => void;
  onOpenChangePassword?: () => void;
  onOpenBackupManager?: () => void;
}

interface MD3SwitchProps {
  checked: boolean;
  onToggle: () => void;
  ariaLabel: string;
}

const MD3Switch: React.FC<MD3SwitchProps> = ({ checked, onToggle, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={(e) => {
      e.stopPropagation();
      onToggle();
    }}
    className={`relative inline-flex items-center w-[52px] h-[32px] rounded-full transition-colors shrink-0 cursor-pointer border ${
      checked
        ? 'bg-[#E05A4F] border-[#E05A4F]'
        : 'bg-[#FFFFFF] border-[#C4C7C5]'
    }`}
  >
    <span
      className={`pointer-events-none block rounded-full transition-all duration-200 ${
        checked
          ? 'w-6 h-6 bg-[#FFFFFF] translate-x-[23px]'
          : 'w-4 h-4 bg-[#5F6368] translate-x-[6px]'
      }`}
    />
  </button>
);

const PRIVACY_OPTIONS = [
  { value: 'institucional', label: 'Institucional — Visível na rede escolar' },
  { value: 'restrito', label: 'Restrito — Apenas Direcção e utilizador' },
  { value: 'publico', label: 'Público — Resumo aberto no diretório' },
] as const;

export const SessionSettingsModal: React.FC<SessionSettingsModalProps> = ({
  isOpen,
  onClose,
  session,
  onSaveSettings,
  onOpenChangePassword,
  onOpenBackupManager,
}) => {
  const getInitialSettings = (sess: SessionProfile): SessionSettings => {
    const defaultActions =
      sess.role === 'admin'
        ? [
            'Supervisão e auditoria geral da rede escolar',
            'Criação e homologação de unidades e turmas',
            'Controlo de orçamentos e matrículas gerais',
            'Emissão de relatórios oficiais para o MED e Censo Escolar',
          ]
        : sess.role === 'diretor'
        ? [
            'Gestão e atribuição de professores às turmas',
            'Aprovação de pautas e actas de conselho de notas',
            'Acompanhamento do ponto diário dos docentes',
            'Supervisão pedagógica de salas e turmas',
          ]
        : [
            'Lançamento de notas trimestrais e avaliações contínuas',
            'Registo de presença e chamada em tempo real',
            'Elaboração de relatórios diagnósticos de alunos',
            'Comunicação com a coordenação pedagógica',
          ];

    return {
      autoSync: sess.settings?.autoSync ?? true,
      emailAlerts: sess.settings?.emailAlerts ?? false,
      dailyReports: sess.settings?.dailyReports ?? false,
      showPercentages: sess.settings?.showPercentages ?? true,
      privacyLevel: sess.settings?.privacyLevel ?? 'institucional',
      accessScope: sess.settings?.accessScope ?? (sess.unit || 'Instituição'),
      allowedActions:
        sess.settings?.allowedActions && sess.settings.allowedActions.length > 0
          ? sess.settings.allowedActions
          : defaultActions,
    };
  };

  const [settings, setSettings] = useState<SessionSettings>(() => getInitialSettings(session));
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSettings(getInitialSettings(session));
      setSavedFeedback(null);
      setIsSaving(false);
    }
  }, [isOpen, session.id]);

  if (!isOpen) return null;

  const toggleSetting = (key: 'autoSync' | 'showPercentages' | 'emailAlerts' | 'dailyReports') => {
    setSettings((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSaveOperational = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      onSaveSettings(settings);
      setSavedFeedback('Preferências guardadas com sucesso.');
      await new Promise((r) => setTimeout(r, 500));
      setSavedFeedback(null);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const handleTriggerPasswordFlow = () => {
    onClose();
    if (onOpenChangePassword) {
      onOpenChangePassword();
    }
  };

  const handleTriggerBackupFlow = () => {
    onClose();
    if (onOpenBackupManager) {
      onOpenBackupManager();
    }
  };

  const roleLabel =
    session.role === 'admin'
      ? 'Administração'
      : session.role === 'diretor'
      ? 'Direcção'
      : session.role === 'aluno'
      ? 'Aluno'
      : 'Professor';

  const syncAndDisplayItems: GroupedActionItem[] = [
    {
      id: 'setting-auto-sync',
      icon: 'sync',
      title: 'Sincronização automática na nuvem',
      subtitle: 'Actualiza dados e contadores em segundo plano.',
      tone: settings.autoSync ? 'accent' : 'default',
      showChevron: false,
      onClick: () => toggleSetting('autoSync'),
      ariaLabel: 'Alternar sincronização automática na nuvem',
      rightSlot: (
        <MD3Switch
          checked={Boolean(settings.autoSync)}
          onToggle={() => toggleSetting('autoSync')}
          ariaLabel="Sincronização automática na nuvem"
        />
      ),
    },
    {
      id: 'setting-show-percentages',
      icon: 'percent',
      title: 'Exibir percentagens nos indicadores',
      subtitle: 'Mostra taxas percentuais nos cartões do painel.',
      tone: settings.showPercentages ? 'accent' : 'default',
      showChevron: false,
      onClick: () => toggleSetting('showPercentages'),
      ariaLabel: 'Alternar exibição de percentagens nos indicadores',
      rightSlot: (
        <MD3Switch
          checked={Boolean(settings.showPercentages)}
          onToggle={() => toggleSetting('showPercentages')}
          ariaLabel="Exibir percentagens nos indicadores"
        />
      ),
    },
  ];

  const notificationsItems: GroupedActionItem[] = [
    {
      id: 'setting-email-alerts',
      icon: 'mail',
      title: 'Alertas por e-mail',
      subtitle: 'Receber avisos de pautas, homologações e segurança.',
      tone: settings.emailAlerts ? 'accent' : 'default',
      showChevron: false,
      onClick: () => toggleSetting('emailAlerts'),
      ariaLabel: 'Alternar alertas por e-mail',
      rightSlot: (
        <MD3Switch
          checked={Boolean(settings.emailAlerts)}
          onToggle={() => toggleSetting('emailAlerts')}
          ariaLabel="Alertas por e-mail"
        />
      ),
    },
    {
      id: 'setting-daily-reports',
      icon: 'summarize',
      title: 'Relatórios diários de resumo',
      subtitle: 'Compilação diária de presenças e actividade escolar.',
      tone: settings.dailyReports ? 'accent' : 'default',
      showChevron: false,
      onClick: () => toggleSetting('dailyReports'),
      ariaLabel: 'Alternar relatórios diários de resumo',
      rightSlot: (
        <MD3Switch
          checked={Boolean(settings.dailyReports)}
          onToggle={() => toggleSetting('dailyReports')}
          ariaLabel="Relatórios diários de resumo"
        />
      ),
    },
  ];

  const securityItems: GroupedActionItem[] = [
    {
      id: 'action-change-password',
      icon: 'lock',
      title: 'Alterar palavra-passe',
      subtitle: 'Actualizar credenciais de acesso no seu perfil.',
      showChevron: true,
      onClick: handleTriggerPasswordFlow,
    },
    {
      id: 'action-backup-export',
      icon: 'cloud_download',
      title: 'Cópias de segurança / Exportação',
      subtitle: 'Gerir cópias e exportações oficiais da rede.',
      showChevron: true,
      onClick: handleTriggerBackupFlow,
    },
  ];

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title="Configurações"
      subtitle={session.unit || 'Definições da sessão actual'}
      icon="tune"
      maxWidthClass="max-w-2xl"
      headerRight={
        <StatusPill
          tone="neutral"
          className="bg-[#FDECEB] text-[#C94237] border border-[#E05A4F]/20"
        >
          {roleLabel}
        </StatusPill>
      }
      footer={
        <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            {savedFeedback && (
              <span className="text-[12.5px] text-[#1F1F1F] font-semibold inline-flex items-center gap-1.5">
                <SigreIcon name="check_circle" size={16} filled className="text-[#E05A4F]" />
                {savedFeedback}
              </span>
            )}
          </div>
          <NativeActionButtons direction="row" className="sm:w-auto">
            <NativeActionButton variant="outlined" onClick={onClose} className="min-h-[44px]">
              Fechar
            </NativeActionButton>
            <NativeActionButton
              variant="primary"
              icon="save"
              busy={isSaving}
              busyLabel="A guardar..."
              onClick={handleSaveOperational}
              className="min-h-[44px]"
            >
              Guardar Definições
            </NativeActionButton>
          </NativeActionButtons>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Grupo 1 — Sincronização e Visualização */}
        <GroupedActionList
          heading="Sincronização e Visualização"
          items={syncAndDisplayItems}
        />

        {/* Grupo 2 — Notificações e Privacidade */}
        <div className="space-y-3">
          <GroupedActionList
            heading="Notificações e Privacidade"
            items={notificationsItems}
          />
          <div className="rounded-[16px] bg-[#F3F5F8] p-4">
            <NativeOutlinedSelect
              label="Nível de privacidade do perfil"
              value={settings.privacyLevel}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  privacyLevel: e.target.value as SessionSettings['privacyLevel'],
                }))
              }
              options={[...PRIVACY_OPTIONS]}
              helperText="Define quem pode consultar os dados institucionais da sua conta."
              containerClassName="bg-transparent"
            />
          </div>
        </div>

        {/* Grupo 3 — Segurança e Dados */}
        <div className="space-y-3">
          <GroupedActionList
            heading="Segurança e Dados"
            items={securityItems}
          />

          <div className="rounded-[16px] bg-[#F3F5F8] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold uppercase tracking-wide text-[#5F6368]">
                Permissões da sessão
              </span>
              <span className="text-[11px] font-semibold text-[#C94237] bg-[#FDECEB] px-2.5 py-0.5 rounded-full">
                {settings.accessScope || session.unit || 'Instituição'}
              </span>
            </div>
            <div className="space-y-2 pt-1">
              {(settings.allowedActions || []).map((action, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-2.5 text-[13px] text-[#1F1F1F]"
                >
                  <SigreIcon
                    name="verified_user"
                    size={16}
                    className="text-[#E05A4F] shrink-0 mt-0.5"
                  />
                  <span className="leading-snug">{action}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </ModalShell>
  );
};
