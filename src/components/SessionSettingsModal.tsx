import React, { useState, useEffect } from 'react';
import type { SessionProfile, SessionSettings } from '../types';
import { SigreIcon } from './ui/SigreIcon';
import {
  ModalShell,
  SoftCard,
  StatusPill,
  ActionProgressButton,
} from './ui/SigrePrimitives';

interface SessionSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  session: SessionProfile;
  onSaveSettings: (updated: SessionSettings) => void;
}

export const SessionSettingsModal: React.FC<SessionSettingsModalProps> = ({
  isOpen,
  onClose,
  session,
  onSaveSettings,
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
      emailAlerts: false,
      dailyReports: false,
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

  useEffect(() => {
    if (isOpen) {
      setSettings(getInitialSettings(session));
      setSavedFeedback(null);
    }
  }, [isOpen, session.id]);

  if (!isOpen) return null;

  const handleSaveOperational = async () => {
    onSaveSettings(settings);
    setSavedFeedback('Preferências operacionais guardadas com sucesso.');
    await new Promise((r) => setTimeout(r, 700));
    setSavedFeedback(null);
    onClose();
  };

  const roleLabel =
    session.role === 'admin'
      ? 'Administração'
      : session.role === 'diretor'
      ? 'Direcção'
      : session.role === 'aluno'
      ? 'Aluno'
      : 'Professor';

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title="Definições da Sessão"
      icon="tune"
      maxWidthClass="max-w-2xl"
      headerRight={<StatusPill tone="neutral">{roleLabel}</StatusPill>}
      footer={
        <>
          <div className="min-w-0">
            {savedFeedback && (
              <span className="text-[12px] text-[#232529] font-semibold inline-flex items-center gap-1.5">
                <SigreIcon name="check_circle" size={16} filled className="text-[#f75142]" />
                {savedFeedback}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-5 rounded-full bg-[#F2F2F7] text-[#232529] text-[13px] font-semibold hover:bg-[#E8E8ED] transition-colors cursor-pointer"
            >
              Fechar
            </button>
            <ActionProgressButton
              variant="primary"
              icon="save"
              busyLabel="A guardar..."
              actionKey="session-settings-save"
              onClick={handleSaveOperational}
            >
              Guardar Definições
            </ActionProgressButton>
          </div>
        </>
      }
    >
      <div className="space-y-6">
        <div className="space-y-2.5">
          <h4 className="text-[12px] font-semibold text-[#6E6E73]">
            Preferências da interface
          </h4>

          {[
            {
              key: 'autoSync' as const,
              icon: 'sync',
              title: 'Sincronização automática',
              description: 'Actualiza dados e contadores em segundo plano enquanto trabalha.',
            },
            {
              key: 'showPercentages' as const,
              icon: 'percent',
              title: 'Indicadores em percentagem',
              description: 'Mostra taxas percentuais nos cartões de resumo do painel inicial.',
            },
          ].map((item) => (
            <div
              key={item.key}
              className="flex items-center justify-between gap-4 px-4 py-3.5 rounded-[20px] bg-[#FBFBFD] ring-1 ring-[#232529]/[0.04]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-full bg-[#f75142]/10 text-[#f75142] flex items-center justify-center shrink-0">
                  <SigreIcon name={item.icon} size={17} />
                </div>
                <div className="min-w-0">
                  <p className="font-semibold text-[#232529] text-[13px] leading-snug">
                    {item.title}
                  </p>
                  <p className="text-[11.5px] text-[#6E6E73] leading-snug mt-0.5">
                    {item.description}
                  </p>
                </div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={Boolean(settings[item.key])}
                  onChange={(e) =>
                    setSettings({ ...settings, [item.key]: e.target.checked })
                  }
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-[#E8E8ED] rounded-full peer peer-checked:bg-[#f75142] after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-5" />
              </label>
            </div>
          ))}
        </div>

        <div className="space-y-2.5">
          <h4 className="text-[12px] font-semibold text-[#6E6E73]">
            Acções e permissões autorizadas
          </h4>
          <SoftCard variant="inset" padding="sm" className="space-y-2">
            {(settings.allowedActions || []).map((action, idx) => (
              <div
                key={idx}
                className="flex items-center gap-2.5 text-[12.5px] text-[#383B42]"
              >
                <SigreIcon name="verified_user" size={16} className="text-[#232529] shrink-0" />
                <span>{action}</span>
              </div>
            ))}
          </SoftCard>
        </div>
      </div>
    </ModalShell>
  );
};
