import React, { useState, useEffect, useMemo, useCallback } from 'react';
import type { MeetingRoomSummary } from '../../types/meeting';
import { isExpressApiAvailable, checkExpressApiResponse } from '../../utils/apiAvailability';
import {
  listActiveFirestoreMeetingRooms,
  readCachedMeetingRooms,
  writeCachedMeetingRooms,
  scheduleFirestoreMeetingRoom,
  cancelFirestoreScheduledMeeting,
  restoreFirestoreScheduledMeeting,
  startScheduledFirestoreMeeting,
} from '../../utils/firestoreMeetingsService';
import {
  ensureBroadcastConversationInDb,
  ensureSupportConversationInDb,
  sendInstitutionalMessage,
} from '../../services/institutionalChatService';
import { classifyChatActor, type ChatActorProfile } from '../../utils/chatHierarchy';
import {
  InstitutionalSealCard,
  generateSigreAuthenticityCode,
} from '../common/InstitutionalSealCard';
import { MeetingsRoomsListSkeleton } from '../common/ViewSkeletons';
import { SigreDatePicker } from '../ui/SigreDatePicker';
import { SigreIcon } from '../ui/SigreIcon';
import {
  ActionProgressButton,
  ConfirmDestructiveAction,
  ModalShell,
} from '../ui/SigrePrimitives';
import { useSaveFeedback } from '../ui/SaveFeedbackProvider';
import { useAppEnvironment } from '../../utils/appEnvironment';
import { useVisualViewportKeyboard } from '../../hooks/useVisualViewportKeyboard';
import { triggerHaptic } from '../../utils/haptics';
import {
  NativeActionButton,
  NativeActionButtons,
  NativeOutlinedInput,
} from '../mobile-native';

interface MeetingsHubPageProps {
  currentUser: {
    id: string;
    firstName: string;
    lastName: string;
    role: string;
    schoolId?: string;
    schoolName?: string;
  } | null;
  onJoinMeeting: (roomId: string, title?: string, initialVideo?: boolean) => void;
}

const INITIAL_OFFICIAL_ROOMS: MeetingRoomSummary[] = [];

