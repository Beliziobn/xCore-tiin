import React, { useCallback, useEffect, useState } from 'react';
import {
  Fingerprint,
  ScanFace,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Trash2,
} from 'lucide-react';
import type { UserAccount } from '../../types';
import { NativeBottomSheet } from './NativeBottomSheet';
import { NativeActionButton } from './NativeActionButtons';
import {
  SIGRE_OPEN_SECURITY_MODES_EVENT,
  authenticateBiometric,
  enrollBiometric,
  getApkNewAccountRegistrationsCount,
  getApkOpenCount,
  getAvailableBiometricTypes,
  getBiometricBindingForEmail,
  getBiometricCapabilities,
  getBiometricTypeLabel,
  isBiometricPromptDismissed,
  markBiometricPromptDismissed,
  removeBiometric,
  shouldPromptBiometricOnboarding,
  type BiometricBinding,
  type BiometricCapabilities,
  type BiometricPromptType,
  type SecurityModesModalDetail,
} from '../../utils/biometricAuth';

export interface SecurityModesModalProps {
  currentUser: UserAccount | null;
  isApkMode: boolean;
  isBootSplashVisible?: boolean;
}

function getBiometricOptionIcon(type: BiometricPromptType) {
  return type === 'face' ? ScanFace : Fingerprint;
}

function getBiometricOptionDescription(type: BiometricPromptType): string {
  if (type === 'face') {
    return 'Validação facial protegida pelo próprio sistema do telemóvel. Apenas o seu rosto cadastrado é aceite.';
  }
  if (type === 'fingerprint') {
    return 'Leitura da impressão digital protegida pelo Android Keystore. Apenas a sua digital vinculada é aceite.';
  }
  return 'Autenticação biométrica protegida pelo próprio sistema do dispositivo.';
}

