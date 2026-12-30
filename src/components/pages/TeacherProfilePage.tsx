import React, { useState, useEffect } from 'react';
import { Phone, ArrowLeft, ArrowRight, Clock, Mail, School, User, Bell, Lock, IdCard, ChevronRight, Settings, Edit3 } from 'lucide-react';
import { initialTeacherData, TeacherData, StudentProfile } from '../../data/teacherData';
import { ProfilePhotoUploader } from '../ProfilePhotoUploader';
import { ProfileOptionsSection, UserProfileData, ProfileModalType } from '../profile/ProfileOptionsSection';
import { AccessDeniedGuard } from '../common/AccessDeniedGuard';
import { PersonalSignatureCard } from '../shared/PersonalSignatureCard';
import {
  resolveSignatureForUser,
  savePersonalSignatureRecord,
} from '../../utils/signatureRegistry';
import { syncUpdatedUserProfileAcrossSystem } from '../../utils/authApprovalStorage';
import { isZeroDisciplinesMarker } from '../../utils/miniPautaStorage';
import { TeacherCompleteProfileCard } from '../profile/TeacherCompleteProfileCard';
import { VerifiedBadge, getVerificationStatus } from '../ui/VerifiedBadge';
import { GroupedActionList, NativeActionButton } from '../mobile-native';
import { safeArray } from '../../utils/gradeDataSanitizer';
import {
  computeTotalWeeklyHours,
  deriveScheduleShiftSummary,
  formatWeeklyHours,
  groupScheduleByDay,
  normalizeTeacherSchedule,
} from '../../utils/teacherSchedule';
import type { UserAccount } from '../../types';

interface TeacherProfilePageProps {
  onBackToStats: () => void;
  onNavigateToClass: () => void;
  teacher?: TeacherData;
  students?: StudentProfile[];
  currentUser?: UserAccount | null;
  onNavigateToOwnProfile?: () => void;
  onBackToHome?: () => void;
  onLogout?: () => void;
  onUpdateTeacher?: (updated: Partial<TeacherData>) => void;
  onUpdateCurrentUser?: (updated: Partial<UserAccount>) => void;
  initialTab?: 'visao-geral' | 'configuracoes';
  focusZone?: boolean;
  settingsTrigger?: number;
}

const STORAGE_KEY_TEACHER_AVATAR = 'ucore_teacher_avatar';
const STORAGE_KEY_TEACHER_DATA = 'ucore_teacher_profile_data';

