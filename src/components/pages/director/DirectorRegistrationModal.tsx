import React, { Suspense } from 'react';
import { lazyWithChunkRetry } from '../../../utils/runtimeRecovery';
import type { AdminSchool, UserAccount } from '../../../types';

const StudentRegistrationModal = lazyWithChunkRetry(() =>
  import('../../modals/StudentRegistrationModal').then((m) => ({ default: m.StudentRegistrationModal }))
);
const TeacherRegistrationModal = lazyWithChunkRetry(() =>
  import('../../modals/TeacherRegistrationModal').then((m) => ({ default: m.TeacherRegistrationModal }))
);
const RoomRegistrationModal = lazyWithChunkRetry(() =>
  import('../../modals/RoomRegistrationModal').then((m) => ({ default: m.RoomRegistrationModal }))
);
const ClassMatrixRegistrationModal = lazyWithChunkRetry(() =>
  import('../../modals/ClassMatrixRegistrationModal').then((m) => ({ default: m.ClassMatrixRegistrationModal }))
);

interface DirectorRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  entityType: 'professores' | 'alunos' | 'salas' | 'classes';
  onSuccess: (newItem: any) => void;
  initialData?: any;
  schoolName?: string;
  schoolId?: string;
  schools?: AdminSchool[];
  lockSchool?: boolean;
  directorName?: string;
  currentUser?: UserAccount | null;
}

export const DirectorRegistrationModal: React.FC<DirectorRegistrationModalProps> = ({
  isOpen,
  onClose,
  entityType,
  onSuccess,
  initialData,
  schoolName = '',
  schoolId,
  schools,
  lockSchool = true,
  directorName = 'Director de Escola',
  currentUser = null,
}) => {
  if (!isOpen) return null;

  if (entityType === 'alunos') {
    return (
      <Suspense fallback={null}>
        <StudentRegistrationModal
          isOpen={isOpen}
          onClose={onClose}
          onSuccess={onSuccess}
          initialData={initialData}
          defaultGradeClass="4ª Classe"
          defaultTurma="Turma A"
          defaultRoom="Sala 03"
          defaultPeriod="Manhã"
          schoolName={schoolName}
          schoolId={schoolId}
          schools={schools}
          lockSchool={lockSchool}
          currentUser={currentUser}
        />
      </Suspense>
    );
  }

  if (entityType === 'professores') {
    return (
      <Suspense fallback={null}>
        <TeacherRegistrationModal
          isOpen={isOpen}
          onClose={onClose}
          initialData={initialData}
          defaultSchoolName={schoolName}
          defaultSchoolId={schoolId}
          schools={schools}
          lockSchool={lockSchool}
          defaultMunicipality="Quêssua"
          defaultProvince="Malanje"
          authorName={directorName}
          onSuccess={(teacherData) => {
            const existingAssignments = Array.isArray(teacherData.assignedTurmas)
              ? teacherData.assignedTurmas
              : [];
            const primaryAsg = existingAssignments[0];
            const formattedTeacher = {
              id: teacherData.id,
              name: teacherData.nomeCompleto,
              schoolName: teacherData.nomeEscola || schoolName,
              schoolId: teacherData.escolaId || schoolId,
              gradeClass: primaryAsg?.gradeClass || 'Sem turma atribuída',
              room: primaryAsg?.room || 'A definir',
              turma: primaryAsg?.turma || '---',
              shift: primaryAsg?.shift || teacherData.primaryShift || teacherData.turnos[0] || 'Manhã',
              subject: teacherData.disciplinas || 'Sem disciplinas atribuídas',
              phone: teacherData.telefone,
              email: teacherData.email,
              status: teacherData.status || 'Ativo',
              bi: teacherData.biNif,
              assignedTurmas: existingAssignments,
              _clearAssignments: existingAssignments.length === 0,
              registrationData: teacherData,
            };
            onSuccess(formattedTeacher);
            onClose();
          }}
        />
      </Suspense>
    );
  }

  if (entityType === 'salas') {
    return (
      <Suspense fallback={null}>
        <RoomRegistrationModal
          isOpen={isOpen}
          onClose={onClose}
          onSuccess={onSuccess}
          schoolName={schoolName}
          schoolId={schoolId}
          directorName={directorName}
          currentUser={currentUser}
        />
      </Suspense>
    );
  }

  if (entityType === 'classes') {
    return (
      <Suspense fallback={null}>
        <ClassMatrixRegistrationModal
          isOpen={isOpen}
          onClose={onClose}
          onSuccess={onSuccess}
          schoolName={schoolName}
          schoolId={schoolId}
          directorName={directorName}
        />
      </Suspense>
    );
  }

  return null;
};
