import React, { useState, useEffect, useRef } from 'react';
import { verifyPassword, updatePassword, hasRegisteredPassword } from '../../utils/passwordService';
import { compressImageFileToDataUrl } from '../../utils/imageCompressor';
import { User, CreditCard, Bell, Lock, X, Check, Camera, ArrowLeft, ShieldCheck, Fingerprint } from 'lucide-react';
import { triggerOpenApkPermissionsModal } from '../../utils/mobilePermissions';
import { triggerOpenSecurityModesModal } from '../../utils/biometricAuth';
import { SigreIcon } from '../ui/SigreIcon';
import { ModalShell, SoftCard } from '../ui/SigrePrimitives';
import { SigreDatePicker } from '../ui/SigreDatePicker';
import {
  GroupedActionList,
  NativeActionButton,
  NativeActionButtons,
  NativeOutlinedInput,
  NativeOutlinedSelect,
} from '../mobile-native';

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
  const [biNumber, setBiNumber] = useState(user.biNumber || savedExtra.biNumber || '');
  const [agentNumber, setAgentNumber] = useState(user.agentNumber || savedExtra.agentNumber || '');
  const [birthDate, setBirthDate] = useState(user.birthDate || savedExtra.birthDate || '');
  const [gender, setGender] = useState(user.gender || savedExtra.gender || 'Masculino');
  const [address, setAddress] = useState(user.address || savedExtra.address || '');
  const [emergencyContact, setEmergencyContact] = useState(
    user.emergencyContact || savedExtra.emergencyContact || ''
  );
  const [emergencyPhone, setEmergencyPhone] = useState(
    user.emergencyPhone || savedExtra.emergencyPhone || ''
  );
  const [schoolName, setSchoolName] = useState(
    user.schoolName || savedExtra.schoolName || ''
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
    if (user.birthDate || extra.birthDate) setBirthDate(user.birthDate || extra.birthDate || '');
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
        maxWidth: 250,
        maxHeight: 250,
        quality: 0.65,
        mimeType: 'image/jpeg',
        maxBytes: 28 * 1024,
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
    showToast('Perfil e dados de registo actualizados.');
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
    showToast('Informações pessoais guardadas.');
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
    showToast('Preferência de notificação actualizada.');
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
      setPasswordError('Informe a sua palavra-passe actual.');
      showToast('Informe a sua palavra-passe actual.');
      return;
    }

    if (hasRegisteredPassword(targetEmail) || hasRegisteredPassword(user.email)) {
      const isCurrentValid =
        verifyPassword(targetEmail, currentPassword) || verifyPassword(user.email, currentPassword);
      if (!isCurrentValid) {
        setPasswordError('A palavra-passe actual informada está incorrecta.');
        showToast('A palavra-passe actual informada está incorrecta.');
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
    showToast('Palavra-passe alterada com sucesso.');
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
        <div className="fixed top-5 right-5 z-[9999] bg-[#FFFFFF] text-[#1F1F1F] px-4 py-3 rounded-[16px] border border-[#E1E3E8] shadow-[0_8px_24px_rgba(31,31,31,0.12)] flex items-center gap-3 text-[13px] font-medium animate-in fade-in slide-in-from-top-4 duration-200 max-w-md">
          <div className="w-8 h-8 rounded-full bg-[#FDECEB] text-[#E05A4F] flex items-center justify-center shrink-0">
            <Check className="w-4 h-4" />
          </div>
          <span className="flex-1 min-w-0">{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            aria-label="Fechar aviso"
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F3F5F8] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Body Content - Omitted if modalsOnly */}
      {!modalsOnly && (
        <>
          {/* Top Header if requested */}
          {showBackHeader && (
            <div className="flex items-center justify-between py-3 mb-4">
              {onBack ? (
                <button
                  type="button"
                  onClick={onBack}
                  className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-[#F3F5F8] hover:bg-[#E1E3E8] flex items-center justify-center text-[#1F1F1F] transition-colors cursor-pointer"
                  title="Voltar"
                  aria-label="Voltar"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
              ) : (
                <div className="w-11" />
              )}
              <h2 className="text-[18px] font-semibold text-[#1F1F1F] tracking-tight">{title}</h2>
              <div className="w-11" />
            </div>
          )}

          {/* Profile Header Card — Centered MD3 Light layout */}
          {!hideProfileHeaderCard && (
            <div className="bg-[#FFFFFF] rounded-[20px] p-6 border border-[#E1E3E8] mb-6 flex flex-col items-center text-center">
              <div className="relative mb-3.5">
                {editAvatar || user.avatar ? (
                  <img
                    src={(editAvatar || user.avatar) as string}
                    alt={editName || user.name}
                    className="w-20 h-20 rounded-full object-cover ring-2 ring-[#F3F5F8]"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-full bg-[#E05A4F] text-white font-semibold text-[28px] flex items-center justify-center">
                    {(editName || user.name) ? (editName || user.name).charAt(0).toUpperCase() : 'U'}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setActiveModal('manage-profile')}
                  className="absolute -bottom-1.5 -right-1.5 min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[#FFFFFF] text-[#E05A4F] border border-[#E1E3E8] shadow-[0_2px_8px_rgba(31,31,31,0.08)] flex items-center justify-center hover:bg-[#F3F5F8] transition-colors cursor-pointer"
                  title="Alterar Foto ou Dados"
                  aria-label="Alterar foto ou dados do perfil"
                >
                  <Camera className="w-4 h-4" />
                </button>
              </div>

              <h3 className="text-[18px] font-semibold text-[#1F1F1F] leading-snug max-w-full truncate">
                {editName || user.name}
              </h3>
              <p className="text-[13px] text-[#5F6368] mt-0.5 max-w-full truncate">
                {editEmail || user.email}
              </p>
              {(editRole || user.roleTitle) && (
                <span className="inline-flex items-center mt-2.5 text-[12px] font-medium px-3 py-1 rounded-full bg-[#FDECEB] text-[#C94237]">
                  {editRole || user.roleTitle}
                </span>
              )}
            </div>
          )}

          {/* SECTION 1: Conta e Identificação */}
          <div id="secao-conta-dados" className="mb-5 scroll-mt-28">
            <GroupedActionList
              heading="Conta e Identificação"
              items={[
                {
                  id: 'btn-gerir-perfil',
                  title: 'Gerir perfil e contactos',
                  subtitle: `${editName || user.name}, ${editPhone || user.phone || 'Sem telefone'}`,
                  icon: <User className="w-5 h-5" />,
                  showChevron: true,
                  onClick: () => setActiveModal('manage-profile'),
                },
                {
                  id: 'btn-info-pessoais',
                  title: 'Informações pessoais e registo oficial',
                  subtitle: `B.I.: ${biNumber || 'Não definido'}${agentNumber ? `, Agente: ${agentNumber}` : ''}`,
                  icon: <CreditCard className="w-5 h-5" />,
                  showChevron: true,
                  onClick: () => setActiveModal('personal-info'),
                },
              ]}
            />
          </div>

          {/* SECTION 2: Preferências */}
          <div className="mb-5">
            <GroupedActionList
              heading="Preferências"
              items={[
                {
                  id: 'btn-notificacoes',
                  title: 'Notificações',
                  subtitle: 'Canais de alertas, boletins e comunicados',
                  icon: <Bell className="w-5 h-5" />,
                  showChevron: true,
                  onClick: () => setActiveModal('notifications'),
                },
                {
                  id: 'btn-permissoes-dispositivo',
                  title: 'Permissões e notificações do dispositivo',
                  subtitle: 'Alertas no topo do ecrã, localização e dispositivos opcionais',
                  icon: <ShieldCheck className="w-5 h-5" />,
                  showChevron: true,
                  onClick: () => triggerOpenApkPermissionsModal(),
                },
              ]}
            />
          </div>

          {/* SECTION 3: Segurança */}
          <div id="secao-seguranca-senha" className="mb-5 scroll-mt-28">
            <GroupedActionList
              heading="Segurança"
              items={[
                {
                  id: 'btn-modos-seguranca',
                  title: 'Modos de segurança',
                  subtitle: 'Vincular impressão digital ou Face ID para iniciar sessão',
                  icon: <Fingerprint className="w-5 h-5" />,
                  showChevron: true,
                  onClick: () =>
                    triggerOpenSecurityModesModal({
                      reason: 'profile',
                      email: user.email,
                      userName: user.name,
                    }),
                },
                {
                  id: 'btn-alterar-senha',
                  title: 'Alterar palavra-passe',
                  subtitle: 'Actualize as suas credenciais de acesso',
                  icon: <Lock className="w-5 h-5" />,
                  showChevron: true,
                  onClick: () => setActiveModal('change-password'),
                },
              ]}
            />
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
        icon="person"
        maxWidthClass="max-w-lg"
        footer={
          <NativeActionButtons direction="row" className="justify-end w-full">
            <NativeActionButton type="button" variant="outlined" onClick={closeModal}>
              Cancelar
            </NativeActionButton>
            <NativeActionButton
              type="submit"
              form="profile-manage-form"
              variant="primary"
              icon="save"
            >
              Guardar Alterações
            </NativeActionButton>
          </NativeActionButtons>
        }
      >
        <form id="profile-manage-form" onSubmit={handleSaveManageProfile} className="space-y-4">
          <div className="flex items-center gap-4 pb-4 border-b border-[#E1E3E8]">
            <div className="relative shrink-0">
              {editAvatar ? (
                <img
                  src={editAvatar}
                  alt="Avatar"
                  className="w-16 h-16 rounded-full object-cover ring-2 ring-[#E05A4F]/30"
                />
              ) : (
                <div className="w-16 h-16 rounded-full bg-[#F3F5F8] text-[#E05A4F] font-semibold text-2xl flex items-center justify-center border border-[#E1E3E8]">
                  {editName ? editName.charAt(0).toUpperCase() : 'U'}
                </div>
              )}
            </div>
            <div className="flex-1 min-w-0 space-y-2">
              <div className="text-[12px] font-medium text-[#5F6368]">Foto de perfil</div>
              <div className="flex flex-wrap items-center gap-2">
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
                  className="min-h-[44px] h-11 px-4 bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] rounded-full text-[13px] font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                >
                  <SigreIcon name="upload" size={16} />
                  Carregar
                </button>
                {editAvatar && (
                  <button
                    type="button"
                    onClick={() => setEditAvatar(null)}
                    className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[#FDECEB] text-[#C94237] hover:bg-[#FDECEB]/80 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                    title="Remover foto"
                    aria-label="Remover foto"
                  >
                    <SigreIcon name="delete" size={18} />
                  </button>
                )}
              </div>
            </div>
          </div>

          <NativeOutlinedInput
            label="Link da fotografia (opcional)"
            type="text"
            placeholder="https://..."
            value={editAvatar && editAvatar.startsWith('data:') ? '' : editAvatar || ''}
            onChange={(e) => setEditAvatar(e.target.value)}
          />

          <NativeOutlinedInput
            label="Nome completo"
            type="text"
            required
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <NativeOutlinedInput
              label="Endereço de e-mail"
              type="email"
              required
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
            />

            <NativeOutlinedInput
              label="Telefone / WhatsApp"
              type="tel"
              placeholder="9XX XXX XXX"
              value={editPhone}
              onChange={(e) => setEditPhone(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <NativeOutlinedInput
              label="N.º do Bilhete de Identidade (B.I.)"
              type="text"
              value={biNumber}
              onChange={(e) => setBiNumber(e.target.value.toUpperCase())}
              placeholder="000000000LA000"
              className="uppercase font-mono"
            />

            <NativeOutlinedInput
              label="N.º de Agente / Mecanográfico"
              type="text"
              value={agentNumber}
              onChange={(e) => setAgentNumber(e.target.value)}
              placeholder="AG-2026-8841"
              className="font-mono"
            />
          </div>

          <NativeOutlinedInput
            label="Cargo / Função institucional"
            type="text"
            placeholder="Director Geral, Docente..."
            value={editRole}
            onChange={(e) => setEditRole(e.target.value)}
          />

          <NativeOutlinedInput
            label="Unidade escolar / Instituição"
            type="text"
            value={schoolName}
            onChange={(e) => setSchoolName(e.target.value)}
            placeholder="Nome da escola ou Direcção Municipal"
          />
        </form>
      </ModalShell>

      {/* ========================================================================= */}
      {/* MODAL 2: PERSONAL INFORMATION                                             */}
      {/* ========================================================================= */}
      <ModalShell
        isOpen={activeModal === 'personal-info'}
        onClose={closeModal}
        title="Informações Pessoais e Registo"
        icon="badge"
        maxWidthClass="max-w-lg"
        footer={
          <NativeActionButtons direction="row" className="justify-end w-full">
            <NativeActionButton type="button" variant="outlined" onClick={closeModal}>
              Cancelar
            </NativeActionButton>
            <NativeActionButton
              type="submit"
              form="profile-personal-info-form"
              variant="primary"
              icon="save"
            >
              Guardar Informações
            </NativeActionButton>
          </NativeActionButtons>
        }
      >
        <form id="profile-personal-info-form" onSubmit={handleSavePersonalInfo} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <NativeOutlinedInput
              label="N.º do Bilhete de Identidade (B.I.)"
              type="text"
              value={biNumber}
              onChange={(e) => setBiNumber(e.target.value.toUpperCase())}
              placeholder="000000000LA000"
              className="uppercase font-mono"
            />

            <NativeOutlinedInput
              label="N.º de Agente / Mecanográfico"
              type="text"
              value={agentNumber}
              onChange={(e) => setAgentNumber(e.target.value)}
              placeholder="AG-2026-8841"
              className="font-mono"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[12px] font-medium text-[#5F6368] mb-1.5">
                Data de nascimento
              </label>
              <SigreDatePicker
                value={birthDate}
                onChange={(val) => setBirthDate(val)}
                aria-label="Data de nascimento"
              />
            </div>

            <div className="sm:pt-[22px]">
              <NativeOutlinedSelect
                label="Género"
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                options={[
                  { value: 'Masculino', label: 'Masculino' },
                  { value: 'Feminino', label: 'Feminino' },
                  { value: 'Outro', label: 'Não especificado' },
                ]}
              />
            </div>
          </div>

          <NativeOutlinedInput
            label="Morada residencial"
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Bairro Sede, Quêssua, Malanje"
          />

          <NativeOutlinedInput
            label="Unidade escolar / Instituição"
            type="text"
            value={schoolName}
            onChange={(e) => setSchoolName(e.target.value)}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-3 border-t border-[#E1E3E8]">
            <NativeOutlinedInput
              label="Contacto de emergência"
              type="text"
              value={emergencyContact}
              onChange={(e) => setEmergencyContact(e.target.value)}
              placeholder="Nome do responsável"
            />
            <NativeOutlinedInput
              label="Telefone de emergência"
              type="tel"
              value={emergencyPhone}
              onChange={(e) => setEmergencyPhone(e.target.value)}
              placeholder="9XX XXX XXX"
            />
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
        icon="notifications"
        maxWidthClass="max-w-lg"
        footer={
          <div className="w-full flex justify-end">
            <NativeActionButton type="button" variant="tonal" onClick={closeModal}>
              Concluir
            </NativeActionButton>
          </div>
        }
      >
        <div className="flex flex-col gap-[3px]">
          {[
            { key: 'push' as const, title: 'Notificações no navegador', subtitle: 'Alertas imediatos durante a sessão' },
            { key: 'email' as const, title: 'Boletins e actas por e-mail', subtitle: 'Cópias oficiais e resumos periódicos' },
            { key: 'academic' as const, title: 'Alertas académicos e notas', subtitle: 'Mini-pautas, prazos e lançamentos' },
            { key: 'announcements' as const, title: 'Comunicados da Direcção', subtitle: 'Circulares e editais institucionais' },
            { key: 'security' as const, title: 'Alertas de segurança', subtitle: 'Inícios de sessão e alterações da conta' },
            { key: 'sms' as const, title: 'Alertas por SMS de emergência', subtitle: 'Avisos urgentes fora da plataforma' },
          ].map((item, idx, arr) => {
            const active = Boolean(notifications[item.key]);
            const isFirst = idx === 0;
            const isLast = idx === arr.length - 1;
            const radiusClass =
              isFirst && isLast
                ? 'rounded-[16px]'
                : isFirst
                ? 'rounded-t-[16px] rounded-b-[4px]'
                : isLast
                ? 'rounded-t-[4px] rounded-b-[16px]'
                : 'rounded-[4px]';
            return (
              <button
                key={item.key}
                type="button"
                role="switch"
                aria-checked={active}
                onClick={() => handleToggleNotification(item.key)}
                className={`w-full min-h-[48px] px-4 py-3 bg-[#F3F5F8] hover:bg-[#EBEEF2] transition-colors flex items-center justify-between gap-4 text-left cursor-pointer ${radiusClass}`}
              >
                <div className="min-w-0 flex-1">
                  <span className="text-[14px] font-medium text-[#1F1F1F] block leading-snug">
                    {item.title}
                  </span>
                  <span className="text-[12px] text-[#5F6368] block leading-snug mt-0.5">
                    {item.subtitle}
                  </span>
                </div>
                <span
                  aria-hidden="true"
                  className={`relative w-[52px] h-[32px] rounded-full transition-colors shrink-0 flex items-center px-[3px] ${
                    active ? 'bg-[#E05A4F]' : 'bg-[#E1E3E8] ring-1 ring-inset ring-[#747775]/40'
                  }`}
                >
                  <span
                    className={`rounded-full bg-[#FFFFFF] shadow-sm transition-transform duration-200 ${
                      active ? 'w-6 h-6 translate-x-[20px]' : 'w-4 h-4 translate-x-[3px] bg-[#747775]'
                    }`}
                  />
                </span>
              </button>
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
        icon="lock"
        maxWidthClass="max-w-md"
        footer={
          passwordSuccess ? undefined : (
            <NativeActionButtons direction="row" className="justify-end w-full">
              <NativeActionButton type="button" variant="outlined" onClick={closeModal}>
                Cancelar
              </NativeActionButton>
              <NativeActionButton
                type="submit"
                form="profile-change-password-form"
                variant="primary"
                icon="lock"
              >
                Alterar Palavra-passe
              </NativeActionButton>
            </NativeActionButtons>
          )
        }
      >
        {passwordSuccess ? (
          <SoftCard variant="inset" padding="lg" className="text-center space-y-2.5 bg-[#F3F5F8] border-0">
            <div className="w-12 h-12 bg-[#FDECEB] text-[#E05A4F] rounded-full flex items-center justify-center mx-auto">
              <SigreIcon name="check_circle" size={26} filled />
            </div>
            <h5 className="text-[16px] font-semibold text-[#1F1F1F]">
              Palavra-passe alterada com sucesso
            </h5>
            <p className="text-[13px] text-[#5F6368]">
              As novas credenciais foram guardadas na plataforma.
            </p>
          </SoftCard>
        ) : (
          <form id="profile-change-password-form" onSubmit={handleChangePassword} className="space-y-4">
            {passwordError && (
              <div className="p-3.5 bg-[#FDECEB] text-[#C94237] text-[13px] font-medium rounded-[12px] flex items-center gap-2">
                <SigreIcon name="error" size={18} className="shrink-0" />
                <span>{passwordError}</span>
              </div>
            )}

            <div className="relative">
              <NativeOutlinedInput
                label="Palavra-passe actual"
                type={showCurrentPw ? 'text' : 'password'}
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="pr-12"
              />
              <button
                type="button"
                onClick={() => setShowCurrentPw(!showCurrentPw)}
                aria-label="Mostrar ou ocultar palavra-passe actual"
                className="absolute right-1 top-1 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#5F6368] hover:text-[#1F1F1F] cursor-pointer"
              >
                <SigreIcon name={showCurrentPw ? 'visibility_off' : 'visibility'} size={20} />
              </button>
            </div>

            <div>
              <div className="relative">
                <NativeOutlinedInput
                  label="Nova palavra-passe"
                  type={showNewPw ? 'text' : 'password'}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPw(!showNewPw)}
                  aria-label="Mostrar ou ocultar nova palavra-passe"
                  className="absolute right-1 top-1 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#5F6368] hover:text-[#1F1F1F] cursor-pointer"
                >
                  <SigreIcon name={showNewPw ? 'visibility_off' : 'visibility'} size={20} />
                </button>
              </div>

              {newPassword && (
                <div className="mt-2 space-y-1">
                  <div className="h-1.5 w-full bg-[#F3F5F8] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#E05A4F] transition-all duration-300"
                      style={{ width: `${pwStrength}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[12px] text-[#5F6368]">
                    <span>Força da palavra-passe</span>
                    <span className="font-medium text-[#1F1F1F]">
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

            <div className="relative">
              <NativeOutlinedInput
                label="Confirmar nova palavra-passe"
                type={showConfirmPw ? 'text' : 'password'}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="pr-12"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPw(!showConfirmPw)}
                aria-label="Mostrar ou ocultar confirmação"
                className="absolute right-1 top-1 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#5F6368] hover:text-[#1F1F1F] cursor-pointer"
              >
                <SigreIcon name={showConfirmPw ? 'visibility_off' : 'visibility'} size={20} />
              </button>
            </div>

            <div className="rounded-[12px] bg-[#F3F5F8] p-3.5 text-[12px] text-[#5F6368] space-y-1.5">
              <div className="font-medium text-[#1F1F1F]">Requisitos de segurança</div>
              <div
                className={`flex items-center gap-1.5 ${
                  newPassword.length >= 8 ? 'text-[#1F1F1F] font-medium' : 'text-[#5F6368]'
                }`}
              >
                <SigreIcon name="check" size={14} /> Pelo menos 8 caracteres
              </div>
              <div
                className={`flex items-center gap-1.5 ${
                  /[A-Z]/.test(newPassword) ? 'text-[#1F1F1F] font-medium' : 'text-[#5F6368]'
                }`}
              >
                <SigreIcon name="check" size={14} /> Letras maiúsculas e minúsculas
              </div>
              <div
                className={`flex items-center gap-1.5 ${
                  /[0-9]/.test(newPassword) ? 'text-[#1F1F1F] font-medium' : 'text-[#5F6368]'
                }`}
              >
                <SigreIcon name="check" size={14} /> Pelo menos um número
              </div>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
};
