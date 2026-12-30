import React, { useState, useEffect, useMemo } from 'react';
import { Users, ShieldCheck, Edit3, School, GraduationCap, Download } from 'lucide-react';
import { Hero } from '../../Hero';
import { ProfilePhotoUploader } from '../../ProfilePhotoUploader';
import { ProfileOptionsSection, UserProfileData } from '../../profile/ProfileOptionsSection';
import { ConcentricRingsChart } from '../../charts/SigreCharts';
import { AccessDeniedGuard } from '../../common/AccessDeniedGuard';
import { PersonalSignatureCard } from '../../shared/PersonalSignatureCard';
import {
  resolveSignatureForUser,
  resolveSignatureProfileScope,
  savePersonalSignatureRecord,
} from '../../../utils/signatureRegistry';
import { directorProfileData as initialProfile } from '../../../data/directorData';
import { syncUpdatedUserProfileAcrossSystem } from '../../../utils/authApprovalStorage';
import type { DirectorProfileInfo, UserAccount } from '../../../types';
import { VerifiedBadge } from '../../ui/VerifiedBadge';
import { getUnifiedSystemDataset, filterDatasetForSchoolDirector } from '../../../utils/systemDataset';
import { countRealActiveTeachers, countRealActiveTurmas } from '../../../utils/networkCounts';
import { ModalShell } from '../../ui/SigrePrimitives';
import {
  GroupedActionList,
  NativeActionButton,
  NativeActionButtons,
  NativeOutlinedInput,
} from '../../mobile-native';
import {
  autoStandardizeAngolaPhoneOnChange,
  normalizeAngolaPhoneInput,
  normalizeEmailInput,
} from '../../../utils/smartFieldHelpers';
import { AngolaPhoneLiveGuide, EmailLiveGuide } from '../../ui/SmartFieldGuides';

interface DirectorProfilePageProps {
  onOpenGetStarted: () => void;
  isLoggedIn?: boolean;
  currentUser?: UserAccount | null;
  onOpenSettings?: () => void;
  onNavigateToOwnProfile?: () => void;
  onBackToHome?: () => void;
  onLogout?: () => void;
  onUpdateCurrentUser?: (updated: Partial<UserAccount>) => void;
  initialTab?: 'visao-geral' | 'configuracoes';
  focusZone?: boolean;
  settingsTrigger?: number;
}

type ExtendedDirectorProfile = DirectorProfileInfo & {
  roleTitle?: string;
  biNumber?: string;
  agentNumber?: string;
  birthDate?: string;
  gender?: string;
  address?: string;
  emergencyContact?: string;
  emergencyPhone?: string;
};

const STORAGE_KEY_DIRECTOR = 'ucore_director_profile';