export const SecurityModesModal: React.FC<SecurityModesModalProps> = ({
  currentUser,
  isApkMode,
  isBootSplashVisible = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [reason, setReason] = useState<SecurityModesModalDetail['reason']>('profile');
  const [targetEmail, setTargetEmail] = useState('');
  const [targetName, setTargetName] = useState('');
  const [capabilities, setCapabilities] = useState<BiometricCapabilities | null>(null);
  const [binding, setBinding] = useState<BiometricBinding | null>(null);
  const [busyType, setBusyType] = useState<BiometricPromptType | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [autoCheckedEmail, setAutoCheckedEmail] = useState<string>('');

  const refreshState = useCallback(async (emailOverride?: string) => {
    const email = (emailOverride ?? currentUser?.email ?? targetEmail ?? '').trim().toLowerCase();
    const caps = await getBiometricCapabilities();
    setCapabilities(caps);
    setBinding(email ? getBiometricBindingForEmail(email) : null);
    return caps;
  }, [currentUser?.email, targetEmail]);

  useEffect(() => {
    const handleOpen = (ev: Event) => {
      const detail = ((ev as CustomEvent).detail || {}) as SecurityModesModalDetail;
      const email = (detail.email || currentUser?.email || '').trim().toLowerCase();
      const name =
        detail.userName ||
        currentUser?.fullName ||
        `${currentUser?.firstName || ''} ${currentUser?.lastName || ''}`.trim();
      setReason(detail.reason || 'profile');
      setTargetEmail(email);
      setTargetName(name);
      setFeedback(null);
      setIsOpen(true);
      void refreshState(email);
    };
    window.addEventListener(SIGRE_OPEN_SECURITY_MODES_EVENT, handleOpen);
    return () => window.removeEventListener(SIGRE_OPEN_SECURITY_MODES_EVENT, handleOpen);
  }, [currentUser?.email, currentUser?.fullName, currentUser?.firstName, currentUser?.lastName, refreshState]);

  // Auto-prompt existing linked accounts on APK 2nd+ open (never if phone has no biometrics)
  useEffect(() => {
    if (!isApkMode || isBootSplashVisible || !currentUser?.email) return;
    const cleanEmail = currentUser.email.trim().toLowerCase();
    if (autoCheckedEmail === cleanEmail) return;
    setAutoCheckedEmail(cleanEmail);

    let cancelled = false;
    const check = async () => {
      const caps = await getBiometricCapabilities();
      if (cancelled) return;
      const existing = getBiometricBindingForEmail(cleanEmail);
      const shouldPrompt = shouldPromptBiometricOnboarding({
        isApkMode,
        email: cleanEmail,
        isNewApkRegistration: false,
        capabilities: caps,
        hasBinding: Boolean(existing),
        isDismissed: isBiometricPromptDismissed(cleanEmail),
        apkOpenCount: getApkOpenCount(),
        apkNewRegistrationCount: getApkNewAccountRegistrationsCount(),
        isFirstApkLogin: true,
      });

      if (shouldPrompt) {
        window.setTimeout(() => {
          if (cancelled) return;
          setCapabilities(caps);
          setBinding(existing);
          setTargetEmail(cleanEmail);
          setTargetName(
            currentUser.fullName || `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim()
          );
          setReason('onboarding_existing');
          setFeedback(null);
          setIsOpen(true);
        }, 1200);
      }
    };

    void check();
    return () => {
      cancelled = true;
    };
  }, [isApkMode, isBootSplashVisible, currentUser?.email, currentUser?.fullName, currentUser?.firstName, currentUser?.lastName, autoCheckedEmail]);

  const handleClose = () => {
    if (reason !== 'profile' && targetEmail) {
      markBiometricPromptDismissed(targetEmail);
    }
    setFeedback(null);
    setIsOpen(false);
  };

  const handleEnroll = async (type: BiometricPromptType) => {
    if (!targetEmail) {
      setFeedback({ kind: 'error', text: 'Inicie sessão antes de vincular a biometria.' });
      return;
    }
    setBusyType(type);
    setFeedback(null);
    try {
      const res = await enrollBiometric(targetEmail, type, targetName);
      if (res.ok) {
        setBinding(getBiometricBindingForEmail(targetEmail));
        setFeedback({
          kind: 'success',
          text: `${getBiometricTypeLabel(type)} vinculado com segurança à sua conta.`,
        });
      } else if (res.errorCode !== 'cancelled') {
        const isFaceLegacyError =
          type === 'face' &&
          (res.errorCode === 'keystore_error' || res.errorCode === 'auth_error');
        setFeedback({
          kind: 'error',
          text: isFaceLegacyError
            ? 'Confirme que o reconhecimento facial está activo nas definições do telefone ou use a Impressão digital.'
            : res.errorMessage || `Não foi possível vincular ${getBiometricTypeLabel(type)}.`,
        });
      }
    } finally {
      setBusyType(null);
    }
  };

  const handleTest = async (type: BiometricPromptType) => {
    if (!targetEmail) return;
    setBusyType(type);
    setFeedback(null);
    try {
      const res = await authenticateBiometric(targetEmail, type);
      if (res.ok) {
        setBinding(getBiometricBindingForEmail(targetEmail));
        setFeedback({
          kind: 'success',
          text: `${getBiometricTypeLabel(type)} validado pelo sistema do dispositivo.`,
        });
      } else {
        setBinding(getBiometricBindingForEmail(targetEmail));
        if (res.errorCode !== 'cancelled') {
          setFeedback({
            kind: 'error',
            text: res.errorMessage || 'A biometria não corresponde à registada neste dispositivo.',
          });
        }
      }
    } finally {
      setBusyType(null);
    }
  };

  const handleRemove = (type: BiometricPromptType) => {
    if (!targetEmail) return;
    removeBiometric(targetEmail, type);
    setBinding(getBiometricBindingForEmail(targetEmail));
    setFeedback({
      kind: 'success',
      text: `${getBiometricTypeLabel(type)} removido deste dispositivo.`,
    });
  };

  if (!isOpen) return null;

  const availableTypes = capabilities ? getAvailableBiometricTypes(capabilities) : [];
  const hasAnyBound = Boolean(binding && binding.types.length > 0);
  const subtitle =
    reason === 'onboarding_new_15'
      ? 'Vincule já a biometria deste telefone para entrar mais rápido nas próximas sessões.'
      : reason === 'onboarding_existing'
      ? 'O seu telefone suporta autenticação biométrica. Vincule-a agora para facilitar o início de sessão.'
      : 'Gira os métodos biométricos guardados e validados pelo sistema deste dispositivo.';

  const headingTitle =
    reason === 'profile'
      ? 'Modos de segurança'
      : availableTypes.length === 1 && availableTypes[0] === 'face'
      ? 'Activar Face ID'
      : availableTypes.length === 1 && availableTypes[0] === 'fingerprint'
      ? 'Activar impressão digital'
      : 'Activar biometria';

  return (
    <NativeBottomSheet
      isOpen={isOpen}
      onClose={handleClose}
      title={headingTitle}
      maxHeightClass="max-h-[88vh]"
      footer={
        <div className="flex flex-col gap-2 w-full">
          <NativeActionButton
            type="button"
            variant={hasAnyBound ? 'filled' : 'tonal'}
            onClick={handleClose}
            className="w-full"
          >
            {hasAnyBound ? (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Concluir</span>
              </>
            ) : (
              <span>{reason === 'profile' ? 'Fechar' : 'Agora não'}</span>
            )}
          </NativeActionButton>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-[13px] leading-relaxed text-[#6E6E73]">{subtitle}</p>

        {!capabilities ? (
          <div className="flex items-center justify-center gap-2 py-8 text-[13px] text-[#6E6E73]">
            <Loader2 className="w-4 h-4 animate-spin text-[#E05A4F]" />
            <span>A verificar os sensores do dispositivo...</span>
          </div>
        ) : !capabilities.supported || availableTypes.length === 0 ? (
          <div className="p-4 rounded-[14px] bg-[#F5F5F7] border border-[#E5E5EA] flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-[#6E6E73] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-[14px] font-semibold text-[#232529]">
                Biometria não disponível neste dispositivo
              </p>
              <p className="text-[12px] leading-snug text-[#6E6E73]">
                {capabilities.status === 'none_enrolled'
                  ? 'Adicione primeiro uma impressão digital ou Face ID nas definições do telefone para poder vinculá-lo aqui.'
                  : 'Este equipamento não dispõe de sensor biométrico compatível. O acesso continuará a funcionar com palavra-passe.'}
              </p>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {availableTypes.map((type) => {
              const Icon = getBiometricOptionIcon(type);
              const isLinked = Boolean(binding?.types.includes(type));
              const isBusy = busyType === type;

              return (
                <div
                  key={type}
                  className="p-3.5 rounded-[14px] bg-[#F5F5F7] border border-[#E5E5EA] space-y-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-[12px] bg-[#FFFFFF] border border-[#E5E5EA] flex items-center justify-center shrink-0">
                      {isBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#E05A4F]" />
                      ) : (
                        <Icon className="w-4 h-4 text-[#E05A4F]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[14px] font-semibold text-[#232529]">
                          {getBiometricTypeLabel(type)}
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                            isLinked
                              ? 'bg-[#F3F5F8] text-[#1E2024]'
                              : 'bg-[#FFFFFF] text-[#6E6E73] border border-[#E5E5EA]'
                          }`}
                        >
                          {isLinked ? 'Vinculada' : 'Não activa'}
                        </span>
                      </div>
                      <p className="text-[12px] leading-snug text-[#6E6E73] mt-0.5">
                        {getBiometricOptionDescription(type)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {!isLinked ? (
                      <NativeActionButton
                        type="button"
                        variant="filled"
                        disabled={isBusy || busyType !== null}
                        onClick={() => void handleEnroll(type)}
                        className="flex-1"
                      >
                        <Icon className="w-4 h-4" />
                        <span>Activar {getBiometricTypeLabel(type)}</span>
                      </NativeActionButton>
                    ) : (
                      <>
                        <NativeActionButton
                          type="button"
                          variant="outlined"
                          disabled={isBusy || busyType !== null}
                          onClick={() => void handleTest(type)}
                          className="flex-1"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          <span>Validar agora</span>
                        </NativeActionButton>
                        <button
                          type="button"
                          aria-label={`Remover ${getBiometricTypeLabel(type)}`}
                          onClick={() => handleRemove(type)}
                          disabled={isBusy || busyType !== null}
                          className="w-10 h-10 rounded-full bg-[#FFFFFF] border border-[#E5E5EA] flex items-center justify-center text-[#6E6E73] hover:text-[#E05A4F] transition-colors shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}

            <p className="text-[11px] leading-snug text-[#6E6E73] px-1">
              As suas impressões digitais e o Face ID ficam guardados exclusivamente no chip de segurança do telefone. Se uma nova biometria for adicionada nas definições do aparelho, o SIGRE pedirá novamente a palavra-passe.
            </p>
          </div>
        )}

        {feedback && (
          <div
            role="status"
            className={`flex items-start gap-2.5 p-3 rounded-[12px] border text-[12px] leading-snug ${
              feedback.kind === 'success'
                ? 'bg-[#F3F5F8] border-[#F3F5F8] text-[#1E2024]'
                : 'bg-[#FDECEB] border-[#FDECEB] text-[#C94237]'
            }`}
          >
            {feedback.kind === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}
      </div>
    </NativeBottomSheet>
  );
};
