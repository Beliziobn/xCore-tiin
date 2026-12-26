import React, { useState, useEffect } from 'react';
import { Mail, Lock, User, Eye, EyeOff, CheckCircle2, AlertCircle, ArrowLeft, ChevronRight, ShieldCheck, Building2, GraduationCap, Loader2, BookOpen, FileText, Landmark, Award, BarChart3, Settings, School, Briefcase, Check, Phone, MapPin, Users, Layers, ArrowRight, ChevronDown, ClipboardList, LayoutGrid, CreditCard, Search } from 'lucide-react';
import teacherImg from '../../assets/images/teacher_classroom.webp';
import { verifyPassword, updatePassword, encodePasswordVerifier, hasRegisteredPassword } from '../../utils/passwordService';
import type { UserAccount, SchoolStaffRole, AdminStaffRole, AdminSchool } from '../../types';
import { GoogleSignInButton } from '../common/GoogleSignInButton';
import { googleSignIn, getActiveSupabaseGoogleUser } from '../../utils/googleAuth';
import { isSupabaseConfigured } from '../../supabase';
import { UCORE_MUNICIPALITIES, UCORE_DISCIPLINAS, searchPreRegisteredTeacher, searchPreRegisteredDirector, savePendingApplication, savePendingApplicationAsync, checkUserApprovalStatus, OFFICIAL_DME_ADMIN_EMAIL, syncApplicationsFromServer, getOccupiedDmeCargos, checkDuplicateRegistration, findRegisteredAccountByEmail, hydrateAccountRecordsFromCloud, isAccountDeleted, normalizeBi } from '../../utils/authApprovalStorage';
import { initialAdminSchools, ensureAdminDataSeedLoaded } from '../../data/adminData';
import { getRegisteredSchoolsFromStorage } from '../../utils/studentStorage';
import { getSchoolRegistrationData, syncSchoolsFromServer } from '../../utils/schoolStorage';
import { saveUserToFirestore, fetchAccountRecordsByEmailFromFirestore, saveApplicationToFirestore, isEntityTombstoned, isBannedSchoolOrEntity } from '../../utils/firestoreSync';
import { deduplicateSchoolsCanonical, resolveCanonicalSchool } from '../../utils/schoolMatcher';
import { normalizeUserCargoFields } from '../../utils/roleCargoService';
import { SigreCheckbox } from '../ui/SigreCheckbox';

let lastAuthSchoolSyncAt = 0;

interface AuthPageProps {
  initialMode?: 'login' | 'register';
  onModeChange?: (mode: 'login' | 'register') => void;
  onLoginSuccess: (user: UserAccount) => void;
  onBackToHome: () => void;
  hideHeader?: boolean;
  onAuthLoadingChange?: (loading: boolean, action?: 'login' | 'register') => void;
  schools?: AdminSchool[];
}

export const SCHOOL_ROLES_CONFIG: {
  id: SchoolStaffRole;
  label: string;
  badge: string;
  icon: any;
  desc: string;
  prefix: string;
  baseRole: 'diretor' | 'professor';
  defaultEmail: string;
  defaultFirst: string;
  defaultLast: string;
  cargoFull: string;
}[] = [
  {
    id: 'diretor_geral',
    label: 'Director Geral',
    badge: 'Direção Máxima',
    icon: Building2,
    desc: 'Liderança executiva, representação institucional e gestão global da unidade escolar',
    prefix: 'Director Geral',
    baseRole: 'diretor',
    defaultEmail: 'diretor.carl@sigre.med.gov.ao',
    defaultFirst: 'Carl',
    defaultLast: 'Mendes',
    cargoFull: 'Director Geral da Unidade Escolar',
  },
  {
    id: 'subdiretor_pedagogico',
    label: 'Subdirector Pedagógico',
    badge: 'Pedagógico',
    icon: GraduationCap,
    desc: 'Supervisão pedagógica, planos de aula, avaliações, turmas e rendimento escolar',
    prefix: 'Subdirector Pedagógico',
    baseRole: 'diretor',
    defaultEmail: 'subdiretor.pedagogico@sigre.med.gov.ao',
    defaultFirst: 'Carlos',
    defaultLast: 'Silva',
    cargoFull: 'Subdirector Pedagógico do Iº e IIº Ciclos',
  },
  {
    id: 'subdiretor_administrativo',
    label: 'Director Administrativo',
    badge: 'Administração',
    icon: ShieldCheck,
    desc: 'Gestão administrativa, recursos humanos locais, secretaria escolar e património',
    prefix: 'Director Adm.',
    baseRole: 'diretor',
    defaultEmail: 'subdiretor.adm@sigre.med.gov.ao',
    defaultFirst: 'Teresa',
    defaultLast: 'Santos',
    cargoFull: 'Director Administrativo e Financeiro',
  },
  {
    id: 'professor',
    label: 'Professor(a) / Docente',
    badge: 'Docência',
    icon: BookOpen,
    desc: 'Regência de disciplinas, lançamento de notas contínuas, pautas e assiduidade',
    prefix: 'Prof.',
    baseRole: 'professor',
    defaultEmail: 'docente@sigre.med.gov.ao',
    defaultFirst: '',
    defaultLast: '',
    cargoFull: 'Professor(a) / Docente do Ensino Geral',
  },
  {
    id: 'secretario_escolar',
    label: 'Secretário(a) Escolar',
    badge: 'Secretaria',
    icon: FileText,
    desc: 'Matrículas, arquivos discentes, declarações com notas e processos administrativos',
    prefix: 'Secretário(a)',
    baseRole: 'diretor',
    defaultEmail: 'secretaria.paula@sigre.med.gov.ao',
    defaultFirst: 'Paula',
    defaultLast: 'Costa',
    cargoFull: 'Secretária Geral da Unidade Escolar',
  },
  {
    id: 'coordenador_pedagogico',
    label: 'Coordenador(a) Pedagógico(a) / de Turno',
    badge: 'Coordenação',
    icon: Layers,
    desc: 'Coordenação pedagógica de classes, turnos e acompanhamento das mini-pautas',
    prefix: 'Coord. Pedagógico',
    baseRole: 'diretor',
    defaultEmail: 'coord.pedagogico@sigre.med.gov.ao',
    defaultFirst: 'Coordenação',
    defaultLast: 'Pedagógica',
    cargoFull: 'Coordenador(a) Pedagógico(a) / de Turno',
  },
];

