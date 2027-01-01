import React, { useState, useEffect, useMemo, useRef } from 'react';
import { CheckCircle2, Search, UserCheck, UserX, GraduationCap, Briefcase, RefreshCw, X, BookOpen, Eye, LayoutGrid, List } from 'lucide-react';
import type { 
  PendingApplication, 
  DirectorTeacher, 
  AdminStudent, 
  PendingApprovalComplementaryData, 
  TeacherRegistrationData 
} from '../../../types';
import type { CloudPageCursor } from '../../../utils/firestoreSync';
import { PaginationControls } from '../../PaginationControls';
import { getPendingApplications, approveApplicationAsync, rejectApplicationAsync, resolveSchoolDirectorName, isSchoolDirectorApproval, schoolsMatch, deduplicateApplicationsList, syncApplicationsFromServer, syncArchivedApplicationsPage } from '../../../utils/authApprovalStorage';
import { PAGINATION_PAGE_SIZE } from '../../../utils/firestoreSync';
import { isSubdirectorOrNonTeachingRole, saveTeacher } from '../../../utils/teacherStorage';
import { saveStudent } from '../../../utils/studentStorage';
import { Hero } from '../../Hero';
import { SigreDatePicker } from '../../ui/SigreDatePicker';
import { SigreCheckbox } from '../../ui/SigreCheckbox';
import { SigreAutoTextarea } from '../../ui/SigreAutoTextarea';
import { ModalShell, ActionProgressButton, StatusPill } from '../../ui/SigrePrimitives';
import { SigreIcon } from '../../ui/SigreIcon';
import { showGlobalSaveToast } from '../../ui/SaveFeedbackProvider';
import { MobileFilterChips, NativeBottomSheet } from '../../mobile-native';
import { safeArray } from '../../../utils/gradeDataSanitizer';

interface DirectorApprovalsPageProps {
  onOpenGetStarted?: () => void;
  isLoggedIn?: boolean;
  directorName?: string;
  schoolName?: string;
  schoolId?: string;
  onAddTeacherGlobal?: (teacher: DirectorTeacher) => void;
  onAddStudentGlobal?: (student: AdminStudent) => void;
  showToast?: (msg: string) => void;
}

