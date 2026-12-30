import React, { useState, useEffect } from 'react';
import { ShieldCheck, Mail, Phone, Settings, Edit3, BarChart3, ArrowRight, ArrowLeft, Landmark, UserPlus, Plus, X, Check, Archive, Lock, Bell, IdCard, User, ChevronRight, ClipboardCheck, FileText, ShieldAlert, Briefcase } from 'lucide-react';
import { ProfilePhotoUploader } from '../../ProfilePhotoUploader';
import { ConcentricRingsChart } from '../../charts/SigreCharts';
import { SigreIcon } from '../../ui/SigreIcon';
import { VerifiedBadge } from '../../ui/VerifiedBadge';
import { ModalShell } from '../../ui/SigrePrimitives';
import {
  GroupedActionList,
  NativeActionButton,
  NativeActionButtons,
  NativeOutlinedInput,
  NativeOutlinedSelect,
} from '../../mobile-native';
import {
  autoStandardizeAngolaPhoneOnChange,
  normalizeAngolaPhoneInput,
  normalizeEmailInput,
} from '../../../utils/smartFieldHelpers';
import { AngolaPhoneLiveGuide, EmailLiveGuide } from '../../ui/SmartFieldGuides';
import { safeArray } from '../../../utils/gradeDataSanitizer';
import {
  countRealActiveTeachers,
  countCanonicalSchools,
  countCanonicalDirectors,
  countCanonicalStudents,
} from '../../../utils/networkCounts';
import { doesTeacherBelongToSchool, doesStudentBelongToSchool } from '../../../utils/schoolMatcher';
import {
  ProfileOptionsSection,
  UserProfileData,
  ProfileModalType,
} from '../../profile/ProfileOptionsSection';
import { AccessDeniedGuard } from '../../common/AccessDeniedGuard';
import { PersonalSignatureCard } from '../../shared/PersonalSignatureCard';
import {
  resolveSignatureForUser,
  savePersonalSignatureRecord,
} from '../../../utils/signatureRegistry';
import {
  syncApplicationsFromServer,
  getOccupiedDmeCargos,
  OFFICIAL_DME_ADMIN_EMAIL,
  syncUpdatedUserProfileAcrossSystem,
  assignUserCargoAsync,
  createOrUpdateDmeStaffMemberAsync,
  deleteDmeStaffMemberAsync,
} from '../../../utils/authApprovalStorage';
import {
  subscribeToDmeStaff,
} from '../../../utils/firestoreSync';
import {
  ADMIN_CARGO_PROFILES,
  hasCargoCapability,
  isMasterMunicipalAdmin,
} from '../../../utils/roleCargoService';
import { canUserAccessView } from '../../../utils/authGuard';
import type {
  AdminSchool,
  AdminDirector,
  AdminTeacher,
  AdminStudent,
  AdminStaffRole,
  UserAccount,
  SessionSettings,
} from '../../../types';
import type { AdminModalType } from './AdminRegistrationModal';

interface AdminProfilePageProps {
  onOpenGetStarted: () => void;
  schools: AdminSchool[];
  directors?: AdminDirector[];
  teachers?: AdminTeacher[];
  students?: AdminStudent[];
  onNavigateToStatistics: () => void;
  onSelectPage?: (pageId: string) => void;
  isLoggedIn?: boolean;
  currentUser?: UserAccount | null;
  onNavigateToOwnProfile?: () => void;
  onBackToHome?: () => void;
  onLogout?: () => void;
  onOpenSettings?: () => void;
  onOpenExcelExport?: () => void;
  onOpenBackupManager?: () => void;
  onOpenAuditLogs?: () => void;
  onOpenRegisterModal?: (type: AdminModalType) => void;
  sessionSettings?: SessionSettings;
  onSaveSessionSettings?: (updated: SessionSettings) => void;
  onUpdateCurrentUser?: (updated: Partial<UserAccount>) => void;
  initialTab?: 'visao-geral' | 'configuracoes';
  focusZone?: boolean;
  settingsTrigger?: number;
}

export interface DMEStaffMember {
  id: string;
  name: string;
  role: AdminStaffRole;
  cargoTitle: string;
  department: string;
  email: string;
  phone: string;
  status: 'Ativo' | 'Em Exercício';
}

const DEFAULT_DME_STAFF: DMEStaffMember[] = [];

const STORAGE_KEY_DME_STAFF = 'ucore_dme_staff_list';
const STORAGE_KEY_ADMIN_AVATAR = 'ucore_admin_avatar';
const STORAGE_KEY_ADMIN_DATA = 'ucore_admin_profile_data';

