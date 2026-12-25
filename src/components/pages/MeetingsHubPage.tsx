import React, { useState, useEffect, useMemo } from 'react';
import {
  Video,
  Plus,
  ArrowRight,
  Users,
  Calendar,
  School,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type { MeetingRoomSummary } from '../../types/meeting';
import { isExpressApiAvailable, checkExpressApiResponse } from '../../utils/apiAvailability';
import { listActiveFirestoreMeetingRooms } from '../../utils/firestoreMeetingsService';
import { MeetingsRoomsListSkeleton } from '../common/ViewSkeletons';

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
    <div id="meetings-hub-page" className="min-h-screen bg-[#FBFBFD] text-[#232529]">
      {/* Cabeçalho Institucional Coral da Marca */}
      <section className="bg-[#f75142] text-white py-8 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-left">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              Reuniões e Salas Virtuais
            </h1>
            <p className="text-xs sm:text-sm font-medium text-white/95 mt-1">
              Inicie uma sessão imediata, prepare uma sala pedagógica ou entre com o código da reunião.
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowScheduleModal(true)}
              className="px-4 py-2.5 rounded-full bg-white/20 hover:bg-white/30 text-white font-semibold text-xs border border-white/35 transition-colors inline-flex items-center gap-2 cursor-pointer"
            >
              <Calendar className="w-4 h-4 text-white" />
              <span>Preparar Sala</span>
            </button>

            <button
              type="button"
              onClick={handleStartInstantMeeting}
              className="px-5 py-2.5 rounded-full bg-white hover:bg-[#F2F2F7] text-[#f75142] font-semibold text-xs transition-colors inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nova Reunião</span>
            </button>
          </div>
        </div>
      </section>

      {/* Conteúdo Principal */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6 text-left">
        {/* Painel de Acesso Rápido por Código */}
        <div className="bg-white rounded-[24px] p-5 sm:p-6 border border-[#E8E8ED]">
          <form
            onSubmit={handleJoinWithCode}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div>
              <h2 className="text-sm font-bold text-[#232529]">
                Entrar com Código da Sala
              </h2>
              <p className="text-xs text-[#6E6E73] mt-0.5">
                Insira o código partilhado pela direcção ou coordenação para aceder directamente à reunião.
              </p>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <input
                type="text"
                value={meetingCodeInput}
                onChange={(e) => setMeetingCodeInput(e.target.value)}
                placeholder="Ex: sigre-conselho"
                className="w-full sm:w-64 px-3.5 py-2.5 bg-white border border-[#E8E8ED] rounded-[12px] text-xs font-mono text-[#232529] placeholder:text-[#6E6E73] focus:outline-none focus:border-[#f75142] focus:ring-2 focus:ring-[#f75142]/15 transition-colors"
              />
              <button
                type="submit"
                disabled={!meetingCodeInput.trim()}
                className="px-5 py-2.5 bg-[#f75142] hover:bg-[#f75142] text-white font-semibold text-xs rounded-full transition-colors cursor-pointer inline-flex items-center gap-1.5 shrink-0 disabled:opacity-40"
              >
                <span>Entrar</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        </div>

        {/* Lista de Salas Virtuais */}
        <section className="bg-white rounded-[24px] border border-[#E8E8ED] p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E8E8ED]">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#232529]">
                Salas Activas ({filteredRooms.length})
              </h2>
              <p className="text-xs text-[#6E6E73]">
                Sessões abertas na escola para conselhos de turma, direcção ou atendimento.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1 sm:w-56">
                <Search className="w-3.5 h-3.5 text-[#6E6E73] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Pesquisar sala..."
                  className="w-full pl-8 pr-3 py-2 bg-white border border-[#E8E8ED] rounded-[12px] text-xs text-[#232529] placeholder:text-[#6E6E73] focus:outline-none focus:border-[#f75142]"
                />
              </div>

              <button
                type="button"
                onClick={fetchRooms}
                className="px-4 py-2 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingRooms ? 'animate-spin' : ''}`} />
                <span>Actualizar</span>
              </button>
            </div>
          </div>

          {isLoadingRooms && filteredRooms.length === 0 ? (
            <MeetingsRoomsListSkeleton />
          ) : filteredRooms.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <div className="w-10 h-10 rounded-full bg-[#F2F2F7] text-[#6E6E73] flex items-center justify-center mx-auto">
                <Video className="w-5 h-5" />
              </div>
              <p className="text-xs font-semibold text-[#232529]">
                Nenhuma sala activa neste momento.
              </p>
              <p className="text-xs text-[#6E6E73] max-w-sm mx-auto">
                Inicie uma nova reunião ou entre através do código da sala partilhado pela direcção.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredRooms.map((room) => (
                <div
                  key={room.id}
                  className="border border-[#E8E8ED] rounded-[20px] p-4 hover:bg-[#FBFBFD] transition-colors flex items-center justify-between gap-4 bg-white"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2.5">
                      <span className="text-[11px] font-mono text-[#6E6E73]">
                        {room.id.toUpperCase()}
                      </span>
                      {room.participantCount > 0 && (
                        <span className="text-[11px] font-semibold text-[#232529]">
                          {room.participantCount} participante(s)
                        </span>
                      )}
                    </div>

                    <h3 className="text-sm font-bold text-[#232529] truncate">
                      {room.title}
                    </h3>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6E6E73]">
                      <span className="inline-flex items-center gap-1 truncate">
                        <School className="w-3.5 h-3.5 text-[#6E6E73] shrink-0" />
                        {room.schoolName}
                      </span>
                      <span className="inline-flex items-center gap-1 truncate">
                        <Users className="w-3.5 h-3.5 text-[#6E6E73] shrink-0" />
                        {room.hostName}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onJoinMeeting(room.id, room.title, true)}
                    className="px-4 py-2 rounded-full bg-[#f75142] hover:bg-[#f75142] text-white text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <span>Entrar</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Modal de Abertura de Sala Imediata com Pauta */}
      {showScheduleModal && (
        <div className="fixed inset-0 z-50 bg-[#232529]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-[24px] shadow-xl max-w-md w-full p-6 border border-[#E8E8ED] text-left">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-base font-bold text-[#232529]">
                  Preparar e Abrir Sala Agora
                </h3>
                <p className="text-xs text-[#6E6E73]">
                  A sala será aberta imediatamente com a pauta e referência indicadas abaixo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowScheduleModal(false)}
                className="w-8 h-8 rounded-full hover:bg-[#F2F2F7] flex items-center justify-center text-[#6E6E73] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateScheduledRoom} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#383B42] mb-1">
                  Título / Pauta da Reunião
                </label>
                <input
                  type="text"
                  required
                  value={scheduleData.title}
                  onChange={(e) => setScheduleData({ ...scheduleData, title: e.target.value })}
                  placeholder="Ex: Conselho de Notas (1.º Trimestre)"
                  className="w-full px-3.5 py-2.5 border border-[#E8E8ED] rounded-[12px] text-xs text-[#232529] focus:outline-none focus:border-[#f75142]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#383B42] mb-1">
                    Data de referência
                  </label>
                  <input
                    type="date"
                    value={scheduleData.date}
                    onChange={(e) => setScheduleData({ ...scheduleData, date: e.target.value })}
                    className="w-full px-3 py-2.5 border border-[#E8E8ED] rounded-[12px] text-xs text-[#232529] focus:outline-none focus:border-[#f75142]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#383B42] mb-1">
                    Hora de referência
                  </label>
                  <input
                    type="time"
                    value={scheduleData.time}
                    onChange={(e) => setScheduleData({ ...scheduleData, time: e.target.value })}
                    className="w-full px-3 py-2.5 border border-[#E8E8ED] rounded-[12px] text-xs text-[#232529] focus:outline-none focus:border-[#f75142]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#383B42] mb-1">
                  Participantes (opcional)
                </label>
                <input
                  type="text"
                  value={scheduleData.participants}
                  onChange={(e) =>
                    setScheduleData({ ...scheduleData, participants: e.target.value })
                  }
                  placeholder="Ex: Professores da 5.ª e 6.ª Classe"
                  className="w-full px-3.5 py-2.5 border border-[#E8E8ED] rounded-[12px] text-xs text-[#232529] focus:outline-none focus:border-[#f75142]"
                />
              </div>

              <div className="pt-3 border-t border-[#E8E8ED] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowScheduleModal(false)}
                  className="px-4 py-2 rounded-full text-xs font-semibold text-[#232529] bg-[#F2F2F7] hover:bg-[#E8E8ED] transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full bg-[#f75142] hover:bg-[#f75142] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Abrir Sala Agora
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