export const DirectorApprovalsPage: React.FC<DirectorApprovalsPageProps> = ({
  onOpenGetStarted,
  isLoggedIn = true,
  directorName = '',
  schoolName = '',
  schoolId = '',
  onAddTeacherGlobal,
  onAddStudentGlobal,
  showToast,
}) => {
  const [applications, setApplications] = useState<PendingApplication[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'pendente' | 'aprovado' | 'rejeitado'>('pendente');
  const [roleFilter, setRoleFilter] = useState<'todos' | 'professor' | 'aluno' | 'funcionario'>('todos');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [isMobileFilterSheetOpen, setIsMobileFilterSheetOpen] = useState(false);
  const [selectedApp, setSelectedApp] = useState<PendingApplication | null>(null);
  const [archiveCursor, setArchiveCursor] = useState<CloudPageCursor | null>(null);
  const [hasMoreArchive, setHasMoreArchive] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const hasInitializedStatusRef = useRef(false);

  // Approval Modal State
  const [isApproveModalOpen, setIsApproveModalOpen] = useState(false);
  const [appToApprove, setAppToApprove] = useState<PendingApplication | null>(null);
  const [assignedRoom, setAssignedRoom] = useState('Sala 04');
  const [assignedTurma, setAssignedTurma] = useState('Turma B');
  const [assignedShift, setAssignedShift] = useState<'Manhã' | 'Tarde'>('Manhã');
  const [approvalNotes, setApprovalNotes] = useState('');

  // Complementary Fields State (Directly filled by Director when documents are in hand)
  const [nivelAcademico, setNivelAcademico] = useState<string>('Licenciado');
  const [nivelAcademicoOutro, setNivelAcademicoOutro] = useState<string>('');
  const [anosServico, setAnosServico] = useState<number>(3);
  const [classificacaoPedagogica, setClassificacaoPedagogica] = useState<string>('Com magistério e com IMNE completo');
  const [especialidadeCurso, setEspecialidadeCurso] = useState<string>('');
  const [regimeTrabalho, setRegimeTrabalho] = useState<string>('Efectivo');
  const [numeroMecanograficoOuNif, setNumeroMecanograficoOuNif] = useState<string>('');
  const [numeroCertificadoDiploma, setNumeroCertificadoDiploma] = useState<string>('');
  const [documentosConferidosPresencialmente, setDocumentosConferidosPresencialmente] = useState<boolean>(true);
  const [dataInicioFuncoes, setDataInicioFuncoes] = useState<string>(new Date().toISOString().split('T')[0]);

  // Rejection Modal State
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false);
  const [appToReject, setAppToReject] = useState<PendingApplication | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadApplications = async () => {
    let directorApps: PendingApplication[] = [];
    try {
      const all = await syncApplicationsFromServer();
      directorApps = deduplicateApplicationsList(all).filter((a) => isSchoolDirectorApproval(a));
    } catch (err) {
      console.error('[DirectorApprovals] Erro ao carregar candidaturas:', err);
      const all = getPendingApplications();
      directorApps = deduplicateApplicationsList(all).filter((a) => isSchoolDirectorApproval(a));
    }
    setApplications(directorApps);
    if (!hasInitializedStatusRef.current && directorApps.length > 0) {
      const scoped = !schoolName && !schoolId
        ? directorApps
        : directorApps.filter((app) => schoolsMatch(app.schoolName, schoolName, app.schoolId, schoolId));
      if (scoped.length > 0) {
        hasInitializedStatusRef.current = true;
        const pendCount = scoped.filter((a) => a.status === 'pendente').length;
        const appCount = scoped.filter((a) => a.status === 'aprovado').length;
        if (pendCount === 0 && appCount > 0) {
          setStatusFilter('todos');
        }
      }
    }
  };

  const loadArchivePage = async (
    targetStatus: 'todos' | 'pendente' | 'aprovado' | 'rejeitado',
    append: boolean = false
  ) => {
    if (isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const res = await syncArchivedApplicationsPage({
        status: targetStatus,
        pageSize: PAGINATION_PAGE_SIZE,
        cursor: append ? archiveCursor : null,
      });
      setApplications(res.merged.filter((a) => isSchoolDirectorApproval(a)));
      setArchiveCursor(res.lastDoc);
      setHasMoreArchive(res.hasMore);
    } catch (err) {
      console.error('[DirectorApprovals] Erro ao carregar arquivo de candidaturas:', err);
    } finally {
      setIsLoadingMore(false);
    }
  };

  useEffect(() => {
    loadApplications();
    const handleSync = () => {
      const localApps = deduplicateApplicationsList(getPendingApplications()).filter((a) =>
        isSchoolDirectorApproval(a)
      );
      setApplications(localApps);
    };
    window.addEventListener('sigre-data-synced', handleSync);
    return () => {
      window.removeEventListener('sigre-data-synced', handleSync);
    };
  }, []);

  useEffect(() => {
    setArchiveCursor(null);
    setHasMoreArchive(false);
    if (statusFilter === 'aprovado' || statusFilter === 'rejeitado' || statusFilter === 'todos') {
      loadArchivePage(statusFilter, false);
    }
  }, [statusFilter]);

  // Applications scoped strictly to this Director's chosen school
  const schoolScopedApps = useMemo(() => {
    if (!schoolName && !schoolId) return [];
    return applications.filter((app) =>
      schoolsMatch(app.schoolName, schoolName, app.schoolId, schoolId)
    );
  }, [applications, schoolName, schoolId]);

  // Filtered list
  const filteredApps = useMemo(() => {
    return schoolScopedApps.filter((app) => {
      // Status filter
      if (statusFilter !== 'todos' && app.status !== statusFilter) return false;

      // Role filter
      if (roleFilter !== 'todos' && app.type !== roleFilter) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = app.fullName.toLowerCase().includes(q);
        const matchesBi = app.biNumber.toLowerCase().includes(q);
        const matchesEmail = app.email.toLowerCase().includes(q);
        const matchesSubject = app.subject?.toLowerCase().includes(q);
        const matchesPhone = app.phone.toLowerCase().includes(q);
        const matchesSchool = app.schoolName?.toLowerCase().includes(q);
        return matchesName || matchesBi || matchesEmail || matchesSubject || matchesPhone || matchesSchool;
      }

      return true;
    });
  }, [schoolScopedApps, statusFilter, roleFilter, searchQuery]);

  const LIST_PAGE_SIZE = 35;
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, roleFilter, searchQuery, viewMode]);

  const paginatedApps = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredApps.length / LIST_PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * LIST_PAGE_SIZE;
    return filteredApps.slice(start, start + LIST_PAGE_SIZE);
  }, [filteredApps, currentPage]);

  // Counts
  const counts = useMemo(() => {
    const total = schoolScopedApps.length;
    const pendentes = schoolScopedApps.filter((a) => a.status === 'pendente').length;
    const aprovados = schoolScopedApps.filter((a) => a.status === 'aprovado').length;
    const rejeitados = schoolScopedApps.filter((a) => a.status === 'rejeitado').length;
    const taxaAprovacao = total > 0 ? Math.round((aprovados / total) * 100) : 100;
    return {
      total,
      pendentes,
      aprovados,
      rejeitados,
      taxaAprovacao,
    };
  }, [schoolScopedApps]);

  // Handle open approval modal
  const handleOpenApprove = (app: PendingApplication) => {
    setAppToApprove(app);
    const isNonTeachingOrSubdirector = isSubdirectorOrNonTeachingRole(app);
    setAssignedRoom(app.assignedRoom || (isNonTeachingOrSubdirector ? 'Gabinete da Subdirecção' : 'Sala 03'));
    setAssignedTurma(
      isNonTeachingOrSubdirector
        ? 'Sem Turma (Cargo Diretivo)'
        : app.gradeClass || app.assignedTurma || 'Turma A'
    );
    setAssignedShift((app.assignedShift as any) || 'Manhã');
    setApprovalNotes(app.notes || `Homologado e integrado no corpo escolar da ${schoolName}.`);

    // Intelligent default values for complementary fields based on role or prior data
    const defaultNivel = app.nivelAcademico || (
      app.type === 'professor' ? 'Licenciado' : 
      app.type === 'aluno' ? '7.ª a 8.ª classe' : 
      '11.ª a 12.ª classe'
    );
    setNivelAcademico(defaultNivel);
    setNivelAcademicoOutro(app.nivelAcademicoOutro || '');
    setAnosServico(typeof app.anosServico === 'number' ? app.anosServico : (app.type === 'professor' ? 4 : 1));
    setClassificacaoPedagogica(app.classificacaoPedagogica || 'Com magistério e com IMNE completo');
    setEspecialidadeCurso(app.especialidadeCurso || app.subject || (app.type === 'professor' ? 'Língua Portuguesa' : 'Educação Básica'));
    setRegimeTrabalho(app.regimeTrabalho || 'Efectivo');
    setNumeroMecanograficoOuNif(app.numeroMecanograficoOuNif || '');
    setNumeroCertificadoDiploma(app.numeroCertificadoDiploma || `CERT-MED-${Math.floor(100000 + Math.random() * 900000)}/2026`);
    setDocumentosConferidosPresencialmente(app.documentosConferidosPresencialmente ?? true);
    setDataInicioFuncoes(app.dataInicioFuncoes || new Date().toISOString().split('T')[0]);

    setIsApproveModalOpen(true);
  };

  // Confirm Approval
  const handleConfirmApprove = async () => {
    if (!appToApprove) return;
    setIsSubmitting(true);

    const finalNivelAcademico = nivelAcademico === 'Outro' && nivelAcademicoOutro.trim()
      ? nivelAcademicoOutro.trim()
      : nivelAcademico;

    const compData: PendingApprovalComplementaryData = {
      nivelAcademico: finalNivelAcademico,
      nivelAcademicoOutro: nivelAcademicoOutro.trim(),
      anosServico: Number(anosServico) || 0,
      classificacaoPedagogica,
      especialidadeCurso: especialidadeCurso.trim() || appToApprove.subject || '',
      regimeTrabalho,
      numeroMecanograficoOuNif: numeroMecanograficoOuNif.trim(),
      numeroCertificadoDiploma: numeroCertificadoDiploma.trim(),
      documentosConferidosPresencialmente,
      dataInicioFuncoes,
      observacoesComplementares: approvalNotes.trim(),
    };

    try {
      const effectiveDirectorName =
        appToApprove.approverDirectorName ||
        resolveSchoolDirectorName(null, appToApprove.schoolName || schoolName) ||
        directorName;
      const res = await approveApplicationAsync(appToApprove.id, effectiveDirectorName, compData);
      if (res.success && res.app) {
        const updated = res.app;
        loadApplications();

        // If teacher, integrate into school teachers with full registrationData enriched
        if (updated.type === 'professor') {
          const targetSchoolName = updated.schoolName || schoolName;
          const targetSchoolId = updated.schoolId || schoolId;
          const teacherId = updated.userId || 'prof-' + Date.now();
          const subjectLabel = especialidadeCurso || updated.subject || 'Educação Básica';
          const gradeClassLabel = updated.gradeClass || assignedTurma || '6ª Classe';
          const initialAssignment = [
            {
              id: 'turma-' + Date.now(),
              gradeClass: gradeClassLabel,
              room: assignedRoom,
              turma: assignedTurma,
              shift: assignedShift,
              subject: subjectLabel,
            },
          ];

          const regData: TeacherRegistrationData = {
            id: teacherId,
            nomeCompleto: updated.fullName,
            biNif: updated.biNumber || '',
            sexo: 'Masculino',
            dataNascimento: '1988-06-15',
            faixaEtaria: (Number(anosServico) >= 10 ? '35-39' : Number(anosServico) >= 5 ? '30-34' : '25-29') as any,
            telefone: updated.phone,
            email: updated.email,
            morada: 'Bairro Central, Quêssua',
            provinciaResidencia: 'Malanje',
            municipioResidencia: 'Quêssua',
            escolaId: targetSchoolId,
            naturezaEscola: 'Pública',
            nomeEscola: targetSchoolName,
            provinciaEscola: 'Malanje',
            municipioEscola: 'Quêssua',
            tipoInstituicao: 'Escola com classe de Iniciação',
            niveisLecciona: [{ id: 'primario', nome: gradeClassLabel }],
            funcaoCategoria: 'Docente / Professor',
            temFormacaoPedagogica: classificacaoPedagogica !== 'Sem Magistério e sem Formação pedagógica',
            temMagisterioCompleto: classificacaoPedagogica.includes('magistério'),
            temImneCompleto: classificacaoPedagogica.includes('IMNE'),
            temOutraFormacaoPedagogica: false,
            classificacaoPedagogica: classificacaoPedagogica as any,
            nivelAcademico: finalNivelAcademico as any,
            regimeTrabalho: regimeTrabalho as any,
            anosServico: Number(anosServico) || 0,
            disciplinas: subjectLabel,
            possuiValidacaoHabilitacoes: documentosConferidosPresencialmente,
            documentoValidacaoNome: numeroCertificadoDiploma || 'Certificado Oficial Homologado',
            numeroTurmas: 1,
            numeroAlunosAproximado: 45,
            assignedTurmas: initialAssignment,
            primaryGradeClass: gradeClassLabel,
            primaryRoom: assignedRoom,
            primaryTurma: assignedTurma,
            primaryShift: assignedShift,
            status: 'Ativo',
            turnos: [assignedShift],
            historicoAlteracoes: [
              {
                id: 'log-' + Date.now(),
                data: new Date().toLocaleDateString('pt-AO'),
                autor: effectiveDirectorName,
                acao: 'Homologação',
                detalhes: `Homologação direta pelo Director da Escola com documentos em mãos. Nível: ${finalNivelAcademico}, Tempo de Serviço: ${anosServico} anos, Regime: ${regimeTrabalho}.`,
              },
            ],
            criadoEm: new Date().toISOString(),
            atualizadoEm: new Date().toISOString(),
          };

          saveTeacher(regData, effectiveDirectorName);

          const newTeacher: DirectorTeacher = {
            id: teacherId,
            name: updated.fullName,
            schoolId: targetSchoolId,
            schoolName: targetSchoolName,
            gradeClass: gradeClassLabel,
            room: assignedRoom,
            turma: assignedTurma,
            directorName: effectiveDirectorName,
            location: `${assignedRoom} - Bloco Pedagógico`,
            subject: subjectLabel,
            presenceRate: 100,
            shift: assignedShift,
            status: 'Ativo',
            phone: updated.phone,
            email: updated.email,
            assignedTurmas: initialAssignment,
            registrationData: regData,
            schedule: [
              { day: 'Segunda', period: assignedShift === 'Manhã' ? '07h30 - 09h10' : '13h00 - 14h40', subject: subjectLabel, room: assignedRoom },
              { day: 'Quarta', period: assignedShift === 'Manhã' ? '09h30 - 11h10' : '15h00 - 16h40', subject: subjectLabel, room: assignedRoom },
            ],
          };

          if (onAddTeacherGlobal) {
            onAddTeacherGlobal(newTeacher);
          }
        } else if (updated.type === 'aluno') {
          const targetSchoolName = updated.schoolName || schoolName;
          const targetSchoolId = updated.schoolId || schoolId;
          const savedApprovedStudent = saveStudent({
            id: updated.userId || 'alu-' + Date.now(),
            name: updated.fullName,
            nomeCompleto: updated.fullName,
            genero: 'M',
            dataNascimento: '2012-03-10',
            idade: 14,
            tipoDocumento: documentosConferidosPresencialmente ? 'BI' : 'sem Documento',
            numeroDocumento: updated.biNumber,
            naturezaEscola: 'Pública',
            tipoEscolaModalidade: 'primario_regular',
            classeEtapaModulo: updated.gradeClass || '7.ª Classe',
            classe: updated.gradeClass || '7ª Classe',
            turma: assignedTurma,
            sala: assignedRoom,
            turno: assignedShift,
            escola: targetSchoolName,
            schoolId: targetSchoolId,
            condicaoMatricula: 'primeira_vez',
            encarregado: 'Encarregado(a) de Educação',
            telefone: updated.phone || '',
            endereco: 'Quêssua, Malanje',
            observacoes: approvalNotes,
          });
          if (onAddStudentGlobal) {
            const newStudent: AdminStudent = {
              id: savedApprovedStudent.id || updated.userId || 'alu-' + Date.now(),
              name: savedApprovedStudent.nomeCompleto || savedApprovedStudent.name,
              gender: savedApprovedStudent.genero === 'M' ? 'M' : 'F',
              gradeClass: savedApprovedStudent.classeEtapaModulo || savedApprovedStudent.classe || '7ª Classe',
              room: savedApprovedStudent.sala || assignedRoom,
              turma: savedApprovedStudent.turma || assignedTurma,
              guardianName: savedApprovedStudent.encarregado || 'Encarregado(a) de Educação',
              location: savedApprovedStudent.endereco || 'Quêssua, Malanje',
              presenceRate: 100,
              hasDocuments: documentosConferidosPresencialmente,
              documentType: savedApprovedStudent.tipoDocumento,
              numeroDocumento: savedApprovedStudent.numeroDocumento,
              performanceScore: 0,
              schoolName: savedApprovedStudent.escola || targetSchoolName,
              schoolId: savedApprovedStudent.schoolId || targetSchoolId,
              registrationData: savedApprovedStudent,
            };
            onAddStudentGlobal(newStudent);
          }
        }

        const notify = showToast || ((msg: string) => showGlobalSaveToast('success', msg));
        notify(`Inscrição de ${updated.fullName} homologada com dados complementares pela Direção!`);
      }
    } finally {
      setIsSubmitting(false);
      setIsApproveModalOpen(false);
      setAppToApprove(null);
    }
  };

  // Open Rejection Modal
  const handleOpenReject = (app: PendingApplication) => {
    setAppToReject(app);
    setRejectReason('');
    setIsRejectModalOpen(true);
  };

  // Confirm Rejection
  const handleConfirmReject = async () => {
    if (!appToReject || !rejectReason.trim()) return;
    setIsSubmitting(true);

    try {
      const res = await rejectApplicationAsync(appToReject.id, rejectReason.trim(), directorName);
      if (res.success) {
        loadApplications();
        const notify = showToast || ((msg: string) => showGlobalSaveToast('info', msg));
        notify(`Inscrição de ${appToReject.fullName} indeferida.`);
      }
    } finally {
      setIsSubmitting(false);
      setIsRejectModalOpen(false);
      setAppToReject(null);
    }
  };

  return (
    <div id="director-approvals-page" className="w-full min-h-screen bg-[#FFFFFF]">
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        customTitle="Homologações"
        customSubtitle=""
        breadcrumbs={[
          {
            label: 'Início',
            onClick: () =>
              window.dispatchEvent(new CustomEvent('sigre-navigate-view', { detail: { view: 'home' } })),
          },
          { label: 'Direção Escolar' },
          { label: 'Homologações' },
        ]}
        isLoggedIn={isLoggedIn}
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 relative z-10 space-y-4">
        {/* Mobile Search + Quick Filter Chips (< 768px) */}
        <div className="md:hidden space-y-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-[#5F6368] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Pesquisar nome, BI, email ou turma..."
              className="w-full min-h-[48px] pl-10 pr-9 rounded-[10px] border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] text-[#1F1F1F] placeholder:text-[#5F6368] focus:outline-none focus:border-2 focus:border-[#E05A4F]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5F6368] p-1 cursor-pointer"
                aria-label="Limpar pesquisa"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <MobileFilterChips
            activeId={statusFilter}
            onChange={(id) => setStatusFilter(id as any)}
            onOpenFilters={() => setIsMobileFilterSheetOpen(true)}
            activeFilterCount={roleFilter !== 'todos' ? 1 : 0}
            chips={[
              { id: 'pendente', label: 'Pendentes', count: counts.pendentes },
              { id: 'aprovado', label: 'Homologados', count: counts.aprovados },
              { id: 'rejeitado', label: 'Indeferidos', count: counts.rejeitados },
              { id: 'todos', label: 'Todos', count: counts.total },
            ]}
          />
        </div>

        {/* Unified Controls Toolbar (Desktop >= 768px) */}
        <section className="hidden md:block bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] divide-y divide-[#E8E8ED]">
          <div className="p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 md:pb-0 scrollbar-none tabular-nums">
              {[
                { key: "pendente", label: `Pendentes (${counts.pendentes})` },
                { key: "aprovado", label: `Homologados (${counts.aprovados})` },
                { key: "rejeitado", label: `Indeferidos (${counts.rejeitados})` },
                { key: "todos", label: `Todos (${counts.total})` },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key as any)}
                  className={`px-3.5 py-2 rounded-full text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                    statusFilter === tab.key
                      ? "bg-[#E05A4F] text-white shadow-[0_4px_12px_rgba(224, 90, 79,0.22)]"
                      : "bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED] hover:text-[#232529]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={loadApplications}
              className="px-4 py-2 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer self-start md:self-auto"
              title="Actualizar"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#6E6E73]" />
              <span>Sincronizar</span>
            </button>
          </div>

          <div className="p-3.5 sm:p-4 flex flex-col md:flex-row gap-2.5 items-stretch md:items-center justify-between">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[#6E6E73] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Pesquisar nome, BI, email ou turma..."
                className="w-full pl-11 pr-9 py-2.5 bg-[#F3F5F8] border-0 rounded-full text-xs sm:text-sm text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25 transition-colors placeholder:text-[#6E6E73]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73] hover:text-[#232529] cursor-pointer"
                  title="Limpar pesquisa"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none tabular-nums">
              {[
                { id: "todos", label: `Todos (${schoolScopedApps.length})` },
                { id: "professor", label: `Professores (${schoolScopedApps.filter((a) => a.type === "professor").length})` },
                { id: "aluno", label: `Alunos (${schoolScopedApps.filter((a) => a.type === "aluno").length})` },
                { id: "funcionario", label: `Subdirectores (${schoolScopedApps.filter((a) => a.type === "funcionario").length})` },
              ].map((rf) => (
                <button
                  key={rf.id}
                  type="button"
                  onClick={() => setRoleFilter(rf.id as any)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                    roleFilter === rf.id
                      ? "bg-[#E05A4F]/12 text-[#E05A4F]"
                      : "bg-[#F3F5F8] text-[#6E6E73] hover:text-[#232529] hover:bg-[#E8E8ED]"
                  }`}
                >
                  {rf.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 bg-[#F3F5F8] p-1 rounded-full shrink-0 self-end md:self-auto">
              <button
                type="button"
                onClick={() => setViewMode("cards")}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                  viewMode === "cards"
                    ? "bg-white text-[#232529] shadow-[0_2px_8px_rgba(35,37,41,0.06)]"
                    : "text-[#6E6E73] hover:text-[#232529]"
                }`}
                title="Cartões"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Cartões</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                  viewMode === "table"
                    ? "bg-white text-[#232529] shadow-[0_2px_8px_rgba(35,37,41,0.06)]"
                    : "text-[#6E6E73] hover:text-[#232529]"
                }`}
                title="Lista"
              >
                <List className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Lista</span>
              </button>
            </div>
          </div>
        </section>

        {/* Empty State */}
        {filteredApps.length === 0 ? (
          <div className="bg-white rounded-[28px] p-10 text-center shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
            <p className="text-sm font-semibold text-[#232529]">Nenhuma inscrição encontrada.</p>
            <button
              type="button"
              onClick={() => {
                setStatusFilter("todos");
                setRoleFilter("todos");
                setSearchQuery("");
              }}
              className="mt-3 px-4 py-2 bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold rounded-full transition-colors cursor-pointer"
            >
              Limpar filtros
            </button>
          </div>
        ) : (
          <>
          {/* Mobile Native Cards (< 768px) */}
          <div className="md:hidden space-y-3">
            {safeArray(paginatedApps).map((app) => {
              const isPending = app?.status === 'pendente';
              const isApproved = app?.status === 'aprovado';
              const isRejected = app?.status === 'rejeitado';
              const roleLabel =
                app?.roleRequested ||
                (app?.type === 'professor' ? 'Docente' : app?.type === 'aluno' ? 'Aluno' : 'Funcionário');
              return (
                <article
                  key={app?.id}
                  className={`rounded-[16px] bg-[#FFFFFF] border border-[#E1E3E8] p-4 space-y-3 ${
                    isRejected ? 'opacity-80' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <h4 className="text-[16px] font-semibold text-[#1F1F1F] leading-snug break-words">
                        {app?.fullName || 'Candidato'}
                      </h4>
                      <p className="text-[12px] text-[#5F6368] mt-0.5 truncate">{roleLabel}</p>
                    </div>
                    <div className="shrink-0">
                      {isPending && <StatusPill tone="warning">Pendente</StatusPill>}
                      {isApproved && <StatusPill tone="neutral">Homologado</StatusPill>}
                      {isRejected && <StatusPill tone="alert-soft">Indeferido</StatusPill>}
                    </div>
                  </div>

                  <div className="space-y-1 text-[13px] text-[#5F6368] leading-snug">
                    <p className="font-mono truncate">B.I.: {app?.biNumber || '—'}</p>
                    <p className="truncate">{app?.subject || app?.assignedTurma || app?.gradeClass || app?.schoolName || schoolName}</p>
                    {app?.phone && <p className="tabular-nums truncate">Tel: {app.phone}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E1E3E8]/70">
                    <button
                      type="button"
                      onClick={() => setSelectedApp(app)}
                      className="min-h-[44px] px-3.5 rounded-[12px] bg-[#F3F5F8] text-[#1F1F1F] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-4 h-4" />
                      <span>Dossiê</span>
                    </button>

                    {isPending && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenReject(app)}
                          className="min-h-[44px] px-3.5 rounded-[12px] bg-[#FDECEB] text-[#C94237] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <UserX className="w-4 h-4" />
                          <span>Recusar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenApprove(app)}
                          className="flex-1 min-h-[44px] px-3.5 rounded-[12px] bg-[#E05A4F] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <UserCheck className="w-4 h-4 text-white" />
                          <span>Homologar</span>
                        </button>
                      </>
                    )}

                    {isApproved && (
                      <button
                        type="button"
                        onClick={() => handleOpenReject(app)}
                        className="flex-1 min-h-[44px] px-3.5 rounded-[12px] bg-[#FDECEB] text-[#C94237] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <UserX className="w-4 h-4" />
                        <span>Invalidar</span>
                      </button>
                    )}

                    {isRejected && (
                      <button
                        type="button"
                        onClick={() => handleOpenApprove(app)}
                        className="flex-1 min-h-[44px] px-3.5 rounded-[12px] bg-[#E05A4F] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <UserCheck className="w-4 h-4 text-white" />
                        <span>Reactivar</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {/* Desktop View (>= 768px) */}
          <div className="hidden md:block">
          {viewMode === "table" ? (
          /* TABLE VIEW / PAUTA OFICIAL DE HOMOLOGAÇÕES */
          <div className="bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-[#F8F9FA] border-b border-[#E8E8ED] text-[11px] font-bold text-[#6E6E73]">
                    <th className="py-3 px-4">Candidato(a) / Perfil</th>
                    <th className="py-3 px-4">Categoria & Área</th>
                    <th className="py-3 px-4">N.º do BI / Doc</th>
                    <th className="py-3 px-4">Turma / Sala / Turno</th>
                    <th className="py-3 px-4">Data Registo</th>
                    <th className="py-3 px-4 text-center">Situação Oficial</th>
                    <th className="py-3 px-4 text-right">Acções</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E8ED]">
                  {paginatedApps.map((app) => {
                    const isPending = app.status === "pendente";
                    const isApproved = app.status === "aprovado";
                    const isRejected = app.status === "rejeitado";

                    return (
                      <tr key={app.id} className="hover:bg-[#F8F9FA] transition-colors group">
                        {/* Candidato */}
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-[#F3F5F8] text-[#232529] flex items-center justify-center font-bold text-xs shrink-0">
                              {app.fullName.charAt(0)}
                            </div>
                            <div className="min-w-0">
                              <span className="font-semibold text-[#232529] block truncate">
                                {app.fullName}
                              </span>
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#6E6E73] min-w-0">
                                <span className="truncate">{app.email}</span>
                                {app.phone && <span>{app.phone}</span>}
                                {(app.isLinkRequest || app.linkedTeacherId) && (
                                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#E05A4F]/10 text-[#E05A4F]">
                                    Pedido de vínculo
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Categoria */}
                        <td className="py-3.5 px-4">
                          <span className="font-medium text-[#232529] capitalize block">
                            {app.roleRequested || (app.type === "professor" ? "Docente" : app.type === "aluno" ? "Aluno" : "Colaborador")}
                          </span>
                          {(app.subject || app.gradeClass) && (
                            <span className="block text-[11px] text-[#6E6E73] mt-0.5">
                              {app.subject || app.gradeClass}
                            </span>
                          )}
                        </td>

                        {/* BI */}
                        <td className="py-3.5 px-4">
                          <span className="font-mono text-[#383B42] font-medium block text-xs">
                            {app.biNumber}
                          </span>
                          <span className="text-[11px] text-[#6E6E73] block mt-0.5">
                            {app.documentosConferidosPresencialmente ? 'Docs conferidos' : 'Por conferir'}
                          </span>
                        </td>

                        {/* Turma / Sala / Turno */}
                        <td className="py-3.5 px-4">
                          <span className="font-medium text-[#232529] text-xs block">
                            {app.assignedTurma || app.gradeClass || "A atribuir"}
                          </span>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#6E6E73]">
                            {app.assignedRoom && <span>{app.assignedRoom}</span>}
                            <span>{app.assignedShift || "Manhã"}</span>
                          </div>
                        </td>

                        {/* Data */}
                        <td className="py-3.5 px-4 text-[#6E6E73] text-[11px] whitespace-nowrap tabular-nums">
                          {app.createdAt ? app.createdAt.split(",")[0] : "Hoje"}
                        </td>

                        {/* Situação */}
                        <td className="py-3.5 px-4 text-center whitespace-nowrap">
                          {isPending && <StatusPill tone="warning">Pendente</StatusPill>}
                          {isApproved && <StatusPill tone="neutral">Homologado</StatusPill>}
                          {isRejected && <StatusPill tone="alert-soft">Inativo / Recusado</StatusPill>}
                        </td>

                        {/* Acções */}
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedApp(app)}
                              className="p-2 rounded-full text-xs font-semibold text-[#6E6E73] bg-[#F3F5F8] hover:bg-[#E8E8ED] hover:text-[#232529] cursor-pointer transition-colors"
                              title="Ver Dossiê Completo"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>

                            {isApproved && (
                              <button
                                type="button"
                                onClick={() => handleOpenReject(app)}
                                className="px-3 py-1.5 rounded-full text-xs font-semibold text-[#E05A4F] bg-[#E05A4F]/10 hover:bg-[#E05A4F]/15 cursor-pointer transition-colors flex items-center gap-1"
                                title="Invalidar Homologação (Tornar Inactivo)"
                              >
                                <UserX className="w-3.5 h-3.5" />
                                <span>Invalidar</span>
                              </button>
                            )}

                            {isRejected && (
                              <button
                                type="button"
                                onClick={() => handleOpenApprove(app)}
                                className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#E05A4F] hover:brightness-95 text-white cursor-pointer transition-all flex items-center gap-1"
                                title="Validar e Reactivar Homologação"
                              >
                                <UserCheck className="w-3.5 h-3.5 text-white" />
                                <span>Validar</span>
                              </button>
                            )}

                            {isPending && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenReject(app)}
                                  className="p-2 rounded-full text-xs font-semibold text-[#E05A4F] bg-[#E05A4F]/10 hover:bg-[#E05A4F]/15 cursor-pointer transition-colors"
                                  title="Indeferir Homologação"
                                >
                                  <UserX className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenApprove(app)}
                                  className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#E05A4F] hover:brightness-95 text-white cursor-pointer transition-all flex items-center gap-1"
                                  title="Homologar com Documentos"
                                >
                                  <UserCheck className="w-3.5 h-3.5 text-white" />
                                  <span>Homologar</span>
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          /* CARDS VIEW */
          <div className="space-y-3">
            {paginatedApps.map((app) => {
              const isPending = app.status === "pendente";
              const isApproved = app.status === "aprovado";
              const isRejected = app.status === "rejeitado";
              const roleLabel =
                app.roleRequested ||
                (app.type === "professor" ? "Docente" : app.type === "aluno" ? "Aluno" : "Funcionário");

              return (
                <article
                  key={app.id}
                  className={`bg-white rounded-[20px] p-4 shadow-[0_2px_12px_rgba(35,37,41,0.04)] ring-1 ring-[#232529]/[0.04] transition-all overflow-hidden min-w-0 ${
                    isRejected ? "opacity-75" : ""
                  }`}
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 min-w-0">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-full bg-[#F3F5F8] text-[#232529] flex items-center justify-center font-bold text-xs shrink-0">
                        {app.fullName.charAt(0)}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <h4 className="text-sm sm:text-[15px] font-bold text-[#232529] truncate">
                            {app.fullName}
                          </h4>
                          <span className="text-xs text-[#6E6E73]">{roleLabel}</span>
                          {(app.isLinkRequest || app.linkedTeacherId) && (
                            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#E05A4F]/10 text-[#E05A4F]">
                              Pedido de vínculo
                            </span>
                          )}
                          {isPending && <StatusPill tone="warning">Pendente</StatusPill>}
                          {isApproved && <StatusPill tone="neutral">Homologado</StatusPill>}
                          {isRejected && <StatusPill tone="alert-soft">Indeferido</StatusPill>}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#6E6E73] mt-0.5 min-w-0">
                          <span className="font-medium text-[#383B42] truncate">{app.schoolName || schoolName}</span>
                          {app.biNumber && <span className="font-mono text-[#6E6E73]">{app.biNumber}</span>}
                          {(app.subject || app.assignedTurma || app.gradeClass) && (
                            <span className="truncate">{app.subject || app.assignedTurma || app.gradeClass}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Concise Actions */}
                    <div className="flex flex-wrap items-center gap-1.5 lg:self-center shrink-0 border-t lg:border-t-0 pt-2.5 lg:pt-0 border-[#E8E8ED]">
                      <button
                        type="button"
                        onClick={() => setSelectedApp(app)}
                        className="px-3.5 py-1.5 rounded-full text-xs font-semibold text-[#232529] bg-[#F3F5F8] hover:bg-[#E8E8ED] transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Dossiê</span>
                      </button>

                      {isApproved && (
                        <button
                          type="button"
                          onClick={() => handleOpenReject(app)}
                          className="px-3.5 py-1.5 rounded-full text-xs font-semibold text-[#E05A4F] bg-[#E05A4F]/10 hover:bg-[#E05A4F]/15 transition-colors cursor-pointer flex items-center gap-1.5"
                          title="Invalidar homologação e tornar conta inactiva"
                        >
                          <UserX className="w-3.5 h-3.5" />
                          <span>Invalidar</span>
                        </button>
                      )}

                      {isRejected && (
                        <button
                          type="button"
                          onClick={() => handleOpenApprove(app)}
                          className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#E05A4F] hover:brightness-95 text-white transition-all flex items-center gap-1.5 cursor-pointer"
                          title="Validar e reactivar acesso"
                        >
                          <UserCheck className="w-3.5 h-3.5 text-white" />
                          <span>Reactivar</span>
                        </button>
                      )}

                      {isPending && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenReject(app)}
                            className="px-3.5 py-1.5 rounded-full text-xs font-semibold text-[#E05A4F] bg-[#E05A4F]/10 hover:bg-[#E05A4F]/15 transition-colors cursor-pointer flex items-center gap-1.5"
                          >
                            <UserX className="w-3.5 h-3.5" />
                            <span>Recusar</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenApprove(app)}
                            className="px-4 py-1.5 rounded-full text-xs font-bold bg-[#E05A4F] hover:brightness-95 text-white transition-all flex items-center gap-1.5 cursor-pointer"
                          >
                            <UserCheck className="w-3.5 h-3.5 text-white" />
                            <span>Homologar</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          )}
          </div>
          </>
        )}

        {filteredApps.length > 0 && (
          <PaginationControls
            currentPage={currentPage}
            totalItems={filteredApps.length}
            pageSize={LIST_PAGE_SIZE}
            onPageChange={setCurrentPage}
            itemLabel="homologações"
          />
        )}

        {hasMoreArchive && (
          <div className="mt-6 flex justify-center">
            <button
              type="button"
              disabled={isLoadingMore}
              onClick={() => loadArchivePage(statusFilter, true)}
              className="px-5 py-2.5 rounded-full bg-white hover:bg-[#F3F5F8] ring-1 ring-[#232529]/[0.06] text-xs font-bold text-[#232529] shadow-[0_2px_10px_rgba(35,37,41,0.04)] flex items-center gap-2 transition-all cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingMore ? 'animate-spin' : ''}`} />
              <span>
                {isLoadingMore
                  ? 'A carregar mais registos...'
                  : `Carregar mais registos (próximos ${PAGINATION_PAGE_SIZE})`}
              </span>
            </button>
          </div>
        )}
      </main>

      {/* Mobile Filters Sheet (< 768px) */}
      <NativeBottomSheet
        isOpen={isMobileFilterSheetOpen}
        onClose={() => setIsMobileFilterSheetOpen(false)}
        title="Filtrar Inscrições"
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-[13px] font-semibold text-[#1F1F1F]">Perfil / Cargo</label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'todos', label: `Todos (${schoolScopedApps.length})` },
                { id: 'professor', label: `Professores (${schoolScopedApps.filter((a) => a.type === 'professor').length})` },
                { id: 'aluno', label: `Alunos (${schoolScopedApps.filter((a) => a.type === 'aluno').length})` },
                { id: 'funcionario', label: `Subdirectores (${schoolScopedApps.filter((a) => a.type === 'funcionario').length})` },
              ].map((rf) => (
                <button
                  key={rf.id}
                  type="button"
                  onClick={() => {
                    setRoleFilter(rf.id as any);
                    setIsMobileFilterSheetOpen(false);
                  }}
                  className={`min-h-[44px] px-3 rounded-[12px] text-[13px] font-semibold border cursor-pointer ${
                    roleFilter === rf.id
                      ? 'bg-[#FDECEB] border-[#E05A4F] text-[#C94237]'
                      : 'bg-[#FFFFFF] border-[#E1E3E8] text-[#1F1F1F]'
                  }`}
                >
                  {rf.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              loadApplications();
              setIsMobileFilterSheetOpen(false);
            }}
            className="w-full min-h-[48px] px-4 rounded-[12px] bg-[#F3F5F8] text-[#1F1F1F] text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4 text-[#5F6368]" />
            <span>Sincronizar Candidaturas</span>
          </button>
        </div>
      </NativeBottomSheet>

      {/* APPROVAL MODAL WITH COMPLEMENTARY FIELDS (DOCS IN HAND) */}
      <ModalShell
        isOpen={Boolean(isApproveModalOpen && appToApprove)}
        onClose={() => setIsApproveModalOpen(false)}
        title="Homologar Inscrição"
        subtitle={appToApprove ? `Validação e enquadramento oficial para ${appToApprove.fullName}` : ''}
        icon="verified_user"
        size="md"
        footer={
          <>
            <span className="text-[11px] text-[#6E6E73] hidden sm:inline">
              Homologação vinculada a: <strong className="text-[#232529]">{directorName}</strong>
            </span>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 sm:ml-auto w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setIsApproveModalOpen(false)}
                className="w-full sm:w-auto h-10 px-5 text-xs font-semibold bg-[#F3F5F8] text-[#232529] hover:bg-[#E8E8ED] rounded-full transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <ActionProgressButton
                variant="primary"
                icon="check"
                busy={isSubmitting}
                busyLabel="A homologar..."
                onClick={handleConfirmApprove}
              >
                Confirmar Homologação
              </ActionProgressButton>
            </div>
          </>
        }
      >
        {appToApprove && (
          <div className="space-y-5">
            {/* Candidate Info Summary Bar */}
            <div className="bg-[#F8F9FA] p-4 rounded-[20px] ring-1 ring-[#232529]/[0.04] text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <span className="text-[#6E6E73] block font-semibold text-[11px]">Candidato</span>
                  <strong className="text-[#232529] truncate block">{appToApprove.fullName}</strong>
                </div>
                <div>
                  <span className="text-[#6E6E73] block font-semibold text-[11px]">Função Requerida</span>
                  <span className="text-[#232529] font-bold capitalize">{appToApprove.type}</span>
                </div>
                <div>
                  <span className="text-[#6E6E73] block font-semibold text-[11px]">N.º do BI</span>
                  <span className="font-mono text-[#232529] font-medium">{appToApprove.biNumber}</span>
                </div>
                <div>
                  <span className="text-[#6E6E73] block font-semibold text-[11px]">Unidade Escolar</span>
                  <span className="text-[#232529] truncate block">{schoolName}</span>
                </div>
              </div>
            </div>

            {/* SEÇÃO 1: Atribuição Pedagógica Imediata */}
            {isSubdirectorOrNonTeachingRole(appToApprove) ? (
              <div className="rounded-[20px] ring-1 ring-[#232529]/[0.04] p-4 bg-[#F8F9FA] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#232529] flex items-center gap-1.5">
                    <Briefcase className="w-4 h-4 text-[#E05A4F]" />
                    Enquadramento Directivo / Administrativo
                  </span>
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#F3F5F8] text-[#232529]">
                    {appToApprove.roleRequested || 'Subdirecção / Secretaria'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11.5px] font-semibold text-[#383B42] mb-1">
                      Gabinete / Sector de Afectação
                    </label>
                    <input
                      type="text"
                      value={assignedRoom}
                      onChange={(e) => setAssignedRoom(e.target.value)}
                      placeholder="Ex: Gabinete da Subdirecção"
                      className="w-full px-3.5 py-2.5 bg-[#F3F5F8] border-0 rounded-[14px] text-xs text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25"
                    />
                  </div>
                  <div>
                    <label className="block text-[11.5px] font-semibold text-[#383B42] mb-1">
                      Turno de Coordenação
                    </label>
                    <select
                      value={assignedShift}
                      onChange={(e) => setAssignedShift(e.target.value as any)}
                      className="w-full px-3.5 py-2.5 bg-[#F3F5F8] border-0 rounded-[14px] text-xs text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25"
                    >
                      <option value="Manhã">Turno da Manhã</option>
                      <option value="Tarde">Turno da Tarde</option>
                      <option value="Noite">Turno da Noite</option>
                    </select>
                  </div>
                </div>
              </div>
            ) : (() => {
              const standardTurmas = ['Turma A', 'Turma B', 'Turma C', 'Turma D', 'Turma E', 'Turma Única'];
              const turmaChoices =
                assignedTurma && !standardTurmas.includes(assignedTurma)
                  ? [assignedTurma, ...standardTurmas]
                  : standardTurmas;
              const standardRooms = Array.from({ length: 12 }, (_, idx) => `Sala ${String(idx + 1).padStart(2, '0')}`);
              const roomChoices =
                assignedRoom && !standardRooms.includes(assignedRoom)
                  ? [assignedRoom, ...standardRooms]
                  : standardRooms;

              return (
              <div className="rounded-[20px] ring-1 ring-[#232529]/[0.04] p-4 bg-[#F8F9FA] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E8E8ED]">
                  <span className="text-xs font-bold text-[#232529] flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-[#E05A4F]" />
                    Turma, Sala e Turno
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11.5px] font-semibold text-[#383B42] mb-1">
                      Turma
                    </label>
                    <select
                      value={assignedTurma}
                      onChange={(e) => setAssignedTurma(e.target.value)}
                      className="w-full min-h-[42px] px-3.5 py-2 bg-[#F3F5F8] border-0 rounded-[14px] text-xs font-semibold text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25 cursor-pointer"
                    >
                      <option value="">Sem turma por agora</option>
                      {turmaChoices.map((tOpt) => (
                        <option key={tOpt} value={tOpt}>
                          {tOpt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11.5px] font-semibold text-[#383B42] mb-1">
                      Sala
                    </label>
                    <select
                      value={assignedRoom}
                      onChange={(e) => setAssignedRoom(e.target.value)}
                      className="w-full min-h-[42px] px-3.5 py-2 bg-[#F3F5F8] border-0 rounded-[14px] text-xs font-semibold text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25 cursor-pointer"
                    >
                      <option value="">A definir depois</option>
                      {roomChoices.map((rOpt) => (
                        <option key={rOpt} value={rOpt}>
                          {rOpt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11.5px] font-semibold text-[#383B42] mb-1">
                      Turno
                    </label>
                    <select
                      value={assignedShift}
                      onChange={(e) => setAssignedShift(e.target.value as any)}
                      className="w-full min-h-[42px] px-3.5 py-2 bg-[#F3F5F8] border-0 rounded-[14px] text-xs font-semibold text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25 cursor-pointer"
                    >
                      <option value="Manhã">Manhã</option>
                      <option value="Tarde">Tarde</option>
                      <option value="Noite">Noite</option>
                    </select>
                  </div>
                </div>
              </div>
              );
            })()}

            {/* SEÇÃO 2: DADOS COMPLEMENTARES */}
            <div className="rounded-[20px] ring-1 ring-[#232529]/[0.04] p-4 bg-[#F8F9FA] space-y-4">
              <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-[#E8E8ED]">
                <div className="flex items-center gap-2">
                  <span className="w-8 h-8 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] flex items-center justify-center shrink-0">
                    <GraduationCap className="w-4 h-4" />
                  </span>
                  <h4 className="text-xs font-bold text-[#232529]">
                    Dados Complementares (Opcional)
                  </h4>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Nível Académico */}
                <div>
                  <label className="block text-[11.5px] font-semibold text-[#383B42] mb-1 flex items-center justify-between">
                    <span>Nível Académico / Habilitações</span>
                    <span className="text-[11px] text-[#6E6E73] font-medium">Oficial SIGE</span>
                  </label>
                  <select
                    value={nivelAcademico}
                    onChange={(e) => setNivelAcademico(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#F3F5F8] border-0 rounded-[14px] text-xs text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25 font-medium"
                  >
                    <option value="Licenciado">Licenciado (Ensino Superior)</option>
                    <option value="Bacharelato">Bacharelato</option>
                    <option value="Pós-licenciado (mestrado / doutoramento)">Pós-licenciado (Mestrado / Doutoramento)</option>
                    <option value="11.ª a 12.ª classe">11.ª a 12.ª classe (Técnico Médio / Magistério)</option>
                    <option value="9.ª a 10.ª classe">9.ª a 10.ª classe (I Ciclo Secundário)</option>
                    <option value="7.ª a 8.ª classe">7.ª a 8.ª classe</option>
                    <option value="Até à 6.ª classe">Até à 6.ª classe (Primário Completo)</option>
                    <option value="Outro">Outro nível (especificar)</option>
                  </select>
                  {nivelAcademico === 'Outro' && (
                    <input
                      type="text"
                      value={nivelAcademicoOutro}
                      onChange={(e) => setNivelAcademicoOutro(e.target.value)}
                      placeholder="Especifique o nível ou habilitação..."
                      className="mt-2 w-full px-3.5 py-2 bg-[#F3F5F8] border-0 rounded-[14px] text-xs text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25"
                    />
                  )}
                </div>

                {/* Tempo de Serviço */}
                <div>
                  <label className="block text-[11.5px] font-semibold text-[#383B42] mb-1 flex items-center justify-between">
                    <span>Tempo de Serviço na Educação</span>
                    <span className="text-[11px] text-[#6E6E73] font-normal tabular-nums">{anosServico} {anosServico === 1 ? 'ano' : 'anos'}</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        type="number"
                        min="0"
                        max="50"
                        value={anosServico}
                        onChange={(e) => setAnosServico(Math.max(0, parseInt(e.target.value) || 0))}
                        className="w-full px-3.5 py-2.5 bg-[#F3F5F8] border-0 rounded-[14px] text-xs text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25 font-bold tabular-nums"
                      />
                      <span className="absolute right-3 top-2.5 text-xs text-[#6E6E73] font-medium">anos</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setAnosServico((prev) => Math.max(0, prev - 1))}
                        className="w-8 h-8 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] flex items-center justify-center font-bold text-[#232529] text-sm cursor-pointer"
                      >
                        -
                      </button>
                      <button
                        type="button"
                        onClick={() => setAnosServico((prev) => prev + 1)}
                        className="w-8 h-8 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] flex items-center justify-center font-bold text-[#232529] text-sm cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    {[0, 2, 5, 10, 15].map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setAnosServico(val)}
                        className={`text-[11px] font-semibold px-2.5 py-1 rounded-full transition-all cursor-pointer ${
                          anosServico === val
                            ? 'bg-[#E05A4F] text-white'
                            : 'bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED]'
                        }`}
                      >
                        {val === 0 ? '0 (Novo)' : `${val} anos`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Formação Pedagógica */}
                <div>
                  <label className="block text-[11.5px] font-semibold text-[#383B42] mb-1">
                    Classificação / Formação Pedagógica
                  </label>
                  <select
                    value={classificacaoPedagogica}
                    onChange={(e) => setClassificacaoPedagogica(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#F3F5F8] border-0 rounded-[14px] text-xs text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25"
                  >
                    <option value="Com magistério e com IMNE completo">Com Magistério e com IMNE completo</option>
                    <option value="Sem Magistério e com formação Pedagógica">Sem Magistério e com formação Pedagógica</option>
                    <option value="Sem Magistério e sem Formação pedagógica">Sem Magistério e sem Formação pedagógica</option>
                  </select>
                </div>

                {/* Regime de Trabalho / Vínculo */}
                <div>
                  <label className="block text-[11.5px] font-semibold text-[#383B42] mb-1">
                    Regime de Trabalho / Vínculo
                  </label>
                  <select
                    value={regimeTrabalho}
                    onChange={(e) => setRegimeTrabalho(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#F3F5F8] border-0 rounded-[14px] text-xs text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25 font-medium"
                  >
                    <option value="Efectivo">Efectivo (Quadro Definitivo MED)</option>
                    <option value="Contratado">Contratado / Regime a Termo</option>
                    <option value="Em comissão de serviço">Em Comissão de Serviço</option>
                    <option value="Colaborador">Colaborador / Eventual</option>
                    <option value="Voluntário">Voluntário</option>
                    <option value="Outro">Outro Regime</option>
                  </select>
                </div>

                {/* Especialidade / Disciplina */}
                <div>
                  <label className="block text-[11.5px] font-semibold text-[#383B42] mb-1">
                    Especialidade / Curso de Formação
                  </label>
                  <input
                    type="text"
                    value={especialidadeCurso}
                    onChange={(e) => setEspecialidadeCurso(e.target.value)}
                    placeholder="Ex: Língua Portuguesa, Matemática, Primário"
                    className="w-full px-3.5 py-2.5 bg-[#F3F5F8] border-0 rounded-[14px] text-xs text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25"
                  />
                </div>

                {/* N.º do Diploma */}
                <div>
                  <label className="block text-[11.5px] font-semibold text-[#383B42] mb-1 flex items-center justify-between">
                    <span>N.º do Diploma / Certificado</span>
                    <span className="text-[11px] text-[#6E6E73] font-normal">Se apresentado</span>
                  </label>
                  <input
                    type="text"
                    value={numeroCertificadoDiploma}
                    onChange={(e) => setNumeroCertificadoDiploma(e.target.value)}
                    placeholder="Ex: CERT-MED-74892/2025"
                    className="w-full px-3.5 py-2.5 bg-[#F3F5F8] border-0 rounded-[14px] text-xs font-mono text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25"
                  />
                </div>

                {/* N.º Mecanográfico / NIF */}
                <div>
                  <label className="block text-[11.5px] font-semibold text-[#383B42] mb-1 flex items-center justify-between">
                    <span>N.º Mecanográfico / NIF</span>
                    <span className="text-[11px] text-[#6E6E73] font-normal">Folha de Salário</span>
                  </label>
                  <input
                    type="text"
                    value={numeroMecanograficoOuNif}
                    onChange={(e) => setNumeroMecanograficoOuNif(e.target.value)}
                    placeholder="Ex: MEC-109283 / NIF"
                    className="w-full px-3.5 py-2.5 bg-[#F3F5F8] border-0 rounded-[14px] text-xs font-mono text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25"
                  />
                </div>

                {/* Data de Início de Funções */}
                <div>
                  <label className="block text-[11.5px] font-semibold text-[#383B42] mb-1">
                    Data de Início de Funções
                  </label>
                  <SigreDatePicker
                    value={dataInicioFuncoes}
                    onChange={(val) => setDataInicioFuncoes(val)}
                    aria-label="Data de Início de Funções"
                  />
                </div>
              </div>

              {/* Validação Documental em mãos */}
              <SigreCheckbox
                id="doc-check"
                checked={documentosConferidosPresencialmente}
                onChange={setDocumentosConferidosPresencialmente}
                label={
                  <span className="text-xs font-semibold text-[#232529]">
                    Documentação física em mãos conferida pelo Director(a)
                  </span>
                }
                description="Confirmo que verifiquei os documentos originais / cópias autenticadas (Bilhete de Identidade, Certificado de Habilitações, Atestado Médico ou Registo Criminal)."
                containerClassName="bg-white rounded-[20px] ring-1 ring-[#232529]/[0.04]"
              />
            </div>

            {/* SEÇÃO 3: Despacho / Observações */}
            <div>
              <label className="block text-xs font-bold text-[#383B42] mb-1.5">
                Despacho / Parecer Oficial da Direcção
              </label>
              <SigreAutoTextarea
                minRows={2}
                value={approvalNotes}
                onChange={(e) => setApprovalNotes(e.target.value)}
                placeholder="Parecer ou notas para o livro de registos da escola..."
                className="w-full p-3 bg-[#F3F5F8] border-0 rounded-[14px] text-xs text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25"
              />
            </div>

            <div className="bg-[#F8F9FA] rounded-[20px] ring-1 ring-[#232529]/[0.04] p-3.5 text-xs text-[#383B42] flex items-start gap-2.5">
              <SigreIcon name="check_circle" size={18} className="text-[#E05A4F] mt-0.5 shrink-0" />
              <span>
                Ao confirmar a homologação, os dados complementares são guardados no dossiê oficial, a conta é activada no SIGRE e o utilizador é integrado no quadro com acesso imediato.
              </span>
            </div>
          </div>
        )}
      </ModalShell>

      {/* REJECTION MODAL */}
      <ModalShell
        isOpen={Boolean(isRejectModalOpen && appToReject)}
        onClose={() => setIsRejectModalOpen(false)}
        title="Indeferir Candidatura"
        subtitle={appToReject?.fullName}
        icon="person_off"
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsRejectModalOpen(false)}
              className="h-10 px-5 text-xs font-semibold bg-[#F3F5F8] text-[#232529] hover:bg-[#E8E8ED] rounded-full transition-colors cursor-pointer"
            >
              Voltar
            </button>
            <ActionProgressButton
              variant="primary"
              icon="block"
              disabled={!rejectReason.trim() || isSubmitting}
              busy={isSubmitting}
              busyLabel="A registar..."
              onClick={handleConfirmReject}
            >
              Confirmar Indeferimento
            </ActionProgressButton>
          </>
        }
      >
        <div className="space-y-3.5">
          <p className="text-xs text-[#6E6E73]">
            Por favor, indique a justificativa legal ou administrativa pela qual esta inscrição não foi deferida pela Direcção:
          </p>

          <SigreAutoTextarea
            minRows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Ex.: Quadro docente do ano lectivo 2026 preenchido; divergência documental; reencaminhado para outra unidade..."
            className="w-full p-3 bg-[#F3F5F8] border-0 rounded-[14px] text-xs text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25"
          />

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setRejectReason('Vagas esgotadas para a disciplina no ano lectivo actual.')}
              className="text-[11px] bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] px-3 py-1 rounded-full font-medium cursor-pointer transition-colors"
            >
              Vagas esgotadas
            </button>
            <button
              type="button"
              onClick={() => setRejectReason('Documentação de transferência incompleta ou ilegível.')}
              className="text-[11px] bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] px-3 py-1 rounded-full font-medium cursor-pointer transition-colors"
            >
              Documentação incompleta
            </button>
            <button
              type="button"
              onClick={() => setRejectReason('Incompatibilidade de horário com as turmas activas.')}
              className="text-[11px] bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] px-3 py-1 rounded-full font-medium cursor-pointer transition-colors"
            >
              Incompatibilidade horária
            </button>
          </div>
        </div>
      </ModalShell>

      {/* DETAIL VIEW MODAL */}
      <ModalShell
        isOpen={Boolean(selectedApp)}
        onClose={() => setSelectedApp(null)}
        title="Ficha da Candidatura"
        subtitle={selectedApp ? `ID: ${selectedApp.id}` : ''}
        icon="description"
        size="sm"
        footer={
          selectedApp && (
            <>
              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
                {(selectedApp.status === 'pendente' || selectedApp.status === 'rejeitado') && (
                  <button
                    type="button"
                    onClick={() => {
                      const app = selectedApp;
                      setSelectedApp(null);
                      handleOpenApprove(app);
                    }}
                    className="w-full sm:w-auto min-h-[40px] px-4 py-2 bg-[#E05A4F] hover:brightness-95 text-white text-xs font-bold rounded-full transition-all cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>
                      {selectedApp.status === 'rejeitado'
                        ? 'Validar & Reactivar Homologação'
                        : 'Homologar com Documentos'}
                    </span>
                  </button>
                )}
                {(selectedApp.status === 'pendente' || selectedApp.status === 'aprovado') && (
                  <button
                    type="button"
                    onClick={() => {
                      const app = selectedApp;
                      setSelectedApp(null);
                      handleOpenReject(app);
                    }}
                    className="w-full sm:w-auto min-h-[40px] px-4 py-2 bg-[#E05A4F]/10 hover:bg-[#E05A4F]/15 text-[#E05A4F] text-xs font-semibold rounded-full transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <UserX className="w-3.5 h-3.5" />
                    <span>
                      {selectedApp.status === 'aprovado'
                        ? 'Invalidar Homologação (Inactivar)'
                        : 'Indeferir Homologação'}
                    </span>
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedApp(null)}
                className="w-full sm:w-auto min-h-[40px] px-5 py-2 bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold rounded-full transition-colors cursor-pointer sm:ml-auto"
              >
                Fechar
              </button>
            </>
          )
        }
      >
        {selectedApp && (
          <div className="space-y-3 text-xs">
            <div className="p-4 bg-[#F8F9FA] rounded-[20px] ring-1 ring-[#232529]/[0.04] space-y-2">
              <div className="flex justify-between gap-3">
                <span className="text-[#6E6E73] shrink-0">Nome Completo:</span>
                <span className="font-bold text-[#232529] text-right break-words min-w-0">{selectedApp.fullName}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#6E6E73] shrink-0">N.º do Bilhete (BI):</span>
                <span className="font-mono font-bold text-[#232529] text-right break-all min-w-0">{selectedApp.biNumber}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#6E6E73] shrink-0">Função Solicitada:</span>
                <span className="font-bold text-[#232529] capitalize text-right break-words min-w-0">{selectedApp.type}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#6E6E73] shrink-0">E-mail Institucional:</span>
                <span className="text-[#232529] text-right break-all min-w-0">{selectedApp.email}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#6E6E73] shrink-0">Telefone:</span>
                <span className="text-[#232529] text-right min-w-0">{selectedApp.phone}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#6E6E73] shrink-0">Escola de Destino:</span>
                <span className="text-[#232529] text-right break-words min-w-0">{selectedApp.schoolName}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#6E6E73] shrink-0">Município / Província:</span>
                <span className="text-[#232529] text-right break-words min-w-0">{selectedApp.municipality}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#6E6E73] shrink-0">Data de Entrada:</span>
                <span className="text-[#232529] text-right min-w-0">{selectedApp.createdAt}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#6E6E73] shrink-0">Estado Actual:</span>
                <span className="font-bold capitalize text-[#232529] text-right min-w-0">{selectedApp.status}</span>
              </div>
            </div>

            {/* Complementary data if available */}
            {(selectedApp.nivelAcademico || typeof selectedApp.anosServico === 'number' || selectedApp.regimeTrabalho) && (
              <div className="p-4 bg-[#F8F9FA] rounded-[20px] ring-1 ring-[#232529]/[0.04] space-y-2 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-[#232529] mb-1">
                  <GraduationCap className="w-4 h-4 text-[#E05A4F] shrink-0" />
                  <span>Dados de Enquadramento Oficial (Conferidos pelo Director)</span>
                </div>
                {selectedApp.nivelAcademico && (
                  <div className="flex justify-between gap-3">
                    <span className="text-[#6E6E73] shrink-0">Nível Académico:</span>
                    <strong className="text-[#232529] text-right break-words min-w-0">{selectedApp.nivelAcademico}</strong>
                  </div>
                )}
                {typeof selectedApp.anosServico === 'number' && (
                  <div className="flex justify-between gap-3">
                    <span className="text-[#6E6E73] shrink-0">Tempo de Serviço:</span>
                    <strong className="text-[#232529] text-right min-w-0">{selectedApp.anosServico} anos</strong>
                  </div>
                )}
                {selectedApp.regimeTrabalho && (
                  <div className="flex justify-between gap-3">
                    <span className="text-[#6E6E73] shrink-0">Regime de Trabalho:</span>
                    <strong className="text-[#232529] text-right break-words min-w-0">{selectedApp.regimeTrabalho}</strong>
                  </div>
                )}
                {selectedApp.classificacaoPedagogica && (
                  <div className="flex justify-between gap-3">
                    <span className="text-[#6E6E73] shrink-0">Classif. Pedagógica:</span>
                    <span className="text-[#232529] font-medium text-right break-words min-w-0">{selectedApp.classificacaoPedagogica}</span>
                  </div>
                )}
                {selectedApp.numeroCertificadoDiploma && (
                  <div className="flex justify-between gap-3">
                    <span className="text-[#6E6E73] shrink-0">Diploma / Certificado:</span>
                    <span className="font-mono text-[#232529] font-semibold text-right break-all min-w-0">{selectedApp.numeroCertificadoDiploma}</span>
                  </div>
                )}
                {selectedApp.numeroMecanograficoOuNif && (
                  <div className="flex justify-between gap-3">
                    <span className="text-[#6E6E73] shrink-0">Mecanográfico / NIF:</span>
                    <span className="font-mono text-[#232529] font-semibold text-right break-all min-w-0">{selectedApp.numeroMecanograficoOuNif}</span>
                  </div>
                )}
                {selectedApp.documentosConferidosPresencialmente && (
                  <div className="flex items-center gap-1.5 text-[#232529] font-semibold pt-2 border-t border-[#E8E8ED]">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#E05A4F] shrink-0" />
                    <span>Documentação física original em mãos confirmada</span>
                  </div>
                )}
              </div>
            )}

            {selectedApp.notes && (
              <div className="p-4 bg-[#F8F9FA] rounded-[20px] ring-1 ring-[#232529]/[0.04]">
                <span className="font-bold text-[#383B42] block mb-1">Notas do Processo:</span>
                <p className="text-[#232529] break-words">{selectedApp.notes}</p>
              </div>
            )}
          </div>
        )}
      </ModalShell>
    </div>
  );
};
