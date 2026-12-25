import React, { useState, useEffect } from 'react';
import type { SessionProfile, SessionSettings } from '../types';
import { verifyPassword, updatePassword, hasRegisteredPassword } from '../utils/passwordService';
import { SigreIcon } from './ui/SigreIcon';
import {
  ModalShell,
  SoftCard,
  SoftTabs,
  StatusPill,
  ActionProgressButton,
} from './ui/SigrePrimitives';

interface SessionSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  session: SessionProfile;
  onSaveSettings: (updated: SessionSettings) => void;
  initialTab?: 'preferencias' | 'seguranca';
}

export const SessionSettingsModal: React.FC<SessionSettingsModalProps> = ({
  isOpen,
  onClose,
  session,
  onSaveSettings,
  initialTab = 'preferencias',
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
      emailAlerts: sess.settings?.emailAlerts ?? true,
      dailyReports: sess.settings?.dailyReports ?? true,
      showPercentages: sess.settings?.showPercentages ?? true,
      privacyLevel: sess.settings?.privacyLevel ?? 'institucional',
      accessScope: sess.settings?.accessScope ?? (sess.unit || 'Instituição'),
      allowedActions:
        sess.settings?.allowedActions && sess.settings.allowedActions.length > 0
          ? sess.settings.allowedActions
          : defaultActions,
    };
  };

  const [activeTab, setActiveTab] = useState<'preferencias' | 'seguranca'>(
    initialTab === 'seguranca' ? 'seguranca' : 'preferencias'
  );
  const [settings, setSettings] = useState<SessionSettings>(() => getInitialSettings(session));

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSettings(getInitialSettings(session));
      setActiveTab(initialTab === 'seguranca' ? 'seguranca' : 'preferencias');
      setPasswordError(null);
      setPasswordSuccess(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSavedFeedback(null);
    }
  }, [isOpen, session.id, initialTab]);

  if (!isOpen) return null;

  const calculatePwStrength = (pw: string) => {
    if (!pw) return 0;
    let score = 0;
    if (pw.length >= 6) score += 25;
    if (pw.length >= 8) score += 25;
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 25;
    if (/[0-9]/.test(pw) || /[^A-Za-z0-9]/.test(pw)) score += 25;
    return score;
  };

  const pwStrength = calculatePwStrength(newPassword);

  const normalizeQuessua = (val: string) => val.replace(/Quessua/gi, 'Quêssua');

  // Avoid repeating "(Director Municipal da Educação de Quêssua)" twice
  const cleanName = normalizeQuessua(session.name || '').trim();
  const cleanTitle = normalizeQuessua(session.title || '').trim();
  const displayTitular =
    cleanTitle &&
    !cleanName.toLowerCase().includes(cleanTitle.toLowerCase())
      ? `${cleanName} (${cleanTitle})`
      : cleanName;

  const handlePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);

    const userEmail = session.email || 'docente@escola.ao';

    if (!currentPassword) {
      setPasswordError('Por favor, informe a sua palavra-passe actual.');
      return;
    }

    if (hasRegisteredPassword(userEmail) && !verifyPassword(userEmail, currentPassword)) {
      setPasswordError('A palavra-passe actual informada está incorrecta.');
      return;
    }

    if (newPassword.length < 6) {
      setPasswordError('A nova palavra-passe deve possuir no mínimo 6 caracteres.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('A confirmação da nova palavra-passe não confere.');
      return;
    }

    const res = updatePassword(userEmail, newPassword);
    if (!res.success) {
      setPasswordError(res.message);
      return;
    }

    setPasswordSuccess(true);
    setSavedFeedback('Palavra-passe actualizada com sucesso.');
    setTimeout(() => {
      setPasswordSuccess(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordError(null);
    }, 2200);
  };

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
      subtitle="Preferências operacionais, palavra-passe e segurança da conta"
      icon="tune"
      maxWidthClass="max-w-2xl"
      headerRight={<StatusPill tone="neutral">{roleLabel}</StatusPill>}
      footer={
        <>
          <span className="text-[12px] text-[#6E6E73] font-medium">
            {savedFeedback ? (
              <span className="text-[#232529] font-semibold inline-flex items-center gap-1.5">
                <SigreIcon name="check_circle" size={16} filled className="text-[#f75142]" />
                {savedFeedback}
              </span>
            ) : (
              'As alterações são guardadas na sua sessão.'
            )}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-5 rounded-full bg-[#F2F2F7] text-[#232529] text-[13px] font-semibold hover:bg-[#E8E8ED] transition-colors cursor-pointer"
            >
              Fechar
            </button>
            {activeTab === 'preferencias' && (
              <ActionProgressButton
                variant="primary"
                icon="save"
                busyLabel="A guardar..."
                actionKey="session-settings-save"
                onClick={handleSaveOperational}
              >
                Guardar Definições
              </ActionProgressButton>
            )}
          </div>
        </>
      }
    >
      <div className="space-y-6">
        <SoftTabs
          activeId={activeTab}
          onChange={setActiveTab}
          fullWidth
          items={[
            { id: 'preferencias', label: 'Preferências Operacionais', icon: 'sync' },
            { id: 'seguranca', label: 'Palavra-passe e Segurança', icon: 'lock' },
          ]}
        />

        {activeTab === 'preferencias' && (
          <div className="space-y-5">
            <SoftCard variant="inset" padding="sm" className="divide-y divide-[#E8E8ED]">
              <div className="flex justify-between items-center gap-4 py-2.5 first:pt-0.5 last:pb-0.5">
                <span className="text-[11.5px] font-semibold text-[#6E6E73] shrink-0">
                  Utilizador titular
                </span>
                <span className="text-[13px] font-semibold text-[#232529] text-right">
                  {displayTitular}
                </span>
              </div>
              <div className="flex justify-between items-center gap-4 py-2.5 first:pt-0.5 last:pb-0.5">
                <span className="text-[11.5px] font-semibold text-[#6E6E73] shrink-0">
                  Âmbito de actuação
                </span>
                <span className="text-[13px] font-semibold text-[#f75142] text-right">
                  {normalizeQuessua(session.unit || '')}
                </span>
              </div>
              <div className="flex justify-between items-center gap-4 py-2.5 first:pt-0.5 last:pb-0.5">
                <span className="text-[11.5px] font-semibold text-[#6E6E73] shrink-0">
                  Ano lectivo vigente
                </span>
                <span className="text-[13px] font-semibold text-[#232529] tabular-nums">
                  {session.academicYear}
                </span>
              </div>
            </SoftCard>

            <div className="space-y-2.5">
              <h4 className="text-[12px] font-semibold text-[#6E6E73]">
                Preferências da interface
              </h4>

              {[
                {
                  key: 'autoSync' as const,
                  icon: 'sync',
                  title: 'Sincronização automática em tempo real',
                  desc: 'Actualiza os indicadores sem recarregar a página.',
                },
                {
                  key: 'emailAlerts' as const,
                  icon: 'notifications',
                  title: 'Alertas críticos por e-mail',
                  desc: 'Receber avisos de faltas críticas ou queda de rendimento.',
                },
                {
                  key: 'showPercentages' as const,
                  icon: 'percent',
                  title: 'Mostrar indicadores em percentagem',
                  desc: 'Apresentar métricas em percentuais (%) nos painéis e pautas.',
                },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-4 p-4 rounded-[20px] bg-[#FBFBFD] ring-1 ring-[#232529]/[0.04]"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-[#f75142]/10 text-[#f75142] flex items-center justify-center shrink-0 mt-0.5">
                      <SigreIcon name={item.icon} size={17} />
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-[#232529] text-[13px] leading-snug">
                        {item.title}
                      </p>
                      <p className="text-[12px] text-[#6E6E73] mt-0.5">{item.desc}</p>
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
        )}

        {activeTab === 'seguranca' && (
          <div className="space-y-5">
            {passwordSuccess ? (
              <SoftCard variant="inset" padding="lg" className="text-center space-y-2.5">
                <div className="w-12 h-12 rounded-full bg-[#f75142]/10 text-[#f75142] flex items-center justify-center mx-auto">
                  <SigreIcon name="check_circle" size={26} filled />
                </div>
                <h5 className="text-[15px] font-bold text-[#232529]">
                  Palavra-passe alterada com sucesso
                </h5>
                <p className="text-[12.5px] text-[#6E6E73] max-w-sm mx-auto">
                  As novas credenciais foram guardadas com segurança.
                </p>
              </SoftCard>
            ) : (
              <form onSubmit={handlePasswordSubmit} className="space-y-4">
                {passwordError && (
                  <div className="p-3.5 rounded-[16px] bg-[#f75142]/10 text-[#f75142] text-[12.5px] font-medium flex items-center gap-2">
                    <SigreIcon name="error" size={18} />
                    <span>{passwordError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                    Palavra-passe actual
                  </label>
                  <div className="relative">
                    <input
                      type={showCurrentPw ? 'text' : 'password'}
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className="w-full h-11 px-4 pr-11 rounded-[14px] bg-[#F2F2F7] border-0 text-[13.5px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPw(!showCurrentPw)}
                      aria-label="Mostrar ou ocultar palavra-passe actual"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73] hover:text-[#232529] cursor-pointer"
                    >
                      <SigreIcon name={showCurrentPw ? 'visibility_off' : 'visibility'} size={18} />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                    Nova palavra-passe
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPw ? 'text' : 'password'}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full h-11 px-4 pr-11 rounded-[14px] bg-[#F2F2F7] border-0 text-[13.5px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPw(!showNewPw)}
                      aria-label="Mostrar ou ocultar nova palavra-passe"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73] hover:text-[#232529] cursor-pointer"
                    >
                      <SigreIcon name={showNewPw ? 'visibility_off' : 'visibility'} size={18} />
                    </button>
                  </div>

                  {newPassword && (
                    <div className="mt-2 space-y-1">
                      <div className="h-1.5 w-full bg-[#F2F2F7] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#f75142] transition-all duration-300"
                          style={{ width: `${pwStrength}%` }}
                        />
                      </div>
                      <div className="flex justify-between text-[11px] text-[#6E6E73]">
                        <span>Força da palavra-passe</span>
                        <span className="font-semibold text-[#232529]">
                          {pwStrength <= 25
                            ? 'Fraca'
                            : pwStrength <= 50
                            ? 'Média'
                            : pwStrength <= 75
                            ? 'Boa'
                            : 'Forte e segura'}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                    Confirmar nova palavra-passe
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirmPw ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full h-11 px-4 pr-11 rounded-[14px] bg-[#F2F2F7] border-0 text-[13.5px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPw(!showConfirmPw)}
                      aria-label="Mostrar ou ocultar confirmação"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73] hover:text-[#232529] cursor-pointer"
                    >
                      <SigreIcon name={showConfirmPw ? 'visibility_off' : 'visibility'} size={18} />
                    </button>
                  </div>
                </div>

                <SoftCard variant="inset" padding="sm" className="text-[12px] text-[#6E6E73] space-y-1.5">
                  <div className="font-semibold text-[#232529]">
                    Requisitos de segurança da palavra-passe
                  </div>
                  <div
                    className={`flex items-center gap-1.5 ${
                      newPassword.length >= 6 ? 'text-[#232529] font-semibold' : 'text-[#6E6E73]'
                    }`}
                  >
                    <SigreIcon name="check" size={14} /> Pelo menos 6 caracteres (recomendado 8+)
                  </div>
                  <div
                    className={`flex items-center gap-1.5 ${
                      /[0-9]/.test(newPassword) ? 'text-[#232529] font-semibold' : 'text-[#6E6E73]'
                    }`}
                  >
                    <SigreIcon name="check" size={14} /> Pelo menos um número ou símbolo
                  </div>
                </SoftCard>

                <div className="pt-1 flex justify-end">
                  <ActionProgressButton
                    type="submit"
                    variant="primary"
                    icon="lock"
                    busyLabel="A actualizar..."
                  >
                    Actualizar Palavra-passe
                  </ActionProgressButton>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </ModalShell>
  );
};

