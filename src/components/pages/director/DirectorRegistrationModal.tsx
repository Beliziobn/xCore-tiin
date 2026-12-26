import React from 'react';
import { StudentRegistrationModal } from '../../modals/StudentRegistrationModal';
import { TeacherRegistrationModal } from '../../modals/TeacherRegistrationModal';
import { RoomRegistrationModal } from '../../modals/RoomRegistrationModal';
import { ClassMatrixRegistrationModal } from '../../modals/ClassMatrixRegistrationModal';

import type { AdminSchool, UserAccount } from '../../../types';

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

  // If entity is 'alunos', render the comprehensive Student Registration Modal
  if (entityType === 'alunos') {
    return (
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
    );
  }

  // If entity is 'professores', render the comprehensive Teacher Registration Modal
  if (entityType === 'professores') {
    return (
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
    );
  }

  // If entity is 'salas', render Cadastrar Nova Sala Escolar modal
  if (entityType === 'salas') {
    return (
      <RoomRegistrationModal
        isOpen={isOpen}
        onClose={onClose}
        onSuccess={onSuccess}
        schoolName={schoolName}
        schoolId={schoolId}
        directorName={directorName}
        currentUser={currentUser}
      />
    );
  }

  // If entity is 'classes', render Cadastrar Nova Matriz de Classe modal
  if (entityType === 'classes') {
    return (
      <ClassMatrixRegistrationModal
        isOpen={isOpen}
        onClose={onClose}
        onSuccess={onSuccess}
        schoolName={schoolName}
        schoolId={schoolId}
        directorName={directorName}
        currentUser={currentUser}
      />
    );
  }

  return null;
};

