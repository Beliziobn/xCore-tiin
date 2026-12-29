import React, { useEffect, useMemo, useState } from 'react';
import { STANDARD_TURMAS } from '../../data/classesConfig';
import { STUDENT_MODALITIES_CATALOG } from '../../utils/studentStorage';
import { ModalShell, ActionProgressButton, StatusPill } from '../ui/SigrePrimitives';
import { SigreIcon } from '../ui/SigreIcon';
import {
  ValidatedField,
  validatedInputClass,
  validatedSelectClass,
} from '../ui/ValidatedField';
import {
  showGlobalSaveSpinner,
  hideGlobalSaveSpinner,
  showGlobalSaveToast,
} from '../ui/SaveFeedbackProvider';
import {
  DEFAULT_ANO_LECTIVO,
  DEFAULT_TURMA_CAPACITY,
  buildDeterministicRoomId,
  buildDeterministicTurmaId,
  canManageSchoolStructureAndPautas,
  confirmOrRenameRoomConfirmed,
  findDuplicateRealTurma,
  getCachedRealRooms,
  getCachedRealTurmas,
  getNextLogicalTurmaDesignacao,
  getSharedRoomNotice,
  inferModalidadeFromClasse,
  normalizeClassForDisplay,
  normalizeDesignacao,
  saveRealRoomConfirmed,
  saveRealTurmaConfirmed,
  updateTurmaCapacityConfirmed,
  type RealSchoolRoom,
  type RealSchoolTurma,
  type RealTurno,
  type TurmaConflictResult,
} from '../../services/schoolStructureService';
import type { StudentModalidadeKey, UserAccount } from '../../types';
import {
  EducationLevelPicker,
  type SingleLevelSelection,
} from '../ui/EducationLevelPicker';
import {
  II_CICLO_COURSES,
  getDisciplinasFor5And6ByRegime,
  isFifthOrSixthClass,
  mapEducationLevelToModalidadeKey,
  normalizeLegacyEducationLevel,
  normalizeRegimePedagogico,
  type EducationLevelId,
  type RegimePedagogico,
} from '../../data/educationStructure';

const ROOM_TYPES: RealSchoolRoom['tipo'][] = [
  'Regular',
  'Laboratório',
  'Recursos Multifuncionais (AEE)',
  'Biblioteca',
  'Informática',
  'Multiusos',
];

const TURNOS: RealTurno[] = ['Manhã', 'Tarde', 'Noite'];

function isSegundoCicloKey(modKey: StudentModalidadeKey): boolean {
  return (
    modKey === 'ciclo2_geral' ||
    modKey === 'ciclo2_especial' ||
    modKey === 'ciclo2_tecnico' ||
    modKey === 'ciclo2_formacao_professores'
  );
}

function getClassesForModalidade(modKey: StudentModalidadeKey): string[] {
  const cfg = STUDENT_MODALITIES_CATALOG.find((m) => m.key === modKey);
  if (!cfg) return ['1.ª Classe', '2.ª Classe', '3.ª Classe', '4.ª Classe', '5.ª Classe', '6.ª Classe'];
  const base = cfg.etapasOuClasses.filter((e) => !/total|consolidado/i.test(e));
  if (modKey === 'pre_escolar' || modKey === 'iniciacao' || modKey === 'especial_pre_escolar') {
    return base.includes('Iniciação') ? base : ['Iniciação', ...base];
  }
  if (modKey === 'praeer') {
    return ['Etapa 1', 'Etapa 2', 'Etapa 3', 'Módulo 1', 'Módulo 2', 'Módulo 3'];
  }
  if (modKey === 'primario_adultos') {
    return ['Módulo 1', 'Módulo 2', 'Módulo 3'];
  }
  if (
    modKey === 'ciclo1_geral' ||
    modKey === 'ciclo1_especial' ||
    modKey === 'ciclo1_tecnico' ||
    modKey === 'ciclo1_adultos_eja'
  ) {
    const extra = ['7.ª Classe', '8.ª Classe', '9.ª Classe', '1.º Ano EJA', '2.º Ano EJA'];
    return Array.from(new Set([...extra, ...base]));
  }
  if (isSegundoCicloKey(modKey)) {
    return ['10.ª Classe', '11.ª Classe', '12.ª Classe', '13.ª Classe'];
  }
  return base.length > 0 ? base : ['1.ª Classe'];
}

export interface RoomRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (payload: any) => void;
  schoolName?: string;
  schoolId?: string;
  directorName?: string;
  currentUser?: UserAccount | null;
  initialMode?: 'room_and_turma' | 'turma_only' | 'room_only';
  editingTurma?: RealSchoolTurma | null;
  editingRoom?: RealSchoolRoom | null;
  prefillRoomId?: string;
  prefillModalidade?: StudentModalidadeKey;
  prefillClasse?: string;
  prefillCurso?: string;
  existingRooms?: RealSchoolRoom[];
  existingTurmas?: RealSchoolTurma[];
}

