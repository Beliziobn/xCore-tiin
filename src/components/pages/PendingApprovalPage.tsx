import React, { useState } from 'react';
import type { UserAccount } from '../../types';
import {
  checkUserApprovalStatus,
  getPendingApplications,
  syncApplicationsFromServer,
  OFFICIAL_DME_ADMIN_EMAIL,
} from '../../utils/authApprovalStorage';
import {
  subscribeToSingleUserStatus,
  fetchUserFromFirestore,
} from '../../utils/firestoreSync';
import { isExpressApiAvailable } from '../../utils/apiAvailability';
import { SigreIcon } from '../ui/SigreIcon';

interface PendingApprovalPageProps {
  currentUser: UserAccount;
  onLogout: () => void;
  onApprovalConfirmed: (updatedUser: UserAccount) => void;
  showToast?: (msg: string) => void;
  onOpenSupport?: () => void;
}

export const PendingApprovalPage: React.FC<PendingApprovalPageProps> = ({
  currentUser,
  onLogout,
  onApprovalConfirmed,
  showToast,
  onOpenSupport,
}) => {
  const [checking, setChecking] = useState(false);
  const [syncTick, setSyncTick] = useState(0);
  const [verificationFeedback, setVerificationFeedback] = useState<{
    tone: 'pending' | 'approved' | 'rejected' | 'offline';
    message: string;
  } | null>(null);

  const matchedApp = React.useMemo(() => {
    const apps = getPendingApplications();
    return apps.find(
      (a) =>
        a.userId === currentUser.id ||
        (a.email && currentUser.email && a.email.toLowerCase() === currentUser.email.toLowerCase())
    );
  }, [currentUser.id, currentUser.email, syncTick]);

  const isAdminScopeMember =
    currentUser.scope === 'administracao' ||
    matchedApp?.scope === 'administracao' ||
    matchedApp?.type === 'membro_dme';

  const isTeacher =
    currentUser.role === 'professor' ||
    currentUser.schoolRole === 'professor' ||
    matchedApp?.type === 'professor';

  const targetSchool =
    matchedApp?.schoolName ||
    currentUser.schoolName ||
    'Direcção Municipal do Quêssua';

  const approverRole = `DME (${OFFICIAL_DME_ADMIN_EMAIL})`;

  const cargoDisplay =
    currentUser.cargoTitle ||
    matchedApp?.roleRequested ||
    (isTeacher
      ? 'Professor(a)'
      : isAdminScopeMember
      ? 'Direcção Municipal'
      : 'Equipa Escolar');

  const currentUserRef = React.useRef(currentUser);
  currentUserRef.current = currentUser;
  const onApprovalConfirmedRef = React.useRef(onApprovalConfirmed);
  onApprovalConfirmedRef.current = onApprovalConfirmed;
  const showToastRef = React.useRef(showToast);
  showToastRef.current = showToast;
  const approverRoleRef = React.useRef(approverRole);
  approverRoleRef.current = approverRole;

  // Single-document real-time Firestore listener (1 doc read) + 300s visible-only fallback
  React.useEffect(() => {
    let isMounted = true;
    let promoted = false;

    const triggerPromotion = (approvedByName?: string, approvedAtDate?: string) => {
      if (!isMounted || promoted) return;
      promoted = true;
      const latestUser = currentUserRef.current;
      const finalApprover = approvedByName || approverRoleRef.current;
      showToastRef.current?.('Conta homologada. A abrir o seu painel...');
      const updated: UserAccount = {
        ...latestUser,
        status: 'ativo',
        approvedAt: approvedAtDate || latestUser.approvedAt || new Date().toLocaleString('pt-AO'),
        approvedBy: finalApprover,
      };
      onApprovalConfirmedRef.current(updated);
    };

    const promoteIfApproved = () => {
      if (!isMounted || promoted) return false;
      const latestUser = currentUserRef.current;
      const res = checkUserApprovalStatus(latestUser.id, latestUser.email, latestUser.biNumber);
      if (res.status === 'ativo') {
        triggerPromotion(res.app?.approvedBy, res.app?.approvedAt);
        return true;
      }
      return false;
    };

    const pollStatus = async (useExpressOnlyIfQuotaExhausted: boolean = false) => {
      try {
        if (promoteIfApproved()) return;
        const latestUser = currentUserRef.current;
        const [, singleUser] = await Promise.all([
          isExpressApiAvailable() ? syncApplicationsFromServer(false).catch(() => null) : Promise.resolve(null),
          !useExpressOnlyIfQuotaExhausted
            ? fetchUserFromFirestore(latestUser.email || latestUser.id).catch(() => null)
            : Promise.resolve(null),
        ]);
        if (singleUser && (singleUser.status === 'ativo' || Boolean(singleUser.approvedAt))) {
          triggerPromotion(singleUser.approvedBy, singleUser.approvedAt);
          return;
        }
        if (isMounted) setSyncTick((t) => t + 1);
        promoteIfApproved();
      } catch (err) {
        console.error('[PendingApproval] Erro ao verificar estado da candidatura:', err);
      }
    };

    const handleRealtimeSync = () => {
      if (isMounted) setSyncTick((t) => t + 1);
      promoteIfApproved();
    };

    const userKey = currentUser.email || currentUser.id;
    const unsubUserDoc = subscribeToSingleUserStatus(
      userKey,
      (cloudUser) => {
        if (cloudUser && (cloudUser.status === 'ativo' || Boolean(cloudUser.approvedAt))) {
          triggerPromotion(cloudUser.approvedBy, cloudUser.approvedAt);
        }
      },
      (err) => {
        console.error('[PendingApproval] Erro no listener onSnapshot do utilizador:', err);
      }
    );

    window.addEventListener('sigre-data-synced', handleRealtimeSync);
    promoteIfApproved();

    const intervalId = window.setInterval(() => {
      if (
        !promoted &&
        (typeof navigator === 'undefined' || navigator.onLine !== false) &&
        (typeof document === 'undefined' || document.visibilityState === 'visible')
      ) {
        pollStatus(false);
      }
    }, 300_000);

    return () => {
      isMounted = false;
      unsubUserDoc();
      window.clearInterval(intervalId);
      window.removeEventListener('sigre-data-synced', handleRealtimeSync);
    };
  }, [currentUser.id, currentUser.email, currentUser.biNumber, currentUser.status]);

  const handleCheckStatus = async () => {
    if (checking) return;
    setChecking(true);

    try {
      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (isOffline) {
        setVerificationFeedback({
          tone: 'offline',
          message: 'Sem ligação à rede.',
        });
        showToast?.('Sem ligação à rede.');
        return;
      }

      const [remoteUser] = await Promise.all([
        currentUser.id ? fetchUserFromFirestore(currentUser.id).catch(() => null) : Promise.resolve(null),
        syncApplicationsFromServer(true).catch((err) => {
          console.error('[PendingApproval] Erro ao sincronizar estado da candidatura:', err);
        }),
      ]);

      const nowStr = new Date().toLocaleTimeString('pt-AO', { hour: '2-digit', minute: '2-digit' });

      if (remoteUser && remoteUser.status === 'ativo') {
        const msg = 'Conta homologada.';
        setVerificationFeedback({ tone: 'approved', message: msg });
        showToast?.(msg);
        onApprovalConfirmed({
          ...currentUser,
          ...remoteUser,
          status: 'ativo',
        });
        return;
      }

      const res = checkUserApprovalStatus(currentUser.id, currentUser.email, currentUser.biNumber);
      if (res.status === 'ativo') {
        const msg = 'Conta homologada.';
        setVerificationFeedback({ tone: 'approved', message: msg });
        showToast?.(msg);
        const updated: UserAccount = {
          ...currentUser,
          status: 'ativo',
          approvedAt: res.app?.approvedAt || currentUser.approvedAt || new Date().toLocaleString('pt-AO'),
          approvedBy: res.app?.approvedBy || currentUser.approvedBy || approverRole,
        };
        onApprovalConfirmed(updated);
      } else if (res.status === 'rejeitado') {
        const msg = 'Inscrição pendente de rectificação junto da Direcção.';
        setVerificationFeedback({ tone: 'rejected', message: msg });
        showToast?.(msg);
      } else {
        const msg = `Ainda em análise (${nowStr}).`;
        setVerificationFeedback({ tone: 'pending', message: msg });
        showToast?.(msg);
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      id="pending-approval-view"
      className="min-h-screen w-full bg-[#F3F5F8] text-[#1E2024] flex flex-col items-center justify-center p-4 sm:p-6"
    >
      <main className="w-full max-w-[460px] bg-[#FFFFFF] border border-[#E8E8ED] rounded-[24px] p-8 shadow-[var(--shadow-soft-card)]">
        {/* Ícone de relógio subtil + Título */}
        <div className="text-center">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#F3F5F8] text-[#1E2024] flex items-center justify-center">
            <SigreIcon name="schedule" size={22} />
          </div>

          <h1 className="mt-4 text-[20px] font-semibold tracking-[-0.02em] text-[#1E2024] leading-snug">
            Conta em análise
          </h1>
        </div>

        {/* Stepper horizontal limpo de 3 pontos (Registo · Validação · Acesso) */}
        <div className="mt-7 mb-7" aria-label="Progresso de validação">
          <div className="relative flex items-center justify-between px-4">
            <div className="absolute top-[5px] left-10 right-10 h-px bg-[#E8E8ED]" aria-hidden="true">
              <div className="h-full w-1/2 bg-[#1E2024]" />
            </div>

            <div className="relative z-10 flex flex-col items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#1E2024]" />
              <span className="text-[11.5px] font-medium text-[#1E2024]">Registo</span>
            </div>

            <div className="relative z-10 flex flex-col items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#E05A4F] ring-4 ring-[#FDECEB]" />
              <span className="text-[11.5px] font-semibold text-[#1E2024]">Validação</span>
            </div>

            <div className="relative z-10 flex flex-col items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#E8E8ED]" />
              <span className="text-[11.5px] font-medium text-[#6E6E73]">Acesso</span>
            </div>
          </div>
        </div>

        {/* Ficha minimalista de 3 linhas sem caixas internas */}
        <dl className="divide-y divide-[#E8E8ED] border-y border-[#E8E8ED] text-[13px]">
          <div className="py-3 flex items-center justify-between gap-4">
            <dt className="text-[#6E6E73] shrink-0">Nome</dt>
            <dd className="font-medium text-[#1E2024] text-right truncate">
              {currentUser.firstName} {currentUser.lastName}
            </dd>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <dt className="text-[#6E6E73] shrink-0">Cargo</dt>
            <dd className="font-medium text-[#1E2024] text-right truncate">
              {cargoDisplay}
            </dd>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <dt className="text-[#6E6E73] shrink-0">Escola</dt>
            <dd className="font-medium text-[#1E2024] text-right truncate">
              {targetSchool}
            </dd>
          </div>
        </dl>

        {verificationFeedback && (
          <p
            role="status"
            className={`mt-4 text-center text-[12.5px] font-medium tabular-nums ${
              verificationFeedback.tone === 'rejected'
                ? 'text-[#C94237]'
                : 'text-[#6E6E73]'
            }`}
          >
            {verificationFeedback.message}
          </p>
        )}

        {/* Acção principal única */}
        <div className="mt-6">
          <button
            id="btn-verificar-estado"
            type="button"
            onClick={handleCheckStatus}
            disabled={checking}
            className="w-full h-11 px-5 rounded-full bg-[#E05A4F] hover:bg-[#C94237] active:scale-[0.98] text-[#FFFFFF] text-[13.5px] font-semibold transition-all cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2"
          >
            {checking ? (
              <>
                <SigreIcon name="progress_activity" size={16} spinning className="text-white" />
                <span>A actualizar...</span>
              </>
            ) : (
              <span>Actualizar estado</span>
            )}
          </button>
        </div>

        {/* Links discretos de rodapé */}
        <div className="mt-5 flex items-center justify-center gap-5 text-[12.5px] text-[#6E6E73]">
          {onOpenSupport && (
            <button
              id="btn-discreet-support"
              type="button"
              onClick={onOpenSupport}
              className="hover:text-[#1E2024] transition-colors cursor-pointer"
            >
              Apoio
            </button>
          )}
          <button
            id="btn-pending-logout"
            type="button"
            onClick={onLogout}
            className="hover:text-[#1E2024] transition-colors cursor-pointer"
          >
            Terminar sessão
          </button>
        </div>
      </main>
    </div>
  );
};
