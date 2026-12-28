import React, { useState, useEffect, useMemo } from 'react';
import {
  Video,
  Plus,
  ArrowRight,
  Users,
  Calendar,
  School,
  RefreshCw,
} from 'lucide-react';
import type { MeetingRoomSummary } from '../../types/meeting';
import { isExpressApiAvailable, checkExpressApiResponse } from '../../utils/apiAvailability';
import { listActiveFirestoreMeetingRooms } from '../../utils/firestoreMeetingsService';
import { MeetingsRoomsListSkeleton } from '../common/ViewSkeletons';
import { SigreDatePicker } from '../ui/SigreDatePicker';
import { ModalShell } from '../ui/SigrePrimitives';
import { useAppEnvironment } from '../../utils/appEnvironment';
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
    schoolName?: string;
  } | null;
  onJoinMeeting: (roomId: string, title?: string, initialVideo?: boolean) => void;
}

const INITIAL_OFFICIAL_ROOMS: MeetingRoomSummary[] = [];

export const MeetingsHubPage: React.FC<MeetingsHubPageProps> = ({
  currentUser,
  onJoinMeeting,
}) => {
  const { isNativeAppShell } = useAppEnvironment();
  const [meetingCodeInput, setMeetingCodeInput] = useState('');
  const [rooms, setRooms] = useState<MeetingRoomSummary[]>(INITIAL_OFFICIAL_ROOMS);
  const [isLoadingRooms, setIsLoadingRooms] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [scheduleData, setScheduleData] = useState({
    title: '',
    date: new Date().toISOString().slice(0, 10),
    time: '14:30',
    participants: 'Corpo Docente e Direção',
  });

  const fetchRooms = async () => {
    setIsLoadingRooms(true);
    const mergedMap = new Map<string, MeetingRoomSummary>();

    try {
      // Load Supabase/Firestore rooms and optional Express API rooms in parallel (eliminates sequential waterfall)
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
      expressRooms.forEach((r) => mergedMap.set(r.id, r));

      setRooms(Array.from(mergedMap.values()));
    } catch (err) {
      console.error('[MeetingsHub] Erro ao carregar salas:', err);
    } finally {
      setIsLoadingRooms(false);
    }
  };

  useEffect(() => {
    fetchRooms();
  }, []);

  const handleStartInstantMeeting = () => {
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
    onJoinMeeting(cleanCode, `Reunião ${cleanCode.toUpperCase()}`, true);
  };

  const handleCreateScheduledRoom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleData.title.trim()) return;
    const cleanId = `sala-${Date.now().toString(36)}`;
    const datePart = scheduleData.date ? scheduleData.date.split('-').reverse().join('/') : '';
    const detailSuffix = [datePart, scheduleData.time, scheduleData.participants].filter(Boolean).join(', ');
    const fullTitle = detailSuffix ? `${scheduleData.title.trim()} (${detailSuffix})` : scheduleData.title.trim();
    onJoinMeeting(cleanId, fullTitle, true);
    setShowScheduleModal(false);
  };

  const filteredRooms = useMemo(() => {
    return rooms.filter((room) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        room.title.toLowerCase().includes(q) ||
        room.id.toLowerCase().includes(q) ||
        room.schoolName.toLowerCase().includes(q) ||
        room.hostName.toLowerCase().includes(q)
      );
    });
  }, [rooms, searchQuery]);

  return (
    <div
      id="meetings-hub-page"
      className={`min-h-screen ${isNativeAppShell ? 'bg-[#FFFFFF]' : 'bg-[#F2F2F7]'} text-[#1F1F1F] pb-24 md:pb-12`}
    >
      {/* Cabeçalho da página de reuniões */}
      <section className="bg-[#FFFFFF] border-b border-[#E1E3E8] px-4 sm:px-6 lg:px-8 pt-6 pb-5">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-left">
          <div className="min-w-0">
            <h1 className="text-[22px] sm:text-[26px] font-semibold tracking-tight text-[#1F1F1F]">
              Reuniões e Salas Virtuais
            </h1>
            <p className="text-[13px] sm:text-[14px] text-[#5F6368] mt-1">
              Inicie videoconferências ou entre numa sala activa com código institucional.
            </p>
          </div>

          <NativeActionButtons direction="row" className="shrink-0">
            <NativeActionButton
              type="button"
              variant="tonal"
              onClick={() => setShowScheduleModal(true)}
            >
              <Calendar className="w-4 h-4" />
              <span>Preparar Sala</span>
            </NativeActionButton>

            <NativeActionButton
              type="button"
              variant="primary"
              onClick={handleStartInstantMeeting}
            >
              <Plus className="w-4 h-4" />
              <span>Nova Reunião</span>
            </NativeActionButton>
          </NativeActionButtons>
        </div>
      </section>

      {/* Conteúdo Principal */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5 text-left">
        {/* Painel de Acesso Rápido por Código */}
        <div className="bg-[#F3F5F8] rounded-[20px] p-4 sm:p-5 border border-[#E1E3E8]">
          <form
            onSubmit={handleJoinWithCode}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div>
              <h2 className="text-[15px] font-semibold text-[#1F1F1F]">
                Entrar com Código da Sala
              </h2>
              <p className="text-[12px] text-[#5F6368] mt-0.5">
                Introduza o código partilhado pela Direcção ou pelo docente anfitrião.
              </p>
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
                className="shrink-0 sm:min-h-[52px]"
              >
                <span>Entrar</span>
                <ArrowRight className="w-4 h-4" />
              </NativeActionButton>
            </div>
          </form>
        </div>

        {/* Lista de Salas Virtuais */}
        <section className="bg-[#FFFFFF] rounded-[20px] border border-[#E1E3E8] p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E1E3E8]">
            <div>
              <h2 className="text-[16px] font-semibold text-[#1F1F1F]">
                Salas Activas ({filteredRooms.length})
              </h2>
              <p className="text-[13px] text-[#5F6368] mt-0.5">
                Sessões abertas na escola para conselhos de turma, direcção ou atendimento.
              </p>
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
                onClick={fetchRooms}
                className="min-h-[44px] h-[52px] px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
              >
                <RefreshCw className={`w-4 h-4 ${isLoadingRooms ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Actualizar</span>
              </button>
            </div>
          </div>

          {isLoadingRooms && filteredRooms.length === 0 ? (
            <MeetingsRoomsListSkeleton />
          ) : filteredRooms.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <div className="w-12 h-12 rounded-full bg-[#F3F5F8] text-[#5F6368] flex items-center justify-center mx-auto">
                <Video className="w-6 h-6" />
              </div>
              <p className="text-[14px] font-semibold text-[#1F1F1F]">
                Nenhuma sala activa neste momento.
              </p>
              <p className="text-[13px] text-[#5F6368] max-w-sm mx-auto">
                Inicie uma nova reunião ou entre através do código da sala partilhado pela direcção.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredRooms.map((room) => (
                <div
                  key={room.id}
                  className="border border-[#E1E3E8] rounded-[16px] p-4 hover:bg-[#F3F5F8]/60 transition-colors flex items-center justify-between gap-4 bg-[#FFFFFF]"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2.5">
                      <span className="text-[12px] font-mono text-[#5F6368]">
                        {room.id.toUpperCase()}
                      </span>
                      {room.participantCount > 0 && (
                        <span className="text-[12px] font-medium text-[#C94237] bg-[#FDECEB] px-2 py-0.5 rounded-full">
                          {room.participantCount} participante(s)
                        </span>
                      )}
                    </div>

                    <h3 className="text-[15px] font-semibold text-[#1F1F1F] truncate">
                      {room.title}
                    </h3>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#5F6368]">
                      <span className="inline-flex items-center gap-1 truncate">
                        <School className="w-3.5 h-3.5 text-[#5F6368] shrink-0" />
                        {room.schoolName}
                      </span>
                      <span className="inline-flex items-center gap-1 truncate">
                        <Users className="w-3.5 h-3.5 text-[#5F6368] shrink-0" />
                        {room.hostName}
                      </span>
                    </div>
                  </div>

                  <NativeActionButton
                    type="button"
                    variant="primary"
                    onClick={() => onJoinMeeting(room.id, room.title, true)}
                    className="shrink-0"
                  >
                    <span>Entrar</span>
                    <ArrowRight className="w-4 h-4" />
                  </NativeActionButton>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Modal de Abertura de Sala Imediata com Pauta (ModalShell) */}
      <ModalShell
        isOpen={showScheduleModal}
        onClose={() => setShowScheduleModal(false)}
        title="Preparar e Abrir Sala Agora"
        subtitle="A sala será aberta imediatamente com a pauta e referência indicadas abaixo."
        icon={<Video className="w-5 h-5" />}
        size="sm"
        footer={
          <NativeActionButtons direction="row" className="justify-end w-full">
            <NativeActionButton
              type="button"
              variant="outlined"
              onClick={() => setShowScheduleModal(false)}
            >
              Cancelar
            </NativeActionButton>
            <NativeActionButton
              type="submit"
              form="schedule-meeting-form"
              variant="primary"
            >
              Abrir Sala Agora
            </NativeActionButton>
          </NativeActionButtons>
        }
      >
        <form id="schedule-meeting-form" onSubmit={handleCreateScheduledRoom} className="space-y-4 text-left">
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
              <label className="block text-[12px] font-medium text-[#5F6368] mb-1.5">
                Data de referência
              </label>
              <SigreDatePicker
                value={scheduleData.date}
                onChange={(val) => setScheduleData({ ...scheduleData, date: val })}
                aria-label="Data de referência"
              />
            </div>
            <div className="sm:pt-[22px]">
              <NativeOutlinedInput
                label="Hora de referência"
                type="time"
                value={scheduleData.time}
                onChange={(e) => setScheduleData({ ...scheduleData, time: e.target.value })}
              />
            </div>
          </div>

          <NativeOutlinedInput
            label="Participantes (opcional)"
            type="text"
            value={scheduleData.participants}
            onChange={(e) =>
              setScheduleData({ ...scheduleData, participants: e.target.value })
            }
            placeholder="Ex: Professores da 5.ª e 6.ª Classe"
          />
        </form>
      </ModalShell>
    </div>
  );
};