export const RoomRegistrationModal: React.FC<RoomRegistrationModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  schoolName = '',
  schoolId = '',
  directorName = '',
  currentUser = null,
  initialMode = 'room_and_turma',
  editingTurma = null,
  editingRoom = null,
  prefillRoomId = '',
  prefillModalidade,
  prefillClasse,
  prefillCurso,
  existingRooms,
  existingTurmas,
}) => {
  const canManage = canManageSchoolStructureAndPautas(currentUser);

  const [activeMode, setActiveMode] = useState<'room_and_turma' | 'turma_only' | 'room_only'>(
    initialMode
  );
  const [activeEditingTurma, setActiveEditingTurma] = useState<RealSchoolTurma | null>(editingTurma);
  const [activeEditingRoom, setActiveEditingRoom] = useState<RealSchoolRoom | null>(editingRoom);

  const roomsPool = useMemo(
    () => existingRooms ?? getCachedRealRooms(schoolId, schoolName),
    [existingRooms, schoolId, schoolName, isOpen]
  );
  const turmasPool = useMemo(
    () => existingTurmas ?? getCachedRealTurmas(schoolId, schoolName, DEFAULT_ANO_LECTIVO),
    [existingTurmas, schoolId, schoolName, isOpen]
  );

  // Room fields
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');
  const [newRoomNumber, setNewRoomNumber] = useState<string>('Sala 1');
  const [newRoomLabel, setNewRoomLabel] = useState<string>('');
  const [roomType, setRoomType] = useState<RealSchoolRoom['tipo']>('Regular');

  // Turma fields (8 níveis de ensino com revelação progressiva)
  const [nivelSelection, setNivelSelection] = useState<SingleLevelSelection | null>(null);
  const [modalidade, setModalidade] = useState<StudentModalidadeKey>('primario_regular');
  const [classe, setClasse] = useState<string>('');
  const [curso, setCurso] = useState<string>('');
  const [regimePedagogico, setRegimePedagogico] = useState<RegimePedagogico>('REGIME_REGULAR');
  const [designacao, setDesignacao] = useState<string>('A');
  const [turno, setTurno] = useState<RealTurno>('Manhã');
  const [horarioOpcional, setHorarioOpcional] = useState<string>('');
  const [capacidade, setCapacidade] = useState<string>(String(DEFAULT_TURMA_CAPACITY));
  const [capacidadeMotivo, setCapacidadeMotivo] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [explicitConflict, setExplicitConflict] = useState<TurmaConflictResult | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSubmitError(null);
    setExplicitConflict(null);
    setActiveEditingTurma(editingTurma || null);
    setActiveEditingRoom(editingRoom || null);

    if (editingRoom) {
      setActiveMode('room_only');
      setSelectedRoomId(editingRoom.id);
      setNewRoomNumber(editingRoom.salaPendenteConfirmacao ? '' : editingRoom.numero || editingRoom.nome);
      setNewRoomLabel(editingRoom.salaPendenteConfirmacao ? '' : editingRoom.nome);
      setRoomType(editingRoom.tipo || 'Regular');
      return;
    }

    if (editingTurma) {
      setActiveMode('turma_only');
      const turmMod = editingTurma.modalidade || inferModalidadeFromClasse(editingTurma.classe);
      const normEdu = normalizeLegacyEducationLevel({
        levelId: editingTurma.nivelEnsino,
        modalidade: turmMod,
        classe: editingTurma.classe,
        optionId: editingTurma.opcaoNivel || editingTurma.curso || editingTurma.classe,
        curso: editingTurma.curso,
      });
      setNivelSelection({
        levelId: normEdu.levelId,
        optionId: normEdu.optionId,
        classe: normEdu.classe,
        curso: normEdu.curso,
      });
      setModalidade(turmMod);
      setClasse(normEdu.classe);
      setCurso(normEdu.curso);
      setRegimePedagogico(
        normalizeRegimePedagogico(
          editingTurma.regimePedagogico ||
            editingTurma.regime_pedagogico ||
            (editingTurma.nivelEnsino === 'primario_monodocencia_assistida'
              ? 'MONODOCENCIA_ASSISTIDA'
              : undefined),
          'REGIME_REGULAR'
        )
      );
      setDesignacao(normalizeDesignacao(editingTurma.designacao));
      setTurno(editingTurma.turno || 'Manhã');
      setHorarioOpcional(editingTurma.horarioOpcional || '');
      setCapacidade(String(editingTurma.capacidadeMaxima || DEFAULT_TURMA_CAPACITY));
      setCapacidadeMotivo(editingTurma.capacidadeMotivo || '');
      const matchingRoom = roomsPool.find((r) => r.id === editingTurma.salaId);
      if (matchingRoom && !matchingRoom.salaPendenteConfirmacao) {
        setSelectedRoomId(matchingRoom.id);
        setNewRoomNumber(matchingRoom.numero || matchingRoom.nome);
        setNewRoomLabel(matchingRoom.nome);
      } else {
        setSelectedRoomId('__new__');
        setNewRoomNumber('');
        setNewRoomLabel('');
      }
      return;
    }

    setActiveMode(initialMode);
    if (prefillClasse || prefillModalidade || prefillCurso) {
      const normEdu = normalizeLegacyEducationLevel({
        modalidade: prefillModalidade,
        classe: prefillClasse,
        curso: prefillCurso,
      });
      setNivelSelection({
        levelId: normEdu.levelId,
        optionId: normEdu.optionId,
        classe: normEdu.classe,
        curso: normEdu.curso,
      });
      setModalidade(prefillModalidade || normEdu.modalidadeKey);
      setClasse(normEdu.classe);
      setCurso(normEdu.curso);
      setRegimePedagogico(
        normEdu.levelId === 'primario_monodocencia_assistida'
          ? 'MONODOCENCIA_ASSISTIDA'
          : 'REGIME_REGULAR'
      );
      const nextLogical = getNextLogicalTurmaDesignacao({
        schoolId,
        schoolName,
        anoLectivo: DEFAULT_ANO_LECTIVO,
        modalidade: prefillModalidade || normEdu.modalidadeKey,
        classe: normEdu.classe,
        curso: normEdu.curso,
        turmasPool,
      });
      setDesignacao(nextLogical.nextDesignacao);
    } else {
      // Estado inicial fechado: nenhuma opção pré-aberta até o utilizador clicar num nível
      setNivelSelection(null);
      setModalidade('primario_regular');
      setClasse('');
      setCurso('');
      setRegimePedagogico('REGIME_REGULAR');
      setDesignacao('A');
    }
    setTurno('Manhã');
    setHorarioOpcional('');
    setCapacidade(String(DEFAULT_TURMA_CAPACITY));
    setCapacidadeMotivo('');

    const confirmedRooms = roomsPool.filter((r) => !r.salaPendenteConfirmacao);
    if (prefillRoomId && roomsPool.some((r) => r.id === prefillRoomId)) {
      setSelectedRoomId(prefillRoomId);
      const rm = roomsPool.find((r) => r.id === prefillRoomId);
      setNewRoomNumber(rm?.numero || '');
      setNewRoomLabel(rm?.nome || '');
      setRoomType(rm?.tipo || 'Regular');
    } else if (initialMode === 'room_only') {
      setSelectedRoomId('__new__');
      const nextIdx = confirmedRooms.length + 1;
      setNewRoomNumber(`Sala ${nextIdx}`);
      setNewRoomLabel('');
      setRoomType('Regular');
    } else if (confirmedRooms.length > 0) {
      setSelectedRoomId(confirmedRooms[0].id);
      setNewRoomNumber(`Sala ${confirmedRooms.length + 1}`);
      setNewRoomLabel('');
      setRoomType('Regular');
    } else {
      setSelectedRoomId('__new__');
      setNewRoomNumber('Sala 1');
      setNewRoomLabel('');
      setRoomType('Regular');
    }
  }, [
    isOpen,
    editingTurma,
    editingRoom,
    initialMode,
    prefillRoomId,
    prefillModalidade,
    prefillClasse,
    prefillCurso,
    roomsPool,
  ]);

  const classOptions = useMemo(() => {
    const base = getClassesForModalidade(modalidade);
    if (classe && !base.includes(classe)) return [classe, ...base];
    return base;
  }, [modalidade, classe]);

  const isSegundoCiclo =
    isSegundoCicloKey(modalidade) || /10|11|12|13/.test(classe);
  const is5Or6Class = isFifthOrSixthClass(classe);
  const previewDisciplinas = useMemo(
    () => (is5Or6Class ? getDisciplinasFor5And6ByRegime(regimePedagogico) : []),
    [is5Or6Class, regimePedagogico]
  );

  // Live duplicate turma detection (NEVER blocks shared room!)
  const liveConflict = useMemo<TurmaConflictResult>(() => {
    if (activeMode === 'room_only') return { hasConflict: false };
    if (!schoolName) return { hasConflict: false };
    return findDuplicateRealTurma({
      schoolId,
      schoolName,
      anoLectivo: DEFAULT_ANO_LECTIVO,
      modalidade,
      classe,
      curso: isSegundoCiclo ? curso : '',
      designacao,
      turno,
      regimePedagogico: is5Or6Class ? regimePedagogico : undefined,
      nivelEnsino: is5Or6Class
        ? regimePedagogico === 'MONODOCENCIA_ASSISTIDA'
          ? 'primario_monodocencia_assistida'
          : 'primario_regular'
        : nivelSelection?.levelId,
      excludeTurmaId: activeEditingTurma?.id,
      turmasPool,
      roomsPool,
    });
  }, [
    activeMode,
    schoolId,
    schoolName,
    modalidade,
    classe,
    curso,
    isSegundoCiclo,
    is5Or6Class,
    regimePedagogico,
    nivelSelection?.levelId,
    designacao,
    turno,
    activeEditingTurma?.id,
    turmasPool,
    roomsPool,
  ]);

  const activeConflict = liveConflict.hasConflict ? liveConflict : explicitConflict;

  // Non-blocking shared-room info notice (same room, same shift ALLOWED!)
  const sharedRoomNotice = useMemo(() => {
    if (activeMode === 'room_only') return null;
    if (!selectedRoomId || selectedRoomId === '__new__') return null;
    return getSharedRoomNotice({
      salaId: selectedRoomId,
      turno,
      excludeTurmaId: activeEditingTurma?.id,
      schoolId,
      schoolName,
      turmasPool,
      roomsPool,
    });
  }, [activeMode, selectedRoomId, turno, activeEditingTurma?.id, schoolId, schoolName, turmasPool, roomsPool]);

  const handleOpenConflictingTurma = () => {
    const existing = activeConflict?.existingTurma;
    if (!existing) return;
    setActiveEditingTurma(existing);
    setActiveMode('turma_only');
    setModalidade(existing.modalidade || inferModalidadeFromClasse(existing.classe));
    setClasse(normalizeClassForDisplay(existing.classe));
    setCurso(existing.curso || '');
    setRegimePedagogico(
      normalizeRegimePedagogico(
        existing.regimePedagogico ||
          existing.regime_pedagogico ||
          (existing.nivelEnsino === 'primario_monodocencia_assistida'
            ? 'MONODOCENCIA_ASSISTIDA'
            : undefined),
        'REGIME_REGULAR'
      )
    );
    setDesignacao(normalizeDesignacao(existing.designacao));
    setTurno(existing.turno || 'Manhã');
    setHorarioOpcional(existing.horarioOpcional || '');
    setCapacidade(String(existing.capacidadeMaxima || DEFAULT_TURMA_CAPACITY));
    setCapacidadeMotivo(existing.capacidadeMotivo || '');
    const room = roomsPool.find((r) => r.id === existing.salaId);
    if (room && !room.salaPendenteConfirmacao) {
      setSelectedRoomId(room.id);
    } else {
      setSelectedRoomId('__new__');
      setNewRoomNumber('');
      setNewRoomLabel('');
    }
    setExplicitConflict(null);
    setSubmitError(null);
  };

  const capNum = Math.round(Number(capacidade) || DEFAULT_TURMA_CAPACITY);
  const needsCapacityReason = activeMode !== 'room_only' && capNum > DEFAULT_TURMA_CAPACITY;

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSubmitError(null);

    if (!canManage) {
      setSubmitError('Apenas o Director, Subdirector ou Administração podem gerir salas e turmas.');
      return;
    }

    if (activeMode === 'room_only') {
      const cleanNum = newRoomNumber.trim();
      if (!cleanNum) {
        setSubmitError('Informe o número ou designação da sala (ex.: Sala 2).');
        return;
      }

      setIsSubmitting(true);
      showGlobalSaveSpinner('A guardar sala...');
      try {
        if (activeEditingRoom) {
          const res = await confirmOrRenameRoomConfirmed({
            roomId: activeEditingRoom.id,
            newRoomNumber: cleanNum,
            newRoomName: newRoomLabel.trim() || undefined,
            tipo: roomType,
            user: currentUser,
          });
          if (!res.ok || !res.data) {
            setSubmitError(res.error || 'Não foi possível actualizar a sala.');
            showGlobalSaveToast('error', res.error || 'Erro ao guardar sala.');
            return;
          }
          showGlobalSaveToast('success', `${res.data.nome} confirmada com sucesso.`);
          onSuccess({ room: res.data, id: res.data.id, name: res.data.nome, roomNumber: res.data.numero });
          onClose();
          return;
        }

        const formattedNum = /^sala\s+/i.test(cleanNum) ? cleanNum : `Sala ${cleanNum}`;
        const formattedName = newRoomLabel.trim() || formattedNum;
        const roomId = buildDeterministicRoomId(
          schoolId,
          schoolName,
          DEFAULT_ANO_LECTIVO,
          formattedNum
        );
        const res = await saveRealRoomConfirmed({
          id: roomId,
          schoolId,
          schoolName,
          anoLectivo: DEFAULT_ANO_LECTIVO,
          numero: formattedNum,
          nome: formattedName,
          tipo: roomType,
          salaPendenteConfirmacao: false,
          estado: 'activa',
        });
        if (!res.ok || !res.data) {
          setSubmitError(res.error || 'Não foi possível guardar a sala no servidor.');
          showGlobalSaveToast('error', res.error || 'Erro ao guardar sala.');
          return;
        }
        showGlobalSaveToast('success', `${res.data.nome} registada com sucesso.`);
        onSuccess({ room: res.data, id: res.data.id, name: res.data.nome, roomNumber: res.data.numero });
        onClose();
      } finally {
        setIsSubmitting(false);
        hideGlobalSaveSpinner();
      }
      return;
    }

    // Mode: creating or editing a real Turma (with existing or new physical room)
    if (!nivelSelection || !classe.trim()) {
      setSubmitError('Seleccione o nível de ensino e a respectiva classe, módulo, etapa ou curso.');
      return;
    }

    if (activeConflict?.hasConflict) {
      setExplicitConflict(activeConflict);
      return;
    }

    if (!Number.isFinite(capNum) || capNum < 1 || capNum > 300) {
      setSubmitError('Informe uma lotação válida entre 1 e 300 alunos.');
      return;
    }

    if (capNum > DEFAULT_TURMA_CAPACITY && capacidadeMotivo.trim().length < 4) {
      setSubmitError('Indique uma justificação curta para definir um limite acima de 45 alunos.');
      return;
    }

    const creatingNewRoom = selectedRoomId === '__new__' || !selectedRoomId;
    if (creatingNewRoom && !newRoomNumber.trim()) {
      setSubmitError('Indique ou seleccione a sala física onde funciona esta turma.');
      return;
    }

    setIsSubmitting(true);
    showGlobalSaveSpinner(activeEditingTurma ? 'A actualizar turma...' : 'A registar turma...');
    try {
      let resolvedRoom: RealSchoolRoom | undefined = roomsPool.find((r) => r.id === selectedRoomId);

      if (creatingNewRoom || !resolvedRoom) {
        const cleanNum = newRoomNumber.trim();
        const formattedNum = /^sala\s+/i.test(cleanNum) ? cleanNum : `Sala ${cleanNum}`;
        const formattedName = newRoomLabel.trim() || formattedNum;
        const roomId = buildDeterministicRoomId(
          schoolId,
          schoolName,
          DEFAULT_ANO_LECTIVO,
          formattedNum
        );
        const roomRes = await saveRealRoomConfirmed({
          id: roomId,
          schoolId,
          schoolName,
          anoLectivo: DEFAULT_ANO_LECTIVO,
          numero: formattedNum,
          nome: formattedName,
          tipo: roomType,
          salaPendenteConfirmacao: false,
          estado: 'activa',
        });
        if (!roomRes.ok || !roomRes.data) {
          setSubmitError(roomRes.error || 'Erro ao gravar a sala física.');
          showGlobalSaveToast('error', roomRes.error || 'Erro ao gravar sala.');
          return;
        }
        resolvedRoom = roomRes.data;
      }

      const normDesig = normalizeDesignacao(designacao);
      const normCls = normalizeClassForDisplay(classe);
      const resolvedCurso = isSegundoCiclo ? curso : '';
      const resolvedNivelEnsino: EducationLevelId | undefined = is5Or6Class
        ? regimePedagogico === 'MONODOCENCIA_ASSISTIDA'
          ? 'primario_monodocencia_assistida'
          : 'primario_regular'
        : (nivelSelection?.levelId as EducationLevelId | undefined);
      const turmaId =
        activeEditingTurma?.id ||
        buildDeterministicTurmaId({
          schoolId,
          schoolName,
          anoLectivo: DEFAULT_ANO_LECTIVO,
          modalidade,
          classe: normCls,
          curso: resolvedCurso,
          designacao: normDesig,
          turno,
          regimePedagogico: is5Or6Class ? regimePedagogico : undefined,
          nivelEnsino: resolvedNivelEnsino,
        });

      const resolvedDisciplinas = is5Or6Class
        ? getDisciplinasFor5And6ByRegime(regimePedagogico)
        : undefined;

      const turmaRes = await saveRealTurmaConfirmed(
        {
          id: turmaId,
          schoolId,
          schoolName,
          anoLectivo: DEFAULT_ANO_LECTIVO,
          salaId: resolvedRoom.id,
          salaNome: resolvedRoom.nome,
          nivelEnsino: resolvedNivelEnsino,
          opcaoNivel: nivelSelection?.optionId,
          ...(is5Or6Class
            ? {
                regimePedagogico,
                regime_pedagogico: regimePedagogico,
                disciplinas: resolvedDisciplinas,
              }
            : {}),
          modalidade,
          classe: normCls,
          curso: resolvedCurso,
          designacao: normDesig,
          turno,
          horarioOpcional: horarioOpcional.trim() || undefined,
          capacidadeMaxima: activeEditingTurma
            ? activeEditingTurma.capacidadeMaxima
            : capNum,
          capacidadeAlteradaPor:
            !activeEditingTurma && capNum > DEFAULT_TURMA_CAPACITY
              ? `${currentUser?.firstName || ''} ${currentUser?.lastName || ''}`.trim() || 'Direcção'
              : activeEditingTurma?.capacidadeAlteradaPor,
          capacidadeMotivo:
            !activeEditingTurma && capNum > DEFAULT_TURMA_CAPACITY
              ? capacidadeMotivo.trim()
              : activeEditingTurma?.capacidadeMotivo,
          capacidadeAlteradaEm:
            !activeEditingTurma && capNum > DEFAULT_TURMA_CAPACITY
              ? new Date().toISOString()
              : activeEditingTurma?.capacidadeAlteradaEm,
          capacidadeHistorico: activeEditingTurma?.capacidadeHistorico || [],
          origemReconciliacao: activeEditingTurma?.origemReconciliacao || false,
          teacherIds: activeEditingTurma?.teacherIds || [],
          teacherNames: activeEditingTurma?.teacherNames || [],
          status: 'Ativa',
          createdAt: activeEditingTurma?.createdAt,
        },
        { allowOverwriteExistingId: Boolean(activeEditingTurma) }
      );

      if (!turmaRes.ok || !turmaRes.data) {
        if (turmaRes.conflict?.hasConflict) {
          setExplicitConflict(turmaRes.conflict);
        } else {
          setSubmitError(turmaRes.error || 'Erro ao gravar turma no Supabase.');
          showGlobalSaveToast('error', turmaRes.error || 'Erro ao gravar turma.');
        }
        return;
      }

      let finalTurma = turmaRes.data;

      // If editing an existing turma and capacity changed, persist audited capacity change
      if (activeEditingTurma && capNum !== activeEditingTurma.capacidadeMaxima) {
        const capRes = await updateTurmaCapacityConfirmed({
          turmaId: finalTurma.id,
          newCapacity: capNum,
          reason: capacidadeMotivo.trim() || 'Ajuste de lotação na edição da turma',
          user: currentUser,
        });
        if (!capRes.ok || !capRes.data) {
          setSubmitError(capRes.error || 'Turma guardada, mas não foi possível actualizar a lotação.');
          return;
        }
        finalTurma = capRes.data;
      }

      showGlobalSaveToast(
        'success',
        activeEditingTurma
          ? `${finalTurma.classe} ${finalTurma.nome} actualizada em ${resolvedRoom.nome}.`
          : `${finalTurma.classe} ${finalTurma.nome} criada em ${resolvedRoom.nome}.`
      );

      onSuccess({
        room: resolvedRoom,
        turma: finalTurma,
        id: finalTurma.id,
        name: resolvedRoom.nome,
        roomNumber: resolvedRoom.numero,
        gradeClass: finalTurma.classe,
        turmaName: finalTurma.nome,
        period: finalTurma.turno,
        capacity: finalTurma.capacidadeMaxima,
        studentCount: finalTurma.capacidadeMaxima,
        type: resolvedRoom.tipo,
      });
      onClose();
    } finally {
      setIsSubmitting(false);
      hideGlobalSaveSpinner();
    }
  };

  const title = activeEditingRoom
    ? activeEditingRoom.salaPendenteConfirmacao
      ? 'Confirmar Sala Física'
      : 'Editar Sala Física'
    : activeEditingTurma
      ? `Editar ${activeEditingTurma.classe} ${activeEditingTurma.nome}`
      : activeMode === 'room_only'
        ? 'Nova Sala Física'
        : 'Nova Turma Real';

  const confirmedRooms = useMemo(
    () => roomsPool.filter((r) => !r.salaPendenteConfirmacao),
    [roomsPool]
  );

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      icon={activeMode === 'room_only' ? 'meeting_room' : 'groups'}
      title={title}
      subtitle={[schoolName, directorName].filter(Boolean).join(' — ') || undefined}
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-3">
          <div className="text-[12px] font-semibold text-[#E05A4F] min-w-0">
            {submitError || (activeConflict?.hasConflict ? 'Turma duplicada detectada' : '')}
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] text-[13px] font-semibold transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <ActionProgressButton
              type="button"
              onClick={() => handleSubmit()}
              isLoading={isSubmitting}
              disabled={Boolean(activeConflict?.hasConflict)}
              label={
                activeEditingRoom?.salaPendenteConfirmacao
                  ? 'Confirmar sala'
                  : activeEditingTurma || activeEditingRoom
                    ? 'Guardar alterações'
                    : activeMode === 'room_only'
                      ? 'Criar sala'
                      : 'Criar turma'
              }
              loadingLabel="A guardar..."
              icon="check"
            />
          </div>
        </div>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {/* Mode switcher when opened fresh from Minhas Salas */}
        {!activeEditingRoom && !activeEditingTurma && initialMode === 'room_and_turma' && (
          <div className="inline-flex items-center p-1 rounded-full bg-[#F3F5F8] gap-1">
            <button
              type="button"
              onClick={() => setActiveMode('room_and_turma')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                activeMode !== 'room_only'
                  ? 'bg-white text-[#232529] shadow-xs'
                  : 'text-[#6E6E73] hover:text-[#232529]'
              }`}
            >
              Turma numa sala
            </button>
            <button
              type="button"
              onClick={() => setActiveMode('room_only')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                activeMode === 'room_only'
                  ? 'bg-white text-[#232529] shadow-xs'
                  : 'text-[#6E6E73] hover:text-[#232529]'
              }`}
            >
              Apenas sala física
            </button>
          </div>
        )}

        {/* Duplicate Turma Conflict Card */}
        {activeConflict?.hasConflict && (
          <div className="rounded-[20px] bg-[#E05A4F]/[0.07] ring-1 ring-[#E05A4F]/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <SigreIcon name="error" size={18} className="text-[#E05A4F] shrink-0 mt-0.5" />
              <div className="text-xs text-[#232529] leading-relaxed font-semibold">
                {activeConflict.message}
              </div>
            </div>
            <button
              type="button"
              onClick={handleOpenConflictingTurma}
              className="shrink-0 h-9 px-4 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold transition-all cursor-pointer"
            >
              Abrir turma
            </button>
          </div>
        )}

        {/* Room-only mode */}
        {activeMode === 'room_only' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <ValidatedField
              label="Número / Nome da Sala"
              htmlFor="rm-only-num"
              required
            >
              <input
                id="rm-only-num"
                type="text"
                placeholder="Ex.: Sala 2"
                value={newRoomNumber}
                onChange={(e) => setNewRoomNumber(e.target.value)}
                className={validatedInputClass()}
              />
            </ValidatedField>

            <ValidatedField label="Tipo de Sala" htmlFor="rm-only-type" isSelect>
              <select
                id="rm-only-type"
                value={roomType}
                onChange={(e) => setRoomType(e.target.value as RealSchoolRoom['tipo'])}
                className={validatedSelectClass()}
              >
                {ROOM_TYPES.map((tp) => (
                  <option key={tp} value={tp}>
                    {tp}
                  </option>
                ))}
              </select>
            </ValidatedField>

            <div className="sm:col-span-2">
              <ValidatedField label="Bloco / Identificação Opcional" htmlFor="rm-only-label">
                <input
                  id="rm-only-label"
                  type="text"
                  placeholder="Ex.: Sala 2 — Bloco A"
                  value={newRoomLabel}
                  onChange={(e) => setNewRoomLabel(e.target.value)}
                  className={validatedInputClass()}
                />
              </ValidatedField>
            </div>
          </div>
        ) : (
          <>
            {/* Room picker (physical room — shared rooms explicitly allowed!) */}
            <div className="rounded-[20px] bg-[#F8F9FA] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#232529]">Sala Física</span>
                {activeEditingTurma && (
                  <StatusPill variant="neutral">
                    Actual: {activeEditingTurma.salaNome}
                  </StatusPill>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ValidatedField label="Seleccionar sala" htmlFor="rm-turma-sala" isSelect required>
                  <select
                    id="rm-turma-sala"
                    value={selectedRoomId}
                    onChange={(e) => setSelectedRoomId(e.target.value)}
                    className={validatedSelectClass()}
                  >
                    {confirmedRooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.nome} ({r.tipo})
                      </option>
                    ))}
                    <option value="__new__">+ Criar nova sala física...</option>
                  </select>
                </ValidatedField>

                <ValidatedField label="Turno" htmlFor="rm-turma-turno" isSelect required>
                  <select
                    id="rm-turma-turno"
                    value={turno}
                    onChange={(e) => setTurno(e.target.value as RealTurno)}
                    className={validatedSelectClass()}
                  >
                    {TURNOS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </ValidatedField>
              </div>

              {(selectedRoomId === '__new__' || !selectedRoomId) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <ValidatedField label="Nome da nova sala" htmlFor="rm-new-sala-num" required>
                    <input
                      id="rm-new-sala-num"
                      type="text"
                      placeholder="Ex.: Sala 2"
                      value={newRoomNumber}
                      onChange={(e) => setNewRoomNumber(e.target.value)}
                      className={validatedInputClass()}
                    />
                  </ValidatedField>
                  <ValidatedField label="Tipo" htmlFor="rm-new-sala-type" isSelect>
                    <select
                      id="rm-new-sala-type"
                      value={roomType}
                      onChange={(e) => setRoomType(e.target.value as RealSchoolRoom['tipo'])}
                      className={validatedSelectClass()}
                    >
                      {ROOM_TYPES.map((tp) => (
                        <option key={tp} value={tp}>
                          {tp}
                        </option>
                      ))}
                    </select>
                  </ValidatedField>
                </div>
              )}

              {/* Non-blocking shared-room informational banner */}
              {sharedRoomNotice && (
                <div className="flex items-center gap-2 rounded-[14px] bg-white px-3 py-2 text-xs text-[#383B42] ring-1 ring-[#E8E8ED]">
                  <SigreIcon name="info" size={16} className="text-[#6E6E73] shrink-0" />
                  <span>{sharedRoomNotice}</span>
                </div>
              )}
            </div>

            {/* Nível de Ensino (8 níveis com revelação progressiva) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[13px] font-semibold text-[#232529]">
                  Nível de Ensino e Classe / Módulo / Etapa / Curso <span className="text-[#E05A4F]">*</span>
                </label>
                {nivelSelection && (
                  <span className="text-[11.5px] font-semibold text-[#E05A4F]">
                    {nivelSelection.levelId === 'secundario_ii_ciclo'
                      ? `${nivelSelection.curso} · ${nivelSelection.classe}`
                      : nivelSelection.optionId}
                  </span>
                )}
              </div>
              <EducationLevelPicker
                mode="single"
                compact
                requireCiclo2Class
                allowClear
                value={nivelSelection}
                onChange={(next) => {
                  setNivelSelection(next);
                  setSubmitError(null);
                  if (!next) {
                    setClasse('');
                    setCurso('');
                    return;
                  }
                  const mappedMod = mapEducationLevelToModalidadeKey(next.levelId);
                  const nextClasse = next.classe || next.optionId;
                  const nextCurso =
                    next.levelId === 'secundario_ii_ciclo'
                      ? next.curso || next.optionId || II_CICLO_COURSES[0]
                      : '';
                  setModalidade(mappedMod);
                  setClasse(nextClasse);
                  setCurso(nextCurso);
                  const nextRegime56 = isFifthOrSixthClass(nextClasse)
                    ? next.levelId === 'primario_monodocencia_assistida'
                      ? 'MONODOCENCIA_ASSISTIDA'
                      : 'REGIME_REGULAR'
                    : undefined;
                  if (nextRegime56) {
                    setRegimePedagogico(nextRegime56);
                  }
                  if (!activeEditingTurma) {
                    const nextLogical = getNextLogicalTurmaDesignacao({
                      schoolId,
                      schoolName,
                      anoLectivo: DEFAULT_ANO_LECTIVO,
                      modalidade: mappedMod,
                      classe: nextClasse,
                      curso: nextCurso,
                      regimePedagogico: nextRegime56,
                      nivelEnsino: next.levelId,
                      turmasPool,
                    });
                    setDesignacao(nextLogical.nextDesignacao);
                  }
                }}
              />
            </div>

            {/* Regime Pedagógico obrigatório para 5.ª e 6.ª Classes */}
            {is5Or6Class && (
              <div className="rounded-[20px] max-md:rounded-[16px] bg-[#F8F9FA] max-md:bg-[#FFFFFF] ring-1 ring-[#E8E8ED] max-md:ring-0 max-md:border max-md:border-[#E1E3E8] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[13px] font-semibold text-[#232529] max-md:text-[#1F1F1F]">
                    Regime Pedagógico ({classe}) <span className="text-[#E05A4F]">*</span>
                  </label>
                  <span className="text-[11px] font-semibold text-[#6E6E73] max-md:text-[#5F6368] tabular-nums">
                    {(Array.isArray(previewDisciplinas) ? previewDisciplinas : []).length} disciplinas oficiais
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRegimePedagogico('REGIME_REGULAR');
                      setNivelSelection((prev) =>
                        prev ? { ...prev, levelId: 'primario_regular' } : prev
                      );
                      if (!activeEditingTurma) {
                        const nextLogical = getNextLogicalTurmaDesignacao({
                          schoolId,
                          schoolName,
                          anoLectivo: DEFAULT_ANO_LECTIVO,
                          modalidade,
                          classe,
                          curso: isSegundoCiclo ? curso : '',
                          regimePedagogico: 'REGIME_REGULAR',
                          nivelEnsino: 'primario_regular',
                          turmasPool,
                        });
                        setDesignacao(nextLogical.nextDesignacao);
                      }
                    }}
                    className={`min-h-[52px] p-3 rounded-[14px] text-left transition-all cursor-pointer border ${
                      regimePedagogico === 'REGIME_REGULAR'
                        ? 'bg-white border-[#E05A4F] max-md:border-[#E05A4F] max-md:bg-[#FDECEB]/40 ring-2 ring-[#E05A4F]/15 text-[#232529]'
                        : 'bg-[#F3F5F8] max-md:bg-[#FFFFFF] border-transparent max-md:border-[#C4C7C5] text-[#383B42] hover:bg-white hover:border-[#E8E8ED]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs max-md:text-[13.5px] font-bold">Regime Regular</span>
                      <span
                        className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                          regimePedagogico === 'REGIME_REGULAR'
                            ? 'border-[#E05A4F]'
                            : 'border-[#C7C7CC]'
                        }`}
                      >
                        {regimePedagogico === 'REGIME_REGULAR' && (
                          <span className="w-2 h-2 rounded-full bg-[#E05A4F]" />
                        )}
                      </span>
                    </div>
                    <p className="text-[11px] max-md:text-[12px] text-[#6E6E73] mt-0.5">
                      9 disciplinas (Ensino Primário Regular)
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setRegimePedagogico('MONODOCENCIA_ASSISTIDA');
                      setNivelSelection((prev) =>
                        prev ? { ...prev, levelId: 'primario_monodocencia_assistida' } : prev
                      );
                      if (!activeEditingTurma) {
                        const nextLogical = getNextLogicalTurmaDesignacao({
                          schoolId,
                          schoolName,
                          anoLectivo: DEFAULT_ANO_LECTIVO,
                          modalidade,
                          classe,
                          curso: isSegundoCiclo ? curso : '',
                          regimePedagogico: 'MONODOCENCIA_ASSISTIDA',
                          nivelEnsino: 'primario_monodocencia_assistida',
                          turmasPool,
                        });
                        setDesignacao(nextLogical.nextDesignacao);
                      }
                    }}
                    className={`min-h-[52px] p-3 rounded-[14px] text-left transition-all cursor-pointer border ${
                      regimePedagogico === 'MONODOCENCIA_ASSISTIDA'
                        ? 'bg-white border-[#E05A4F] max-md:border-[#E05A4F] max-md:bg-[#FDECEB]/40 ring-2 ring-[#E05A4F]/15 text-[#232529]'
                        : 'bg-[#F3F5F8] max-md:bg-[#FFFFFF] border-transparent max-md:border-[#C4C7C5] text-[#383B42] hover:bg-white hover:border-[#E8E8ED]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs max-md:text-[13.5px] font-bold">Monodocência Assistida / Co-adjuvada</span>
                      <span
                        className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                          regimePedagogico === 'MONODOCENCIA_ASSISTIDA'
                            ? 'border-[#E05A4F]'
                            : 'border-[#C7C7CC]'
                        }`}
                      >
                        {regimePedagogico === 'MONODOCENCIA_ASSISTIDA' && (
                          <span className="w-2 h-2 rounded-full bg-[#E05A4F]" />
                        )}
                      </span>
                    </div>
                    <p className="text-[11px] max-md:text-[12px] text-[#6E6E73] mt-0.5">
                      7 disciplinas (com Língua Francesa e Língua de Angola)
                    </p>
                  </button>
                </div>

                {Boolean(editingTurma) && (
                  <p className="text-[11px] text-[#6E6E73]">
                    Ao mudar o regime desta turma, as notas já lançadas são preservadas na base de dados.
                  </p>
                )}

                <div className="pt-1">
                  <span className="block text-[11px] font-semibold text-[#6E6E73] mb-1.5">
                    Disciplinas que serão carregadas automaticamente:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {(Array.isArray(previewDisciplinas) ? previewDisciplinas : []).map((disc, idx) => (
                      <span
                        key={disc}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white max-md:bg-[#FDECEB]/60 ring-1 ring-[#E8E8ED] max-md:ring-0 max-md:border max-md:border-[#E05A4F]/25 text-[11px] font-medium text-[#232529] max-md:text-[#C94237]"
                      >
                        <span className="text-[#6E6E73] max-md:text-[#C94237]/70 tabular-nums">{idx + 1}.</span>
                        {disc}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Turma identity */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

              <ValidatedField label="Designação da Turma" htmlFor="rm-turma-desig" isSelect required>
                <select
                  id="rm-turma-desig"
                  value={designacao}
                  onChange={(e) => setDesignacao(e.target.value)}
                  className={validatedSelectClass()}
                >
                  {STANDARD_TURMAS.map((t) => {
                    const letter = normalizeDesignacao(t);
                    return (
                      <option key={letter} value={letter}>
                        Turma {letter}
                      </option>
                    );
                  })}
                </select>
              </ValidatedField>

              <ValidatedField
                label="Limite de Alunos (padrão 45)"
                htmlFor="rm-turma-cap"
                required
              >
                <input
                  id="rm-turma-cap"
                  type="number"
                  min={1}
                  max={canManage ? 300 : DEFAULT_TURMA_CAPACITY}
                  value={capacidade}
                  onChange={(e) => setCapacidade(e.target.value)}
                  className={validatedInputClass(undefined, 'tabular-nums')}
                />
              </ValidatedField>

              <div className="sm:col-span-2">
                <ValidatedField label="Horário (opcional)" htmlFor="rm-turma-hor">
                  <input
                    id="rm-turma-hor"
                    type="text"
                    placeholder="Ex.: 07h30 – 12h00"
                    value={horarioOpcional}
                    onChange={(e) => setHorarioOpcional(e.target.value)}
                    className={validatedInputClass()}
                  />
                </ValidatedField>
              </div>
            </div>

            {needsCapacityReason && (
              <div className="rounded-[20px] bg-[#F8F9FA] p-4 ring-1 ring-[#E8E8ED]">
                <ValidatedField
                  label="Justificação para limite acima de 45 alunos"
                  htmlFor="rm-turma-cap-reason"
                  required
                >
                  <input
                    id="rm-turma-cap-reason"
                    type="text"
                    placeholder="Ex.: Sobrelotação temporária por obras no bloco B"
                    value={capacidadeMotivo}
                    onChange={(e) => setCapacidadeMotivo(e.target.value)}
                    className={validatedInputClass()}
                  />
                </ValidatedField>
              </div>
            )}
          </>
        )}
      </form>
    </ModalShell>
  );
};