export const inferSchoolRoleFromRecord = (record: any): SchoolStaffRole | undefined => {
  if (!record) return undefined;
  const direct = record.schoolRole;
  if (
    direct === 'diretor_geral' ||
    direct === 'subdiretor_pedagogico' ||
    direct === 'subdiretor_administrativo' ||
    direct === 'secretario_escolar' ||
    direct === 'coordenador_pedagogico' ||
    direct === 'professor' ||
    direct === 'coordenador_classe' ||
    direct === 'coordenador_disciplina' ||
    direct === 'coordenador_turno' ||
    direct === 'professor_regular'
  ) {
    return direct;
  }
  const text = `${record.cargoTitle || ''} ${record.categoria || ''} ${record.category || ''} ${record.funcao || ''} ${record.prefix || ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (text.includes('coordenad')) return 'coordenador_pedagogico';
  if (text.includes('administrativo')) return 'subdiretor_administrativo';
  if (text.includes('pedagogico')) return 'subdiretor_pedagogico';
  if (text.includes('secretari')) return 'secretario_escolar';
  if (text.includes('diretor geral') || text.includes('director geral')) return 'diretor_geral';
  return undefined;
};

export const ADMIN_ROLES_CONFIG: {
  id: AdminStaffRole;
  label: string;
  badge: string;
  icon: any;
  desc: string;
  prefix: string;
  baseRole: 'admin';
  defaultEmail: string;
  defaultFirst: string;
  defaultLast: string;
  cargoFull: string;
}[] = [
  {
    id: 'chefe_reparticao',
    label: 'Chefe de Repartição / Ensino Geral',
    badge: 'Repartição de Ensino',
    icon: Award,
    desc: 'Supervisão do ensino primário e secundário, distribuição docente e rede curricular na DME',
    prefix: 'Chefe de Repartição',
    baseRole: 'admin',
    defaultEmail: 'chefe.ensino@sigre.med.gov.ao',
    defaultFirst: 'Augusto',
    defaultLast: 'Nvula',
    cargoFull: 'Chefe de Repartição / Ensino Geral',
  },
  {
    id: 'inspetor_escolar',
    label: 'Inspector(a) Escolar Municipal',
    badge: 'Inspecção & Auditoria',
    icon: Eye,
    desc: 'Inspecção técnica, auditoria curricular, supervisão pedagógica e conformidade legal na DME',
    prefix: 'Inspector(a) Escolar',
    baseRole: 'admin',
    defaultEmail: 'inspetor.marcos@sigre.med.gov.ao',
    defaultFirst: 'Marcos',
    defaultLast: 'Dinis',
    cargoFull: 'Inspector(a) Escolar Municipal',
  },
  {
    id: 'tecnico_estatistica',
    label: 'Técnico(a) de Planeamento & Estatística',
    badge: 'Planeamento & Dados',
    icon: BarChart3,
    desc: 'Consolidação de dados do Censo Escolar, taxas de aprovação, fluxo e infraestrutura na DME',
    prefix: 'Técnico(a) DME',
    baseRole: 'admin',
    defaultEmail: 'estatistica.dme@sigre.med.gov.ao',
    defaultFirst: 'Helena',
    defaultLast: 'Manuel',
    cargoFull: 'Técnico(a) de Planeamento & Estatística',
  },
  {
    id: 'tecnico_recursos_humanos',
    label: 'Técnico(a) de Recursos Humanos / Secretaria',
    badge: 'Secretaria DME',
    icon: Briefcase,
    desc: 'Gestão de processos de pessoal, efectividade municipal e expediente da Direcção Municipal',
    prefix: 'Técnico(a) RH',
    baseRole: 'admin',
    defaultEmail: 'rh.dme@sigre.med.gov.ao',
    defaultFirst: 'Teresa',
    defaultLast: 'Sebastião',
    cargoFull: 'Técnico(a) de Recursos Humanos / Secretaria DME',
  },
  {
    id: 'diretor_municipal',
    label: 'Director(a) Municipal da Educação',
    badge: 'Titular DME',
    icon: Landmark,
    desc: 'Cargo titular exclusivo já provido pela conta oficial dmedoquessua@gmail.com (indisponível para novo cadastro)',
    prefix: 'Director Municipal',
    baseRole: 'admin',
    defaultEmail: 'dmedoquessua@gmail.com',
    defaultFirst: 'Director Municipal',
    defaultLast: 'da Educação',
    cargoFull: 'Director Municipal da Educação de Quêssua',
  },
  {
    id: 'admin_sistema',
    label: 'Administrador(a) Geral do Sistema',
    badge: 'Conta Central',
    icon: Settings,
    desc: 'Administração central vinculada ao perfil titular da Direcção Municipal (dmedoquessua@gmail.com)',
    prefix: 'Admin.',
    baseRole: 'admin',
    defaultEmail: 'dmedoquessua@gmail.com',
    defaultFirst: 'Administração',
    defaultLast: 'Central DME',
    cargoFull: 'Administrador Geral do Sistema Sigre',
  },
];

export const AuthPage: React.FC<AuthPageProps> = ({
  initialMode = 'login',
  onModeChange,
  onLoginSuccess,
  onBackToHome,
  hideHeader = false,
  onAuthLoadingChange,
  schools: propSchools,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [isGoogleLockedEmail, setIsGoogleLockedEmail] = useState<boolean>(false);
  const [googleAuthMeta, setGoogleAuthMeta] = useState<{ uid?: string; photoURL?: string | null } | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [storageRevision, setStorageRevision] = useState(0);

  // Sync registered schools via the single authoritative pipeline so account creation ALWAYS matches "Minhas Escolas"
  useEffect(() => {
    let mounted = true;
    const now = Date.now();
    if (now - lastAuthSchoolSyncAt > 60000) {
      lastAuthSchoolSyncAt = now;
      syncSchoolsFromServer()
        .then(() => {
          if (mounted) setStorageRevision((r) => r + 1);
        })
        .catch(() => {});
    }

    const handleStorageUpdate = () => {
      if (mounted) setStorageRevision((r) => r + 1);
    };
    window.addEventListener('sigre-data-synced', handleStorageUpdate);
    window.addEventListener('storage', handleStorageUpdate);
    return () => {
      mounted = false;
      window.removeEventListener('sigre-data-synced', handleStorageUpdate);
      window.removeEventListener('storage', handleStorageUpdate);
    };
  }, []);

  // Lista única e rigorosamente idêntica à aba "Minhas Escolas" (AdminSchoolsPage):
  // Usa propSchools (estado oficial adminSchools) ou ucore_admin_schools sincronizado, NUNCA re-injectando escolas apagadas/duplicadas do seed antigo.
  const registeredSchools = React.useMemo(() => {
    const fromStorage = getRegisteredSchoolsFromStorage();
    const authoritativeSource =
      Array.isArray(propSchools) && propSchools.length > 0
        ? propSchools
        : fromStorage.length > 0
        ? fromStorage
        : initialAdminSchools;

    return deduplicateSchoolsCanonical(
      authoritativeSource,
      (sc) =>
        isBannedSchoolOrEntity(sc) ||
        isEntityTombstoned('schools', sc.id) ||
        isEntityTombstoned('schools', sc.name)
    );
  }, [propSchools, mode, storageRevision]);

  useEffect(() => {
    if (mode === 'register' && registeredSchools.length === 0) {
      let active = true;
      void ensureAdminDataSeedLoaded().then(() => {
        if (active && initialAdminSchools.length > 0) {
          setStorageRevision((r) => r + 1);
        }
      });
      return () => {
        active = false;
      };
    }
  }, [mode, registeredSchools.length]);

  // Form fields
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [agreeTerms, setAgreeTerms] = useState(false);

  // Status & Feedback
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [googleNotice, setGoogleNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotBi, setForgotBi] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [forgotSuccess, setForgotSuccess] = useState(false);

  // Institutional Scope & Role Flexion State
  const [institutionalScope, setInstitutionalScope] = useState<'escola' | 'administracao'>('escola');
  const [schoolRole, setSchoolRole] = useState<SchoolStaffRole>('diretor_geral');
  const [adminRole, setAdminRole] = useState<AdminStaffRole>('chefe_reparticao');
  const [schoolOrUnitName, setSchoolOrUnitName] = useState('');

  // Occupied DME cargos map (prevents registering duplicate DME cargos or another Director Municipal)
  const occupiedDmeCargos = React.useMemo(() => {
    return getOccupiedDmeCargos();
  }, [mode, storageRevision]);

  // Ensure selected adminRole in registration defaults to an available DME cargo
  useEffect(() => {
    if (mode === 'register' && institutionalScope === 'administracao') {
      if (occupiedDmeCargos[adminRole]?.occupied) {
        const firstAvailable = ADMIN_ROLES_CONFIG.find((r) => !occupiedDmeCargos[r.id]?.occupied);
        if (firstAvailable && firstAvailable.id !== adminRole) {
          setAdminRole(firstAvailable.id);
        }
      }
    }
  }, [mode, institutionalScope, occupiedDmeCargos, adminRole]);
  
  // Sigre Predefined System Selection Options
  const [selectedMunicipality, setSelectedMunicipality] = useState<string>(UCORE_MUNICIPALITIES[0]);
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>(() => registeredSchools[0]?.id || '');
  const [biNumber, setBiNumber] = useState('');
  const [phone, setPhone] = useState('');
  const [selectedSubject, setSelectedSubject] = useState<string>(UCORE_DISCIPLINAS[0]);
  const [selectedGradeClass, setSelectedGradeClass] = useState<string>('');
  const [preRegResult, setPreRegResult] = useState<{ found: boolean; details?: string; teacherName?: string; directorName?: string } | null>(null);
  const [linkableTeacher, setLinkableTeacher] = useState<{
    id: string;
    name: string;
    schoolId?: string;
    schoolName?: string;
    biNif?: string;
    numeroAgente?: string;
  } | null>(null);
  const [requestTeacherLink, setRequestTeacherLink] = useState<boolean>(false);

  const [loginPresetTab, setLoginPresetTab] = useState<'escola' | 'administracao'>('escola');
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  // 3-Step Registration Wizard State
  const [regStep, setRegStep] = useState<1 | 2 | 3>(1);
  const [hasChosenRole, setHasChosenRole] = useState<boolean>(false);
  const [regMunicipalityValue, setRegMunicipalityValue] = useState<string>('quessua');
  const [schoolSearchQuery, setSchoolSearchQuery] = useState<string>('');
  const [stepErrors, setStepErrors] = useState<{ [key: number]: string }>({});
  const [fieldErrors, setFieldErrors] = useState<{ [key: string]: string }>({});
  const [registrationSubmitted, setRegistrationSubmitted] = useState<boolean>(false);
  const [submittedUserAccount, setSubmittedUserAccount] = useState<UserAccount | null>(null);

  const filteredRegisteredSchools = React.useMemo(() => {
    const q = schoolSearchQuery
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase();
    if (!q) return registeredSchools;
    return registeredSchools.filter((sc) => {
      const reg = getSchoolRegistrationData(sc);
      const haystack = `${sc.name || ''} ${reg.codigoSIGE || sc.codigoSIGE || ''} ${sc.directorName || ''} ${sc.location || ''}`
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [registeredSchools, schoolSearchQuery]);

  // Keep selectedSchoolId synced with registeredSchools and auto-fill municipality from registered school data
  useEffect(() => {
    if (registeredSchools.length > 0) {
      const exists = registeredSchools.some((s) => s.id === selectedSchoolId);
      const targetSc = exists
        ? registeredSchools.find((s) => s.id === selectedSchoolId)!
        : registeredSchools[0];
      if (!exists) {
        setSelectedSchoolId(targetSc.id);
      }
      setSchoolOrUnitName(targetSc.name);
      const regData = getSchoolRegistrationData(targetSc);
      const schoolMun = regData.endereco?.municipio?.trim();
      if (schoolMun) {
        const matchedMun = UCORE_MUNICIPALITIES.find((m) =>
          m.toLowerCase().includes(schoolMun.toLowerCase()) ||
          schoolMun.toLowerCase().includes(m.toLowerCase())
        );
        if (matchedMun) {
          setSelectedMunicipality(matchedMun);
        }
      }
    } else {
      setSelectedSchoolId('');
      setSchoolOrUnitName('');
    }
  }, [registeredSchools, selectedSchoolId]);

  // Real-time pre-registration search across Sigre roster (ONLY for school scope; DME staff are NEVER school directors)
  useEffect(() => {
    if (mode !== 'register') {
      setPreRegResult(null);
      setLinkableTeacher(null);
      setRequestTeacherLink(false);
      return;
    }
    const currentSchool = registeredSchools.find((s) => s.id === selectedSchoolId)?.name || registeredSchools[0]?.name || '';
    const fullName = `${firstName} ${lastName}`.trim();

    if (institutionalScope === 'escola') {
      if (schoolRole === 'professor') {
        const res = searchPreRegisteredTeacher(email, biNumber, fullName, currentSchool);
        setPreRegResult(res.found ? res : null);
        if (biNumber.trim().length >= 5) {
          const dupRes = checkDuplicateRegistration(email.trim(), biNumber.trim());
          if (dupRes.canLinkExistingTeacher && dupRes.matchedTeacher) {
            setLinkableTeacher((prev) => {
              if (prev?.id !== dupRes.matchedTeacher?.id) {
                setRequestTeacherLink(false);
              }
              return dupRes.matchedTeacher || null;
            });
          } else {
            setLinkableTeacher(null);
            setRequestTeacherLink(false);
          }
        } else {
          setLinkableTeacher(null);
          setRequestTeacherLink(false);
        }
      } else if (schoolRole.includes('diretor')) {
        const res = searchPreRegisteredDirector(email, biNumber, fullName, currentSchool);
        setPreRegResult(res.found ? res : null);
        setLinkableTeacher(null);
        setRequestTeacherLink(false);
      } else {
        setPreRegResult(null);
        setLinkableTeacher(null);
        setRequestTeacherLink(false);
      }
    } else {
      // Pessoal da Direcção Municipal (DME) nunca deve ser vinculado como Director de Escola
      setPreRegResult(null);
      setLinkableTeacher(null);
      setRequestTeacherLink(false);
    }
  }, [mode, email, biNumber, firstName, lastName, selectedSchoolId, selectedMunicipality, schoolRole, institutionalScope, registeredSchools]);

  const completeGoogleLogin = async (
    targetEmail: string,
    targetName: string,
    uid?: string,
    photoURL?: string | null,
    manualRoleHint?: string
  ) => {
    const cleanEmail = targetEmail.trim().toLowerCase();
    const isDirectorMunicipal =
      cleanEmail === 'dmedoquessua@gmail.com' ||
      cleanEmail.includes('dmedoquessua');
    const isSuperAdmin =
      cleanEmail === 'beliziodos20@gmail.com' ||
      cleanEmail.includes('belizio');

    // 1. Check local registered accounts first (0ms), while triggering background cloud sync
    let existingAccountLookup = findRegisteredAccountByEmail(cleanEmail);
    let existingFirestoreUser: UserAccount | null = null;
    syncApplicationsFromServer(true).catch(() => {});

    // Always perform targeted multi-collection Cloud Firestore lookup (8s timeout) when needed
    // so accounts created on other devices or prior domains are reliably resolved on Cloudflare Workers.
    if (!isDirectorMunicipal && !isSuperAdmin && !existingAccountLookup.wasDeletedByAdmin && !isAccountDeleted(cleanEmail, uid)) {
      try {
        const cloudLookup = await fetchAccountRecordsByEmailFromFirestore(targetEmail.trim(), 8000);
        hydrateAccountRecordsFromCloud(cloudLookup);
        existingFirestoreUser = cloudLookup.user;
        existingAccountLookup = findRegisteredAccountByEmail(cleanEmail);
      } catch {}
    }
    const approvalCheck = checkUserApprovalStatus(uid || '', cleanEmail, existingAccountLookup.app?.biNumber || existingFirestoreUser?.biNumber);

    // Block access if this account was deleted by the Administrator / Director and user is trying to log in
    if (
      mode === 'login' &&
      !isDirectorMunicipal &&
      !isSuperAdmin &&
      (existingAccountLookup.wasDeletedByAdmin || isAccountDeleted(cleanEmail, uid))
    ) {
      setIsGoogleLoading(false);
      setLoading(false);
      onAuthLoadingChange?.(false);
      setErrorMsg(
        'Esta conta foi apagada pela Administração do Sistema. As suas credenciais anteriores foram revogadas e já não são válidas.'
      );
      return;
    }

    if (existingAccountLookup.wasDeletedByAdmin || isAccountDeleted(cleanEmail, uid)) {
      existingFirestoreUser = null;
    }

    // Check if account already exists in the system for this exact email
    const hasExistingAccount = Boolean(
      isDirectorMunicipal ||
      isSuperAdmin ||
      existingAccountLookup.exists ||
      approvalCheck.app ||
      existingFirestoreUser
    );

    const names = targetName.trim().split(' ');
    let gFirst = names[0] || 'Utilizador';
    let gLast = names.slice(1).join(' ') || '';

    // SE NÃO TEM AINDA UMA CONTA CRIADA E CADASTRADA NO SISTEMA:
    // Leva automaticamente o utilizador à página de inscrição (Passo 1) com o e-mail do Google bloqueado
    if (!hasExistingAccount) {
      setIsGoogleLoading(false);
      setLoading(false);
      onAuthLoadingChange?.(false);

      // Preenche os dados identificados na conta Google e bloqueia o e-mail
      setEmail(cleanEmail);
      setIsGoogleLockedEmail(true);
      setGoogleAuthMeta({ uid, photoURL });
      if (gFirst && gFirst !== 'Utilizador' && gFirst !== 'Google') {
        setFirstName(gFirst);
      } else {
        setFirstName('');
      }
      if (gLast && gLast !== 'Google') {
        setLastName(gLast);
      } else {
        setLastName('');
      }

      // Se estava no login, inicia o assistente de inscrição no Passo 1; se já estava a inscrever-se, preserva o passo e perfil escolhidos
      if (mode !== 'register') {
        setRegStep(1);
        setHasChosenRole(false);
      }
      setRegistrationSubmitted(false);
      setStepErrors({});
      setFieldErrors({});
      setErrorMsg(null);
      setSuccessMsg(null);

      // Altera automaticamente para a página de inscrição
      setMode('register');
      onModeChange?.('register');
      setGoogleNotice(
        `O e-mail ${cleanEmail} foi vinculado com sucesso. Selecione o seu perfil e escola e conclua a sua inscrição com este e-mail.`
      );

      // Rola suavemente até ao início do formulário de inscrição
      setTimeout(() => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        const cardContainer = document.getElementById('auth-card-container');
        if (cardContainer) {
          cardContainer.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 80);
      return;
    }

    // SE JÁ POSSUI CONTA CADASTRADA:
    // 1. Se a candidatura estiver pendente de homologação
    if (approvalCheck.app && approvalCheck.status === 'pendente') {
      const app = approvalCheck.app;
      const isDmeMember = app.scope === 'administracao' || app.type === 'membro_dme' || Boolean(app.adminRole);
      const dmeCfg = isDmeMember ? ADMIN_ROLES_CONFIG.find((c) => c.id === app.adminRole) : undefined;
      const pendingUser: UserAccount = {
        id: app.userId || uid || 'usr_' + Date.now(),
        firstName: gFirst,
        lastName: gLast,
        email: cleanEmail,
        role: isDmeMember ? 'admin' : app.type === 'professor' || app.schoolRole === 'professor' ? 'professor' : 'diretor',
        scope: isDmeMember ? 'administracao' : app.scope || 'escola',
        schoolRole: isDmeMember ? undefined : app.schoolRole,
        adminRole: isDmeMember ? (app.adminRole || 'chefe_reparticao') : undefined,
        cargoTitle: app.roleRequested || dmeCfg?.label || 'Candidato Institucional',
        schoolName: isDmeMember ? 'Direcção Municipal da Educação de Quêssua' : (app.schoolName || 'Unidade Escolar'),
        schoolId: isDmeMember ? undefined : app.schoolId,
        municipalityOrDepartment: app.municipality || 'Quêssua',
        titlePrefix: isDmeMember
          ? (dmeCfg?.prefix || 'Quadro DME')
          : app.type === 'professor' || app.schoolRole === 'professor'
          ? 'Prof.'
          : 'Director',
        greeting: `Olá ${gFirst}`,
        avatar: photoURL || undefined,
        status: 'pendente',
      };
      onLoginSuccess(pendingUser);
      return;
    }

    // 2. Se foi indeferida
    if (approvalCheck.app && approvalCheck.status === 'rejeitado') {
      setErrorMsg(
        `A sua candidatura foi indeferida pela administração: ${approvalCheck.app.rejectionReason || 'Contacte a Direção Municipal da Educação.'}`
      );
      setIsGoogleLoading(false);
      return;
    }

    // 3. Se possui conta ativa, resolver credenciais e entrar
    let resolvedRole: 'admin' | 'diretor' | 'professor' = 'diretor';
    let resolvedScope: 'escola' | 'administracao' = 'escola';
    let resolvedSchoolRole: SchoolStaffRole | undefined = undefined;
    let resolvedAdminRole: AdminStaffRole | undefined = undefined;
    let resolvedCargo = isSuperAdmin
      ? 'Administrador de Sistema Sigre (Super Admin)'
      : isDirectorMunicipal
      ? 'Director Municipal da Educação de Quêssua'
      : 'Quadro Institucional';
    let resolvedPrefix = isSuperAdmin ? 'Admin.' : isDirectorMunicipal ? 'Dr.' : 'Sr(a).';
    let resolvedSchoolName: string | undefined = undefined;
    let resolvedSchoolId: string | undefined = undefined;

    if (isSuperAdmin) {
      resolvedRole = 'admin';
      resolvedScope = 'administracao';
      resolvedAdminRole = 'admin_sistema';
      resolvedCargo = 'Administrador de Sistema Sigre (Super Admin)';
      resolvedPrefix = 'Admin.';
      resolvedSchoolName = 'Direcção Municipal da Educação de Quêssua';
      gFirst = 'Belízio';
      gLast = gLast && gLast !== 'Utilizador' && gLast !== 'Google' ? gLast : 'Administrador';
    } else if (isDirectorMunicipal) {
      resolvedRole = 'admin';
      resolvedScope = 'administracao';
      resolvedAdminRole = 'diretor_municipal';
      resolvedCargo = 'Director Municipal da Educação de Quêssua';
      resolvedPrefix = 'Dr.';
      resolvedSchoolName = 'Direcção Municipal da Educação de Quêssua';
      gFirst = 'Director Municipal';
      gLast = 'da Educação';
    } else if (approvalCheck.app) {
      const app = approvalCheck.app;
      const isDmeMember = app.scope === 'administracao' || app.type === 'membro_dme' || Boolean(app.adminRole);
      if (isDmeMember) {
        const dmeCfg = ADMIN_ROLES_CONFIG.find((c) => c.id === app.adminRole);
        resolvedRole = 'admin';
        resolvedScope = 'administracao';
        resolvedSchoolRole = undefined;
        resolvedAdminRole = app.adminRole || 'chefe_reparticao';
        resolvedCargo = app.roleRequested || dmeCfg?.label || 'Chefe de Repartição / Ensino Geral';
        resolvedPrefix = dmeCfg?.prefix || resolvedCargo;
        resolvedSchoolName = 'Direcção Municipal da Educação de Quêssua';
        resolvedSchoolId = undefined;
      } else {
        const schCfg = SCHOOL_ROLES_CONFIG.find((c) => c.id === app.schoolRole);
        resolvedScope = 'escola';
        resolvedSchoolRole = app.schoolRole || (app.type === 'professor' ? 'professor' : 'diretor_geral');
        resolvedAdminRole = undefined;
        resolvedRole = app.type === 'professor' || app.schoolRole === 'professor' ? 'professor' : 'diretor';
        resolvedCargo = app.roleRequested || schCfg?.label || (resolvedRole === 'professor' ? 'Professor(a) / Docente' : 'Director(a) Geral');
        resolvedPrefix = schCfg?.prefix || (resolvedRole === 'professor' ? 'Prof.' : 'Director');
        resolvedSchoolName = app.schoolName;
        resolvedSchoolId = app.schoolId;
      }
      const appNames = (app.fullName || '').trim().split(' ');
      if (appNames[0]) gFirst = appNames[0];
      if (appNames.length > 1) gLast = appNames.slice(1).join(' ');
    } else if (existingFirestoreUser) {
      const inferredSchoolRole = inferSchoolRoleFromRecord(existingFirestoreUser);
      const isSchoolLeadership =
        inferredSchoolRole === 'diretor_geral' ||
        inferredSchoolRole === 'subdiretor_pedagogico' ||
        inferredSchoolRole === 'subdiretor_administrativo' ||
        inferredSchoolRole === 'secretario_escolar' ||
        inferredSchoolRole === 'coordenador_pedagogico';
      const schCfg = inferredSchoolRole ? SCHOOL_ROLES_CONFIG.find((c) => c.id === inferredSchoolRole) : undefined;
      resolvedRole =
        existingFirestoreUser.role === 'admin'
          ? 'admin'
          : isSchoolLeadership
          ? 'diretor'
          : existingFirestoreUser.role === 'professor'
          ? 'professor'
          : 'diretor';
      resolvedScope = existingFirestoreUser.scope || resolvedScope;
      resolvedSchoolRole = inferredSchoolRole || existingFirestoreUser.schoolRole;
      resolvedAdminRole = existingFirestoreUser.adminRole || existingFirestoreUser.adminStaffRole;
      resolvedCargo = existingFirestoreUser.cargoTitle || (existingFirestoreUser as any).roleTitle || schCfg?.label || resolvedCargo;
      resolvedSchoolName = existingFirestoreUser.schoolName;
      resolvedSchoolId = existingFirestoreUser.schoolId;
      resolvedPrefix = existingFirestoreUser.titlePrefix || schCfg?.prefix || resolvedPrefix;
      if (existingFirestoreUser.firstName) gFirst = existingFirestoreUser.firstName;
      if (existingFirestoreUser.lastName) gLast = existingFirestoreUser.lastName;
    } else if (existingAccountLookup.dmeStaff) {
      const staff = existingAccountLookup.dmeStaff;
      const staffRole: AdminStaffRole = staff.role || 'chefe_reparticao';
      const dmeCfg = ADMIN_ROLES_CONFIG.find((c) => c.id === staffRole) || ADMIN_ROLES_CONFIG[0];
      resolvedRole = 'admin';
      resolvedScope = 'administracao';
      resolvedSchoolRole = undefined;
      resolvedAdminRole = staffRole;
      resolvedCargo = staff.cargoTitle || dmeCfg.label;
      resolvedPrefix = dmeCfg.prefix;
      resolvedSchoolName = staff.department || 'Direcção Municipal da Educação de Quêssua';
      resolvedSchoolId = undefined;
      const sNames = (staff.name || '').trim().split(' ');
      if (sNames[0]) gFirst = sNames[0];
      if (sNames.length > 1) gLast = sNames.slice(1).join(' ');
    } else if (existingAccountLookup.teacher) {
      const t = existingAccountLookup.teacher;
      const inferredRole = inferSchoolRoleFromRecord(t) || 'professor';
      const schCfg = SCHOOL_ROLES_CONFIG.find((c) => c.id === inferredRole);
      resolvedRole = inferredRole === 'professor' ? 'professor' : 'diretor';
      resolvedScope = 'escola';
      resolvedSchoolRole = inferredRole;
      resolvedAdminRole = undefined;
      resolvedCargo = schCfg?.label || 'Professor(a) / Docente';
      resolvedPrefix = schCfg?.prefix || 'Prof.';
      resolvedSchoolName = t.schoolName || (t as any).nomeEscola;
      resolvedSchoolId = (t as any).schoolId;
      if (t.name) {
        const tNames = t.name.trim().split(' ');
        if (tNames[0]) gFirst = tNames[0];
        if (tNames.length > 1) gLast = tNames.slice(1).join(' ');
      }
    } else if (existingAccountLookup.director) {
      const d = existingAccountLookup.director;
      resolvedRole = 'diretor';
      resolvedScope = 'escola';
      resolvedSchoolRole = 'diretor_geral';
      resolvedAdminRole = undefined;
      resolvedCargo = 'Director(a) Geral';
      resolvedPrefix = 'Director';
      resolvedSchoolName = d.schoolName || d.nomeEscola;
      resolvedSchoolId = (d as any).schoolId;
      const dirFullName = d.name || d.nomeCompleto || '';
      if (dirFullName) {
        const dNames = dirFullName.trim().split(' ');
        if (dNames[0]) gFirst = dNames[0];
        if (dNames.length > 1) gLast = dNames.slice(1).join(' ');
      }
    } else if (manualRoleHint === 'professor') {
      resolvedRole = 'professor';
      resolvedScope = 'escola';
      resolvedSchoolRole = 'professor';
      resolvedAdminRole = undefined;
      resolvedCargo = 'Professor(a) / Docente';
      resolvedPrefix = 'Prof.';
    } else if (manualRoleHint === 'diretor') {
      resolvedRole = 'diretor';
      resolvedScope = 'escola';
      resolvedSchoolRole = 'diretor_geral';
      resolvedAdminRole = undefined;
      resolvedCargo = 'Director(a) Geral';
      resolvedPrefix = 'Director';
    }

    if (resolvedScope === 'escola') {
      const matchedCanonical = resolveCanonicalSchool(registeredSchools, {
        schoolId: resolvedSchoolId,
        schoolName: resolvedSchoolName,
      });
      if (matchedCanonical) {
        resolvedSchoolName = matchedCanonical.name;
        resolvedSchoolId = matchedCanonical.id;
      } else if (!resolvedSchoolName) {
        resolvedSchoolName = registeredSchools[0]?.name || 'Unidade Escolar';
        resolvedSchoolId = registeredSchools[0]?.id;
      }
    }

    if (
      !isSuperAdmin &&
      !isDirectorMunicipal &&
      (approvalCheck.status === 'rejeitado' ||
        (existingFirestoreUser?.status === 'rejeitado' && approvalCheck.status !== 'ativo'))
    ) {
      setIsGoogleLoading(false);
      onAuthLoadingChange?.(false);
      const reason =
        approvalCheck.app?.rejectionReason ||
        existingFirestoreUser?.rejectionReason ||
        'Homologação invalidada pela Administração Municipal.';
      setErrorMsg(
        `A sua homologação encontra-se invalidada / recusada (${reason}). A sua conta está INATIVA mesmo com as suas credenciais — o acesso só será restabelecido quando a homologação voltar a ser validada.`
      );
      return;
    }

    const isApprovedByApp = Boolean(
      approvalCheck.status === 'ativo' &&
        approvalCheck.app &&
        (approvalCheck.app.status === 'aprovado' || Boolean(approvalCheck.app.approvedAt))
    );
    const resolvedAccountStatus: 'ativo' | 'pendente' =
      isSuperAdmin || isDirectorMunicipal || isApprovedByApp
        ? 'ativo'
        : existingFirestoreUser?.status === 'pendente' || approvalCheck.status === 'pendente'
        ? 'pendente'
        : 'ativo';

    const regUserGoogle = existingAccountLookup.registeredUser;
    const latestRegisteredGoogle =
      regUserGoogle && (regUserGoogle._cargoUpdatedAt || 0) >= (approvalCheck.app?._updatedAt || 0)
        ? regUserGoogle
        : null;

    const googleAccount: UserAccount = normalizeUserCargoFields({
      id: approvalCheck.app?.userId || existingFirestoreUser?.id || uid || (isSuperAdmin ? 'usr_belizio_admin' : isDirectorMunicipal ? 'usr_dme_quessua' : 'usr_google_' + Date.now()),
      firstName: latestRegisteredGoogle?.firstName || gFirst,
      lastName: latestRegisteredGoogle?.lastName || gLast,
      email: cleanEmail,
      role: latestRegisteredGoogle?.role || resolvedRole,
      scope: latestRegisteredGoogle?.scope || resolvedScope,
      schoolRole: latestRegisteredGoogle ? latestRegisteredGoogle.schoolRole : resolvedSchoolRole,
      adminRole: latestRegisteredGoogle ? (latestRegisteredGoogle.adminRole || latestRegisteredGoogle.adminStaffRole) : resolvedAdminRole,
      adminStaffRole: latestRegisteredGoogle ? (latestRegisteredGoogle.adminStaffRole || latestRegisteredGoogle.adminRole) : resolvedAdminRole,
      cargoTitle: latestRegisteredGoogle?.cargoTitle || resolvedCargo,
      schoolName: latestRegisteredGoogle?.schoolName || resolvedSchoolName || (resolvedScope === 'administracao' ? 'Direcção Municipal da Educação de Quêssua' : registeredSchools[0]?.name || 'Unidade Escolar'),
      schoolId: latestRegisteredGoogle?.schoolId || (resolvedScope === 'escola' ? resolvedSchoolId : undefined),
      municipalityOrDepartment: 'Quêssua',
      titlePrefix: latestRegisteredGoogle?.titlePrefix || resolvedPrefix,
      greeting: `Olá ${resolvedPrefix} ${gFirst}`,
      avatar: photoURL || existingFirestoreUser?.avatar || undefined,
      biNumber: approvalCheck.app?.biNumber || existingFirestoreUser?.biNumber,
      phone: approvalCheck.app?.phone || existingFirestoreUser?.phone,
      approvedAt: approvalCheck.app?.approvedAt || existingFirestoreUser?.approvedAt,
      approvedBy: approvalCheck.app?.approvedBy || existingFirestoreUser?.approvedBy,
      status: resolvedAccountStatus,
      _cargoUpdatedAt: latestRegisteredGoogle?._cargoUpdatedAt || existingFirestoreUser?._cargoUpdatedAt,
    });

    // Self-heal stale Firestore user doc if application was approved while users doc stayed 'pendente'
    if (resolvedAccountStatus === 'ativo' && existingFirestoreUser?.status === 'pendente') {
      saveUserToFirestore(googleAccount).catch(() => {});
    }

    onLoginSuccess(googleAccount);
  };

  const handleGoogleSignInFlow = async () => {
    try {
      setIsGoogleLoading(true);
      setErrorMsg(null);
      setSuccessMsg(null);
      setGoogleNotice(null);
      const res = await googleSignIn();
      if (!res || res.cancelled) {
        return;
      }
      if (res.redirected) {
        return;
      }
      if (res.user && res.user.email) {
        try {
          sessionStorage.removeItem('sigre_supabase_oauth_pending');
        } catch {}
        await completeGoogleLogin(
          res.user.email,
          res.user.displayName || 'Utilizador Google',
          res.user.uid,
          res.user.photoURL
        );
        return;
      }
      if (res.popupBlocked) {
        setErrorMsg(
          'O navegador bloqueou a janela de início de sessão Google. Permita pop-ups para este site ou entre com o seu e-mail e palavra-passe abaixo.'
        );
        return;
      }
      if (res.unauthorizedDomain) {
        const currentHost = typeof window !== 'undefined' ? window.location.hostname : 'este domínio';
        setErrorMsg(
          `O início de sessão com Google ainda não está autorizado para "${currentHost}". Adicione o domínio nas definições de autenticação ou entre com o seu e-mail e palavra-passe abaixo.`
        );
        return;
      }
      if (res.error) {
        setErrorMsg(res.error);
        return;
      }
      setErrorMsg(
        'Não foi possível concluir o início de sessão com Google. Tente novamente ou utilize o seu e-mail e palavra-passe institucionais.'
      );
    } catch (err: any) {
      console.warn('Google sign-in tentativa capturada:', err?.message || err);
      setErrorMsg(
        'Não foi possível iniciar sessão com Google neste momento. Utilize o seu e-mail e palavra-passe institucionais.'
      );
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const supabaseOAuthHandledRef = React.useRef(false);
  useEffect(() => {
    if (!isSupabaseConfigured() || supabaseOAuthHandledRef.current) return;
    const isOAuthCallback = (() => {
      try {
        const hasPending = sessionStorage.getItem('sigre_supabase_oauth_pending') === '1';
        const hash = typeof window !== 'undefined' ? window.location.hash || '' : '';
        const search = typeof window !== 'undefined' ? window.location.search || '' : '';
        return hasPending || hash.includes('access_token=') || search.includes('code=');
      } catch {
        return false;
      }
    })();
    if (!isOAuthCallback) return;

    let active = true;
    getActiveSupabaseGoogleUser()
      .then(async (u) => {
        if (!active || !u || !u.email || supabaseOAuthHandledRef.current) return;
        supabaseOAuthHandledRef.current = true;
        try {
          sessionStorage.removeItem('sigre_supabase_oauth_pending');
        } catch {}
        setIsGoogleLoading(true);
        try {
          await completeGoogleLogin(u.email, u.displayName, u.uid, u.photoURL);
        } finally {
          if (active) setIsGoogleLoading(false);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setMode((prevMode) => {
      if (prevMode !== initialMode) {
        setErrorMsg(null);
        setSuccessMsg(null);
        setGoogleNotice(null);
        setIsGoogleLockedEmail(false);
        setGoogleAuthMeta(null);
        if (initialMode === 'register') {
          setRegStep(1);
        }
      }
      return initialMode;
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [initialMode]);

  const switchMode = (newMode: 'login' | 'register') => {
    setMode(newMode);
    onModeChange?.(newMode);
    setErrorMsg(null);
    setSuccessMsg(null);
    setGoogleNotice(null);
    setIsGoogleLockedEmail(false);
    setGoogleAuthMeta(null);
    setForgotPasswordOpen(false);
    setRegistrationSubmitted(false);
    setStepErrors({});
    setFieldErrors({});
    if (newMode === 'register') {
      setRegStep(1);
    }
  };

  const clearStepValidation = (step: number) => {
    setStepErrors((prev) => {
      const next = { ...prev };
      delete next[step];
      return next;
    });
    setFieldErrors({});
    setErrorMsg(null);
  };

  const clearSingleFieldError = (fieldName: string) => {
    setFieldErrors((prev) => {
      if (!prev[fieldName]) return prev;
      const next = { ...prev };
      delete next[fieldName];
      return next;
    });
  };

  const validateRegistrationStep = (step: 1 | 2 | 3): boolean => {
    clearStepValidation(step);

    if (step === 1) {
      if (!institutionalScope) {
        setStepErrors((prev) => ({ ...prev, 1: 'Selecione o âmbito institucional.' }));
        return false;
      }
      if (!hasChosenRole) {
        setStepErrors((prev) => ({ ...prev, 1: 'Selecione a função que desempenha na instituição.' }));
        return false;
      }
      if (institutionalScope === 'administracao' && occupiedDmeCargos[adminRole]?.occupied) {
        setStepErrors((prev) => ({
          ...prev,
          1: `O cargo selecionado já se encontra ocupado (${occupiedDmeCargos[adminRole]?.holderName}). Selecione uma função disponível.`,
        }));
        return false;
      }
      return true;
    }

    if (step === 2) {
      const newFieldErrors: { [key: string]: string } = {};
      if (!regMunicipalityValue) {
        newFieldErrors.municipality = 'Selecione o município.';
        setFieldErrors(newFieldErrors);
        setStepErrors((prev) => ({ ...prev, 2: 'Informe o município ou repartição.' }));
        return false;
      }
      if (institutionalScope === 'escola' && !selectedSchoolId) {
        newFieldErrors.school = 'Selecione a unidade escolar.';
        setFieldErrors(newFieldErrors);
        setStepErrors((prev) => ({ ...prev, 2: 'Selecione a unidade escolar associada à sua conta.' }));
        return false;
      }
      return true;
    }

    if (step === 3) {
      const newFieldErrors: { [key: string]: string } = {};
      const requiredChecks: [string, string, string][] = [
        ['bi', biNumber, 'Informe o número do Bilhete de Identidade.'],
        ['phone', phone, 'Informe o seu telefone.'],
        ['firstName', firstName, 'Informe o seu primeiro nome.'],
        ['lastName', lastName, 'Informe o seu sobrenome.'],
        ['email', email, 'Informe o seu e-mail institucional.'],
        ['password', password, 'Defina uma palavra-passe.'],
      ];

      for (const [key, val, msg] of requiredChecks) {
        if (!val.trim()) {
          newFieldErrors[key] = msg;
          setFieldErrors(newFieldErrors);
          setStepErrors((prev) => ({ ...prev, 3: msg }));
          return false;
        }
      }

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email.trim())) {
        newFieldErrors.email = 'Informe um e-mail válido.';
        setFieldErrors(newFieldErrors);
        setStepErrors((prev) => ({ ...prev, 3: 'Informe um e-mail institucional válido.' }));
        return false;
      }

      if (password.length < 6) {
        newFieldErrors.password = 'A palavra-passe deve ter pelo menos 6 caracteres.';
        setFieldErrors(newFieldErrors);
        setStepErrors((prev) => ({ ...prev, 3: 'A palavra-passe deve ter pelo menos 6 caracteres.' }));
        return false;
      }

      if (!confirmPassword.trim()) {
        newFieldErrors.passwordConfirm = 'Confirme a sua palavra-passe.';
        setFieldErrors(newFieldErrors);
        setStepErrors((prev) => ({ ...prev, 3: 'Confirme a sua palavra-passe.' }));
        return false;
      }

      if (password !== confirmPassword) {
        newFieldErrors.passwordConfirm = 'As palavras-passe não coincidem.';
        setFieldErrors(newFieldErrors);
        setStepErrors((prev) => ({ ...prev, 3: 'As palavras-passe informadas não coincidem.' }));
        return false;
      }

      if (!agreeTerms) {
        newFieldErrors.terms = 'Aceite os termos de uso e a política de privacidade.';
        setFieldErrors(newFieldErrors);
        setStepErrors((prev) => ({ ...prev, 3: 'Aceite os termos de uso e a política de privacidade.' }));
        return false;
      }

      return true;
    }

    return true;
  };

  const handleNextRegStep = () => {
    if (!validateRegistrationStep(regStep)) return;
    if (regStep < 3) {
      setRegStep((prev) => (prev + 1) as 1 | 2 | 3);
      if (window.innerWidth < 1000) {
        const panel = document.getElementById('sigre-register-form-panel');
        panel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  const handlePrevRegStep = () => {
    if (regStep > 1) {
      clearStepValidation(regStep);
      setRegStep((prev) => (prev - 1) as 1 | 2 | 3);
      if (window.innerWidth < 1000) {
        const panel = document.getElementById('sigre-register-form-panel');
        panel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  const handleFillSchoolPreset = (roleId: SchoolStaffRole) => {
    const config = SCHOOL_ROLES_CONFIG.find((c) => c.id === roleId);
    if (!config) return;
    setInstitutionalScope('escola');
    setSchoolRole(roleId);
    setEmail(config.defaultEmail);
    setPassword('');
    setFirstName(config.defaultFirst);
    setLastName(config.defaultLast);
    setSchoolOrUnitName('Unidade Escolar Municipal');
    setAgreeTerms(true);
  };

  const handleFillAdminPreset = (roleId: AdminStaffRole) => {
    const config = ADMIN_ROLES_CONFIG.find((c) => c.id === roleId);
    if (!config) return;
    setInstitutionalScope('administracao');
    setAdminRole(roleId);
    setEmail(config.defaultEmail);
    setPassword('');
    setFirstName(config.defaultFirst);
    setLastName(config.defaultLast);
    setSchoolOrUnitName('Direcção Municipal da Educação de Quêssua');
    setAgreeTerms(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (mode === 'login') {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !password) {
        setErrorMsg('Por favor, informe o seu e-mail e a sua palavra-passe.');
        return;
      }

      setLoading(true);
      onAuthLoadingChange?.(true, 'login');

      try {
        const isMasterAdmin =
          cleanEmail === 'dmedoquessua@gmail.com' || cleanEmail === 'beliziodos20@gmail.com';

        // 1. Check local account AND perform targeted multi-collection Cloud Firestore lookup
        //    (runs independently from bulk syncApplicationsFromServer with a realistic 8s timeout)
        let accountLookup = findRegisteredAccountByEmail(cleanEmail);
        let firestoreUser: UserAccount | null = null;
        let cloudApp: any = null;
        let cloudDirector: any = null;
        let cloudTeacher: any = null;
        let cloudDmeStaff: any = null;
        let cloudTimedOut = false;

        // Kick off background applications sync without blocking targeted login lookup
        syncApplicationsFromServer(true).catch(() => {});

        if (!isMasterAdmin && !accountLookup.wasDeletedByAdmin && !isAccountDeleted(cleanEmail)) {
          try {
            const cloudLookup = await fetchAccountRecordsByEmailFromFirestore(email.trim(), 8000);
            cloudTimedOut = cloudLookup.timedOut;
            firestoreUser = cloudLookup.user;
            cloudApp = cloudLookup.application;
            cloudDirector = cloudLookup.director;
            cloudTeacher = cloudLookup.teacher;
            cloudDmeStaff = cloudLookup.dmeStaff;
            hydrateAccountRecordsFromCloud(cloudLookup);
            accountLookup = findRegisteredAccountByEmail(cleanEmail);
          } catch {}
        }

        if (accountLookup.wasDeletedByAdmin || isAccountDeleted(cleanEmail)) {
          setLoading(false);
          onAuthLoadingChange?.(false);
          setErrorMsg(
            'Esta conta foi apagada pela Administração do Sistema. As suas credenciais foram revogadas e já não têm validade para aceder à plataforma.'
          );
          return;
        }

        if (
          firestoreUser &&
          isAccountDeleted(firestoreUser.id, firestoreUser.email, firestoreUser.biNumber)
        ) {
          firestoreUser = null;
        }

        const hasRegisteredAccount = Boolean(
          isMasterAdmin ||
            accountLookup.exists ||
            firestoreUser ||
            cloudApp ||
            cloudDirector ||
            cloudTeacher ||
            cloudDmeStaff
        );

        if (!hasRegisteredAccount) {
          setLoading(false);
          onAuthLoadingChange?.(false);
          setErrorMsg(
            cloudTimedOut
              ? 'Não foi possível contactar a base de dados de contas a tempo (ligação lenta). Verifique a sua ligação à internet e tente iniciar sessão novamente.'
              : 'Nenhuma conta registada foi localizada para este endereço de e-mail. Crie a sua própria conta antes de iniciar sessão.'
          );
          return;
        }

        // 2. Strict 100% Exact Password Verification across all authoritative cloud & local verifiers
        const remoteVerifiers = [
          firestoreUser?.passwordVerifier,
          cloudApp?.passwordVerifier,
          accountLookup.app?.passwordVerifier,
          accountLookup.registeredUser?.passwordVerifier,
          accountLookup.expectedVerifier,
          cloudDirector?.passwordVerifier,
          cloudTeacher?.passwordVerifier,
          cloudDmeStaff?.passwordVerifier,
        ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);

        const hasAnyStoredVerifier =
          isMasterAdmin || remoteVerifiers.length > 0 || hasRegisteredPassword(cleanEmail);

        if (!hasAnyStoredVerifier) {
          setLoading(false);
          onAuthLoadingChange?.(false);
          setForgotEmail(cleanEmail);
          setForgotBi('');
          setForgotNewPassword(password.length >= 6 ? password : '');
          setForgotError('');
          setForgotSuccess(false);
          setForgotPasswordOpen(true);
          setErrorMsg(
            'A sua conta foi localizada na nuvem, mas ainda não tem palavra-passe definida neste domínio. Confirme o seu número de BI na janela aberta para activar a palavra-passe.'
          );
          return;
        }

        if (!verifyPassword(cleanEmail, password, remoteVerifiers)) {
          setLoading(false);
          onAuthLoadingChange?.(false);
          setErrorMsg(
            'A palavra-passe introduzida está incorrecta para esta conta. Verifique todos os caracteres ou utilize "Esqueceu a palavra-passe?".'
          );
          return;
        }

        // 3. Resolve exact role, scope, and cargo from the authenticated user's record
        //    (NEVER treat DME staff as School Directors or as the Municipal Director!)

        let matchedScope: 'escola' | 'administracao' = 'escola';
        let matchedSchoolRole: SchoolStaffRole | undefined = undefined;
        let matchedAdminRole: AdminStaffRole | undefined = undefined;
        let resolvedRole: 'admin' | 'diretor' | 'professor' = 'diretor';
        let resolvedCargoTitle = '';
        let resolvedPrefix = '';
        let resolvedFirst = firstName.trim() || 'Utilizador';
        let resolvedLast = lastName.trim() || 'Sigre';
        let resolvedSchoolName = 'Unidade Escolar';
        let resolvedSchoolId: string | undefined = undefined;
        let resolvedUserId = 'usr_' + Date.now();

        if (isMasterAdmin) {
          matchedScope = 'administracao';
          matchedAdminRole = cleanEmail === 'beliziodos20@gmail.com' ? 'admin_sistema' : 'diretor_municipal';
          resolvedRole = 'admin';
          resolvedCargoTitle =
            cleanEmail === 'beliziodos20@gmail.com'
              ? 'Administrador de Sistema Sigre (Super Admin)'
              : 'Director Municipal da Educação de Quêssua';
          resolvedPrefix = cleanEmail === 'beliziodos20@gmail.com' ? 'Admin.' : 'Dr.';
          resolvedFirst = cleanEmail === 'beliziodos20@gmail.com' ? 'Belízio' : 'Director Municipal';
          resolvedLast = cleanEmail === 'beliziodos20@gmail.com' ? 'Administrador' : 'da Educação';
          resolvedSchoolName = 'Direcção Municipal da Educação de Quêssua';
          resolvedUserId = cleanEmail === 'beliziodos20@gmail.com' ? 'usr_belizio_admin' : 'usr_dme_quessua';
        } else if (accountLookup.app) {
          const app = accountLookup.app;
          resolvedUserId = app.userId || app.id || resolvedUserId;
          const nameParts = (app.fullName || '').trim().split(' ');
          if (nameParts[0]) resolvedFirst = nameParts[0];
          if (nameParts.length > 1) resolvedLast = nameParts.slice(1).join(' ');

          const isDmeStaff =
            app.scope === 'administracao' || app.type === 'membro_dme' || Boolean(app.adminRole);

          if (isDmeStaff) {
            // Pessoal da Direcção Municipal (Chefe de Repartição, Inspector Escolar, Técnico DME, etc.)
            let detectedAdminRole: AdminStaffRole = app.adminRole || 'chefe_reparticao';
            if (!app.adminRole && app.roleRequested) {
              const reqLow = app.roleRequested.toLowerCase();
              if (reqLow.includes('inspetor') || reqLow.includes('inspector')) {
                detectedAdminRole = 'inspetor_escolar';
              } else if (reqLow.includes('estatística') || reqLow.includes('estatistica') || reqLow.includes('planeamento')) {
                detectedAdminRole = 'tecnico_estatistica';
              } else if (reqLow.includes('recursos humanos') || reqLow.includes('secretaria')) {
                detectedAdminRole = 'tecnico_recursos_humanos';
              } else {
                detectedAdminRole = 'chefe_reparticao';
              }
            }
            const dmeCfg = ADMIN_ROLES_CONFIG.find((c) => c.id === detectedAdminRole) || ADMIN_ROLES_CONFIG[0];
            matchedScope = 'administracao';
            matchedAdminRole = detectedAdminRole;
            matchedSchoolRole = undefined;
            resolvedRole = 'admin';
            resolvedCargoTitle = app.roleRequested || dmeCfg.label;
            resolvedPrefix = dmeCfg.prefix;
            resolvedSchoolName = 'Direcção Municipal da Educação de Quêssua';
            resolvedSchoolId = undefined;
          } else {
            // Pessoal de Unidade Escolar (Director de Escola, Subdirector, Professor, Secretário Escolar)
            const isProf = app.type === 'professor' || app.schoolRole === 'professor';
            const detectedSchoolRole: SchoolStaffRole =
              app.schoolRole || (isProf ? 'professor' : 'diretor_geral');
            const schCfg = SCHOOL_ROLES_CONFIG.find((c) => c.id === detectedSchoolRole) || SCHOOL_ROLES_CONFIG[0];
            matchedScope = 'escola';
            matchedSchoolRole = detectedSchoolRole;
            matchedAdminRole = undefined;
            resolvedRole = isProf ? 'professor' : 'diretor';
            resolvedCargoTitle = app.roleRequested || schCfg.label;
            resolvedPrefix = schCfg.prefix;
            resolvedSchoolName = app.schoolName || '';
            resolvedSchoolId = app.schoolId;
          }
        } else if (accountLookup.dmeStaff) {
          const staff = accountLookup.dmeStaff;
          const staffRole: AdminStaffRole = staff.role || 'chefe_reparticao';
          const dmeCfg = ADMIN_ROLES_CONFIG.find((c) => c.id === staffRole) || ADMIN_ROLES_CONFIG[0];
          const nameParts = (staff.name || '').trim().split(' ');
          if (nameParts[0]) resolvedFirst = nameParts[0];
          if (nameParts.length > 1) resolvedLast = nameParts.slice(1).join(' ');
          matchedScope = 'administracao';
          matchedAdminRole = staffRole;
          matchedSchoolRole = undefined;
          resolvedRole = 'admin';
          resolvedCargoTitle = staff.cargoTitle || dmeCfg.label;
          resolvedPrefix = dmeCfg.prefix;
          resolvedSchoolName = staff.department || 'Direcção Municipal da Educação de Quêssua';
          resolvedUserId = staff.id || resolvedUserId;
        } else if (firestoreUser) {
          const inferredSchoolRole = inferSchoolRoleFromRecord(firestoreUser);
          const isSchoolLeadership =
            inferredSchoolRole === 'diretor_geral' ||
            inferredSchoolRole === 'subdiretor_pedagogico' ||
            inferredSchoolRole === 'subdiretor_administrativo' ||
            inferredSchoolRole === 'secretario_escolar' ||
            inferredSchoolRole === 'coordenador_pedagogico';
          const schCfg = inferredSchoolRole ? SCHOOL_ROLES_CONFIG.find((c) => c.id === inferredSchoolRole) : undefined;
          resolvedUserId = firestoreUser.id || resolvedUserId;
          resolvedFirst = firestoreUser.firstName || resolvedFirst;
          resolvedLast = firestoreUser.lastName || resolvedLast;
          matchedScope = firestoreUser.scope || (firestoreUser.role === 'admin' ? 'administracao' : 'escola');
          matchedSchoolRole = inferredSchoolRole || firestoreUser.schoolRole;
          matchedAdminRole = firestoreUser.adminRole || firestoreUser.adminStaffRole;
          resolvedRole =
            firestoreUser.role === 'admin'
              ? 'admin'
              : isSchoolLeadership
              ? 'diretor'
              : firestoreUser.role === 'professor'
              ? 'professor'
              : 'diretor';
          resolvedCargoTitle = firestoreUser.cargoTitle || (firestoreUser as any).roleTitle || schCfg?.label || 'Utilizador Institucional';
          resolvedPrefix = firestoreUser.titlePrefix || schCfg?.prefix || '';
          resolvedSchoolName = firestoreUser.schoolName || '';
          resolvedSchoolId = firestoreUser.schoolId;
        } else if (accountLookup.teacher) {
          const t = accountLookup.teacher;
          const inferredRole = inferSchoolRoleFromRecord(t) || 'professor';
          const schCfg = SCHOOL_ROLES_CONFIG.find((c) => c.id === inferredRole);
          const nameParts = (t.name || '').trim().split(' ');
          if (nameParts[0]) resolvedFirst = nameParts[0];
          if (nameParts.length > 1) resolvedLast = nameParts.slice(1).join(' ');
          matchedScope = 'escola';
          matchedSchoolRole = inferredRole;
          matchedAdminRole = undefined;
          resolvedRole = inferredRole === 'professor' ? 'professor' : 'diretor';
          resolvedCargoTitle = schCfg?.label || 'Professor(a) / Docente';
          resolvedPrefix = schCfg?.prefix || 'Prof.';
          resolvedSchoolName = t.schoolName || (t as any).nomeEscola || '';
          resolvedSchoolId = (t as any).schoolId;
          resolvedUserId = t.id || resolvedUserId;
        } else if (accountLookup.director) {
          const d = accountLookup.director;
          const nameParts = (d.name || d.nomeCompleto || '').trim().split(' ');
          if (nameParts[0]) resolvedFirst = nameParts[0];
          if (nameParts.length > 1) resolvedLast = nameParts.slice(1).join(' ');
          matchedScope = 'escola';
          matchedSchoolRole = 'diretor_geral';
          matchedAdminRole = undefined;
          resolvedRole = 'diretor';
          resolvedCargoTitle = 'Director(a) Geral';
          resolvedPrefix = 'Director Geral';
          resolvedSchoolName = d.schoolName || d.nomeEscola || '';
          resolvedSchoolId = (d as any).schoolId;
          resolvedUserId = d.id || resolvedUserId;
        }

        if (matchedScope === 'escola') {
          const matchedCanonical = resolveCanonicalSchool(registeredSchools, {
            schoolId: resolvedSchoolId,
            schoolName: resolvedSchoolName,
          });
          if (matchedCanonical) {
            resolvedSchoolName = matchedCanonical.name;
            resolvedSchoolId = matchedCanonical.id;
          } else if (!resolvedSchoolName || resolvedSchoolName === 'Unidade Escolar') {
            resolvedSchoolName = registeredSchools[0]?.name || 'Unidade Escolar';
            resolvedSchoolId = registeredSchools[0]?.id;
          }
        }

        const loggedUser: UserAccount = {
          id: resolvedUserId,
          firstName: resolvedFirst,
          lastName: resolvedLast,
          email: cleanEmail,
          role: resolvedRole,
          scope: matchedScope,
          schoolRole: matchedScope === 'escola' ? matchedSchoolRole : undefined,
          adminRole: matchedScope === 'administracao' ? matchedAdminRole : undefined,
          cargoTitle: resolvedCargoTitle,
          schoolName: resolvedSchoolName,
          schoolId: matchedScope === 'escola' ? resolvedSchoolId : undefined,
          municipalityOrDepartment: selectedMunicipality || 'Quêssua (Malanje)',
          titlePrefix: resolvedPrefix,
          greeting: `Olá ${resolvedPrefix ? resolvedPrefix + ' ' : ''}${resolvedFirst}`,
          rememberMe,
        };

        const approvalCheck = checkUserApprovalStatus(
          loggedUser.id,
          cleanEmail,
          accountLookup.app?.biNumber || firestoreUser?.biNumber
        );
        if (approvalCheck.app) {
          const app = approvalCheck.app;
          if (app.biNumber) loggedUser.biNumber = app.biNumber;
          if (app.phone) loggedUser.phone = app.phone;
          if (app.subject) loggedUser.subject = app.subject;
          if (app.gradeClass) loggedUser.gradeClass = app.gradeClass;
          if (app.nivelAcademico) loggedUser.nivelAcademico = app.nivelAcademico;
          if (typeof app.anosServico === 'number') loggedUser.anosServico = app.anosServico;
          if (app.regimeTrabalho) loggedUser.regimeTrabalho = app.regimeTrabalho;
          if (app.approvedAt) loggedUser.approvedAt = app.approvedAt;
          if (app.approvedBy) loggedUser.approvedBy = app.approvedBy;
          loggedUser.approverTargetRole = 'admin';
          loggedUser.approverTargetEmail = OFFICIAL_DME_ADMIN_EMAIL;
          loggedUser.approverTargetSchoolName = app.schoolName;
        }

        // Apply any user-saved profile/settings updates from Firestore or local profile storage
        if (firestoreUser) {
          if (firestoreUser.firstName) loggedUser.firstName = firestoreUser.firstName;
          if (firestoreUser.lastName !== undefined) loggedUser.lastName = firestoreUser.lastName;
          if (firestoreUser.phone) loggedUser.phone = firestoreUser.phone;
          if (firestoreUser.biNumber) loggedUser.biNumber = firestoreUser.biNumber;
          if (firestoreUser.numeroMecanograficoOuNif) {
            loggedUser.numeroMecanograficoOuNif = firestoreUser.numeroMecanograficoOuNif;
          }
          if (firestoreUser.cargoTitle) loggedUser.cargoTitle = firestoreUser.cargoTitle;
          if (firestoreUser.schoolName) loggedUser.schoolName = firestoreUser.schoolName;
          if (firestoreUser.avatar) loggedUser.avatar = firestoreUser.avatar;
        }
        try {
          const rawExtra = localStorage.getItem(`ucore_profile_extra_${cleanEmail}`);
          if (rawExtra) {
            const extra = JSON.parse(rawExtra);
            if (extra.name && typeof extra.name === 'string') {
              const parts = extra.name.trim().split(/\s+/).filter(Boolean);
              if (parts[0]) loggedUser.firstName = parts[0];
              loggedUser.lastName = parts.slice(1).join(' ');
            }
            if (extra.phone) loggedUser.phone = extra.phone;
            if (extra.biNumber) loggedUser.biNumber = extra.biNumber;
            if (extra.agentNumber) loggedUser.numeroMecanograficoOuNif = extra.agentNumber;
            if (extra.roleTitle) loggedUser.cargoTitle = extra.roleTitle;
            if (extra.schoolName) loggedUser.schoolName = extra.schoolName;
            if (extra.avatar) loggedUser.avatar = extra.avatar;
          }
        } catch {}

        loggedUser.greeting = `Olá ${loggedUser.titlePrefix ? loggedUser.titlePrefix + ' ' : ''}${loggedUser.firstName}`;

        const isRejectedOrInvalidated =
          !isMasterAdmin &&
          (approvalCheck.status === 'rejeitado' ||
            (firestoreUser?.status === 'rejeitado' && approvalCheck.status !== 'ativo') ||
            (accountLookup.registeredUser?.status === 'rejeitado' && approvalCheck.status !== 'ativo'));

        if (isRejectedOrInvalidated) {
          const reason =
            approvalCheck.app?.rejectionReason ||
            firestoreUser?.rejectionReason ||
            accountLookup.registeredUser?.rejectionReason ||
            'Homologação invalidada pela Administração Municipal.';
          setErrorMsg(
            `A sua homologação encontra-se invalidada / recusada pela Administração (${reason}). A sua conta está INATIVA mesmo com as suas credenciais — aguarde nova validação pela Administração para recuperar o acesso.`
          );
          setLoading(false);
          onAuthLoadingChange?.(false);
          return;
        } else if (approvalCheck.status === 'pendente' && !isMasterAdmin) {
          loggedUser.status = 'pendente';
          loggedUser.approverTargetRole = 'admin';
          loggedUser.approverTargetEmail = OFFICIAL_DME_ADMIN_EMAIL;
          setSuccessMsg(
            `A sua candidatura como ${loggedUser.cargoTitle} encontra-se em análise na conta central da Direção Municipal da Educação (${OFFICIAL_DME_ADMIN_EMAIL}). Redirecionando para o acompanhamento...`
          );
        } else {
          loggedUser.status = 'ativo';
          loggedUser.rejectionReason = '';
          const verifiedHash =
            remoteVerifiers[0] || encodePasswordVerifier(cleanEmail, password);
          loggedUser.passwordVerifier = verifiedHash;
          if (
            !isMasterAdmin &&
            (!firestoreUser ||
              !firestoreUser.passwordVerifier ||
              firestoreUser.status === 'pendente' ||
              firestoreUser.status === 'rejeitado')
          ) {
            saveUserToFirestore(loggedUser).catch(() => {});
          }
        }

        // Prefer latest cargo reassignment from registeredUser or firestoreUser if newer than app
        const regCandidate = accountLookup.registeredUser;
        const latestCargoCandidate =
          !isMasterAdmin
            ? [regCandidate, firestoreUser]
                .filter((c): c is UserAccount => Boolean(c && c._cargoUpdatedAt))
                .sort((a, b) => (b._cargoUpdatedAt || 0) - (a._cargoUpdatedAt || 0))[0]
            : null;
        if (
          latestCargoCandidate &&
          (latestCargoCandidate._cargoUpdatedAt || 0) >= (accountLookup.app?._updatedAt || 0)
        ) {
          loggedUser.role = latestCargoCandidate.role;
          loggedUser.scope = latestCargoCandidate.scope;
          loggedUser.adminRole = latestCargoCandidate.adminRole || latestCargoCandidate.adminStaffRole;
          loggedUser.adminStaffRole = latestCargoCandidate.adminStaffRole || latestCargoCandidate.adminRole;
          loggedUser.schoolRole = latestCargoCandidate.schoolRole;
          loggedUser.cargoTitle = latestCargoCandidate.cargoTitle;
          loggedUser.schoolName = latestCargoCandidate.schoolName || loggedUser.schoolName;
          loggedUser.schoolId = latestCargoCandidate.schoolId;
          loggedUser.titlePrefix = latestCargoCandidate.titlePrefix || loggedUser.titlePrefix;
          loggedUser._cargoUpdatedAt = latestCargoCandidate._cargoUpdatedAt;
        }

        const finalizedLoggedUser = normalizeUserCargoFields(loggedUser);

        setLoading(false);
        onAuthLoadingChange?.(false);
        onLoginSuccess(finalizedLoggedUser);
      } catch (err) {
        console.error('Erro ao autenticar:', err);
        setLoading(false);
        onAuthLoadingChange?.(false);
        setErrorMsg('Erro ao verificar as credenciais na base de dados. Tente novamente.');
      }
    } else {
      // Register validation (3-step wizard)
      if (!validateRegistrationStep(3)) {
        return;
      }

      setLoading(true);
      setErrorMsg(null);
      setStepErrors({});

      try {
        // Trigger background cloud sync without blocking the user interface
        syncApplicationsFromServer().catch(() => {});

        // 1. Block duplicate registration of an existing email or BI — except when requesting a verified link to an unlinked teacher dossier
        const dupCheck = checkDuplicateRegistration(email.trim(), biNumber.trim());
        const isTeacherLinkFlow = Boolean(
          dupCheck.canLinkExistingTeacher &&
            dupCheck.matchedTeacher &&
            institutionalScope === 'escola' &&
            schoolRole === 'professor'
        );
        const approvedLinkTarget = isTeacherLinkFlow && requestTeacherLink ? dupCheck.matchedTeacher : null;

        if (dupCheck.duplicate && !approvedLinkTarget) {
          setLoading(false);
          onAuthLoadingChange?.(false);
          if (isTeacherLinkFlow && dupCheck.matchedTeacher) {
            setLinkableTeacher(dupCheck.matchedTeacher);
            const promptMsg = `Encontrámos a ficha docente de ${dupCheck.matchedTeacher.name} (${dupCheck.matchedTeacher.schoolName || 'Escola'}). Volte ao passo anterior e confirme "Sim, é a minha ficha — vincular conta" para enviar o pedido sem duplicação.`;
            setErrorMsg(promptMsg);
            setStepErrors((prev) => ({ ...prev, 2: promptMsg, 3: promptMsg }));
            return;
          }
          const msg = dupCheck.reason || 'Este e-mail ou BI já pertence a outro utilizador registado.';
          setErrorMsg(msg);
          setStepErrors((prev) => ({ ...prev, 3: msg }));
          return;
        }

        // 2. If registering in Administração (DME), strictly block registering an already occupied cargo
        if (institutionalScope === 'administracao') {
          const freshOccupied = getOccupiedDmeCargos();
          const chosenDmeConfig = ADMIN_ROLES_CONFIG.find((c) => c.id === adminRole) || ADMIN_ROLES_CONFIG[0];
          if (freshOccupied[adminRole]?.occupied) {
            setLoading(false);
            onAuthLoadingChange?.(false);
            const occMsg = `O cargo de "${chosenDmeConfig.label}" na Direcção Municipal da Educação já se encontra ocupado (${freshOccupied[adminRole].holderName}). Através da existência da conta oficial da DME, não é permitido cadastrar outro utilizador com o mesmo cargo.`;
            setErrorMsg(occMsg);
            setStepErrors((prev) => ({ ...prev, 3: occMsg }));
            return;
          }
        }

        const userFirst = firstName.trim();

        const chosenConfig = institutionalScope === 'escola'
          ? (SCHOOL_ROLES_CONFIG.find(c => c.id === schoolRole) || SCHOOL_ROLES_CONFIG[0])
          : (ADMIN_ROLES_CONFIG.find(c => c.id === adminRole) || ADMIN_ROLES_CONFIG[0]);

        const prefix = chosenConfig.prefix;
        const baseRole = chosenConfig.baseRole;
        const cargoTitle = chosenConfig.label;
        const matchedSchool = registeredSchools.length > 0
          ? (registeredSchools.find((s) => s.id === selectedSchoolId) || registeredSchools[0])
          : null;
        const resolvedSchoolName = institutionalScope === 'escola'
          ? (approvedLinkTarget?.schoolName || matchedSchool?.name || schoolOrUnitName || 'Escola Primária n.º 12 do Quêssua')
          : 'Direcção Municipal da Educação de Quêssua';
        const resolvedSchoolId = institutionalScope === 'escola'
          ? (approvedLinkTarget?.schoolId || matchedSchool?.id || selectedSchoolId || 'SIGE-102012')
          : undefined;

        const isPending = true;

        const appType = institutionalScope === 'administracao'
          ? 'membro_dme'
          : schoolRole === 'diretor_geral'
          ? 'diretor'
          : schoolRole === 'professor'
          ? 'professor'
          : 'funcionario';

        const newUserId = googleAuthMeta?.uid || 'usr_' + Date.now();

        // Save exact password and generate deterministic verifier token
        const pwdRes = updatePassword(email.trim(), password);
        const passwordVerifier = pwdRes.verifier || encodePasswordVerifier(email.trim(), password);

        // All homologations (every role & school) now route centrally to the Municipal Admin account (dmedoquessua@gmail.com)
        const targetApproverRole: 'admin' | 'diretor' = 'admin';
        const targetDirectorName = `Director Municipal da Educação (${OFFICIAL_DME_ADMIN_EMAIL})`;
        const targetDirectorEmail = OFFICIAL_DME_ADMIN_EMAIL;

        const normalizedRegEmail = email.trim().toLowerCase();
        const newUser: UserAccount = {
          id: newUserId,
          firstName: userFirst,
          lastName: lastName.trim() || 'Sigre',
          email: normalizedRegEmail,
          role: baseRole,
          scope: institutionalScope,
          schoolRole: institutionalScope === 'escola' ? schoolRole : undefined,
          adminRole: institutionalScope === 'administracao' ? adminRole : undefined,
          cargoTitle: cargoTitle,
          schoolName: resolvedSchoolName,
          schoolId: resolvedSchoolId,
          municipalityOrDepartment: selectedMunicipality,
          titlePrefix: prefix,
          greeting: `Olá ${prefix} ${userFirst}`,
          avatar: googleAuthMeta?.photoURL || undefined,
          rememberMe: true,
          status: 'pendente',
          biNumber: biNumber.trim(),
          phone: phone.trim() || '',
          subject: institutionalScope === 'escola' && schoolRole === 'professor' ? selectedSubject : undefined,
          gradeClass: undefined,
          isPreRegistered: institutionalScope === 'escola' ? Boolean(preRegResult?.found) : false,
          submittedAt: new Date().toLocaleString('pt-AO'),
          approverTargetRole: targetApproverRole,
          approverTargetSchoolName: resolvedSchoolName,
          approverTargetEmail: targetDirectorEmail,
          passwordVerifier,
        };

        // Persist locally immediately and await Cloud Firestore write (max 6s) so new accounts
        // are always saved reliably in Firestore even if the user closes the tab right after registering.
        const cloudPersistTasks: Promise<unknown>[] = [saveUserToFirestore(newUser).catch(() => {})];
        if (isPending) {
          const appId = `app-${appType}-${Date.now()}`;
          const appPayload = {
            id: appId,
            userId: newUserId,
            type: appType as 'diretor' | 'professor' | 'funcionario' | 'membro_dme',
            scope: institutionalScope,
            schoolRole: institutionalScope === 'escola' ? schoolRole : undefined,
            adminRole: institutionalScope === 'administracao' ? adminRole : undefined,
            roleRequested: cargoTitle,
            fullName: `${userFirst} ${lastName.trim() || 'Sigre'}`.trim(),
            email: normalizedRegEmail,
            phone: phone.trim() || '',
            biNumber: biNumber.trim(),
            schoolName: resolvedSchoolName,
            schoolId: resolvedSchoolId,
            municipality: selectedMunicipality,
            targetApproverRole,
            targetApproverEmail: targetDirectorEmail,
            approverDirectorName: targetDirectorName,
            subject: institutionalScope === 'escola' && schoolRole === 'professor' ? selectedSubject : undefined,
            gradeClass: undefined,
            status: 'pendente' as const,
            isPreRegistered: institutionalScope === 'escola' ? Boolean(preRegResult?.found || approvedLinkTarget) : false,
            preRegisteredDetails:
              institutionalScope === 'escola'
                ? (approvedLinkTarget
                    ? `Pedido de vínculo à ficha docente existente (${approvedLinkTarget.name} • ${approvedLinkTarget.schoolName || resolvedSchoolName})`
                    : preRegResult?.details)
                : undefined,
            linkedTeacherId: approvedLinkTarget?.id,
            isLinkRequest: Boolean(approvedLinkTarget),
            numeroAgente: approvedLinkTarget?.numeroAgente,
            createdAt: new Date().toLocaleString('pt-AO'),
            passwordVerifier,
            notes:
              institutionalScope === 'administracao'
                ? `Inscrição para o cargo de ${cargoTitle} no quadro da Direcção Municipal da Educação de Quêssua. Enviada ao Administrador Central (${OFFICIAL_DME_ADMIN_EMAIL}) para homologação.`
                : approvedLinkTarget
                ? `Pedido de vínculo de conta à ficha docente existente de "${approvedLinkTarget.name}" (${approvedLinkTarget.schoolName || resolvedSchoolName}). Ao homologar, os dados oficiais já registados serão mantidos sem duplicação.`
                : preRegResult?.found
                ? `Registo pré-existente localizado para "${resolvedSchoolName}". Enviado directamente à conta central da Direcção Municipal da Educação (${OFFICIAL_DME_ADMIN_EMAIL}) para homologação.`
                : `Inscrição de ${cargoTitle} (${resolvedSchoolName}) enviada directamente à conta central da Direcção Municipal da Educação (${OFFICIAL_DME_ADMIN_EMAIL}) para homologação.`,
          };
          savePendingApplication(appPayload);
          cloudPersistTasks.push(savePendingApplicationAsync(appPayload, newUser).catch(() => {}));
        }
        await Promise.race([
          Promise.allSettled(cloudPersistTasks),
          new Promise<void>((resolve) => setTimeout(resolve, 6000)),
        ]);

        setSubmittedUserAccount(newUser);
        setRegistrationSubmitted(true);
        setSuccessMsg(null);
        onAuthLoadingChange?.(false);
      } catch (err) {
        console.error('Erro ao registar utilizador:', err);
        const failMsg = 'Ocorreu um problema ao submeter a inscrição na base de dados central. Por favor, tente novamente.';
        setErrorMsg(failMsg);
        setStepErrors((prev) => ({ ...prev, 3: failMsg }));
        onAuthLoadingChange?.(false);
      } finally {
        setLoading(false);
      }
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError(null);
    const cleanEmail = forgotEmail.trim().toLowerCase();
    const inputBi = normalizeBi(forgotBi);

    if (!cleanEmail || !cleanEmail.includes('@')) {
      setForgotError('Informe um endereço de e-mail válido.');
      return;
    }
    if (cleanEmail === OFFICIAL_DME_ADMIN_EMAIL || cleanEmail === 'beliziodos20@gmail.com') {
      setForgotError(
        'Por segurança, a palavra-passe da conta titular da Direcção Municipal só pode ser alterada dentro do painel autenticado.'
      );
      return;
    }
    if (!inputBi || inputBi.length < 5) {
      setForgotError('Informe o número do Bilhete de Identidade (BI) associado à sua conta.');
      return;
    }
    if (!forgotNewPassword || forgotNewPassword.length < 6) {
      setForgotError('A nova palavra-passe deve ter no mínimo 6 caracteres.');
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
      setForgotError('As palavras-passe introduzidas não coincidem.');
      return;
    }

    setForgotLoading(true);
    try {
      const cloudLookup = await fetchAccountRecordsByEmailFromFirestore(cleanEmail, 8000);
      hydrateAccountRecordsFromCloud(cloudLookup);
      const localLookup = findRegisteredAccountByEmail(cleanEmail);

      if (localLookup.wasDeletedByAdmin || isAccountDeleted(cleanEmail)) {
        setForgotError('Esta conta foi removida pela Administração e não pode ser recuperada.');
        return;
      }

      const candidateRecords = [
        cloudLookup.user,
        cloudLookup.application,
        localLookup.app,
        localLookup.registeredUser,
        cloudLookup.director,
        cloudLookup.teacher,
        cloudLookup.dmeStaff,
        localLookup.director,
        localLookup.teacher,
        localLookup.dmeStaff,
      ].filter(Boolean);

      if (candidateRecords.length === 0) {
        setForgotError(
          cloudLookup.timedOut
            ? 'Ligação lenta ao servidor de contas. Tente novamente dentro de instantes.'
            : 'Nenhuma conta foi encontrada para este endereço de e-mail.'
        );
        return;
      }

      const knownBis = candidateRecords
        .map((r: any) =>
          normalizeBi(
            r?.biNumber || r?.biNif || r?.bi || r?.registrationData?.biNif || r?.registrationData?.bi
          )
        )
        .filter((b) => b.length >= 5);

      if (knownBis.length === 0) {
        setForgotError(
          'Esta conta não possui número de BI registado na ficha para redefinição automática. Inicie sessão com Google ou solicite apoio à Direcção Municipal (DME).'
        );
        return;
      }

      if (!knownBis.includes(inputBi)) {
        setForgotError(
          'O número do BI informado não corresponde ao registo oficial desta conta. Verifique os caracteres e tente novamente.'
        );
        return;
      }

      // BI verified against authoritative cloud record — update password locally AND in Cloud Firestore
      const pwdRes = updatePassword(cleanEmail, forgotNewPassword);
      const newVerifier = pwdRes.verifier || encodePasswordVerifier(cleanEmail, forgotNewPassword);

      const syncTasks: Promise<unknown>[] = [];
      const baseUser = cloudLookup.user || localLookup.registeredUser;
      if (baseUser) {
        syncTasks.push(
          saveUserToFirestore({
            ...baseUser,
            email: cleanEmail,
            passwordVerifier: newVerifier,
          }).catch(() => {})
        );
      } else {
        const refApp = cloudLookup.application || localLookup.app;
        const nameStr =
          refApp?.fullName ||
          cloudLookup.director?.name ||
          cloudLookup.teacher?.name ||
          cloudLookup.dmeStaff?.name ||
          'Utilizador SIGRE';
        const parts = String(nameStr).trim().split(/\s+/).filter(Boolean);
        const isDme =
          refApp?.scope === 'administracao' ||
          refApp?.type === 'membro_dme' ||
          Boolean(cloudLookup.dmeStaff || localLookup.dmeStaff);
        const isProf =
          refApp?.type === 'professor' ||
          refApp?.schoolRole === 'professor' ||
          Boolean(cloudLookup.teacher || localLookup.teacher);
        syncTasks.push(
          saveUserToFirestore({
            id: refApp?.userId || refApp?.id || `usr_${Date.now()}`,
            firstName: parts[0] || 'Utilizador',
            lastName: parts.slice(1).join(' ') || 'Sigre',
            email: cleanEmail,
            role: isDme ? 'admin' : isProf ? 'professor' : 'diretor',
            scope: isDme ? 'administracao' : 'escola',
            schoolRole: isDme ? undefined : refApp?.schoolRole || (isProf ? 'professor' : 'diretor_geral'),
            adminRole: isDme ? refApp?.adminRole : undefined,
            schoolName: refApp?.schoolName || cloudLookup.director?.schoolName || cloudLookup.teacher?.schoolName || '',
            schoolId: refApp?.schoolId,
            biNumber: inputBi,
            status:
              refApp?.status === 'aprovado' || (refApp as any)?.status === 'homologado'
                ? 'ativo'
                : refApp?.status === 'rejeitado'
                ? 'rejeitado'
                : 'pendente',
            passwordVerifier: newVerifier,
          }).catch(() => {})
        );
      }

      const targetApp = cloudLookup.application || localLookup.app;
      if (targetApp) {
        syncTasks.push(
          saveApplicationToFirestore({
            ...targetApp,
            email: cleanEmail,
            passwordVerifier: newVerifier,
          }).catch(() => {})
        );
      }

      await Promise.race([
        Promise.allSettled(syncTasks),
        new Promise<void>((resolve) => setTimeout(resolve, 6000)),
      ]);

      setEmail(cleanEmail);
      setPassword(forgotNewPassword);
      setForgotSuccess(true);
      setTimeout(() => {
        setForgotSuccess(false);
        setForgotPasswordOpen(false);
        setForgotBi('');
        setForgotNewPassword('');
        setForgotConfirmPassword('');
        setErrorMsg(null);
        setSuccessMsg('Palavra-passe redefinida com sucesso! Já pode clicar em "Entrar no sistema".');
      }, 1800);
    } catch {
      setForgotError('Não foi possível concluir a redefinição agora. Tente novamente.');
    } finally {
      setForgotLoading(false);
    }
  };

  return (
    <div 
      id="auth-full-page" 
      className="min-h-screen w-full bg-[#F2F2F7] text-[#232529] flex flex-col justify-between selection:bg-[#f75142] selection:text-white font-sans"
    >
      <style>{`
        .sigre-register-scope {
          --coral: #f75142;
          --coral-dark: #f75142;
          --navy: #232529;
          --navy-soft: #383B42;
          --ink: #232529;
          --muted: #6E6E73;
          --line: #E8E8ED;
          --line-dark: #E8E8ED;
          --surface: #FFFFFF;
          --soft: #FBFBFD;
          --soft-blue: #F2F2F7;
          --success: #232529;
          --warning: #383B42;
          --danger: #f75142;
          --shadow: 0 20px 50px rgba(35, 37, 41, 0.08);
          --radius: 28px;
          width: min(100% - 40px, 1240px);
          margin: 32px auto 64px;
          color: var(--ink);
          line-height: 1.4;
        }
        .sigre-register-scope .register-shell {
          display: grid;
          grid-template-columns: minmax(320px, 0.8fr) minmax(0, 1.2fr);
          overflow: hidden;
          border: 1px solid var(--line);
          border-radius: var(--radius);
          background: var(--surface);
          box-shadow: var(--shadow);
        }
        .sigre-register-scope .visual-panel {
          position: relative;
          min-height: 770px;
          overflow: hidden;
          background: var(--navy);
        }
        .sigre-register-scope .visual-image {
          width: 100%;
          height: 100%;
          display: block;
          object-fit: cover;
          object-position: center;
          filter: saturate(0.82);
        }
        .sigre-register-scope .visual-cover {
          position: absolute;
          inset: 0;
          background: rgba(35, 37, 41, 0.62);
        }
        .sigre-register-scope .visual-copy {
          position: absolute;
          right: 42px;
          bottom: 42px;
          left: 42px;
          z-index: 1;
          max-width: 360px;
          color: #FFFFFF;
        }
        .sigre-register-scope .visual-label {
          display: inline-flex;
          margin-bottom: 16px;
          color: #F2F2F7;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.14em;
        }
        .sigre-register-scope .visual-copy h2 {
          margin: 0;
          font-size: clamp(28px, 3vw, 42px);
          font-weight: 700;
          line-height: 1.08;
          letter-spacing: 0;
        }
        .sigre-register-scope .visual-copy h2 span {
          color: #f75142;
        }
        .sigre-register-scope .visual-copy p {
          max-width: 300px;
          margin: 17px 0 0;
          color: #F2F2F7;
          font-size: 14px;
        }
        .sigre-register-scope .form-panel {
          min-width: 0;
          padding: 42px clamp(26px, 4vw, 58px) 30px;
          background: #ffffff;
        }
        .sigre-register-scope .form-header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 24px;
        }
        .sigre-register-scope .eyebrow {
          display: block;
          margin-bottom: 9px;
          color: var(--coral-dark);
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.13em;
        }
        .sigre-register-scope .form-header h1 {
          margin: 0;
          color: var(--navy);
          font-size: clamp(28px, 3vw, 36px);
          font-weight: 700;
          line-height: 1.08;
          letter-spacing: 0;
        }
        .sigre-register-scope .form-subtitle {
          max-width: 410px;
          margin: 10px 0 0;
          color: var(--muted);
          font-size: 14px;
        }
        .sigre-register-scope .step-count {
          flex: 0 0 auto;
          padding-top: 7px;
          color: var(--muted);
          font-size: 12px;
          white-space: nowrap;
        }
        .sigre-register-scope .step-count strong {
          color: var(--navy);
          font-weight: 700;
        }
        .sigre-register-scope .progress {
          margin: 31px 0 38px;
        }
        .sigre-register-scope .progress-list {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 12px;
          padding: 0;
          margin: 0;
          list-style: none;
        }
        .sigre-register-scope .progress-step {
          position: relative;
          display: flex;
          align-items: center;
          gap: 9px;
          min-width: 0;
          padding-bottom: 14px;
          color: var(--muted);
        }
        .sigre-register-scope .progress-step::after {
          position: absolute;
          right: 0;
          bottom: 0;
          left: 0;
          height: 3px;
          border-radius: 20px;
          background: var(--line);
          content: "";
        }
        .sigre-register-scope .progress-step.is-active,
        .sigre-register-scope .progress-step.is-complete {
          color: var(--navy);
        }
        .sigre-register-scope .progress-step.is-active::after,
        .sigre-register-scope .progress-step.is-complete::after {
          background: var(--coral);
        }
        .sigre-register-scope .progress-dot {
          width: 27px;
          height: 27px;
          display: grid;
          place-items: center;
          flex: 0 0 auto;
          border: 1px solid var(--line-dark);
          border-radius: 50%;
          background: #ffffff;
          color: var(--muted);
          font-size: 12px;
          font-weight: 700;
        }
        .sigre-register-scope .progress-step.is-active .progress-dot,
        .sigre-register-scope .progress-step.is-complete .progress-dot {
          border-color: var(--coral);
          background: var(--coral);
          color: #ffffff;
        }
        .sigre-register-scope .progress-copy {
          min-width: 0;
        }
        .sigre-register-scope .progress-copy strong,
        .sigre-register-scope .progress-copy small {
          display: block;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .sigre-register-scope .progress-copy strong {
          font-size: 12px;
          font-weight: 700;
        }
        .sigre-register-scope .progress-copy small {
          margin-top: 1px;
          font-size: 11px;
        }
        .sigre-register-scope .step-heading {
          display: flex;
          align-items: flex-start;
          gap: 13px;
          margin-bottom: 25px;
        }
        .sigre-register-scope .step-number {
          width: 32px;
          height: 32px;
          display: grid;
          place-items: center;
          flex: 0 0 auto;
          border-radius: 9999px;
          background: rgba(247, 81, 66, 0.1);
          color: var(--coral-dark);
          font-size: 12px;
          font-weight: 700;
        }
        .sigre-register-scope .step-heading h2 {
          margin: 0;
          color: var(--navy);
          font-size: 20px;
          font-weight: 700;
          line-height: 1.2;
        }
        .sigre-register-scope .step-heading p {
          margin: 5px 0 0;
          color: var(--muted);
          font-size: 13px;
        }
        .sigre-register-scope .field-group {
          min-width: 0;
          padding: 0;
          margin: 0;
          border: 0;
        }
        .sigre-register-scope .field-group + .field-group {
          padding-top: 28px;
          margin-top: 29px;
          border-top: 1px solid var(--line);
        }
        .sigre-register-scope .field-group legend {
          display: block;
          padding: 0;
          margin-bottom: 12px;
          color: var(--navy);
          font-size: 14px;
          font-weight: 700;
        }
        .sigre-register-scope .choice-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
        }
        .sigre-register-scope .choice-grid--roles {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
        .sigre-register-scope .choice-card {
          position: relative;
          min-width: 0;
          min-height: 73px;
          display: flex;
          align-items: center;
          gap: 11px;
          padding: 12px;
          border: 1px solid var(--line);
          border-radius: 20px;
          background: #FFFFFF;
          color: var(--ink);
          text-align: left;
          cursor: pointer;
          transition: border-color 160ms ease, background 160ms ease, transform 160ms ease;
        }
        .sigre-register-scope .choice-card:hover:not(:disabled) {
          border-color: var(--coral);
          transform: translateY(-1px);
        }
        .sigre-register-scope .choice-card.is-selected {
          border-color: var(--navy);
          background: var(--navy);
          color: #FFFFFF;
        }
        .sigre-register-scope .choice-card:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
        .sigre-register-scope .choice-icon {
          width: 34px;
          height: 34px;
          display: grid;
          place-items: center;
          flex: 0 0 auto;
          border-radius: 9999px;
          background: var(--soft-blue);
          color: var(--navy);
        }
        .sigre-register-scope .choice-card.is-selected .choice-icon {
          background: var(--coral);
          color: #FFFFFF;
        }
        .sigre-register-scope .choice-copy {
          min-width: 0;
          flex: 1 1 auto;
        }
        .sigre-register-scope .choice-copy strong,
        .sigre-register-scope .choice-copy small {
          display: block;
          overflow-wrap: break-word;
          white-space: normal;
        }
        .sigre-register-scope .choice-copy strong {
          font-size: 13px;
          font-weight: 700;
          line-height: 1.25;
        }
        .sigre-register-scope .choice-copy small {
          margin-top: 3px;
          color: var(--muted);
          font-size: 11px;
          line-height: 1.3;
        }
        .sigre-register-scope .choice-card.is-selected .choice-copy small {
          color: #F2F2F7;
        }
        .sigre-register-scope .choice-check {
          width: 20px;
          height: 20px;
          display: grid;
          place-items: center;
          margin-left: auto;
          flex: 0 0 auto;
          border: 1px solid var(--line);
          border-radius: 50%;
          color: transparent;
        }
        .sigre-register-scope .choice-card.is-selected .choice-check {
          border-color: #ffffff;
          color: #ffffff;
        }
        .sigre-register-scope .fields-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 18px 12px;
        }
        .sigre-register-scope .field--full {
          grid-column: 1 / -1;
        }
        .sigre-register-scope .field-label {
          display: flex;
          align-items: center;
          gap: 5px;
          margin-bottom: 7px;
          color: var(--navy);
          font-size: 12px;
          font-weight: 700;
        }
        .sigre-register-scope .required-mark {
          color: var(--coral-dark);
        }
        .sigre-register-scope .control {
          position: relative;
          display: flex;
          align-items: center;
        }
        .sigre-register-scope .control > svg {
          position: absolute;
          left: 14px;
          z-index: 1;
          width: 18px;
          height: 18px;
          color: var(--muted);
          pointer-events: none;
        }
        .sigre-register-scope .control input,
        .sigre-register-scope .control select {
          width: 100%;
          height: 48px;
          border: 1px solid transparent;
          border-radius: 14px;
          outline: 0;
          background: var(--soft-blue);
          color: var(--ink);
          font-size: 13px;
          transition: border-color 160ms ease, box-shadow 160ms ease, background 160ms ease;
        }
        .sigre-register-scope .control input {
          padding: 0 14px 0 44px;
        }
        .sigre-register-scope .control select {
          padding: 0 42px 0 44px;
          appearance: none;
          cursor: pointer;
        }
        .sigre-register-scope .control select:disabled {
          background: var(--soft);
          color: var(--muted);
          cursor: not-allowed;
        }
        .sigre-register-scope .control input::placeholder {
          color: var(--muted);
        }
        .sigre-register-scope .control input:focus,
        .sigre-register-scope .control select:focus {
          background: #FFFFFF;
          border-color: var(--coral);
          box-shadow: 0 0 0 3px rgba(247, 81, 66, 0.12);
        }
        .sigre-register-scope .control input.is-invalid,
        .sigre-register-scope .control select.is-invalid {
          border-color: var(--danger);
          box-shadow: 0 0 0 3px rgba(247, 81, 66, 0.14);
        }
        .sigre-register-scope .select-arrow {
          right: 14px;
          left: auto !important;
          color: var(--muted) !important;
        }
        .sigre-register-scope .password-control input {
          padding-right: 49px;
        }
        .sigre-register-scope .password-toggle {
          position: absolute;
          right: 7px;
          width: 34px;
          height: 34px;
          display: grid;
          place-items: center;
          border: 0;
          border-radius: 9999px;
          background: transparent;
          color: var(--muted);
          cursor: pointer;
        }
        .sigre-register-scope .password-toggle:hover {
          background: var(--surface);
          color: var(--navy);
        }
        .sigre-register-scope .field-message {
          display: none;
          margin: 6px 0 0;
          color: var(--danger);
          font-size: 11px;
        }
        .sigre-register-scope .field.has-error .field-message {
          display: block;
        }
        .sigre-register-scope .school-summary {
          padding: 17px;
          margin-top: 18px;
          border: 1px solid var(--line);
          border-radius: 20px;
          background: var(--soft);
        }
        .sigre-register-scope .school-summary__head,
        .sigre-register-scope .school-summary__meta {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .sigre-register-scope .school-summary__head {
          justify-content: space-between;
          gap: 18px;
        }
        .sigre-register-scope .summary-code,
        .sigre-register-scope .summary-tag {
          display: inline-flex;
          align-items: center;
          min-height: 22px;
          padding: 0 10px;
          border-radius: 9999px;
          font-size: 11px;
          font-weight: 700;
        }
        .sigre-register-scope .summary-code {
          background: var(--navy);
          color: #FFFFFF;
        }
        .sigre-register-scope .summary-tag {
          margin-left: 4px;
          background: var(--soft-blue);
          color: var(--navy);
        }
        .sigre-register-scope .summary-status {
          color: var(--navy);
          font-size: 11px;
          font-weight: 700;
        }
        .sigre-register-scope .school-summary__name {
          margin-top: 12px;
          color: var(--navy);
          font-size: 14px;
          font-weight: 700;
        }
        .sigre-register-scope .school-summary__meta {
          flex-wrap: wrap;
          margin-top: 12px;
          color: var(--muted);
          font-size: 11px;
          gap: 14px;
        }
        .sigre-register-scope .school-summary__meta span {
          display: inline-flex;
          align-items: center;
          gap: 5px;
        }
        .sigre-register-scope .school-summary__meta svg {
          width: 14px;
          height: 14px;
          color: var(--coral-dark);
        }
        .sigre-register-scope .notice {
          display: flex;
          align-items: flex-start;
          gap: 11px;
          padding: 14px;
          margin-top: 19px;
          border: 1px solid var(--line);
          border-radius: 20px;
          background: var(--soft);
        }
        .sigre-register-scope .notice > svg {
          width: 18px;
          height: 18px;
          flex: 0 0 auto;
          margin-top: 1px;
          color: var(--coral);
        }
        .sigre-register-scope .notice strong,
        .sigre-register-scope .notice span {
          display: block;
        }
        .sigre-register-scope .notice strong {
          color: var(--navy);
          font-size: 12px;
          font-weight: 700;
        }
        .sigre-register-scope .notice span {
          margin-top: 3px;
          color: var(--muted);
          font-size: 11px;
        }
        .sigre-register-scope .terms-row {
          display: flex;
          align-items: flex-start;
          gap: 9px;
          margin-top: 21px;
          color: var(--muted);
          font-size: 12px;
          cursor: pointer;
        }
        .sigre-register-scope .terms-row input {
          width: 17px;
          height: 17px;
          flex: 0 0 auto;
          margin: 1px 0 0;
          accent-color: var(--coral);
          cursor: pointer;
        }
        .sigre-register-scope .terms-row a {
          color: var(--coral-dark);
          text-decoration: underline;
          text-underline-offset: 2px;
        }
        .sigre-register-scope .terms-row.has-error {
          color: var(--danger);
        }
        .sigre-register-scope .step-error {
          padding: 12px 14px;
          margin-top: 20px;
          border: 1px solid rgba(247, 81, 66, 0.25);
          border-radius: 14px;
          background: rgba(247, 81, 66, 0.08);
          color: var(--danger);
          font-size: 12px;
          font-weight: 600;
        }
        .sigre-register-scope .form-actions {
          display: flex;
          justify-content: flex-end;
          gap: 10px;
          padding-top: 25px;
          margin-top: 30px;
          border-top: 1px solid var(--line);
        }
        .sigre-register-scope .button {
          min-height: 46px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          padding: 0 22px;
          border: 1px solid transparent;
          border-radius: 9999px;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          transition: transform 160ms ease, background 160ms ease, border-color 160ms ease, filter 160ms ease;
        }
        .sigre-register-scope .button svg {
          width: 18px;
          height: 18px;
        }
        .sigre-register-scope .button:hover:not(:disabled) {
          transform: translateY(-1px);
        }
        .sigre-register-scope .button:disabled {
          cursor: wait;
          opacity: 0.7;
          transform: none;
        }
        .sigre-register-scope .button-primary {
          background: var(--coral);
          color: #FFFFFF;
          box-shadow: 0 9px 18px rgba(247, 81, 66, 0.19);
        }
        .sigre-register-scope .button-primary:hover:not(:disabled) {
          filter: brightness(0.95);
        }
        .sigre-register-scope .button-secondary {
          border-color: transparent;
          background: var(--soft-blue);
          color: var(--navy);
        }
        .sigre-register-scope .button-secondary:hover:not(:disabled) {
          background: var(--line);
        }
        .sigre-register-scope .login-footer {
          margin: 24px 0 0;
          color: var(--muted);
          font-size: 12px;
          text-align: center;
        }
        .sigre-register-scope .login-footer button,
        .sigre-register-scope .login-footer a {
          color: var(--coral-dark);
          font-weight: 700;
          background: none;
          border: 0;
          padding: 0;
          margin-left: 4px;
          cursor: pointer;
        }
        .sigre-register-scope .success-state {
          padding: 48px 10px 24px;
          text-align: center;
        }
        .sigre-register-scope .success-icon {
          width: 62px;
          height: 62px;
          display: grid;
          place-items: center;
          margin: 0 auto 20px;
          border-radius: 50%;
          background: rgba(247, 81, 66, 0.1);
          color: var(--coral);
        }
        .sigre-register-scope .success-icon svg {
          width: 29px;
          height: 29px;
        }
        .sigre-register-scope .success-state h2 {
          margin: 0;
          color: var(--navy);
          font-size: 25px;
          font-weight: 700;
        }
        .sigre-register-scope .success-state p {
          max-width: 390px;
          margin: 10px auto 24px;
          color: var(--muted);
          font-size: 14px;
        }
        @media (max-width: 1000px) {
          .sigre-register-scope .register-shell {
            grid-template-columns: 1fr;
          }
          .sigre-register-scope .visual-panel {
            min-height: 300px;
            max-height: 360px;
          }
          .sigre-register-scope .visual-copy {
            right: 28px;
            bottom: 28px;
            left: 28px;
          }
          .sigre-register-scope .visual-copy h2 {
            font-size: 32px;
          }
          .sigre-register-scope .form-panel {
            padding: 38px clamp(24px, 5vw, 54px) 30px;
          }
        }
        @media (max-width: 767px) {
          .sigre-register-scope {
            width: min(100% - 20px, 1240px);
            margin-top: 12px;
            margin-bottom: 24px;
          }
          .sigre-register-scope .visual-panel {
            display: none;
          }
          .sigre-register-scope .visual-copy {
            right: 21px;
            bottom: 22px;
            left: 21px;
          }
          .sigre-register-scope .visual-label {
            margin-bottom: 10px;
            font-size: 11px;
          }
          .sigre-register-scope .visual-copy h2 {
            font-size: 28px;
          }
          .sigre-register-scope .visual-copy p {
            display: none;
          }
          .sigre-register-scope .form-panel {
            padding: 30px 18px 24px;
          }
          .sigre-register-scope .form-header {
            display: block;
          }
          .sigre-register-scope .step-count {
            padding-top: 12px;
          }
          .sigre-register-scope .progress {
            margin: 25px 0 31px;
          }
          .sigre-register-scope .progress-list {
            gap: 7px;
          }
          .sigre-register-scope .progress-step {
            justify-content: center;
          }
          .sigre-register-scope .progress-copy small {
            display: none;
          }
          .sigre-register-scope .progress-copy strong {
            font-size: 11px;
          }
          .sigre-register-scope .choice-grid,
          .sigre-register-scope .choice-grid--roles,
          .sigre-register-scope .fields-grid {
            grid-template-columns: 1fr;
          }
          .sigre-register-scope .field--full {
            grid-column: auto;
          }
          .sigre-register-scope .choice-card {
            min-height: 65px;
          }
          .sigre-register-scope .form-actions {
            flex-direction: column-reverse;
          }
          .sigre-register-scope .form-actions .button {
            width: 100%;
          }
          .sigre-register-scope .school-summary__head {
            align-items: flex-start;
            flex-direction: column;
            gap: 9px;
          }
        }
      `}</style>

      {/* Top Header Bar (when standalone) */}
      {!hideHeader && (
        <header className="w-full bg-[#FFFFFF]/95 backdrop-blur-md border-b border-[#E8E8ED] sticky top-0 z-30">
          <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 sm:h-[72px] flex items-center justify-between gap-2">
            {/* Logo */}
            <button
              id="auth-header-logo-btn"
              onClick={onBackToHome}
              className="flex items-center gap-2 group cursor-pointer focus:outline-none shrink-0"
            >
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#FFFFFF] ring-1 ring-[#E8E8ED] p-1.5 flex items-center justify-center group-hover:scale-105 group-hover:rotate-2 transition-transform duration-300">
                <img src="/favicon.webp" alt="Sigre" width={28} height={28} decoding="async" className="w-6 h-6 sm:w-7 sm:h-7 object-contain" />
              </div>
              <span className="text-xl sm:text-2xl font-bold tracking-tight text-[#232529]">
                Sigre
              </span>
            </button>

            {/* Navigation controls */}
            <div className="flex items-center gap-1.5 sm:gap-4 min-w-0">
              <button
                id="auth-back-home-btn"
                onClick={onBackToHome}
                aria-label="Voltar ao Início"
                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#6E6E73] hover:text-[#f75142] transition-colors cursor-pointer px-3 py-2 min-h-[40px] rounded-full"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Voltar ao Início</span>
              </button>

              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  id="tab-login-btn"
                  onClick={() => switchMode('login')}
                  className={`text-xs sm:text-sm font-semibold px-3.5 sm:px-4 py-2 min-h-[40px] rounded-full transition-all cursor-pointer whitespace-nowrap ${
                    mode === 'login'
                      ? 'bg-[#F2F2F7] text-[#232529] font-bold'
                      : 'text-[#6E6E73] hover:text-[#232529]'
                  }`}
                >
                  Entrar
                </button>
                <button
                  id="tab-register-btn"
                  onClick={() => switchMode('register')}
                  className="text-xs sm:text-sm font-bold px-4 sm:px-5 py-2 min-h-[40px] rounded-full transition-all cursor-pointer whitespace-nowrap bg-[#f75142] hover:brightness-95 text-white"
                >
                  Inscreva-se
                </button>
              </div>
            </div>
          </div>
          <div className="w-full h-[2px] bg-[#f75142]" />
        </header>
      )}

      {mode === 'register' ? (
        /* REORGANIZED 3-STEP REGISTRATION VIEW */
        <main className="sigre-register-scope" id="auth-card-container">
          <section className="register-shell" aria-label="Criação de conta SIGRE">
            <aside className="visual-panel">
              <img
                className="visual-image"
                src={teacherImg}
                alt="Profissional de educação"
                decoding="async"
                referrerPolicy="no-referrer"
              />
              <div className="visual-cover" />
              <div className="visual-copy">
                <span className="visual-label">GESTÃO ESCOLAR</span>
                <h2>
                  A sua escola,
                  <br />
                  <span>mais conectada.</span>
                </h2>
                <p>Uma única conta para gerir o seu acesso institucional.</p>
              </div>
            </aside>

            <section className="form-panel" id="sigre-register-form-panel">
              <div className="form-header">
                <div>
                  <span className="eyebrow">REGISTO INSTITUCIONAL</span>
                  <h1>Crie a sua conta</h1>
                </div>

                <div className="step-count">
                  Passo <strong id="currentStep">{regStep}</strong> de 3
                </div>
              </div>

              <nav className="progress" aria-label="Progresso do registo">
                <ol className="progress-list">
                  <li
                    className={`progress-step ${regStep === 1 ? 'is-active' : ''} ${regStep > 1 ? 'is-complete' : ''}`}
                    data-progress="1"
                    aria-current={regStep === 1 ? 'step' : undefined}
                  >
                    <span className="progress-dot">1</span>
                    <span className="progress-copy">
                      <strong>Perfil</strong>
                      <small>Função</small>
                    </span>
                  </li>

                  <li
                    className={`progress-step ${regStep === 2 ? 'is-active' : ''} ${regStep > 2 ? 'is-complete' : ''}`}
                    data-progress="2"
                    aria-current={regStep === 2 ? 'step' : undefined}
                  >
                    <span className="progress-dot">2</span>
                    <span className="progress-copy">
                      <strong>Instituição</strong>
                      <small>Escola</small>
                    </span>
                  </li>

                  <li
                    className={`progress-step ${regStep === 3 ? 'is-active' : ''}`}
                    data-progress="3"
                    aria-current={regStep === 3 ? 'step' : undefined}
                  >
                    <span className="progress-dot">3</span>
                    <span className="progress-copy">
                      <strong>Conta</strong>
                      <small>Dados pessoais</small>
                    </span>
                  </li>
                </ol>
              </nav>

              {!isGoogleLockedEmail && !registrationSubmitted && (
                <div className="mb-5 flex flex-col gap-2">
                  <GoogleSignInButton
                    onClick={handleGoogleSignInFlow}
                    isLoading={isGoogleLoading}
                    label="Começar com o Google"
                    className="w-full justify-center"
                  />
                </div>
              )}

              {googleNotice && !registrationSubmitted && (
                <div className="notice" style={{ marginBottom: 20, marginTop: 0 }}>
                  <ShieldCheck />
                  <div>
                    <strong>Conta Google verificada ({email})</strong>
                    <span>{googleNotice}</span>
                  </div>
                </div>
              )}

              {!registrationSubmitted ? (
                <form id="signupForm" onSubmit={handleSubmit} noValidate>
                  {/* ETAPA 1 */}
                  {regStep === 1 && (
                    <section className="form-step" data-step="1" aria-labelledby="step1-title">
                      <div className="step-heading">
                        <span className="step-number">01</span>
                        <div>
                          <h2 id="step1-title">Defina o seu perfil</h2>
                        </div>
                      </div>

                      <fieldset className="field-group">
                        <legend>Âmbito institucional</legend>

                        <div className="choice-grid">
                          <button
                            type="button"
                            className={`choice-card ${institutionalScope === 'escola' ? 'is-selected' : ''}`}
                            data-choice-group="scope"
                            data-value="escolar"
                            aria-pressed={institutionalScope === 'escola'}
                            onClick={() => {
                              setInstitutionalScope('escola');
                              clearStepValidation(1);
                            }}
                          >
                            <span className="choice-icon">
                              <School className="w-[18px] h-[18px]" />
                            </span>

                            <span className="choice-copy">
                              <strong>Âmbito escolar</strong>
                              <small>Direção, coordenação e docência</small>
                            </span>

                            <span className="choice-check">
                              <Check className="w-[13px] h-[13px]" />
                            </span>
                          </button>

                          <button
                            type="button"
                            className={`choice-card ${institutionalScope === 'administracao' ? 'is-selected' : ''}`}
                            data-choice-group="scope"
                            data-value="administracao"
                            aria-pressed={institutionalScope === 'administracao'}
                            onClick={() => {
                              setInstitutionalScope('administracao');
                              clearStepValidation(1);
                            }}
                          >
                            <span className="choice-icon">
                              <Landmark className="w-[18px] h-[18px]" />
                            </span>

                            <span className="choice-copy">
                              <strong>Administração</strong>
                              <small>Gestão municipal e inspeção</small>
                            </span>

                            <span className="choice-check">
                              <Check className="w-[13px] h-[13px]" />
                            </span>
                          </button>
                        </div>
                      </fieldset>

                      <fieldset className="field-group">
                        <legend>Função na instituição</legend>

                        {institutionalScope === 'escola' ? (
                          <div className="choice-grid choice-grid--roles">
                            {[
                              {
                                id: 'diretor_geral' as SchoolStaffRole,
                                dataValue: 'direcao',
                                title: 'Director geral',
                                subtitle: 'Gestão executiva da escola',
                                Icon: Briefcase,
                              },
                              {
                                id: 'subdiretor_pedagogico' as SchoolStaffRole,
                                dataValue: 'pedagogico',
                                title: 'Subdirector Pedagógico',
                                subtitle: 'Coordenação e área pedagógica',
                                Icon: GraduationCap,
                              },
                              {
                                id: 'subdiretor_administrativo' as SchoolStaffRole,
                                dataValue: 'administracao',
                                title: 'Director Administrativo',
                                subtitle: 'Gestão administrativa e apoio',
                                Icon: ShieldCheck,
                              },
                              {
                                id: 'professor' as SchoolStaffRole,
                                dataValue: 'docencia',
                                title: 'Docência',
                                subtitle: 'Professor ou professora',
                                Icon: BookOpen,
                              },
                              {
                                id: 'secretario_escolar' as SchoolStaffRole,
                                dataValue: 'secretaria',
                                title: 'Secretaria',
                                subtitle: 'Atendimento escolar',
                                Icon: ClipboardList,
                              },
                            ].map((item) => {
                              const isSelected = hasChosenRole && schoolRole === item.id;
                              const RoleIcon = item.Icon;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  className={`choice-card ${isSelected ? 'is-selected' : ''}`}
                                  data-choice-group="role"
                                  data-value={item.dataValue}
                                  aria-pressed={isSelected}
                                  onClick={() => {
                                    setSchoolRole(item.id);
                                    setHasChosenRole(true);
                                    clearStepValidation(1);
                                  }}
                                >
                                  <span className="choice-icon">
                                    <RoleIcon className="w-[18px] h-[18px]" />
                                  </span>

                                  <span className="choice-copy">
                                    <strong>{item.title}</strong>
                                    <small>{item.subtitle}</small>
                                  </span>

                                  <span className="choice-check">
                                    <Check className="w-[13px] h-[13px]" />
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="choice-grid choice-grid--roles">
                            {ADMIN_ROLES_CONFIG.map((roleItem) => {
                              const occInfo = occupiedDmeCargos[roleItem.id];
                              const isOccupied = Boolean(occInfo?.occupied);
                              const isSelected = hasChosenRole && adminRole === roleItem.id && !isOccupied;
                              const RoleIcon = roleItem.icon;
                              return (
                                <button
                                  key={roleItem.id}
                                  type="button"
                                  disabled={isOccupied}
                                  className={`choice-card ${isSelected ? 'is-selected' : ''}`}
                                  data-choice-group="role"
                                  data-value={roleItem.id}
                                  aria-pressed={isSelected}
                                  onClick={() => {
                                    if (isOccupied) return;
                                    setAdminRole(roleItem.id);
                                    setHasChosenRole(true);
                                    clearStepValidation(1);
                                  }}
                                >
                                  <span className="choice-icon">
                                    <RoleIcon className="w-[18px] h-[18px]" />
                                  </span>

                                  <span className="choice-copy">
                                    <strong>{roleItem.badge}</strong>
                                    <small>{isOccupied ? 'Cargo ocupado' : roleItem.label}</small>
                                  </span>

                                  <span className="choice-check">
                                    <Check className="w-[13px] h-[13px]" />
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </fieldset>

                      {stepErrors[1] && (
                        <p className="step-error" data-step-error="1" role="alert">
                          {stepErrors[1]}
                        </p>
                      )}

                      <div className="form-actions">
                        <button
                          className="button button-primary"
                          type="button"
                          data-next
                          onClick={handleNextRegStep}
                        >
                          Continuar
                          <ArrowRight />
                        </button>
                      </div>
                    </section>
                  )}

                  {/* ETAPA 2 */}
                  {regStep === 2 && (
                    <section className="form-step" data-step="2" aria-labelledby="step2-title">
                      <div className="step-heading">
                        <span className="step-number">02</span>
                        <div>
                          <h2 id="step2-title">Associe a sua instituição</h2>
                        </div>
                      </div>

                      <div className="fields-grid">
                        <div className={`field field--full ${fieldErrors.municipality ? 'has-error' : ''}`}>
                          <label className="field-label" htmlFor="municipality">
                            Município / repartição
                          </label>

                          <div className="control">
                            <MapPin />
                            <select
                              id="municipality"
                              name="municipality"
                              className={fieldErrors.municipality ? 'is-invalid' : ''}
                              value={regMunicipalityValue}
                              onChange={(e) => {
                                const val = e.target.value;
                                setRegMunicipalityValue(val);
                                clearSingleFieldError('municipality');
                                if (val) {
                                  const matched = UCORE_MUNICIPALITIES.find((m) =>
                                    m.toLowerCase().includes(val.toLowerCase())
                                  );
                                  setSelectedMunicipality(matched || 'Quêssua (Malanje)');
                                }
                              }}
                            >
                              <option value="">Selecione o município</option>
                              <option value="quessua">Quêssua (Malanje)</option>
                            </select>
                            <ChevronDown className="select-arrow" />
                          </div>

                          <small className="field-message">{fieldErrors.municipality}</small>
                        </div>

                        <div className={`field field--full ${fieldErrors.school ? 'has-error' : ''}`}>
                          <label className="field-label" htmlFor="school">
                            Unidade escolar
                          </label>

                          {institutionalScope === 'escola' && regMunicipalityValue && (
                            <div className="control" style={{ marginBottom: '8px' }}>
                              <Search />
                              <input
                                id="school-search"
                                type="text"
                                value={schoolSearchQuery}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setSchoolSearchQuery(val);
                                  const q = val
                                    .normalize('NFD')
                                    .replace(/[\u0300-\u036f]/g, '')
                                    .trim()
                                    .toLowerCase();
                                  if (q) {
                                    const matches = registeredSchools.filter((sc) => {
                                      const reg = getSchoolRegistrationData(sc);
                                      const haystack = `${sc.name || ''} ${reg.codigoSIGE || sc.codigoSIGE || ''} ${sc.directorName || ''} ${sc.location || ''}`
                                        .normalize('NFD')
                                        .replace(/[\u0300-\u036f]/g, '')
                                        .toLowerCase();
                                      return haystack.includes(q);
                                    });
                                    if (matches.length > 0 && !matches.some((m) => m.id === selectedSchoolId)) {
                                      setSelectedSchoolId(matches[0].id);
                                      setSchoolOrUnitName(matches[0].name);
                                      clearSingleFieldError('school');
                                    }
                                  }
                                }}
                                placeholder="Escreva o nome da escola ou código SIGE para procurar..."
                                style={{ paddingRight: schoolSearchQuery ? '74px' : '16px' }}
                              />
                              {schoolSearchQuery && (
                                <button
                                  type="button"
                                  onClick={() => setSchoolSearchQuery('')}
                                  style={{
                                    position: 'absolute',
                                    right: '10px',
                                    border: 0,
                                    background: '#F2F2F7',
                                    color: '#232529',
                                    borderRadius: '9999px',
                                    padding: '4px 10px',
                                    fontSize: '11px',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                  }}
                                >
                                  Limpar
                                </button>
                              )}
                            </div>
                          )}

                          <div className="control">
                            <Building2 />
                            {institutionalScope === 'escola' ? (
                              <select
                                id="school"
                                name="school"
                                disabled={!regMunicipalityValue}
                                className={fieldErrors.school ? 'is-invalid' : ''}
                                value={regMunicipalityValue ? selectedSchoolId : ''}
                                onChange={(e) => {
                                  const nextId = e.target.value;
                                  setSelectedSchoolId(nextId);
                                  clearSingleFieldError('school');
                                  const sc = registeredSchools.find((s) => s.id === nextId);
                                  if (sc) setSchoolOrUnitName(sc.name);
                                }}
                              >
                                {!regMunicipalityValue ? (
                                  <option value="">Selecione primeiro o município</option>
                                ) : (
                                  <>
                                    <option value="">
                                      {schoolSearchQuery.trim()
                                        ? `${filteredRegisteredSchools.length} escola(s) encontrada(s) — selecione abaixo`
                                        : 'Selecione a unidade escolar'}
                                    </option>
                                    {filteredRegisteredSchools.length > 0 ? (
                                      filteredRegisteredSchools.map((s) => {
                                        const reg = getSchoolRegistrationData(s);
                                        const code = reg.codigoSIGE || s.codigoSIGE || 'SIGE-102012';
                                        return (
                                          <option key={s.id} value={s.id}>
                                            {s.name} ({code})
                                          </option>
                                        );
                                      })
                                    ) : (
                                      <option value="" disabled>
                                        {schoolSearchQuery.trim()
                                          ? `Nenhuma escola encontrada para "${schoolSearchQuery}"`
                                          : 'Nenhuma unidade escolar registada neste município'}
                                      </option>
                                    )}
                                  </>
                                )}
                              </select>
                            ) : (
                              <select
                                id="school"
                                name="school"
                                disabled={!regMunicipalityValue}
                                value={regMunicipalityValue ? 'dme-quessua' : ''}
                                onChange={() => clearSingleFieldError('school')}
                              >
                                {!regMunicipalityValue ? (
                                  <option value="">Selecione primeiro o município</option>
                                ) : (
                                  <option value="dme-quessua">
                                    Direcção Municipal da Educação de Quêssua (DME)
                                  </option>
                                )}
                              </select>
                            )}
                            <ChevronDown className="select-arrow" />
                          </div>

                          <small className="field-message">{fieldErrors.school}</small>
                        </div>
                      </div>

                      {institutionalScope === 'escola' && regMunicipalityValue && selectedSchoolId && (() => {
                        const currentSc = registeredSchools.find((s) => s.id === selectedSchoolId);
                        const regData = currentSc ? getSchoolRegistrationData(currentSc) : null;
                        const code = regData?.codigoSIGE || currentSc?.codigoSIGE || 'SIGE-102012';
                        const typeLabel = (regData?.natureza || currentSc?.natureza || 'PÚBLICA').toUpperCase();
                        const nameLabel = currentSc?.name || 'Escola Primária n.º 12 do Quêssua';
                        const locationLabel = `${regData?.endereco?.municipio || 'Quêssua'}, ${regData?.endereco?.provincia || 'Malanje'}`;
                        const stageLabel = currentSc?.category || 'Ensino primário';
                        const totalRooms = currentSc?.roomsCount || regData?.infraestrutura?.totalSalas || 10;
                        const totalStaff = currentSc?.teachersCount || regData?.pessoal?.totalDocentesProfessores || 32;

                        return (
                          <div className="school-summary" id="schoolSummary">
                            <div className="school-summary__head">
                              <div>
                                <span className="summary-code" id="summaryCode">
                                  {code}
                                </span>
                                <span className="summary-tag" id="summaryType">
                                  {typeLabel}
                                </span>
                              </div>

                              <span className="summary-status">Dados encontrados</span>
                            </div>

                            <div className="school-summary__name" id="summaryName">
                              {nameLabel}
                            </div>

                            <div className="school-summary__meta">
                              <span>
                                <MapPin />
                                <span id="summaryLocation">{locationLabel}</span>
                              </span>

                              <span>
                                <GraduationCap />
                                <span id="summaryStage">{stageLabel}</span>
                              </span>

                              <span>
                                <LayoutGrid />
                                <span id="summaryRooms">{totalRooms} salas</span>
                              </span>

                              <span>
                                <Users />
                                <span id="summaryStaff">{totalStaff} docentes</span>
                              </span>
                            </div>
                          </div>
                        );
                      })()}

                      <div className="notice">
                        <ShieldCheck />
                        <div>
                          <strong>
                            {institutionalScope === 'escola' && schoolRole !== 'diretor_geral'
                              ? 'Aprovação pela Direção da Escola'
                              : 'Aprovação pela Direcção Municipal'}
                          </strong>
                          <span>
                            {institutionalScope === 'escola' && schoolRole !== 'diretor_geral'
                              ? 'Validado pela Direção da escola antes do primeiro acesso.'
                              : 'Validado pela Direcção Municipal antes do primeiro acesso.'}
                          </span>
                        </div>
                      </div>

                      {stepErrors[2] && (
                        <p className="step-error" data-step-error="2" role="alert">
                          {stepErrors[2]}
                        </p>
                      )}

                      <div className="form-actions">
                        <button
                          className="button button-secondary"
                          type="button"
                          data-prev
                          onClick={handlePrevRegStep}
                        >
                          <ArrowLeft />
                          Voltar
                        </button>

                        <button
                          className="button button-primary"
                          type="button"
                          data-next
                          onClick={handleNextRegStep}
                        >
                          Continuar
                          <ArrowRight />
                        </button>
                      </div>
                    </section>
                  )}

                  {/* ETAPA 3 */}
                  {regStep === 3 && (
                    <section className="form-step" data-step="3" aria-labelledby="step3-title">
                      <div className="step-heading">
                        <span className="step-number">03</span>
                        <div>
                          <h2 id="step3-title">Dados pessoais e acesso</h2>
                        </div>
                      </div>

                      <div className="fields-grid">
                        <div className={`field ${fieldErrors.bi ? 'has-error' : ''}`}>
                          <label className="field-label" htmlFor="bi">
                            N.º do Bilhete de Identidade
                          </label>

                          <div className="control">
                            <CreditCard />
                            <input
                              id="bi"
                              name="bi"
                              type="text"
                              maxLength={20}
                              autoComplete="off"
                              placeholder="Ex.: 008892144AL012"
                              className={fieldErrors.bi ? 'is-invalid' : ''}
                              value={biNumber}
                              onChange={(e) => {
                                setBiNumber(e.target.value);
                                clearSingleFieldError('bi');
                              }}
                            />
                          </div>

                          <small className="field-message">{fieldErrors.bi}</small>
                        </div>

                        {institutionalScope === 'escola' && schoolRole === 'professor' && linkableTeacher && (
                          <div className="col-span-full rounded-[16px] border border-[#E8E8ED] bg-[#FBFBFD] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <p className="text-xs font-semibold text-[#f75142]">
                                Ficha docente encontrada (sem conta de acesso)
                              </p>
                              <p className="text-sm font-semibold text-[#232529]">
                                {linkableTeacher.name}
                                {linkableTeacher.schoolName ? ` — ${linkableTeacher.schoolName}` : ''}
                              </p>
                              <p className="text-xs text-[#6E6E73]">
                                Este BI já foi registado pela escola sem login. Confirme abaixo para vincular a sua nova conta à mesma ficha (sem duplicar dados), sujeito a aprovação da Direcção.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setRequestTeacherLink((prev) => !prev)}
                              className={`shrink-0 px-4 py-2 rounded-[12px] text-xs font-semibold transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                                requestTeacherLink
                                  ? 'bg-[#f75142] text-white hover:brightness-95 active:scale-[0.97]'
                                  : 'bg-[#F2F2F7] text-[#232529] border border-[#E8E8ED] hover:bg-[#E8E8ED]'
                              }`}
                            >
                              {requestTeacherLink ? (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  Vínculo solicitado
                                </>
                              ) : (
                                'Sim, é a minha ficha — vincular conta'
                              )}
                            </button>
                          </div>
                        )}

                        <div className={`field ${fieldErrors.phone ? 'has-error' : ''}`}>
                          <label className="field-label" htmlFor="phone">
                            Telefone / telemóvel
                          </label>

                          <div className="control">
                            <Phone />
                            <input
                              id="phone"
                              name="phone"
                              type="tel"
                              inputMode="tel"
                              autoComplete="tel"
                              placeholder="9XX XXX XXX"
                              className={fieldErrors.phone ? 'is-invalid' : ''}
                              value={phone}
                              onChange={(e) => {
                                setPhone(e.target.value);
                                clearSingleFieldError('phone');
                              }}
                            />
                          </div>

                          <small className="field-message">{fieldErrors.phone}</small>
                        </div>

                        <div className={`field ${fieldErrors.firstName ? 'has-error' : ''}`}>
                          <label className="field-label" htmlFor="firstName">
                            Primeiro nome
                          </label>

                          <div className="control">
                            <User />
                            <input
                              id="firstName"
                              name="firstName"
                              type="text"
                              autoComplete="given-name"
                              placeholder="Ex.: Carlos"
                              className={fieldErrors.firstName ? 'is-invalid' : ''}
                              value={firstName}
                              onChange={(e) => {
                                setFirstName(e.target.value);
                                clearSingleFieldError('firstName');
                              }}
                            />
                          </div>

                          <small className="field-message">{fieldErrors.firstName}</small>
                        </div>

                        <div className={`field ${fieldErrors.lastName ? 'has-error' : ''}`}>
                          <label className="field-label" htmlFor="lastName">
                            Sobrenome
                          </label>

                          <div className="control">
                            <User />
                            <input
                              id="lastName"
                              name="lastName"
                              type="text"
                              autoComplete="family-name"
                              placeholder="Ex.: Silva"
                              className={fieldErrors.lastName ? 'is-invalid' : ''}
                              value={lastName}
                              onChange={(e) => {
                                setLastName(e.target.value);
                                clearSingleFieldError('lastName');
                              }}
                            />
                          </div>

                          <small className="field-message">{fieldErrors.lastName}</small>
                        </div>

                        <div className={`field field--full ${fieldErrors.email ? 'has-error' : ''}`}>
                          <div className="flex items-center justify-between gap-2">
                            <label className="field-label" htmlFor="email">
                              E-mail institucional
                            </label>
                            {isGoogleLockedEmail && (
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#232529] bg-[#F2F2F7] border border-[#E8E8ED] px-2.5 py-0.5 rounded-full">
                                <Lock className="w-3 h-3 text-[#f75142]" />
                                Vinculado ao Google
                              </span>
                            )}
                          </div>

                          <div className="control">
                            <Mail />
                            <input
                              id="email"
                              name="email"
                              type="email"
                              autoComplete="email"
                              placeholder="seu.nome@sigre.edu.ao"
                              readOnly={isGoogleLockedEmail}
                              aria-readonly={isGoogleLockedEmail}
                              className={`${fieldErrors.email ? 'is-invalid' : ''} ${
                                isGoogleLockedEmail ? 'bg-[#F2F2F7] text-[#383B42] font-semibold cursor-not-allowed select-none' : ''
                              }`}
                              value={email}
                              onChange={(e) => {
                                if (isGoogleLockedEmail) return;
                                setEmail(e.target.value);
                                clearSingleFieldError('email');
                              }}
                            />
                            {isGoogleLockedEmail && (
                              <Lock
                                className="w-4 h-4 text-[#6E6E73]"
                                style={{ left: 'auto', right: 14 }}
                              />
                            )}
                          </div>

                          <small className="field-message">
                            {fieldErrors.email ||
                              (isGoogleLockedEmail
                                ? 'Este endereço de e-mail foi autenticado pela sua conta Google e está bloqueado para esta inscrição.'
                                : '')}
                          </small>
                        </div>

                        <div className={`field ${fieldErrors.password ? 'has-error' : ''}`}>
                          <label className="field-label" htmlFor="password">
                            Palavra-passe
                          </label>

                          <div className="control password-control">
                            <Lock />
                            <input
                              id="password"
                              name="password"
                              type={showPassword ? 'text' : 'password'}
                              minLength={6}
                              autoComplete="new-password"
                              placeholder="Mínimo de 6 caracteres"
                              className={fieldErrors.password ? 'is-invalid' : ''}
                              value={password}
                              onChange={(e) => {
                                setPassword(e.target.value);
                                clearSingleFieldError('password');
                              }}
                            />

                            <button
                              className="password-toggle"
                              type="button"
                              aria-label={showPassword ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'}
                              title={showPassword ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'}
                              onClick={() => setShowPassword((prev) => !prev)}
                            >
                              {showPassword ? <EyeOff className="w-[17px] h-[17px]" /> : <Eye className="w-[17px] h-[17px]" />}
                            </button>
                          </div>

                          <small className="field-message">{fieldErrors.password}</small>
                        </div>

                        <div className={`field ${fieldErrors.passwordConfirm ? 'has-error' : ''}`}>
                          <label className="field-label" htmlFor="passwordConfirm">
                            Confirmar palavra-passe
                          </label>

                          <div className="control password-control">
                            <Lock />
                            <input
                              id="passwordConfirm"
                              name="passwordConfirm"
                              type={showConfirmPassword ? 'text' : 'password'}
                              minLength={6}
                              autoComplete="new-password"
                              placeholder="Repita a palavra-passe"
                              className={fieldErrors.passwordConfirm ? 'is-invalid' : ''}
                              value={confirmPassword}
                              onChange={(e) => {
                                setConfirmPassword(e.target.value);
                                clearSingleFieldError('passwordConfirm');
                              }}
                            />

                            <button
                              className="password-toggle"
                              type="button"
                              aria-label={showConfirmPassword ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'}
                              title={showConfirmPassword ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'}
                              onClick={() => setShowConfirmPassword((prev) => !prev)}
                            >
                              {showConfirmPassword ? <EyeOff className="w-[17px] h-[17px]" /> : <Eye className="w-[17px] h-[17px]" />}
                            </button>
                          </div>

                          <small className="field-message">{fieldErrors.passwordConfirm}</small>
                        </div>
                      </div>

                      <label
                        className={`terms-row ${fieldErrors.terms ? 'has-error' : ''}`}
                        id="termsRow"
                      >
                        <SigreCheckbox
                          variant="box-only"
                          id="terms"
                          name="terms"
                          checked={agreeTerms}
                          onChange={(checked) => {
                            setAgreeTerms(checked);
                            clearSingleFieldError('terms');
                          }}
                        />

                        <span>
                          Li e aceito os{' '}
                          <a href="#termos" onClick={(e) => e.preventDefault()}>
                            Termos de Uso
                          </a>{' '}
                          e a{' '}
                          <a href="#privacidade" onClick={(e) => e.preventDefault()}>
                            Política de Privacidade
                          </a>
                          .
                        </span>
                      </label>

                      {(stepErrors[3] || errorMsg) && (
                        <p className="step-error" data-step-error="3" role="alert">
                          {stepErrors[3] || errorMsg}
                        </p>
                      )}

                      <div className="form-actions">
                        <button
                          className="button button-secondary"
                          type="button"
                          data-prev
                          onClick={handlePrevRegStep}
                        >
                          <ArrowLeft />
                          Voltar
                        </button>

                        <button
                          className="button button-primary"
                          type="submit"
                          id="submitButton"
                          disabled={loading}
                        >
                          {loading ? (
                            <>
                              <Loader2 className="animate-spin" />
                              A enviar...
                            </>
                          ) : (
                            <>
                              Criar minha conta
                              <ArrowRight />
                            </>
                          )}
                        </button>
                      </div>
                    </section>
                  )}
                </form>
              ) : (
                <div className="success-state" id="successState" role="status" aria-live="polite">
                  <div className="success-icon">
                    <Check />
                  </div>

                  <h2>Pedido enviado</h2>

                  <p>
                    {`Registo enviado à Direcção Municipal (${OFFICIAL_DME_ADMIN_EMAIL}) para validação.`}
                  </p>

                  <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <button
                      className="button button-secondary"
                      type="button"
                      id="editRegistration"
                      onClick={() => {
                        setRegistrationSubmitted(false);
                        setRegStep(3);
                      }}
                    >
                      Voltar ao formulário
                    </button>

                    {submittedUserAccount && (
                      <button
                        className="button button-primary"
                        type="button"
                        onClick={() => onLoginSuccess(submittedUserAccount)}
                      >
                        Acompanhar pedido
                        <ArrowRight />
                      </button>
                    )}
                  </div>
                </div>
              )}

              <p className="login-footer">
                Já possui cadastro?
                <button
                  type="button"
                  id="switch-to-login-btn"
                  onClick={() => switchMode('login')}
                >
                  Entrar na Central
                </button>
              </p>
            </section>
          </section>
        </main>
      ) : (
        /* Main Content Area: Balanced 1120px Card (LOGIN & FORGOT PASSWORD) */
        <main className="flex-1 w-full max-w-[1120px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 md:py-10 flex items-center justify-center">
          <div 
            id="auth-card-container"
            className="w-full bg-[#FFFFFF] rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[560px] lg:min-h-[600px] transition-all"
          >
            
            {/* Left Column: Visual Photography with Navy Degradé & Context */}
            <div className="hidden md:block md:col-span-5 lg:col-span-5 relative overflow-hidden bg-[#f75142] select-none">
              <img
                src={teacherImg}
                alt="Professora e ambiente escolar Sigre"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-top filter brightness-[0.98] contrast-[1.02] transition-transform duration-700 hover:scale-105"
              />
              
              {/* Navy Degradé on bottom third - doesn't cover face */}
              <div className="absolute inset-0 bg-gradient-to-t from-[#232529] via-[#232529]/65 via-35% to-transparent pointer-events-none" />

              {/* Context Message */}
              <div className="absolute bottom-0 inset-x-0 p-6 lg:p-8 text-white z-10 space-y-2">
                <h3 className="text-2xl lg:text-3xl font-bold tracking-tight text-white leading-tight">
                  A sua escola, mais conectada.
                </h3>
              </div>
            </div>

            {/* Right Column: High-Comfort Form */}
            <div className="col-span-1 md:col-span-7 lg:col-span-7 p-5 sm:p-8 lg:p-10 flex flex-col justify-center bg-[#FFFFFF]">
              
              {/* Forgot Password Sub-view (BI-Verified Cloud Reset) */}
              {forgotPasswordOpen ? (
                <div className="max-w-[420px] mx-auto w-full space-y-5">
                  <div>
                    <h2 className="text-2xl sm:text-3xl font-bold text-[#232529] tracking-tight">
                      Redefinir palavra-passe
                    </h2>
                    <p className="text-xs text-[#6E6E73] mt-1">
                      Confirme o seu e-mail e número de B.I.
                    </p>
                  </div>

                  {forgotError && (
                    <div className="p-3.5 rounded-[14px] bg-[#f75142]/10 border border-[#f75142]/20 text-[#f75142] text-xs font-semibold flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 text-[#f75142] shrink-0 mt-0.5" />
                      <span>{forgotError}</span>
                    </div>
                  )}

                  {forgotSuccess ? (
                    <div className="p-4 rounded-[20px] bg-[#FBFBFD] border border-[#E8E8ED] text-[#232529] flex items-center gap-3">
                      <CheckCircle2 className="w-5 h-5 text-[#232529] shrink-0" />
                      <p className="text-xs font-semibold">
                        Palavra-passe actualizada com sucesso para <span className="font-bold">{forgotEmail}</span>. A redirecionar...
                      </p>
                    </div>
                  ) : (
                    <form onSubmit={handleForgotPassword} className="space-y-3.5">
                      <div>
                        <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                          E-mail da conta
                        </label>
                        <div className="relative">
                          <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#6E6E73]">
                            <Mail className="w-4 h-4" />
                          </div>
                          <input
                            type="email"
                            required
                            value={forgotEmail}
                            onChange={(e) => setForgotEmail(e.target.value)}
                            placeholder="seu.email@gmail.com"
                            className="w-full h-[46px] pl-10 pr-4 rounded-[14px] bg-[#F2F2F7] border-0 focus:bg-[#FFFFFF] focus:ring-2 focus:ring-[#f75142]/30 text-sm text-[#232529] placeholder:text-[#6E6E73] outline-none transition-all"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                          Número do Bilhete de Identidade (B.I.)
                        </label>
                        <input
                          type="text"
                          required
                          value={forgotBi}
                          onChange={(e) => setForgotBi(e.target.value.toUpperCase())}
                          placeholder="Ex: 001234567LA042"
                          className="w-full h-[46px] px-4 rounded-[14px] bg-[#F2F2F7] border-0 focus:bg-[#FFFFFF] focus:ring-2 focus:ring-[#f75142]/30 text-sm font-mono uppercase text-[#232529] placeholder:text-[#6E6E73] outline-none transition-all"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                            Nova palavra-passe
                          </label>
                          <input
                            type="password"
                            required
                            minLength={6}
                            value={forgotNewPassword}
                            onChange={(e) => setForgotNewPassword(e.target.value)}
                            placeholder="Mín. 6 caracteres"
                            className="w-full h-[46px] px-3.5 rounded-[14px] bg-[#F2F2F7] border-0 focus:bg-[#FFFFFF] focus:ring-2 focus:ring-[#f75142]/30 text-sm text-[#232529] placeholder:text-[#6E6E73] outline-none transition-all"
                          />
                        </div>
                        <div>
                          <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                            Confirmar palavra-passe
                          </label>
                          <input
                            type="password"
                            required
                            minLength={6}
                            value={forgotConfirmPassword}
                            onChange={(e) => setForgotConfirmPassword(e.target.value)}
                            placeholder="Repita a palavra-passe"
                            className="w-full h-[46px] px-3.5 rounded-[14px] bg-[#F2F2F7] border-0 focus:bg-[#FFFFFF] focus:ring-2 focus:ring-[#f75142]/30 text-sm text-[#232529] placeholder:text-[#6E6E73] outline-none transition-all"
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={forgotLoading}
                        className="w-full h-[48px] rounded-full bg-[#f75142] hover:brightness-95 disabled:opacity-60 text-white font-bold text-sm tracking-wide transition-all cursor-pointer flex items-center justify-center gap-2"
                      >
                        <span>{forgotLoading ? 'A validar...' : 'Redefinir palavra-passe'}</span>
                        {!forgotLoading && <ChevronRight className="w-4 h-4" />}
                      </button>

                      <div className="text-center pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setForgotPasswordOpen(false);
                            setForgotError(null);
                          }}
                          className="text-xs font-semibold text-[#6E6E73] hover:text-[#f75142] transition-colors cursor-pointer"
                        >
                          ← Voltar ao login
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              ) : (
                /* LOGIN VIEW */
                <div className="max-w-[420px] mx-auto w-full space-y-5">
                  
                  {/* Header with refined typography */}
                  <div>
                    <h1 className="text-2xl sm:text-3xl font-bold text-[#232529] tracking-tight">
                      Bem-vindo à Central
                    </h1>
                  </div>

                  {/* Feedback Alerts */}
                  {errorMsg && (
                    <div className="p-3.5 rounded-[14px] bg-[#f75142]/10 border border-[#f75142]/20 text-[#f75142] text-xs font-medium flex items-center gap-2.5 animate-in fade-in">
                      <AlertCircle className="w-4 h-4 text-[#f75142] shrink-0" />
                      <span>{errorMsg}</span>
                    </div>
                  )}
                  {successMsg && (
                    <div className="p-3.5 rounded-[14px] bg-[#FBFBFD] border border-[#E8E8ED] text-[#232529] text-xs font-medium flex items-center gap-2.5 animate-in fade-in">
                      <CheckCircle2 className="w-4 h-4 text-[#383B42] shrink-0" />
                      <span>{successMsg}</span>
                    </div>
                  )}

                  {/* Login Form */}
                  <form onSubmit={handleSubmit} className="space-y-4">
                    
                    {/* Email Input: Comfortable 48-52px height */}
                    <div>
                      <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                        E-mail Institucional
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#6E6E73]">
                          <Mail className="w-4 h-4" />
                        </div>
                        <input
                          id="login-email-input"
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="seu.email@gmail.com"
                          className="w-full h-[48px] sm:h-[50px] pl-10 pr-4 rounded-[14px] bg-[#F2F2F7] border-0 focus:bg-[#FFFFFF] focus:ring-2 focus:ring-[#f75142]/30 text-sm text-[#232529] placeholder:text-[#6E6E73] outline-none transition-all"
                        />
                      </div>
                    </div>

                    {/* Password Input: Comfortable 48-52px height */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-[12px] font-semibold text-[#383B42]">
                          Palavra-passe
                        </label>
                        <button
                          type="button"
                          onClick={() => setForgotPasswordOpen(true)}
                          className="text-xs font-semibold text-[#f75142] hover:underline cursor-pointer"
                        >
                          Esqueceu a palavra-passe?
                        </button>
                      </div>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#6E6E73]">
                          <Lock className="w-4 h-4" />
                        </div>
                        <input
                          id="login-password-input"
                          type={showPassword ? 'text' : 'password'}
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder=""
                          className="w-full h-[48px] sm:h-[50px] pl-10 pr-11 rounded-[14px] bg-[#F2F2F7] border-0 focus:bg-[#FFFFFF] focus:ring-2 focus:ring-[#f75142]/30 text-sm text-[#232529] placeholder:text-[#6E6E73] outline-none transition-all"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-[#6E6E73] hover:text-[#232529] cursor-pointer focus:outline-none"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4 text-[#6E6E73]" />}
                        </button>
                      </div>
                    </div>

                    {/* Remember me Checkbox */}
                    <div className="flex items-center pt-0.5">
                      <SigreCheckbox
                        variant="inline"
                        boxSize="sm"
                        checked={rememberMe}
                        onChange={setRememberMe}
                        label={
                          <span className="text-xs text-[#6E6E73] font-normal">
                            Manter sessão iniciada neste dispositivo
                          </span>
                        }
                      />
                    </div>

                    {/* Primary Submit Button: High contrast, coral Sigre, prominent focus */}
                    <button
                      id="submit-login-btn"
                      type="submit"
                      disabled={loading}
                      className="w-full h-[48px] sm:h-[50px] rounded-full bg-[#f75142] hover:brightness-95 text-white font-bold text-sm tracking-wide shadow-[0_6px_20px_rgba(247,81,66,0.25)] transition-all duration-200 cursor-pointer active:scale-[0.99] disabled:opacity-70 mt-1 flex items-center justify-center gap-2"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          <span>A autenticar credenciais...</span>
                        </>
                      ) : (
                        <>
                          <span>Entrar na Central</span>
                          <ChevronRight className="w-4 h-4" />
                        </>
                      )}
                    </button>

                    {/* Separador Oficial Google */}
                    <div className="relative my-3">
                      <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-[#E8E8ED]" />
                      </div>
                      <div className="relative flex justify-center text-[11px]">
                        <span className="bg-[#FFFFFF] px-2.5 text-[#6E6E73] font-semibold">
                          ou continue com
                        </span>
                      </div>
                    </div>

                    <div className="w-full flex flex-col items-center">
                      <GoogleSignInButton
                        onClick={handleGoogleSignInFlow}
                        isLoading={isGoogleLoading}
                        label="Continuar com o Google"
                        className="w-full justify-center"
                      />
                    </div>

                    {/* Switch to Register */}
                    <div className="text-center pt-2 text-xs text-[#6E6E73]">
                      Ainda não possui uma conta?{' '}
                      <button
                        type="button"
                        id="switch-to-register-btn"
                        onClick={() => switchMode('register')}
                        className="font-bold text-[#f75142] hover:underline cursor-pointer"
                      >
                        Crie a sua conta
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          </div>
        </main>
      )}

      {/* Footer Note (when standalone) */}
      {!hideHeader && (
        <footer className="w-full py-4 text-center text-xs text-[#6E6E73] border-t border-[#E8E8ED] bg-[#FFFFFF]">
          Sigre, Sistema Integrado de Gestão Escolar para Escolas, Professores e Alunos
        </footer>
      )}
    </div>
  );
};
