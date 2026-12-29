import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Hero } from '../../Hero';
import { SigreIcon } from '../../ui/SigreIcon';
import {
  ModalShell,
  ActionProgressButton,
  StatusPill,
} from '../../ui/SigrePrimitives';
import { ValidatedField, validatedInputClass } from '../../ui/ValidatedField';
import {
  showGlobalSaveSpinner,
  hideGlobalSaveSpinner,
  showGlobalSaveToast,
} from '../../ui/SaveFeedbackProvider';
import { lazyWithChunkRetry } from '../../../utils/runtimeRecovery';
import { loadRoomRegistrationModal } from '../../../utils/routePrefetch';
import { ModalLoadingSkeleton } from '../../common/ViewSkeletons';

const RoomRegistrationModal = lazyWithChunkRetry(loadRoomRegistrationModal);
import {
  DEFAULT_ANO_LECTIVO,
  DEFAULT_TURMA_CAPACITY,
  fetchRealRoomsAndTurmas,
  getCachedRealRooms,
  getCachedRealTurmas,
  getRealTurmasWithOccupancy,
  getSchoolDeclaredVsRealCounts,
  reconcileExistingTeacherTurmas,
  updateTurmaCapacityConfirmed,
  type RealSchoolRoom,
  type RealSchoolTurma,
  type RealTurmaWithOccupancy,
  type RealTurno,
} from '../../../services/schoolStructureService';
import type { AdminSchool, UserAccount } from '../../../types';
import { MobileFilterChips, NativeBottomSheet } from '../../mobile-native';
import { safeArray } from '../../../utils/gradeDataSanitizer';
import {
  DeleteTurmaConfirmModal,
  type DeleteTurmaTarget,
} from '../../modals/DeleteTurmaConfirmModal';
import { getSchoolCargoProfile, hasSchoolCargoCapability } from '../../../utils/roleCargoService';
import { CargoReadOnlyBanner } from '../../common/CargoReadOnlyBanner';

interface DirectorRoomsPageProps {
  onOpenGetStarted: () => void;
  isLoggedIn?: boolean;
  schoolName?: string;
  schoolId?: string;
  currentUser?: UserAccount | null;
  school?: AdminSchool | null;
}

const SHIFT_ORDER: RealTurno[] = ['Manhã', 'Tarde', 'Noite'];

