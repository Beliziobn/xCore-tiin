import React, { useState } from 'react';
import { RefreshCw, LogOut, School, AlertTriangle, ArrowRight, Loader2 } from 'lucide-react';
import type { UserAccount, PendingApplication } from '../../types';
import { checkUserApprovalStatus, getPendingApplications, syncApplicationsFromServer, OFFICIAL_DME_ADMIN_EMAIL } from '../../utils/authApprovalStorage';
import {
  subscribeToSingleUserStatus,
  fetchUserFromFirestore,
} from '../../utils/firestoreSync';
import { isExpressApiAvailable } from '../../utils/apiAvailability';
import { SectionShader } from '../SectionShader';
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
  const [isClockAccelerated, setIsClockAccelerated] = useState(false);
  const [lastCheckedTime, setLastCheckedTime] = useState<string>('há instantes');
  const [syncTick, setSyncTick] = useState(0);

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

  // All homologations are centralized in the Municipal Admin account (dmedoquessua@gmail.com)
  const isTargetAdmin = true;

  const targetSchool =
    matchedApp?.schoolName ||
    currentUser.schoolName ||
    'Complexo Escolar do Quêssua';

  const approverRole = `Administrador Central (DME) — ${OFFICIAL_DME_ADMIN_EMAIL}`;

  const cargoDisplay =
    currentUser.cargoTitle ||
    matchedApp?.roleRequested ||
    (isTeacher ? 'Professor(a) / Docente' : isAdminScopeMember ? 'Membro da Direção Municipal' : 'Pessoal do Âmbito Escolar');

  const currentUserRef = React.useRef(currentUser);
  currentUserRef.current = currentUser;
  const onApprovalConfirmedRef = React.useRef(onApprovalConfirmed);
  onApprovalConfirmedRef.current = onApprovalConfirmed;
  const showToastRef = React.useRef(showToast);
  showToastRef.current = showToast;
  const approverRoleRef = React.useRef(approverRole);
  approverRoleRef.current = approverRole;

  // Single-document real-time Firestore listener (1 doc read) + 60s visible-only fallback
  React.useEffect(() => {
    let isMounted = true;
    let promoted = false;

    const triggerPromotion = (approvedByName?: string, approvedAtDate?: string) => {
      if (!isMounted || promoted) return;
      promoted = true;
      const latestUser = currentUserRef.current;
      const finalApprover = approvedByName || approverRoleRef.current;
      showToastRef.current?.(
        `A sua conta foi homologada por ${finalApprover}! A carregar o seu ambiente de trabalho...`
      );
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
    setIsClockAccelerated(true);

    try {
      await syncApplicationsFromServer(true);
    } catch (err) {
      console.error('[PendingApproval] Erro ao sincronizar estado da candidatura:', err);
    }

    // Continuous visual feedback with temporary clock acceleration
    setTimeout(() => {
      setIsClockAccelerated(false);
      setChecking(false);
      setLastCheckedTime(new Date().toLocaleTimeString('pt-AO', { hour: '2-digit', minute: '2-digit' }));
      
      const res = checkUserApprovalStatus(currentUser.id, currentUser.email, currentUser.biNumber);
      if (res.status === 'ativo') {
        showToast?.('Parabéns! A sua conta foi homologada pelo seu responsável. A carregar o painel...');
        const updated: UserAccount = {
          ...currentUser,
          status: 'ativo',
          approvedAt: res.app?.approvedAt || currentUser.approvedAt || new Date().toLocaleString('pt-AO'),
          approvedBy: res.app?.approvedBy || currentUser.approvedBy || approverRole,
        };
        onApprovalConfirmed(updated);
      } else if (res.status === 'rejeitado') {
        showToast?.('Aviso: A sua inscrição requer retificação documental junto do seu responsável.');
      } else {
        showToast?.(
          `A sua candidatura continua na fila de homologação do Administrador Central (${OFFICIAL_DME_ADMIN_EMAIL}).`
        );
      }
    }, 800);
  };

  return (
    <div
      id="pending-approval-view"
      className="w-full min-h-screen flex flex-col relative overflow-hidden text-[#232529]"
      style={{
        backgroundImage: `
          radial-gradient(circle at 50% 15%, rgba(247, 81, 66, 0.05) 0%, transparent 60%),
          linear-gradient(to right, rgba(35, 37, 41, 0.025) 1px, transparent 1px),
          linear-gradient(to bottom, rgba(35, 37, 41, 0.025) 1px, transparent 1px)
        `,
        backgroundSize: '100% 100%, 36px 36px, 36px 36px',
        backgroundColor: '#F3F5F8',
      }}
    >
      {/* Interactive Sigre Section Shader (Canvas 2D / WebGPU) - Variante Âmbar */}
      <SectionShader
        id="pending-approval-shader"
        variant="amber"
        className="opacity-85 pointer-events-none"
      />

      {/* Estilos CSS & Keyframes otimizados para Animações de Espera */}
      <style>{`
        /* 1. Ponteiros do relógio: contínuo, suave e linear */
        @keyframes clockHandNormal {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes clockHourNormal {
          from { transform: rotate(45deg); }
          to { transform: rotate(405deg); }
        }

        .anim-clock-second {
          transform-origin: 50px 50px;
          animation: clockHandNormal 10s linear infinite;
        }
        .anim-clock-second.fast {
          animation: clockHandNormal 1.2s linear infinite;
        }

        .anim-clock-minute {
          transform-origin: 50px 50px;
          animation: clockHandNormal 60s linear infinite;
        }

        .anim-clock-hour {
          transform-origin: 50px 50px;
          animation: clockHourNormal 180s linear infinite;
        }

        /* 2. Halo & Micro-pulso sincronizados (2.8s - 3.2s) */
        @keyframes haloPulseAmber {
          0%, 100% {
            opacity: 0.15;
            transform: scale(0.96);
          }
          50% {
            opacity: 0.40;
            transform: scale(1.06);
          }
        }
        .anim-halo-pulse {
          animation: haloPulseAmber 3s ease-in-out infinite;
        }

        @keyframes clockMicroPulse {
          0%, 100% {
            transform: scale(1);
          }
          50% {
            transform: scale(1.04);
          }
        }
        .anim-clock-micropulse {
          animation: clockMicroPulse 3s ease-in-out infinite;
        }

        /* 3. Borda rotativa suave para estado "Em Análise" (Passo 2) */
        @keyframes stepRingRotate {
          0% {
            transform: rotate(0deg);
          }
          100% {
            transform: rotate(360deg);
          }
        }
        .anim-step-ring {
          animation: stepRingRotate 8s linear infinite;
        }

        /* 4. Preenchimento gradual da linha conectora (0.8s - 1.2s) */
        @keyframes fillConnector {
          0% {
            transform: scaleX(0);
          }
          100% {
            transform: scaleX(1);
          }
        }
        .anim-connector-fill {
          transform-origin: left center;
          animation: fillConnector 1s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }

        @keyframes connectorBreathe {
          0%, 100% { opacity: 0.85; }
          50% { opacity: 1; filter: drop-shadow(0 0 3px rgba(245, 158, 11, 0.4)); }
        }
        .anim-connector-breathe {
          animation: connectorBreathe 2.8s ease-in-out infinite;
        }

        /* 5. Checkmark desenhado + pequeno bounce (0.5s) */
        @keyframes checkStrokeAnim {
          0% {
            stroke-dashoffset: 24;
            opacity: 0;
          }
          40% {
            opacity: 1;
          }
          100% {
            stroke-dashoffset: 0;
            opacity: 1;
          }
        }
        @keyframes checkScaleBounce {
          0% {
            transform: scale(0.85);
          }
          65% {
            transform: scale(1.14);
          }
          100% {
            transform: scale(1);
          }
        }
        .anim-check-draw {
          stroke-dasharray: 24;
          animation: checkStrokeAnim 0.6s ease-out forwards;
        }
        .anim-check-bounce {
          animation: checkScaleBounce 0.5s cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
        }

        /* 6. Card de alerta: leve tremor sutil apenas 1-2 vezes ao carregar a página */
        @keyframes alertSubtleNudge {
          0%, 100% { transform: translateX(0); }
          20% { transform: translateX(-2.5px); }
          40% { transform: translateX(2.5px); }
          60% { transform: translateX(-1.5px); }
          80% { transform: translateX(1px); }
        }
        .anim-alert-nudge {
          animation: alertSubtleNudge 0.65s ease-in-out 2 0.8s;
        }

        /* 7. Sequência de orquestração ao carregar a página (Staggered Entrances) */
        @keyframes fadeInUpStagger {
          0% {
            opacity: 0;
            transform: translateY(12px);
          }
          100% {
            opacity: 1;
            transform: translateY(0);
          }
        }
        .stagger-1 {
          animation: fadeInUpStagger 0.4s ease-out 0.1s both;
        }
        .stagger-2 {
          animation: fadeInUpStagger 0.5s ease-out 0.35s both;
        }
        .stagger-3 {
          animation: fadeInUpStagger 0.5s ease-out 0.65s both;
        }
        .stagger-4 {
          animation: fadeInUpStagger 0.5s ease-out 0.95s both;
        }
        .stagger-5 {
          animation: fadeInUpStagger 0.5s ease-out 1.2s both;
        }

        /* 8. Acessibilidade: Respeito a prefers-reduced-motion */
        @media (prefers-reduced-motion: reduce) {
          .anim-clock-second,
          .anim-clock-minute,
          .anim-clock-hour,
          .anim-halo-pulse,
          .anim-clock-micropulse,
          .anim-step-ring,
          .anim-connector-fill,
          .anim-connector-breathe,
          .anim-check-draw,
          .anim-check-bounce,
          .anim-alert-nudge,
          .stagger-1,
          .stagger-2,
          .stagger-3,
          .stagger-4,
          .stagger-5 {
            animation: none !important;
            transform: none !important;
            transition: none !important;
            opacity: 1 !important;
            stroke-dashoffset: 0 !important;
          }
        }
      `}</style>

      {/* Main Content Area com orquestração temporal de entrada */}
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 sm:px-8 py-8 sm:py-12 flex flex-col items-center relative z-10">
        
        {/* Top Hero & Animated Clock */}
        <div className="text-center flex flex-col items-center w-full mb-8 stagger-1">
          {/* Animated Clock Icon */}
          <div className="relative mb-5 flex items-center justify-center">
            <div 
              className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#FFFFFF] border-2 border-[#E8E8ED] shadow-[var(--shadow-soft-card)] flex items-center justify-center anim-clock-micropulse transition-transform"
            >
              <svg 
                viewBox="0 0 100 100" 
                className="w-12 h-12 sm:w-15 sm:h-15"
                role="img"
                aria-label="Relógio indicativo de análise contínua"
              >
                {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => (
                  <line
                    key={deg}
                    x1="50"
                    y1="8"
                    x2="50"
                    y2={deg % 90 === 0 ? '14' : '11'}
                    stroke={deg % 90 === 0 ? '#232529' : '#6E6E73'}
                    strokeWidth={deg % 90 === 0 ? '2.5' : '1.5'}
                    strokeLinecap="round"
                    transform={`rotate(${deg}, 50, 50)`}
                  />
                ))}

                <line
                  x1="50"
                  y1="50"
                  x2="50"
                  y2="28"
                  stroke="#232529"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  className="anim-clock-hour"
                />

                <line
                  x1="50"
                  y1="50"
                  x2="50"
                  y2="19"
                  stroke="#383B42"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  className="anim-clock-minute"
                />

                <line
                  x1="50"
                  y1="54"
                  x2="50"
                  y2="14"
                  stroke="#E05A4F"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  className={`anim-clock-second ${isClockAccelerated ? 'fast' : ''}`}
                />

                <circle cx="50" cy="50" r="3.8" fill="#232529" />
                <circle cx="50" cy="50" r="1.5" fill="#FFFFFF" />
              </svg>
            </div>
          </div>

          {/* Strong Title & Subtitle */}
          <h1 className="text-2xl sm:text-3xl font-bold text-[#232529] tracking-tight stagger-2">
            Aguardando homologação
          </h1>
          <p className="text-sm text-[#6E6E73] mt-1 max-w-lg font-normal stagger-2">
            A sua conta será activada após validação da Direcção Municipal.
          </p>
        </div>

        {/* Stepper / Progresso */}
        <div className="w-full max-w-md mx-auto my-6 sm:my-8 py-2 stagger-3">
          <div className="flex items-center justify-between relative">
            {/* Linha conectora 1 (Passo 1 → 2) */}
            <div className="absolute top-5 left-[15%] right-[50%] -translate-y-1/2 h-1 bg-[#E8E8ED] z-0 overflow-hidden rounded-full">
              <div className="h-full bg-[#E05A4F] anim-connector-fill w-full" />
            </div>

            {/* Linha conectora 2 (Passo 2 → 3) */}
            <div className="absolute top-5 left-[50%] right-[15%] -translate-y-1/2 h-1 bg-[#E8E8ED] z-0 rounded-full" />

            {/* Passo 1: Registo */}
            <div className="flex flex-col items-center relative z-10 w-20 sm:w-24">
              <div className="w-10 h-10 rounded-full bg-[#E05A4F] text-white flex items-center justify-center shadow-xs anim-check-bounce">
                <SigreIcon name="check" size={20} filled className="text-white" />
              </div>
              <span className="text-xs font-bold text-[#232529] mt-2">1. Registo</span>
              <span className="text-[11px] text-[#383B42] font-semibold">concluído</span>
            </div>

            {/* Passo 2: Validação */}
            <div className="flex flex-col items-center relative z-10 w-20 sm:w-24">
              <div className="relative w-10 h-10 flex items-center justify-center">
                <svg className="absolute -inset-1.5 w-[52px] h-[52px] pointer-events-none anim-step-ring" viewBox="0 0 48 48" aria-hidden="true">
                  <circle
                    cx="24"
                    cy="24"
                    r="21"
                    fill="none"
                    stroke="#232529"
                    strokeWidth="2"
                    strokeDasharray="6 4"
                    strokeLinecap="round"
                  />
                </svg>

                <div className="w-10 h-10 rounded-full bg-[#F3F5F8] text-[#E05A4F] flex items-center justify-center shadow-md ring-4 ring-[#E8E8ED] relative z-10">
                  <RefreshCw className="w-4 h-4 animate-spin text-[#E05A4F]" />
                </div>
              </div>

              <span className="text-xs font-bold text-[#232529] mt-2">2. Validação</span>
              <span className="text-[11px] text-[#383B42] font-semibold">em análise</span>
            </div>

            {/* Passo 3: Acesso */}
            <div className="flex flex-col items-center relative z-10 w-20 sm:w-24 opacity-60">
              <div className="w-10 h-10 rounded-full bg-[#FFFFFF] text-[#6E6E73] border-2 border-[#E8E8ED] flex items-center justify-center font-bold text-xs">
                3
              </div>
              <span className="text-xs font-medium text-[#6E6E73] mt-2">3. Acesso</span>
              <span className="text-[11px] text-[#6E6E73] font-normal">pendente</span>
            </div>
          </div>
        </div>

        {/* Card de Alerta / Aviso */}
        <div className="w-full bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-4 sm:p-5 my-4 space-y-1.5 stagger-4">
          <div className="flex items-center gap-2">
            <div className="anim-alert-nudge">
              <AlertTriangle className="w-4 h-4 text-[#E05A4F] shrink-0" />
            </div>
            <h2 className="text-sm font-bold text-[#232529]">
              {isAdminScopeMember
                ? `Inscrição da Direcção Municipal — ${cargoDisplay}`
                : matchedApp?.type === 'diretor' || currentUser.schoolRole === 'diretor_geral'
                ? 'Candidatura de Direcção Geral Escolar'
                : `Inscrição Escolar — ${cargoDisplay}`}
            </h2>
          </div>
          <div className="pl-6 space-y-1">
            <p className="text-xs text-[#383B42] leading-relaxed font-normal pt-1">
              Ficha enviada para homologação oficial na fila da{' '}
              <strong className="text-[#232529]">{approverRole}</strong> ({OFFICIAL_DME_ADMIN_EMAIL}).
            </p>
          </div>
        </div>

        {/* Resumo da sua Solicitação (Stagger 5) */}
        <div className="w-full bg-white rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] p-5 sm:p-6 my-4 space-y-4 stagger-5">
          <div className="flex items-center justify-between border-b border-[#E8E8ED] pb-2.5">
            <h3 className="text-xs font-semibold text-[#6E6E73]">
              Resumo da sua solicitação
            </h3>
            <span className="text-[11px] font-semibold text-[#6E6E73] font-mono tabular-nums">
              Processo #{currentUser.id.slice(-6).toUpperCase()}
            </span>
          </div>

          {/* Dados do Titular */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-1">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-full bg-[#E05A4F] text-white flex items-center justify-center font-bold text-sm shrink-0">
                {currentUser.firstName.charAt(0)}{currentUser.lastName.charAt(0)}
              </div>
              <div>
                <h4 className="text-base font-bold text-[#232529] leading-tight">
                  {currentUser.firstName} {currentUser.lastName}
                </h4>
                <span className="text-xs text-[#6E6E73]">{currentUser.email}</span>
              </div>
            </div>

            <span className="self-start sm:self-auto text-xs font-semibold px-3.5 py-1.5 bg-[#F3F5F8] text-[#383B42] rounded-full">
              {cargoDisplay}
            </span>
          </div>

          {/* Grid de Informações Institucionais */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-4 gap-x-6 pt-3 pb-1 border-t border-[#E8E8ED] text-xs">
            <div>
              <span className="text-[#6E6E73] block text-[11px] font-medium">
                {isAdminScopeMember ? 'Órgão / Repartição Municipal' : 'Unidade Escolar Seleccionada'}
              </span>
              <span className="font-semibold text-[#232529] flex items-center gap-1.5 mt-1 text-sm">
                <School className="w-4 h-4 text-[#6E6E73] shrink-0" />
                {targetSchool}
              </span>
            </div>

            <div>
              <span className="text-[#6E6E73] block text-[11px] font-medium">
                Responsável pela Homologação
              </span>
              <span className="font-semibold text-[#232529] mt-1 text-sm block break-words">
                {`Administrador Central (DME) · ${OFFICIAL_DME_ADMIN_EMAIL}`}
              </span>
            </div>

            <div>
              <span className="text-[#6E6E73] block text-[11px] font-medium">
                Bilhete de Identidade (B.I.)
              </span>
              <span className="font-mono font-semibold text-[#232529] mt-1 text-sm block">
                {currentUser.biNumber || '—'}
              </span>
            </div>

            <div>
              <span className="text-[#6E6E73] block text-[11px] font-medium">
                Contacto Telefónico
              </span>
              <span className="font-semibold text-[#383B42] mt-1 text-sm block tabular-nums">
                {currentUser.phone || '—'}
              </span>
            </div>
          </div>

          {currentUser.isPreRegistered && (
            <div className="flex items-center gap-2 text-xs font-medium text-[#232529] bg-[#F3F5F8] px-3.5 py-2.5 rounded-[14px]">
              <School className="w-4 h-4 text-[#E05A4F] shrink-0" />
              <span>Pré-registado nos dados da escola.</span>
            </div>
          )}
        </div>

        {/* Botões de Acção */}
        <div className="w-full pt-3 space-y-3 stagger-5">
          <div className="flex flex-col sm:flex-row items-center gap-3.5">
            <button
              id="btn-verificar-estado"
              type="button"
              onClick={handleCheckStatus}
              disabled={checking}
              className="w-full sm:flex-1 py-3.5 sm:py-4 px-6 bg-[#E05A4F] hover:brightness-95 text-white font-semibold text-xs sm:text-sm rounded-full transition-all duration-200 shadow-[var(--shadow-soft-cta)] active:scale-[0.98] flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-75"
            >
              {checking ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                  <span>A verificar...</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-4 h-4 text-white" />
                  <span>Verificar Estado de Homologação</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Rodapé discreto de suporte e logout */}
        <div className="mt-8 pt-6 border-t border-[#E8E8ED] w-full flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left stagger-5">
          <button
            id="btn-discreet-support"
            onClick={onOpenSupport}
            className="inline-flex items-center gap-1.5 text-xs text-[#6E6E73] hover:text-[#232529] transition-colors cursor-pointer group"
          >
            <span>Precisa de suporte?</span>
            <span className="font-semibold underline underline-offset-2 group-hover:text-[#E05A4F] transition-colors">
              Contactar o Apoio Institucional SIGRE
            </span>
            <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
          </button>

          <button
            id="btn-pending-logout"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6E6E73] hover:text-[#232529] transition-colors cursor-pointer px-3.5 py-1.5 rounded-full hover:bg-white"
            title="Encerrar sessão"
          >
            <LogOut className="w-3.5 h-3.5 text-[#6E6E73]" />
            <span>Encerrar sessão</span>
          </button>
        </div>

      </main>
    </div>
  );
};