export const TeacherProfilePage: React.FC<TeacherProfilePageProps> = ({
  onBackToStats,
  onNavigateToClass,
  teacher = initialTeacherData,
  students = [],
  currentUser,
  onNavigateToOwnProfile,
  onBackToHome,
  onLogout,
  onUpdateTeacher,
  onUpdateCurrentUser,
  initialTab,
  focusZone,
  settingsTrigger,
}) => {
  // 1. Strict Security Guard: User can NEVER enter or modify someone else's profile
  if (currentUser && currentUser.role !== 'professor') {
    return (
      <AccessDeniedGuard
        currentUser={currentUser}
        attemptedView="professor-perfil"
        reason={`A sua conta (${currentUser.firstName}, ${currentUser.role.toUpperCase()}) não tem permissão para aceder ao Perfil de Docente. Cada utilizador tem acesso estrito e exclusivo apenas ao seu próprio perfil.`}
        onNavigateToOwnProfile={onNavigateToOwnProfile || (() => {})}
        onBackToHome={onBackToHome || (() => {})}
        onLogout={onLogout || (() => {})}
      />
    );
  }

  const [activeTab, setActiveTab] = useState<'visao-geral' | 'configuracoes'>(initialTab || 'visao-geral');
  const [selectedDay, setSelectedDay] = useState('Todas');
  const [activeModal, setActiveModal] = useState<ProfileModalType>(null);
  const [verificationTick, setVerificationTick] = useState(0);

  useEffect(() => {
    const bump = () => setVerificationTick((t) => t + 1);
    window.addEventListener('ucore-teachers-updated', bump);
    window.addEventListener('sigre-data-synced', bump);
    return () => {
      window.removeEventListener('ucore-teachers-updated', bump);
      window.removeEventListener('sigre-data-synced', bump);
    };
  }, []);

  const teacherVerification = React.useMemo(
    () => (currentUser ? getVerificationStatus(currentUser) : getVerificationStatus(teacher)),
    [currentUser, teacher, verificationTick]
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

  const userAvatarStorageKey = currentUser?.id
    ? `${STORAGE_KEY_TEACHER_AVATAR}_${currentUser.id}`
    : STORAGE_KEY_TEACHER_AVATAR;

  const userDataStorageKey = currentUser?.id
    ? `${STORAGE_KEY_TEACHER_DATA}_${currentUser.id}`
    : STORAGE_KEY_TEACHER_DATA;

  const [teacherAvatar, setTeacherAvatar] = useState<string | null>(() => {
    try {
      return (
        localStorage.getItem(userAvatarStorageKey) ||
        currentUser?.avatar ||
        currentUser?.avatarUrl ||
        teacher.avatar ||
        null
      );
    } catch {
      return currentUser?.avatarUrl || teacher.avatar || null;
    }
  });

  const buildDynamicRoleTitle = () => {
    const hasAssigned =
      Boolean(teacher.turma && teacher.turma !== '---') &&
      Boolean(teacher.classe && teacher.classe !== 'Sem turma atribuída');
    if (hasAssigned) {
      return `Docente Titular (${teacher.classe}, ${teacher.turma})`;
    }
    return currentUser?.cargoTitle || 'Docente sem turma atribuída pela Direção';
  };

  const loadTeacherProfileData = (user?: UserAccount | null): UserProfileData => {
    const key = user?.id ? `${STORAGE_KEY_TEACHER_DATA}_${user.id}` : STORAGE_KEY_TEACHER_DATA;
    const teacherName = user ? `${user.firstName} ${user.lastName}`.trim() : teacher.name;
    const teacherEmail = user?.email || teacher.email || '';
    const school = user?.schoolName || teacher.escola || '';
    const dynamicRoleTitle = buildDynamicRoleTitle();
    const base: UserProfileData = {
      name: teacherName,
      email: teacherEmail,
      phone: user?.phone || teacher.telefone || '',
      roleTitle: dynamicRoleTitle,
      schoolName: school,
      biNumber: user?.biNumber || '006849102ME089',
      agentNumber: user?.numeroMecanograficoOuNif || 'PROF-AG-2026',
      address: 'Bairro Sede, Quêssua, Malanje',
    };
    try {
      const saved = localStorage.getItem(key) || localStorage.getItem(STORAGE_KEY_TEACHER_DATA);
      if (saved) {
        const parsed = JSON.parse(saved);
        return { ...base, ...parsed, roleTitle: dynamicRoleTitle, schoolName: school || parsed.schoolName };
      }
    } catch {
      // ignore
    }
    return base;
  };

  const [teacherProfileData, setTeacherProfileData] = useState<UserProfileData>(() =>
    loadTeacherProfileData(currentUser)
  );

  useEffect(() => {
    if (!currentUser) return;
    setTeacherProfileData(loadTeacherProfileData(currentUser));
  }, [currentUser?.id, teacher.classe, teacher.turma, teacher.sala, teacher.escola, teacher.disciplinas]);

  const handleUpdateTeacherUser = (updated: Partial<UserProfileData>) => {
    const next: UserProfileData = { ...teacherProfileData, ...updated };
    setTeacherProfileData(next);
    try {
      localStorage.setItem(userDataStorageKey, JSON.stringify(next));
      localStorage.setItem(STORAGE_KEY_TEACHER_DATA, JSON.stringify(next));
    } catch {
      // ignore
    }
    if (updated.avatar !== undefined) {
      handlePhotoChange(updated.avatar);
    }
    if (onUpdateTeacher) {
      onUpdateTeacher({
        name: next.name || teacher.name,
        email: next.email || teacher.email,
        telefone: next.phone || teacher.telefone,
        escola: next.schoolName || teacher.escola,
      });
    }
    const syncedPatch = syncUpdatedUserProfileAcrossSystem(currentUser, {
      name: next.name,
      email: next.email,
      phone: next.phone,
      roleTitle: next.roleTitle,
      biNumber: next.biNumber,
      agentNumber: next.agentNumber,
      schoolName: next.schoolName,
      avatar: updated.avatar !== undefined ? (updated.avatar || undefined) : (teacherAvatar || undefined),
      birthDate: next.birthDate,
      gender: next.gender,
      address: next.address,
      emergencyContact: next.emergencyContact,
      emergencyPhone: next.emergencyPhone,
    });
    onUpdateCurrentUser?.(syncedPatch);
  };

  const handlePhotoChange = (newPhoto: string | null) => {
    setTeacherAvatar(newPhoto);
    const next = { ...teacherProfileData, avatar: newPhoto };
    setTeacherProfileData(next);
    try {
      if (newPhoto) {
        localStorage.setItem(userAvatarStorageKey, newPhoto);
      } else {
        localStorage.removeItem(userAvatarStorageKey);
      }
      localStorage.setItem(userDataStorageKey, JSON.stringify(next));
    } catch {
      // ignore
    }
    const syncedPatch = syncUpdatedUserProfileAcrossSystem(currentUser, {
      avatar: newPhoto ?? '',
    });
    onUpdateCurrentUser?.({ ...syncedPatch, avatar: newPhoto || undefined, avatarUrl: newPhoto || undefined });
  };

  // Dynamic calculations from students if available
  const totalAlunos = students.length > 0 ? students.length : teacher.totalAlunos;
  const countMeninas = students.length > 0
    ? students.filter((s) => s.genero === 'F').length
    : 0;
  const countMeninos = students.length > 0
    ? students.filter((s) => s.genero === 'M').length
    : 0;

  const averageAssiduidadeNum = students.length > 0
    ? students.reduce((acc, curr) => acc + (curr.presencaPercent || 0), 0) / students.length
    : 0;
  const averageAssiduidade = averageAssiduidadeNum.toFixed(1).replace('.', ',');

  const liveSchedule = React.useMemo(
    () => normalizeTeacherSchedule(teacher.schedule),
    [teacher.schedule, verificationTick]
  );
  const groupedSchedule = React.useMemo(
    () => groupScheduleByDay(liveSchedule),
    [liveSchedule]
  );
  const totalWeeklyHours = React.useMemo(
    () => computeTotalWeeklyHours(liveSchedule),
    [liveSchedule]
  );
  const shiftSummary = React.useMemo(
    () => deriveScheduleShiftSummary(liveSchedule, teacher.periodo),
    [liveSchedule, teacher.periodo]
  );
  const visibleScheduleSlots = React.useMemo(() => {
    if (selectedDay === 'Todas') return liveSchedule;
    return groupedSchedule.find((g) => g.day === selectedDay)?.items || [];
  }, [selectedDay, liveSchedule, groupedSchedule]);

  useEffect(() => {
    if (selectedDay !== 'Todas' && !groupedSchedule.some((g) => g.day === selectedDay)) {
      setSelectedDay('Todas');
    }
  }, [selectedDay, groupedSchedule]);

  return (
    <main id="teacher-profile-page" className="teacher-profile w-full min-h-screen bg-[#FFFFFF] pb-24 font-sans">
      <div className="w-full max-w-[1180px] mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-16 relative space-y-5">
        {/* Top Action Bar + MD3 Underline Tabs */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={onBackToStats}
              className="inline-flex items-center gap-2 text-[13px] font-semibold text-[#1F1F1F] bg-[#F3F5F8] hover:bg-[#E1E3E8]/70 px-4 min-h-[44px] rounded-full transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-[#5F6368]" />
              <span>Voltar ao painel</span>
            </button>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <NativeActionButton
                variant="outlined"
                icon={<User className="w-4 h-4" />}
                onClick={() => setActiveModal('manage-profile')}
                className="flex-1 sm:flex-initial min-h-[44px] text-[13px] px-4"
              >
                Editar perfil
              </NativeActionButton>
              <NativeActionButton
                variant="primary"
                onClick={onNavigateToClass}
                className="flex-1 sm:flex-initial min-h-[44px] text-[13px] px-4"
              >
                Minha turma
              </NativeActionButton>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Secções do perfil docente"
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

        {activeTab === 'visao-geral' ? (
          <>
            {/* Profile Heading */}
            <section className="profile-heading bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5 sm:gap-6 overflow-hidden min-w-0">
              <div className="min-w-0">
                <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#FDECEB] text-[#C94237] text-[12px] font-semibold">
                  Perfil do professor
                </span>
                <h1 className="text-2xl sm:text-3xl font-bold text-[#1F1F1F] tracking-tight leading-tight my-2 break-words inline-flex items-center gap-2.5 flex-wrap">
                  <span>{teacherProfileData.name || teacher.name}</span>
                  {teacherVerification.isVerified && (
                    <VerifiedBadge
                      verified
                      showLabel
                      size={22}
                      tooltip={teacherVerification.tooltip}
                    />
                  )}
                </h1>
                <p className="text-sm font-medium text-[#5F6368] break-words">
                  {teacherProfileData.roleTitle || buildDynamicRoleTitle()}
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mt-3 text-xs text-[#5F6368] font-medium">
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <Mail className="w-3.5 h-3.5 text-[#E05A4F] shrink-0" />
                    <span className="break-all sm:break-normal">{teacherProfileData.email || teacher.email || 'Sem email registado'}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-[#E05A4F] shrink-0" />
                    <span>{teacherProfileData.phone || teacher.telefone || '+244 931 224 550'}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <School className="w-3.5 h-3.5 text-[#E05A4F] shrink-0" />
                    <span className="break-words">{teacherProfileData.schoolName || teacher.escola}</span>
                  </span>
                </div>
              </div>

              <div className="profile-avatar shrink-0 self-start sm:self-center">
                <ProfilePhotoUploader
                  id="teacher-profile-avatar-uploader"
                  photo={teacherAvatar}
                  onPhotoChange={handlePhotoChange}
                  fallbackInitials={(teacherProfileData.name || teacher.name).charAt(0)}
                  fallbackIcon={<span className="text-3xl font-bold text-white">{(teacherProfileData.name || teacher.name).charAt(0)}</span>}
                  shape="circle"
                  badgePosition="bottom-right"
                  className="w-[88px] h-[88px] rounded-full bg-[#E05A4F] text-white font-bold text-3xl border-4 border-[#FFFFFF] flex items-center justify-center cursor-pointer ring-1 ring-[#E1E3E8] hover:ring-[#E05A4F]/40 transition-all"
                  label="Alterar foto"
                />
              </div>
            </section>

            {/* Teacher Meta: 5 Columns */}
            <section className="teacher-meta grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="meta-item bg-[#F3F5F8] rounded-[16px] border border-[#E1E3E8] px-4 py-3.5 min-w-0">
                <span className="text-xs font-medium text-[#5F6368] block mb-1 truncate">Turma</span>
                <strong className="text-lg sm:text-xl font-bold text-[#1F1F1F] block tracking-tight truncate">
                  {teacher.turma}
                </strong>
                <small className="text-xs text-[#5F6368] block mt-0.5 truncate">Turma atribuída</small>
              </div>

              <div className="meta-item bg-[#F3F5F8] rounded-[16px] border border-[#E1E3E8] px-4 py-3.5 min-w-0">
                <span className="text-xs font-medium text-[#5F6368] block mb-1 truncate">Período</span>
                <strong className="text-lg sm:text-xl font-bold text-[#1F1F1F] block tracking-tight truncate">
                  {teacher.periodo}
                </strong>
                <small className="text-xs text-[#5F6368] block mt-0.5 truncate">Turno regular</small>
              </div>

              <div className="meta-item bg-[#F3F5F8] rounded-[16px] border border-[#E1E3E8] px-4 py-3.5 min-w-0">
                <span className="text-xs font-medium text-[#5F6368] block mb-1 truncate">Classe</span>
                <strong className="text-lg sm:text-xl font-bold text-[#1F1F1F] block tracking-tight truncate">
                  {teacher.classe}
                </strong>
                <small className="text-xs text-[#5F6368] block mt-0.5 truncate">Ensino Primário</small>
              </div>

              <div className="meta-item bg-[#F3F5F8] rounded-[16px] border border-[#E1E3E8] px-4 py-3.5 min-w-0">
                <span className="text-xs font-medium text-[#5F6368] block mb-1 truncate">Sala</span>
                <strong className="text-lg sm:text-xl font-bold text-[#1F1F1F] block tracking-tight truncate">
                  {teacher.sala}
                </strong>
                <small className="text-xs text-[#5F6368] block mt-0.5 truncate">Bloco de aulas</small>
              </div>

              <div className="meta-item bg-[#F3F5F8] rounded-[16px] border border-[#E1E3E8] px-4 py-3.5 col-span-2 sm:col-span-1 min-w-0">
                <span className="text-xs font-medium text-[#5F6368] block mb-1 truncate">Telefone</span>
                <strong className="text-sm sm:text-base font-bold text-[#1F1F1F] block tracking-tight font-mono truncate">
                  {teacherProfileData.phone || teacher.telefone}
                </strong>
                <small className="text-xs text-[#5F6368] block mt-0.5 truncate">Contacto directo</small>
              </div>
            </section>

            {/* Profile Content Grid */}
            <div className="profile-content-grid grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="profile-main-column lg:col-span-8 space-y-5 min-w-0">
                <TeacherCompleteProfileCard currentUser={currentUser} />

                {/* Metrics Grid */}
                <section className="metrics-grid grid grid-cols-1 sm:grid-cols-3 bg-[#F3F5F8] rounded-[20px] border border-[#E1E3E8] divide-y sm:divide-y-0 sm:divide-x divide-[#E1E3E8] overflow-hidden">
                  <article className="p-5 flex flex-col justify-between gap-1">
                    <span className="text-xs font-medium text-[#5F6368]">Alunos</span>
                    <strong className="text-2xl sm:text-3xl font-bold text-[#1F1F1F] tabular-nums tracking-tight">
                      {totalAlunos}
                    </strong>
                    <small className="flex items-center gap-2.5 text-xs text-[#5F6368]">
                      <span>{countMeninas} F</span>
                      <span>{countMeninos} M</span>
                    </small>
                  </article>

                  <article className="p-5 flex flex-col justify-between gap-1">
                    <span className="text-xs font-medium text-[#5F6368]">Assiduidade</span>
                    <strong className="text-2xl sm:text-3xl font-bold text-[#1F1F1F] tabular-nums tracking-tight">
                      {averageAssiduidade}%
                    </strong>
                    <small className="text-xs text-[#5F6368]">Período actual</small>
                  </article>

                  <article className="p-5 flex flex-col justify-between gap-1 bg-[#FDECEB]/60">
                    <span className="text-xs font-medium text-[#C94237]">Disciplinas</span>
                    <strong className="text-2xl sm:text-3xl font-bold text-[#E05A4F] tabular-nums tracking-tight">
                      {(teacher.disciplinas || []).filter((d) => !isZeroDisciplinesMarker(d)).length}
                    </strong>
                    <small className="text-xs text-[#5F6368]">
                      {teacher.classe === 'Sem turma atribuída' ? 'Sem turma' : 'Turmas atribuídas'}
                    </small>
                  </article>
                </section>

                {/* Schedule Card */}
                <section className="schedule-card p-4 sm:p-6 rounded-[20px] bg-[#FFFFFF] border border-[#E1E3E8] overflow-hidden min-w-0">
                  <div className="section-heading flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 mb-5 border-b border-[#E1E3E8] min-w-0">
                    <div className="min-w-0">
                      <h2 className="text-lg font-bold text-[#1F1F1F] tracking-tight flex items-center gap-2">
                        <Clock className="w-5 h-5 text-[#E05A4F] shrink-0" />
                        <span className="truncate">Horário de aulas</span>
                      </h2>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5F6368] font-medium mt-0.5">
                        <span className="break-words">{teacher.escola}</span>
                        <span>·</span>
                        <span>{shiftSummary}</span>
                        {liveSchedule.length > 0 && (
                          <>
                            <span>·</span>
                            <span className="tabular-nums font-semibold text-[#1F1F1F]">
                              {formatWeeklyHours(totalWeeklyHours)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Day Tabs (populated strictly from assigned days) */}
                    {groupedSchedule.length > 0 && (
                      <div className="flex items-center gap-1 bg-[#F3F5F8] p-1 rounded-full text-xs font-semibold overflow-x-auto max-w-full min-w-0">
                        <button
                          type="button"
                          onClick={() => setSelectedDay('Todas')}
                          className={`day-tab px-3.5 py-1.5 min-h-[38px] md:min-h-[34px] rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                            selectedDay === 'Todas'
                              ? 'is-active bg-[#FDECEB] text-[#C94237]'
                              : 'text-[#5F6368] hover:text-[#1F1F1F]'
                          }`}
                        >
                          Todas
                        </button>
                        {groupedSchedule.map((group) => {
                          const isDayActive = selectedDay === group.day;
                          return (
                            <button
                              key={group.day}
                              type="button"
                              onClick={() => setSelectedDay(group.day)}
                              className={`day-tab px-3.5 py-1.5 min-h-[38px] md:min-h-[34px] rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                                isDayActive
                                  ? 'is-active bg-[#FDECEB] text-[#C94237]'
                                  : 'text-[#5F6368] hover:text-[#1F1F1F]'
                              }`}
                            >
                              {group.day}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {liveSchedule.length === 0 ? (
                    <div className="rounded-[16px] border border-dashed border-[#E1E3E8] bg-[#F8F9FA] p-6 sm:p-8 text-center space-y-1.5">
                      <p className="text-sm font-semibold text-[#1F1F1F]">
                        Ainda não tem horário atribuído pela Direcção.
                      </p>
                      <p className="text-xs text-[#5F6368] max-w-md mx-auto">
                        Assim que a direcção da escola ou a administração adicionar as suas aulas, dias e salas, elas aparecerão aqui automaticamente.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {safeArray(visibleScheduleSlots).map((slot, idx) => (
                        <div
                          key={slot.id || `${slot.day}-${slot.period}-${idx}`}
                          className="bg-[#F3F5F8] rounded-[16px] p-4 flex flex-col justify-between transition-colors min-w-0 overflow-hidden"
                        >
                          <div className="flex items-baseline justify-between gap-2 mb-1.5">
                            <span className="text-xs font-bold text-[#C94237] truncate">
                              {slot.day}
                            </span>
                            <span className="text-[11px] font-mono font-semibold text-[#5F6368] tabular-nums shrink-0">
                              {slot.period}
                            </span>
                          </div>
                          <strong className="text-sm font-bold text-[#1F1F1F] leading-snug break-words">
                            {slot.subject}
                          </strong>
                          <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-semibold text-[#5F6368] mt-3 pt-2 border-t border-[#E1E3E8]">
                            {slot.gradeClass && slot.turma && (
                              <>
                                <span className="text-[#1F1F1F]/80">
                                  {slot.gradeClass} · {slot.turma}
                                </span>
                                <span>·</span>
                              </>
                            )}
                            <span className="truncate">{slot.room}</span>
                            {slot.shift && (
                              <>
                                <span>·</span>
                                <span className="shrink-0">{slot.shift}</span>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* About the Teacher Card */}
                <section className="about-card p-5 sm:p-6 rounded-[20px] bg-[#FFFFFF] border border-[#E1E3E8] overflow-hidden min-w-0">
                  <h3 className="text-sm font-bold text-[#1F1F1F] mb-1.5">
                    Sobre o docente
                  </h3>
                  <p className="text-sm text-[#5F6368] leading-relaxed max-w-3xl m-0 break-words">
                    {teacher.bio ||
                      'Docente titular do Ensino Primário. Especialista em metodologias activas de alfabetização, avaliação formativa e gestão de sala de aula inclusiva.'}
                  </p>
                </section>
              </div>

              {/* Side Column: GroupedActionList MD3 (Mobile + Desktop) */}
              <aside className="profile-side-column lg:col-span-4 min-w-0 space-y-4 lg:sticky lg:top-20">
                <GroupedActionList
                  heading="Conta e definições"
                  items={[
                    {
                      id: 'teacher-manage-profile',
                      title: 'Gerir perfil',
                      icon: <User className="w-5 h-5" />,
                      showChevron: true,
                      onClick: () => setActiveModal('manage-profile'),
                    },
                    {
                      id: 'teacher-personal-info',
                      title: 'Informações pessoais',
                      icon: <IdCard className="w-5 h-5" />,
                      showChevron: true,
                      onClick: () => setActiveModal('personal-info'),
                    },
                    {
                      id: 'teacher-notifications',
                      title: 'Notificações',
                      icon: <Bell className="w-5 h-5" />,
                      showChevron: true,
                      onClick: () => setActiveModal('notifications'),
                    },
                    {
                      id: 'teacher-change-password',
                      title: 'Alterar palavra-passe',
                      icon: <Lock className="w-5 h-5" />,
                      showChevron: true,
                      onClick: () => setActiveModal('change-password'),
                    },
                    {
                      id: 'teacher-digital-signature',
                      title: 'Assinatura digital',
                      icon: <Edit3 className="w-5 h-5" />,
                      showChevron: true,
                      onClick: () => {
                        setActiveTab('configuracoes');
                        window.setTimeout(() => {
                          document
                            .getElementById('zona-assinatura-digital')
                            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }, 80);
                      },
                    },
                  ]}
                />

                <NativeActionButton
                  variant="primary"
                  fullWidth
                  onClick={onNavigateToClass}
                  className="min-h-[48px]"
                >
                  Ver turma completa
                </NativeActionButton>
              </aside>
            </div>
          </>
        ) : (
          <div id="zona-dados-senha" className="settings-tab-view scroll-mt-24 bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] p-4 sm:p-7">
            <div className="pb-4 mb-6 border-b border-[#E1E3E8] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-[#C94237] text-[12px] font-semibold block">
                  Configurações da Conta & Segurança
                </span>
                <h2 className="text-lg sm:text-xl font-bold text-[#1F1F1F] tracking-tight mt-0.5">
                  Zona de Alteração de Dados & Palavra-passe
                </h2>
                <p className="text-xs text-[#5F6368] font-medium mt-0.5">
                  Edite nome, e-mail, contacto telefónico, dados biográficos e redefina a sua palavra-passe com segurança.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setActiveTab('visao-geral')}
                className="min-h-[44px] px-2 text-[13px] font-semibold text-[#E05A4F] hover:underline cursor-pointer self-start sm:self-auto"
              >
                Voltar à visão geral
              </button>
            </div>

            <ProfileOptionsSection
              user={{
                ...teacherProfileData,
                avatar: teacherAvatar,
              }}
              onUpdateUser={handleUpdateTeacherUser}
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
                    profileScope="professor"
                    signerName={teacherProfileData.name || teacher.name || 'Professor(a)'}
                    signerRoleLabel={`${teacherProfileData.roleTitle || 'Professor(a) Titular'}${teacher.escola ? ` — ${teacher.escola}` : ''}`}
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
      </div>

      {/* ProfileOptionsSection to handle modals when in Visão Geral */}
      {activeTab === 'visao-geral' && (
        <ProfileOptionsSection
          user={{
            ...teacherProfileData,
            avatar: teacherAvatar,
          }}
          onUpdateUser={handleUpdateTeacherUser}
          externalActiveModal={activeModal}
          onCloseExternalModal={() => setActiveModal(null)}
          modalsOnly={true}
        />
      )}
    </main>
  );
};
