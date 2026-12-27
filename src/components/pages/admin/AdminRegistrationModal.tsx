import React, { Suspense, useEffect } from 'react';
import type { AdminSchool, AdminTeacher, AdminStudent, AdminDirector } from '../../../types';
import { lazyWithChunkRetry } from '../../../utils/runtimeRecovery';
import { initialAdminSchools } from '../../../data/adminData';
import { ModalLoadingSkeleton } from '../../common/ViewSkeletons';
import {
  loadStudentRegistrationModal,
  loadTeacherRegistrationModal,
  loadSchoolRegistrationModal,
  loadDirectorRegistrationModal,
} from '../../../utils/routePrefetch';

const StudentRegistrationModal = lazyWithChunkRetry(loadStudentRegistrationModal);
const TeacherRegistrationModal = lazyWithChunkRetry(loadTeacherRegistrationModal);
const SchoolRegistrationModal = lazyWithChunkRetry(loadSchoolRegistrationModal);
const DirectorRegistrationModal = lazyWithChunkRetry(loadDirectorRegistrationModal);

export type AdminModalType = 'school' | 'teacher' | 'student' | 'director' | null;

interface AdminRegistrationModalProps {
  type: AdminModalType;
  isOpen: boolean;
  onClose: () => void;
  onAddSchool?: (school: AdminSchool) => void | Promise<void>;
  onAddTeacher?: (teacher: AdminTeacher) => void | Promise<void>;
  onAddStudent?: (student: AdminStudent) => void | Promise<void>;
  onAddDirector?: (director: AdminDirector) => void | Promise<void>;
  availableSchools: string[];
  schools?: AdminSchool[];
}

