import React, { useState, useEffect, useRef } from 'react';
import { verifyPassword, updatePassword, hasRegisteredPassword } from '../../utils/passwordService';
import { compressImageFileToDataUrl } from '../../utils/imageCompressor';
import {
  User,
  CreditCard,
  Bell,
  Lock,
  ChevronRight,
  X,
  Check,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  Phone,
  Mail,
  MapPin,
  Calendar,
  Building,
  ShieldCheck,
  IdCard,
  Camera,
  Trash2,
  ArrowLeft,
  Upload
} from 'lucide-react';
import { SigreIcon } from '../ui/SigreIcon';
import { ModalShell, SoftCard, ActionProgressButton } from '../ui/SigrePrimitives';

export interface UserProfileData {
  name: string;
  email: string;
  roleTitle?: string;
  phone?: string;
  avatar?: string | null;
  biNumber?: string;
  agentNumber?: string;
  birthDate?: string;
  gender?: string;
  address?: string;
  schoolName?: string;
  emergencyContact?: string;
  emergencyPhone?: string;
}

export type ProfileModalType = 'manage-profile' | 'personal-info' | 'notifications' | 'change-password' | null;

interface ProfileOptionsSectionProps {
  user: UserProfileData;
  onUpdateUser?: (updated: Partial<UserProfileData>) => void;
  onBack?: () => void;
  title?: string;
  className?: string;
  showBackHeader?: boolean;
  hideProfileHeaderCard?: boolean;
  externalActiveModal?: ProfileModalType;
  onCloseExternalModal?: () => void;
  modalsOnly?: boolean;
}

