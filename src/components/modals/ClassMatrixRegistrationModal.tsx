import React from 'react';
import { RoomRegistrationModal } from './RoomRegistrationModal';
import type { UserAccount } from '../../types';

interface ClassMatrixRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (newClass: any) => void;
  schoolName?: string;
  schoolId?: string;
  directorName?: string;
  currentUser?: UserAccount | null;
}

/**
 * Delegação directa para o fluxo unificado de Turma Real em Sala Física,
 * garantindo unicidade de turma, partilha livre de sala e limite 45+ auditado.
 */
export const ClassMatrixRegistrationModal: React.FC<ClassMatrixRegistrationModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  schoolName = '',
  schoolId = '',
  directorName = '',
  currentUser = null,
}) => {
  return (
    <RoomRegistrationModal
      isOpen={isOpen}
      onClose={onClose}
      onSuccess={(payload) => {
        const t = payload?.turma;
        const r = payload?.room;
        onSuccess({
          ...payload,
          id: t?.id || payload?.id || `class-${Date.now()}`,
          name: t ? `${t.classe} — ${t.nome}` : payload?.name || 'Turma',
          gradeClass: t?.classe || payload?.gradeClass || '1.ª Classe',
          room: r?.nome || payload?.room || 'Sala 1',
          turma: t?.nome || payload?.turmaName || 'Turma A',
          period: t?.turno || payload?.period || 'Manhã',
          studentCount: t?.capacidadeMaxima || payload?.capacity || 45,
          status: 'Ativa',
          schoolName,
          directorName,
        });
      }}
      schoolName={schoolName}
      schoolId={schoolId}
      directorName={directorName}
      currentUser={currentUser}
      initialMode="turma_only"
    />
  );
};