export const AdminRegistrationModal: React.FC<AdminRegistrationModalProps> = ({
  type,
  isOpen,
  onClose,
  onAddSchool,
  onAddTeacher,
  onAddStudent,
  onAddDirector,
  availableSchools,
  schools,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    if (type === 'school') void loadSchoolRegistrationModal();
    else if (type === 'student') void loadStudentRegistrationModal();
    else if (type === 'teacher') void loadTeacherRegistrationModal();
    else if (type === 'director') void loadDirectorRegistrationModal();
  }, [isOpen, type]);

  if (!isOpen || !type) return null;

  if (type === 'school') {
    return (
      <Suspense fallback={<ModalLoadingSkeleton label="A preparar formulário da escola..." />}>
        <SchoolRegistrationModal
          isOpen={isOpen}
          onClose={onClose}
          defaultMunicipality="Quêssua"
          defaultProvince="Malanje"
          onSuccess={async (newSchool) => {
            await onAddSchool?.(newSchool);
            onClose();
          }}
        />
      </Suspense>
    );
  }

  if (type === 'student') {
    const schoolsList = (schools && schools.length > 0) ? schools : initialAdminSchools;
    return (
      <Suspense fallback={<ModalLoadingSkeleton label="A preparar formulário de matrícula..." />}>
        <StudentRegistrationModal
          isOpen={isOpen}
          onClose={onClose}
          schools={schoolsList}
          lockSchool={false}
          onSuccess={async (regData) => {
            const newStudent: AdminStudent = {
              id: regData.id || `std-${Date.now()}`,
              name: (regData.nomeCompleto || regData.name).trim(),
              gender: regData.genero === 'M' ? 'M' : 'F',
              gradeClass: regData.classeEtapaModulo || regData.classe,
              room: regData.sala || 'Sala 03',
              turma: regData.turma,
              guardianName: regData.encarregado.trim() || 'Encarregado de Educação',
              location: regData.endereco || `${regData.municipio || 'Quêssua'}, ${regData.provincia || 'Malanje'}`,
              presenceRate: 97.5,
              hasDocuments: regData.tipoDocumento !== 'sem Documento',
              documentType: regData.tipoDocumento,
              numeroDocumento: regData.numeroDocumento,
              dataNascimento: regData.dataNascimento,
              idade: regData.idade,
              albinismo: Boolean(regData.albinismo),
              condicaoMatricula: regData.condicaoMatricula,
              foto: regData.foto,
              anexoDocumentoNome: regData.anexoDocumentoNome,
              performanceScore: 0,
              schoolName: regData.escola || schoolsList[0]?.name || availableSchools[0] || '',
              schoolId: regData.schoolId || schoolsList[0]?.id,
              schoolType: regData.naturezaEscola || 'Pública',
              registrationData: regData,
            };
            await onAddStudent?.(newStudent);
          }}
          defaultGradeClass="4ª Classe"
          defaultTurma="Turma A"
          defaultRoom="Sala 03"
          defaultPeriod="Manhã"
          schoolName={schoolsList[0]?.name || availableSchools[0] || ''}
          schoolId={schoolsList[0]?.id}
        />
      </Suspense>
    );
  }

  if (type === 'teacher') {
    const schoolsList = (schools && schools.length > 0) ? schools : initialAdminSchools;
    return (
      <Suspense fallback={<ModalLoadingSkeleton label="A preparar formulário de docente..." />}>
        <TeacherRegistrationModal
          isOpen={isOpen}
          onClose={onClose}
          schools={schoolsList}
          defaultSchoolId={schoolsList[0]?.id}
          defaultSchoolName={schoolsList[0]?.name || availableSchools[0] || ''}
          lockSchool={false}
          defaultMunicipality="Quêssua"
          defaultProvince="Malanje"
          authorName="Administrador Municipal"
          onSuccess={async (teacherData) => {
            const existingAssignments = Array.isArray(teacherData.assignedTurmas)
              ? teacherData.assignedTurmas
              : [];
            const primaryAsg = existingAssignments[0];
            const newTeacher: AdminTeacher = {
              id: teacherData.id,
              name: teacherData.nomeCompleto,
              phone: teacherData.telefone,
              gradeClass: primaryAsg?.gradeClass || 'Sem turma atribuída',
              room: primaryAsg?.room || 'A definir',
              turma: primaryAsg?.turma || '---',
              category: teacherData.funcaoCategoria,
              location: `${teacherData.municipioEscola} (${teacherData.provinciaEscola})`,
              schoolName: teacherData.nomeEscola,
              schoolId: teacherData.escolaId,
              status: teacherData.status || 'Ativo',
              presenceRate: 99.0,
              subject: teacherData.disciplinas || 'Sem disciplinas atribuídas',
              assignedTurmas: existingAssignments,
              _clearAssignments: existingAssignments.length === 0,
              registrationData: teacherData,
            };
            await onAddTeacher?.(newTeacher);
          }}
        />
      </Suspense>
    );
  }

  if (type === 'director') {
    const schoolsList = (schools && schools.length > 0) ? schools : initialAdminSchools;
    return (
      <Suspense fallback={<ModalLoadingSkeleton label="A preparar formulário de director..." />}>
        <DirectorRegistrationModal
          isOpen={isOpen}
          onClose={onClose}
          schools={schoolsList}
          authorName="Administrador Municipal"
          onSuccess={async (dirData) => {
            const newDirector: AdminDirector = {
              id: dirData.id,
              name: dirData.nomeCompleto,
              schoolName: dirData.nomeEscola,
              phone: dirData.telefone,
              email: dirData.emailInstitucional || dirData.emailPessoal || `${dirData.nomeCompleto.toLowerCase().replace(/\s+/g, '.')}@sigre.edu.ao`,
              appointmentYear: parseInt(dirData.dataNomeacao.split('-')[0], 10) || 2025,
              status: dirData.situacaoMandato === 'Anterior / Histórico' ? 'Anterior' : 'Ativo',
              performanceRating: 92,
              teachersCount: dirData.professoresSobDirecao || 22,
              studentsCount: dirData.alunosSobDirecao || 450,
              location: `${dirData.municipioEscola} (${dirData.provinciaEscola})`,
              registrationData: dirData,
            };
            await onAddDirector?.(newDirector);
            onClose();
          }}
        />
      </Suspense>
    );
  }

  return null;
};