function formatScheduledDateTime(iso?: string): string {
  if (!iso) return 'Data por definir';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} às ${hh}:${min}`;
}

function buildMeetingInviteText(room: MeetingRoomSummary, authenticityCode?: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://sigre.ao';
  const joinUrl = `${origin}/?meet=${encodeURIComponent(room.id)}`;
  const lines = [
    `CONVOCATÓRIA OFICIAL — SIGRE`,
    `Reunião: ${room.title}`,
    room.scheduledAt ? `Data/Hora: ${formatScheduledDateTime(room.scheduledAt)}` : null,
    room.audience ? `Destinatários: ${room.audience}` : null,
    `Escola: ${room.schoolName || 'Direção Municipal da Educação'}`,
    `Código da sala: ${room.id.toUpperCase()}`,
    authenticityCode ? `Autenticidade: ${authenticityCode}` : null,
    `Acesso: ${joinUrl}`,
  ].filter(Boolean);
  return lines.join('\n');
}

async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback para navegadores móveis ou contextos sem permissão de clipboard
  }

  try {
    if (typeof document === 'undefined') return false;
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const MeetingsHubPage: React.FC<MeetingsHubPageProps> = ({
  currentUser,
  onJoinMeeting,
}) => {
  const { isNativeAppShell } = useAppEnvironment();
  const { isKeyboardOpen, keyboardInset } = useVisualViewportKeyboard();
  const { showFeedback, notifySuccess, notifyError, notifyOffline } = useSaveFeedback();

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [meetingCodeInput, setMeetingCodeInput] = useState('');
  const [rooms, setRooms] = useState<MeetingRoomSummary[]>(INITIAL_OFFICIAL_ROOMS);
  const [isUsingCachedRooms, setIsUsingCachedRooms] = useState(false);
  const [isLoadingRooms, setIsLoadingRooms] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [isScheduling, setIsScheduling] = useState(false);
  const [startingRoomId, setStartingRoomId] = useState<string | null>(null);
  const [roomPendingCancel, setRoomPendingCancel] = useState<MeetingRoomSummary | null>(null);
  const [sealedRoom, setSealedRoom] = useState<MeetingRoomSummary | null>(null);
  const [isSharingToChat, setIsSharingToChat] = useState(false);

  const [scheduleData, setScheduleData] = useState({
    title: '',
    date: new Date().toISOString().slice(0, 10),
    time: '14:30',
    participants: 'Corpo Docente e Direção',
  });

  const actorFullName = useMemo(() => {
    const combined = `${currentUser?.firstName || ''} ${currentUser?.lastName || ''}`.trim();
    return combined || 'Responsável Institucional';
  }, [currentUser]);

  const fetchRooms = useCallback(async () => {
    const currentlyOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
    setIsOnline(currentlyOnline);

    if (!currentlyOnline) {
      const cached = readCachedMeetingRooms();
      setRooms(cached);
      setIsUsingCachedRooms(cached.length > 0);
      setIsLoadingRooms(false);
      return;
    }

    setIsLoadingRooms(true);
    const mergedMap = new Map<string, MeetingRoomSummary>();

    try {
      const expressRoomsPromise = isExpressApiAvailable()
        ? (async (): Promise<MeetingRoomSummary[]> => {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 5000);
            try {
              const res = await fetch('/api/meetings/rooms', {
                headers: { Accept: 'application/json' },
                signal: controller.signal,
              });
              if (checkExpressApiResponse(res)) {
                const data = await res.json();
                if (data.rooms && Array.isArray(data.rooms)) {
                  return data.rooms as MeetingRoomSummary[];
                }
              }
            } catch {
              // ignore express timeout/offline
            } finally {
              clearTimeout(timeoutId);
            }
            return [];
          })()
        : Promise.resolve<MeetingRoomSummary[]>([]);

      const [firestoreRooms, expressRooms] = await Promise.all([
        listActiveFirestoreMeetingRooms().catch(() => [] as MeetingRoomSummary[]),
        expressRoomsPromise,
      ]);

      firestoreRooms.forEach((r) => mergedMap.set(r.id, r));
      expressRooms.forEach((r) => {
        if (!mergedMap.has(r.id)) {
          mergedMap.set(r.id, r);
        }
      });

      setRooms(Array.from(mergedMap.values()));
      setIsUsingCachedRooms(false);
    } catch (err) {
      console.error('[MeetingsHub] Erro ao carregar salas:', err);
      const cached = readCachedMeetingRooms();
      if (cached.length > 0) {
        setRooms(cached);
        setIsUsingCachedRooms(true);
      }
    } finally {
      setIsLoadingRooms(false);
    }
  }, []);

  useEffect(() => {
    void fetchRooms();
  }, [fetchRooms]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      setIsOnline(true);
      void fetchRooms();
    };
    const handleOffline = () => {
      setIsOnline(false);
      const cached = readCachedMeetingRooms();
      if (cached.length > 0) {
        setRooms(cached);
        setIsUsingCachedRooms(true);
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [fetchRooms]);

  const warnIfOffline = (actionLabel: string): boolean => {
    const currentlyOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
    if (!currentlyOnline) {
      setIsOnline(false);
      triggerHaptic('warning');
      notifyOffline(`Sem ligação à internet. Não é possível ${actionLabel} neste momento.`);
      return true;
    }
    return false;
  };

  const handleStartInstantMeeting = () => {
    if (warnIfOffline('iniciar uma reunião')) return;
    triggerHaptic('selection');
    const randomCode = `sigre-${Math.random().toString(36).substring(2, 8)}`;
    onJoinMeeting(
      randomCode,
      `Reunião - ${currentUser?.firstName || 'Docente'}`,
      true
    );
  };

  const handleJoinWithCode = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = meetingCodeInput.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!cleanCode) return;
    if (warnIfOffline('entrar na sala')) return;
    triggerHaptic('selection');
    onJoinMeeting(cleanCode, `Reunião ${cleanCode.toUpperCase()}`, true);
  };

  const handleJoinRoom = (room: MeetingRoomSummary) => {
    if (warnIfOffline('entrar na sala')) return;
    triggerHaptic('selection');
    onJoinMeeting(room.id, room.title, true);
  };

  const handleStartScheduledRoom = async (room: MeetingRoomSummary) => {
    if (warnIfOffline('iniciar a reunião agendada')) return;
    triggerHaptic('selection');
    setStartingRoomId(room.id);
    try {
      await startScheduledFirestoreMeeting(room.id);
      setRooms((prev) => {
        const next = prev.map((item) => (item.id === room.id ? { ...item, status: 'active' as const } : item));
        writeCachedMeetingRooms(next);
        return next;
      });
      onJoinMeeting(room.id, room.title, true);
    } catch {
      notifyError('Não foi possível iniciar a reunião agendada agora.');
    } finally {
      setStartingRoomId(null);
    }
  };

  const handleCreateScheduledRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = scheduleData.title.trim();
    if (!trimmedTitle) return;
    if (warnIfOffline('agendar a reunião')) return;
    if (!currentUser?.id) {
      notifyError('Inicie sessão para agendar uma reunião.');
      return;
    }

    setIsScheduling(true);
    try {
      const scheduledIso =
        scheduleData.date && scheduleData.time
          ? new Date(`${scheduleData.date}T${scheduleData.time}:00`).toISOString()
          : scheduleData.date
          ? new Date(`${scheduleData.date}T09:00:00`).toISOString()
          : new Date().toISOString();

      const scheduled = await scheduleFirestoreMeetingRoom({
        title: trimmedTitle,
        scheduledAt: scheduledIso,
        audience: scheduleData.participants.trim() || 'Corpo Docente e Direção',
        hostName: actorFullName,
        hostId: currentUser.id,
        schoolId: currentUser.schoolId,
        schoolName: currentUser.schoolName || 'Direção Municipal da Educação',
      });

      setRooms((prev) => {
        const next = [scheduled, ...prev.filter((item) => item.id !== scheduled.id)];
        writeCachedMeetingRooms(next);
        return next;
      });
      setShowScheduleModal(false);
      setScheduleData({
        title: '',
        date: new Date().toISOString().slice(0, 10),
        time: '14:30',
        participants: 'Corpo Docente e Direção',
      });
      setSealedRoom(scheduled);
      triggerHaptic('success');
      notifySuccess('Reunião agendada com sucesso.');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Não foi possível agendar a reunião agora.';
      triggerHaptic('warning');
      notifyError(message);
    } finally {
      setIsScheduling(false);
    }
  };

  const handleConfirmCancelScheduled = async () => {
    if (!roomPendingCancel) return;
    const target = roomPendingCancel;
    setRoomPendingCancel(null);

    if (warnIfOffline('cancelar a reunião agendada')) return;

    setRooms((prev) => {
      const next = prev.filter((item) => item.id !== target.id);
      writeCachedMeetingRooms(next);
      return next;
    });
    try {
      await cancelFirestoreScheduledMeeting(target.id);
      triggerHaptic('warning');
      showFeedback({
        title: 'Reunião agendada cancelada',
        description: target.title,
        variant: 'info',
        actionLabel: 'Desfazer',
        durationMs: 8000,
        onAction: async () => {
          if (warnIfOffline('repor o agendamento')) return;
          try {
            await restoreFirestoreScheduledMeeting(target);
            setRooms((prev) => {
              const next = prev.some((item) => item.id === target.id) ? prev : [target, ...prev];
              writeCachedMeetingRooms(next);
              return next;
            });
            triggerHaptic('success');
            notifySuccess('Agendamento reposto.');
          } catch {
            notifyError('Não foi possível repor o agendamento.');
          }
        },
      });
    } catch {
      setRooms((prev) => {
        const next = prev.some((item) => item.id === target.id) ? prev : [target, ...prev];
        writeCachedMeetingRooms(next);
        return next;
      });
      notifyError('Não foi possível cancelar a reunião agendada.');
    }
  };

  const handleCopyInvite = async (room: MeetingRoomSummary, authCode?: string) => {
    const inviteText = buildMeetingInviteText(room, authCode);
    const copied = await copyTextSafely(inviteText);
    if (copied) {
      triggerHaptic('success');
      notifySuccess('Convite copiado para a área de transferência.');
    } else {
      triggerHaptic('warning');
      notifyError('Não foi possível copiar o convite neste dispositivo.');
    }
  };

  const sealedAuthenticityCode = useMemo(() => {
    if (!sealedRoom) return '';
    return generateSigreAuthenticityCode({
      classe: 'RE',
      turma: sealedRoom.id.slice(-2),
      disciplina: sealedRoom.title,
      schoolName: sealedRoom.schoolName,
      timestampIso: sealedRoom.scheduledAt || sealedRoom.createdAt,
    });
  }, [sealedRoom]);

  const handleShareSealToChat = async () => {
    if (!sealedRoom) return;
    if (warnIfOffline('partilhar no Chat Institucional')) return;
    if (!currentUser?.id) {
      notifyError('Inicie sessão para partilhar no Chat Institucional.');
      return;
    }

    setIsSharingToChat(true);
    try {
      const actor: ChatActorProfile = {
        id: currentUser.id,
        name: actorFullName,
        role: currentUser.role,
        roleSnapshot: currentUser.role,
        schoolId: currentUser.schoolId,
        schoolName: currentUser.schoolName || sealedRoom.schoolName,
      };
      const tier = classifyChatActor(actor);
      const conversation =
        tier === 'dme'
          ? await ensureBroadcastConversationInDb(actor)
          : await ensureSupportConversationInDb(actor);

      await sendInstitutionalMessage({
        actor,
        conversation,
        contentType: 'text',
        body: buildMeetingInviteText(sealedRoom, sealedAuthenticityCode),
      });

      triggerHaptic('success');
      notifySuccess(
        tier === 'dme'
          ? 'Convocatória publicada nos Comunicados Oficiais.'
          : 'Convocatória partilhada no Chat Institucional.'
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Não foi possível partilhar a convocatória no Chat.';
      triggerHaptic('warning');
      notifyError(msg);
    } finally {
      setIsSharingToChat(false);
    }
  };

  const filteredRooms = useMemo(() => {
    return rooms.filter((room) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        room.title.toLowerCase().includes(q) ||
        room.id.toLowerCase().includes(q) ||
        room.schoolName.toLowerCase().includes(q) ||
        room.hostName.toLowerCase().includes(q) ||
        (room.audience || '').toLowerCase().includes(q)
      );
    });
  }, [rooms, searchQuery]);

  const scheduledRooms = useMemo(
    () =>
      filteredRooms
        .filter((room) => room.status === 'scheduled')
        .sort((a, b) =>
          String(a.scheduledAt || a.createdAt || '').localeCompare(
            String(b.scheduledAt || b.createdAt || '')
          )
        ),
    [filteredRooms]
  );

  const activeRooms = useMemo(
    () => filteredRooms.filter((room) => room.status !== 'scheduled' && room.status !== 'ended'),
    [filteredRooms]
  );

  const scheduleBodyBottomPadding =
    isKeyboardOpen && keyboardInset > 0 ? Math.min(keyboardInset, 120) : 0;

  return (
    <div
      id="meetings-hub-page"
      className={`min-h-screen ${isNativeAppShell ? 'bg-[#FFFFFF]' : 'bg-[#F3F5F8]'} text-[#1E2024] pb-24 md:pb-12`}
    >
      {/* Cabeçalho da página de reuniões */}
      <section className="bg-[#FFFFFF] border-b border-[#E8E8ED] px-4 sm:px-6 lg:px-8 pt-6 pb-5">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-left">
          <div className="min-w-0">
            <h1 className="text-[22px] sm:text-[26px] font-semibold tracking-tight text-[#1E2024]">
              Reuniões e Salas Virtuais
            </h1>
          </div>

          <NativeActionButtons direction="row" className="shrink-0">
            <NativeActionButton
              type="button"
              variant="tonal"
              onClick={() => {
                if (warnIfOffline('agendar uma reunião')) return;
                triggerHaptic('selection');
                setShowScheduleModal(true);
              }}
              className="active:scale-[0.97]"
            >
              <SigreIcon name="calendar_today" size={16} />
              <span>Agendar</span>
            </NativeActionButton>

            <NativeActionButton
              type="button"
              variant="primary"
              onClick={handleStartInstantMeeting}
              className="active:scale-[0.97]"
            >
              <SigreIcon name="add" size={16} />
              <span>Nova Reunião</span>
            </NativeActionButton>
          </NativeActionButtons>
        </div>
      </section>

      {/* Conteúdo Principal */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5 text-left">
        {/* Aviso Offline Honesto */}
        {!isOnline && (
          <div
            role="status"
            id="meetings-offline-banner"
            className="rounded-[16px] border border-[#E8E8ED] bg-[#FFFFFF] px-4 py-3 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-[#F3F5F8] text-[#1E2024] flex items-center justify-center shrink-0">
                <SigreIcon name="wifi_off" size={18} />
              </div>
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-[#1E2024]">
                  Sem ligação — salas não verificadas
                </p>
                {isUsingCachedRooms && (
                  <p className="text-[12px] text-[#6E6E73]">
                    A mostrar último registo guardado neste dispositivo.
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                void fetchRooms();
              }}
              className="min-h-[44px] px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] text-[13px] font-medium inline-flex items-center gap-1.5 shrink-0 active:scale-[0.97] transition-all cursor-pointer"
            >
              <SigreIcon name="refresh" size={16} />
              <span>Verificar</span>
            </button>
          </div>
        )}

        {/* Painel de Acesso Rápido por Código */}
        <div className="bg-[#FFFFFF] rounded-[24px] p-2 sm:p-3 border border-[#E8E8ED]">
          <form
            onSubmit={handleJoinWithCode}
            className="bg-[#F3F5F8] rounded-[16px] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div>
              <h2 className="text-[15px] font-semibold text-[#1E2024]">
                Entrar com código
              </h2>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto">
              <div className="w-full sm:w-64">
                <NativeOutlinedInput
                  label="Código da sala"
                  type="text"
                  value={meetingCodeInput}
                  onChange={(e) => setMeetingCodeInput(e.target.value)}
                  placeholder="Ex: sigre-conselho"
                  className="font-mono bg-[#FFFFFF]"
                />
              </div>
              <NativeActionButton
                type="submit"
                variant="primary"
                disabled={!meetingCodeInput.trim()}
                className="shrink-0 sm:min-h-[52px] active:scale-[0.97]"
              >
                <span>Entrar</span>
                <SigreIcon name="arrow_forward" size={16} />
              </NativeActionButton>
            </div>
          </form>
        </div>

        {/* Secção de Reuniões Agendadas */}
        {scheduledRooms.length > 0 && (
          <section
            id="meetings-scheduled-section"
            className="bg-[#FFFFFF] rounded-[24px] border border-[#E8E8ED] p-2 sm:p-3 space-y-3"
          >
            <div className="flex items-center justify-between gap-3 px-2 pt-2 pb-3 border-b border-[#E8E8ED]">
              <h2 className="text-[16px] font-semibold text-[#1E2024]">
                Reuniões Agendadas ({scheduledRooms.length})
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {scheduledRooms.map((room) => (
                <article
                  key={room.id}
                  className="border border-[#E8E8ED] rounded-[16px] p-4 bg-[#FFFFFF] flex flex-col justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[12px] font-mono text-[#6E6E73]">
                        {room.id.toUpperCase()}
                      </span>
                      <span className="text-[12px] font-medium text-[#1E2024] bg-[#F3F5F8] px-2.5 py-0.5 rounded-full inline-flex items-center gap-1 tabular-nums">
                        <SigreIcon name="schedule" size={13} />
                        {formatScheduledDateTime(room.scheduledAt)}
                      </span>
                    </div>

                    <h3 className="text-[15px] font-semibold text-[#1E2024] break-words">
                      {room.title}
                    </h3>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#6E6E73]">
                      {room.audience && (
                        <span className="inline-flex items-center gap-1 truncate">
                          <SigreIcon name="groups" size={14} className="shrink-0" />
                          {room.audience}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 truncate">
                        <SigreIcon name="school" size={14} className="shrink-0" />
                        {room.schoolName}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E8E8ED]">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('selection');
                          setSealedRoom(room);
                        }}
                        aria-label={`Ver convocatória de ${room.title}`}
                        className="min-h-[44px] px-3 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] text-[12px] font-medium inline-flex items-center gap-1.5 active:scale-[0.97] transition-all cursor-pointer"
                      >
                        <SigreIcon name="verified" size={15} />
                        <span>Convocatória</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleCopyInvite(room)}
                        aria-label={`Copiar convite de ${room.title}`}
                        className="min-h-[44px] min-w-[44px] rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] inline-flex items-center justify-center active:scale-[0.97] transition-all cursor-pointer"
                      >
                        <SigreIcon name="content_copy" size={16} />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('warning');
                          setRoomPendingCancel(room);
                        }}
                        aria-label={`Cancelar reunião ${room.title}`}
                        className="min-h-[44px] min-w-[44px] rounded-full bg-[#FDECEB] hover:bg-[#E05A4F]/20 text-[#C94237] inline-flex items-center justify-center active:scale-[0.97] transition-all cursor-pointer"
                      >
                        <SigreIcon name="delete" size={16} />
                      </button>
                    </div>

                    <ActionProgressButton
                      type="button"
                      label="Iniciar"
                      loadingLabel="A abrir..."
                      icon="videocam"
                      isLoading={startingRoomId === room.id}
                      onClick={() => handleStartScheduledRoom(room)}
                      className="min-h-[44px] px-4 active:scale-[0.97]"
                    />
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* Lista de Salas Activas */}
        <section className="bg-[#FFFFFF] rounded-[24px] border border-[#E8E8ED] p-2 sm:p-3 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-2 pt-2 pb-3 border-b border-[#E8E8ED]">
            <div>
              <h2 className="text-[16px] font-semibold text-[#1E2024]">
                Salas Activas ({activeRooms.length})
              </h2>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="relative flex-1 min-w-0 sm:w-64">
                <NativeOutlinedInput
                  label="Pesquisar sala"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Título, escola ou código..."
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  void fetchRooms();
                }}
                className="min-h-[44px] h-[52px] px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#1E2024] text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.97] transition-all shrink-0"
              >
                <SigreIcon name="refresh" size={16} spinning={isLoadingRooms} />
                <span className="hidden sm:inline">Actualizar</span>
              </button>
            </div>
          </div>

          {isLoadingRooms && activeRooms.length === 0 ? (
            <MeetingsRoomsListSkeleton />
          ) : !isOnline && activeRooms.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <div className="w-12 h-12 rounded-full bg-[#F3F5F8] text-[#6E6E73] flex items-center justify-center mx-auto">
                <SigreIcon name="wifi_off" size={24} />
              </div>
              <p className="text-[14px] font-semibold text-[#1E2024]">
                Sem ligação — salas não verificadas
              </p>
            </div>
          ) : activeRooms.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <div className="w-12 h-12 rounded-full bg-[#F3F5F8] text-[#6E6E73] flex items-center justify-center mx-auto">
                <SigreIcon name="videocam" size={24} />
              </div>
              <p className="text-[14px] font-semibold text-[#1E2024]">
                Nenhuma sala activa.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {activeRooms.map((room) => (
                <div
                  key={room.id}
                  className="border border-[#E8E8ED] rounded-[16px] p-4 hover:bg-[#F3F5F8]/60 transition-colors flex items-center justify-between gap-4 bg-[#FFFFFF]"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2.5">
                      <span className="text-[12px] font-mono text-[#6E6E73]">
                        {room.id.toUpperCase()}
                      </span>
                      {room.participantCount > 0 && (
                        <span className="text-[12px] font-medium text-[#C94237] bg-[#FDECEB] px-2 py-0.5 rounded-full">
                          {room.participantCount} participante(s)
                        </span>
                      )}
                    </div>

                    <h3 className="text-[15px] font-semibold text-[#1E2024] truncate">
                      {room.title}
                    </h3>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#6E6E73]">
                      <span className="inline-flex items-center gap-1 truncate">
                        <SigreIcon name="school" size={14} className="text-[#6E6E73] shrink-0" />
                        {room.schoolName}
                      </span>
                      <span className="inline-flex items-center gap-1 truncate">
                        <SigreIcon name="groups" size={14} className="text-[#6E6E73] shrink-0" />
                        {room.hostName}
                      </span>
                    </div>
                  </div>

                  <NativeActionButton
                    type="button"
                    variant="primary"
                    onClick={() => handleJoinRoom(room)}
                    className="shrink-0 min-h-[44px] active:scale-[0.97]"
                  >
                    <span>Entrar</span>
                    <SigreIcon name="arrow_forward" size={16} />
                  </NativeActionButton>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Modal de Agendamento Persistido */}
      <ModalShell
        isOpen={showScheduleModal}
        onClose={() => {
          if (!isScheduling) setShowScheduleModal(false);
        }}
        title="Agendar Reunião"
        subtitle="Gera convocatória oficial selada para partilha."
        icon={<SigreIcon name="calendar_today" size={20} />}
        size="sm"
        footer={
          <NativeActionButtons direction="row" className="justify-end w-full">
            <NativeActionButton
              type="button"
              variant="outlined"
              disabled={isScheduling}
              onClick={() => {
                triggerHaptic('selection');
                setShowScheduleModal(false);
              }}
              className="min-h-[44px] active:scale-[0.97]"
            >
              Cancelar
            </NativeActionButton>
            <ActionProgressButton
              type="submit"
              form="schedule-meeting-form"
              label="Agendar Reunião"
              loadingLabel="A agendar..."
              icon="event_available"
              isLoading={isScheduling}
              disabled={!scheduleData.title.trim()}
              className="min-h-[44px] active:scale-[0.97]"
            />
          </NativeActionButtons>
        }
      >
        <form
          id="schedule-meeting-form"
          onSubmit={(e) => void handleCreateScheduledRoom(e)}
          className="space-y-4 text-left"
          style={scheduleBodyBottomPadding > 0 ? { paddingBottom: `${scheduleBodyBottomPadding}px` } : undefined}
        >
          <NativeOutlinedInput
            label="Título / Pauta da Reunião"
            type="text"
            required
            value={scheduleData.title}
            onChange={(e) => setScheduleData({ ...scheduleData, title: e.target.value })}
            placeholder="Ex: Conselho de Notas (1.º Trimestre)"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[12px] font-medium text-[#6E6E73] mb-1.5">
                Data
              </label>
              <SigreDatePicker
                value={scheduleData.date}
                onChange={(val) => setScheduleData({ ...scheduleData, date: val })}
                aria-label="Data da reunião"
              />
            </div>
            <div className="sm:pt-[22px]">
              <NativeOutlinedInput
                label="Hora"
                type="time"
                value={scheduleData.time}
                onChange={(e) => setScheduleData({ ...scheduleData, time: e.target.value })}
              />
            </div>
          </div>

          <NativeOutlinedInput
            label="Destinatários"
            type="text"
            value={scheduleData.participants}
            onChange={(e) =>
              setScheduleData({ ...scheduleData, participants: e.target.value })
            }
            placeholder="Ex: Professores da 5.ª e 6.ª Classe"
          />
        </form>
      </ModalShell>

      {/* Convocatória Selada (Fingerprint Moment) */}
      <ModalShell
        id="meeting-seal-modal"
        isOpen={Boolean(sealedRoom)}
        onClose={() => setSealedRoom(null)}
        title="Convocatória Oficial"
        subtitle="Reunião registada no SIGRE"
        icon={<SigreIcon name="workspace_premium" size={20} filled />}
        maxWidthClass="max-w-2xl"
        bodyClassName="p-4 sm:p-5 bg-[#F3F5F8] overflow-y-auto"
      >
        {sealedRoom && (
          <InstitutionalSealCard
            badgeLabel="Convocatória Selada"
            title={sealedRoom.title}
            subtitle={sealedRoom.audience || 'Corpo Docente e Direção'}
            metrics={[
              { label: 'Código da Sala', value: sealedRoom.id.toUpperCase() },
              {
                label: 'Data / Hora',
                value: formatScheduledDateTime(sealedRoom.scheduledAt || sealedRoom.createdAt),
              },
            ]}
            signerName={sealedRoom.hostName || actorFullName}
            signerRole={currentUser?.role || 'Direção'}
            schoolName={sealedRoom.schoolName || currentUser?.schoolName || 'Direção Municipal da Educação'}
            timestampIso={sealedRoom.createdAt}
            authenticityCode={sealedAuthenticityCode}
            auditNote="Use o código da sala ou partilhe esta convocatória para garantir acesso autenticado aos participantes."
            primaryAction={{
              label: 'Partilhar no Chat Institucional',
              loadingLabel: 'A partilhar...',
              icon: 'chat',
              isLoading: isSharingToChat,
              onClick: handleShareSealToChat,
            }}
            secondaryAction={{
              label: 'Copiar convite',
              icon: 'content_copy',
              onClick: () => handleCopyInvite(sealedRoom, sealedAuthenticityCode),
            }}
          />
        )}
      </ModalShell>

      {/* Confirmação de Cancelamento de Reunião Agendada */}
      <ConfirmDestructiveAction
        isOpen={Boolean(roomPendingCancel)}
        onClose={() => setRoomPendingCancel(null)}
        onConfirm={handleConfirmCancelScheduled}
        title="Cancelar reunião agendada?"
        description={
          roomPendingCancel
            ? `A convocatória "${roomPendingCancel.title}" será cancelada. Poderá repor nos próximos 8 segundos.`
            : ''
        }
        confirmLabel="Cancelar reunião"
        cancelLabel="Manter"
        busyLabel="A cancelar..."
        confirmIcon="event_busy"
      />
    </div>
  );
};
