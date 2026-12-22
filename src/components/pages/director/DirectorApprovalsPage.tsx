import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Clock,
  Search,
  Filter,
  UserCheck,
  UserX,
  GraduationCap,
  User,
  Briefcase,
  School,
  Mail,
  Phone,
  Calendar,
  AlertTriangle,
  FileText,
  Sparkles,
  ArrowRight,
  RefreshCw,
  Plus,
  Check,
  X,
  ChevronRight,
  BookOpen,
  Eye,
  Building2,
  Printer,
  LayoutGrid,
  List,
  FileCheck,
  CheckCheck
} from 'lucide-react';
import type { 
  PendingApplication, 
  DirectorTeacher, 
  AdminStudent, 
  PendingApprovalComplementaryData, 
  TeacherRegistrationData 
} from '../../../types';
import type { QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import {
  getPendingApplications,
  approveApplication,
  rejectApplication,
  savePendingApplication,
  savePendingApplicationAsync,
  resolveSchoolDirectorName,
  isSchoolDirectorApproval,
  schoolsMatch,
  deduplicateApplicationsList,
  normalizeSchoolText,
  syncApplicationsFromServer,
  syncArchivedApplicationsPage,
  OFFICIAL_DME_ADMIN_EMAIL
} from '../../../utils/authApprovalStorage';
import { PAGINATION_PAGE_SIZE } from '../../../utils/firestoreSync';
import { isSubdirectorOrNonTeachingRole, saveTeacher } from '../../../utils/teacherStorage';
import { saveStudent } from '../../../utils/studentStorage';
import { Hero } from '../../Hero';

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
  directorName = 'Fert Horlan (Diretor Geral)',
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
  const [selectedApp, setSelectedApp] = useState<PendingApplication | null>(null);
  const [archiveCursor, setArchiveCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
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
  const handleConfirmApprove = () => {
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

    setTimeout(() => {
      const effectiveDirectorName =
        appToApprove.approverDirectorName ||
        resolveSchoolDirectorName(null, appToApprove.schoolName || schoolName) ||
        directorName;
      const res = approveApplication(appToApprove.id, effectiveDirectorName, compData);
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
                detalhes: `Homologação direta pelo Diretor da Escola com documentos em mãos. Nível: ${finalNivelAcademico}, Tempo de Serviço: ${anosServico} anos, Regime: ${regimeTrabalho}.`,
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
            telefone: updated.phone || '+244 923 000 000',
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

        const notify = showToast || alert;
        notify(`Inscrição de ${updated.fullName} homologada com dados complementares pela Direção!`);
      }
      setIsSubmitting(false);
      setIsApproveModalOpen(false);
      setAppToApprove(null);
    }, 400);
  };

  // Open Rejection Modal
  const handleOpenReject = (app: PendingApplication) => {
    setAppToReject(app);
    setRejectReason('');
    setIsRejectModalOpen(true);
  };

  // Confirm Rejection
  const handleConfirmReject = () => {
    if (!appToReject || !rejectReason.trim()) return;
    setIsSubmitting(true);

    setTimeout(() => {
      const res = rejectApplication(appToReject.id, rejectReason.trim(), directorName);
      if (res.success) {
        loadApplications();
        const notify = showToast || alert;
        notify(`Inscrição de ${appToReject.fullName} indeferida.`);
      }
      setIsSubmitting(false);
      setIsRejectModalOpen(false);
      setAppToReject(null);
    }, 400);
  };

  return (
    <div id="director-approvals-page" className="w-full min-h-screen bg-[#f8f9fb]">
      {/* Hero Header */}
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        customTitle="Homologações"
        customSubtitle=""
        breadcrumbs={[
          { label: 'Início', onClick: () => window.location.reload() },
          { label: 'Direção Escolar' },
          { label: 'Homologações' },
        ]}
        isLoggedIn={isLoggedIn}
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 relative z-10">
        {/* Status Tabs & Summary Strip */}
        <section className="bg-white rounded-2xl border border-slate-200 mb-6 overflow-hidden">
          <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100">
            <div>
              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
                Inscrições & Homologações
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Encaminhamento centralizado: {OFFICIAL_DME_ADMIN_EMAIL}
              </p>
            </div>

            <button
              type="button"
              onClick={loadApplications}
              className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors border border-slate-200 flex items-center gap-1.5 cursor-pointer self-start lg:self-auto"
              title="Atualizar lista de candidaturas"
            >
              <RefreshCw className="w-3.5 h-3.5 text-slate-600" />
              <span>Sincronizar</span>
            </button>
          </div>

          <div className="p-3 sm:p-4 bg-slate-50 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
              <button
                type="button"
                onClick={() => setStatusFilter("pendente")}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer border tabular-nums ${
                  statusFilter === "pendente"
                    ? "bg-[#002133] text-white border-[#002133]"
                    : "bg-white hover:bg-slate-100 text-slate-700 border-slate-200"
                }`}
              >
                Pendentes ({counts.pendentes})
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter("aprovado")}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer border tabular-nums ${
                  statusFilter === "aprovado"
                    ? "bg-[#002133] text-white border-[#002133]"
                    : "bg-white hover:bg-slate-100 text-slate-700 border-slate-200"
                }`}
              >
                Homologados ({counts.aprovados})
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter("rejeitado")}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer border tabular-nums ${
                  statusFilter === "rejeitado"
                    ? "bg-[#002133] text-white border-[#002133]"
                    : "bg-white hover:bg-slate-100 text-slate-700 border-slate-200"
                }`}
              >
                Indeferidos ({counts.rejeitados})
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter("todos")}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer border tabular-nums ${
                  statusFilter === "todos"
                    ? "bg-[#002133] text-white border-[#002133]"
                    : "bg-white hover:bg-slate-100 text-slate-700 border-slate-200"
                }`}
              >
                Todos ({counts.total})
              </button>
            </div>

            <div className="hidden lg:flex items-center gap-4 text-xs text-slate-600 pl-4 tabular-nums">
              <span>Taxa: <strong className="text-slate-900">{counts.taxaAprovacao}%</strong></span>
              <span aria-hidden="true">·</span>
              <span>Direção: <strong className="text-slate-900">{directorName}</strong></span>
            </div>
          </div>
        </section>

        {/* Filter & View Switcher Bar */}
        <div className="bg-white rounded-2xl p-4 border border-slate-200/90 shadow-xs mb-6">
          <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
            {/* Search Input */}
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Pesquisar por nome, nº do BI, email, disciplina ou turma..."
                className="w-full pl-10 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#002133]/20 focus:border-[#002133] transition-all placeholder:text-slate-400"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Limpar pesquisa"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Active School Badge */}
            {schoolName && (
              <div className="px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200/80 text-xs font-bold text-[#002133] flex items-center gap-1.5 max-w-full md:max-w-[260px] shrink-0">
                <Building2 className="w-3.5 h-3.5 text-[#002133] shrink-0" />
                <span className="truncate">{schoolName}</span>
              </div>
            )}

            {/* Role Filter Tabs */}
            <div className="flex items-center gap-1 overflow-x-auto py-0.5 scrollbar-none">
              {[
                { id: "todos", label: `Todos (${schoolScopedApps.length})` },
                { id: "professor", label: `Professores (${schoolScopedApps.filter((a) => a.type === "professor").length})` },
                { id: "aluno", label: `Alunos (${schoolScopedApps.filter((a) => a.type === "aluno").length})` },
                { id: "funcionario", label: `Subdiretores & Secretaria (${schoolScopedApps.filter((a) => a.type === "funcionario").length})` },
              ].map((rf) => (
                <button
                  key={rf.id}
                  type="button"
                  onClick={() => setRoleFilter(rf.id as any)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap tabular-nums ${
                    roleFilter === rf.id
                      ? "bg-[#002133] text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {rf.label}
                </button>
              ))}
            </div>

            {/* View Mode Toggle */}
            <div className="flex items-center gap-1 border border-slate-200 bg-slate-50 p-1 rounded-xl shrink-0 self-end md:self-auto">
              <button
                type="button"
                onClick={() => setViewMode("cards")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  viewMode === "cards"
                    ? "bg-white text-slate-900 shadow-xs border border-slate-200/80"
                    : "text-slate-500 hover:text-slate-800"
                }`}
                title="Modo Dossiês (Cartões Detalhados)"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Dossiês</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  viewMode === "table"
                    ? "bg-white text-slate-900 shadow-xs border border-slate-200/80"
                    : "text-slate-500 hover:text-slate-800"
                }`}
                title="Modo Pauta / Tabela (Visão Administrativa)"
              >
                <List className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Pauta</span>
              </button>
            </div>
          </div>
        </div>

        {/* Empty State */}
        {filteredApps.length === 0 ? (
          <div className="bg-white rounded-2xl p-12 text-center border border-slate-200/90 shadow-xs">
            <div className="w-14 h-14 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto text-slate-400 mb-4">
              <CheckCircle2 className="w-7 h-7 text-slate-400" />
            </div>
            <h3 className="text-base font-bold text-slate-900 mb-1">Nenhuma inscrição encontrada</h3>
            <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
              Não existem pedidos com os filtros selecionados no momento. Todas as inscrições para esta escola estão atualizadas.
            </p>
            <button
              type="button"
              onClick={() => {
                setStatusFilter("todos");
                setRoleFilter("todos");
                setSearchQuery("");
              }}
              className="mt-4 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
            >
              Limpar Filtros
            </button>
          </div>
        ) : viewMode === "table" ? (
          /* TABLE VIEW / PAUTA OFICIAL DE HOMOLOGAÇÕES */
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200/80 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    <th className="py-3 px-4">Candidato(a) / Perfil</th>
                    <th className="py-3 px-4">Categoria & Área</th>
                    <th className="py-3 px-4">Nº do BI / Doc</th>
                    <th className="py-3 px-4">Turma / Sala / Turno</th>
                    <th className="py-3 px-4">Data Registo</th>
                    <th className="py-3 px-4 text-center">Situação Oficial</th>
                    <th className="py-3 px-4 text-right">Ações Rápidas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredApps.map((app) => {
                    const isPending = app.status === "pendente";
                    const isApproved = app.status === "aprovado";
                    const isRejected = app.status === "rejeitado";

                    return (
                      <tr key={app.id} className="hover:bg-slate-50/80 transition-colors group">
                        {/* Candidato */}
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-800 border border-slate-200 flex items-center justify-center font-bold text-xs shrink-0">
                              {app.fullName.charAt(0)}
                            </div>
                            <div className="min-w-0">
                              <span className="font-semibold text-slate-900 block truncate">
                                {app.fullName}
                              </span>
                              <span className="text-[11px] text-slate-500 truncate block">
                                {app.email} · {app.phone}
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* Categoria */}
                        <td className="py-3.5 px-4">
                          <span className="font-medium text-slate-800 capitalize block">
                            {app.roleRequested || (app.type === "professor" ? "Docente" : app.type === "aluno" ? "Aluno" : "Colaborador")}
                          </span>
                          {(app.subject || app.gradeClass) && (
                            <span className="block text-[11px] text-slate-500 mt-0.5">
                              {app.subject || app.gradeClass}
                            </span>
                          )}
                        </td>

                        {/* BI */}
                        <td className="py-3.5 px-4">
                          <span className="font-mono text-slate-700 font-medium block text-xs">
                            {app.biNumber}
                          </span>
                          <span className="text-[11px] text-slate-500 block mt-0.5">
                            {app.documentosConferidosPresencialmente ? 'Docs conferidos' : 'Por conferir'}
                          </span>
                        </td>

                        {/* Turma / Sala / Turno */}
                        <td className="py-3.5 px-4">
                          <span className="font-medium text-slate-800 text-xs block">
                            {app.assignedTurma || app.gradeClass || "A atribuir"}
                          </span>
                          <span className="text-[11px] text-slate-500 block">
                            {app.assignedRoom ? `${app.assignedRoom} · ` : ""}{app.assignedShift || "Manhã"}
                          </span>
                        </td>

                        {/* Data */}
                        <td className="py-3.5 px-4 text-slate-500 text-[11px] whitespace-nowrap tabular-nums">
                          {app.createdAt ? app.createdAt.split(",")[0] : "Hoje"}
                        </td>

                        {/* Situação */}
                        <td className="py-3.5 px-4 text-center whitespace-nowrap">
                          {isPending && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-300">
                              Pendente
                            </span>
                          )}
                          {isApproved && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#002133] text-white border border-[#002133]">
                              Homologado
                            </span>
                          )}
                          {isRejected && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-rose-50 text-rose-800 border border-rose-200">
                              Inativo / Recusado
                            </span>
                          )}
                        </td>

                        {/* Ações */}
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedApp(app)}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-slate-200 cursor-pointer transition-colors"
                              title="Ver Dossiê Completo"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>

                            {isApproved && (
                              <button
                                type="button"
                                onClick={() => handleOpenReject(app)}
                                className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 cursor-pointer transition-colors flex items-center gap-1"
                                title="Invalidar Homologação (Tornar Inativo)"
                              >
                                <UserX className="w-3.5 h-3.5 text-rose-700" />
                                <span>Invalidar</span>
                              </button>
                            )}

                            {isRejected && (
                              <button
                                type="button"
                                onClick={() => handleOpenApprove(app)}
                                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#002133] hover:bg-slate-800 text-white cursor-pointer shadow-xs transition-colors flex items-center gap-1"
                                title="Validar e Reativar Homologação"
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
                                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 border border-rose-200 cursor-pointer transition-colors"
                                  title="Indeferir Homologação"
                                >
                                  <UserX className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenApprove(app)}
                                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#002133] hover:bg-slate-800 text-white cursor-pointer shadow-xs transition-colors flex items-center gap-1"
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
          /* CARDS VIEW / DOSSIÊS DETALHADOS */
          <div className="space-y-4">
            {filteredApps.map((app) => {
              const isPending = app.status === "pendente";
              const isApproved = app.status === "aprovado";
              const isRejected = app.status === "rejeitado";

              return (
                <div
                  key={app.id}
                  className={`bg-white rounded-2xl p-4 sm:p-6 border transition-all shadow-xs ${
                    isPending
                      ? "border-slate-300 hover:border-[#002133]/50 hover:shadow-md"
                      : isApproved
                      ? "border-slate-200/90 hover:border-slate-400"
                      : "border-slate-200/90 opacity-75"
                  }`}
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-5">
                    <div className="flex items-start gap-3 sm:gap-4 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-800 border border-slate-200 flex items-center justify-center font-bold text-sm shrink-0">
                        {app.fullName.charAt(0)}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <h4 className="text-base font-bold text-slate-900 break-words">{app.fullName}</h4>
                          <span className="text-xs text-slate-500">
                            · {app.roleRequested || (app.type === "professor" ? "Docente" : app.type === "aluno" ? "Aluno" : "Funcionário")}
                          </span>
                          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                            isPending
                              ? "bg-slate-100 text-slate-800 border-slate-300"
                              : isApproved
                              ? "bg-[#002133] text-white border-[#002133]"
                              : "bg-rose-50 text-rose-800 border-rose-200"
                          }`}>
                            {isPending ? "Pendente" : isApproved ? "Homologado" : "Indeferido"}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-1">
                          <span className="font-medium text-slate-800">{app.schoolName || schoolName}</span>
                          <span aria-hidden="true">·</span>
                          <span>Dir.: {app.approverDirectorName || resolveSchoolDirectorName(null, app.schoolName || schoolName)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-slate-700">BI: {app.biNumber}</span>
                          <span aria-hidden="true">·</span>
                          <span>{app.email}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{app.phone}</span>
                          {app.subject && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-medium text-slate-700">{app.subject}</span>
                            </>
                          )}
                          {(app.assignedTurma || app.gradeClass) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-700">{app.assignedTurma || app.gradeClass}</span>
                            </>
                          )}
                        </div>

                        {(app.nivelAcademico || typeof app.anosServico === "number" || app.regimeTrabalho || app.documentosConferidosPresencialmente) && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                            {app.nivelAcademico && <span>{app.nivelAcademico}</span>}
                            {typeof app.anosServico === "number" && (
                              <span>· {app.anosServico} {app.anosServico === 1 ? "ano" : "anos"} de serviço</span>
                            )}
                            {app.regimeTrabalho && <span>· {app.regimeTrabalho}</span>}
                            {app.documentosConferidosPresencialmente && <span>· Docs conferidos</span>}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right: Actions */}
                    <div className="flex flex-wrap items-center gap-2 lg:self-center shrink-0 border-t lg:border-t-0 pt-3 lg:pt-0 border-slate-100">
                      <button
                        type="button"
                        onClick={() => setSelectedApp(app)}
                        className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Ver Dossiê</span>
                      </button>

                      {isApproved && (
                        <button
                          type="button"
                          onClick={() => handleOpenReject(app)}
                          className="px-3.5 py-2 rounded-xl text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-all cursor-pointer flex items-center gap-1.5 shadow-xs"
                          title="Invalidar homologação e tornar conta inativa (mesmo com credenciais)"
                        >
                          <UserX className="w-3.5 h-3.5 text-rose-700" />
                          <span>Invalidar Homologação</span>
                        </button>
                      )}

                      {isRejected && (
                        <button
                          type="button"
                          onClick={() => handleOpenApprove(app)}
                          className="px-4 py-2 rounded-xl text-xs font-bold bg-[#002133] hover:bg-slate-800 text-white transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                          title="Validar homologação recusada/invalidada e reativar acesso ao sistema"
                        >
                          <UserCheck className="w-3.5 h-3.5 text-white" />
                          <span>Validar & Reativar Acesso</span>
                        </button>
                      )}

                      {isPending && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenReject(app)}
                            className="px-3.5 py-2 rounded-xl text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200/70 transition-all cursor-pointer flex items-center gap-1.5"
                          >
                            <UserX className="w-3.5 h-3.5" />
                            <span>Invalidar / Recusar</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenApprove(app)}
                            className="px-4 py-2 rounded-xl text-xs font-bold bg-[#002133] hover:bg-slate-800 text-white transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                          >
                            <UserCheck className="w-3.5 h-3.5 text-white" />
                            <span>Homologar com Documentos</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {hasMoreArchive && (
          <div className="mt-6 flex justify-center">
            <button
              type="button"
              disabled={isLoadingMore}
              onClick={() => loadArchivePage(statusFilter, true)}
              className="px-5 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-xs font-bold text-[#002133] shadow-xs flex items-center gap-2 transition-all cursor-pointer disabled:opacity-60"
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

      {/* APPROVAL MODAL WITH COMPLEMENTARY FIELDS (DOCS IN HAND) */}
      {isApproveModalOpen && appToApprove && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/65 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[92dvh] flex flex-col shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-200 my-auto">
            {/* Modal Header */}
            <div className="flex items-start sm:items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 bg-white sticky top-0 z-10 rounded-t-2xl">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-slate-100 text-[#002133] flex items-center justify-center shrink-0 border border-slate-200">
                  <ShieldCheck className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 flex flex-wrap items-center gap-2">
                    <span>Homologar Inscrição</span>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                      Decisão da Direção
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500 truncate">Validação e enquadramento oficial para {appToApprove.fullName}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsApproveModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg transition-colors cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body - Scrollable */}
            <div className="p-4 sm:p-6 space-y-5 overflow-y-auto flex-1">
              {/* Candidate Info Summary Bar */}
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/90 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <span className="text-slate-400 block font-semibold text-[11px]">Candidato</span>
                    <strong className="text-slate-900 truncate block">{appToApprove.fullName}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block font-semibold text-[11px]">Função Requerida</span>
                    <span className="text-slate-800 font-bold capitalize">{appToApprove.type}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block font-semibold text-[11px]">Nº do BI</span>
                    <span className="font-mono text-slate-800 font-medium">{appToApprove.biNumber}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block font-semibold text-[11px]">Unidade Escolar</span>
                    <span className="text-slate-800 truncate block">{schoolName}</span>
                  </div>
                </div>
              </div>

              {/* SEÇÃO 1: Atribuição Pedagógica Imediata (Apenas Docentes e Alunos — Subdirectores não recebem turma) */}
              {isSubdirectorOrNonTeachingRole(appToApprove) ? (
                <div className="border border-slate-200 rounded-xl p-4 bg-slate-50 shadow-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Briefcase className="w-4 h-4 text-[#002133]" />
                      Enquadramento Diretivo / Administrativo (Sem Atribuição de Turma)
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-200 text-slate-800 border border-slate-300">
                      {appToApprove.roleRequested || 'Subdirecção / Secretaria'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Os Subdirectores de Escola (Subdirector Pedagógico e Subdirector Administrativo) e o Pessoal de Secretaria exercem funções diretivas e técnico-administrativas, pelo que <strong>não lhes é atribuída regência de turma</strong>.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Gabinete / Sector de Afetação
                      </label>
                      <input
                        type="text"
                        value={assignedRoom}
                        onChange={(e) => setAssignedRoom(e.target.value)}
                        placeholder="Ex: Gabinete da Subdirecção"
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#002133]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Turno de Coordenação
                      </label>
                      <select
                        value={assignedShift}
                        onChange={(e) => setAssignedShift(e.target.value as any)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#002133]"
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
                <div className="border border-slate-200 rounded-xl p-4 bg-white shadow-xs space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <BookOpen className="w-4 h-4 text-[#f75142]" />
                      Escolher Turma, Sala e Turno
                    </span>
                    <span className="text-[11px] text-slate-500 font-medium">
                      Escolha nas listas — não precisa digitar
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Turma
                      </label>
                      <select
                        value={assignedTurma}
                        onChange={(e) => setAssignedTurma(e.target.value)}
                        className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#f75142] cursor-pointer"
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
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Sala
                      </label>
                      <select
                        value={assignedRoom}
                        onChange={(e) => setAssignedRoom(e.target.value)}
                        className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#f75142] cursor-pointer"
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
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Turno
                      </label>
                      <select
                        value={assignedShift}
                        onChange={(e) => setAssignedShift(e.target.value as any)}
                        className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#f75142] cursor-pointer"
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

              {/* SEÇÃO 2: DADOS COMPLEMENTARES (DOCUMENTOS EM MÃOS) */}
              <div className="border border-slate-200 rounded-xl p-4 bg-white shadow-xs space-y-4">
                <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-lg bg-slate-100 text-[#002133] flex items-center justify-center shrink-0 border border-slate-200">
                      <GraduationCap className="w-4 h-4" />
                    </span>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        Dados Complementares de Enquadramento
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                          Documentos em mãos
                        </span>
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        O Diretor pode preencher nível académico, tempo de serviço e dados contratuais se já tiver os documentos em mãos.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {/* Nível Académico */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                      <span>Nível Académico / Habilitações</span>
                      <span className="text-[10px] text-slate-500 font-semibold">Oficial SIGE</span>
                    </label>
                    <select
                      value={nivelAcademico}
                      onChange={(e) => setNivelAcademico(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#002133] font-medium"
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
                        className="mt-2 w-full px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#002133]"
                      />
                    )}
                  </div>

                  {/* Tempo de Serviço */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                      <span>Tempo de Serviço na Educação</span>
                      <span className="text-[10px] text-slate-500 font-normal">{anosServico} {anosServico === 1 ? 'ano' : 'anos'}</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <input
                          type="number"
                          min="0"
                          max="50"
                          value={anosServico}
                          onChange={(e) => setAnosServico(Math.max(0, parseInt(e.target.value) || 0))}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#002133] font-bold"
                        />
                        <span className="absolute right-3 top-2 text-xs text-slate-400 font-medium">anos</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setAnosServico((prev) => Math.max(0, prev - 1))}
                          className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-slate-100 flex items-center justify-center font-bold text-slate-700 text-sm cursor-pointer"
                        >
                          -
                        </button>
                        <button
                          type="button"
                          onClick={() => setAnosServico((prev) => prev + 1)}
                          className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-slate-100 flex items-center justify-center font-bold text-slate-700 text-sm cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>
                    {/* Quick presets */}
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      {[0, 2, 5, 10, 15].map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setAnosServico(val)}
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border transition-all cursor-pointer ${
                            anosServico === val
                              ? 'bg-[#002133] text-white border-[#002133]'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {val === 0 ? '0 (Novo)' : `${val} anos`}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Formação Pedagógica */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Classificação / Formação Pedagógica
                    </label>
                    <select
                      value={classificacaoPedagogica}
                      onChange={(e) => setClassificacaoPedagogica(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#002133]"
                    >
                      <option value="Com magistério e com IMNE completo">Com Magistério e com IMNE completo</option>
                      <option value="Sem Magistério e com formação Pedagógica">Sem Magistério e com formação Pedagógica</option>
                      <option value="Sem Magistério e sem Formação pedagógica">Sem Magistério e sem Formação pedagógica</option>
                    </select>
                  </div>

                  {/* Regime de Trabalho / Vínculo */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Regime de Trabalho / Vínculo
                    </label>
                    <select
                      value={regimeTrabalho}
                      onChange={(e) => setRegimeTrabalho(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#002133] font-medium"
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
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Especialidade / Curso de Formação
                    </label>
                    <input
                      type="text"
                      value={especialidadeCurso}
                      onChange={(e) => setEspecialidadeCurso(e.target.value)}
                      placeholder="Ex: Língua Portuguesa, Matemática, Primário"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#002133]"
                    />
                  </div>

                  {/* Nº do Diploma / Certificado de Habilitações */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                      <span>Nº do Diploma / Certificado</span>
                      <span className="text-[10px] text-slate-400 font-normal">Se apresentado</span>
                    </label>
                    <input
                      type="text"
                      value={numeroCertificadoDiploma}
                      onChange={(e) => setNumeroCertificadoDiploma(e.target.value)}
                      placeholder="Ex: CERT-MED-74892/2025"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#002133]"
                    />
                  </div>

                  {/* Nº Mecanográfico / Folha de Salário ou NIF */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                      <span>Nº Mecanográfico / NIF</span>
                      <span className="text-[10px] text-slate-400 font-normal">Folha de Salário</span>
                    </label>
                    <input
                      type="text"
                      value={numeroMecanograficoOuNif}
                      onChange={(e) => setNumeroMecanograficoOuNif(e.target.value)}
                      placeholder="Ex: MEC-109283 / NIF"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#002133]"
                    />
                  </div>

                  {/* Data de Início de Funções */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Data de Início de Funções
                    </label>
                    <input
                      type="date"
                      value={dataInicioFuncoes}
                      onChange={(e) => setDataInicioFuncoes(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#002133]"
                    />
                  </div>
                </div>

                {/* Validação Documental em mãos */}
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 flex items-start gap-3">
                  <input
                    id="doc-check"
                    type="checkbox"
                    checked={documentosConferidosPresencialmente}
                    onChange={(e) => setDocumentosConferidosPresencialmente(e.target.checked)}
                    className="w-4 h-4 mt-0.5 rounded text-[#002133] focus:ring-[#002133] border-slate-300 cursor-pointer"
                  />
                  <label htmlFor="doc-check" className="text-xs text-slate-700 cursor-pointer select-none">
                    <strong className="text-slate-900 block font-semibold">
                      Documentação física em mãos conferida pelo Diretor(a)
                    </strong>
                    <span className="text-[11px] text-slate-500 block">
                      Confirmo que verifiquei os documentos originais / cópias autenticadas (Bilhete de Identidade, Certificado de Habilitações, Atestado Médico ou Registo Criminal).
                    </span>
                  </label>
                </div>
              </div>

              {/* SEÇÃO 3: Despacho / Observações */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Despacho / Parecer Oficial da Direção
                </label>
                <textarea
                  rows={2}
                  value={approvalNotes}
                  onChange={(e) => setApprovalNotes(e.target.value)}
                  placeholder="Parecer ou notas para o livro de registos da escola..."
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#f75142]"
                />
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-700 flex items-start gap-2">
                <Check className="w-4 h-4 text-[#002133] mt-0.5 shrink-0" />
                <span>
                  Ao confirmar a homologação, os dados complementares são salvos no dossiê oficial, a conta é ativada no Sigre e o utilizador é integrado no quadro com acesso imediato.
                </span>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-t border-slate-100 bg-slate-50/80 rounded-b-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="text-[11px] text-slate-500 hidden sm:inline">
                Homologação vinculada a: <strong className="text-slate-700">{directorName}</strong>
              </span>
              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 sm:ml-auto">
                <button
                  type="button"
                  onClick={() => setIsApproveModalOpen(false)}
                  className="w-full sm:w-auto min-h-[40px] px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200/70 rounded-xl transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleConfirmApprove}
                  className="w-full sm:w-auto min-h-[40px] px-5 py-2.5 text-xs font-bold bg-[#002133] hover:bg-slate-800 text-white rounded-xl transition-colors cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
                >
                  {isSubmitting ? (
                    <span>A homologar...</span>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      <span>Confirmar Homologação</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* REJECTION MODAL */}
      {isRejectModalOpen && appToReject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full p-4 sm:p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-200 max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                  <UserX className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900">Indeferir Candidatura</h3>
                  <p className="text-xs text-slate-500 truncate">{appToReject.fullName}</p>
                </div>
              </div>
              <button
                onClick={() => setIsRejectModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <p className="text-xs text-slate-600">
                Por favor, indique a justificativa legal ou administrativa pela qual esta inscrição não foi deferida pela Direção:
              </p>

              <textarea
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Ex.: Quadro docente do ano letivo 2026 preenchido; divergência documental; reencaminhado para outra unidade..."
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-400"
              />

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setRejectReason('Vagas esgotadas para a disciplina no ano letivo atual.')}
                  className="text-[10px] bg-slate-100 hover:bg-slate-200 text-slate-700 px-2 py-1 rounded-md"
                >
                  Vagas esgotadas
                </button>
                <button
                  type="button"
                  onClick={() => setRejectReason('Documentação de transferência incompleta ou ilegível.')}
                  className="text-[10px] bg-slate-100 hover:bg-slate-200 text-slate-700 px-2 py-1 rounded-md"
                >
                  Documentação incompleta
                </button>
                <button
                  type="button"
                  onClick={() => setRejectReason('Incompatibilidade de horário com as turmas ativas.')}
                  className="text-[10px] bg-slate-100 hover:bg-slate-200 text-slate-700 px-2 py-1 rounded-md"
                >
                  Incompatibilidade horária
                </button>
              </div>
            </div>

            <div className="mt-6 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsRejectModalOpen(false)}
                className="w-full sm:w-auto min-h-[40px] px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={!rejectReason.trim() || isSubmitting}
                onClick={handleConfirmReject}
                className="w-full sm:w-auto min-h-[40px] px-5 py-2 text-xs font-bold bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl transition-colors cursor-pointer shadow-xs"
              >
                {isSubmitting ? 'A registrar...' : 'Confirmar Indeferimento'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DETAIL VIEW MODAL */}
      {selectedApp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full p-4 sm:p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-200 max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900">Ficha da Candidatura</h3>
                  <p className="text-xs text-slate-500 truncate">ID: {selectedApp.id}</p>
                </div>
              </div>
              <button
                onClick={() => setSelectedApp(null)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="p-3 bg-slate-50 rounded-xl space-y-2 border border-slate-200">
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 shrink-0">Nome Completo:</span>
                  <span className="font-bold text-slate-900 text-right break-words min-w-0">{selectedApp.fullName}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 shrink-0">Nº do Bilhete (BI):</span>
                  <span className="font-mono font-bold text-slate-900 text-right break-all min-w-0">{selectedApp.biNumber}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 shrink-0">Função Solicitada:</span>
                  <span className="font-bold text-slate-900 capitalize text-right break-words min-w-0">{selectedApp.type}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 shrink-0">E-mail Institucional:</span>
                  <span className="text-slate-900 text-right break-all min-w-0">{selectedApp.email}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 shrink-0">Telefone:</span>
                  <span className="text-slate-900 text-right min-w-0">{selectedApp.phone}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 shrink-0">Escola de Destino:</span>
                  <span className="text-slate-900 text-right break-words min-w-0">{selectedApp.schoolName}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 shrink-0">Município / Província:</span>
                  <span className="text-slate-900 text-right break-words min-w-0">{selectedApp.municipality}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 shrink-0">Data de Entrada:</span>
                  <span className="text-slate-900 text-right min-w-0">{selectedApp.createdAt}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 shrink-0">Estado Atual:</span>
                  <span className="font-bold capitalize text-slate-900 text-right min-w-0">{selectedApp.status}</span>
                </div>
              </div>

              {/* Complementary data if available */}
              {(selectedApp.nivelAcademico || typeof selectedApp.anosServico === 'number' || selectedApp.regimeTrabalho) && (
                <div className="p-3 bg-slate-50 rounded-xl space-y-2 border border-slate-200 text-xs">
                  <div className="flex items-center gap-1.5 font-bold text-slate-900 mb-1">
                    <GraduationCap className="w-4 h-4 text-[#002133] shrink-0" />
                    <span>Dados de Enquadramento Oficial (Conferidos pelo Diretor)</span>
                  </div>
                  {selectedApp.nivelAcademico && (
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500 shrink-0">Nível Académico:</span>
                      <strong className="text-slate-900 text-right break-words min-w-0">{selectedApp.nivelAcademico}</strong>
                    </div>
                  )}
                  {typeof selectedApp.anosServico === 'number' && (
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500 shrink-0">Tempo de Serviço:</span>
                      <strong className="text-slate-900 text-right min-w-0">{selectedApp.anosServico} anos</strong>
                    </div>
                  )}
                  {selectedApp.regimeTrabalho && (
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500 shrink-0">Regime de Trabalho:</span>
                      <strong className="text-slate-900 text-right break-words min-w-0">{selectedApp.regimeTrabalho}</strong>
                    </div>
                  )}
                  {selectedApp.classificacaoPedagogica && (
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500 shrink-0">Classif. Pedagógica:</span>
                      <span className="text-slate-900 font-medium text-right break-words min-w-0">{selectedApp.classificacaoPedagogica}</span>
                    </div>
                  )}
                  {selectedApp.numeroCertificadoDiploma && (
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500 shrink-0">Diploma / Certificado:</span>
                      <span className="font-mono text-slate-900 font-semibold text-right break-all min-w-0">{selectedApp.numeroCertificadoDiploma}</span>
                    </div>
                  )}
                  {selectedApp.numeroMecanograficoOuNif && (
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500 shrink-0">Mecanográfico / NIF:</span>
                      <span className="font-mono text-slate-900 font-semibold text-right break-all min-w-0">{selectedApp.numeroMecanograficoOuNif}</span>
                    </div>
                  )}
                  {selectedApp.documentosConferidosPresencialmente && (
                    <div className="flex items-center gap-1.5 text-[#002133] font-semibold pt-1 border-t border-slate-200">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#002133] shrink-0" />
                      <span>Documentação física original em mãos confirmada</span>
                    </div>
                  )}
                </div>
              )}

              {selectedApp.notes && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                  <span className="font-bold text-slate-700 block mb-1">Notas do Processo:</span>
                  <p className="text-slate-800 break-words">{selectedApp.notes}</p>
                </div>
              )}
            </div>

            <div className="mt-6 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-2">
              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
                {(selectedApp.status === 'pendente' || selectedApp.status === 'rejeitado') && (
                  <button
                    type="button"
                    onClick={() => {
                      const app = selectedApp;
                      setSelectedApp(null);
                      handleOpenApprove(app);
                    }}
                    className="w-full sm:w-auto min-h-[40px] px-4 py-2 bg-[#002133] hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1.5 shadow-xs"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>
                      {selectedApp.status === 'rejeitado'
                        ? 'Validar & Reativar Homologação'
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
                    className="w-full sm:w-auto min-h-[40px] px-3.5 py-2 border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <UserX className="w-3.5 h-3.5" />
                    <span>
                      {selectedApp.status === 'aprovado'
                        ? 'Invalidar Homologação (Inativar)'
                        : 'Indeferir Homologação'}
                    </span>
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedApp(null)}
                className="w-full sm:w-auto min-h-[40px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
