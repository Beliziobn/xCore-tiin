import React, { useState, useId, useRef, useEffect, useMemo } from 'react';
import { SigreIcon } from '../ui/SigreIcon';
import { ModalShell, ActionProgressButton } from '../ui/SigrePrimitives';
import { SigreDatePicker } from '../ui/SigreDatePicker';
import { SmoothCollapse } from '../ui/SmoothCollapse';
import { SigreLocationSelect } from '../ui/SigreLocationSelect';
import { SigreCheckbox } from '../ui/SigreCheckbox';
import { SigreAutoTextarea } from '../ui/SigreAutoTextarea';
import { showGlobalSaveSpinner, hideGlobalSaveSpinner, showGlobalSaveToast } from '../ui/SaveFeedbackProvider';
import {
  getMunicipalityOptionsForProvince,
  getBairroOptionsForMunicipality,
  normalizeGeoText,
  normalizeProvinceName,
  normalizeMunicipioName,
} from '../../data/angolaLocations';
import {
  ValidatedField,
  validatedInputClass,
  validatedSelectClass,
  formatAngolaPhoneDisplay,
  useFormValidation,
  focusFieldByKey,
} from '../ui/ValidatedField';
import {
  compressImageFileToDataUrl,
  MAX_INLINE_IMAGE_BYTES,
} from '../../utils/imageCompressor';
import type {
  StudentDocumentType,
  StudentRegistrationData,
  StudentModalidadeKey,
  StudentNaturezaEscola,
  StudentTipoDeficiencia,
  AdminSchool,
  UserAccount,
} from '../../types';
import {
  STUDENT_MODALITIES_CATALOG,
  DISABILITY_TYPES_OPTIONS,
  calculateStudentAgeAndFaixa,
  saveStudent,
  getRegisteredSchoolsFromStorage,
  getSuggestedModalityForSchool,
  checkDuplicateStudentByIdentification,
  normalizeStudentIdentificationNumber,
  type DuplicateStudentIdentificationConflict,
} from '../../utils/studentStorage';
import {
  incrementTurmaOccupancy,
} from '../../data/classesConfig';
import { syncSchoolsFromServer } from '../../utils/schoolStorage';
import { resolveCanonicalSchool, isPlaceholderSchoolName } from '../../utils/schoolMatcher';
import { BoletimMatriculaModal } from './BoletimMatriculaModal';
import { RoomRegistrationModal } from './RoomRegistrationModal';
import {
  DEFAULT_ANO_LECTIVO,
  DEFAULT_TURMA_CAPACITY,
  canManageSchoolStructureAndPautas,
  enrollStudentWithCapacityGuard,
  fetchRealRoomsAndTurmas,
  getCachedRealRooms,
  getCachedRealTurmas,
  getRealTurmasWithOccupancy,
  normalizeDesignacao,
  updateTurmaCapacityConfirmed,
  type RealSchoolRoom,
  type RealSchoolTurma,
  type RealTurmaWithOccupancy,
} from '../../services/schoolStructureService';
import {
  validateAngolaBI,
  validateAngolaPhone,
  validateFullName,
  validateBirthDate,
} from '../../utils/formConstraints';
import { AuditLogger } from '../../services/auditLogger';
import { SearchIndexer } from '../../utils/searchIndexer';
import { DualValidationService } from '../../services/dualValidationService';
import { RollbackManager } from '../../services/rollbackManager';

const STUDENT_DRAFT_STORAGE_KEY = 'ge_matricula_rascunho_v1';

const INPUT_CLASS =
  'w-full h-11 px-3.5 rounded-[14px] bg-[#F2F2F7] border-0 text-[14px] text-[#232529] placeholder:text-[#6E6E73]/70 focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#232529]/[0.06] transition';

const SELECT_CLASS = `${INPUT_CLASS} no-soft-select appearance-none pr-10 cursor-pointer`;

const LABEL_CLASS = 'block text-[13px] font-medium text-[#383B42] mb-1.5';

const CICLO2_COURSES = [
  'Ciências Físicas e Biológicas',
  'Ciências Económicas e Jurídicas',
  'Ciências Humanas',
] as const;

const isCiclo2Modality = (key?: StudentModalidadeKey | null): boolean =>
  Boolean(key && key.startsWith('ciclo2_'));

const normalizeSchoolDisplay = (name: string): string =>
  (name || '').replace(/\bN[º°]\s*/g, 'N.º ');

const getDynamicEtapasForModality = (
  modalityKey: StudentModalidadeKey,
  baseOptions: string[]
): string[] => {
  if (modalityKey === 'praeer') {
    return ['Etapa 1', 'Etapa 2', 'Etapa 3', 'Módulo 1', 'Módulo 2', 'Módulo 3'];
  }
  if (modalityKey === 'ciclo1_adultos_eja') {
    return ['1.º ano do EJA', '2.º ano do EJA'];
  }
  if (modalityKey === 'ciclo1_geral' || modalityKey === 'ciclo1_tecnico' || modalityKey === 'ciclo1_especial') {
    return Array.from(new Set([...baseOptions, '1.º ano do EJA', '2.º ano do EJA']));
  }
  return baseOptions;
};

const getNonSpecialDefaultModality = (school?: AdminSchool | null): StudentModalidadeKey => {
  const suggested = getSuggestedModalityForSchool(school);
  const cfg = STUDENT_MODALITIES_CATALOG.find((m) => m.key === suggested);
  if (cfg?.isSpecialEducation) return 'primario_regular';
  return suggested || 'primario_regular';
};

interface StudentRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (studentData: StudentRegistrationData) => void | Promise<void>;
  initialData?: StudentRegistrationData | null;
  defaultGradeClass?: string;
  defaultTurma?: string;
  defaultRoom?: string;
  defaultPeriod?: string;
  schoolName?: string;
  schoolId?: string;
  schools?: AdminSchool[];
  lockSchool?: boolean;
  currentUser?: UserAccount | null;
}

const SelectWrap: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="relative">
    {children}
    <SigreIcon
      name="expand_more"
      size={18}
      hoverEffect="none"
      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6E73]"
    />
  </div>
);