export const DirectorProfilePage: React.FC<DirectorProfilePageProps> = ({
  onOpenGetStarted,
  isLoggedIn,
  currentUser,
  onOpenSettings,
  onNavigateToOwnProfile,
  onBackToHome,
  onLogout,
  onUpdateCurrentUser,
  initialTab,
  focusZone,
  settingsTrigger,
}) => {
  // 1. Strict Security Guard: User can NEVER enter or modify someone else's profile
  if (currentUser && currentUser.role !== 'diretor') {
    return (
      <AccessDeniedGuard
        currentUser={currentUser}
        attemptedView="diretor-perfil"
        reason={`A sua conta (${currentUser.firstName}, ${currentUser.role.toUpperCase()}) não tem permissão para aceder ao Perfil da Direção Escolar. Cada utilizador tem acesso estrito e exclusivo apenas ao seu próprio perfil.`}
        onNavigateToOwnProfile={onNavigateToOwnProfile || (() => {})}
        onBackToHome={onBackToHome || (() => {})}
        onLogout={onLogout || (() => {})}
      />
    );
  }

  const [activeTab, setActiveTab] = useState<'visao-geral' | 'configuracoes'>(
    initialTab || 'visao-geral'
  );

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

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

  const userStorageKey = currentUser?.id
    ? `${STORAGE_KEY_DIRECTOR}_${currentUser.id}`
    : STORAGE_KEY_DIRECTOR;

  const loadDirectorProfile = (user?: UserAccount | null): ExtendedDirectorProfile => {
    const key = user?.id ? `${STORAGE_KEY_DIRECTOR}_${user.id}` : STORAGE_KEY_DIRECTOR;
    const base: ExtendedDirectorProfile = {
      ...initialProfile,
      name: user ? `${user.firstName} ${user.lastName}`.trim() : initialProfile.name,
      email: user?.email || initialProfile.email,
      phone: user?.phone || initialProfile.phone,
      schoolName: user?.schoolName || initialProfile.schoolName,
      avatar: user?.avatar || user?.avatarUrl || initialProfile.avatar,
      roleTitle: user?.cargoTitle || 'Director Geral, Gestão Escolar',
      biNumber: user?.biNumber || '',
      agentNumber: user?.numeroMecanograficoOuNif || '',
      address: 'Quêssua, Malanje',
    };
    try {
      const saved = localStorage.getItem(key) || localStorage.getItem(STORAGE_KEY_DIRECTOR);
      if (saved) {
        const parsed = JSON.parse(saved);
        return { ...base, ...parsed };
      }
    } catch {
      // fallback
    }
    return base;
  };

  const [profile, setProfile] = useState<ExtendedDirectorProfile>(() =>
    loadDirectorProfile(currentUser)
  );

  useEffect(() => {
    if (!currentUser) return;
    setProfile(loadDirectorProfile(currentUser));
  }, [currentUser?.id]);

  const schoolRingMetrics = useMemo(() => {
    const raw = getUnifiedSystemDataset();
    const scoped = filterDatasetForSchoolDirector(
      raw,
      currentUser?.schoolId,
      currentUser?.schoolName || profile.schoolName
    );
    const liveStudents = scoped.students.length || profile.studentsCount || 0;
    const liveTeachers = countRealActiveTeachers(scoped.teachers) || profile.teachersCount || 0;
    const turmasInfo = countRealActiveTurmas(scoped.teachers, scoped.students, {
      schools: scoped.schools,
    });
    const liveTurmas = turmasInfo.activeTurmasCount || profile.turmasCount || 0;
    const declaredTurmas = turmasInfo.declaredTurmasCount || Number(profile.turmasCount) || 0;
    const rooms = scoped.schools.reduce((sum, s) => sum + (Number(s.roomsCount) || 0), 0) || Number(profile.roomsCount) || 0;

    // Rácios reais: alunos face à capacidade de salas (~35 alunos/sala), docentes por turma activa, e turmas formadas vs capacidade
    const alunosPct = rooms > 0
      ? Math.min(100, Math.round((liveStudents / (rooms * 35)) * 100))
      : liveStudents > 0 ? 100 : 0;
    const docentesPct = liveTurmas > 0
      ? Math.min(100, Math.round((liveTeachers / liveTurmas) * 100))
      : rooms > 0
        ? Math.min(100, Math.round((liveTeachers / rooms) * 100))
        : 0;
    const turmasPct = rooms > 0
      ? Math.min(100, Math.round((liveTurmas / rooms) * 100))
      : declaredTurmas > 0
        ? Math.min(100, Math.round((liveTurmas / declaredTurmas) * 100))
        : 0;

    return { liveStudents, alunosPct, docentesPct, turmasPct };
  }, [currentUser?.schoolId, currentUser?.schoolName, profile.schoolName, profile.studentsCount, profile.teachersCount, profile.turmasCount, profile.roomsCount]);

  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(profile.name);
  const [editPhone, setEditPhone] = useState(profile.phone);
  const [editEmail, setEditEmail] = useState(profile.email);
  const [editBiNumber, setEditBiNumber] = useState(profile.biNumber || '');
  const [editAgentNumber, setEditAgentNumber] = useState(profile.agentNumber || '');
  const [editSchoolName, setEditSchoolName] = useState(profile.schoolName);
  const [editPeriods, setEditPeriods] = useState(String(profile.periods || 2));
  const [editClassesCount, setEditClassesCount] = useState(String(profile.classesCount || 9));
  const [editRoomsCount, setEditRoomsCount] = useState(String(profile.roomsCount || 12));
  const [editTurmasCount, setEditTurmasCount] = useState(String(profile.turmasCount || 18));

  const openEditModal = () => {
    setEditName(profile.name);
    setEditPhone(profile.phone);
    setEditEmail(profile.email);
    setEditBiNumber(profile.biNumber || '');
    setEditAgentNumber(profile.agentNumber || '');
    setEditSchoolName(profile.schoolName);
    setEditPeriods(String(profile.periods || 2));
    setEditClassesCount(String(profile.classesCount || 9));
    setEditRoomsCount(String(profile.roomsCount || 12));
    setEditTurmasCount(String(profile.turmasCount || 18));
    setIsEditing(true);
  };

  const persistProfile = (updated: ExtendedDirectorProfile) => {
    setProfile(updated);
    try {
      localStorage.setItem(userStorageKey, JSON.stringify(updated));
      localStorage.setItem(STORAGE_KEY_DIRECTOR, JSON.stringify(updated));
    } catch {
      // ignore
    }
    const syncedPatch = syncUpdatedUserProfileAcrossSystem(currentUser, {
      name: updated.name,
      email: updated.email,
      phone: updated.phone,
      roleTitle: updated.roleTitle,
      biNumber: updated.biNumber,
      agentNumber: updated.agentNumber,
      schoolName: updated.schoolName,
      avatar: updated.avatar,
      birthDate: updated.birthDate,
      gender: updated.gender,
      address: updated.address,
      emergencyContact: updated.emergencyContact,
      emergencyPhone: updated.emergencyPhone,
      ...(updated.signatureDataUrl !== undefined ? { signatureDataUrl: updated.signatureDataUrl } : {}),
      ...(updated.autoApplySignatureOnPdf !== undefined ? { autoApplySignatureOnPdf: updated.autoApplySignatureOnPdf } : {}),
    });
    onUpdateCurrentUser?.(syncedPatch);
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const updated: ExtendedDirectorProfile = {
      ...profile,
      name: editName.trim() || profile.name,
      phone: editPhone.trim() || profile.phone,
      email: editEmail.trim() || profile.email,
      biNumber: editBiNumber.trim() || profile.biNumber,
      agentNumber: editAgentNumber.trim() || profile.agentNumber,
      schoolName: editSchoolName.trim() || profile.schoolName,
      periods: Number(editPeriods) || profile.periods,
      classesCount: Number(editClassesCount) || profile.classesCount,
      roomsCount: Number(editRoomsCount) || profile.roomsCount,
      turmasCount: Number(editTurmasCount) || profile.turmasCount,
    };
    persistProfile(updated);
    setIsEditing(false);
  };

  const handlePhotoChange = (newPhoto: string | null) => {
    const updated: ExtendedDirectorProfile = {
      ...profile,
      avatar: newPhoto || undefined,
    };
    persistProfile(updated);
  };

  const handleUpdateDirectorUser = (updated: Partial<UserProfileData>) => {
    const next: ExtendedDirectorProfile = {
      ...profile,
      name: updated.name !== undefined ? updated.name : profile.name,
      email: updated.email !== undefined ? updated.email : profile.email,
      phone: updated.phone !== undefined ? updated.phone : profile.phone,
      roleTitle: updated.roleTitle !== undefined ? updated.roleTitle : profile.roleTitle,
      avatar: updated.avatar !== undefined ? (updated.avatar || undefined) : profile.avatar,
      schoolName: updated.schoolName !== undefined ? updated.schoolName : profile.schoolName,
      biNumber: updated.biNumber !== undefined ? updated.biNumber : profile.biNumber,
      agentNumber: updated.agentNumber !== undefined ? updated.agentNumber : profile.agentNumber,
      birthDate: updated.birthDate !== undefined ? updated.birthDate : profile.birthDate,
      gender: updated.gender !== undefined ? updated.gender : profile.gender,
      address: updated.address !== undefined ? updated.address : profile.address,
      emergencyContact:
        updated.emergencyContact !== undefined ? updated.emergencyContact : profile.emergencyContact,
      emergencyPhone:
        updated.emergencyPhone !== undefined ? updated.emergencyPhone : profile.emergencyPhone,
    };
    persistProfile(next);
  };

  const handleExportSchoolBackup = () => {
    try {
      const readKey = (k: string) => {
        try {
          const raw = localStorage.getItem(k);
          return raw ? JSON.parse(raw) : null;
        } catch {
          return null;
        }
      };
      const schoolBackup = {
        exportedAt: new Date().toISOString(),
        exportedBy: profile.name,
        schoolName: profile.schoolName,
        directorProfile: profile,
        teachers: readKey('ucore_director_teachers') || [],
        students: readKey('ucore_director_students') || readKey('ucore_registered_students_v2') || [],
        classes: readKey('ucore_director_classes') || [],
        rooms: readKey('ucore_director_rooms') || [],
        miniPautas: readKey('ucore_teacher_mini_pautas_v2') || [],
        attendanceRecords: readKey('ucore_director_attendance') || [],
        attendanceDiaryNotes: readKey('ucore_attendance_diary_notes') || {},
      };
      const blob = new Blob([JSON.stringify(schoolBackup, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeSchoolSlug = (profile.schoolName || 'escola')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-');
      a.href = url;
      a.download = `copia-seguranca-${safeSchoolSlug}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  };

  return (
    <div id="director-profile-page" className="w-full min-h-screen bg-[#FFFFFF]">
      {/* Hero: "Perfil do Director" */}
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        isLoggedIn={isLoggedIn}
        customTitle="Perfil do Director"
        customSubtitle=""
        onBack={onBackToHome}
      />

      {/* Clean MD3 Underline Tab Bar (non-sticky, no collision with header) */}
      <div className="bg-[#FFFFFF] border-b border-[#E1E3E8]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Secções do perfil da direcção"
            className="flex items-center gap-6 overflow-x-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'visao-geral'}
              onClick={() => setActiveTab('visao-geral')}
              className={`relative min-h-[44px] px-1 inline-flex items-center text-[14px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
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
              className={`relative min-h-[44px] px-1 inline-flex items-center text-[14px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'configuracoes'
                  ? 'text-[#E05A4F]'
                  : 'text-[#5F6368] hover:text-[#1F1F1F]'
              }`}
            >
              <span>Configurações</span>
              {activeTab === 'configuracoes' && (
                <span className="absolute bottom-0 left-0 right-0 h-[3px] rounded-t-full bg-[#E05A4F]" />
              )}
            </button>
          </div>
          <span className="hidden sm:inline-flex items-center px-3 py-1 rounded-full bg-[#F3F5F8] text-[12px] font-medium text-[#5F6368] truncate max-w-xs">
            {profile.schoolName}
          </span>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 md:pb-10">
        {activeTab === 'visao-geral' && (
          <>
            {/* Mobile Compact Profile + GroupedActionList (< 768px) */}
            <div className="md:hidden space-y-5 mb-6">
              <div className="rounded-[16px] bg-[#FFFFFF] border border-[#E1E3E8] p-4 space-y-4">
                <div className="flex items-center gap-3.5">
                  <ProfilePhotoUploader
                    id="director-photo-uploader-mobile"
                    photo={profile.avatar}
                    onPhotoChange={handlePhotoChange}
                    fallbackIcon={<Users className="w-7 h-7 text-[#E05A4F]" strokeWidth={2} />}
                    shape="circle"
                    badgePosition="bottom-right"
                    className="w-16 h-16 bg-[#F3F5F8] text-[#1F1F1F] rounded-full ring-1 ring-[#E1E3E8] flex items-center justify-center shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#F3F5F8] text-[#5F6368] text-[11px] font-semibold">
                      {profile.roleTitle || 'Director Geral'}
                    </span>
                    <h3 className="text-[16px] font-semibold text-[#1F1F1F] mt-1 inline-flex items-center gap-1.5 flex-wrap">
                      <span>{profile.name}</span>
                      <VerifiedBadge
                        entity={currentUser}
                        category={
                          currentUser?.schoolRole &&
                          ['subdiretor_pedagogico', 'subdiretor_administrativo', 'coordenador_pedagogico', 'secretario_escolar'].includes(
                            currentUser.schoolRole
                          )
                            ? 'subdirector'
                            : 'director'
                        }
                        size={18}
                        showLabel
                      />
                    </h3>
                    <p className="text-[12px] text-[#5F6368] truncate">{profile.email}</p>
                    <p className="text-[12px] font-mono text-[#5F6368]">B.I. {profile.biNumber || '—'}</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-3 border-t border-[#E1E3E8]">
                  <button
                    type="button"
                    onClick={openEditModal}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 bg-[#E05A4F] text-white px-3 rounded-full text-[13px] font-semibold cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Actualizar</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportSchoolBackup}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 bg-[#F3F5F8] text-[#1F1F1F] px-3 rounded-full text-[13px] font-semibold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#5F6368]" />
                    <span>Cópia JSON</span>
                  </button>
                </div>
              </div>

              <div className="rounded-[16px] bg-[#FFFFFF] border border-[#E1E3E8] p-4">
                <ConcentricRingsChart
                  size={168}
                  showLegend={true}
                  centerValue={String(schoolRingMetrics.liveStudents)}
                  centerLabel="Alunos"
                  rings={[
                    { label: 'Alunos', value: schoolRingMetrics.alunosPct, icon: 'school', color: '#E05A4F' },
                    { label: 'Docentes', value: schoolRingMetrics.docentesPct, icon: 'groups', color: '#1F1F1F' },
                    { label: 'Turmas', value: schoolRingMetrics.turmasPct, icon: 'book_2', color: '#5F6368' },
                  ]}
                />
              </div>

              <GroupedActionList
                heading="Unidade Escolar"
                items={[
                  {
                    id: 'dir-school-name',
                    title: profile.schoolName,
                    subtitle: 'Rede Pública · Unidade Central Sigre',
                    icon: <School className="w-4 h-4" />,
                  },
                  {
                    id: 'dir-students-teachers',
                    title: `${profile.studentsCount} alunos · ${profile.teachersCount} professores`,
                    subtitle: 'Efectivo escolar e quadro docente activo',
                    icon: <GraduationCap className="w-4 h-4" />,
                  },
                  {
                    id: 'dir-capacity',
                    title: `${profile.roomsCount} salas · ${profile.turmasCount} turmas`,
                    subtitle: `${profile.periods} períodos · ${profile.classesCount} classes`,
                    icon: <Users className="w-4 h-4" />,
                  },
                  {
                    id: 'dir-phone',
                    title: profile.phone || 'Sem telefone',
                    subtitle: 'Linha directa da direcção',
                    icon: 'call',
                  },
                ]}
              />

              <GroupedActionList
                heading="Acções da Direcção"
                items={[
                  {
                    id: 'dir-action-edit',
                    title: 'Editar perfil e dados da escola',
                    subtitle: 'Capacidade, contactos e identificação',
                    icon: <Edit3 className="w-4 h-4" />,
                    showChevron: true,
                    onClick: openEditModal,
                  },
                  {
                    id: 'dir-action-security',
                    title: 'Palavra-passe e configurações',
                    subtitle: 'Gerir credenciais e segurança da conta',
                    icon: <ShieldCheck className="w-4 h-4" />,
                    showChevron: true,
                    onClick: () => {
                      setActiveTab('configuracoes');
                      setTimeout(() => document.getElementById('zona-dados-senha')?.scrollIntoView({ behavior: 'smooth' }), 100);
                    },
                  },
                ]}
              />
            </div>

            {/* Desktop Bento Layout (>= 768px) */}
            <div className="hidden md:block space-y-5 mb-8">
            {/* Bento Row 1 (7/5): Identidade do Director | ConcentricRingsChart */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              <div className="lg:col-span-7 bg-[#FFFFFF] rounded-[20px] p-6 sm:p-7 border border-[#E1E3E8] flex flex-col sm:flex-row sm:items-center justify-between gap-6">
                <div className="flex flex-col sm:flex-row sm:items-center gap-5 min-w-0">
                  <ProfilePhotoUploader
                    id="director-photo-uploader"
                    photo={profile.avatar}
                    onPhotoChange={handlePhotoChange}
                    fallbackIcon={<Users className="w-8 h-8 text-[#E05A4F]" strokeWidth={2} />}
                    shape="circle"
                    badgePosition="bottom-right"
                    className="w-24 h-24 bg-[#F3F5F8] text-[#1F1F1F] rounded-full ring-1 ring-[#E1E3E8] flex items-center justify-center shrink-0"
                  />
                  <div className="min-w-0 space-y-1.5">
                    <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#FDECEB] text-[#C94237] text-[11px] font-semibold">
                      {profile.roleTitle || 'Director Geral da Instituição'}
                    </span>
                    <h3 className="text-2xl font-semibold tracking-tight text-[#1F1F1F] break-words inline-flex items-center gap-2 flex-wrap">
                      <span>{profile.name}</span>
                      <VerifiedBadge
                        entity={currentUser}
                        category={
                          currentUser?.schoolRole &&
                          ['subdiretor_pedagogico', 'subdiretor_administrativo', 'coordenador_pedagogico', 'secretario_escolar'].includes(
                            currentUser.schoolRole
                          )
                            ? 'subdirector'
                            : 'director'
                        }
                        size={20}
                        showLabel
                      />
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#5F6368]">
                      <span className="truncate">{profile.email}</span>
                      <span className="font-mono text-[#1F1F1F]">B.I. {profile.biNumber || '—'}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <NativeActionButton
                    variant="primary"
                    icon={<Edit3 className="w-3.5 h-3.5" />}
                    onClick={openEditModal}
                    className="min-h-[44px] px-4 text-[13px]"
                  >
                    Actualizar Dados
                  </NativeActionButton>
                  <NativeActionButton
                    variant="outlined"
                    icon={<Download className="w-3.5 h-3.5" />}
                    onClick={handleExportSchoolBackup}
                    className="min-h-[44px] px-4 text-[13px]"
                    title="Guardar cópia de segurança completa da escola"
                  >
                    Cópia
                  </NativeActionButton>
                </div>
              </div>

              <div className="lg:col-span-5 bg-[#FFFFFF] rounded-[20px] p-5 sm:p-6 border border-[#E1E3E8] flex flex-col justify-center">
                <ConcentricRingsChart
                  size={184}
                  showLegend={true}
                  centerValue={String(schoolRingMetrics.liveStudents)}
                  centerLabel="Alunos"
                  rings={[
                    { label: 'Alunos', value: schoolRingMetrics.alunosPct, icon: 'school', color: '#E05A4F' },
                    { label: 'Docentes', value: schoolRingMetrics.docentesPct, icon: 'groups', color: '#1F1F1F' },
                    { label: 'Turmas', value: schoolRingMetrics.turmasPct, icon: 'book_2', color: '#5F6368' },
                  ]}
                />
              </div>
            </div>

            {/* Right Column: Informações da Unidade Escolar & Métricas Principais */}
            <div className="lg:col-span-12 flex flex-col justify-between gap-6">
              <div className="bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-[#E1E3E8]">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-full bg-[#FDECEB] text-[#E05A4F] flex items-center justify-center font-bold">
                      <School className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-[#1F1F1F]">
                        Informações da Unidade Escolar
                      </h3>
                      <p className="text-xs text-[#5F6368]">
                        Dados estruturais e capacidade da instituição
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold px-3 py-1 rounded-full bg-[#F3F5F8] text-[#1F1F1F]">
                    Unidade Central Sigre
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-y-4 gap-x-4">
                  {/* 1. Nome da Escola */}
                  <div className="flex flex-col">
                    <span className="text-xs font-medium text-[#5F6368] mb-1">
                      Nome da Escola
                    </span>
                    <span className="text-sm font-bold text-[#1F1F1F] leading-snug break-words">
                      {profile.schoolName}
                    </span>
                    <span className="text-xs text-[#5F6368] mt-0.5">
                      Rede Pública
                    </span>
                  </div>

                  {/* 2. Períodos */}
                  <div className="flex flex-col">
                    <span className="text-xs font-medium text-[#5F6368] mb-1">
                      Períodos
                    </span>
                    <span className="text-sm font-bold text-[#1F1F1F] leading-snug">
                      {profile.periods}
                    </span>
                    <span className="text-xs text-[#5F6368] mt-0.5">
                      Regular / Diurno
                    </span>
                  </div>

                  {/* 3. Classes */}
                  <div className="flex flex-col">
                    <span className="text-xs font-medium text-[#5F6368] mb-1">
                      Classes
                    </span>
                    <span className="text-sm font-bold text-[#1F1F1F] leading-snug">
                      {profile.classesCount}
                    </span>
                    <span className="text-xs text-[#5F6368] mt-0.5">
                      1ª à 9ª Classe
                    </span>
                  </div>

                  {/* 4. Salas */}
                  <div className="flex flex-col">
                    <span className="text-xs font-medium text-[#5F6368] mb-1">
                      Salas
                    </span>
                    <span className="text-sm font-bold text-[#1F1F1F] leading-snug">
                      {profile.roomsCount}
                    </span>
                    <span className="text-xs text-[#5F6368] mt-0.5">
                      Salas Activas
                    </span>
                  </div>

                  {/* 5. Telefone */}
                  <div className="flex flex-col">
                    <span className="text-xs font-medium text-[#5F6368] mb-1">
                      Telefone
                    </span>
                    <span className="text-xs sm:text-sm font-bold text-[#1F1F1F] leading-snug">
                      {profile.phone}
                    </span>
                    <span className="text-xs text-[#5F6368] mt-0.5">
                      Linha Directa
                    </span>
                  </div>

                  {/* 6. Turmas */}
                  <div className="flex flex-col">
                    <span className="text-xs font-medium text-[#5F6368] mb-1">
                      Turmas
                    </span>
                    <span className="text-sm font-bold text-[#1F1F1F] leading-snug">
                      {profile.turmasCount}
                    </span>
                    <span className="text-xs text-[#5F6368] mt-0.5">
                      Turmas Formadas
                    </span>
                  </div>
                </div>
              </div>

              {/* Bottom Row: 2 Métricas Principais (Alunos & Professores) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div className="bg-[#F3F5F8] rounded-[20px] border border-[#E1E3E8] p-6 flex flex-col justify-between min-h-[140px]">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-9 h-9 rounded-full bg-[#FFFFFF] text-[#E05A4F] flex items-center justify-center">
                        <GraduationCap className="w-4 h-4" />
                      </div>
                      <span className="text-xs font-medium text-[#5F6368]">
                        N.º de Alunos
                      </span>
                    </div>
                    <span className="text-[11px] font-semibold text-[#1F1F1F] bg-[#FFFFFF] px-2.5 py-0.5 rounded-full">
                      Corpo Discente
                    </span>
                  </div>

                  <div className="my-2">
                    <div className="text-3xl sm:text-4xl font-bold text-[#1F1F1F] tabular-nums">
                      {profile.studentsCount}
                    </div>
                    <p className="text-xs text-[#5F6368] mt-1 font-medium">
                      Alunos matriculados e regularizados na rede
                    </p>
                  </div>

                  <div className="pt-2 border-t border-[#E1E3E8] text-[11px] text-[#5F6368] flex items-center justify-between">
                    <span>Abrangência</span>
                    <span className="font-semibold text-[#1F1F1F]">1ª à 9ª Classe</span>
                  </div>
                </div>

                <div className="bg-[#F3F5F8] rounded-[20px] border border-[#E1E3E8] p-6 flex flex-col justify-between min-h-[140px]">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-9 h-9 rounded-full bg-[#FFFFFF] text-[#E05A4F] flex items-center justify-center">
                        <Users className="w-4 h-4" />
                      </div>
                      <span className="text-xs font-medium text-[#5F6368]">
                        N.º de Professores
                      </span>
                    </div>
                    <span className="text-[11px] font-semibold text-[#1F1F1F] bg-[#FFFFFF] px-2.5 py-0.5 rounded-full">
                      Quadro Docente
                    </span>
                  </div>

                  <div className="my-2">
                    <div className="text-3xl sm:text-4xl font-bold text-[#1F1F1F] tabular-nums">
                      {profile.teachersCount}
                    </div>
                    <p className="text-xs text-[#5F6368] mt-1 font-medium">
                      Docentes activos em regime lectivo integral
                    </p>
                  </div>

                  <div className="pt-2 border-t border-[#E1E3E8] text-[11px] text-[#5F6368] flex items-center justify-between">
                    <span>Estatuto</span>
                    <span className="font-semibold text-[#1F1F1F]">Especialistas & Regentes</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
          </>
        )}

        {/* Profile Options and Settings (Account, Preferences, Security) */}
        <div id="zona-dados-senha" className="my-6 scroll-mt-24">
          <div className="mb-4 max-w-xl mx-auto">
            <h3 className="text-xl font-bold text-[#1F1F1F] tracking-tight">
              Dados e Palavra-passe
            </h3>
          </div>
          <ProfileOptionsSection
            user={{
              name: profile.name,
              email: profile.email,
              phone: profile.phone,
              roleTitle: profile.roleTitle || 'Director Geral, Gestão Escolar',
              avatar: profile.avatar,
              schoolName: profile.schoolName,
              biNumber: profile.biNumber || '007294102ME048',
              agentNumber: profile.agentNumber || 'DIR-AG-2026',
              birthDate: profile.birthDate,
              gender: profile.gender,
              address: profile.address || 'Bairro Sede, Quêssua, Malanje',
              emergencyContact: profile.emergencyContact,
              emergencyPhone: profile.emergencyPhone,
            }}
            onUpdateUser={handleUpdateDirectorUser}
          />
          <div className="mt-6 max-w-2xl mx-auto">
            {(() => {
              const resolved = resolveSignatureForUser({
                ...currentUser,
                signatureDataUrl: profile.signatureDataUrl ?? currentUser?.signatureDataUrl,
                autoApplySignatureOnPdf:
                  profile.autoApplySignatureOnPdf !== undefined
                    ? profile.autoApplySignatureOnPdf
                    : currentUser?.autoApplySignatureOnPdf,
              });
              return (
                <PersonalSignatureCard
                  profileScope={resolveSignatureProfileScope(currentUser)}
                  signerName={
                    profile.name ||
                    `${currentUser?.firstName || ''} ${currentUser?.lastName || ''}`.trim() ||
                    'Director(a) de Escola'
                  }
                  signerRoleLabel={`${profile.roleTitle || 'Director(a) de Escola'}${profile.schoolName ? ` — ${profile.schoolName}` : ''}`}
                  signatureDataUrl={resolved.dataUrl}
                  autoApplySignatureOnPdf={resolved.autoApply}
                  onSave={async ({ signatureDataUrl, autoApplySignatureOnPdf }) => {
                    savePersonalSignatureRecord(
                      {
                        ...currentUser,
                        schoolName: profile.schoolName || currentUser?.schoolName,
                        role: 'diretor',
                      },
                      { signatureDataUrl, autoApplySignatureOnPdf }
                    );
                    persistProfile({
                      ...profile,
                      signatureDataUrl: signatureDataUrl ?? '',
                      autoApplySignatureOnPdf,
                    });
                  }}
                />
              );
            })()}
          </div>
        </div>

        {/* Institutional Mission & Governance Note */}
        <div className="bg-[#F3F5F8] rounded-[20px] border border-[#E1E3E8] p-4 md:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mt-8">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#FDECEB] text-[#E05A4F] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-semibold text-[#1F1F1F]">
                Direcção Municipal da Educação do Quêssua
              </h4>
              <p className="text-xs text-[#5F6368]">
                Priorizamos a melhor organização da Educação
              </p>
            </div>
          </div>
          <div className="text-xs font-semibold text-[#1F1F1F] bg-[#FFFFFF] border border-[#E1E3E8] px-4 py-2 rounded-full">
            Ano Lectivo 2026
          </div>
        </div>
      </div>

      {/* Edit Profile & School Registration Modal */}
      <ModalShell
        isOpen={isEditing}
        onClose={() => setIsEditing(false)}
        title="Editar Perfil e Registo da Escola"
        subtitle="Altere o nome do director, contactos, documentos ou capacidade da unidade escolar."
        icon="edit"
        size="sm"
        footer={
          <NativeActionButtons direction="row" className="sm:w-auto">
            <NativeActionButton
              variant="outlined"
              onClick={() => setIsEditing(false)}
              className="min-h-[44px]"
            >
              Cancelar
            </NativeActionButton>
            <NativeActionButton
              variant="primary"
              type="submit"
              form="director-profile-edit-form"
              className="min-h-[44px]"
            >
              Guardar Alterações
            </NativeActionButton>
          </NativeActionButtons>
        }
      >
        <form id="director-profile-edit-form" onSubmit={handleSaveProfile} className="space-y-4 pt-1">
          <NativeOutlinedInput
            label="Nome Completo do Director"
            required
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <NativeOutlinedInput
                label="Telefone Institucional"
                type="tel"
                placeholder="+244 9XX XXX XXX"
                value={editPhone}
                onChange={(e) => setEditPhone(autoStandardizeAngolaPhoneOnChange(e.target.value, editPhone))}
                onBlur={() => setEditPhone((prev) => normalizeAngolaPhoneInput(prev))}
              />
              <AngolaPhoneLiveGuide
                value={editPhone}
                onApplyFormatted={(formatted) => setEditPhone(formatted)}
              />
            </div>
            <div>
              <NativeOutlinedInput
                label="E-mail Institucional"
                type="email"
                required
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                onBlur={() => setEditEmail((prev) => normalizeEmailInput(prev))}
              />
              <EmailLiveGuide
                value={editEmail}
                required
                onApplySuggestion={(nextEmail) => setEditEmail(nextEmail)}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <NativeOutlinedInput
              label="N.º do Bilhete de Identidade (B.I.)"
              value={editBiNumber}
              onChange={(e) => setEditBiNumber(e.target.value.toUpperCase())}
              className="font-mono uppercase"
            />
            <NativeOutlinedInput
              label="N.º de Agente / Mecanográfico"
              value={editAgentNumber}
              onChange={(e) => setEditAgentNumber(e.target.value)}
              className="font-mono"
            />
          </div>
          <NativeOutlinedInput
            label="Nome da Unidade Escolar"
            value={editSchoolName}
            onChange={(e) => setEditSchoolName(e.target.value)}
          />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            <NativeOutlinedInput
              label="Períodos"
              type="number"
              min={1}
              value={editPeriods}
              onChange={(e) => setEditPeriods(e.target.value)}
              className="tabular-nums"
            />
            <NativeOutlinedInput
              label="Classes"
              type="number"
              min={1}
              value={editClassesCount}
              onChange={(e) => setEditClassesCount(e.target.value)}
              className="tabular-nums"
            />
            <NativeOutlinedInput
              label="Salas"
              type="number"
              min={1}
              value={editRoomsCount}
              onChange={(e) => setEditRoomsCount(e.target.value)}
              className="tabular-nums"
            />
            <NativeOutlinedInput
              label="Turmas"
              type="number"
              min={1}
              value={editTurmasCount}
              onChange={(e) => setEditTurmasCount(e.target.value)}
              className="tabular-nums"
            />
          </div>
        </form>
      </ModalShell>
    </div>
  );
};