export const AdminProfilePage: React.FC<AdminProfilePageProps> = ({
  schools,
  directors = [],
  teachers = [],
  students = [],
  onNavigateToStatistics,
  onSelectPage,
  currentUser,
  onNavigateToOwnProfile,
  onBackToHome,
  onLogout,
  onOpenSettings,
  onOpenExcelExport,
  onOpenBackupManager,
  onOpenAuditLogs,
  onUpdateCurrentUser,
  initialTab,
  focusZone,
  settingsTrigger,
}) => {
  // 1. Strict Security Guard: User can NEVER enter or modify someone else's profile
  if (currentUser && currentUser.role !== 'admin') {
    return (
      <AccessDeniedGuard
        currentUser={currentUser}
        attemptedView="admin-perfil"
        reason={`A sua conta (${currentUser.firstName}, ${currentUser.role.toUpperCase()}) não possui privilégios de Administração Geral. Cada utilizador tem acesso estrito e exclusivo apenas ao seu próprio perfil.`}
        onNavigateToOwnProfile={onNavigateToOwnProfile || (() => {})}
        onBackToHome={onBackToHome || (() => {})}
        onLogout={onLogout || (() => {})}
      />
    );
  }

  const [activeTab, setActiveTab] = useState<'visao-geral' | 'configuracoes'>(
    initialTab || 'visao-geral'
  );
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    let mounted = true;
    syncApplicationsFromServer()
      .then((all) => {
        if (!mounted) return;
        const pending = all.filter((a) => a.status === 'pendente').length;
        setPendingApprovalsCount(pending);
      })
      .catch((err) => {
        console.error('[AdminProfile] Erro ao sincronizar contagem de homologações:', err);
      });

    return () => {
      mounted = false;
    };
  }, []);

  const userAdminAvatarKey = currentUser?.id
    ? `${STORAGE_KEY_ADMIN_AVATAR}_${currentUser.id}`
    : STORAGE_KEY_ADMIN_AVATAR;

  const userAdminDataKey = currentUser?.id
    ? `${STORAGE_KEY_ADMIN_DATA}_${currentUser.id}`
    : STORAGE_KEY_ADMIN_DATA;

  useEffect(() => {
    if (focusZone || settingsTrigger) {
      setActiveTab('configuracoes');
      const timer = setTimeout(() => {
        const el = document.getElementById('zona-dados-senha');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [focusZone, settingsTrigger]);

  const [adminPhoto, setAdminPhoto] = useState<string | null>(() => {
    try {
      return localStorage.getItem(userAdminAvatarKey) || currentUser?.avatarUrl || null;
    } catch {
      return currentUser?.avatarUrl || null;
    }
  });

  const [activeModal, setActiveModal] = useState<ProfileModalType>(null);

  // DME Staff state with persistence
  const [dmeStaff, setDmeStaff] = useState<DMEStaffMember[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_DME_STAFF);
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return DEFAULT_DME_STAFF;
  });

  const [isAddStaffModalOpen, setIsAddStaffModalOpen] = useState(false);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<AdminStaffRole>('chefe_reparticao');
  const [newStaffDept, setNewStaffDept] = useState('');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffPhone, setNewStaffPhone] = useState('');
  const [newStaffPassword, setNewStaffPassword] = useState('');
  const [isSavingStaff, setIsSavingStaff] = useState(false);
  const [staffModalError, setStaffModalError] = useState<string | null>(null);
  const [editingDmeMember, setEditingDmeMember] = useState<DMEStaffMember | null>(null);
  const [editMemberRole, setEditMemberRole] = useState<AdminStaffRole>('chefe_reparticao');
  const [isUpdatingMemberCargo, setIsUpdatingMemberCargo] = useState(false);

  const getRoleTitle = (role: AdminStaffRole): string => {
    return ADMIN_CARGO_PROFILES[role]?.label || 'Funcionário da Direcção Municipal';
  };

  useEffect(() => {
    let mounted = true;
    const mergeDmeList = (remote: any[]) => {
      if (!mounted || !Array.isArray(remote) || remote.length === 0) return;
      setDmeStaff((prev) => {
        const byKey = new Map<string, DMEStaffMember>();
        prev.forEach((m) => {
          const k = (m.email || m.id || '').toLowerCase();
          if (k) byKey.set(k, m);
        });
        remote.forEach((m: any) => {
          if (!m) return;
          const k = String(m.email || m.id || '').toLowerCase();
          if (k) {
            byKey.set(k, {
              ...(byKey.get(k) || {}),
              ...m,
              role: (m.role || 'chefe_reparticao') as AdminStaffRole,
              cargoTitle: m.cargoTitle || getRoleTitle((m.role || 'chefe_reparticao') as AdminStaffRole),
              department: m.department || 'Direcção Municipal da Educação de Quêssua',
              status: m.status || 'Ativo',
            });
          }
        });
        const merged = Array.from(byKey.values());
        try {
          localStorage.setItem(STORAGE_KEY_DME_STAFF, JSON.stringify(merged));
        } catch {}
        return merged;
      });
    };

    const unsub = subscribeToDmeStaff((list) => {
      mergeDmeList(list);
    });

    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  const occupiedDmeCargos = getOccupiedDmeCargos();

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffModalError(null);
    if (!newStaffName.trim() || isSavingStaff) return;

    if (newStaffRole === 'diretor_municipal' || newStaffRole === 'admin_sistema') {
      setStaffModalError(
        `O cargo de "${getRoleTitle(newStaffRole)}" pertence exclusivamente à conta oficial (${OFFICIAL_DME_ADMIN_EMAIL}).`
      );
      return;
    }

    const emailCandidate =
      newStaffEmail.trim().toLowerCase() ||
      `${newStaffName.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@sigre.edu.ao`;

    if (emailCandidate === OFFICIAL_DME_ADMIN_EMAIL.toLowerCase()) {
      setStaffModalError('Este e-mail pertence ao Titular/Administrador Mestre da DME.');
      return;
    }

    if (newStaffPassword.trim() && newStaffPassword.trim().length < 6) {
      setStaffModalError('A palavra-passe inicial deve ter pelo menos 6 caracteres.');
      return;
    }

    setIsSavingStaff(true);
    try {
      const res = await createOrUpdateDmeStaffMemberAsync({
        name: newStaffName.trim(),
        role: newStaffRole,
        cargoTitle: getRoleTitle(newStaffRole),
        department: newStaffDept.trim() || ADMIN_CARGO_PROFILES[newStaffRole].department,
        email: emailCandidate,
        phone: newStaffPhone.trim(),
        passwordPlain: newStaffPassword.trim() || undefined,
        assignedBy: currentUser ? `${currentUser.firstName} ${currentUser.lastName}`.trim() : 'Administrador DME',
      });

      if (!res.success) {
        setStaffModalError(res.error || 'Erro ao registar quadro técnico da DME.');
        return;
      }

      try {
        const saved = localStorage.getItem(STORAGE_KEY_DME_STAFF);
        if (saved) setDmeStaff(JSON.parse(saved));
      } catch {}

      setNewStaffName('');
      setNewStaffDept('');
      setNewStaffEmail('');
      setNewStaffPhone('');
      setNewStaffPassword('');
      setStaffModalError(null);
      setIsAddStaffModalOpen(false);
    } finally {
      setIsSavingStaff(false);
    }
  };

  const handleConfirmEditMemberCargo = async () => {
    if (!editingDmeMember || isUpdatingMemberCargo) return;
    setIsUpdatingMemberCargo(true);
    try {
      await assignUserCargoAsync({
        userId: editingDmeMember.id,
        email: editingDmeMember.email,
        fullName: editingDmeMember.name,
        phone: editingDmeMember.phone,
        scope: 'administracao',
        adminRole: editMemberRole,
        cargoTitle: ADMIN_CARGO_PROFILES[editMemberRole].label,
        assignedBy: currentUser ? `${currentUser.firstName} ${currentUser.lastName}`.trim() : 'Administrador DME',
      });
      try {
        const saved = localStorage.getItem(STORAGE_KEY_DME_STAFF);
        if (saved) setDmeStaff(JSON.parse(saved));
      } catch {}
      setEditingDmeMember(null);
    } finally {
      setIsUpdatingMemberCargo(false);
    }
  };

  const handleDeleteStaff = async (member: DMEStaffMember) => {
    setDmeStaff((prev) => prev.filter((s) => s.id !== member.id));
    await deleteDmeStaffMemberAsync(member);
  };

  const isMasterAdminUser = isMasterMunicipalAdmin(currentUser);
  const canManageDmeStaff = hasCargoCapability(currentUser, 'canManageDmeStaff');
  const canApproveAccounts = canUserAccessView(currentUser ?? null, 'admin-aprovacoes').allowed;
  const canAccessHrDocs = canUserAccessView(currentUser ?? null, 'declaracao-efectividade').allowed;
  const canManageBackups = hasCargoCapability(currentUser, 'canManageBackups');
  const canViewAuditLogs = hasCargoCapability(currentUser, 'canViewAuditLogs');
  const canExportStats = hasCargoCapability(currentUser, 'canExportStats');

  const buildDefaultAdminProfile = (user?: UserAccount | null): UserProfileData => {
    const fullName = user
      ? `${user.firstName} ${user.lastName}`.trim()
      : 'Director Municipal da Educação';
    const isGenericName =
      fullName === 'Dr. Fred Silva' ||
      fullName === 'Admin. Fred';
    const resolvedName = isGenericName
      ? 'Director Municipal da Educação'
      : fullName;

    const resolvedCargoTitle = user?.cargoTitle
      ? user.cargoTitle
      : user?.adminStaffRole && !isMasterAdminUser
      ? getRoleTitle(user.adminStaffRole)
      : 'Administrador Geral & Director Municipal da Educação de Quêssua';

    return {
      name: resolvedName,
      email: user?.email || 'dmedoquessua@gmail.com',
      phone: user?.phone || '942472983',
      roleTitle: resolvedCargoTitle,
      schoolName:
        user?.schoolName ||
        'Direcção Municipal da Educação de Quêssua',
      biNumber: user?.biNumber || '005481920ME031',
      agentNumber: user?.numeroMecanograficoOuNif || 'DME-AG-0001',
      address: 'Sede da Direcção Municipal da Educação de Quêssua, Malanje',
    };
  };

  const loadSavedAdminProfile = (user?: UserAccount | null): UserProfileData => {
    const fallback = buildDefaultAdminProfile(user);
    const key = user?.id ? `${STORAGE_KEY_ADMIN_DATA}_${user.id}` : STORAGE_KEY_ADMIN_DATA;
    try {
      const saved = localStorage.getItem(key) || localStorage.getItem(STORAGE_KEY_ADMIN_DATA);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (
          parsed.name === 'Dr. Fred Silva' ||
          parsed.name === 'Admin. Fred' ||
          parsed.email === 'fred.admin@ucore.edu.ao' ||
          parsed.email === 'diretor.municipal@sigre.edu.ao'
        ) {
          return fallback;
        }
        return { ...fallback, ...parsed };
      }
    } catch {
      // ignore
    }
    return fallback;
  };

  const [adminData, setAdminData] = useState<UserProfileData>(() => loadSavedAdminProfile(currentUser));

  useEffect(() => {
    if (!currentUser) return;
    setAdminData(loadSavedAdminProfile(currentUser));
  }, [currentUser?.id]);

  useEffect(() => {
    const handleSync = () => {
      try {
        const savedDme = localStorage.getItem(STORAGE_KEY_DME_STAFF);
        if (savedDme) {
          const parsed = JSON.parse(savedDme);
          if (Array.isArray(parsed)) {
            setDmeStaff((prev) => (JSON.stringify(prev) === savedDme ? prev : parsed));
          }
        }
        const nextProfile = loadSavedAdminProfile(currentUser);
        setAdminData((prev) => (JSON.stringify(prev) === JSON.stringify(nextProfile) ? prev : nextProfile));
        const nextAvatar = localStorage.getItem(userAdminAvatarKey) || currentUser?.avatarUrl || null;
        setAdminPhoto((prev) => (prev === nextAvatar ? prev : nextAvatar));
      } catch {
        // ignore
      }
    };
    window.addEventListener('sigre-data-synced', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('sigre-data-synced', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, [currentUser?.id, userAdminAvatarKey]);

  const handleUpdateAdminData = (updated: Partial<UserProfileData>) => {
    const next: UserProfileData = {
      ...adminData,
      ...updated,
      avatar: updated.avatar !== undefined ? updated.avatar : adminPhoto,
    };
    setAdminData(next);
    if (updated.avatar !== undefined) {
      setAdminPhoto(updated.avatar);
      try {
        if (updated.avatar) localStorage.setItem(userAdminAvatarKey, updated.avatar);
        else localStorage.removeItem(userAdminAvatarKey);
      } catch {
        // ignore
      }
    }
    try {
      localStorage.setItem(userAdminDataKey, JSON.stringify(next));
      localStorage.setItem(STORAGE_KEY_ADMIN_DATA, JSON.stringify(next));
    } catch {
      // ignore
    }

    const syncedPatch = syncUpdatedUserProfileAcrossSystem(currentUser, {
      name: next.name,
      email: next.email,
      phone: next.phone,
      roleTitle: next.roleTitle,
      biNumber: next.biNumber,
      agentNumber: next.agentNumber,
      schoolName: next.schoolName,
      avatar: next.avatar || undefined,
      birthDate: next.birthDate,
      gender: next.gender,
      address: next.address,
      emergencyContact: next.emergencyContact,
      emergencyPhone: next.emergencyPhone,
    });
    onUpdateCurrentUser?.(syncedPatch);
  };

  const handlePhotoChange = (newPhoto: string | null) => {
    setAdminPhoto(newPhoto);
    const next = { ...adminData, avatar: newPhoto };
    setAdminData(next);
    try {
      if (newPhoto) {
        localStorage.setItem(userAdminAvatarKey, newPhoto);
      } else {
        localStorage.removeItem(userAdminAvatarKey);
      }
      localStorage.setItem(userAdminDataKey, JSON.stringify(next));
    } catch {
      // ignore
    }
    const syncedPatch = syncUpdatedUserProfileAcrossSystem(currentUser, {
      avatar: newPhoto || undefined,
    });
    onUpdateCurrentUser?.({ ...syncedPatch, avatarUrl: newPhoto || undefined });
  };

  const totalSchools = countCanonicalSchools(schools);
  const totalStudents = countCanonicalStudents(students);
  const totalTeachers = countRealActiveTeachers(teachers);
  const totalDirectors = countCanonicalDirectors(directors, schools);

  const schoolsWithDataCount = schools.filter(
    (sc) =>
      students.some((st) => doesStudentBelongToSchool(st as any, sc, schools)) ||
      teachers.some((tc) => doesTeacherBelongToSchool(tc as any, sc, schools))
  ).length;
  const schoolsWithDirectorCount = schools.filter((sc) => Boolean(sc.directorName && sc.directorName.trim())).length;
  const schoolsWithTeachersCount = schools.filter((sc) =>
    teachers.some((tc) => doesTeacherBelongToSchool(tc as any, sc, schools))
  ).length;

  const schoolsCoveragePct = totalSchools > 0 ? Math.round((schoolsWithDataCount / totalSchools) * 100) : 0;
  const directorsCoveragePct = totalSchools > 0 ? Math.min(100, Math.round((schoolsWithDirectorCount / totalSchools) * 100)) : 0;
  const teachersCoveragePct = totalSchools > 0 ? Math.round((schoolsWithTeachersCount / totalSchools) * 100) : 0;

  const initials =
    adminData.name
      .replace(/^Dr\.?\s+/i, '')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0])
      .join('')
      .toUpperCase() || 'AG';

  return (
    <div id="admin-profile-page" className="w-full min-h-screen bg-[#FFFFFF]">
      <main className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-5 pb-24 md:pb-10">
        {/* Top Action Header + MD3 Underline Tabs */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {onBackToHome ? (
              <button
                type="button"
                onClick={onBackToHome}
                className="inline-flex items-center gap-2 px-4 min-h-[44px] rounded-full bg-[#F3F5F8] hover:bg-[#E1E3E8]/70 text-[#1F1F1F] font-semibold text-[13px] transition-colors cursor-pointer active:scale-[0.98]"
              >
                <ArrowLeft className="w-4 h-4 text-[#5F6368]" />
                <span>Voltar ao painel</span>
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <NativeActionButton
                variant="outlined"
                icon={<Edit3 className="w-4 h-4" />}
                onClick={() => setActiveModal('manage-profile')}
                className="flex-1 sm:flex-initial min-h-[44px] text-[13px] px-4"
              >
                Editar perfil
              </NativeActionButton>
              {canUserAccessView(currentUser ?? null, 'admin-estatisticas').allowed && (
                <NativeActionButton
                  variant="primary"
                  icon={<BarChart3 className="w-4 h-4" />}
                  onClick={onNavigateToStatistics}
                  className="flex-1 sm:flex-initial min-h-[44px] text-[13px] px-4"
                >
                  Estatísticas da rede
                </NativeActionButton>
              )}
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Secções do perfil de administração"
            className="flex items-center gap-6 border-b border-[#E1E3E8] overflow-x-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'visao-geral'}
              onClick={() => setActiveTab('visao-geral')}
              className={`relative min-h-[44px] px-1 inline-flex items-center gap-2 text-[14px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'visao-geral'
                  ? 'text-[#E05A4F]'
                  : 'text-[#5F6368] hover:text-[#1F1F1F]'
              }`}
            >
              <span>Visão geral</span>
              {activeTab === 'visao-geral' && (
                <span className="absolute bottom-0 left-0 right-0 h-[3px] rounded-t-full bg-[#E05A4F]" />
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'configuracoes'}
              onClick={() => setActiveTab('configuracoes')}
              className={`relative min-h-[44px] px-1 inline-flex items-center gap-2 text-[14px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'configuracoes'
                  ? 'text-[#E05A4F]'
                  : 'text-[#5F6368] hover:text-[#1F1F1F]'
              }`}
            >
              <Settings className="w-4 h-4" />
              <span>Configurações</span>
              {activeTab === 'configuracoes' && (
                <span className="absolute bottom-0 left-0 right-0 h-[3px] rounded-t-full bg-[#E05A4F]" />
              )}
            </button>
          </div>
        </div>

        {/* Row 1 Bento: 7/5 (Identity | ConcentricRingsChart) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <section
            id="admin-profile-summary"
            aria-label="Resumo do Perfil do Administrador Geral"
            className="lg:col-span-7 bg-[#FFFFFF] rounded-[20px] p-5 sm:p-7 border border-[#E1E3E8] flex flex-col justify-between gap-5"
          >
            <div className="flex flex-col-reverse sm:flex-row items-center sm:items-start justify-between gap-5 sm:gap-6">
              <div className="flex-1 text-center sm:text-left min-w-0 w-full">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FDECEB] text-[12px] font-medium text-[#C94237] mb-2.5">
                  <SigreIcon name="location_on" size={14} filled className="text-[#E05A4F]" />
                  <span>Quêssua</span>
                </div>
                <h1 className="text-xl sm:text-3xl font-semibold text-[#1F1F1F] tracking-tight break-words m-0 inline-flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                  <span>{adminData.name}</span>
                  <VerifiedBadge
                    category={isMasterAdminUser ? 'admin' : 'admin_staff'}
                    size={22}
                    showLabel
                  />
                </h1>
                <p className="text-sm text-[#5F6368] mt-1 break-words m-0">{adminData.roleTitle}</p>

                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-5 gap-y-2 mt-5 pt-4 border-t border-[#E1E3E8] text-xs text-[#5F6368]">
                  <span className="inline-flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-[#E05A4F]" />
                    {adminData.email}
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono">
                    <Phone className="w-3.5 h-3.5 text-[#E05A4F]" />
                    {adminData.phone}
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[#5F6368]">
                    B.I. {adminData.biNumber}
                  </span>
                </div>
              </div>

              <div className="flex flex-col items-center shrink-0">
                <ProfilePhotoUploader
                  id="admin-photo-uploader"
                  photo={adminPhoto}
                  onPhotoChange={handlePhotoChange}
                  fallbackInitials={initials}
                  shape="circle"
                  badgePosition="bottom-right"
                  className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-[#F3F5F8] text-[#1F1F1F] font-semibold text-3xl flex items-center justify-center ring-1 ring-[#E1E3E8]"
                />
              </div>
            </div>
          </section>

          <div className="lg:col-span-5 bg-[#FFFFFF] rounded-[20px] p-5 sm:p-6 border border-[#E1E3E8] flex flex-col justify-center">
            <ConcentricRingsChart
              size={184}
              showLegend={true}
              centerValue={String(totalSchools)}
              centerLabel="Escolas"
              rings={[
                { label: 'Escolas', value: schoolsCoveragePct, icon: 'school', color: '#E05A4F' },
                { label: 'Directores', value: directorsCoveragePct, icon: 'badge', color: '#1F1F1F' },
                { label: 'Docentes', value: teachersCoveragePct, icon: 'groups', color: '#5F6368' },
              ]}
            />
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-[14px] bg-[#F3F5F8] py-2.5 px-1 min-w-0">
                <span className="text-[11px] text-[#5F6368] block truncate">Directores</span>
                <span className="text-sm font-semibold text-[#1F1F1F] tabular-nums block truncate">{totalDirectors}</span>
              </div>
              <div className="rounded-[14px] bg-[#F3F5F8] py-2.5 px-1 min-w-0">
                <span className="text-[11px] text-[#5F6368] block truncate">Docentes</span>
                <span className="text-sm font-semibold text-[#1F1F1F] tabular-nums block truncate">{totalTeachers}</span>
              </div>
              <div className="rounded-[14px] bg-[#F3F5F8] py-2.5 px-1 min-w-0">
                <span className="text-[11px] text-[#5F6368] block truncate">Alunos</span>
                <span className="text-sm font-semibold text-[#1F1F1F] tabular-nums block truncate">{totalStudents.toLocaleString('pt-AO')}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Main Content Area: Overview (Bento 7/5) vs Full Settings */}
        {activeTab === 'visao-geral' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Column (7 cols): Institutional Governance Details & DME Staff */}
            <div className="lg:col-span-7 space-y-5">
              {/* Dados Institucionais da Administração Geral (aligned tight left-column grid) */}
              <section
                id="admin-institutional-details"
                aria-label="Dados Institucionais do Administrador Geral"
                className="bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] overflow-hidden text-left"
              >
                <div className="px-5 sm:px-6 py-4 border-b border-[#E1E3E8] flex items-center justify-between">
                  <h2 className="text-base font-semibold text-[#1F1F1F]">
                    Dados Institucionais e Governação
                  </h2>
                  <Landmark className="w-4 h-4 text-[#5F6368]" />
                </div>

                <div className="divide-y divide-[#E1E3E8] text-sm">
                  <div className="px-5 sm:px-6 py-3.5 grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-1 sm:gap-4 items-baseline">
                    <span className="text-xs font-medium text-[#5F6368]">B.I. / Registo</span>
                    <span className="font-semibold text-[#1F1F1F] font-mono">
                      {adminData.biNumber}
                    </span>
                  </div>
                  <div className="px-5 sm:px-6 py-3.5 grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-1 sm:gap-4 items-baseline">
                    <span className="text-xs font-medium text-[#5F6368]">Órgão de Tutela</span>
                    <span className="font-semibold text-[#1F1F1F]">
                      Governo Provincial de Malanje, Administração Municipal do Quêssua
                    </span>
                  </div>
                  <div className="px-5 sm:px-6 py-3.5 grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-1 sm:gap-4 items-baseline">
                    <span className="text-xs font-medium text-[#5F6368]">Repartição Central</span>
                    <span className="font-semibold text-[#1F1F1F]">
                      {adminData.schoolName}
                    </span>
                  </div>
                  <div className="px-5 sm:px-6 py-3.5 grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-1 sm:gap-4 items-baseline">
                    <span className="text-xs font-medium text-[#5F6368]">Cargo Homologado</span>
                    <span className="font-semibold text-[#1F1F1F]">
                      {adminData.roleTitle}
                    </span>
                  </div>
                  <div className="px-5 sm:px-6 py-3.5 grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-1 sm:gap-4 items-baseline">
                    <span className="text-xs font-medium text-[#5F6368]">Enquadramento no Sistema</span>
                    <span className="font-semibold text-[#1F1F1F] inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-[#E05A4F] shrink-0" />
                      <span>
                        {isMasterAdminUser
                          ? 'Administrador Geral e Director Municipal (Controlo Total da Rede)'
                          : `${adminData.roleTitle} (Quadro da Direcção Municipal)`}
                      </span>
                    </span>
                  </div>
                  <div className="px-5 sm:px-6 py-3.5 grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-1 sm:gap-4 items-baseline">
                    <span className="text-xs font-medium text-[#5F6368]">Localização</span>
                    <span className="font-semibold text-[#1F1F1F]">
                      {adminData.address}
                    </span>
                  </div>
                </div>
              </section>

              {/* Quadro da Direcção Municipal (DME) */}
              <section
                id="admin-dme-staff-section"
                aria-label="Quadro de Funcionários da Direcção Municipal da Educação"
                className="bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] overflow-hidden text-left"
              >
                <div className="px-4 sm:px-6 py-4 border-b border-[#E1E3E8] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h2 className="text-base font-bold text-[#1F1F1F]">
                    Quadro da Direcção Municipal (DME)
                  </h2>

                  {canManageDmeStaff && (
                    <NativeActionButton
                      variant="primary"
                      icon={<Plus className="w-4 h-4" />}
                      onClick={() => setIsAddStaffModalOpen(true)}
                      className="min-h-[44px] px-4 text-[13px] self-start sm:self-auto"
                    >
                      Registar funcionário
                    </NativeActionButton>
                  )}
                </div>

                {safeArray(dmeStaff).length === 0 ? (
                  <div className="p-6 text-left">
                    <p className="text-sm font-semibold text-[#1F1F1F]">
                      Nenhum funcionário técnico listado na DME
                    </p>
                    <p className="text-xs text-[#5F6368] mt-1 max-w-md">
                      Adicione inspectores escolares, chefes de repartição ou técnicos de estatística da Direcção Municipal.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#E1E3E8]">
                    {safeArray(dmeStaff).map((member) => (
                      <div
                        key={member.id}
                        className="px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 hover:bg-[#F3F5F8] transition-colors"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-sm font-bold text-[#1F1F1F] break-words inline-flex items-center gap-1.5 flex-wrap">
                            <span>{member.name}</span>
                            <VerifiedBadge
                              category={
                                member.role === 'admin_sistema' || member.role === 'diretor_municipal'
                                  ? 'admin'
                                  : 'admin_staff'
                              }
                              size={16}
                            />
                          </p>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#5F6368]">
                            <span className="font-medium text-[#1F1F1F]">{member.cargoTitle}</span>
                            <span>{member.department}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#5F6368] font-mono break-all">
                            <span>{member.email}</span>
                            <span>{member.phone}</span>
                          </div>
                        </div>

                        {canManageDmeStaff && (
                          <div className="flex items-center gap-1.5 shrink-0 self-start sm:self-center">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingDmeMember(member);
                                setEditMemberRole(member.role || 'chefe_reparticao');
                              }}
                              title="Atribuir / alterar cargo deste funcionário"
                              className="px-3.5 py-1.5 min-h-[44px] rounded-full bg-[#F3F5F8] text-[#1F1F1F] hover:bg-[#E1E3E8] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Briefcase className="w-3.5 h-3.5 text-[#5F6368]" />
                              <span>Alterar Cargo</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteStaff(member)}
                              title="Remover funcionário e revogar acesso DME"
                              className="w-11 h-11 rounded-full bg-[#F3F5F8] text-[#5F6368] hover:text-[#C94237] hover:bg-[#FDECEB] flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Right Column (5 cols): Conta e Definições */}
            <div className="lg:col-span-5 space-y-5 lg:sticky lg:top-20">
              {/* GroupedActionList MD3 (Mobile e Desktop) */}
              <GroupedActionList
                heading="Conta e Configurações"
                items={[
                  {
                    id: 'manage-profile',
                    title: 'Gerir perfil',
                    icon: <User className="w-5 h-5" />,
                    onClick: () => setActiveModal('manage-profile'),
                  },
                  {
                    id: 'personal-info',
                    title: 'Informações pessoais',
                    icon: <IdCard className="w-5 h-5" />,
                    onClick: () => setActiveModal('personal-info'),
                  },
                  {
                    id: 'notifications',
                    title: 'Notificações',
                    icon: <Bell className="w-5 h-5" />,
                    onClick: () => setActiveModal('notifications'),
                  },
                  {
                    id: 'change-password',
                    title: 'Alterar palavra-passe',
                    icon: <Lock className="w-5 h-5" />,
                    onClick: () => setActiveModal('change-password'),
                  },
                  {
                    id: 'digital-signature',
                    title: 'Assinatura digital',
                    icon: <Edit3 className="w-5 h-5" />,
                    onClick: () => {
                      setActiveTab('configuracoes');
                      window.setTimeout(() => {
                        document
                          .getElementById('zona-assinatura-digital')
                          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }, 80);
                    },
                  },
                  ...(onOpenSettings
                    ? [
                        {
                          id: 'session-settings',
                          title: 'Definições da sessão',
                          icon: <Settings className="w-5 h-5" />,
                          onClick: onOpenSettings,
                        },
                      ]
                    : []),
                  ...(onSelectPage && canApproveAccounts
                    ? [
                        {
                          id: 'admin-aprovacoes',
                          title: 'Homologações de contas',
                          badge: pendingApprovalsCount > 0 ? pendingApprovalsCount : undefined,
                          icon: <ClipboardCheck className="w-5 h-5" />,
                          onClick: () => onSelectPage('admin-aprovacoes'),
                        },
                      ]
                    : []),
                  ...(onSelectPage && canAccessHrDocs
                    ? [
                        {
                          id: 'declaracao-efectividade',
                          title: 'Declarações de efectividade',
                          icon: <FileText className="w-5 h-5" />,
                          onClick: () => onSelectPage('declaracao-efectividade'),
                        },
                      ]
                    : []),
                  ...(onOpenBackupManager && canManageBackups
                    ? [
                        {
                          id: 'backup-manager',
                          title: 'Cofre de backups',
                          icon: <Archive className="w-5 h-5" />,
                          onClick: onOpenBackupManager,
                        },
                      ]
                    : []),
                  ...(onOpenAuditLogs && canViewAuditLogs
                    ? [
                        {
                          id: 'audit-logs',
                          title: 'Registos de auditoria',
                          icon: <ShieldAlert className="w-5 h-5" />,
                          onClick: onOpenAuditLogs,
                        },
                      ]
                    : []),
                ]}
              />
            </div>
          </div>
        ) : (
          /* Full-width Settings View when "Configurações" tab is selected */
          <div id="zona-dados-senha" className="scroll-mt-24 bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] p-4 sm:p-7">
            <div className="pb-4 mb-6 border-b border-[#E1E3E8] flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base md:text-lg font-semibold text-[#1F1F1F]">
                Configurações da Conta e Segurança
              </h2>
              <button
                type="button"
                onClick={() => setActiveTab('visao-geral')}
                className="min-h-[44px] px-3 text-[13px] font-semibold text-[#E05A4F] hover:underline cursor-pointer inline-flex items-center"
              >
                Voltar à visão geral
              </button>
            </div>

            <ProfileOptionsSection
              user={{
                ...adminData,
                avatar: adminPhoto,
              }}
              onUpdateUser={handleUpdateAdminData}
              showBackHeader={false}
              hideProfileHeaderCard={true}
              externalActiveModal={activeModal}
              onCloseExternalModal={() => setActiveModal(null)}
            />

            <div className="mt-6 pt-6 border-t border-[#E1E3E8]">
              {(() => {
                const resolved = resolveSignatureForUser(currentUser);
                return (
                  <PersonalSignatureCard
                    profileScope="admin"
                    signerName={
                      adminData.name ||
                      `${currentUser?.firstName || ''} ${currentUser?.lastName || ''}`.trim() ||
                      'Director Municipal'
                    }
                    signerRoleLabel={
                      adminData.roleTitle ||
                      currentUser?.cargoTitle ||
                      'Direcção Municipal da Educação de Quêssua'
                    }
                    signatureDataUrl={resolved.dataUrl}
                    autoApplySignatureOnPdf={resolved.autoApply}
                    onSave={async ({ signatureDataUrl, autoApplySignatureOnPdf }) => {
                      savePersonalSignatureRecord(currentUser, {
                        signatureDataUrl,
                        autoApplySignatureOnPdf,
                      });
                      const synced = syncUpdatedUserProfileAcrossSystem(currentUser, {
                        signatureDataUrl: signatureDataUrl ?? '',
                        autoApplySignatureOnPdf,
                      });
                      onUpdateCurrentUser?.({
                        ...synced,
                        signatureDataUrl: signatureDataUrl || undefined,
                        autoApplySignatureOnPdf,
                      });
                    }}
                  />
                );
              })()}
            </div>
          </div>
        )}

        {/* Mount ProfileOptionsSection modals invisibly when in Overview tab */}
        {activeTab === 'visao-geral' && (
          <ProfileOptionsSection
            user={{
              ...adminData,
              avatar: adminPhoto,
            }}
            onUpdateUser={handleUpdateAdminData}
            externalActiveModal={activeModal}
            onCloseExternalModal={() => setActiveModal(null)}
            modalsOnly={true}
          />
        )}
      </main>

      {/* Modal: Registar Funcionário da DME */}
      <ModalShell
        isOpen={isAddStaffModalOpen}
        onClose={() => setIsAddStaffModalOpen(false)}
        title="Registar Funcionário da DME"
        subtitle="Direcção Municipal da Educação de Quêssua"
        icon="person_add"
        maxWidthClass="max-w-lg"
        footer={
          <NativeActionButtons direction="row" className="sm:w-auto">
            <NativeActionButton
              variant="outlined"
              disabled={isSavingStaff}
              onClick={() => setIsAddStaffModalOpen(false)}
              className="min-h-[44px]"
            >
              Cancelar
            </NativeActionButton>
            <NativeActionButton
              variant="primary"
              type="submit"
              form="admin-add-staff-form"
              icon={<Check className="w-4 h-4" />}
              busy={isSavingStaff}
              busyLabel="A sincronizar..."
              className="min-h-[44px]"
            >
              Guardar e Activar Cargo
            </NativeActionButton>
          </NativeActionButtons>
        }
      >
        <form id="admin-add-staff-form" onSubmit={handleAddStaff} className="space-y-4 pt-1">
          {staffModalError && (
            <div className="p-3.5 rounded-[16px] bg-[#FDECEB] text-[#C94237] text-[13px] font-medium">
              {staffModalError}
            </div>
          )}

          <NativeOutlinedSelect
            label="Cargo / Função na Direcção Municipal (DME)"
            value={newStaffRole}
            onChange={(e) => {
              setNewStaffRole(e.target.value as AdminStaffRole);
              setStaffModalError(null);
            }}
            options={[
              {
                value: 'chefe_reparticao',
                label: `Chefe de Repartição / Ensino Geral${occupiedDmeCargos['chefe_reparticao']?.occupied ? ' (Já Ocupado)' : ''}`,
              },
              {
                value: 'inspetor_escolar',
                label: `Inspector(a) Escolar Municipal${occupiedDmeCargos['inspetor_escolar']?.occupied ? ' (Já Ocupado)' : ''}`,
              },
              {
                value: 'tecnico_estatistica',
                label: `Técnico(a) de Planeamento e Estatística${occupiedDmeCargos['tecnico_estatistica']?.occupied ? ' (Já Ocupado)' : ''}`,
              },
              {
                value: 'tecnico_recursos_humanos',
                label: `Técnico(a) de Recursos Humanos / Secretaria${occupiedDmeCargos['tecnico_recursos_humanos']?.occupied ? ' (Já Ocupado)' : ''}`,
              },
              {
                value: 'diretor_municipal',
                label: 'Director(a) Municipal da Educação (Já Ocupado)',
                disabled: true,
              },
              {
                value: 'admin_sistema',
                label: 'Administrador(a) Geral do Sistema Sigre (Já Ocupado)',
                disabled: true,
              },
            ]}
          />

          <NativeOutlinedInput
            label="Nome Completo"
            required
            value={newStaffName}
            onChange={(e) => setNewStaffName(e.target.value)}
            placeholder="Ex: Dra. Helena Sebastião"
          />

          <NativeOutlinedInput
            label="Repartição / Gabinete"
            value={newStaffDept}
            onChange={(e) => setNewStaffDept(e.target.value)}
            placeholder="Ex: Repartição de Inspecção Escolar"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <NativeOutlinedInput
                type="email"
                label="E-mail Institucional"
                required
                value={newStaffEmail}
                onChange={(e) => setNewStaffEmail(e.target.value)}
                onBlur={() => setNewStaffEmail((prev) => normalizeEmailInput(prev))}
                placeholder="nome@sigre.edu.ao"
              />
              <EmailLiveGuide
                value={newStaffEmail}
                required
                onApplySuggestion={(nextEmail) => setNewStaffEmail(nextEmail)}
              />
            </div>
            <div>
              <NativeOutlinedInput
                type="tel"
                label="Telefone"
                value={newStaffPhone}
                onChange={(e) => setNewStaffPhone(autoStandardizeAngolaPhoneOnChange(e.target.value, newStaffPhone))}
                onBlur={() => setNewStaffPhone((prev) => normalizeAngolaPhoneInput(prev))}
                placeholder="+244 9XX XXX XXX"
              />
              <AngolaPhoneLiveGuide
                value={newStaffPhone}
                onApplyFormatted={(formatted) => setNewStaffPhone(formatted)}
              />
            </div>
          </div>

          <NativeOutlinedInput
            type="password"
            label="Palavra-passe Inicial (Opcional)"
            value={newStaffPassword}
            onChange={(e) => setNewStaffPassword(e.target.value)}
            placeholder="Mínimo 6 caracteres"
            helperText="Deixe vazio se o funcionário já possuir conta."
          />
        </form>
      </ModalShell>

      {/* Modal: Alterar Cargo de Funcionário da DME */}
      <ModalShell
        isOpen={Boolean(editingDmeMember)}
        onClose={() => setEditingDmeMember(null)}
        title="Alterar Cargo na DME"
        subtitle={editingDmeMember?.name || ''}
        icon="work"
        maxWidthClass="max-w-md"
        footer={
          <NativeActionButtons direction="row" className="sm:w-auto">
            <NativeActionButton
              variant="outlined"
              disabled={isUpdatingMemberCargo}
              onClick={() => setEditingDmeMember(null)}
              className="min-h-[44px]"
            >
              Cancelar
            </NativeActionButton>
            <NativeActionButton
              variant="primary"
              icon={<Check className="w-4 h-4" />}
              busy={isUpdatingMemberCargo}
              busyLabel="A actualizar..."
              onClick={handleConfirmEditMemberCargo}
              className="min-h-[44px]"
            >
              Guardar Cargo
            </NativeActionButton>
          </NativeActionButtons>
        }
      >
        <div className="space-y-4 pt-1">
          <NativeOutlinedSelect
            label="Novo Cargo Funcional na Direcção Municipal"
            value={editMemberRole}
            onChange={(e) => setEditMemberRole(e.target.value as AdminStaffRole)}
            options={[
              { value: 'chefe_reparticao', label: 'Chefe de Repartição / Ensino Geral' },
              { value: 'inspetor_escolar', label: 'Inspector(a) Escolar Municipal' },
              { value: 'tecnico_estatistica', label: 'Técnico(a) de Planeamento e Estatística' },
              { value: 'tecnico_recursos_humanos', label: 'Técnico(a) de Recursos Humanos / Secretaria' },
            ]}
          />

          <div className="p-4 rounded-[16px] bg-[#F3F5F8] text-xs space-y-1">
            <p className="font-semibold text-[#1F1F1F]">{ADMIN_CARGO_PROFILES[editMemberRole].department}</p>
            <p className="text-[#5F6368] leading-relaxed">{ADMIN_CARGO_PROFILES[editMemberRole].accessScope}</p>
          </div>
        </div>
      </ModalShell>
    </div>
  );
};
