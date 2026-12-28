import React, { useState, useEffect } from 'react';
import type { PendingApplication } from '../../types';
import { SigreIcon } from '../ui/SigreIcon';
import {
  ModalShell,
  SoftCard,
  StatusPill,
  ActionProgressButton,
  ConfirmDestructiveAction,
} from '../ui/SigrePrimitives';
import {
  formatAngolaPhoneDisplay,
  formatDateTimeNoSeconds,
  validatedTextareaClass,
} from '../ui/ValidatedField';
import { SigreAutoTextarea } from '../ui/SigreAutoTextarea';

const formatSchoolNameDisplay = (name?: string): string =>
  String(name || '')
    .replace(/\bN[º°]\s*/gi, 'N.º ')
    .replace(/\s+/g, ' ')
    .trim();

interface TeacherApplicationModalProps {
  isOpen: boolean;
  application: PendingApplication | null;
  onClose: () => void;
  onApprove: (applicationId: string) => void | Promise<void>;
  onReject: (applicationId: string, reason: string) => void | Promise<void>;
}

export const TeacherApplicationModal: React.FC<TeacherApplicationModalProps> = ({
  isOpen,
  application,
  onClose,
  onApprove,
  onReject,
}) => {
  const [rejectReason, setRejectReason] = useState('');
  const [isRejecting, setIsRejecting] = useState(false);
  const [isRejectConfirmOpen, setIsRejectConfirmOpen] = useState(false);
  const [rejectTouched, setRejectTouched] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setRejectReason('');
      setIsRejecting(false);
      setIsRejectConfirmOpen(false);
      setRejectTouched(false);
    }
  }, [isOpen, application?.id]);

  if (!isOpen || !application) return null;

  const formattedPhone = formatAngolaPhoneDisplay(application.phone) || '—';
  const formattedBi = String(application.biNumber || '').trim() || '—';
  const formattedCreatedAt = formatDateTimeNoSeconds(application.createdAt);
  const schoolDisplay = formatSchoolNameDisplay(application.schoolName) || application.schoolName || '—';

  const statusTone =
    application.status === 'aprovado'
      ? 'neutral'
      : application.status === 'rejeitado'
      ? 'alert-soft'
      : 'warning';

  const statusLabel =
    application.status === 'aprovado'
      ? 'Homologado na Escola'
      : application.status === 'rejeitado'
      ? 'Candidatura Indeferida'
      : 'Aguarda Despacho do Director';

  const handleApproveClick = async () => {
    await Promise.resolve(onApprove(application.id));
    onClose();
  };

  const handleOpenRejectConfirm = () => {
    setRejectTouched(true);
    if (!rejectReason.trim()) return;
    setIsRejectConfirmOpen(true);
  };

  const handleConfirmReject = async () => {
    if (!rejectReason.trim()) return;
    await Promise.resolve(onReject(application.id, rejectReason.trim()));
    setIsRejecting(false);
    onClose();
  };

  return (
    <>
      <ModalShell
        isOpen={isOpen}
        onClose={onClose}
        size="md"
        icon="school"
        title="Homologação de Professor(a) Titular"
        subtitle="Candidatura Docente · Revisão de dossiê e lotação pedagógica"
        headerRight={<StatusPill tone={statusTone}>{statusLabel}</StatusPill>}
        footer={
          <div className="w-full flex flex-wrap items-center justify-between gap-3">
            <span className="text-[12.5px] text-[#6E6E73]">
              Aprovação exclusiva pela <strong className="text-[#232529]">Direcção da Escola</strong>.
            </span>

            <div className="flex items-center gap-2">
              {isRejecting ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setIsRejecting(false);
                      setRejectTouched(false);
                    }}
                    className="h-10 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] text-[13px] font-semibold transition-colors cursor-pointer"
                  >
                    Cancelar Recusa
                  </button>
                  <ActionProgressButton
                    variant="danger"
                    icon="block"
                    busyLabel="A indeferir..."
                    disabled={!rejectReason.trim()}
                    onClick={handleOpenRejectConfirm}
                  >
                    Confirmar Indeferimento
                  </ActionProgressButton>
                </>
              ) : (
                <>
                  <ActionProgressButton
                    variant="danger"
                    icon="block"
                    disabled={application.status === 'aprovado'}
                    onClick={() => setIsRejecting(true)}
                  >
                    Recusar Candidatura
                  </ActionProgressButton>
                  <ActionProgressButton
                    variant="primary"
                    icon="check_circle"
                    busyLabel="A homologar..."
                    actionKey={`approve-teacher-${application.id}`}
                    fingerprintParts={[application.id, 'approve']}
                    disabled={application.status === 'aprovado'}
                    onClick={handleApproveClick}
                  >
                    Validar & Admitir Professor(a)
                  </ActionProgressButton>
                </>
              )}
            </div>
          </div>
        }
      >
        <div className="space-y-5">
          {/* Metadados e Pré-Registo */}
          <SoftCard variant="inset" padding="sm" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[#6E6E73]">
              <span className="inline-flex items-center gap-1.5">
                <SigreIcon name="schedule" size={16} className="text-[#6E6E73]" />
                <span>
                  Inscrição enviada em{' '}
                  <strong className="text-[#232529] tabular-nums">{formattedCreatedAt}</strong>
                </span>
              </span>
              <span className="font-mono text-[12px] text-[#6E6E73]">
                {application.biNumber ? `B.I. ${formattedBi}` : 'Candidatura em análise'}
              </span>
            </div>

            <div className="flex items-start gap-2.5 pt-2 border-t border-[#E8E8ED]">
              <SigreIcon name="verified_user" size={18} className="text-[#232529] shrink-0 mt-0.5" />
              <div className="text-[12.5px]">
                <p className="font-bold text-[#232529]">
                  {application.isPreRegistered
                    ? 'Docente Pré-Registado na Escola'
                    : 'Candidatura Docente'}
                </p>
                <p className="text-[#6E6E73] mt-0.5">
                  {application.isPreRegistered
                    ? application.preRegisteredDetails ||
                      'Ficha já existente no livro de pessoal desta escola.'
                    : 'Confirme a especialidade e o n.º do B.I. antes de aprovar.'}
                </p>
              </div>
            </div>
          </SoftCard>

          {/* Identificação do Professor */}
          <div className="space-y-2.5">
            <h3 className="text-[11.5px] font-bold uppercase tracking-wider text-[#6E6E73]">
              Identificação do Professor
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <SoftCard variant="inset" padding="sm">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6E6E73] block">
                  Nome Completo
                </span>
                <span className="text-[14px] font-bold text-[#232529] flex items-center gap-2 mt-1">
                  <SigreIcon name="person" size={16} className="text-[#6E6E73] shrink-0" />
                  <span className="break-words">{application.fullName || '—'}</span>
                </span>
              </SoftCard>

              <SoftCard variant="inset" padding="sm">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6E6E73] block">
                  N.º do Bilhete de Identidade (B.I.)
                </span>
                <span className="text-[14px] font-bold text-[#232529] font-mono tabular-nums flex items-center gap-2 mt-1">
                  <SigreIcon name="badge" size={16} className="text-[#6E6E73] shrink-0" />
                  <span>{formattedBi}</span>
                </span>
              </SoftCard>

              <SoftCard variant="inset" padding="sm">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6E6E73] block">
                  Correio Electrónico
                </span>
                <span className="text-[14px] font-semibold text-[#232529] flex items-center gap-2 mt-1 min-w-0">
                  <SigreIcon name="mail" size={16} className="text-[#6E6E73] shrink-0" />
                  <span className="truncate">{application.email || '—'}</span>
                </span>
              </SoftCard>

              <SoftCard variant="inset" padding="sm">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6E6E73] block">
                  Telemóvel / WhatsApp
                </span>
                <span className="text-[14px] font-semibold text-[#232529] font-mono tabular-nums flex items-center gap-2 mt-1">
                  <SigreIcon name="call" size={16} className="text-[#6E6E73] shrink-0" />
                  <span>{formattedPhone}</span>
                </span>
              </SoftCard>
            </div>
          </div>

          {/* Lotação Pedagógica Solicitada */}
          <div className="space-y-2.5">
            <h3 className="text-[11.5px] font-bold uppercase tracking-wider text-[#6E6E73]">
              Lotação Pedagógica Solicitada
            </h3>
            <SoftCard variant="inset" padding="sm" className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6E6E73] block">
                    Instituição Escolar
                  </span>
                  <p className="text-[14px] font-bold text-[#232529] flex items-center gap-2 mt-1">
                    <SigreIcon name="account_balance" size={16} className="text-[#6E6E73] shrink-0" />
                    <span className="break-words">{schoolDisplay}</span>
                  </p>
                </div>
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6E6E73] block">
                    Município
                  </span>
                  <p className="text-[14px] font-semibold text-[#232529] flex items-center gap-2 mt-1">
                    <SigreIcon name="location_on" size={16} className="text-[#6E6E73] shrink-0" />
                    <span>{application.municipality || 'Quêssua'}</span>
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[#E8E8ED]">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6E6E73] block">
                    Disciplina / Cadeira
                  </span>
                  <p className="text-[14px] font-bold text-[#232529] flex items-center gap-2 mt-1">
                    <SigreIcon name="menu_book" size={16} className="text-[#6E6E73] shrink-0" />
                    <span>{application.subject || '—'}</span>
                  </p>
                </div>
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6E6E73] block">
                    Nível de Ensino / Classe
                  </span>
                  <p className="text-[14px] font-bold text-[#232529] flex items-center gap-2 mt-1">
                    <SigreIcon name="school" size={16} className="text-[#6E6E73] shrink-0" />
                    <span>{application.gradeClass || '—'}</span>
                  </p>
                </div>
              </div>
            </SoftCard>
          </div>

          {/* Observações */}
          {application.notes && (
            <div className="space-y-2">
              <h3 className="text-[11.5px] font-bold uppercase tracking-wider text-[#6E6E73]">
                Observações do Pedido
              </h3>
              <SoftCard variant="inset" padding="sm">
                <p className="text-[13px] text-[#383B42] leading-relaxed">
                  {application.notes}
                </p>
              </SoftCard>
            </div>
          )}

          {/* Campo de Justificativa de Recusa */}
          {isRejecting && (
            <SoftCard variant="inset" padding="sm" className="space-y-2 ring-1 ring-[#E05A4F]/30">
              <label
                htmlFor="teacher-app-reject-reason"
                className="text-[12.5px] font-semibold text-[#232529] block"
              >
                Motivo da Recusa / Indeferimento <span className="text-[#E05A4F]">*</span>
              </label>
              <SigreAutoTextarea
                id="teacher-app-reject-reason"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Ex.: Não há vaga na disciplina solicitada ou documentação pedagógica incompleta..."
                minRows={3}
                className={validatedTextareaClass(
                  rejectTouched && !rejectReason.trim() ? 'invalid' : 'idle'
                )}
              />
              {rejectTouched && !rejectReason.trim() && (
                <p className="text-[12px] text-[#E05A4F]">
                  Indique o motivo da recusa antes de confirmar o indeferimento.
                </p>
              )}
            </SoftCard>
          )}
        </div>
      </ModalShell>

      <ConfirmDestructiveAction
        isOpen={isRejectConfirmOpen}
        onClose={() => setIsRejectConfirmOpen(false)}
        onConfirm={handleConfirmReject}
        title="Confirmar Indeferimento de Candidatura"
        description={`Tem a certeza de que pretende indeferir a candidatura docente de "${application.fullName}" com o motivo indicado?`}
        confirmLabel="Confirmar Indeferimento"
        cancelLabel="Voltar"
        busyLabel="A indeferir..."
      />
    </>
  );
};