export const DirectorRoomsPage: React.FC<DirectorRoomsPageProps> = React.memo(({
  onOpenGetStarted,
  isLoggedIn,
  schoolName = '',
  schoolId = '',
  currentUser = null,
  school = null,
}) => {
  const canManage = hasSchoolCargoCapability(currentUser, 'canManageRooms');
  const canDeleteTurma = hasSchoolCargoCapability(currentUser, 'canDeleteSchoolRecords');
  const cargoLabel = currentUser
    ? currentUser.cargoTitle || getSchoolCargoProfile(currentUser).shortLabel
    : undefined;

  const [rooms, setRooms] = useState<RealSchoolRoom[]>(() =>
    getCachedRealRooms(schoolId, schoolName)
  );
  const [turmas, setTurmas] = useState<RealSchoolTurma[]>(() =>
    getCachedRealTurmas(schoolId, schoolName, DEFAULT_ANO_LECTIVO)
  );
  const [deleteTurmaTarget, setDeleteTurmaTarget] = useState<DeleteTurmaTarget | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [shiftFilter, setShiftFilter] = useState<'all' | RealTurno>('all');
  const [pendingOnly, setPendingOnly] = useState(false);
  const [isMobileFilterSheetOpen, setIsMobileFilterSheetOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  // Room/Turma registration & edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'room_and_turma' | 'turma_only' | 'room_only'>(
    'room_and_turma'
  );
  const [editingRoom, setEditingRoom] = useState<RealSchoolRoom | null>(null);
  const [editingTurma, setEditingTurma] = useState<RealSchoolTurma | null>(null);
  const [prefillRoomId, setPrefillRoomId] = useState<string>('');

  // Capacity modal state (45+ audited)
  const [capacityTarget, setCapacityTarget] = useState<RealTurmaWithOccupancy | null>(null);
  const [newCapacityInput, setNewCapacityInput] = useState<string>(String(DEFAULT_TURMA_CAPACITY));
  const [capacityReason, setCapacityReason] = useState<string>('');
  const [capacityError, setCapacityError] = useState<string | null>(null);
  const [isSavingCapacity, setIsSavingCapacity] = useState(false);

  const refreshFromCache = useCallback(() => {
    setRooms(getCachedRealRooms(schoolId, schoolName));
    setTurmas(getCachedRealTurmas(schoolId, schoolName, DEFAULT_ANO_LECTIVO));
  }, [schoolId, schoolName]);

  const syncAndReconcile = useCallback(
    async (manual = false) => {
      if (!schoolName) return;
      setIsSyncing(true);
      try {
        await fetchRealRoomsAndTurmas(schoolId, schoolName, DEFAULT_ANO_LECTIVO);
        const summary = await reconcileExistingTeacherTurmas(
          schoolId,
          schoolName,
          DEFAULT_ANO_LECTIVO
        );
        refreshFromCache();
        if (summary.reconciledCount > 0) {
          setSyncNotice(
            `${summary.reconciledCount} turma${summary.reconciledCount > 1 ? 's' : ''} de docentes sincronizada${summary.reconciledCount > 1 ? 's' : ''}.`
          );
          if (manual) {
            showGlobalSaveToast(
              'success',
              `${summary.reconciledCount} turma(s) de docentes sincronizadas.`
            );
          }
        } else if (manual) {
          showGlobalSaveToast('info', 'Salas e turmas já estão actualizadas.');
        }
      } catch (err) {
        console.warn('[DirectorRoomsPage] Erro na sincronização:', err);
      } finally {
        setIsSyncing(false);
      }
    },
    [schoolId, schoolName, refreshFromCache]
  );

  useEffect(() => {
    refreshFromCache();
    void syncAndReconcile(false);
    let syncTimer: ReturnType<typeof setTimeout> | null = null;
    const onUpdated = () => {
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        syncTimer = null;
        refreshFromCache();
      }, 150);
    };
    window.addEventListener('sigre-school-structure-updated', onUpdated);
    window.addEventListener('ucore-students-updated', onUpdated);
    window.addEventListener('ucore-teachers-updated', onUpdated);
    window.addEventListener('sigre-data-synced', onUpdated);
    return () => {
      if (syncTimer) clearTimeout(syncTimer);
      window.removeEventListener('sigre-school-structure-updated', onUpdated);
      window.removeEventListener('ucore-students-updated', onUpdated);
      window.removeEventListener('ucore-teachers-updated', onUpdated);
      window.removeEventListener('sigre-data-synced', onUpdated);
    };
  }, [refreshFromCache, syncAndReconcile]);

  // Resolve AdminSchool if not explicitly passed
  const resolvedSchool = useMemo<AdminSchool | null>(() => {
    if (school) return school;
    try {
      const raw = localStorage.getItem('ucore_admin_schools');
      if (raw) {
        const list: AdminSchool[] = JSON.parse(raw);
        if (Array.isArray(list)) {
          return (
            list.find((s) => (schoolId && s.id === schoolId) || s.name === schoolName) || null
          );
        }
      }
    } catch {}
    return null;
  }, [school, schoolId, schoolName]);

  const counts = useMemo(
    () => getSchoolDeclaredVsRealCounts(resolvedSchool, rooms, turmas),
    [resolvedSchool, rooms, turmas]
  );

  const turmasWithOccupancy = useMemo(
    () =>
      getRealTurmasWithOccupancy({
        schoolId,
        schoolName,
        anoLectivo: DEFAULT_ANO_LECTIVO,
        turmasPool: turmas,
        roomsPool: rooms,
      }),
    [schoolId, schoolName, turmas, rooms]
  );

  const occByRoomId = useMemo(() => {
    const map = new Map<string, RealTurmaWithOccupancy[]>();
    turmasWithOccupancy.forEach((item) => {
      const rid = item.turma.salaId || '__unassigned__';
      const arr = map.get(rid) || [];
      arr.push(item);
      map.set(rid, arr);
    });
    return map;
  }, [turmasWithOccupancy]);

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rooms
      .filter((r) => {
        if (pendingOnly && !r.salaPendenteConfirmacao) return false;
        const roomTurmas = occByRoomId.get(r.id) || [];
        if (shiftFilter !== 'all') {
          if (!roomTurmas.some((t) => t.turma.turno === shiftFilter)) return false;
        }
        if (!q) return true;
        if (r.nome.toLowerCase().includes(q) || r.numero.toLowerCase().includes(q)) return true;
        return roomTurmas.some(
          (t) =>
            t.turma.classe.toLowerCase().includes(q) ||
            t.turma.nome.toLowerCase().includes(q) ||
            t.turma.turno.toLowerCase().includes(q) ||
            t.turma.teacherNames.some((n) => n.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (a.salaPendenteConfirmacao !== b.salaPendenteConfirmacao) {
          return a.salaPendenteConfirmacao ? -1 : 1;
        }
        return a.nome.localeCompare(b.nome, 'pt', { numeric: true });
      });
  }, [rooms, occByRoomId, searchQuery, shiftFilter, pendingOnly]);

  const totalEnrolledStudents = useMemo(
    () => turmasWithOccupancy.reduce((acc, item) => acc + item.activeCount, 0),
    [turmasWithOccupancy]
  );

  const openCreateRoom = () => {
    setEditingRoom(null);
    setEditingTurma(null);
    setPrefillRoomId('');
    setModalMode('room_only');
    setModalOpen(true);
  };

  const openCreateTurma = (roomId = '') => {
    setEditingRoom(null);
    setEditingTurma(null);
    setPrefillRoomId(roomId);
    setModalMode(roomId ? 'turma_only' : 'room_and_turma');
    setModalOpen(true);
  };

  const openEditRoom = (room: RealSchoolRoom) => {
    setEditingTurma(null);
    setEditingRoom(room);
    setPrefillRoomId(room.id);
    setModalMode('room_only');
    setModalOpen(true);
  };

  const openEditTurma = (turma: RealSchoolTurma) => {
    setEditingRoom(null);
    setEditingTurma(turma);
    setPrefillRoomId(turma.salaId);
    setModalMode('turma_only');
    setModalOpen(true);
  };

  const openCapacityModal = (item: RealTurmaWithOccupancy) => {
    setCapacityTarget(item);
    setNewCapacityInput(String(item.maxCapacity));
    setCapacityReason(item.turma.capacidadeMotivo || '');
    setCapacityError(null);
  };

  const handleSaveCapacity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!capacityTarget) return;
    setCapacityError(null);
    const parsed = Math.round(Number(newCapacityInput));
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 300) {
      setCapacityError('Informe um limite válido entre 1 e 300 alunos.');
      return;
    }
    if (parsed < capacityTarget.activeCount) {
      setCapacityError(
        `O limite não pode ser inferior aos ${capacityTarget.activeCount} alunos já matriculados.`
      );
      return;
    }
    if (parsed > DEFAULT_TURMA_CAPACITY && capacityReason.trim().length < 4) {
      setCapacityError('Indique uma justificação curta para aumentar a lotação acima de 45 alunos.');
      return;
    }

    setIsSavingCapacity(true);
    showGlobalSaveSpinner('A actualizar limite da turma...');
    try {
      const res = await updateTurmaCapacityConfirmed({
        turmaId: capacityTarget.turma.id,
        newCapacity: parsed,
        reason: capacityReason.trim() || 'Ajuste de lotação autorizado pela direcção',
        user: currentUser,
      });
      if (!res.ok) {
        setCapacityError(res.error || 'Não foi possível alterar o limite da turma.');
        showGlobalSaveToast('error', res.error || 'Erro ao alterar limite.');
        return;
      }
      refreshFromCache();
      showGlobalSaveToast(
        'success',
        `Limite de ${capacityTarget.turma.classe} ${capacityTarget.turma.nome} actualizado para ${parsed} alunos.`
      );
      setCapacityTarget(null);
    } finally {
      setIsSavingCapacity(false);
      hideGlobalSaveSpinner();
    }
  };

  return (
    <div id="director-rooms-page" className="w-full min-h-screen bg-[#FFFFFF]">
      <Hero
        onOpenGetStarted={onOpenGetStarted}
        isLoggedIn={isLoggedIn}
        customTitle="Minhas Salas"
        customSubtitle=""
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        {/* KPI Strip + Declared vs. Real discreet indicator */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-[28px] p-5 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
            <span className="text-[11px] font-semibold text-[#6E6E73]">Salas Físicas</span>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-[#232529] tabular-nums">
                {counts.createdRooms}
              </span>
              {counts.declaredRooms !== null && (
                <span className="text-xs font-medium text-[#6E6E73] tabular-nums">
                  {counts.createdRooms} criadas / {counts.declaredRooms} previstas
                </span>
              )}
            </div>
          </div>

          <div className="bg-white rounded-[28px] p-5 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
            <span className="text-[11px] font-semibold text-[#6E6E73]">Turmas Reais</span>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-[#232529] tabular-nums">
                {counts.createdTurmas}
              </span>
              {counts.declaredTurmas !== null && (
                <span className="text-xs font-medium text-[#6E6E73] tabular-nums">
                  {counts.createdTurmas} criadas / {counts.declaredTurmas} previstas
                </span>
              )}
            </div>
          </div>

          <div className="bg-white rounded-[28px] p-5 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
            <span className="text-[11px] font-semibold text-[#6E6E73]">Alunos Alocados</span>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-[#232529] tabular-nums">
                {totalEnrolledStudents}
              </span>
              <span className="text-xs font-medium text-[#6E6E73]">activos</span>
            </div>
          </div>

          <div className="bg-white rounded-[28px] p-5 shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
            <span className="text-[11px] font-semibold text-[#6E6E73]">Salas por Confirmar</span>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span
                className={`text-2xl font-bold tabular-nums ${
                  counts.pendingRoomsCount > 0 ? 'text-[#E05A4F]' : 'text-[#232529]'
                }`}
              >
                {counts.pendingRoomsCount}
              </span>
              {counts.pendingRoomsCount > 0 && (
                <button
                  type="button"
                  onClick={() => setPendingOnly((v) => !v)}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                    pendingOnly
                      ? 'bg-[#E05A4F] text-white'
                      : 'bg-[#E05A4F]/[0.09] text-[#E05A4F] hover:bg-[#E05A4F]/[0.15]'
                  }`}
                >
                  {pendingOnly ? 'Ver todas' : 'Filtrar'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Pending confirmation alert banner */}
        {counts.pendingRoomsCount > 0 && (
          <div className="bg-white rounded-[24px] p-4 ring-1 ring-[#E05A4F]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-[#E05A4F]/[0.1] flex items-center justify-center shrink-0">
                <SigreIcon name="warning" size={18} className="text-[#E05A4F]" />
              </div>
              <div className="text-xs text-[#232529] font-medium">
                Existem <span className="font-bold text-[#E05A4F]">{counts.pendingRoomsCount}</span>{' '}
                sala(s) pendentes de confirmação provenientes de turmas de professores existentes.
                Confirme o número real da sala para organizar a escola.
              </div>
            </div>
          </div>
        )}

        {!canManage && (
          <CargoReadOnlyBanner
            cargoLabel={cargoLabel}
            sectionLabel="a estrutura física de salas e capacidades"
          />
        )}

        {syncNotice && (
          <div className="bg-white rounded-[20px] px-4 py-3 ring-1 ring-[#E8E8ED] flex items-center justify-between gap-3 text-xs text-[#383B42]">
            <span className="flex items-center gap-2 font-medium">
              <SigreIcon name="sync" size={16} className="text-[#6E6E73]" />
              {syncNotice}
            </span>
            <button
              type="button"
              onClick={() => setSyncNotice(null)}
              className="text-[#6E6E73] hover:text-[#232529] font-semibold cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}

        {/* Mobile Search + Quick Filter Chips (< 768px) */}
        <div className="md:hidden space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <SigreIcon
                name="search"
                size={18}
                className="text-[#5F6368] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                type="text"
                placeholder="Pesquisar sala, turma ou docente..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full min-h-[48px] pl-10 pr-4 rounded-[10px] border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] text-[#1F1F1F] placeholder:text-[#5F6368] focus:outline-none focus:border-2 focus:border-[#E05A4F]"
              />
            </div>
            {canManage && (
              <button
                type="button"
                onClick={() => openCreateTurma('')}
                className="shrink-0 min-h-[48px] px-4 rounded-[12px] bg-[#E05A4F] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <SigreIcon name="add" size={16} className="text-white" />
                <span>Turma</span>
              </button>
            )}
          </div>
          <MobileFilterChips
            activeId={shiftFilter}
            onChange={(id) => setShiftFilter(id as 'all' | RealTurno)}
            onOpenFilters={() => setIsMobileFilterSheetOpen(true)}
            activeFilterCount={pendingOnly ? 1 : 0}
            chips={[
              { id: 'all', label: 'Todos' },
              { id: 'Manhã', label: 'Manhã' },
              { id: 'Tarde', label: 'Tarde' },
              { id: 'Noite', label: 'Noite' },
            ]}
          />
        </div>

        {/* Toolbar (Desktop >= 768px) */}
        <div className="hidden md:flex bg-white p-4 sm:p-5 rounded-[28px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          {/* Search */}
          <div className="flex-1 min-w-0 relative">
            <SigreIcon
              name="search"
              size={18}
              className="text-[#6E6E73] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              type="text"
              placeholder="Pesquisar sala, classe, turma, turno ou professor..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-10 pl-10 pr-4 rounded-full bg-[#F3F5F8] border-0 focus:outline-none focus:ring-2 focus:ring-[#E05A4F]/25 text-xs font-medium text-[#232529] placeholder:text-[#6E6E73]"
            />
          </div>

          {/* Shift Filter pills */}
          <div className="flex items-center gap-1.5 bg-[#F3F5F8] p-1 rounded-full self-start lg:self-auto">
            {(['all', 'Manhã', 'Tarde', 'Noite'] as const).map((sh) => (
              <button
                key={sh}
                type="button"
                onClick={() => setShiftFilter(sh)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                  shiftFilter === sh
                    ? 'bg-white text-[#232529] shadow-xs'
                    : 'text-[#6E6E73] hover:text-[#232529]'
                }`}
              >
                {sh === 'all' ? 'Todos' : sh}
              </button>
            ))}
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void syncAndReconcile(true)}
              disabled={isSyncing}
              className="h-10 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              <SigreIcon name="sync" size={16} className={isSyncing ? 'animate-spin' : ''} />
              <span>Sincronizar</span>
            </button>

            {canManage && (
              <>
                <button
                  type="button"
                  onClick={openCreateRoom}
                  className="h-10 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <SigreIcon name="meeting_room" size={16} />
                  <span>Nova Sala</span>
                </button>
                <button
                  id="btn-cadastrar-sala"
                  type="button"
                  onClick={() => openCreateTurma('')}
                  className="h-10 px-5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                >
                  <SigreIcon name="add" size={16} className="text-white" />
                  <span>Nova Turma</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Rooms & Nested Real Turmas Grid */}
        {filteredRooms.length === 0 ? (
          <div className="bg-white rounded-[28px] p-10 text-center shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04]">
            <div className="w-14 h-14 rounded-full bg-[#F3F5F8] flex items-center justify-center mx-auto mb-3">
              <SigreIcon name="meeting_room" size={26} className="text-[#6E6E73]" />
            </div>
            <h3 className="text-base font-bold text-[#232529]">Nenhuma sala física criada</h3>
            <p className="text-xs text-[#6E6E73] mt-1 max-w-md mx-auto">
              Crie as salas físicas reais da escola e adicione as turmas por turno. Uma mesma sala
              pode alojar várias classes e turmas, inclusive no mesmo turno.
            </p>
            {canManage && (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={openCreateRoom}
                  className="h-10 px-5 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold cursor-pointer"
                >
                  Criar primeira sala
                </button>
                <button
                  type="button"
                  onClick={() => openCreateTurma('')}
                  className="h-10 px-5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold cursor-pointer"
                >
                  Criar sala e turma
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 md:gap-5">
            {safeArray(filteredRooms).map((room) => {
              const roomTurmas = (occByRoomId.get(room.id) || []).filter((t) =>
                shiftFilter === 'all' ? true : t.turma.turno === shiftFilter
              );
              const groupedByShift = SHIFT_ORDER.map((shift) => ({
                shift,
                items: roomTurmas.filter((t) => t.turma.turno === shift),
              })).filter((g) => g.items.length > 0);

              return (
                <div
                  key={room.id}
                  className={`bg-white max-md:rounded-[16px] md:rounded-[28px] max-md:p-4 p-5 sm:p-6 max-md:shadow-none shadow-[var(--shadow-soft-card)] max-md:ring-0 ring-1 max-md:border flex flex-col justify-between gap-4 ${
                    room.salaPendenteConfirmacao
                      ? 'ring-[#E05A4F]/35 max-md:border-[#E05A4F]/50'
                      : 'ring-[#232529]/[0.04] max-md:border-[#E1E3E8]'
                  }`}
                >
                  <div className="space-y-4">
                    {/* Room Header */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-[#232529] truncate">
                            {room.nome}
                          </h3>
                          {room.salaPendenteConfirmacao ? (
                            <StatusPill variant="coral">Confirmar sala</StatusPill>
                          ) : (
                            <StatusPill variant="neutral">{room.tipo}</StatusPill>
                          )}
                        </div>
                        <p className="text-xs text-[#6E6E73] mt-0.5 tabular-nums">
                          {roomTurmas.length}{' '}
                          {roomTurmas.length === 1 ? 'turma real' : 'turmas reais'} nesta sala
                        </p>
                      </div>

                      {canManage && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {room.salaPendenteConfirmacao ? (
                            <button
                              type="button"
                              onClick={() => openEditRoom(room)}
                              className="max-md:min-h-[44px] h-8 px-3.5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              Confirmar sala
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditRoom(room)}
                                className="max-md:min-h-[44px] h-8 px-3 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] text-[11px] font-semibold cursor-pointer"
                              >
                                Editar sala
                              </button>
                              <button
                                type="button"
                                onClick={() => openCreateTurma(room.id)}
                                className="max-md:min-h-[44px] h-8 px-3 rounded-full bg-[#E05A4F]/[0.1] hover:bg-[#E05A4F]/[0.16] text-[#E05A4F] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <SigreIcon name="add" size={14} className="text-[#E05A4F]" />
                                <span>Turma</span>
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Nested Turmas grouped by Shift */}
                    {groupedByShift.length === 0 ? (
                      <div className="rounded-[20px] bg-[#F8F9FA] p-4 flex items-center justify-between gap-3">
                        <span className="text-xs text-[#6E6E73]">
                          Ainda sem turmas criadas nesta sala.
                        </span>
                        {canManage && !room.salaPendenteConfirmacao && (
                          <button
                            type="button"
                            onClick={() => openCreateTurma(room.id)}
                            className="h-8 px-3.5 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] text-[11px] font-semibold cursor-pointer shrink-0"
                          >
                            + Nova turma nesta sala
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {groupedByShift.map(({ shift, items }) => (
                          <div key={shift} className="space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-[#6E6E73]">
                                Turno da {shift}
                                {items.length > 1 ? ` (${items.length} turmas partilhadas)` : ''}
                              </span>
                            </div>

                            <div className="space-y-2">
                              {items.map((occ) => {
                                const t = occ.turma;
                                const isIncreased = t.capacidadeMaxima > DEFAULT_TURMA_CAPACITY;
                                return (
                                  <div
                                    key={t.id}
                                    className="rounded-[20px] bg-[#F8F9FA] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                  >
                                    <div className="min-w-0 space-y-1">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-sm font-bold text-[#232529]">
                                          {t.classe} — {t.nome}
                                        </span>
                                        {t.curso && (
                                          <span className="text-[11px] font-medium text-[#6E6E73]">
                                            {t.curso}
                                          </span>
                                        )}
                                        <span
                                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
                                            occ.isFull
                                              ? 'bg-[#E05A4F]/[0.12] text-[#E05A4F]'
                                              : 'bg-[#F3F5F8] text-[#383B42]'
                                          }`}
                                        >
                                          {occ.activeCount}/{occ.maxCapacity}
                                          {occ.isFull ? ' Lotada' : ''}
                                        </span>
                                      </div>

                                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#6E6E73]">
                                        {t.teacherNames.length > 0 ? (
                                          <span className="font-medium text-[#383B42]">
                                            Prof. {t.teacherNames.join(', ')}
                                          </span>
                                        ) : (
                                          <span>Sem docente atribuído</span>
                                        )}
                                        {t.horarioOpcional && <span>{t.horarioOpcional}</span>}
                                        {isIncreased && (
                                          <span className="text-[#383B42] font-medium">
                                            Limite ajustado ({t.capacidadeMotivo || 'Direcção'})
                                          </span>
                                        )}
                                      </div>
                                    </div>

                                    {canManage && (
                                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => openCapacityModal(occ)}
                                          className="max-md:flex-1 max-md:min-h-[44px] h-8 px-3 rounded-full bg-white hover:bg-[#F3F5F8] text-[#383B42] ring-1 ring-[#E8E8ED] text-[11px] font-semibold cursor-pointer"
                                        >
                                          Limite
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => openEditTurma(t)}
                                          className="max-md:flex-1 max-md:min-h-[44px] h-8 px-3 rounded-full bg-white hover:bg-[#F3F5F8] text-[#232529] ring-1 ring-[#E8E8ED] text-[11px] font-semibold cursor-pointer"
                                        >
                                          Editar
                                        </button>
                                        {canDeleteTurma && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setDeleteTurmaTarget({
                                                turmaId: t.id,
                                                classe: t.classe,
                                                turmaName: t.nome,
                                                shift: t.turno,
                                                room: t.salaNome,
                                                schoolId: t.schoolId || schoolId,
                                                schoolName: t.schoolName || schoolName,
                                              })
                                            }
                                            className="max-md:min-h-[44px] h-8 px-3 rounded-full bg-[#FDECEB]/75 hover:bg-[#FDECEB] text-[#C94237] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                                            title="Apagar esta turma com segurança"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                            <span>Apagar</span>
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <Suspense fallback={<ModalLoadingSkeleton label="A abrir gestão de salas..." />}>
        {/* Create / Edit Room or Turma Modal */}
        {modalOpen && (
          <RoomRegistrationModal
            isOpen={modalOpen}
            onClose={() => setModalOpen(false)}
            onSuccess={() => {
              refreshFromCache();
            }}
            schoolName={schoolName}
            schoolId={schoolId}
            currentUser={currentUser}
            initialMode={modalMode}
            editingRoom={editingRoom}
            editingTurma={editingTurma}
            prefillRoomId={prefillRoomId}
            existingRooms={rooms}
            existingTurmas={turmas}
          />
        )}
      </Suspense>

      <DeleteTurmaConfirmModal
        target={deleteTurmaTarget}
        user={currentUser}
        onClose={() => setDeleteTurmaTarget(null)}
        onDeleted={(info) => {
          refreshFromCache();
          showGlobalSaveToast('success', `${info.classe} (${info.turmaName}) apagada com sucesso.`);
        }}
      />

      {/* Audited Capacity Adjustment Modal (45+ for Director / Subdirector / Admin) */}
      <ModalShell
        isOpen={Boolean(capacityTarget)}
        onClose={() => setCapacityTarget(null)}
        size="sm"
        icon="tune"
        title="Alterar Limite da Turma"
        subtitle={
          capacityTarget
            ? `${capacityTarget.turma.classe} ${capacityTarget.turma.nome} — ${capacityTarget.turma.salaNome} (${capacityTarget.turma.turno})`
            : undefined
        }
        footer={
          <div className="w-full flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setCapacityTarget(null)}
              className="h-10 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] text-xs font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <ActionProgressButton
              type="button"
              onClick={(ev) => void handleSaveCapacity(ev as unknown as React.FormEvent)}
              isLoading={isSavingCapacity}
              label="Guardar limite"
              loadingLabel="A guardar..."
              icon="check"
            />
          </div>
        }
      >
        {capacityTarget && (
          <form onSubmit={handleSaveCapacity} className="space-y-4">
            <div className="rounded-[16px] bg-[#F8F9FA] p-3.5 flex items-center justify-between text-xs">
              <span className="text-[#6E6E73] font-medium">Ocupação actual</span>
              <span className="font-bold text-[#232529] tabular-nums">
                {capacityTarget.activeCount} / {capacityTarget.maxCapacity} alunos
              </span>
            </div>

            <ValidatedField
              label="Novo limite máximo de alunos (padrão 45)"
              htmlFor="cap-new-limit"
              required
              error={capacityError || undefined}
            >
              <input
                id="cap-new-limit"
                type="number"
                min={Math.max(1, capacityTarget.activeCount)}
                max={300}
                value={newCapacityInput}
                onChange={(e) => setNewCapacityInput(e.target.value)}
                className={validatedInputClass(undefined, 'tabular-nums')}
              />
            </ValidatedField>

            <ValidatedField
              label="Justificação curta"
              htmlFor="cap-reason"
              required={Number(newCapacityInput) > DEFAULT_TURMA_CAPACITY}
            >
              <input
                id="cap-reason"
                type="text"
                placeholder="Ex.: Aumento autorizado por procura local"
                value={capacityReason}
                onChange={(e) => setCapacityReason(e.target.value)}
                className={validatedInputClass()}
              />
            </ValidatedField>

            {Array.isArray(capacityTarget.turma.capacidadeHistorico) &&
              capacityTarget.turma.capacidadeHistorico.length > 0 && (
                <div className="pt-2 border-t border-[#E8E8ED] space-y-1.5">
                  <span className="text-[11px] font-semibold text-[#6E6E73]">
                    Histórico de alterações
                  </span>
                  <div className="space-y-1.5 max-h-28 overflow-y-auto">
                    {capacityTarget.turma.capacidadeHistorico.slice(0, 5).map((h, i) => (
                      <div key={i} className="text-[11px] text-[#383B42] bg-[#F8F9FA] rounded-[12px] px-3 py-2">
                        <span className="font-bold tabular-nums">
                          {h.anterior} → {h.novo}
                        </span>{' '}
                        por {h.alteradoPor} ({h.cargo}) — {h.motivo}
                      </div>
                    ))}
                  </div>
                </div>
              )}
          </form>
        )}
      </ModalShell>

      {/* Mobile Actions & Filters Sheet (< 768px) */}
      <NativeBottomSheet
        isOpen={isMobileFilterSheetOpen}
        onClose={() => setIsMobileFilterSheetOpen(false)}
        title="Gestão & Filtros de Salas"
      >
        <div className="space-y-4">
          <label className="flex items-center justify-between min-h-[48px] px-3.5 rounded-[12px] bg-[#F3F5F8] cursor-pointer">
            <span className="text-[14px] font-medium text-[#1F1F1F]">Mostrar apenas salas por confirmar</span>
            <input
              type="checkbox"
              checked={pendingOnly}
              onChange={(e) => setPendingOnly(e.target.checked)}
              className="w-5 h-5 accent-[#E05A4F]"
            />
          </label>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                setIsMobileFilterSheetOpen(false);
                void syncAndReconcile(true);
              }}
              disabled={isSyncing}
              className="w-full min-h-[48px] px-4 rounded-[12px] bg-[#F3F5F8] text-[#1F1F1F] text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <SigreIcon name="sync" size={18} className={isSyncing ? 'animate-spin' : ''} />
              <span>Sincronizar Salas e Turmas</span>
            </button>

            {canManage && (
              <button
                type="button"
                onClick={() => {
                  setIsMobileFilterSheetOpen(false);
                  openCreateRoom();
                }}
                className="w-full min-h-[48px] px-4 rounded-[12px] bg-[#FFFFFF] border border-[#E1E3E8] text-[#1F1F1F] text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <SigreIcon name="meeting_room" size={18} />
                <span>Criar Nova Sala Física</span>
              </button>
            )}
          </div>
        </div>
      </NativeBottomSheet>
    </div>
  );
});