export const ProfileOptionsSection: React.FC<ProfileOptionsSectionProps> = ({
  user = { name: '', email: '' } as UserProfileData,
  onUpdateUser,
  onBack,
  title = 'Perfil',
  className = '',
  showBackHeader = false,
  hideProfileHeaderCard = false,
  externalActiveModal,
  onCloseExternalModal,
  modalsOnly = false,
}) => {
  const [activeModal, setActiveModal] = useState<ProfileModalType>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);

  const storageExtraKey = `ucore_profile_extra_${(user.email || 'default').trim().toLowerCase()}`;

  const getSavedExtra = (): Partial<UserProfileData> => {
    try {
      const raw = localStorage.getItem(storageExtraKey);
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore
    }
    return {};
  };

  const savedExtra = getSavedExtra();

  useEffect(() => {
    if (externalActiveModal !== undefined) {
      setActiveModal(externalActiveModal);
    }
  }, [externalActiveModal]);

  const closeModal = () => {
    setActiveModal(null);
    onCloseExternalModal?.();
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  // Manage Profile State
  const [editName, setEditName] = useState(user.name || savedExtra.name || '');
  const [editEmail, setEditEmail] = useState(user.email || savedExtra.email || '');
  const [editPhone, setEditPhone] = useState(user.phone || savedExtra.phone || '');
  const [editRole, setEditRole] = useState(user.roleTitle || savedExtra.roleTitle || '');
  const [editAvatar, setEditAvatar] = useState<string | null>(user.avatar ?? savedExtra.avatar ?? null);

  // Personal Info State
  const [biNumber, setBiNumber] = useState(user.biNumber || savedExtra.biNumber || '007849201LA042');
  const [agentNumber, setAgentNumber] = useState(user.agentNumber || savedExtra.agentNumber || '');
  const [birthDate, setBirthDate] = useState(user.birthDate || savedExtra.birthDate || '1988-05-14');
  const [gender, setGender] = useState(user.gender || savedExtra.gender || 'Masculino');
  const [address, setAddress] = useState(user.address || savedExtra.address || 'Bairro Sede, Quêssua, Malanje');
  const [emergencyContact, setEmergencyContact] = useState(
    user.emergencyContact || savedExtra.emergencyContact || 'Maria dos Santos'
  );
  const [emergencyPhone, setEmergencyPhone] = useState(
    user.emergencyPhone || savedExtra.emergencyPhone || '+244 923 555 777'
  );
  const [schoolName, setSchoolName] = useState(
    user.schoolName || savedExtra.schoolName || 'Complexo Escolar Primário e Secundário Sigre'
  );

  // Notifications State
  const [notifications, setNotifications] = useState(() => {
    try {
      const saved = localStorage.getItem('ucore_profile_notifications');
      if (saved) return JSON.parse(saved);
    } catch {
      // fallback
    }
    return {
      push: true,
      email: true,
      academic: true,
      announcements: true,
      security: true,
      sms: false,
    };
  });

  // Change Password State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState(false);

  // Sync with primitive prop changes ONLY when no modal is currently open
  // so background 3s/5s cloud syncs never wipe out what the user is typing!
  useEffect(() => {
    if (activeModal !== null) return;
    const extra = getSavedExtra();
    setEditName(user.name || extra.name || '');
    setEditEmail(user.email || extra.email || '');
    setEditPhone(user.phone || extra.phone || '');
    setEditRole(user.roleTitle || extra.roleTitle || '');
    setEditAvatar(user.avatar ?? extra.avatar ?? null);
    if (user.biNumber || extra.biNumber) setBiNumber(user.biNumber || extra.biNumber || '');
    if (user.agentNumber !== undefined || extra.agentNumber !== undefined) {
      setAgentNumber(user.agentNumber ?? extra.agentNumber ?? '');
    }
    if (user.birthDate || extra.birthDate) setBirthDate(user.birthDate || extra.birthDate || '1988-05-14');
    if (user.gender || extra.gender) setGender(user.gender || extra.gender || 'Masculino');
    if (user.address || extra.address) setAddress(user.address || extra.address || '');
    if (user.schoolName || extra.schoolName) setSchoolName(user.schoolName || extra.schoolName || '');
    if (user.emergencyContact || extra.emergencyContact) {
      setEmergencyContact(user.emergencyContact || extra.emergencyContact || '');
    }
    if (user.emergencyPhone || extra.emergencyPhone) {
      setEmergencyPhone(user.emergencyPhone || extra.emergencyPhone || '');
    }
  }, [
    activeModal,
    user.name,
    user.email,
    user.phone,
    user.roleTitle,
    user.avatar,
    user.biNumber,
    user.agentNumber,
    user.birthDate,
    user.gender,
    user.address,
    user.schoolName,
    user.emergencyContact,
    user.emergencyPhone,
  ]);

  const persistExtraProfile = (patch: Partial<UserProfileData>) => {
    try {
      const currentExtra = getSavedExtra();
      const merged = { ...currentExtra, ...patch };
      localStorage.setItem(storageExtraKey, JSON.stringify(merged));
      if (patch.email && patch.email.trim().toLowerCase() !== (user.email || '').trim().toLowerCase()) {
        const newKey = `ucore_profile_extra_${patch.email.trim().toLowerCase()}`;
        localStorage.setItem(newKey, JSON.stringify(merged));
      }
    } catch {
      // ignore
    }
  };

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Selecione uma imagem válida (JPG, PNG ou WebP).');
      return;
    }
    try {
      const compressed = await compressImageFileToDataUrl(file, {
        maxWidth: 200,
        maxHeight: 200,
        quality: 0.7,
      });
      setEditAvatar(compressed);
    } catch {
      showToast('Não foi possível otimizar a imagem. Tente outra foto.');
    }
  };

  // Handlers
  const handleSaveManageProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editName.trim()) {
      showToast('Por favor, informe o seu nome.');
      return;
    }
    const updated: Partial<UserProfileData> = {
      name: editName.trim(),
      email: editEmail.trim(),
      phone: editPhone.trim(),
      roleTitle: editRole.trim(),
      avatar: editAvatar,
      biNumber: biNumber.trim(),
      agentNumber: agentNumber.trim(),
      schoolName: schoolName.trim(),
      birthDate,
      gender,
      address: address.trim(),
      emergencyContact: emergencyContact.trim(),
      emergencyPhone: emergencyPhone.trim(),
    };
    persistExtraProfile(updated);
    onUpdateUser?.(updated);
    showToast('Perfil e dados de registo atualizados com sucesso!');
    closeModal();
  };

  const handleSavePersonalInfo = (e: React.FormEvent) => {
    e.preventDefault();
    const updated: Partial<UserProfileData> = {
      name: editName.trim() || user.name,
      email: editEmail.trim() || user.email,
      phone: editPhone.trim() || user.phone,
      roleTitle: editRole.trim() || user.roleTitle,
      avatar: editAvatar,
      biNumber: biNumber.trim(),
      agentNumber: agentNumber.trim(),
      birthDate,
      gender,
      address: address.trim(),
      emergencyContact: emergencyContact.trim(),
      emergencyPhone: emergencyPhone.trim(),
      schoolName: schoolName.trim(),
    };
    persistExtraProfile(updated);
    onUpdateUser?.(updated);
    showToast('Informações pessoais e registo salvos com sucesso!');
    closeModal();
  };

  const handleToggleNotification = (key: keyof typeof notifications) => {
    const next = { ...notifications, [key]: !notifications[key] };
    setNotifications(next);
    try {
      localStorage.setItem('ucore_profile_notifications', JSON.stringify(next));
    } catch {
      // ignore
    }
    showToast('Preferência de notificação atualizada!');
  };

  const calculatePasswordStrength = (pw: string) => {
    if (!pw) return 0;
    let score = 0;
    if (pw.length >= 8) score += 25;
    if (/[A-Z]/.test(pw)) score += 25;
    if (/[0-9]/.test(pw)) score += 25;
    if (/[^A-Za-z0-9]/.test(pw)) score += 25;
    return score;
  };

  const pwStrength = calculatePasswordStrength(newPassword);

  const handleChangePassword = (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);

    const targetEmail = (editEmail || user.email || '').trim();
    if (!currentPassword) {
      setPasswordError('Por favor, informe a sua palavra-passe atual.');
      showToast('Informe a sua palavra-passe atual.');
      return;
    }

    // If user already has a registered password, verify it; if account was created via demo/Google without stored password, allow setting new password
    if (hasRegisteredPassword(targetEmail) || hasRegisteredPassword(user.email)) {
      const isCurrentValid =
        verifyPassword(targetEmail, currentPassword) || verifyPassword(user.email, currentPassword);
      if (!isCurrentValid) {
        setPasswordError('A palavra-passe atual informada não confere com os nossos registos.');
        showToast('A palavra-passe atual informada está incorreta.');
        return;
      }
    }

    if (newPassword.length < 6) {
      setPasswordError('A nova palavra-passe deve ter no mínimo 6 caracteres.');
      showToast('A nova palavra-passe deve ter no mínimo 6 caracteres.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('A confirmação da nova palavra-passe não coincide.');
      showToast('A confirmação da nova palavra-passe não coincide.');
      return;
    }

    const res = updatePassword(targetEmail, newPassword, user.email);
    if (!res.success) {
      setPasswordError(res.message);
      showToast(res.message);
      return;
    }

    setPasswordSuccess(true);
    showToast('Palavra-passe alterada com sucesso! As suas novas credenciais já estão ativas.');
    setTimeout(() => {
      setPasswordSuccess(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordError(null);
      closeModal();
    }, 1500);
  };

  return (
    <div className={`w-full max-w-xl mx-auto font-sans ${className}`}>
      {/* Toast feedback */}
      {toastMessage && (
        <div className="fixed top-5 right-5 z-[9999] bg-[#F2F2F7] text-[#232529] px-4 py-3 rounded-2xl shadow-2xl border border-slate-700/60 flex items-center gap-3 text-xs font-semibold animate-in fade-in slide-in-from-top-4 duration-200 max-w-md">
          <div className="w-6 h-6 rounded-full bg-slate-500/20 text-slate-300 flex items-center justify-center shrink-0">
            <Check className="w-3.5 h-3.5" />
          </div>
          <span>{toastMessage}</span>
          <button
            onClick={() => setToastMessage(null)}
            className="ml-auto text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Body Content - Omitted if modalsOnly */}
      {!modalsOnly && (
        <>
          {/* Top Header if requested (like in screenshot) */}
          {showBackHeader && (
        <div className="flex items-center justify-between py-4 mb-4">
          {onBack ? (
            <button
              onClick={onBack}
              className="w-10 h-10 rounded-full bg-white border border-slate-200/80 shadow-2xs hover:bg-slate-50 flex items-center justify-center text-slate-700 transition-colors cursor-pointer"
              title="Voltar"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          ) : (
            <div className="w-10" />
          )}
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">{title}</h2>
          <div className="w-10" />
        </div>
      )}

      {/* Profile Header Card matching Screenshot (optional) */}
      {!hideProfileHeaderCard && (
        <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-2xs mb-6 flex items-center gap-4 sm:gap-5">
          <div className="relative shrink-0">
            {editAvatar || user.avatar ? (
              <img
                src={(editAvatar || user.avatar) as string}
                alt={editName || user.name}
                className="w-16 h-16 sm:w-18 sm:h-18 rounded-full object-cover border-2 border-white shadow-xs"
              />
            ) : (
              <div className="w-16 h-16 sm:w-18 sm:h-18 rounded-full bg-gradient-to-tr from-[#f75142] to-[#ff7a6e] text-white font-bold text-2xl flex items-center justify-center shadow-xs">
                {(editName || user.name) ? (editName || user.name).charAt(0).toUpperCase() : 'U'}
              </div>
            )}
            <button
              onClick={() => setActiveModal('manage-profile')}
              className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-white text-slate-700 border border-slate-200 shadow-xs flex items-center justify-center hover:bg-slate-50 transition-colors cursor-pointer"
              title="Alterar Foto ou Dados"
            >
              <Camera className="w-3 h-3 text-[#f75142]" />
            </button>
          </div>

          <div className="flex-1 min-w-0">
            <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate leading-snug">
              {editName || user.name}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 truncate mt-0.5">
              {editEmail || user.email}
            </p>
            {(editRole || user.roleTitle) && (
              <span className="inline-block mt-1.5 text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#F2F2F7] text-[#f75142] border border-[#E8E8ED]">
                {editRole || user.roleTitle}
              </span>
            )}
          </div>
        </div>
      )}

      {/* SECTION 1: Conta */}
      <div id="secao-conta-dados" className="mb-5 scroll-mt-28">
        <div className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2 px-1 flex items-center justify-between">
          <span>Conta & Identificação</span>
          <span className="text-[10px] text-slate-400 font-semibold">Dados Pessoais e Registo</span>
        </div>
        <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] overflow-hidden shadow-2xs divide-y divide-slate-100">
          {/* Gerir perfil */}
          <button
            id="btn-gerir-perfil"
            onClick={() => setActiveModal('manage-profile')}
            className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-50/80 transition-colors text-left group cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0 pr-3">
              <div className="w-9 h-9 rounded-xl bg-slate-100/80 text-slate-700 border border-slate-200/70 flex items-center justify-center group-hover:bg-[#F2F2F7] group-hover:text-[#f75142] transition-colors shrink-0">
                <User className="w-4 h-4 stroke-[2]" />
              </div>
              <div className="min-w-0">
                <span className="text-sm font-semibold text-slate-800 group-hover:text-slate-950 block">
                  Gerir perfil e contactos
                </span>
                <span className="text-xs text-slate-500 block truncate">
                  {editName || user.name}, {editPhone || user.phone || 'Sem telefone'}, {editRole || user.roleTitle || 'Cargo'}
                </span>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600 transition-colors shrink-0" />
          </button>

          {/* Informações pessoais */}
          <button
            id="btn-info-pessoais"
            onClick={() => setActiveModal('personal-info')}
            className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-50/80 transition-colors text-left group cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0 pr-3">
              <div className="w-9 h-9 rounded-xl bg-slate-100/80 text-slate-700 border border-slate-200/70 flex items-center justify-center group-hover:bg-[#F2F2F7] group-hover:text-[#f75142] transition-colors shrink-0">
                <CreditCard className="w-4 h-4 stroke-[2]" />
              </div>
              <div className="min-w-0">
                <span className="text-sm font-semibold text-slate-800 group-hover:text-slate-950 block">
                  Informações pessoais e registo oficial
                </span>
                <span className="text-xs text-slate-500 block truncate">
                  B.I.: {biNumber || 'Não definido'} {agentNumber ? ` Agente: ${agentNumber}` : ''}, {schoolName || 'Instituição'}
                </span>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600 transition-colors shrink-0" />
          </button>
        </div>
      </div>

      {/* SECTION 2: Preferências */}
      <div className="mb-5">
        <div className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2 px-1">
          Preferências
        </div>
        <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] overflow-hidden shadow-2xs divide-y divide-slate-100">
          {/* Notificações */}
          <button
            onClick={() => setActiveModal('notifications')}
            className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-50/80 transition-colors text-left group cursor-pointer"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-9 h-9 rounded-xl bg-slate-100/80 text-slate-700 border border-slate-200/70 flex items-center justify-center group-hover:bg-[#F2F2F7] group-hover:text-[#f75142] transition-colors">
                <Bell className="w-4 h-4 stroke-[2]" />
              </div>
              <div>
                <span className="text-sm font-semibold text-slate-800 group-hover:text-slate-950 block">
                  Notificações
                </span>
                <span className="text-xs text-slate-500 block">
                  Alertas em tempo real, e-mails e despachos
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-[#232529] bg-slate-50 px-2.5 py-0.5 rounded-full border border-slate-200">
                Ativo
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600 transition-colors" />
            </div>
          </button>
        </div>
      </div>

      {/* SECTION 3: Segurança */}
      <div id="secao-seguranca-senha" className="mb-5 scroll-mt-28">
        <div className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2 px-1 flex items-center justify-between">
          <span>Segurança & Credenciais</span>
          <span className="text-[10px] text-[#f75142] font-semibold">Palavra-passe</span>
        </div>
        <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] overflow-hidden shadow-2xs divide-y divide-slate-100">
          {/* Alterar palavra-passe */}
          <button
            id="btn-alterar-senha"
            onClick={() => setActiveModal('change-password')}
            className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-50/80 transition-colors text-left group cursor-pointer"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-9 h-9 rounded-xl bg-slate-100/80 text-slate-700 border border-slate-200/70 flex items-center justify-center group-hover:bg-[#F2F2F7] group-hover:text-[#f75142] transition-colors">
                <Lock className="w-4 h-4 stroke-[2]" />
              </div>
              <div>
                <span className="text-sm font-semibold text-slate-800 group-hover:text-slate-950 block">
                  Alterar palavra-passe
                </span>
                <span className="text-xs text-slate-500 block">
                  Actualizar credencial de acesso com segurança
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-[#f75142] bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-100">
                Redefinir
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600 transition-colors" />
            </div>
          </button>
        </div>
      </div>
      </>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: MANAGE PROFILE                                                   */}
      {/* ========================================================================= */}
      <ModalShell
        isOpen={activeModal === 'manage-profile'}
        onClose={closeModal}
        title="Gerir Perfil e Dados de Registo"
        subtitle="Edite o seu nome, telefone, B.I., cargo e contactos"
        icon="person"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveManageProfile} className="space-y-4">
          <div className="flex items-center gap-4 pb-4 border-b border-[#E8E8ED]">
            <div className="relative shrink-0">
              {editAvatar ? (
                <img
                  src={editAvatar}
                  alt="Avatar"
                  className="w-16 h-16 rounded-full object-cover ring-2 ring-[#f75142]/30"
                />
              ) : (
                <div className="w-16 h-16 rounded-full bg-[#F2F2F7] text-[#f75142] font-bold text-2xl flex items-center justify-center ring-1 ring-[#E8E8ED]">
                  {editName ? editName.charAt(0).toUpperCase() : 'U'}
                </div>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                Foto de perfil
              </label>
              <div className="flex items-center gap-2">
                <input
                  ref={avatarFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => avatarFileInputRef.current?.click()}
                  className="h-9 px-3.5 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                >
                  <SigreIcon name="upload" size={15} />
                  Carregar
                </button>
                <input
                  type="text"
                  placeholder="Link da fotografia"
                  value={editAvatar && editAvatar.startsWith('data:') ? '' : editAvatar || ''}
                  onChange={(e) => setEditAvatar(e.target.value)}
                  className="w-full h-9 text-[12.5px] px-3.5 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] placeholder:text-[#6E6E73] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
                />
                {editAvatar && (
                  <button
                    type="button"
                    onClick={() => setEditAvatar(null)}
                    className="w-9 h-9 rounded-full bg-[#f75142]/10 text-[#f75142] hover:bg-[#f75142] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                    title="Remover foto"
                  >
                    <SigreIcon name="delete" size={16} />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
              Nome completo
            </label>
            <input
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full h-11 text-[13.5px] px-4 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                Endereço de e-mail
              </label>
              <input
                type="email"
                required
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                className="w-full h-11 text-[13.5px] px-4 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                Telefone / WhatsApp
              </label>
              <input
                type="tel"
                placeholder="9XX XXX XXX"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                className="w-full h-11 text-[13.5px] px-4 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                N.º do Bilhete de Identidade (B.I.)
              </label>
              <input
                type="text"
                value={biNumber}
                onChange={(e) => setBiNumber(e.target.value.toUpperCase())}
                placeholder="000000000LA000"
                className="w-full h-11 text-[13px] uppercase font-mono px-4 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                N.º de Agente / Mecanográfico
              </label>
              <input
                type="text"
                value={agentNumber}
                onChange={(e) => setAgentNumber(e.target.value)}
                placeholder="AG-2026-8841"
                className="w-full h-11 text-[13px] font-mono px-4 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
              />
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
              Cargo / Função institucional
            </label>
            <input
              type="text"
              placeholder="Director Geral, Docente..."
              value={editRole}
              onChange={(e) => setEditRole(e.target.value)}
              className="w-full h-11 text-[13.5px] px-4 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
            />
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
              Unidade escolar / Instituição
            </label>
            <input
              type="text"
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
              placeholder="Nome da escola ou Direcção Municipal"
              className="w-full h-11 text-[13.5px] px-4 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
            />
          </div>

          <div className="pt-4 flex items-center justify-end gap-2 border-t border-[#E8E8ED]">
            <button
              type="button"
              onClick={closeModal}
              className="h-10 px-5 text-[13px] font-semibold text-[#383B42] bg-[#F2F2F7] hover:bg-[#E8E8ED] rounded-full transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <ActionProgressButton type="submit" variant="primary" icon="save" busyLabel="A guardar...">
              Guardar Alterações
            </ActionProgressButton>
          </div>
        </form>
      </ModalShell>

      {/* ========================================================================= */}
      {/* MODAL 2: PERSONAL INFORMATION                                             */}
      {/* ========================================================================= */}
      <ModalShell
        isOpen={activeModal === 'personal-info'}
        onClose={closeModal}
        title="Informações Pessoais e Registo"
        subtitle="Documentos oficiais e dados de identificação"
        icon="badge"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSavePersonalInfo} className="space-y-4">
          <SoftCard variant="inset" padding="sm" className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-[#f75142]/10 text-[#f75142] flex items-center justify-center shrink-0">
              <SigreIcon name="verified_user" size={18} filled />
            </div>
            <div className="text-[12.5px] text-[#232529]">
              <span className="font-semibold block">Documentação oficial verificada</span>
              <span className="text-[#6E6E73]">Registos vinculados ao SIGRE Quêssua.</span>
            </div>
          </SoftCard>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                N.º do Bilhete de Identidade (B.I.)
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={biNumber}
                  onChange={(e) => setBiNumber(e.target.value.toUpperCase())}
                  placeholder="000000000LA000"
                  className="w-full h-11 text-[13px] uppercase font-mono px-4 pr-10 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73] flex items-center">
                  <SigreIcon name="check_circle" size={16} />
                </span>
              </div>
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                N.º de Agente / Mecanográfico
              </label>
              <input
                type="text"
                value={agentNumber}
                onChange={(e) => setAgentNumber(e.target.value)}
                placeholder="AG-2026-8841"
                className="w-full h-11 text-[13px] font-mono px-4 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                Data de nascimento
              </label>
              <input
                type="date"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className="w-full h-11 text-[13.5px] px-4 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                Género
              </label>
              <div className="relative">
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="appearance-none w-full h-11 text-[13.5px] pl-4 pr-9 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30 cursor-pointer"
                >
                  <option value="Masculino">Masculino</option>
                  <option value="Feminino">Feminino</option>
                  <option value="Outro">Não especificado</option>
                </select>
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73] flex items-center">
                  <SigreIcon name="expand_more" size={18} />
                </span>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
              Morada residencial
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Bairro Sede, Quêssua, Malanje"
              className="w-full h-11 text-[13.5px] px-4 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
            />
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
              Unidade escolar / Instituição
            </label>
            <input
              type="text"
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
              className="w-full h-11 text-[13.5px] px-4 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#E8E8ED]">
            <div>
              <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                Contacto de emergência
              </label>
              <input
                type="text"
                value={emergencyContact}
                onChange={(e) => setEmergencyContact(e.target.value)}
                placeholder="Nome do responsável"
                className="w-full h-11 text-[13.5px] px-4 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                Telefone de emergência
              </label>
              <input
                type="tel"
                value={emergencyPhone}
                onChange={(e) => setEmergencyPhone(e.target.value)}
                placeholder="9XX XXX XXX"
                className="w-full h-11 text-[13.5px] px-4 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
              />
            </div>
          </div>

          <div className="pt-4 flex items-center justify-end gap-2 border-t border-[#E8E8ED]">
            <button
              type="button"
              onClick={closeModal}
              className="h-10 px-5 text-[13px] font-semibold text-[#383B42] bg-[#F2F2F7] hover:bg-[#E8E8ED] rounded-full transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <ActionProgressButton type="submit" variant="primary" icon="save" busyLabel="A guardar...">
              Guardar Informações
            </ActionProgressButton>
          </div>
        </form>
      </ModalShell>

      {/* ========================================================================= */}
      {/* MODAL 3: NOTIFICATIONS                                                    */}
      {/* ========================================================================= */}
      <ModalShell
        isOpen={activeModal === 'notifications'}
        onClose={closeModal}
        title="Notificações"
        subtitle="Canais e frequência dos avisos do sistema"
        icon="notifications"
        maxWidthClass="max-w-lg"
        footer={
          <div className="w-full flex justify-end">
            <button
              type="button"
              onClick={closeModal}
              className="h-10 px-6 bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-[13px] font-semibold rounded-full transition-colors cursor-pointer"
            >
              Concluir
            </button>
          </div>
        }
      >
        <div className="divide-y divide-[#E8E8ED]">
          {[
            {
              key: 'push' as const,
              title: 'Notificações no navegador',
              desc: 'Alertas imediatos no ambiente de trabalho',
            },
            {
              key: 'email' as const,
              title: 'Boletins e actas por e-mail',
              desc: 'Relatórios e confirmações no correio electrónico',
            },
            {
              key: 'academic' as const,
              title: 'Alertas académicos e notas',
              desc: 'Lançamento de notas trimestrais, presenças e faltas',
            },
            {
              key: 'announcements' as const,
              title: 'Comunicados da Direcção e Ministério',
              desc: 'Avisos institucionais e prazos do calendário lectivo',
            },
            {
              key: 'security' as const,
              title: 'Alertas de segurança',
              desc: 'Início de sessão em novos dispositivos e alteração de palavra-passe',
            },
            {
              key: 'sms' as const,
              title: 'Alertas por SMS de emergência',
              desc: 'Mensagens curtas em caso de suspensão de aulas',
            },
          ].map((item) => {
            const active = Boolean(notifications[item.key]);
            return (
              <div
                key={item.key}
                className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <span className="text-[13px] font-semibold text-[#232529] block">
                    {item.title}
                  </span>
                  <span className="text-[12px] text-[#6E6E73] block mt-0.5">{item.desc}</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={active}
                  onClick={() => handleToggleNotification(item.key)}
                  className={`w-12 h-6.5 rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
                    active ? 'bg-[#f75142]' : 'bg-[#E8E8ED]'
                  }`}
                >
                  <div
                    className={`w-4.5 h-4.5 rounded-full bg-white transition-transform ${
                      active ? 'translate-x-5.5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>
      </ModalShell>

      {/* ========================================================================= */}
      {/* MODAL 6: CHANGE PASSWORD                                                  */}
      {/* ========================================================================= */}
      <ModalShell
        isOpen={activeModal === 'change-password'}
        onClose={closeModal}
        title="Alterar Palavra-passe"
        subtitle="Actualize a sua palavra-passe com segurança"
        icon="lock"
        maxWidthClass="max-w-md"
      >
        {passwordSuccess ? (
          <SoftCard variant="inset" padding="lg" className="text-center space-y-2.5">
            <div className="w-12 h-12 bg-[#f75142]/10 text-[#f75142] rounded-full flex items-center justify-center mx-auto">
              <SigreIcon name="check_circle" size={26} filled />
            </div>
            <h5 className="text-[15px] font-bold text-[#232529]">
              Palavra-passe alterada com sucesso
            </h5>
            <p className="text-[12.5px] text-[#6E6E73]">
              As novas credenciais foram guardadas na plataforma.
            </p>
          </SoftCard>
        ) : (
          <form onSubmit={handleChangePassword} className="space-y-4">
            {passwordError && (
              <div className="p-3.5 bg-[#f75142]/10 text-[#f75142] text-[12.5px] font-medium rounded-[16px] flex items-center gap-2">
                <SigreIcon name="error" size={18} className="shrink-0" />
                <span>{passwordError}</span>
              </div>
            )}

            <div>
              <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                Palavra-passe actual
              </label>
              <div className="relative">
                <input
                  type={showCurrentPw ? 'text' : 'password'}
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full h-11 text-[13.5px] px-4 pr-11 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPw(!showCurrentPw)}
                  aria-label="Mostrar ou ocultar palavra-passe actual"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73] hover:text-[#232529] cursor-pointer"
                >
                  <SigreIcon name={showCurrentPw ? 'visibility_off' : 'visibility'} size={18} />
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                Nova palavra-passe
              </label>
              <div className="relative">
                <input
                  type={showNewPw ? 'text' : 'password'}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full h-11 text-[13.5px] px-4 pr-11 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPw(!showNewPw)}
                  aria-label="Mostrar ou ocultar nova palavra-passe"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73] hover:text-[#232529] cursor-pointer"
                >
                  <SigreIcon name={showNewPw ? 'visibility_off' : 'visibility'} size={18} />
                </button>
              </div>

              {newPassword && (
                <div className="mt-2 space-y-1">
                  <div className="h-1.5 w-full bg-[#F2F2F7] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#f75142] transition-all duration-300"
                      style={{ width: `${pwStrength}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-[#6E6E73]">
                    <span>Força da palavra-passe</span>
                    <span className="font-semibold text-[#232529]">
                      {pwStrength <= 25
                        ? 'Fraca'
                        : pwStrength <= 50
                        ? 'Média'
                        : pwStrength <= 75
                        ? 'Boa'
                        : 'Forte e segura'}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                Confirmar nova palavra-passe
              </label>
              <div className="relative">
                <input
                  type={showConfirmPw ? 'text' : 'password'}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full h-11 text-[13.5px] px-4 pr-11 bg-[#F2F2F7] border-0 rounded-[14px] text-[#232529] focus:outline-none focus:ring-2 focus:ring-[#f75142]/30"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPw(!showConfirmPw)}
                  aria-label="Mostrar ou ocultar confirmação"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73] hover:text-[#232529] cursor-pointer"
                >
                  <SigreIcon name={showConfirmPw ? 'visibility_off' : 'visibility'} size={18} />
                </button>
              </div>
            </div>

            <SoftCard variant="inset" padding="sm" className="text-[12px] text-[#6E6E73] space-y-1">
              <div className="font-semibold text-[#232529]">Requisitos de segurança</div>
              <div
                className={`flex items-center gap-1.5 ${
                  newPassword.length >= 8 ? 'text-[#232529] font-semibold' : 'text-[#6E6E73]'
                }`}
              >
                <SigreIcon name="check" size={14} /> Pelo menos 8 caracteres
              </div>
              <div
                className={`flex items-center gap-1.5 ${
                  /[A-Z]/.test(newPassword) ? 'text-[#232529] font-semibold' : 'text-[#6E6E73]'
                }`}
              >
                <SigreIcon name="check" size={14} /> Letras maiúsculas e minúsculas
              </div>
              <div
                className={`flex items-center gap-1.5 ${
                  /[0-9]/.test(newPassword) ? 'text-[#232529] font-semibold' : 'text-[#6E6E73]'
                }`}
              >
                <SigreIcon name="check" size={14} /> Pelo menos um número
              </div>
            </SoftCard>

            <div className="pt-3 flex items-center justify-end gap-2 border-t border-[#E8E8ED]">
              <button
                type="button"
                onClick={closeModal}
                className="h-10 px-5 text-[13px] font-semibold text-[#383B42] bg-[#F2F2F7] hover:bg-[#E8E8ED] rounded-full transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <ActionProgressButton type="submit" variant="primary" icon="lock" busyLabel="A alterar...">
                Alterar Palavra-passe
              </ActionProgressButton>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
};
