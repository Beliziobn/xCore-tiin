import React, { useState, useEffect } from 'react';
import {
  Users,
  Phone,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Clock,
  Mail,
  School,
  Calendar,
  User,
  Bell,
  Lock,
  IdCard,
  ChevronRight,
  Settings,
  Sparkles,
} from 'lucide-react';
import { initialTeacherData, TeacherData, StudentProfile } from '../../data/teacherData';
import { ProfilePhotoUploader } from '../ProfilePhotoUploader';
import { ProfileOptionsSection, UserProfileData, ProfileModalType } from '../profile/ProfileOptionsSection';
import { AccessDeniedGuard } from '../common/AccessDeniedGuard';
import { syncUpdatedUserProfileAcrossSystem } from '../../utils/authApprovalStorage';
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
  const [selectedDay, setSelectedDay] = useState('Segunda-feira');
  const [activeModal, setActiveModal] = useState<ProfileModalType>(null);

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
      phone: user?.phone || teacher.telefone || '+244 923 000 000',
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
      avatar: newPhoto || undefined,
    });
    onUpdateCurrentUser?.({ ...syncedPatch, avatarUrl: newPhoto || undefined });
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

  const currentSchedule = teacher.horario.find((h) => h.dia === selectedDay) || teacher.horario[0];
  const scheduleSlots = [
    { tempo: '1º Tempo (07:30 - 08:15)', disc: currentSchedule.tempo1, sala: teacher.sala },
    { tempo: '2º Tempo (08:20 - 09:05)', disc: currentSchedule.tempo2, sala: teacher.sala },
    { tempo: '3º Tempo (09:20 - 10:05)', disc: currentSchedule.tempo3, sala: teacher.sala },
    { tempo: '4º Tempo (10:10 - 10:55)', disc: currentSchedule.tempo4, sala: teacher.sala },
  ];

  return (
    <main id="teacher-profile-page" className="teacher-profile w-full min-h-screen bg-[#f7f5f4] pb-24 font-sans">
      <div className="w-full max-w-[1180px] mx-auto px-3.5 sm:px-6 pt-5 sm:pt-8 pb-16 relative">
        {/* Profile Toolbar */}
        <div className="profile-toolbar flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4 mb-6">
          <button
            type="button"
            onClick={onBackToStats}
            className="back-button inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-[#f75142] bg-white hover:bg-slate-50 border border-[#e2e8ef] px-4 py-2.5 min-h-[40px] rounded-xl transition-all shadow-2xs cursor-pointer self-start"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar ao painel</span>
          </button>

          {/* Center Tabs: Visão Geral | Configurações */}
          <div className="flex items-center bg-white p-1 rounded-xl border border-[#e2e8ef] shadow-2xs w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setActiveTab('visao-geral')}
              className={`flex-1 sm:flex-initial justify-center px-4 py-2 min-h-[38px] rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center ${
                activeTab === 'visao-geral'
                  ? 'bg-[#002133] text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Visão geral
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('configuracoes')}
              className={`flex-1 sm:flex-initial justify-center px-4 py-2 min-h-[38px] rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'configuracoes'
                  ? 'bg-[#002133] text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Configurações</span>
            </button>
          </div>

          {/* Action buttons */}
          <div className="profile-actions flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 self-stretch sm:self-auto">
            <button
              type="button"
              onClick={() => setActiveModal('manage-profile')}
              className="button button-secondary flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 text-xs font-bold text-slate-700 hover:text-slate-950 bg-white hover:bg-slate-50 border border-[#e2e8ef] px-4 py-2.5 min-h-[42px] rounded-xl transition-all shadow-2xs cursor-pointer active:scale-98"
            >
              <User className="w-3.5 h-3.5 text-slate-500" />
              <span>Editar perfil</span>
            </button>
            <button
              type="button"
              onClick={onNavigateToClass}
              className="button button-primary flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 text-xs font-bold text-white bg-[#f75142] hover:bg-[#e04436] px-4 py-2.5 min-h-[42px] rounded-xl transition-all shadow-xs cursor-pointer active:scale-98"
            >
              <span>Aceder à minha turma</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {activeTab === 'visao-geral' ? (
          <>
            {/* Profile Heading: Wide White Card */}
            <section className="profile-heading bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 md:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5 sm:gap-6 mb-5 overflow-hidden min-w-0">
              <div className="min-w-0">
                <span className="eyebrow text-[#f75142] text-[11px] font-extrabold uppercase tracking-[0.12em] block">
                  Perfil do professor
                </span>
                <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black text-[#03283c] tracking-tight leading-tight my-1.5 break-words">
                  {teacherProfileData.name || teacher.name}
                </h1>
                <p className="text-sm font-medium text-[#61788b] break-words">
                  {teacherProfileData.roleTitle || buildDynamicRoleTitle()}
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mt-3 text-xs text-slate-500 font-medium">
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <Mail className="w-3.5 h-3.5 text-[#f75142] shrink-0" />
                    <span className="break-all sm:break-normal">{teacherProfileData.email || teacher.email || 'Sem email registado'}</span>
                  </span>
                  <span className="text-slate-300 hidden sm:inline">·</span>
                  <span className="inline-flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-[#f75142] shrink-0" />
                    <span>{teacherProfileData.phone || teacher.telefone || '+244 931 224 550'}</span>
                  </span>
                  <span className="text-slate-300 hidden sm:inline">·</span>
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <School className="w-3.5 h-3.5 text-[#f75142] shrink-0" />
                    <span className="break-words">{teacherProfileData.schoolName || teacher.escola}</span>
                  </span>
                </div>
              </div>

              {/* Avatar circle 88x88 with drag-and-drop & click photo upload */}
              <div className="profile-avatar shrink-0 self-start sm:self-center">
                <ProfilePhotoUploader
                  id="teacher-profile-avatar-uploader"
                  photo={teacherAvatar}
                  onPhotoChange={handlePhotoChange}
                  fallbackInitials={(teacherProfileData.name || teacher.name).charAt(0)}
                  fallbackIcon={<span className="text-3xl font-black text-white">{(teacherProfileData.name || teacher.name).charAt(0)}</span>}
                  shape="circle"
                  badgePosition="bottom-right"
                  className="w-[88px] h-[88px] rounded-full bg-[#f75142] text-white font-black text-3xl shadow-md border-4 border-white flex items-center justify-center cursor-pointer hover:ring-4 hover:ring-[#f75142]/20 transition-all"
                  label="Alterar foto"
                />
              </div>
            </section>

            {/* Teacher Meta: 5 Columns */}
            <section className="teacher-meta grid grid-cols-2 sm:grid-cols-5 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden my-5">
              <div className="meta-item bg-white px-3.5 py-3 sm:px-4 sm:py-4 min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block mb-1 truncate">
                  Turma
                </span>
                <strong className="text-lg sm:text-xl font-bold text-[#002133] block tracking-tight truncate">
                  {teacher.turma}
                </strong>
                <small className="text-xs text-slate-500 block mt-0.5 truncate">Turma atribuída</small>
              </div>

              <div className="meta-item bg-white px-3.5 py-3 sm:px-4 sm:py-4 min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block mb-1 truncate">
                  Período
                </span>
                <strong className="text-lg sm:text-xl font-bold text-[#002133] block tracking-tight truncate">
                  {teacher.periodo}
                </strong>
                <small className="text-xs text-slate-500 block mt-0.5 truncate">Turno regular</small>
              </div>

              <div className="meta-item bg-white px-3.5 py-3 sm:px-4 sm:py-4 min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block mb-1 truncate">
                  Classe
                </span>
                <strong className="text-lg sm:text-xl font-bold text-[#002133] block tracking-tight truncate">
                  {teacher.classe}
                </strong>
                <small className="text-xs text-slate-500 block mt-0.5 truncate">Ensino Primário</small>
              </div>

              <div className="meta-item bg-white px-3.5 py-3 sm:px-4 sm:py-4 min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block mb-1 truncate">
                  Sala
                </span>
                <strong className="text-lg sm:text-xl font-bold text-[#002133] block tracking-tight truncate">
                  {teacher.sala}
                </strong>
                <small className="text-xs text-slate-500 block mt-0.5 truncate">Bloco de aulas</small>
              </div>

              <div className="meta-item bg-white px-3.5 py-3 sm:px-4 sm:py-4 col-span-2 sm:col-span-1 min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block mb-1 truncate">
                  Telefone
                </span>
                <strong className="text-sm sm:text-base font-bold text-[#002133] block tracking-tight font-mono truncate">
                  {teacherProfileData.phone || teacher.telefone}
                </strong>
                <small className="text-xs text-slate-500 block mt-0.5 truncate">Contacto direto</small>
              </div>
            </section>

            {/* Profile Content Grid: Main column + Side column */}
            <div className="profile-content-grid grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Main Column */}
              <div className="profile-main-column lg:col-span-8 space-y-5 min-w-0">
                {/* Metrics Grid */}
                <section className="metrics-grid grid grid-cols-1 sm:grid-cols-3 bg-white rounded-xl border border-slate-200 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 overflow-hidden">
                  <article className="p-4 sm:p-5 flex flex-col justify-between gap-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Alunos
                    </span>
                    <strong className="text-2xl sm:text-3xl font-bold text-[#002133] tabular-nums tracking-tight">
                      {totalAlunos}
                    </strong>
                    <small className="flex items-center gap-2.5 text-xs text-slate-500">
                      <span>{countMeninas} F</span>
                      <span>{countMeninos} M</span>
                    </small>
                  </article>

                  <article className="p-4 sm:p-5 flex flex-col justify-between gap-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Assiduidade
                    </span>
                    <strong className="text-2xl sm:text-3xl font-bold text-[#002133] tabular-nums tracking-tight">
                      {averageAssiduidade}%
                    </strong>
                    <small className="text-xs text-slate-500">Período actual</small>
                  </article>

                  <article className="p-4 sm:p-5 flex flex-col justify-between gap-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Disciplinas
                    </span>
                    <strong className="text-2xl sm:text-3xl font-bold text-[#f75142] tabular-nums tracking-tight">
                      4
                    </strong>
                    <small className="text-xs text-slate-500">Turma actual</small>
                  </article>
                </section>

                {/* Schedule Card (Horário Semanal) */}
                <section className="schedule-card p-4 sm:p-6 rounded-xl bg-white border border-slate-200 overflow-hidden min-w-0">
                  <div className="section-heading flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 mb-5 border-b border-slate-100 min-w-0">
                    <div className="min-w-0">
                      <h2 className="text-lg font-bold text-[#002133] tracking-tight flex items-center gap-2">
                        <Clock className="w-5 h-5 text-[#f75142] shrink-0" />
                        <span className="truncate">Horário de aulas</span>
                      </h2>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 font-medium mt-0.5">
                        <span className="break-words">{teacher.escola}</span>
                        <span className="text-slate-400">Período Matinal (07h30 às 12h30)</span>
                      </div>
                    </div>

                    {/* Day Tabs */}
                    <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl text-xs font-bold overflow-x-auto max-w-full min-w-0">
                      {teacher.horario.map((h, idx) => {
                        const isDayActive = selectedDay === h.dia;
                        const shortDay = h.dia.split('-')[0];
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setSelectedDay(h.dia)}
                            className={`day-tab px-3 py-1.5 rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                              isDayActive
                                ? 'is-active bg-[#f75142] text-white shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {shortDay}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 4 Class Slots */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {scheduleSlots.map((slot, idx) => (
                      <div
                        key={idx}
                        className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col justify-between transition-colors hover:border-[#f75142]/40 min-w-0 overflow-hidden"
                      >
                        <span className="text-[11px] font-bold uppercase text-slate-500 tracking-wider mb-1.5 truncate">
                          {slot.tempo}
                        </span>
                        <strong className="text-sm font-bold text-[#002133] leading-snug break-words">
                          {slot.disc}
                        </strong>
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-slate-500 mt-3 pt-2 border-t border-slate-200/60">
                          <span className="truncate">{slot.sala}</span>
                          <span className="text-[#f75142] font-bold shrink-0">Presencial</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* About the Teacher Card */}
                <section className="about-card p-4 sm:p-6 rounded-xl bg-white border border-slate-200 overflow-hidden min-w-0">
                  <h3 className="text-sm font-bold text-[#002133] mb-1.5">
                    Sobre o docente
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed max-w-3xl m-0 break-words">
                    {teacher.bio ||
                      'Docente titular do 4º Ano do Ensino Primário. Especialista em metodologias ativas de alfabetização, avaliação formativa e gestão de sala de aula inclusiva.'}
                  </p>
                </section>
              </div>

              {/* Side Column: Account Card */}
              <aside className="profile-side-column lg:col-span-4 min-w-0">
                <section className="account-card p-4 sm:p-6 rounded-xl bg-white border border-slate-200 lg:sticky lg:top-24 overflow-hidden min-w-0">
                  {/* Account Card Header */}
                  <div className="account-card-header flex items-center gap-3.5 pb-5 border-b border-[#e8edf2]">
                    <div className="profile-avatar profile-avatar-small w-14 h-14 rounded-full bg-[#002133] text-white flex items-center justify-center font-bold text-xl shrink-0 border border-slate-200 overflow-hidden">
                      {teacherAvatar ? (
                        <img
                          src={teacherAvatar}
                          alt={teacherProfileData.name || teacher.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span>{(teacherProfileData.name || teacher.name).charAt(0)}</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <strong className="text-base font-black text-[#03283c] block truncate">
                        {teacherProfileData.name || teacher.name}
                      </strong>
                      <span className="text-xs text-[#7890a2] block truncate">
                        {teacherProfileData.email || teacher.email || 'docente@sigre.edu.ao'}
                      </span>
                    </div>
                  </div>

                  {/* Settings quick links */}
                  <div className="divide-y divide-[#edf0f3] text-sm font-semibold">
                    <button
                      type="button"
                      onClick={() => setActiveModal('manage-profile')}
                      className="w-full flex items-center justify-between py-3.5 text-left text-[#173d55] hover:text-[#f75142] transition-colors cursor-pointer group"
                    >
                      <span className="flex items-center gap-2.5">
                        <User className="w-4 h-4 text-slate-400 group-hover:text-[#f75142]" />
                        <span>Gerir perfil</span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-[#f75142]" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveModal('personal-info')}
                      className="w-full flex items-center justify-between py-3.5 text-left text-[#173d55] hover:text-[#f75142] transition-colors cursor-pointer group"
                    >
                      <span className="flex items-center gap-2.5">
                        <IdCard className="w-4 h-4 text-slate-400 group-hover:text-[#f75142]" />
                        <span>Informações pessoais</span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-[#f75142]" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveModal('notifications')}
                      className="w-full flex items-center justify-between py-3.5 text-left text-[#173d55] hover:text-[#f75142] transition-colors cursor-pointer group"
                    >
                      <span className="flex items-center gap-2.5">
                        <Bell className="w-4 h-4 text-slate-400 group-hover:text-[#f75142]" />
                        <span>Notificações</span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-[#f75142]" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveModal('change-password')}
                      className="w-full flex items-center justify-between py-3.5 text-left text-[#173d55] hover:text-[#f75142] transition-colors cursor-pointer group"
                    >
                      <span className="flex items-center gap-2.5">
                        <Lock className="w-4 h-4 text-slate-400 group-hover:text-[#f75142]" />
                        <span>Alterar palavra-passe</span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-[#f75142]" />
                    </button>
                  </div>

                  {/* Direct Button */}
                  <div className="pt-5 mt-2 border-t border-[#edf0f3]">
                    <button
                      type="button"
                      onClick={onNavigateToClass}
                      className="w-full py-2.5 px-4 rounded-xl text-xs font-bold text-white bg-[#002133] hover:bg-[#001726] flex items-center justify-center gap-2 shadow-2xs transition-all cursor-pointer active:scale-98"
                    >
                      <span>Ver turma completa</span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#f75142]" />
                    </button>
                  </div>
                </section>
              </aside>
            </div>
          </>
        ) : (
          /* Settings Tab View: Full unified width */
          <div id="zona-dados-senha" className="settings-tab-view scroll-mt-24 bg-white rounded-3xl border border-[#e2e8ef] p-4 sm:p-6 md:p-8 shadow-[0_12px_30px_rgba(3,31,48,0.06)]">
            <div className="pb-4 mb-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="eyebrow text-[#f75142] text-[11px] font-extrabold uppercase tracking-[0.12em] block">
                  Configurações da Conta & Segurança
                </span>
                <h2 className="text-lg sm:text-xl font-black text-[#03283c] tracking-tight mt-0.5">
                  Zona de Alteração de Dados & Palavra-passe
                </h2>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  Edite nome, e-mail, contacto telefónico, dados biográficos e redefina a sua palavra-passe com segurança.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setActiveTab('visao-geral')}
                className="text-xs font-bold text-[#f75142] hover:underline cursor-pointer self-start sm:self-auto"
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