export const StudentRegistrationModal: React.FC<StudentRegistrationModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialData,
  defaultGradeClass = '',
  defaultTurma = 'Turma A',
  defaultRoom = 'Sala 03',
  defaultPeriod = 'Manhã',
  schoolName = '',
  schoolId,
  schools: propSchools,
  lockSchool = false,
  currentUser = null,
}) => {
  const photoInputId = useId();
  const docInputId = useId();
  const formId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);

  const [schoolRefreshTick, setSchoolRefreshTick] = useState(0);
  useEffect(() => {
    if (isOpen) {
      syncSchoolsFromServer()
        .then(() => setSchoolRefreshTick((t) => t + 1))
        .catch(() => {});
    }
    const handleSync = () => setSchoolRefreshTick((t) => t + 1);
    window.addEventListener('sigre-data-synced', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('sigre-data-synced', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, [isOpen]);

  const normSchoolText = (str?: string) =>
    (str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');

  const registeredSchools = useMemo(() => {
    const fromStorage = getRegisteredSchoolsFromStorage();
    const combined = [...(propSchools || []), ...fromStorage];
    const list: AdminSchool[] = [];
    combined.forEach((sc) => {
      if (!sc || !sc.name) return;
      const n = normSchoolText(sc.name);
      if (!n || n.includes('modelo central') || n.includes('ciencia da educacao') || n.includes('socienciadaeduca')) return;
      const sId = String(sc.id || '').trim().toLowerCase();
      const idx = list.findIndex(
        (ex) => (sId && ex.id && String(ex.id).trim().toLowerCase() === sId) || normSchoolText(ex.name) === n
      );
      if (idx >= 0) {
        list[idx] = { ...list[idx], ...sc, registrationData: sc.registrationData || list[idx].registrationData };
      } else {
        list.push(sc);
      }
    });
    return list;
  }, [propSchools, isOpen, schoolRefreshTick]);

  const lockedSchoolObj = useMemo<AdminSchool | null>(() => {
    let targetId = String(schoolId || '').trim();
    let targetName = String(schoolName || '').trim();
    let forceLockFromUser = false;

    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      try {
        const rawUser = localStorage.getItem('ucore_active_user');
        if (rawUser) {
          const activeUser = JSON.parse(rawUser);
          if (activeUser && activeUser.role !== 'admin') {
            forceLockFromUser = true;
            if (!targetId && activeUser.schoolId) {
              targetId = String(activeUser.schoolId).trim();
            }
            if ((!targetName || isPlaceholderSchoolName(targetName)) && activeUser.schoolName && !isPlaceholderSchoolName(activeUser.schoolName)) {
              targetName = String(activeUser.schoolName).trim();
            }
          }
        }
      } catch {}
    }

    const targetNameNorm = normSchoolText(targetName);
    const hasExplicitTarget = Boolean(
      targetId || (targetNameNorm && !targetNameNorm.includes('modelo central') && !isPlaceholderSchoolName(targetName))
    );
    const shouldLock = Boolean((lockSchool || forceLockFromUser) && hasExplicitTarget);
    if (!shouldLock) return null;

    const matched = resolveCanonicalSchool(registeredSchools, {
      schoolId: targetId || undefined,
      schoolName: targetName && !isPlaceholderSchoolName(targetName) ? targetName : undefined,
    });
    if (matched) return matched;

    const cleanName = (targetName && !isPlaceholderSchoolName(targetName) ? targetName : '').trim() || 'Unidade Escolar';
    return {
      id: targetId || `esc-locked-${normSchoolText(cleanName).replace(/[^a-z0-9]+/g, '-')}`,
      name: cleanName,
      directorName: '',
      teachersCount: 0,
      classesCount: 0,
      roomsCount: 0,
      turmasCount: 0,
      location: 'Quêssua - Malanje',
      studentsWithDocs: 0,
      studentsWithoutDocs: 0,
      performanceRate: 0,
      attendanceRate: 0,
      category: 'Ensino Primário',
      phone: '',
      email: '',
    };
  }, [lockSchool, schoolId, schoolName, registeredSchools]);

  const isSchoolLocked = Boolean(lockedSchoolObj);

  const selectableSchools = useMemo<AdminSchool[]>(() => {
    if (lockedSchoolObj) return [lockedSchoolObj];
    return registeredSchools;
  }, [lockedSchoolObj, registeredSchools]);

  const [moreOpen, setMoreOpen] = useState(false);
  const [registeredStudentForBoletim, setRegisteredStudentForBoletim] = useState<StudentRegistrationData | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [suggestionDismissedForDate, setSuggestionDismissedForDate] = useState<string>('');
  const [appliedSuggestionLabel, setAppliedSuggestionLabel] = useState<string>('');
  const [highlightClasse, setHighlightClasse] = useState(false);
  const classeSelectRef = useRef<HTMLSelectElement>(null);
  const validation = useFormValidation<'nomeCompleto' | 'dataNascimento' | 'escola' | 'classeEtapaModulo' | 'encarregado' | 'telefone' | 'numeroDocumento'>();
  const prevIsOpenRef = useRef(false);
  const hasInitializedOpenSessionRef = useRef(false);

  // Core state
  const [nomeCompleto, setNomeCompleto] = useState(initialData?.nomeCompleto || initialData?.name || '');
  const [tipoDocumento, setTipoDocumento] = useState<StudentDocumentType>(initialData?.tipoDocumento || 'BI');
  const [numeroDocumento, setNumeroDocumento] = useState(initialData?.numeroDocumento || '');
  const [genero, setGenero] = useState<'M' | 'F' | 'Outro'>(initialData?.genero || 'F');
  const [albinismo, setAlbinismo] = useState<boolean>(Boolean(initialData?.albinismo));
  const [dataNascimento, setDataNascimento] = useState(initialData?.dataNascimento || '');
  const [encarregado, setEncarregado] = useState(initialData?.encarregado || '');
  const [parentescoEncarregado, setParentescoEncarregado] = useState(initialData?.parentescoEncarregado || 'Mãe');
  const [telefone, setTelefone] = useState(initialData?.telefone || '');
  const [telefoneAlternativo, setTelefoneAlternativo] = useState(initialData?.telefoneAlternativo || '');
  const [endereco, setEndereco] = useState(initialData?.endereco || '');
  const [provincia, setProvincia] = useState(initialData?.provincia || 'Malanje');
  const [municipio, setMunicipio] = useState(initialData?.municipio || 'Quêssua');

  const initialTargetSchool =
    lockedSchoolObj ||
    resolveCanonicalSchool(selectableSchools, {
      schoolId: initialData?.schoolId || schoolId,
      schoolName: initialData?.escola || schoolName,
    }) ||
    selectableSchools[0];

  const [nomeEscola, setNomeEscola] = useState(
    lockedSchoolObj?.name || initialData?.escola || initialTargetSchool?.name || schoolName
  );
  const [selectedSchoolId, setSelectedSchoolId] = useState<string | undefined>(
    lockedSchoolObj?.id || initialTargetSchool?.id || initialData?.schoolId || schoolId
  );
  const [tipoEscolaModalidade, setTipoEscolaModalidade] = useState<StudentModalidadeKey>(
    initialData?.tipoEscolaModalidade || getNonSpecialDefaultModality(initialTargetSchool)
  );
  const [naturezaEscola, setNaturezaEscola] = useState<StudentNaturezaEscola>(
    initialData?.naturezaEscola || (initialTargetSchool?.natureza as StudentNaturezaEscola) || 'Pública'
  );
  const [cursosCiclo2, setCursosCiclo2] = useState<string[]>(initialData?.cursosCiclo2 || []);

  const selectedSchoolObj = useMemo(() => {
    if (lockedSchoolObj) return lockedSchoolObj;
    return resolveCanonicalSchool(selectableSchools, {
      schoolId: selectedSchoolId,
      schoolName: nomeEscola,
    });
  }, [lockedSchoolObj, selectableSchools, selectedSchoolId, nomeEscola]);

  const selectedModalityConfig = useMemo(() => {
    return (
      STUDENT_MODALITIES_CATALOG.find((m) => m.key === tipoEscolaModalidade) ||
      STUDENT_MODALITIES_CATALOG[3]
    );
  }, [tipoEscolaModalidade]);

  const calculatedAgeData = useMemo(() => {
    return calculateStudentAgeAndFaixa(dataNascimento, tipoEscolaModalidade);
  }, [dataNascimento, tipoEscolaModalidade]);

  const availableClassOptions = useMemo(
    () => getDynamicEtapasForModality(tipoEscolaModalidade, selectedModalityConfig.etapasOuClasses),
    [tipoEscolaModalidade, selectedModalityConfig.etapasOuClasses]
  );

  const [classeEtapaModulo, setClasseEtapaModulo] = useState<string>(() => {
    return (
      initialData?.classeEtapaModulo ||
      defaultGradeClass ||
      availableClassOptions[0] ||
      '1.ª Classe'
    );
  });
  const [idadeEspecificaNivel, setIdadeEspecificaNivel] = useState<string>(() => {
    return initialData?.idadeEspecificaNivel || calculatedAgeData.suggestedFaixa || selectedModalityConfig.agePresets[0] || '';
  });
  const [selectedDisabilities, setSelectedDisabilities] = useState<StudentTipoDeficiencia[]>(
    initialData?.tiposDeficiencia || initialData?.deficienciasInclusivas || []
  );
  const [alunoRepetente, setAlunoRepetente] = useState<boolean>(
    initialData?.alunoRepetente || initialData?.condicaoMatricula === 'repetente' || false
  );
  const [temNecessidadesEspeciais, setTemNecessidadesEspeciais] = useState<boolean>(
    initialData?.temNecessidadesEspeciais || false
  );
  const [turno, setTurno] = useState<'Manhã' | 'Tarde' | 'Noite' | 'Integral'>(
    initialData?.turno || (initialData?.periodo as any) || (defaultPeriod as any) || 'Manhã'
  );
  const [turma, setTurma] = useState<string>(initialData?.turma || defaultTurma);
  const [sala, setSala] = useState<string>(initialData?.sala || defaultRoom);
  const [selectedTurmaId, setSelectedTurmaId] = useState<string>(
    (initialData as any)?.turmaId || (initialData as any)?.turma_id || ''
  );
  const [structureRefreshTick, setStructureRefreshTick] = useState(0);
  const [inlineCreateTurmaOpen, setInlineCreateTurmaOpen] = useState(false);
  const [inlineCapacityOpen, setInlineCapacityOpen] = useState(false);
  const [inlineCapTurmaId, setInlineCapTurmaId] = useState('');
  const [inlineCapValue, setInlineCapValue] = useState('50');
  const [inlineCapReason, setInlineCapReason] = useState('');
  const [inlineCapError, setInlineCapError] = useState<string | null>(null);
  const [isSavingInlineCap, setIsSavingInlineCap] = useState(false);

  const effectiveUser = useMemo<UserAccount | null>(() => {
    if (currentUser) return currentUser;
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('ucore_active_user');
        if (raw) return JSON.parse(raw);
      } catch {}
    }
    return null;
  }, [currentUser, isOpen]);

  const canManageTurmas = canManageSchoolStructureAndPautas(effectiveUser);

  const activeStructureSchoolName =
    (lockedSchoolObj?.name || selectedSchoolObj?.name || nomeEscola || '').trim();
  const activeStructureSchoolId =
    lockedSchoolObj?.id || selectedSchoolObj?.id || selectedSchoolId || '';

  useEffect(() => {
    if (!isOpen || !activeStructureSchoolName) return;
    void fetchRealRoomsAndTurmas(
      activeStructureSchoolId,
      activeStructureSchoolName,
      DEFAULT_ANO_LECTIVO
    ).then(() => setStructureRefreshTick((v) => v + 1));

    const handleStructureSync = () => setStructureRefreshTick((v) => v + 1);
    window.addEventListener('sigre-school-structure-updated', handleStructureSync);
    window.addEventListener('ucore-students-updated', handleStructureSync);
    return () => {
      window.removeEventListener('sigre-school-structure-updated', handleStructureSync);
      window.removeEventListener('ucore-students-updated', handleStructureSync);
    };
  }, [isOpen, activeStructureSchoolId, activeStructureSchoolName]);

  const schoolRoomsPool = useMemo<RealSchoolRoom[]>(() => {
    if (!activeStructureSchoolName) return [];
    return getCachedRealRooms(activeStructureSchoolId, activeStructureSchoolName);
  }, [activeStructureSchoolId, activeStructureSchoolName, structureRefreshTick, isOpen]);

  const schoolTurmasPool = useMemo<RealSchoolTurma[]>(() => {
    if (!activeStructureSchoolName) return [];
    return getCachedRealTurmas(
      activeStructureSchoolId,
      activeStructureSchoolName,
      DEFAULT_ANO_LECTIVO
    );
  }, [activeStructureSchoolId, activeStructureSchoolName, structureRefreshTick, isOpen]);

  const realTurmaOptions = useMemo<RealTurmaWithOccupancy[]>(() => {
    if (!activeStructureSchoolName || !classeEtapaModulo) return [];
    return getRealTurmasWithOccupancy({
      schoolId: activeStructureSchoolId,
      schoolName: activeStructureSchoolName,
      anoLectivo: DEFAULT_ANO_LECTIVO,
      modalidade: tipoEscolaModalidade,
      classe: classeEtapaModulo,
      curso: isCiclo2Modality(tipoEscolaModalidade) ? cursosCiclo2[0] || '' : '',
      excludeStudentId: initialData?.id,
      turmasPool: schoolTurmasPool,
      roomsPool: schoolRoomsPool,
    });
  }, [
    activeStructureSchoolId,
    activeStructureSchoolName,
    tipoEscolaModalidade,
    classeEtapaModulo,
    cursosCiclo2,
    initialData?.id,
    schoolTurmasPool,
    schoolRoomsPool,
  ]);

  const originalStudentTurmaId =
    (initialData as any)?.turmaId || (initialData as any)?.turma_id || '';

  // Auto-sync selected real turma and derive read-only Sala & Turno
  useEffect(() => {
    if (!isOpen) return;
    if (realTurmaOptions.length === 0) {
      setSelectedTurmaId('');
      setTurma('');
      setSala('');
      return;
    }

    const currentValid = realTurmaOptions.find((o) => {
      if (o.turma.id !== selectedTurmaId) return false;
      const isOwn = Boolean(initialData?.id && o.turma.id === originalStudentTurmaId);
      return !o.isFull || isOwn;
    });

    if (currentValid) {
      setTurma(currentValid.turma.nome);
      setSala(currentValid.turma.salaNome);
      setTurno(currentValid.turma.turno);
      return;
    }

    // Try matching existing student's turma when editing
    const matchedOwn = initialData?.id
      ? realTurmaOptions.find(
          (o) =>
            (originalStudentTurmaId && o.turma.id === originalStudentTurmaId) ||
            normalizeDesignacao(o.turma.designacao) === normalizeDesignacao(initialData?.turma || '')
        )
      : undefined;

    const firstOpen = realTurmaOptions.find((o) => !o.isFull);
    const chosen = matchedOwn || firstOpen || null;
    if (chosen) {
      setSelectedTurmaId(chosen.turma.id);
      setTurma(chosen.turma.nome);
      setSala(chosen.turma.salaNome);
      setTurno(chosen.turma.turno);
    } else {
      setSelectedTurmaId('');
      setTurma('');
      setSala('');
    }
  }, [isOpen, realTurmaOptions, selectedTurmaId, initialData?.id, initialData?.turma, originalStudentTurmaId]);

  const selectedRealTurma = useMemo(
    () => realTurmaOptions.find((o) => o.turma.id === selectedTurmaId) || null,
    [realTurmaOptions, selectedTurmaId]
  );

  const allRealTurmasFull = useMemo(() => {
    if (realTurmaOptions.length === 0) return false;
    return realTurmaOptions.every((o) => {
      const isOwn = Boolean(initialData?.id && o.turma.id === originalStudentTurmaId);
      return o.isFull && !isOwn;
    });
  }, [realTurmaOptions, initialData?.id, originalStudentTurmaId]);

  const [transferido, setTransferido] = useState<boolean>(initialData?.transferido || false);
  const [escolaOrigem, setEscolaOrigem] = useState<string>(initialData?.escolaOrigem || '');
  const [observacoes, setObservacoes] = useState<string>(initialData?.observacoes || '');
  const [foto, setFoto] = useState<string | undefined>(initialData?.foto);
  const [anexoDocumento, setAnexoDocumento] = useState<string | undefined>(initialData?.anexoDocumento);
  const [anexoDocumentoNome, setAnexoDocumentoNome] = useState<string | undefined>(initialData?.anexoDocumentoNome);

  const handleProvinceChange = (nextProv: string) => {
    const normProv = normalizeProvinceName(nextProv);
    setProvincia(normProv);
    const allowedMuns = getMunicipalityOptionsForProvince(normProv);
    const keepsMun = allowedMuns.some(
      (m) => normalizeGeoText(m.name) === normalizeGeoText(municipio)
    );
    if (!keepsMun) {
      const nextMun =
        normProv === 'Malanje' ? 'Quêssua' : allowedMuns[0]?.name || '';
      setMunicipio(nextMun);
      const allowedBairros = getBairroOptionsForMunicipality(nextMun);
      const keepsBairro = allowedBairros.some(
        (b) => normalizeGeoText(b.name) === normalizeGeoText(endereco)
      );
      if (!keepsBairro) setEndereco('');
    }
  };

  const handleMunicipalityChange = (nextMun: string) => {
    const normMun = normalizeMunicipioName(nextMun, provincia);
    setMunicipio(normMun);
    const allowedBairros = getBairroOptionsForMunicipality(normMun);
    const keepsBairro = allowedBairros.some(
      (b) => normalizeGeoText(b.name) === normalizeGeoText(endereco)
    );
    if (!keepsBairro) setEndereco('');
  };

  const handleSelectSchoolFromSystem = (school: AdminSchool) => {
    const targetSchool = lockedSchoolObj || school;
    setNomeEscola(targetSchool.name);
    setSelectedSchoolId(targetSchool.id);
    if (targetSchool.natureza) {
      setNaturezaEscola(targetSchool.natureza as StudentNaturezaEscola);
    }
    if (targetSchool.registrationData?.endereco?.provincia) {
      setProvincia(normalizeProvinceName(targetSchool.registrationData.endereco.provincia));
    }
    if (targetSchool.registrationData?.endereco?.municipio) {
      setMunicipio(
        normalizeMunicipioName(
          targetSchool.registrationData.endereco.municipio,
          targetSchool.registrationData.endereco.provincia || 'Malanje'
        )
      );
    }
    setTipoEscolaModalidade(getNonSpecialDefaultModality(targetSchool));
  };

  useEffect(() => {
    if (!isOpen) {
      prevIsOpenRef.current = false;
      hasInitializedOpenSessionRef.current = false;
      return;
    }
    if (!prevIsOpenRef.current && isOpen) {
      setRegisteredStudentForBoletim(null);
      setSubmitError(null);
      validation.resetValidation();
      setSuggestionDismissedForDate('');
      setAppliedSuggestionLabel('');
      setHighlightClasse(false);
      setMoreOpen(false);
      if (!initialData) {
        setNomeCompleto('');
        setTipoDocumento('BI');
        setNumeroDocumento('');
        setGenero('F');
        setAlbinismo(false);
        setDataNascimento('');
        setEncarregado('');
        setParentescoEncarregado('Mãe');
        setTelefone('');
        setTelefoneAlternativo('');
        setEndereco('');
        setTemNecessidadesEspeciais(false);
        setSelectedDisabilities([]);
        setCursosCiclo2([]);
        setAlunoRepetente(false);
        setTransferido(false);
        setEscolaOrigem('');
        setObservacoes('');
        setFoto(undefined);
        setAnexoDocumento(undefined);
        setAnexoDocumentoNome(undefined);
        setTurma(defaultTurma);
        setSala(defaultRoom);
        setTurno(defaultPeriod);
      }
      if (lockedSchoolObj) {
        setNomeEscola(lockedSchoolObj.name);
        setSelectedSchoolId(lockedSchoolObj.id);
        if (!initialData) {
          handleSelectSchoolFromSystem(lockedSchoolObj);
        }
      } else if (!initialData && selectableSchools.length > 0) {
        const matched =
          resolveCanonicalSchool(selectableSchools, { schoolId, schoolName }) || selectableSchools[0];
        if (matched) handleSelectSchoolFromSystem(matched);
      }
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen, initialData, lockedSchoolObj, selectableSchools, schoolName, schoolId, defaultTurma, defaultRoom, defaultPeriod]);

  useEffect(() => {
    if (isOpen && lockedSchoolObj) {
      setNomeEscola(lockedSchoolObj.name);
      setSelectedSchoolId(lockedSchoolObj.id);
    }
  }, [isOpen, lockedSchoolObj]);

  const matchAvailableClassOption = (rawClass: string | undefined, options: string[]): string | undefined => {
    const clean = String(rawClass || '').trim();
    if (!clean) return undefined;
    if (options.includes(clean)) return clean;
    const norm = (s: string) =>
      s
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[.\sºª°-]+/g, '');
    const target = norm(clean);
    return options.find((opt) => norm(opt) === target);
  };

  useEffect(() => {
    if (!availableClassOptions.includes(classeEtapaModulo)) {
      const normalizedCurrent = matchAvailableClassOption(classeEtapaModulo, availableClassOptions);
      if (normalizedCurrent) {
        setClasseEtapaModulo(normalizedCurrent);
      } else {
        const preferred =
          calculatedAgeData.suggestedClass && availableClassOptions.includes(calculatedAgeData.suggestedClass)
            ? calculatedAgeData.suggestedClass
            : availableClassOptions[0] || '';
        setClasseEtapaModulo(preferred);
      }
    }
    if (
      (!initialData || !idadeEspecificaNivel) &&
      calculatedAgeData.suggestedFaixa &&
      selectedModalityConfig.agePresets.includes(calculatedAgeData.suggestedFaixa)
    ) {
      setIdadeEspecificaNivel(calculatedAgeData.suggestedFaixa);
    }
  }, [tipoEscolaModalidade, availableClassOptions, selectedModalityConfig.agePresets, calculatedAgeData.suggestedFaixa, calculatedAgeData.suggestedClass, classeEtapaModulo, initialData, idadeEspecificaNivel]);

  useEffect(() => {
    if (!isOpen) return;
    if (initialData) {
      setNomeCompleto(initialData.nomeCompleto || initialData.name || '');
      setTipoDocumento(initialData.tipoDocumento || 'BI');
      setNumeroDocumento(initialData.numeroDocumento === 'Sem documento' ? '' : initialData.numeroDocumento || '');
      setGenero(initialData.genero || 'F');
      setAlbinismo(Boolean(initialData.albinismo));
      setDataNascimento(initialData.dataNascimento || '');
      setEncarregado(initialData.encarregado || '');
      setParentescoEncarregado(initialData.parentescoEncarregado || 'Mãe');
      setTelefone(formatAngolaPhoneDisplay(initialData.telefone || ''));
      setTelefoneAlternativo(formatAngolaPhoneDisplay(initialData.telefoneAlternativo || ''));
      setEndereco(initialData.endereco || '');
      const initProv = normalizeProvinceName(initialData.provincia || 'Malanje');
      setProvincia(initProv);
      setMunicipio(normalizeMunicipioName(initialData.municipio || 'Quêssua', initProv));
      if (lockedSchoolObj) {
        setNomeEscola(lockedSchoolObj.name);
        setSelectedSchoolId(lockedSchoolObj.id);
      } else {
        const matchedInitSchool = resolveCanonicalSchool(selectableSchools, {
          schoolId: initialData.schoolId,
          schoolName: initialData.escola,
        });
        if (matchedInitSchool) {
          setNomeEscola(matchedInitSchool.name);
          setSelectedSchoolId(matchedInitSchool.id);
        } else if (initialData.escola) {
          setNomeEscola(initialData.escola);
          setSelectedSchoolId(initialData.schoolId);
        }
      }
      const nextModality = initialData.tipoEscolaModalidade || tipoEscolaModalidade;
      if (initialData.tipoEscolaModalidade) setTipoEscolaModalidade(initialData.tipoEscolaModalidade);
      if (initialData.naturezaEscola) setNaturezaEscola(initialData.naturezaEscola);
      const rawInitClass = initialData.classeEtapaModulo || initialData.classe;
      if (rawInitClass) {
        const modalityCfg = STUDENT_MODALITIES_CATALOG.find((m) => m.key === nextModality);
        const modalityOptions = modalityCfg
          ? getDynamicEtapasForModality(nextModality, modalityCfg.etapasOuClasses)
          : availableClassOptions;
        setClasseEtapaModulo(matchAvailableClassOption(rawInitClass, modalityOptions) || rawInitClass);
      }
      if (initialData.idadeEspecificaNivel) setIdadeEspecificaNivel(initialData.idadeEspecificaNivel);
      setSelectedDisabilities(initialData.tiposDeficiencia || initialData.deficienciasInclusivas || []);
      setCursosCiclo2(initialData.cursosCiclo2 || []);
      setAlunoRepetente(initialData.alunoRepetente || initialData.condicaoMatricula === 'repetente' || false);
      setTemNecessidadesEspeciais(initialData.temNecessidadesEspeciais || false);
      setTurma(initialData.turma || defaultTurma);
      setSala(initialData.sala || defaultRoom);
      setTurno(initialData.turno || (initialData.periodo as any) || 'Manhã');
      setTransferido(initialData.transferido || false);
      setEscolaOrigem(initialData.escolaOrigem || '');
      setObservacoes(initialData.observacoes || '');
      setFoto(initialData.foto);
      setAnexoDocumento(initialData.anexoDocumento);
      setAnexoDocumentoNome(initialData.anexoDocumentoNome);
      hasInitializedOpenSessionRef.current = true;
    } else if (!hasInitializedOpenSessionRef.current) {
      hasInitializedOpenSessionRef.current = true;
      try {
        const rawDraft = localStorage.getItem(STUDENT_DRAFT_STORAGE_KEY);
        if (rawDraft) {
          const d = JSON.parse(rawDraft);
          if (d && typeof d === 'object') {
            if (d.nomeCompleto) setNomeCompleto(d.nomeCompleto);
            if (d.tipoDocumento) setTipoDocumento(d.tipoDocumento);
            if (d.numeroDocumento) setNumeroDocumento(d.numeroDocumento);
            if (d.genero) setGenero(d.genero);
            if (typeof d.albinismo === 'boolean') setAlbinismo(d.albinismo);
            if (d.dataNascimento) setDataNascimento(d.dataNascimento);
            if (d.encarregado) setEncarregado(d.encarregado);
            if (d.parentescoEncarregado) setParentescoEncarregado(d.parentescoEncarregado);
            if (d.telefone) setTelefone(d.telefone);
            if (d.endereco) setEndereco(d.endereco);
            if (d.provincia) setProvincia(d.provincia);
            if (d.municipio) setMunicipio(d.municipio);
            const hasExplicitCallerSchool = Boolean(
              lockedSchoolObj || schoolId || (schoolName && !normSchoolText(schoolName).includes('modelo central'))
            );
            if (!hasExplicitCallerSchool && (d.nomeEscola || d.selectedSchoolId)) {
              const matchedDraftSchool = resolveCanonicalSchool(selectableSchools, {
                schoolId: d.selectedSchoolId,
                schoolName: d.nomeEscola,
              });
              if (matchedDraftSchool) {
                setNomeEscola(matchedDraftSchool.name);
                setSelectedSchoolId(matchedDraftSchool.id);
              }
            }
            if (d.tipoEscolaModalidade) setTipoEscolaModalidade(d.tipoEscolaModalidade);
            if (d.naturezaEscola) setNaturezaEscola(d.naturezaEscola);
            if (d.classeEtapaModulo) setClasseEtapaModulo(d.classeEtapaModulo);
            if (d.turno) setTurno(d.turno);
            if (d.turma) setTurma(d.turma);
            if (d.sala) setSala(d.sala);
          }
        }
      } catch {}
      if (lockedSchoolObj) {
        setNomeEscola(lockedSchoolObj.name);
        setSelectedSchoolId(lockedSchoolObj.id);
      }
    }
  }, [isOpen, initialData, defaultTurma, defaultRoom, lockedSchoolObj, selectableSchools, schoolName, schoolId]);

  const liveDocumentConflict = useMemo<DuplicateStudentIdentificationConflict | null>(() => {
    if (!isOpen || tipoDocumento === 'sem Documento') return null;
    const normDoc = normalizeStudentIdentificationNumber(numeroDocumento);
    if (!normDoc || normDoc.length < 4) return null;
    const result = checkDuplicateStudentByIdentification({
      numeroDocumento: normDoc,
      tipoDocumento,
      excludeId: initialData?.id,
    });
    return result.isDuplicate ? result : null;
  }, [isOpen, tipoDocumento, numeroDocumento, initialData?.id]);

  const clearErr = (key: 'nomeCompleto' | 'dataNascimento' | 'escola' | 'classeEtapaModulo' | 'encarregado' | 'telefone' | 'numeroDocumento') => {
    validation.setFieldError(key, undefined);
  };

  // Mecânica inteligente: idade escolar (MED Angola) → sugestão de classe disponível na escola/modalidade
  const ageSuggestion = useMemo(() => {
    if (!dataNascimento) return null;
    const birthCheck = validateBirthDate(dataNascimento);
    if (!birthCheck.isValid) return null;
    const age = calculatedAgeData.age;
    if (age <= 0 || age > 100) return null;

    const options = selectedModalityConfig.etapasOuClasses;
    const matchOption = (candidates: string[]): string | null => {
      for (const c of candidates) {
        const hit = options.find((o) => o.toLowerCase() === c.toLowerCase() || o.toLowerCase().includes(c.toLowerCase()));
        if (hit) return hit;
      }
      return null;
    };

    let desiredClass = calculatedAgeData.suggestedClass;
    let preferredModality: StudentModalidadeKey | null = null;
    let label = desiredClass;

    if (age < 6) {
      label = matchOption(['Classe de Iniciação', 'Iniciação', 'Jardim', 'Creche']) || 'Iniciação / Pré-escola';
      if (!matchOption(['Iniciação', 'Jardim', 'Creche'])) preferredModality = 'iniciacao';
    } else if (age <= 11) {
      const target = `${age - 5}.ª Classe`;
      label = matchOption([target]) || target;
      if (!matchOption([target])) preferredModality = 'primario_regular';
    } else if (age <= 14) {
      const target = `${age - 5}.ª Classe`;
      label = matchOption([target]) || target;
      if (!matchOption([target])) preferredModality = 'ciclo1_geral';
    } else if (age <= 17) {
      const target = `${age - 5}.ª Classe`;
      label = matchOption([target]) || target;
      if (!matchOption([target])) preferredModality = 'ciclo2_geral';
    } else {
      const ejaHit = matchOption(['Módulo', '1.º Ano', '2.º Ano', '12.ª Classe']);
      label = ejaHit || '12.ª Classe';
      if (!ejaHit) preferredModality = 'primario_adultos';
    }

    return { age, suggestedClass: label, preferredModality };
  }, [dataNascimento, calculatedAgeData.age, calculatedAgeData.suggestedClass, selectedModalityConfig.etapasOuClasses]);

  const validateSingleField = (key: 'nomeCompleto' | 'dataNascimento' | 'escola' | 'classeEtapaModulo' | 'encarregado' | 'telefone' | 'numeroDocumento', overrideValue?: string): string | undefined => {
    switch (key) {
      case 'nomeCompleto': {
        const v = (overrideValue ?? nomeCompleto).trim();
        if (!v) return 'Campo obrigatório';
        return validateFullName(v).isValid ? undefined : 'Indique nome e apelido completos';
      }
      case 'dataNascimento': {
        const v = overrideValue ?? dataNascimento;
        if (!v) return 'Campo obrigatório';
        const res = validateBirthDate(v);
        if (!res.isValid) return res.error?.includes('futuro') ? 'Data não pode ser futura' : 'Data de nascimento inválida';
        return undefined;
      }
      case 'encarregado': {
        const v = (overrideValue ?? encarregado).trim();
        return v ? undefined : 'Campo obrigatório';
      }
      case 'telefone': {
        const v = (overrideValue ?? telefone).trim();
        if (!v) return undefined;
        return validateAngolaPhone(v, false).isValid ? undefined : 'Telefone inválido';
      }
      case 'numeroDocumento': {
        const v = (overrideValue ?? numeroDocumento).trim();
        if (!v || tipoDocumento === 'sem Documento') return undefined;
        if (tipoDocumento === 'BI' && !validateAngolaBI(v).isValid) {
          return 'Formato esperado: 9 dígitos, 2 letras e 3 dígitos';
        }
        const dup = checkDuplicateStudentByIdentification({
          numeroDocumento: v,
          tipoDocumento,
          excludeId: initialData?.id,
        });
        return dup.isDuplicate ? 'Já registado' : undefined;
      }
      case 'escola': {
        const v = (overrideValue ?? nomeEscola).trim();
        return v ? undefined : 'Campo obrigatório';
      }
      case 'classeEtapaModulo': {
        const v = overrideValue ?? classeEtapaModulo;
        return v ? undefined : 'Campo obrigatório';
      }
    }
  };

  const handleToggleDisability = (d: StudentTipoDeficiencia) => {
    setSelectedDisabilities((prev) =>
      prev.includes(d) ? prev.filter((item) => item !== d) : [...prev, d]
    );
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setSubmitError('Imagem inválida (JPG, PNG ou WebP).');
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
      setFoto(compressed);
      setSubmitError(null);
    } catch {
      setSubmitError('Não foi possível processar a imagem.');
    }
  };

  const handleDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type.startsWith('image/')) {
      try {
        const compressed = await compressImageFileToDataUrl(file, {
          maxWidth: 480,
          maxHeight: 480,
          quality: 0.6,
          mimeType: 'image/jpeg',
          maxBytes: 28 * 1024,
        });
        setAnexoDocumentoNome(file.name);
        setAnexoDocumento(compressed);
        setSubmitError(null);
      } catch {
        setSubmitError('Não foi possível processar o documento.');
      }
      return;
    }
    if (file.size > MAX_INLINE_IMAGE_BYTES) {
      setAnexoDocumentoNome(file.name);
      setAnexoDocumento('');
      setSubmitError(null);
      return;
    }
    setAnexoDocumentoNome(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      setAnexoDocumento(reader.result as string);
      setSubmitError(null);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSaving) return;
    setSubmitError(null);

    const nextErrors: Partial<Record<'nomeCompleto' | 'dataNascimento' | 'escola' | 'classeEtapaModulo' | 'encarregado' | 'telefone' | 'numeroDocumento', string>> = {};
    const trimmedName = nomeCompleto.trim();
    const trimmedDoc = numeroDocumento.trim();
    const effectiveDocType: StudentDocumentType =
      !trimmedDoc ? 'sem Documento' : tipoDocumento === 'sem Documento' ? 'BI' : tipoDocumento;

    nextErrors.nomeCompleto = validateSingleField('nomeCompleto', trimmedName);
    nextErrors.dataNascimento = validateSingleField('dataNascimento', dataNascimento);
    nextErrors.encarregado = validateSingleField('encarregado', encarregado);
    nextErrors.telefone = validateSingleField('telefone', telefone);
    if (effectiveDocType === 'BI' && trimmedDoc) {
      nextErrors.numeroDocumento = validateSingleField('numeroDocumento', trimmedDoc);
    } else if (effectiveDocType !== 'sem Documento' && trimmedDoc) {
      const dup = checkDuplicateStudentByIdentification({
        numeroDocumento: trimmedDoc,
        tipoDocumento: effectiveDocType,
        excludeId: initialData?.id,
      });
      if (dup.isDuplicate) nextErrors.numeroDocumento = 'Já registado';
    }

    const canonicalSubmitSchool =
      lockedSchoolObj ||
      resolveCanonicalSchool(selectableSchools, {
        schoolId: selectedSchoolId || selectedSchoolObj?.id,
        schoolName: nomeEscola || selectedSchoolObj?.name,
      }) ||
      selectedSchoolObj;

    const effectiveSchoolName = (canonicalSubmitSchool?.name || lockedSchoolObj?.name || nomeEscola).trim();
    const effectiveSchoolId = canonicalSubmitSchool?.id || lockedSchoolObj?.id || selectedSchoolObj?.id || selectedSchoolId;

    if (!effectiveSchoolName) nextErrors.escola = 'Campo obrigatório';
    if (!classeEtapaModulo) nextErrors.classeEtapaModulo = 'Campo obrigatório';

    if (realTurmaOptions.length === 0) {
      setSubmitError(
        `Nenhuma turma criada para ${classeEtapaModulo}. Crie primeiro uma turma antes de matricular.`
      );
      return;
    }

    if (allRealTurmasFull || !selectedRealTurma) {
      setSubmitError(
        `Todas as turmas de ${classeEtapaModulo} atingiram o limite. Crie uma nova turma ou aumente o limite.`
      );
      return;
    }

    const isEditingOwnSameTurma = Boolean(
      initialData?.id && selectedRealTurma.turma.id === originalStudentTurmaId
    );
    if (selectedRealTurma.isFull && !isEditingOwnSameTurma) {
      setSubmitError(
        `A ${selectedRealTurma.turma.nome} atingiu o limite máximo (${selectedRealTurma.maxCapacity} alunos).`
      );
      return;
    }

    const result = validation.validateAll(nextErrors);
    if (!result.valid) {
      const firstKey = result.firstErrorKey;
      if (firstKey === 'numeroDocumento') {
        setMoreOpen(true);
      }
      if (firstKey) {
        focusFieldByKey(firstKey, 'data-student-field');
      }
      return;
    }

    validation.setErrors({});
    setIsSaving(true);
    showGlobalSaveSpinner(initialData ? 'A actualizar aluno...' : 'A guardar aluno...');
    try {
      const isEditing = Boolean(initialData?.id);
      const dualVal = await DualValidationService.validateStudent({
        id: initialData?.id,
        isEditing,
        originalBiOuCedula:
          initialData?.numeroDocumento === 'Sem documento' ? '' : initialData?.numeroDocumento || '',
        originalName: initialData?.nomeCompleto || initialData?.name || '',
        nomeCompleto: trimmedName,
        biOuCedula: trimmedDoc,
        tipoDocumento: effectiveDocType,
        dataNascimento,
        nomeEscola: effectiveSchoolName,
      });
      if (!dualVal.isValid) {
        setSubmitError(dualVal.errors[0] || 'Dados inválidos.');
        return;
      }

      const derivedTurmaName = selectedRealTurma.turma.nome;
      const derivedSalaName = selectedRealTurma.turma.salaNome;
      const derivedTurno = selectedRealTurma.turma.turno;

      const payload: StudentRegistrationData = {
        ...(initialData || {}),
        id: initialData?.id || `std-${Date.now()}`,
        name: trimmedName,
        nomeCompleto: trimmedName,
        genero,
        albinismo,
        dataNascimento,
        idade: calculatedAgeData.age,
        faixaEtariaCalculada: calculatedAgeData.suggestedFaixa,
        tipoDocumento: effectiveDocType,
        numeroDocumento: effectiveDocType === 'sem Documento' ? 'Sem documento' : trimmedDoc,
        anexoDocumento,
        anexoDocumentoNome,
        foto,
        naturezaEscola,
        tipoEscolaModalidade,
        tipoEscolaNome: selectedModalityConfig.label,
        classeEtapaModulo,
        idadeEspecificaNivel: idadeEspecificaNivel || calculatedAgeData.suggestedFaixa,
        isEnsinoEspecial: temNecessidadesEspeciais && selectedModalityConfig.isSpecialEducation,
        tiposDeficiencia: temNecessidadesEspeciais ? selectedDisabilities : [],
        cursosCiclo2: isCiclo2Modality(tipoEscolaModalidade) ? cursosCiclo2 : undefined,
        classe: classeEtapaModulo,
        turma: derivedTurmaName,
        periodo: derivedTurno,
        turno: derivedTurno,
        sala: derivedSalaName,
        escola: effectiveSchoolName,
        schoolId: effectiveSchoolId,
        categoriaEscola: (lockedSchoolObj || selectedSchoolObj)?.category || selectedModalityConfig.categoryName,
        condicaoMatricula: alunoRepetente ? 'repetente' : 'primeira_vez',
        alunoRepetente,
        temNecessidadesEspeciais,
        deficienciasInclusivas: temNecessidadesEspeciais ? selectedDisabilities : [],
        transferido,
        escolaOrigem: transferido ? escolaOrigem.trim() : undefined,
        encarregado: encarregado.trim(),
        parentescoEncarregado,
        telefone: telefone.trim(),
        telefoneAlternativo: telefoneAlternativo.trim(),
        endereco: endereco.trim(),
        provincia: provincia.trim(),
        municipio: municipio.trim(),
        observacoes: observacoes.trim(),
        dataCadastro: initialData?.dataCadastro || new Date().toISOString().substring(0, 10),
        codigoMatricula:
          initialData?.codigoMatricula ||
          `MAT-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
        ...( {
          turmaId: selectedRealTurma.turma.id,
          salaId: selectedRealTurma.turma.salaId,
          estadoMatricula: 'activa',
        } as any ),
      };

      const searchTokens = SearchIndexer.generateSearchTokens([
        payload.nomeCompleto,
        payload.name,
        payload.numeroDocumento,
        payload.escola,
        payload.turma,
        payload.classe,
      ]);

      // Validação e persistência com controlo transaccional de vagas da turma real
      const guardRes = await enrollStudentWithCapacityGuard({
        studentId: payload.id,
        turmaId: selectedRealTurma.turma.id,
        payload: { ...payload, searchTokens },
        isEditing,
      });

      if (!guardRes.ok) {
        setSubmitError(guardRes.error || 'Não foi possível confirmar a vaga nesta turma.');
        showGlobalSaveToast('error', guardRes.error || 'Erro ao confirmar vaga na turma.');
        setStructureRefreshTick((v) => v + 1);
        return;
      }

      const saved = saveStudent({ ...payload, searchTokens } as StudentRegistrationData);

      const turmaChanged =
        !isEditing ||
        (initialData?.classeEtapaModulo || initialData?.classe || '') !== classeEtapaModulo ||
        (initialData?.turma || '') !== derivedTurmaName;
      if (turmaChanged) {
        incrementTurmaOccupancy(classeEtapaModulo, derivedTurmaName);
      }
      setStructureRefreshTick((v) => v + 1);

      if (!isEditing) {
        try {
          localStorage.removeItem(STUDENT_DRAFT_STORAGE_KEY);
        } catch {}
      }

      RollbackManager.recordTransaction({
        entityType: 'student',
        entityId: saved.id,
        action: isEditing ? 'UPDATE' : 'CREATE',
        description: `${isEditing ? 'Actualização de matrícula' : 'Matrícula'} do aluno ${saved.nomeCompleto || saved.name} (${saved.classe || ''} - ${saved.turma || ''})`,
        authorId: 'admin-current',
        authorName: 'Administrador Escolar',
        authorRole: 'admin',
        previousState: initialData || null,
        newState: saved,
      });

      AuditLogger.log({
        action: isEditing ? 'STUDENT_UPDATE' : 'STUDENT_CREATE',
        severity: 'INFO',
        targetId: saved.id,
        targetType: 'Aluno',
        schoolId: saved.escola,
        details: `${isEditing ? 'Actualização de matrícula' : 'Matrícula'} de ${saved.nomeCompleto || saved.name} (${saved.classe || ''} - ${saved.turma}) em ${saved.escola || ''}.`,
      });

      await Promise.resolve(onSuccess(saved));
      if (isEditing) {
        showGlobalSaveToast('success', 'Matrícula actualizada com sucesso.');
        onClose();
      } else {
        setRegisteredStudentForBoletim(saved);
      }
    } finally {
      hideGlobalSaveSpinner();
      setIsSaving(false);
    }
  };

  if (registeredStudentForBoletim) {
    return (
      <BoletimMatriculaModal
        isOpen={true}
        onClose={() => {
          setRegisteredStudentForBoletim(null);
          onClose();
        }}
        student={registeredStudentForBoletim}
        isJustRegistered={true}
      />
    );
  }

  const fieldErrors = validation.errors;

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={initialData ? 'Editar Matrícula do Aluno' : 'Registar Aluno'}
      icon="school"
      size="md"
      bodyClassName="p-6 overflow-y-auto flex-1"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-h-[20px]">
            {validation.errorCount > 0 && (
              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#f75142]">
                <SigreIcon name="error" size={16} hoverEffect="none" />
                <span>
                  {validation.errorCount === 1
                    ? '1 campo por corrigir'
                    : `${validation.errorCount} campos por corrigir`}
                </span>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="h-10 px-5 rounded-full bg-[#F2F2F7] text-[#232529] text-[13.5px] font-medium hover:bg-[#E8E8ED] disabled:opacity-50 transition cursor-pointer"
            >
              Cancelar
            </button>
            <ActionProgressButton
              type="submit"
              form={formId}
              variant="primary"
              icon="check"
              busy={isSaving}
              busyLabel="A guardar..."
              actionKey="student-registration-submit"
            >
              {initialData ? 'Guardar alterações' : 'Registar'}
            </ActionProgressButton>
          </div>
        </div>
      }
    >
      <form id={formId} onSubmit={handleSubmit} noValidate className="space-y-5">
        {submitError && (
          <div
            role="alert"
            className="px-4 py-3 rounded-[14px] bg-[#f75142]/10 text-[#f75142] text-[13px] font-medium flex items-center gap-2"
          >
            <SigreIcon name="error" size={18} />
            <span>{submitError}</span>
          </div>
        )}

        {/* Campos essenciais (grelha alargada md/lg para evitar excesso de scroll) */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <ValidatedField
            label="Nome completo"
            required
            error={fieldErrors.nomeCompleto}
            valid={validation.fieldState('nomeCompleto', Boolean(nomeCompleto.trim())) === 'valid'}
            className="md:col-span-2 lg:col-span-2"
          >
            <input
              type="text"
              data-student-field="nomeCompleto"
              value={nomeCompleto}
              onBlur={() => validation.handleBlur('nomeCompleto', () => validateSingleField('nomeCompleto'))}
              onChange={(e) => {
                const v = e.target.value;
                setNomeCompleto(v);
                validation.handleChangeRevalidate('nomeCompleto', () => validateSingleField('nomeCompleto', v));
              }}
              className={validatedInputClass(validation.fieldState('nomeCompleto', Boolean(nomeCompleto.trim())))}
            />
          </ValidatedField>

          <ValidatedField label="Género" isSelect>
            <select
              value={genero}
              onChange={(e) => setGenero(e.target.value as 'M' | 'F' | 'Outro')}
              className={validatedSelectClass()}
            >
              <option value="F">Feminino</option>
              <option value="M">Masculino</option>
              <option value="Outro">Outro</option>
            </select>
          </ValidatedField>

          <ValidatedField
            label="Data de nascimento"
            required
            isDatePicker
            error={fieldErrors.dataNascimento}
            valid={validation.fieldState('dataNascimento', Boolean(dataNascimento)) === 'valid'}
          >
            <SigreDatePicker
              data-field="dataNascimento"
              value={dataNascimento}
              onChange={(val) => {
                setDataNascimento(val);
                setSuggestionDismissedForDate('');
                setAppliedSuggestionLabel('');
                validation.handleBlur('dataNascimento', () => validateSingleField('dataNascimento', val));
              }}
              placeholder="DD/MM/AAAA"
              minYear={1990}
              maxYear={new Date().getFullYear()}
              className={fieldErrors.dataNascimento ? '!bg-[#f75142]/[0.04] ring-2 ring-[#f75142]/40' : ''}
            />
          </ValidatedField>

          <ValidatedField
            label="Modalidade de ensino"
            required
            isSelect
          >
            <select
              data-student-field="modalidade"
              value={tipoEscolaModalidade}
              onChange={(e) => {
                const nextMod = e.target.value as StudentModalidadeKey;
                setTipoEscolaModalidade(nextMod);
                const nextCfg = STUDENT_MODALITIES_CATALOG.find((m) => m.key === nextMod);
                const nextOpts = getDynamicEtapasForModality(nextMod, nextCfg?.etapasOuClasses || []);
                if (nextOpts.length > 0 && !nextOpts.includes(classeEtapaModulo)) {
                  setClasseEtapaModulo(nextOpts[0]);
                }
                if (!isCiclo2Modality(nextMod)) {
                  setCursosCiclo2([]);
                }
                setAppliedSuggestionLabel('');
                clearErr('classeEtapaModulo');
              }}
              className={validatedSelectClass()}
            >
              {STUDENT_MODALITIES_CATALOG.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.categoryName || m.label.replace(/^[A-O]\.\s*/, '')}
                </option>
              ))}
            </select>
          </ValidatedField>

          <ValidatedField
            label="Classe / Etapa / Módulo"
            required
            isSelect
            error={fieldErrors.classeEtapaModulo}
          >
            <select
              ref={classeSelectRef}
              data-student-field="classeEtapaModulo"
              value={classeEtapaModulo}
              onChange={(e) => {
                setClasseEtapaModulo(e.target.value);
                setAppliedSuggestionLabel('');
                setHighlightClasse(false);
                clearErr('classeEtapaModulo');
              }}
              className={validatedSelectClass(
                fieldErrors.classeEtapaModulo ? 'invalid' : 'idle',
                highlightClasse ? 'ring-2 ring-[#f75142]/60 bg-white' : ''
              )}
            >
              {tipoEscolaModalidade === 'primario_regular' ? (
                <>
                  <optgroup label="Monodocência (1.ª à 4.ª Classe)">
                    {availableClassOptions
                      .filter((cl) => !/^(5|6)/.test(cl.trim()))
                      .map((cl) => (
                        <option key={cl} value={cl}>
                          {cl}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label="Monodocência Coadjuvada / Assistida (5.ª e 6.ª Classe)">
                    {availableClassOptions
                      .filter((cl) => /^(5|6)/.test(cl.trim()))
                      .map((cl) => (
                        <option key={cl} value={cl}>
                          {cl}
                        </option>
                      ))}
                  </optgroup>
                </>
              ) : (
                availableClassOptions.map((cl) => (
                  <option key={cl} value={cl}>
                    {cl}
                  </option>
                ))
              )}
            </select>
          </ValidatedField>

          {isCiclo2Modality(tipoEscolaModalidade) && (
            <div className="md:col-span-2 lg:col-span-3">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-[13px] font-medium text-[#383B42]">Cursos do II Ciclo</label>
                <span className="text-[12px] text-[#6E6E73] tabular-nums">
                  {cursosCiclo2.length > 0 ? `${cursosCiclo2.length} seleccionado${cursosCiclo2.length > 1 ? 's' : ''}` : 'Opcional'}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {CICLO2_COURSES.map((curso) => {
                  const active = cursosCiclo2.includes(curso);
                  return (
                    <button
                      key={curso}
                      type="button"
                      onClick={() =>
                        setCursosCiclo2((prev) =>
                          prev.includes(curso) ? prev.filter((c) => c !== curso) : [...prev, curso]
                        )
                      }
                      className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-medium transition cursor-pointer ${
                        active
                          ? 'bg-[#f75142] text-white'
                          : 'bg-[#F2F2F7] text-[#383B42] hover:bg-[#E8E8ED]'
                      }`}
                    >
                      {curso}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Turma real (em cascata estrita) + Sala derivada só-leitura */}
          <div className="md:col-span-2 lg:col-span-3 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <ValidatedField
                label="Turma (turmas reais da escola)"
                required
                isSelect
                className="sm:col-span-2"
              >
                <select
                  data-student-field="turma"
                  disabled={realTurmaOptions.length === 0}
                  value={selectedTurmaId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedTurmaId(nextId);
                    const found = realTurmaOptions.find((o) => o.turma.id === nextId);
                    if (found) {
                      setTurma(found.turma.nome);
                      setSala(found.turma.salaNome);
                      setTurno(found.turma.turno);
                    }
                    setSubmitError(null);
                  }}
                  className={validatedSelectClass(
                    undefined,
                    realTurmaOptions.length === 0 ? 'opacity-60 cursor-not-allowed' : ''
                  )}
                >
                  {realTurmaOptions.length === 0 ? (
                    <option value="">Sem turmas criadas para esta classe</option>
                  ) : (
                    <>
                      {!selectedTurmaId && (
                        <option value="">Seleccione uma turma disponível</option>
                      )}
                      {realTurmaOptions.map((opt) => {
                        const isOwn = Boolean(
                          initialData?.id && opt.turma.id === originalStudentTurmaId
                        );
                        const optionLabel = opt.isFull
                          ? `${opt.turma.nome} — ${opt.turma.salaNome}, ${opt.turma.turno} (${opt.activeCount}/${opt.maxCapacity}, Lotada)`
                          : `${opt.turma.nome} — ${opt.turma.salaNome}, ${opt.turma.turno} (${opt.activeCount}/${opt.maxCapacity})`;
                        return (
                          <option
                            key={opt.turma.id}
                            value={opt.turma.id}
                            disabled={opt.isFull && !isOwn}
                          >
                            {optionLabel}
                          </option>
                        );
                      })}
                    </>
                  )}
                </select>
              </ValidatedField>

              <ValidatedField label="Sala (automática)">
                <input
                  type="text"
                  readOnly
                  value={
                    selectedRealTurma
                      ? `${selectedRealTurma.turma.salaNome} (${selectedRealTurma.turma.turno})`
                      : 'Definida pela turma'
                  }
                  className="w-full h-11 px-3.5 rounded-[14px] bg-[#FBFBFD] border border-[#E8E8ED] text-[13.5px] font-medium text-[#383B42] cursor-default select-none"
                />
              </ValidatedField>
            </div>

            {/* Aviso inline quando não há nenhuma turma real criada para a classe */}
            {realTurmaOptions.length === 0 && (
              <div className="rounded-[18px] bg-[#FBFBFD] ring-1 ring-[#E8E8ED] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-[#383B42] font-medium">
                  <SigreIcon name="info" size={16} className="text-[#f75142] shrink-0" />
                  <span>Nenhuma turma criada para {classeEtapaModulo}</span>
                </div>
                {canManageTurmas && (
                  <button
                    type="button"
                    onClick={() => setInlineCreateTurmaOpen(true)}
                    className="h-8 px-4 rounded-full bg-[#f75142] hover:brightness-95 text-white text-xs font-semibold cursor-pointer transition-all"
                  >
                    Criar turma
                  </button>
                )}
              </div>
            )}

            {/* Aviso inline quando TODAS as turmas da classe atingiram o limite */}
            {realTurmaOptions.length > 0 && allRealTurmasFull && (
              <div className="rounded-[18px] bg-[#f75142]/[0.07] ring-1 ring-[#f75142]/25 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-[#232529] font-semibold">
                  <SigreIcon name="warning" size={16} className="text-[#f75142] shrink-0" />
                  <span>
                    Todas as {realTurmaOptions.length} turmas de {classeEtapaModulo} atingiram o limite
                  </span>
                </div>
                {canManageTurmas && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setInlineCreateTurmaOpen(true)}
                      className="h-8 px-3.5 rounded-full bg-[#f75142] hover:brightness-95 text-white text-xs font-semibold cursor-pointer"
                    >
                      Criar nova turma
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const first = realTurmaOptions[0];
                        if (first) {
                          setInlineCapTurmaId(first.turma.id);
                          setInlineCapValue(String(first.maxCapacity + 5));
                          setInlineCapReason('');
                          setInlineCapError(null);
                          setInlineCapacityOpen(true);
                        }
                      }}
                      className="h-8 px-3.5 rounded-full bg-white hover:bg-[#F2F2F7] text-[#232529] ring-1 ring-[#E8E8ED] text-xs font-semibold cursor-pointer"
                    >
                      Aumentar limite
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Cartão inteligente de sugestão de classe por idade */}
          {ageSuggestion && suggestionDismissedForDate !== dataNascimento && (
            <div className="md:col-span-2 lg:col-span-3 bg-[#F2F2F7] rounded-[16px] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
                <span className="font-semibold text-[#232529] tabular-nums">
                  {ageSuggestion.age} {ageSuggestion.age === 1 ? 'ano' : 'anos'}
                </span>
                {appliedSuggestionLabel ? (
                  <span className="inline-flex items-center gap-1.5 text-[#383B42] font-medium">
                    <SigreIcon name="check_circle" size={16} filled className="text-[#6E6E73]" hoverEffect="none" />
                    <span>{appliedSuggestionLabel} aplicada</span>
                  </span>
                ) : (
                  <span className="text-[#383B42]">
                    Sugestão: <strong className="font-semibold text-[#232529]">{ageSuggestion.suggestedClass}</strong>
                  </span>
                )}
              </div>
              {!appliedSuggestionLabel && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const targetModality = ageSuggestion.preferredModality || tipoEscolaModalidade;
                      if (ageSuggestion.preferredModality) {
                        setTipoEscolaModalidade(ageSuggestion.preferredModality);
                        if (!isCiclo2Modality(ageSuggestion.preferredModality)) {
                          setCursosCiclo2([]);
                        }
                      }
                      const targetCfg = STUDENT_MODALITIES_CATALOG.find((m) => m.key === targetModality);
                      const targetOptions = getDynamicEtapasForModality(
                        targetModality,
                        targetCfg?.etapasOuClasses || selectedModalityConfig.etapasOuClasses
                      );
                      const targetOpt = targetOptions.find(
                        (o) =>
                          o.toLowerCase() === ageSuggestion.suggestedClass.toLowerCase() ||
                          o.toLowerCase().includes(ageSuggestion.suggestedClass.toLowerCase())
                      );
                      setClasseEtapaModulo(targetOpt || targetOptions[0] || ageSuggestion.suggestedClass);
                      setAppliedSuggestionLabel(targetOpt || ageSuggestion.suggestedClass);
                      setHighlightClasse(false);
                      clearErr('classeEtapaModulo');
                    }}
                    className="h-8 px-4 rounded-full bg-[#f75142] hover:brightness-95 text-white text-[12.5px] font-semibold transition cursor-pointer"
                  >
                    Sim
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSuggestionDismissedForDate(dataNascimento);
                      setHighlightClasse(true);
                      requestAnimationFrame(() => {
                        classeSelectRef.current?.focus();
                      });
                    }}
                    className="h-8 px-4 rounded-full bg-white text-[#232529] hover:bg-[#E8E8ED] text-[12.5px] font-medium transition cursor-pointer"
                  >
                    Mudar classe
                  </button>
                </div>
              )}
            </div>
          )}

          {!isSchoolLocked && (
            <ValidatedField
              label="Escola"
              required
              isSelect
              error={fieldErrors.escola}
              className="md:col-span-2 lg:col-span-3"
            >
              <select
                data-student-field="escola"
                value={selectedSchoolId || ''}
                onChange={(e) => {
                  const found = selectableSchools.find((s) => s.id === e.target.value);
                  if (found) handleSelectSchoolFromSystem(found);
                  clearErr('escola');
                }}
                className={validatedSelectClass(fieldErrors.escola ? 'invalid' : 'idle')}
              >
                {selectableSchools.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {normalizeSchoolDisplay(sc.name)}
                  </option>
                ))}
              </select>
            </ValidatedField>
          )}

          <ValidatedField
            label="Encarregado"
            required
            error={fieldErrors.encarregado}
            valid={validation.fieldState('encarregado', Boolean(encarregado.trim())) === 'valid'}
          >
            <input
              type="text"
              data-student-field="encarregado"
              value={encarregado}
              onBlur={() => validation.handleBlur('encarregado', () => validateSingleField('encarregado'))}
              onChange={(e) => {
                const v = e.target.value;
                setEncarregado(v);
                validation.handleChangeRevalidate('encarregado', () => validateSingleField('encarregado', v));
              }}
              className={validatedInputClass(validation.fieldState('encarregado', Boolean(encarregado.trim())))}
            />
          </ValidatedField>

          <ValidatedField
            label="Telefone do encarregado"
            error={fieldErrors.telefone}
            valid={validation.fieldState('telefone', Boolean(telefone.trim())) === 'valid'}
          >
            <input
              type="tel"
              data-student-field="telefone"
              value={telefone}
              onBlur={() => {
                const formatted = formatAngolaPhoneDisplay(telefone);
                if (formatted !== telefone) setTelefone(formatted);
                validation.handleBlur('telefone', () => validateSingleField('telefone', formatted));
              }}
              onChange={(e) => {
                const v = e.target.value;
                setTelefone(v);
                validation.handleChangeRevalidate('telefone', () => validateSingleField('telefone', v));
              }}
              placeholder="+244 9XX XXX XXX"
              className={validatedInputClass(validation.fieldState('telefone', Boolean(telefone.trim())), 'font-mono')}
            />
          </ValidatedField>
        </div>

        {/* Acordeão discreto: Mais dados */}
        <div className="rounded-[20px] bg-[#FBFBFD] overflow-hidden">
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-expanded={moreOpen}
            className="w-full px-4 py-3.5 flex items-center justify-between text-[13px] font-semibold text-[#383B42] hover:bg-[#F2F2F7]/70 transition cursor-pointer"
          >
            <span>Mais dados</span>
            <SigreIcon
              name="expand_more"
              size={18}
              hoverEffect="none"
              className={`text-[#6E6E73] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${moreOpen ? 'rotate-180 text-[#f75142]' : ''}`}
            />
          </button>

          <SmoothCollapse open={moreOpen}>
            <div className="px-4 pb-5 pt-2 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 border-t border-[#E8E8ED]">
              <ValidatedField label="Tipo de documento" isSelect>
                <select
                  value={tipoDocumento}
                  onChange={(e) => setTipoDocumento(e.target.value as StudentDocumentType)}
                  className={validatedSelectClass()}
                >
                  <option value="BI">Bilhete de Identidade</option>
                  <option value="Cedula">Cédula Pessoal</option>
                  <option value="Assento">Assento de Nascimento</option>
                  <option value="sem Documento">Sem documento</option>
                </select>
              </ValidatedField>

              <ValidatedField
                label="N.º de B.I. / Cédula"
                error={fieldErrors.numeroDocumento || (liveDocumentConflict ? 'Já registado' : undefined)}
                valid={validation.fieldState('numeroDocumento', Boolean(numeroDocumento.trim()) && !liveDocumentConflict) === 'valid'}
              >
                <input
                  type="text"
                  data-student-field="numeroDocumento"
                  value={numeroDocumento}
                  disabled={tipoDocumento === 'sem Documento'}
                  onBlur={() => validation.handleBlur('numeroDocumento', () => validateSingleField('numeroDocumento'))}
                  onChange={(e) => {
                    const v = e.target.value.toUpperCase();
                    setNumeroDocumento(v);
                    validation.handleChangeRevalidate('numeroDocumento', () => validateSingleField('numeroDocumento', v));
                  }}
                  className={validatedInputClass(
                    fieldErrors.numeroDocumento || liveDocumentConflict
                      ? 'invalid'
                      : validation.fieldState('numeroDocumento', Boolean(numeroDocumento.trim())),
                    'font-mono uppercase disabled:opacity-50'
                  )}
                />
              </ValidatedField>

              <div>
                <label className={LABEL_CLASS}>Turno</label>
                <SelectWrap>
                  <select
                    value={turno}
                    onChange={(e) => setTurno(e.target.value as 'Manhã' | 'Tarde' | 'Noite' | 'Integral')}
                    className={SELECT_CLASS}
                  >
                    <option value="Manhã">Manhã</option>
                    <option value="Tarde">Tarde</option>
                    <option value="Noite">Noite</option>
                    <option value="Integral">Integral</option>
                  </select>
                </SelectWrap>
              </div>

              <div>
                <label className={LABEL_CLASS}>Parentesco</label>
                <SelectWrap>
                  <select
                    value={parentescoEncarregado}
                    onChange={(e) => setParentescoEncarregado(e.target.value)}
                    className={SELECT_CLASS}
                  >
                    <option value="Mãe">Mãe</option>
                    <option value="Pai">Pai</option>
                    <option value="Avó/Avô">Avó/Avô</option>
                    <option value="Tia/Tio">Tia/Tio</option>
                    <option value="Outro">Outro</option>
                  </select>
                </SelectWrap>
              </div>

              <div>
                <label className={LABEL_CLASS}>Telefone alternativo</label>
                <input
                  type="tel"
                  value={telefoneAlternativo}
                  onChange={(e) => setTelefoneAlternativo(e.target.value)}
                  placeholder="+244 9XX XXX XXX"
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>

              <div>
                <ValidatedField label="Província" hasCustomChevron>
                  <SigreLocationSelect
                    kind="provincia"
                    value={provincia}
                    onChange={handleProvinceChange}
                    aria-label="Província de residência"
                  />
                </ValidatedField>
              </div>

              <div>
                <ValidatedField label="Município" hasCustomChevron>
                  <SigreLocationSelect
                    kind="municipio"
                    province={provincia}
                    value={municipio}
                    onChange={handleMunicipalityChange}
                    aria-label="Município de residência"
                  />
                </ValidatedField>
              </div>

              <div className="sm:col-span-2">
                <ValidatedField label="Morada (Bairro)" hasCustomChevron>
                  <SigreLocationSelect
                    kind="bairro"
                    province={provincia}
                    municipality={municipio}
                    value={endereco}
                    onChange={setEndereco}
                    aria-label="Morada ou Bairro do aluno"
                  />
                </ValidatedField>
              </div>

              <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <SigreCheckbox
                  checked={albinismo}
                  onChange={setAlbinismo}
                  label="Albinismo"
                />
                <SigreCheckbox
                  checked={temNecessidadesEspeciais}
                  onChange={setTemNecessidadesEspeciais}
                  label="Necessidades especiais"
                />
                <SigreCheckbox
                  checked={alunoRepetente}
                  onChange={setAlunoRepetente}
                  label="Repetente"
                />
                <SigreCheckbox
                  checked={transferido}
                  onChange={setTransferido}
                  label="Transferido"
                />
              </div>

              {transferido && (
                <div className="sm:col-span-2">
                  <label className={LABEL_CLASS}>Escola de origem</label>
                  <input
                    type="text"
                    value={escolaOrigem}
                    onChange={(e) => setEscolaOrigem(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
              )}

              {temNecessidadesEspeciais && (
                <div className="sm:col-span-2">
                  <label className={LABEL_CLASS}>Tipos de deficiência</label>
                  <div className="flex flex-wrap gap-2">
                    {DISABILITY_TYPES_OPTIONS.map((opt) => {
                      const active = selectedDisabilities.includes(opt);
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => handleToggleDisability(opt)}
                          className={`px-3 py-1.5 rounded-full text-[12px] font-medium transition cursor-pointer ${
                            active
                              ? 'bg-[#f75142] text-white'
                              : 'bg-[#F2F2F7] text-[#383B42] hover:bg-[#E8E8ED]'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label htmlFor={photoInputId} className={LABEL_CLASS}>
                  Fotografia
                </label>
                <input
                  ref={fileInputRef}
                  id={photoInputId}
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full h-11 px-3.5 rounded-[14px] bg-[#F2F2F7] text-[13px] text-[#383B42] hover:bg-[#E8E8ED] transition flex items-center gap-2 cursor-pointer"
                >
                  <SigreIcon name="photo_camera" size={18} className="text-[#6E6E73]" />
                  <span className="truncate">{foto ? 'Alterar fotografia' : 'Anexar fotografia'}</span>
                </button>
              </div>

              <div>
                <label htmlFor={docInputId} className={LABEL_CLASS}>
                  Anexo do documento
                </label>
                <input
                  ref={docInputRef}
                  id={docInputId}
                  type="file"
                  accept="image/*,.pdf"
                  onChange={handleDocUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => docInputRef.current?.click()}
                  className="w-full h-11 px-3.5 rounded-[14px] bg-[#F2F2F7] text-[13px] text-[#383B42] hover:bg-[#E8E8ED] transition flex items-center gap-2 cursor-pointer"
                >
                  <SigreIcon name="attach_file" size={18} className="text-[#6E6E73]" />
                  <span className="truncate">{anexoDocumentoNome || 'Anexar ficheiro'}</span>
                </button>
              </div>

              <div className="sm:col-span-2">
                <label className={LABEL_CLASS}>Observações</label>
                <SigreAutoTextarea
                  minRows={2}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  placeholder="Anotações adicionais sobre o aluno..."
                  className="bg-[#F2F2F7] border-0 focus:ring-4 focus:ring-[#232529]/[0.06]"
                />
              </div>
            </div>
          </SmoothCollapse>
        </div>
      </form>

      {/* Atalho inline: Criar Turma sem perder os dados já preenchidos do aluno */}
      <RoomRegistrationModal
        isOpen={inlineCreateTurmaOpen}
        onClose={() => setInlineCreateTurmaOpen(false)}
        onSuccess={(payload) => {
          setStructureRefreshTick((v) => v + 1);
          if (payload?.turma?.id) {
            setSelectedTurmaId(payload.turma.id);
            setTurma(payload.turma.nome);
            setSala(payload.turma.salaNome);
            setTurno(payload.turma.turno);
          }
          setSubmitError(null);
        }}
        schoolName={activeStructureSchoolName}
        schoolId={activeStructureSchoolId}
        currentUser={effectiveUser}
        initialMode="turma_only"
        prefillModalidade={tipoEscolaModalidade}
        prefillClasse={classeEtapaModulo}
        prefillCurso={isCiclo2Modality(tipoEscolaModalidade) ? cursosCiclo2[0] || '' : ''}
        existingRooms={schoolRoomsPool}
        existingTurmas={schoolTurmasPool}
      />

      {/* Atalho inline: Aumentar limite de turma lotada (> 45) */}
      <ModalShell
        isOpen={inlineCapacityOpen}
        onClose={() => setInlineCapacityOpen(false)}
        size="sm"
        icon="tune"
        title="Aumentar Limite da Turma"
        subtitle={classeEtapaModulo}
        footer={
          <div className="w-full flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setInlineCapacityOpen(false)}
              className="h-10 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#383B42] text-xs font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <ActionProgressButton
              type="button"
              isLoading={isSavingInlineCap}
              label="Guardar limite"
              loadingLabel="A guardar..."
              icon="check"
              onClick={async () => {
                setInlineCapError(null);
                const capNum = Math.round(Number(inlineCapValue));
                if (!inlineCapTurmaId) {
                  setInlineCapError('Seleccione a turma.');
                  return;
                }
                if (!Number.isFinite(capNum) || capNum < 1 || capNum > 300) {
                  setInlineCapError('Informe um limite válido entre 1 e 300.');
                  return;
                }
                if (capNum > DEFAULT_TURMA_CAPACITY && inlineCapReason.trim().length < 4) {
                  setInlineCapError('Indique uma justificação curta para aumentar acima de 45.');
                  return;
                }
                setIsSavingInlineCap(true);
                showGlobalSaveSpinner('A actualizar limite...');
                try {
                  const res = await updateTurmaCapacityConfirmed({
                    turmaId: inlineCapTurmaId,
                    newCapacity: capNum,
                    reason: inlineCapReason.trim() || 'Ajuste de lotação na matrícula',
                    user: effectiveUser,
                  });
                  if (!res.ok) {
                    setInlineCapError(res.error || 'Erro ao actualizar limite.');
                    return;
                  }
                  setStructureRefreshTick((v) => v + 1);
                  setSelectedTurmaId(inlineCapTurmaId);
                  setSubmitError(null);
                  showGlobalSaveToast('success', `Limite actualizado para ${capNum} alunos.`);
                  setInlineCapacityOpen(false);
                } finally {
                  setIsSavingInlineCap(false);
                  hideGlobalSaveSpinner();
                }
              }}
            />
          </div>
        }
      >
        <div className="space-y-4">
          <ValidatedField label="Turma" htmlFor="std-inline-cap-turma" isSelect required>
            <select
              id="std-inline-cap-turma"
              value={inlineCapTurmaId}
              onChange={(e) => setInlineCapTurmaId(e.target.value)}
              className={validatedSelectClass()}
            >
              {realTurmaOptions.map((o) => (
                <option key={o.turma.id} value={o.turma.id}>
                  {o.turma.nome} — {o.turma.salaNome}, {o.turma.turno} ({o.activeCount}/{o.maxCapacity})
                </option>
              ))}
            </select>
          </ValidatedField>
          <ValidatedField
            label="Novo limite máximo"
            htmlFor="std-inline-cap-val"
            required
            error={inlineCapError || undefined}
          >
            <input
              id="std-inline-cap-val"
              type="number"
              min={1}
              max={300}
              value={inlineCapValue}
              onChange={(e) => setInlineCapValue(e.target.value)}
              className={validatedInputClass(undefined, 'tabular-nums')}
            />
          </ValidatedField>
          <ValidatedField
            label="Justificação curta"
            htmlFor="std-inline-cap-reason"
            required={Number(inlineCapValue) > DEFAULT_TURMA_CAPACITY}
          >
            <input
              id="std-inline-cap-reason"
              type="text"
              placeholder="Ex.: Autorização excepcional da direcção"
              value={inlineCapReason}
              onChange={(e) => setInlineCapReason(e.target.value)}
              className={validatedInputClass()}
            />
          </ValidatedField>
        </div>
      </ModalShell>
    </ModalShell>
  );
};
