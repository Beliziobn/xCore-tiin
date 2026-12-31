import React, { Suspense, useState, useId, useRef, useEffect, useMemo } from 'react';
import { SigreIcon } from '../ui/SigreIcon';
import { ModalShell, ActionProgressButton, StatusPill } from '../ui/SigrePrimitives';
import { SigreDatePicker } from '../ui/SigreDatePicker';
import { SmoothCollapse } from '../ui/SmoothCollapse';
import { SigreLocationSelect } from '../ui/SigreLocationSelect';
import { SigreCheckbox } from '../ui/SigreCheckbox';
import { SigreAutoTextarea } from '../ui/SigreAutoTextarea';
import {
  EducationLevelPicker,
  type SingleLevelSelection,
} from '../ui/EducationLevelPicker';
import {
  autoStandardizeAngolaPhoneOnChange,
  normalizeAngolaPhoneInput,
} from '../../utils/smartFieldHelpers';
import { AngolaPhoneLiveGuide } from '../ui/SmartFieldGuides';
import {
  getDisciplinasFor5And6ByRegime,
  getRegimePedagogicoShortLabel,
  getSuggestedEducationForAge,
  II_CICLO_COURSES,
  isFifthOrSixthClass,
  mapEducationLevelToModalidadeKey,
  normalizeLegacyEducationLevel,
  type RegimePedagogico,
} from '../../data/educationStructure';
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
import { ModalLoadingSkeleton } from '../common/ViewSkeletons';
import { lazyWithChunkRetry } from '../../utils/runtimeRecovery';
import { loadBoletimMatriculaModal } from '../../utils/routePrefetch';

const BoletimMatriculaModal = lazyWithChunkRetry(loadBoletimMatriculaModal);
import {
  DEFAULT_ANO_LECTIVO,
  DEFAULT_TURMA_CAPACITY,
  buildDeterministicRoomId,
  buildDeterministicTurmaId,
  canManageSchoolStructureAndPautas,
  enrollStudentWithCapacityGuard,
  fetchRealRoomsAndTurmas,
  getCachedRealRooms,
  getCachedRealTurmas,
  getNextLogicalTurmaDesignacao,
  getRealTurmasWithOccupancy,
  getSharedRoomNotice,
  normalizeDesignacao,
  saveRealRoomConfirmed,
  saveRealTurmaConfirmed,
  updateTurmaCapacityConfirmed,
  type RealSchoolRoom,
  type RealSchoolTurma,
  type RealTurmaWithOccupancy,
  type RealTurno,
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
  'w-full h-11 px-3.5 rounded-[14px] bg-[#F3F5F8] border-0 text-[14px] text-[#232529] placeholder:text-[#6E6E73]/70 focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#232529]/[0.06] transition';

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

type StudentFormFieldKey =
  | 'nomeCompleto'
  | 'genero'
  | 'dataNascimento'
  | 'numeroDocumento'
  | 'escola'
  | 'classeEtapaModulo'
  | 'turma'
  | 'encarregado'
  | 'parentescoEncarregado'
  | 'telefone'
  | 'provincia'
  | 'municipio'
  | 'escolaOrigem'
  | 'tiposDeficiencia';

const isNoDocumentPlaceholder = (raw?: string | null): boolean => {
  const norm = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (!norm) return true;
  return (
    norm === 'sem documento' ||
    norm === 'sem bi' ||
    norm === 'nao possui' ||
    norm === 'n/a' ||
    norm === 'na' ||
    norm === '-' ||
    norm === '—' ||
    norm.startsWith('pendente')
  );
};

const normalizeStudentDocType = (
  rawType?: string | null,
  rawNumber?: string | null,
  hasDocsFlag?: boolean
): StudentDocumentType => {
  const norm = String(rawType || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (
    norm === 'sem documento' ||
    norm === 'sem bi' ||
    norm.includes('sem documento') ||
    norm.includes('pendente') ||
    norm.includes('nao possui')
  ) {
    return 'sem Documento';
  }
  if (hasDocsFlag === false && isNoDocumentPlaceholder(rawNumber)) {
    return 'sem Documento';
  }
  if (norm.includes('cedul')) return 'Cedula pessoal';
  if (norm.includes('assent')) return 'Assento';
  if (norm.includes('passaport')) return 'Passaporte';
  if (norm === 'bi' || norm === 'b.i.' || norm.includes('bilhete')) return 'BI';
  if (isNoDocumentPlaceholder(rawNumber)) return 'sem Documento';
  return 'BI';
};

const getDocumentNumberMeta = (docType: StudentDocumentType) => {
  switch (docType) {
    case 'sem Documento':
      return {
        label: 'N.º do documento',
        placeholder: 'Dispensado (sem documento)',
        hint: 'Dispensado — aluno registado sem documento',
        required: false,
      };
    case 'BI':
      return {
        label: 'N.º do B.I.',
        placeholder: 'Ex.: 000000000LA000',
        hint: 'Obrigatório por ter seleccionado B.I. (9 dígitos + 2 letras + 3 dígitos)',
        required: true,
      };
    case 'Cedula pessoal':
    case 'Cédula':
      return {
        label: 'N.º da Cédula Pessoal',
        placeholder: 'Ex.: CP-123456',
        hint: 'Obrigatório por ter seleccionado Cédula Pessoal',
        required: true,
      };
    case 'Assento':
      return {
        label: 'N.º do Assento de Nascimento',
        placeholder: 'Ex.: AN-2024-001',
        hint: 'Obrigatório por ter seleccionado Assento de Nascimento',
        required: true,
      };
    case 'Passaporte':
      return {
        label: 'N.º do Passaporte',
        placeholder: 'Ex.: N0000000',
        hint: 'Obrigatório por ter seleccionado Passaporte',
        required: true,
      };
  }
};

interface StudentRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (studentData: StudentRegistrationData) => void | { ok: boolean; error?: string } | Promise<void | { ok: boolean; error?: string }>;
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
  const formRef = useRef<HTMLFormElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const keepOpenForNextRef = useRef(false);
  const [batchEnrolledCount, setBatchEnrolledCount] = useState(0);

  const [schoolRefreshTick, setSchoolRefreshTick] = useState(0);
  useEffect(() => {
    if (!isOpen) {
      setBatchEnrolledCount(0);
      keepOpenForNextRef.current = false;
      return;
    }
    const hasSchoolsCached =
      (propSchools && propSchools.length > 0) || getRegisteredSchoolsFromStorage().length > 0;
    if (!hasSchoolsCached) {
      syncSchoolsFromServer()
        .then(() => setSchoolRefreshTick((t) => t + 1))
        .catch(() => {});
    }
    let syncTimer: number | null = null;
    const handleSync = () => {
      if (syncTimer !== null) window.clearTimeout(syncTimer);
      syncTimer = window.setTimeout(() => {
        syncTimer = null;
        setSchoolRefreshTick((t) => t + 1);
      }, 160);
    };
    window.addEventListener('sigre-data-synced', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      if (syncTimer !== null) window.clearTimeout(syncTimer);
      window.removeEventListener('sigre-data-synced', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, [isOpen, propSchools]);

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
  const moreSectionRef = useRef<HTMLDivElement>(null);
  const [registeredStudentForBoletim, setRegisteredStudentForBoletim] = useState<StudentRegistrationData | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [suggestionDismissedForDate, setSuggestionDismissedForDate] = useState<string>('');
  const [appliedSuggestionLabel, setAppliedSuggestionLabel] = useState<string>('');
  const [highlightClasse, setHighlightClasse] = useState(false);
  const classeSelectRef = useRef<HTMLSelectElement>(null);
  const validation = useFormValidation<StudentFormFieldKey>();
  const prevIsOpenRef = useRef(false);
  const hasInitializedOpenSessionRef = useRef(false);

  // Core state
  const [nomeCompleto, setNomeCompleto] = useState(initialData?.nomeCompleto || initialData?.name || '');
  const [tipoDocumento, setTipoDocumento] = useState<StudentDocumentType>(() =>
    initialData
      ? normalizeStudentDocType(
          initialData.tipoDocumento || (initialData as any).documentType,
          initialData.numeroDocumento,
          initialData.possuiDocumento ?? (initialData as any).hasDocuments
        )
      : 'BI'
  );
  const [numeroDocumento, setNumeroDocumento] = useState(() => {
    if (!initialData) return '';
    const normType = normalizeStudentDocType(
      initialData.tipoDocumento || (initialData as any).documentType,
      initialData.numeroDocumento,
      initialData.possuiDocumento ?? (initialData as any).hasDocuments
    );
    if (normType === 'sem Documento' || isNoDocumentPlaceholder(initialData.numeroDocumento)) {
      return '';
    }
    return String(initialData.numeroDocumento || '').trim();
  });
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

  const [nivelSelection, setNivelSelection] = useState<SingleLevelSelection | null>(() => {
    if (initialData) {
      const initReg =
        (initialData as any).regimePedagogico || (initialData as any).regime_pedagogico;
      const norm = normalizeLegacyEducationLevel({
        levelId: (initialData as any).nivelEnsino,
        modalidade: initialData.tipoEscolaModalidade,
        classe: initialData.classeEtapaModulo || initialData.classe,
        optionId: (initialData as any).opcaoNivel || initialData.cursosCiclo2?.[0] || initialData.classeEtapaModulo || initialData.classe,
        curso: initialData.cursosCiclo2?.[0],
        regimeClasse:
          initReg === 'MONODOCENCIA_ASSISTIDA' || initReg === 'monodocencia_coadjuvada'
            ? 'monodocencia_coadjuvada'
            : undefined,
      });
      return {
        levelId: norm.levelId,
        optionId: norm.optionId,
        classe: norm.classe,
        curso: norm.curso,
      };
    }
    return null;
  });

  const [classeEtapaModulo, setClasseEtapaModulo] = useState<string>(() => {
    if (initialData) {
      return initialData.classeEtapaModulo || initialData.classe || defaultGradeClass || '1.ª Classe';
    }
    return '';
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
  const [quickTurmaRoomId, setQuickTurmaRoomId] = useState<string>('');
  const [quickTurmaNewRoomName, setQuickTurmaNewRoomName] = useState<string>('Sala 1');
  const [quickTurmaTurno, setQuickTurmaTurno] = useState<RealTurno>('Manhã');
  const [quickTurmaError, setQuickTurmaError] = useState<string | null>(null);
  const [isSavingQuickTurma, setIsSavingQuickTurma] = useState(false);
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

    let debounceTimer: number | null = null;
    const handleStructureSync = () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        setStructureRefreshTick((v) => v + 1);
      }, 160);
    };
    window.addEventListener('sigre-school-structure-updated', handleStructureSync);
    window.addEventListener('ucore-students-updated', handleStructureSync);
    return () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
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

  const selectedRegime56 = useMemo<RegimePedagogico | undefined>(() => {
    if (!isFifthOrSixthClass(classeEtapaModulo)) return undefined;
    if (nivelSelection?.levelId === 'primario_monodocencia_assistida') {
      return 'MONODOCENCIA_ASSISTIDA';
    }
    if ((initialData as any)?.regimePedagogico === 'MONODOCENCIA_ASSISTIDA' && !nivelSelection) {
      return 'MONODOCENCIA_ASSISTIDA';
    }
    return 'REGIME_REGULAR';
  }, [classeEtapaModulo, nivelSelection, initialData]);

  const realTurmaOptions = useMemo<RealTurmaWithOccupancy[]>(() => {
    if (!activeStructureSchoolName || !classeEtapaModulo) return [];
    return getRealTurmasWithOccupancy({
      schoolId: activeStructureSchoolId,
      schoolName: activeStructureSchoolName,
      anoLectivo: DEFAULT_ANO_LECTIVO,
      modalidade: tipoEscolaModalidade,
      classe: classeEtapaModulo,
      curso: isCiclo2Modality(tipoEscolaModalidade) ? cursosCiclo2[0] || '' : '',
      regimePedagogico: selectedRegime56,
      nivelEnsino: nivelSelection?.levelId,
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
    selectedRegime56,
    nivelSelection?.levelId,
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

  const confirmedSchoolRooms = useMemo<RealSchoolRoom[]>(() => {
    return schoolRoomsPool
      .filter((r) => !r.salaPendenteConfirmacao && r.estado !== 'inactiva')
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt', { numeric: true }));
  }, [schoolRoomsPool]);

  const logicalNextTurma = useMemo(() => {
    if (!activeStructureSchoolName || !classeEtapaModulo) {
      return {
        nextDesignacao: 'A',
        nextTurmaName: 'Turma A',
        existingForClass: [] as RealSchoolTurma[],
        isFirstTurma: true,
      };
    }
    return getNextLogicalTurmaDesignacao({
      schoolId: activeStructureSchoolId,
      schoolName: activeStructureSchoolName,
      anoLectivo: DEFAULT_ANO_LECTIVO,
      modalidade: tipoEscolaModalidade,
      classe: classeEtapaModulo,
      curso: isCiclo2Modality(tipoEscolaModalidade) ? cursosCiclo2[0] || '' : '',
      regimePedagogico: selectedRegime56,
      nivelEnsino: nivelSelection?.levelId,
      turmasPool: schoolTurmasPool,
    });
  }, [
    activeStructureSchoolId,
    activeStructureSchoolName,
    tipoEscolaModalidade,
    classeEtapaModulo,
    cursosCiclo2,
    selectedRegime56,
    nivelSelection?.levelId,
    schoolTurmasPool,
  ]);

  const quickTurmaSharedNotice = useMemo(() => {
    if (!inlineCreateTurmaOpen || !quickTurmaRoomId || quickTurmaRoomId === '__new__') return null;
    return getSharedRoomNotice({
      salaId: quickTurmaRoomId,
      turno: quickTurmaTurno,
      schoolId: activeStructureSchoolId,
      schoolName: activeStructureSchoolName,
      turmasPool: schoolTurmasPool,
      roomsPool: schoolRoomsPool,
    });
  }, [
    inlineCreateTurmaOpen,
    quickTurmaRoomId,
    quickTurmaTurno,
    activeStructureSchoolId,
    activeStructureSchoolName,
    schoolTurmasPool,
    schoolRoomsPool,
  ]);

  const openQuickCreateTurma = () => {
    setQuickTurmaError(null);
    if (confirmedSchoolRooms.length > 0) {
      setQuickTurmaRoomId(confirmedSchoolRooms[0].id);
      setQuickTurmaNewRoomName(`Sala ${confirmedSchoolRooms.length + 1}`);
    } else {
      setQuickTurmaRoomId('__new__');
      setQuickTurmaNewRoomName('Sala 1');
    }
    setQuickTurmaTurno(
      turno === 'Tarde' ? 'Tarde' : turno === 'Noite' ? 'Noite' : 'Manhã'
    );
    setInlineCreateTurmaOpen(true);
  };

  const handleQuickCreateLogicalTurma = async () => {
    setQuickTurmaError(null);
    if (!activeStructureSchoolName) {
      setQuickTurmaError('Seleccione primeiro a escola antes de criar a turma.');
      return;
    }
    if (!classeEtapaModulo) {
      setQuickTurmaError('Seleccione primeiro a classe, etapa ou módulo.');
      return;
    }

    const isCreatingNewRoom = !quickTurmaRoomId || quickTurmaRoomId === '__new__';
    const trimmedNewRoom = quickTurmaNewRoomName.trim();
    if (isCreatingNewRoom && !trimmedNewRoom) {
      setQuickTurmaError('Indique a que sala esta turma pertence (ex.: Sala 1).');
      return;
    }

    const effectiveCurso = isCiclo2Modality(tipoEscolaModalidade) ? cursosCiclo2[0] || '' : '';
    const nextLetter = logicalNextTurma.nextDesignacao;
    const nextName = logicalNextTurma.nextTurmaName;

    setIsSavingQuickTurma(true);
    showGlobalSaveSpinner(`A criar ${nextName} (${classeEtapaModulo})...`);
    try {
      let targetRoom: RealSchoolRoom | undefined;

      if (isCreatingNewRoom) {
        const roomDisplay = /^\d+$/.test(trimmedNewRoom) ? `Sala ${trimmedNewRoom}` : trimmedNewRoom;
        const existingSameName = confirmedSchoolRooms.find(
          (r) => r.nome.trim().toLowerCase() === roomDisplay.toLowerCase()
        );
        if (existingSameName) {
          targetRoom = existingSameName;
        } else {
          const roomId = buildDeterministicRoomId(
            activeStructureSchoolId,
            activeStructureSchoolName,
            DEFAULT_ANO_LECTIVO,
            roomDisplay
          );
          const roomRes = await saveRealRoomConfirmed({
            id: roomId,
            schoolId: activeStructureSchoolId || undefined,
            schoolName: activeStructureSchoolName,
            anoLectivo: DEFAULT_ANO_LECTIVO,
            nome: roomDisplay,
            numero: roomDisplay,
            tipo: 'Regular',
            salaPendenteConfirmacao: false,
            estado: 'activa',
          });
          if (!roomRes.ok || !roomRes.data) {
            setQuickTurmaError(roomRes.error || 'Não foi possível guardar a sala no banco de dados.');
            return;
          }
          targetRoom = roomRes.data;
        }
      } else {
        targetRoom = schoolRoomsPool.find((r) => r.id === quickTurmaRoomId);
        if (!targetRoom) {
          setQuickTurmaError('A sala seleccionada não foi encontrada. Tente novamente.');
          return;
        }
      }

      const turmaId = buildDeterministicTurmaId({
        schoolId: activeStructureSchoolId,
        schoolName: activeStructureSchoolName,
        anoLectivo: DEFAULT_ANO_LECTIVO,
        modalidade: tipoEscolaModalidade,
        classe: classeEtapaModulo,
        curso: effectiveCurso,
        designacao: nextLetter,
        turno: quickTurmaTurno,
        regimePedagogico: selectedRegime56,
        nivelEnsino: nivelSelection?.levelId,
      });

      const turmaRes = await saveRealTurmaConfirmed({
        id: turmaId,
        schoolId: activeStructureSchoolId || undefined,
        schoolName: activeStructureSchoolName,
        anoLectivo: DEFAULT_ANO_LECTIVO,
        salaId: targetRoom.id,
        salaNome: targetRoom.nome,
        nivelEnsino: nivelSelection?.levelId,
        opcaoNivel: nivelSelection?.optionId,
        ...(selectedRegime56
          ? {
              regimePedagogico: selectedRegime56,
              regime_pedagogico: selectedRegime56,
              disciplinas: getDisciplinasFor5And6ByRegime(selectedRegime56),
            }
          : {}),
        modalidade: tipoEscolaModalidade,
        classe: classeEtapaModulo,
        curso: effectiveCurso,
        designacao: nextLetter,
        turno: quickTurmaTurno,
        capacidadeMaxima: DEFAULT_TURMA_CAPACITY,
        origemReconciliacao: false,
        teacherIds: [],
        teacherNames: [],
        status: 'Ativa',
      });

      if (!turmaRes.ok || !turmaRes.data) {
        setQuickTurmaError(turmaRes.error || 'Não foi possível criar a turma no banco de dados.');
        return;
      }

      const created = turmaRes.data;
      setStructureRefreshTick((v) => v + 1);
      setSelectedTurmaId(created.id);
      setTurma(created.nome);
      setSala(created.salaNome);
      setTurno(created.turno);
      setSubmitError(null);
      setInlineCreateTurmaOpen(false);
      showGlobalSaveToast(
        'success',
        `${created.classe} · ${created.nome} (${created.salaNome}, ${created.turno}) criada e guardada em Minhas Salas.`
      );
    } finally {
      setIsSavingQuickTurma(false);
      hideGlobalSaveSpinner();
    }
  };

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
        setNivelSelection(null);
        setClasseEtapaModulo('');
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
    if (
      (!initialData || !idadeEspecificaNivel) &&
      calculatedAgeData.suggestedFaixa &&
      selectedModalityConfig.agePresets.includes(calculatedAgeData.suggestedFaixa)
    ) {
      setIdadeEspecificaNivel(calculatedAgeData.suggestedFaixa);
    }
  }, [selectedModalityConfig.agePresets, calculatedAgeData.suggestedFaixa, initialData, idadeEspecificaNivel]);

  const hydratedEditSessionRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      hydratedEditSessionRef.current = null;
      return;
    }
    if (initialData) {
      const editSessionKey = String(initialData.id || initialData.codigoMatricula || 'edit');
      if (hydratedEditSessionRef.current === editSessionKey) return;
      hydratedEditSessionRef.current = editSessionKey;
      setNomeCompleto(initialData.nomeCompleto || initialData.name || '');
      const hydratedDocType = normalizeStudentDocType(
        initialData.tipoDocumento || (initialData as any).documentType,
        initialData.numeroDocumento,
        initialData.possuiDocumento ?? (initialData as any).hasDocuments
      );
      setTipoDocumento(hydratedDocType);
      setNumeroDocumento(
        hydratedDocType === 'sem Documento' || isNoDocumentPlaceholder(initialData.numeroDocumento)
          ? ''
          : String(initialData.numeroDocumento || '').trim()
      );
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
      const initReg =
        (initialData as any).regimePedagogico || (initialData as any).regime_pedagogico;
      const normInit = normalizeLegacyEducationLevel({
        levelId: (initialData as any).nivelEnsino,
        modalidade: nextModality,
        classe: rawInitClass,
        optionId: (initialData as any).opcaoNivel || initialData.cursosCiclo2?.[0] || rawInitClass,
        curso: initialData.cursosCiclo2?.[0],
        regimeClasse:
          initReg === 'MONODOCENCIA_ASSISTIDA' || initReg === 'monodocencia_coadjuvada'
            ? 'monodocencia_coadjuvada'
            : undefined,
      });
      setNivelSelection({
        levelId: normInit.levelId,
        optionId: normInit.optionId,
        classe: normInit.classe,
        curso: normInit.curso,
      });
      setClasseEtapaModulo(normInit.classe);
      if (initialData.idadeEspecificaNivel) setIdadeEspecificaNivel(initialData.idadeEspecificaNivel);
      setSelectedDisabilities(initialData.tiposDeficiencia || initialData.deficienciasInclusivas || []);
      setCursosCiclo2(
        normInit.levelId === 'secundario_ii_ciclo'
          ? initialData.cursosCiclo2 && initialData.cursosCiclo2.length > 0
            ? initialData.cursosCiclo2
            : [normInit.curso || II_CICLO_COURSES[0]]
          : []
      );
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
            if (d.tipoDocumento) {
              const normDraftType = normalizeStudentDocType(d.tipoDocumento, d.numeroDocumento);
              setTipoDocumento(normDraftType);
              setNumeroDocumento(
                normDraftType === 'sem Documento' || isNoDocumentPlaceholder(d.numeroDocumento)
                  ? ''
                  : String(d.numeroDocumento || '').trim()
              );
            } else if (d.numeroDocumento && !isNoDocumentPlaceholder(d.numeroDocumento)) {
              setNumeroDocumento(d.numeroDocumento);
            }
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

  const [debouncedDocNumber, setDebouncedDocNumber] = useState<string>(numeroDocumento);

  useEffect(() => {
    if (!isOpen || tipoDocumento === 'sem Documento') {
      setDebouncedDocNumber('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedDocNumber(numeroDocumento);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [isOpen, tipoDocumento, numeroDocumento]);

  const liveDocumentConflict = useMemo<DuplicateStudentIdentificationConflict | null>(() => {
    if (!isOpen || tipoDocumento === 'sem Documento') return null;
    if (isNoDocumentPlaceholder(debouncedDocNumber)) return null;
    const normDoc = normalizeStudentIdentificationNumber(debouncedDocNumber);
    if (!normDoc || normDoc.length < 4) return null;
    const result = checkDuplicateStudentByIdentification({
      numeroDocumento: normDoc,
      tipoDocumento,
      excludeId: initialData?.id,
    });
    return result.isDuplicate ? result : null;
  }, [isOpen, tipoDocumento, debouncedDocNumber, initialData?.id]);

  const clearErr = (key: StudentFormFieldKey) => {
    validation.setFieldError(key, undefined);
  };

  // Mecânica inteligente: idade escolar (MED Angola) → par exacto (levelId, optionId, classe)
  const ageSuggestion = useMemo(() => {
    if (!dataNascimento) return null;
    const birthCheck = validateBirthDate(dataNascimento);
    if (!birthCheck.isValid) return null;
    const age = calculatedAgeData.age;
    if (age <= 0 || age > 100) return null;
    const mapped = getSuggestedEducationForAge(age);
    if (!mapped) return null;
    return {
      age,
      levelId: mapped.levelId,
      optionId: mapped.optionId,
      classe: mapped.classe,
      curso: mapped.curso || '',
      suggestedClass: mapped.displayLabel,
      preferredModality: mapped.modalidadeKey,
    };
  }, [dataNascimento, calculatedAgeData.age]);

  const validateSingleField = (
    key: StudentFormFieldKey,
    overrideValue?: string,
    overrideDocType?: StudentDocumentType
  ): string | undefined => {
    switch (key) {
      case 'nomeCompleto': {
        const v = (overrideValue ?? nomeCompleto).trim();
        if (!v) return 'Campo obrigatório';
        return validateFullName(v).isValid ? undefined : 'Indique nome e apelido completos';
      }
      case 'genero': {
        const v = (overrideValue ?? genero).trim();
        return v ? undefined : 'Seleccione o género';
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
      case 'parentescoEncarregado': {
        const v = (overrideValue ?? parentescoEncarregado).trim();
        return v ? undefined : 'Seleccione o parentesco';
      }
      case 'telefone': {
        const v = (overrideValue ?? telefone).trim();
        if (!v) return 'Telefone do encarregado obrigatório';
        return validateAngolaPhone(v, true).isValid ? undefined : 'Telefone inválido (ex.: +244 9XX XXX XXX)';
      }
      case 'numeroDocumento': {
        const activeDocType = overrideDocType ?? tipoDocumento;
        if (activeDocType === 'sem Documento') return undefined;
        const v = (overrideValue ?? numeroDocumento).trim();
        if (!v || isNoDocumentPlaceholder(v)) {
          return 'Obrigatório para o documento seleccionado (ou escolha «Sem documento»)';
        }
        if (activeDocType === 'BI' && !validateAngolaBI(v).isValid) {
          return 'Formato esperado: 9 dígitos, 2 letras e 3 dígitos';
        }
        if (activeDocType !== 'BI' && v.length < 4) {
          return 'Indique um n.º de documento válido (mín. 4 caracteres)';
        }
        const dup = checkDuplicateStudentByIdentification({
          numeroDocumento: v,
          tipoDocumento: activeDocType,
          excludeId: initialData?.id,
        });
        return dup.isDuplicate ? 'Este documento já está registado noutro aluno' : undefined;
      }
      case 'escola': {
        const v = (overrideValue ?? nomeEscola).trim();
        return v ? undefined : 'Seleccione a escola';
      }
      case 'classeEtapaModulo': {
        const v = (overrideValue ?? classeEtapaModulo).trim();
        if (!v) return 'Seleccione o nível de ensino e a classe';
        if (isCiclo2Modality(tipoEscolaModalidade) && cursosCiclo2.length === 0) {
          return 'Seleccione também o curso do II.º Ciclo';
        }
        return undefined;
      }
      case 'turma': {
        if (!classeEtapaModulo) return 'Seleccione primeiro a classe';
        if (realTurmaOptions.length === 0) return 'Crie uma turma para esta classe antes de matricular';
        if (!selectedRealTurma) return 'Seleccione uma turma disponível';
        const isOwn = Boolean(initialData?.id && selectedRealTurma.turma.id === originalStudentTurmaId);
        if (selectedRealTurma.isFull && !isOwn) {
          return `A ${selectedRealTurma.turma.nome} atingiu o limite (${selectedRealTurma.maxCapacity} alunos)`;
        }
        return undefined;
      }
      case 'provincia': {
        const v = (overrideValue ?? provincia).trim();
        return v ? undefined : 'Seleccione a província';
      }
      case 'municipio': {
        if (!provincia.trim()) return 'Seleccione primeiro a província';
        const v = (overrideValue ?? municipio).trim();
        return v ? undefined : 'Seleccione o município';
      }
      case 'escolaOrigem': {
        if (!transferido) return undefined;
        const v = (overrideValue ?? escolaOrigem).trim();
        return v ? undefined : 'Obrigatório quando o aluno é transferido';
      }
      case 'tiposDeficiencia': {
        if (!temNecessidadesEspeciais) return undefined;
        return selectedDisabilities.length > 0
          ? undefined
          : 'Seleccione pelo menos um tipo de deficiência';
      }
    }
  };

  const handleToggleDisability = (d: StudentTipoDeficiencia) => {
    setSelectedDisabilities((prev) => {
      const next = prev.includes(d) ? prev.filter((item) => item !== d) : [...prev, d];
      if (next.length > 0) clearErr('tiposDeficiencia');
      return next;
    });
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

    const nextErrors: Partial<Record<StudentFormFieldKey, string>> = {};
    const trimmedName = nomeCompleto.trim();
    const isWithoutDoc = tipoDocumento === 'sem Documento';
    const effectiveDocType: StudentDocumentType = isWithoutDoc ? 'sem Documento' : tipoDocumento;
    const trimmedDoc =
      isWithoutDoc || isNoDocumentPlaceholder(numeroDocumento) ? '' : numeroDocumento.trim();

    nextErrors.nomeCompleto = validateSingleField('nomeCompleto', trimmedName);
    nextErrors.genero = validateSingleField('genero', genero);
    nextErrors.dataNascimento = validateSingleField('dataNascimento', dataNascimento);
    nextErrors.numeroDocumento = isWithoutDoc
      ? undefined
      : validateSingleField('numeroDocumento', trimmedDoc, effectiveDocType);
    nextErrors.encarregado = validateSingleField('encarregado', encarregado);
    nextErrors.parentescoEncarregado = validateSingleField('parentescoEncarregado', parentescoEncarregado);
    nextErrors.telefone = validateSingleField('telefone', telefone);
    nextErrors.provincia = validateSingleField('provincia', provincia);
    nextErrors.municipio = validateSingleField('municipio', municipio);
    nextErrors.escolaOrigem = validateSingleField('escolaOrigem', escolaOrigem);
    nextErrors.tiposDeficiencia = validateSingleField('tiposDeficiencia');

    const canonicalSubmitSchool =
      lockedSchoolObj ||
      resolveCanonicalSchool(selectableSchools, {
        schoolId: selectedSchoolId || selectedSchoolObj?.id,
        schoolName: nomeEscola || selectedSchoolObj?.name,
      }) ||
      selectedSchoolObj;

    const effectiveSchoolName = (canonicalSubmitSchool?.name || lockedSchoolObj?.name || nomeEscola).trim();
    const effectiveSchoolId = canonicalSubmitSchool?.id || lockedSchoolObj?.id || selectedSchoolObj?.id || selectedSchoolId;

    if (!effectiveSchoolName) nextErrors.escola = 'Seleccione a escola';
    nextErrors.classeEtapaModulo = validateSingleField('classeEtapaModulo', classeEtapaModulo);
    nextErrors.turma = validateSingleField('turma');

    const result = validation.validateAll(nextErrors);
    if (!result.valid) {
      const firstKey = result.firstErrorKey;
      if (firstKey === 'escolaOrigem' || firstKey === 'tiposDeficiencia') {
        setMoreOpen(true);
      }
      if (firstKey) {
        focusFieldByKey(firstKey, 'data-student-field');
      }
      return;
    }

    if (!selectedRealTurma) {
      setSubmitError('Seleccione uma turma disponível antes de continuar.');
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
        originalBiOuCedula: isNoDocumentPlaceholder(initialData?.numeroDocumento)
          ? ''
          : String(initialData?.numeroDocumento || '').trim(),
        originalName: initialData?.nomeCompleto || initialData?.name || '',
        nomeCompleto: trimmedName,
        biOuCedula: isWithoutDoc ? '' : trimmedDoc,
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
        possuiDocumento: !isWithoutDoc,
        tipoDocumento: effectiveDocType,
        numeroDocumento: isWithoutDoc ? 'Sem documento' : trimmedDoc,
        anexoDocumento: isWithoutDoc ? undefined : anexoDocumento,
        anexoDocumentoNome: isWithoutDoc ? undefined : anexoDocumentoNome,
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
          nivelEnsino:
            nivelSelection?.levelId ||
            (selectedRegime56 === 'MONODOCENCIA_ASSISTIDA'
              ? 'primario_monodocencia_assistida'
              : selectedRegime56 === 'REGIME_REGULAR'
                ? 'primario_regular'
                : undefined),
          opcaoNivel: nivelSelection?.optionId,
          ...(selectedRegime56
            ? {
                regimePedagogico: selectedRegime56,
                regime_pedagogico: selectedRegime56,
              }
            : {}),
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

      const prevInitialTs = Math.max(
        Number((initialData as any)?._updatedAt || 0),
        Date.parse(String((initialData as any)?.updatedAt || '')) || 0
      );
      const monotonicStudentTs =
        prevInitialTs > 1_000_000_000_000 ? Math.max(prevInitialTs + 1000, Date.now()) : Date.now();
      const monotonicStudentIso = new Date(monotonicStudentTs).toISOString();

      // Validação e persistência com controlo transaccional de vagas da turma real
      const guardRes = await enrollStudentWithCapacityGuard({
        studentId: payload.id,
        turmaId: selectedRealTurma.turma.id,
        payload: { ...payload, searchTokens, _updatedAt: monotonicStudentTs, updatedAt: monotonicStudentIso },
        isEditing,
      });

      if (!guardRes.ok) {
        setSubmitError(guardRes.error || 'Não foi possível confirmar a vaga nesta turma.');
        showGlobalSaveToast('error', guardRes.error || 'Erro ao confirmar vaga na turma.');
        setStructureRefreshTick((v) => v + 1);
        return;
      }

      const saved = saveStudent(
        { ...payload, searchTokens, _updatedAt: monotonicStudentTs, updatedAt: monotonicStudentIso } as StudentRegistrationData,
        { skipRemoteSync: true }
      );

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

      const onSuccessRes = await Promise.resolve(onSuccess(saved));
      if (onSuccessRes && typeof onSuccessRes === 'object' && onSuccessRes.ok === false) {
        const errMsg = onSuccessRes.error || 'Não foi possível confirmar a gravação do aluno na base de dados.';
        setSubmitError(errMsg);
        showGlobalSaveToast('error', errMsg);
        return;
      }
      if (isEditing) {
        showGlobalSaveToast('success', 'Matrícula actualizada com sucesso.');
        onClose();
      } else if (keepOpenForNextRef.current) {
        keepOpenForNextRef.current = false;
        showGlobalSaveToast(
          'success',
          `${saved.nomeCompleto || saved.name} matriculado(a) em ${derivedTurmaName}. Pronto para o próximo aluno.`
        );
        setBatchEnrolledCount((c) => c + 1);
        setNomeCompleto('');
        setDataNascimento('');
        setNumeroDocumento('');
        setEncarregado('');
        setTelefone('');
        setTelefoneAlternativo('');
        setObservacoes('');
        setFoto(undefined);
        setAnexoDocumento(undefined);
        setAnexoDocumentoNome('');
        setAlbinismo(false);
        setAlunoRepetente(false);
        setTransferido(false);
        setEscolaOrigem('');
        setTemNecessidadesEspeciais(false);
        setSelectedDisabilities([]);
        setMoreOpen(false);
        setSubmitError(null);
        validation.resetValidation();
        requestAnimationFrame(() => {
          focusFieldByKey('nomeCompleto', 'data-student-field');
        });
      } else {
        void loadBoletimMatriculaModal();
        setRegisteredStudentForBoletim(saved);
      }
    } finally {
      keepOpenForNextRef.current = false;
      hideGlobalSaveSpinner();
      setIsSaving(false);
    }
  };

  if (registeredStudentForBoletim) {
    return (
      <Suspense fallback={<ModalLoadingSkeleton label="A preparar boletim de matrícula..." />}>
        <BoletimMatriculaModal
          isOpen={true}
          onClose={() => {
            setRegisteredStudentForBoletim(null);
            onClose();
          }}
          student={registeredStudentForBoletim}
          isJustRegistered={true}
        />
      </Suspense>
    );
  }

  const fieldErrors = validation.errors;

  return (
    <>
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={initialData ? 'Editar Matrícula do Aluno' : 'Registar Aluno'}
      icon="school"
      size="md"
      bodyClassName="p-6 flex-1 overflow-y-auto"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-h-[20px]">
            {validation.errorCount > 0 && (
              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#E05A4F]">
                <SigreIcon name="error" size={16} hoverEffect="none" />
                <span>
                  {validation.errorCount === 1
                    ? '1 campo por corrigir'
                    : `${validation.errorCount} campos por corrigir`}
                </span>
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="h-10 px-4 sm:px-5 rounded-full bg-[#F3F5F8] text-[#232529] text-[13px] font-medium hover:bg-[#E8E8ED] disabled:opacity-50 transition cursor-pointer whitespace-nowrap"
            >
              Cancelar
            </button>
            {!initialData && (
              <button
                type="button"
                disabled={isSaving}
                onClick={() => {
                  keepOpenForNextRef.current = true;
                  formRef.current?.requestSubmit();
                }}
                title="Guarda este aluno e mantém Escola, Classe e Turma preenchidos para matricular o próximo imediatamente"
                className="h-10 px-4 rounded-full bg-[#FFFFFF] border border-[#E8E8ED] text-[#232529] text-[13px] font-semibold hover:bg-[#F3F5F8] disabled:opacity-50 transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <SigreIcon name="person_add" size={16} hoverEffect="none" className="text-[#E05A4F]" />
                <span>Guardar e Novo</span>
              </button>
            )}
            <ActionProgressButton
              type="submit"
              form={formId}
              variant="primary"
              icon="check"
              busy={isSaving}
              busyLabel="A guardar..."
              actionKey="student-registration-submit"
              onClick={() => {
                keepOpenForNextRef.current = false;
              }}
            >
              {initialData ? 'Guardar alterações' : 'Registar'}
            </ActionProgressButton>
          </div>
        </div>
      }
    >
      <form ref={formRef} id={formId} onSubmit={handleSubmit} noValidate className="space-y-5">
        {!initialData && batchEnrolledCount > 0 && (
          <div className="px-4 py-2.5 rounded-[14px] bg-[#F8F9FA] border border-[#E8E8ED] text-[#232529] text-[12.5px] font-medium flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2">
              <SigreIcon name="check_circle" size={16} filled className="text-[#E05A4F]" />
              <span>
                <strong className="tabular-nums">{batchEnrolledCount}</strong>{' '}
                {batchEnrolledCount === 1 ? 'aluno matriculado' : 'alunos matriculados'} nesta sequência — escola, classe e turma mantidos.
              </span>
            </span>
          </div>
        )}

        {submitError && (
          <div
            role="alert"
            className="px-4 py-3 rounded-[14px] bg-[#E05A4F]/10 text-[#E05A4F] text-[13px] font-medium flex items-center gap-2"
          >
            <SigreIcon name="error" size={18} />
            <span>{submitError}</span>
          </div>
        )}

        {/* 1. Identificação e Documentação */}
        <div className="space-y-4">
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
                placeholder="Nome próprio e apelido"
                onBlur={() => validation.handleBlur('nomeCompleto', () => validateSingleField('nomeCompleto'))}
                onChange={(e) => {
                  const v = e.target.value;
                  setNomeCompleto(v);
                  validation.handleChangeRevalidate('nomeCompleto', () => validateSingleField('nomeCompleto', v));
                }}
                className={validatedInputClass(validation.fieldState('nomeCompleto', Boolean(nomeCompleto.trim())))}
              />
            </ValidatedField>

            <ValidatedField
              label="Género"
              required
              isSelect
              error={fieldErrors.genero}
            >
              <select
                data-student-field="genero"
                value={genero}
                onChange={(e) => {
                  setGenero(e.target.value as 'M' | 'F' | 'Outro');
                  clearErr('genero');
                }}
                className={validatedSelectClass(fieldErrors.genero ? 'invalid' : 'idle')}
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
                className={fieldErrors.dataNascimento ? '!bg-[#E05A4F]/[0.04] ring-2 ring-[#E05A4F]/40' : ''}
              />
            </ValidatedField>

            {(() => {
              const docMeta = getDocumentNumberMeta(tipoDocumento);
              const isSemDoc = tipoDocumento === 'sem Documento';
              return (
                <>
                  <ValidatedField
                    label="Tipo de documento"
                    required
                    isSelect
                    hint={isSemDoc ? 'Sem exigência de n.º de B.I.' : 'Define se o n.º abaixo é obrigatório'}
                  >
                    <select
                      data-student-field="tipoDocumento"
                      value={tipoDocumento}
                      onChange={(e) => {
                        const nextDocType = e.target.value as StudentDocumentType;
                        setTipoDocumento(nextDocType);
                        setSubmitError(null);
                        if (nextDocType === 'sem Documento') {
                          setNumeroDocumento('');
                          clearErr('numeroDocumento');
                        } else {
                          clearErr('numeroDocumento');
                        }
                      }}
                      className={validatedSelectClass()}
                    >
                      <option value="BI">Bilhete de Identidade (B.I.)</option>
                      <option value="Cedula pessoal">Cédula Pessoal</option>
                      <option value="Assento">Assento de Nascimento</option>
                      <option value="Passaporte">Passaporte</option>
                      <option value="sem Documento">Sem documento</option>
                    </select>
                  </ValidatedField>

                  <ValidatedField
                    label={docMeta.label}
                    required={docMeta.required}
                    hint={docMeta.hint}
                    error={
                      isSemDoc
                        ? undefined
                        : fieldErrors.numeroDocumento || (liveDocumentConflict ? 'Já registado noutro aluno' : undefined)
                    }
                    valid={
                      !isSemDoc &&
                      validation.fieldState('numeroDocumento', Boolean(numeroDocumento.trim()) && !liveDocumentConflict) ===
                        'valid'
                    }
                  >
                    <input
                      type="text"
                      data-student-field="numeroDocumento"
                      value={isSemDoc ? '' : numeroDocumento}
                      disabled={isSemDoc}
                      placeholder={docMeta.placeholder}
                      onBlur={() => {
                        if (isSemDoc) return;
                        validation.handleBlur('numeroDocumento', () => validateSingleField('numeroDocumento'));
                      }}
                      onChange={(e) => {
                        if (isSemDoc) return;
                        const v = e.target.value.toUpperCase();
                        setNumeroDocumento(v);
                        validation.handleChangeRevalidate('numeroDocumento', () =>
                          validateSingleField('numeroDocumento', v, tipoDocumento)
                        );
                      }}
                      className={validatedInputClass(
                        isSemDoc
                          ? 'idle'
                          : fieldErrors.numeroDocumento || liveDocumentConflict
                            ? 'invalid'
                            : validation.fieldState('numeroDocumento', Boolean(numeroDocumento.trim())),
                        'font-mono uppercase disabled:bg-[#F8F9FA] disabled:text-[#6E6E73] disabled:cursor-not-allowed'
                      )}
                    />
                  </ValidatedField>
                </>
              );
            })()}
          </div>

          {/* Cartão inteligente de sugestão de classe por idade */}
          {ageSuggestion && suggestionDismissedForDate !== dataNascimento && (
            <div className="bg-[#F3F5F8] rounded-[16px] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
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
                      const nextSel: SingleLevelSelection = {
                        levelId: ageSuggestion.levelId,
                        optionId: ageSuggestion.optionId,
                        classe: ageSuggestion.classe,
                        curso: ageSuggestion.curso || '',
                      };
                      setNivelSelection(nextSel);
                      setTipoEscolaModalidade(ageSuggestion.preferredModality);
                      setClasseEtapaModulo(ageSuggestion.classe);
                      setCursosCiclo2(
                        ageSuggestion.levelId === 'secundario_ii_ciclo' && ageSuggestion.curso
                          ? [ageSuggestion.curso]
                          : []
                      );
                      setAppliedSuggestionLabel(ageSuggestion.suggestedClass);
                      setHighlightClasse(false);
                      clearErr('classeEtapaModulo');
                      clearErr('turma');
                    }}
                    className="h-8 px-4 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-[12.5px] font-semibold transition cursor-pointer"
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
        </div>

        {/* 2. Enquadramento Escolar (Escola → Classe/Curso → Turma → Sala e Período) */}
        <div className="rounded-[20px] bg-[#F8F9FA] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-[#232529]">
              Enquadramento escolar
            </span>
            <span className="text-[11.5px] text-[#6E6E73]">
              Escola → Classe → Turma → Sala e período automáticos
            </span>
          </div>

          {!isSchoolLocked ? (
            <ValidatedField
              label="Escola"
              required
              isSelect
              hint="Define as turmas e salas disponíveis abaixo"
              error={fieldErrors.escola}
            >
              <select
                data-student-field="escola"
                value={selectedSchoolId || ''}
                onChange={(e) => {
                  const found = selectableSchools.find((s) => s.id === e.target.value);
                  if (found) handleSelectSchoolFromSystem(found);
                  clearErr('escola');
                  clearErr('turma');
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
          ) : (
            <div className="flex items-center gap-2 text-[12.5px] text-[#383B42] bg-[#F3F5F8] rounded-[14px] px-3.5 py-2.5">
              <SigreIcon name="apartment" size={16} className="text-[#6E6E73] shrink-0" />
              <span className="text-[#6E6E73]">Escola:</span>
              <span className="font-semibold text-[#232529] truncate">
                {normalizeSchoolDisplay(lockedSchoolObj?.name || nomeEscola)}
              </span>
            </div>
          )}

          {/* 8 Níveis de Ensino com Revelação Progressiva */}
          <div className="space-y-2" data-student-field="classeEtapaModulo">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-[13px] font-medium text-[#383B42]">
                Nível de ensino e classe / módulo / etapa / curso{' '}
                <span aria-hidden="true" className="text-[#E05A4F] text-xs font-semibold">*</span>
              </label>
              {nivelSelection && (
                <span className="text-[12px] font-semibold text-[#E05A4F]">
                  {nivelSelection.levelId === 'secundario_ii_ciclo'
                    ? `${nivelSelection.curso} · ${nivelSelection.classe}`
                    : isFifthOrSixthClass(nivelSelection.classe || nivelSelection.optionId)
                      ? `${nivelSelection.optionId} · ${
                          nivelSelection.levelId === 'primario_monodocencia_assistida'
                            ? 'Monodocência Assistida'
                            : 'Regime Geral'
                        }`
                      : nivelSelection.optionId}
                </span>
              )}
            </div>

            <div className={highlightClasse ? 'rounded-[22px] ring-2 ring-[#E05A4F]/45 p-1' : ''}>
              <EducationLevelPicker
                mode="single"
                compact
                requireCiclo2Class
                allowClear
                value={nivelSelection}
                onChange={(next) => {
                  setNivelSelection(next);
                  setAppliedSuggestionLabel('');
                  setHighlightClasse(false);
                  clearErr('classeEtapaModulo');
                  clearErr('turma');
                  if (!next) {
                    setClasseEtapaModulo('');
                    setCursosCiclo2([]);
                    return;
                  }
                  const mappedMod = mapEducationLevelToModalidadeKey(next.levelId);
                  setTipoEscolaModalidade(mappedMod);
                  setClasseEtapaModulo(next.classe || next.optionId);
                  setCursosCiclo2(
                    next.levelId === 'secundario_ii_ciclo'
                      ? [next.curso || next.optionId || II_CICLO_COURSES[0]]
                      : []
                  );
                }}
              />
            </div>

            {/* Escolha explícita entre Regime Geral e Monodocência Assistida para 5.ª e 6.ª Classe */}
            {isFifthOrSixthClass(classeEtapaModulo) && (
              <div className="rounded-[18px] bg-[#F8F9FA] ring-1 ring-[#E8E8ED] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12.5px] font-semibold text-[#232529]">
                    Tipo de {classeEtapaModulo} <span className="text-[#E05A4F]">*</span>
                  </span>
                  <span className="text-[11px] font-semibold text-[#6E6E73]">
                    {selectedRegime56 === 'MONODOCENCIA_ASSISTIDA'
                      ? '7 disciplinas oficiais'
                      : '9 disciplinas oficiais'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNivelSelection((prev) => ({
                        levelId: 'primario_regular',
                        optionId: prev?.optionId || classeEtapaModulo,
                        classe: prev?.classe || classeEtapaModulo,
                        curso: '',
                      }));
                      setSelectedTurmaId('');
                      clearErr('turma');
                    }}
                    className={`min-h-[48px] px-3 py-2.5 rounded-[14px] text-left transition-all cursor-pointer border ${
                      selectedRegime56 !== 'MONODOCENCIA_ASSISTIDA'
                        ? 'bg-white border-[#E05A4F] ring-2 ring-[#E05A4F]/15 text-[#232529]'
                        : 'bg-[#F3F5F8] border-transparent text-[#383B42] hover:bg-white hover:border-[#E8E8ED]'
                    }`}
                  >
                    <div className="text-[12.5px] font-bold">Regime Geral</div>
                    <div className="text-[11px] text-[#6E6E73]">
                      {classeEtapaModulo} · 9 disciplinas
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNivelSelection((prev) => ({
                        levelId: 'primario_monodocencia_assistida',
                        optionId: prev?.optionId || classeEtapaModulo,
                        classe: prev?.classe || classeEtapaModulo,
                        curso: '',
                      }));
                      setSelectedTurmaId('');
                      clearErr('turma');
                    }}
                    className={`min-h-[48px] px-3 py-2.5 rounded-[14px] text-left transition-all cursor-pointer border ${
                      selectedRegime56 === 'MONODOCENCIA_ASSISTIDA'
                        ? 'bg-white border-[#E05A4F] ring-2 ring-[#E05A4F]/15 text-[#232529]'
                        : 'bg-[#F3F5F8] border-transparent text-[#383B42] hover:bg-white hover:border-[#E8E8ED]'
                    }`}
                  >
                    <div className="text-[12.5px] font-bold">Monodocência Assistida</div>
                    <div className="text-[11px] text-[#6E6E73]">
                      {classeEtapaModulo} · 7 disciplinas
                    </div>
                  </button>
                </div>
              </div>
            )}

            {fieldErrors.classeEtapaModulo && (
              <p role="alert" className="text-[12px] text-[#E05A4F] font-medium">
                {fieldErrors.classeEtapaModulo}
              </p>
            )}
          </div>

          {/* Turma real (em cascata estrita) + Sala/Período derivados só-leitura */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[13px] font-medium text-[#383B42]">
                    Turma <span className="text-[#E05A4F] font-semibold">*</span>
                  </label>
                  {canManageTurmas && classeEtapaModulo && (
                    <button
                      type="button"
                      onClick={openQuickCreateTurma}
                      className="h-7 px-3 rounded-full bg-[#E05A4F]/[0.1] hover:bg-[#E05A4F]/[0.16] text-[#E05A4F] text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <SigreIcon name="add" size={14} className="text-[#E05A4F]" />
                      <span>Criar {logicalNextTurma.nextTurmaName}</span>
                    </button>
                  )}
                </div>
                <select
                  data-student-field="turma"
                  disabled={!classeEtapaModulo || realTurmaOptions.length === 0}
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
                    clearErr('turma');
                    setSubmitError(null);
                  }}
                  className={validatedSelectClass(
                    fieldErrors.turma ? 'invalid' : 'idle',
                    !classeEtapaModulo || realTurmaOptions.length === 0 ? 'opacity-65 cursor-not-allowed' : ''
                  )}
                >
                  {!classeEtapaModulo ? (
                    <option value="">Seleccione primeiro a classe acima</option>
                  ) : realTurmaOptions.length === 0 ? (
                    <option value="">Sem turmas criadas para {classeEtapaModulo}</option>
                  ) : (
                    <>
                      {!selectedTurmaId && (
                        <option value="">Seleccione uma turma disponível</option>
                      )}
                      {realTurmaOptions.map((opt) => {
                        const isOwn = Boolean(
                          initialData?.id && opt.turma.id === originalStudentTurmaId
                        );
                        const regimeBadge = selectedRegime56
                          ? ` (${getRegimePedagogicoShortLabel(opt.turma.regimePedagogico || selectedRegime56)})`
                          : '';
                        const optionLabel = opt.isFull
                          ? `${opt.turma.nome}${regimeBadge} — ${opt.turma.salaNome}, ${opt.turma.turno} (${opt.activeCount}/${opt.maxCapacity}, Lotada)`
                          : `${opt.turma.nome}${regimeBadge} — ${opt.turma.salaNome}, ${opt.turma.turno} (${opt.activeCount}/${opt.maxCapacity})`;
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
                {fieldErrors.turma ? (
                  <p role="alert" className="text-[12px] text-[#E05A4F] font-medium">
                    {fieldErrors.turma}
                  </p>
                ) : (
                  <p className="text-[11.5px] text-[#6E6E73]">
                    {!classeEtapaModulo
                      ? 'Depende da escola e classe seleccionadas'
                      : selectedRegime56
                        ? `Turmas activas de ${classeEtapaModulo} (${getRegimePedagogicoShortLabel(selectedRegime56)}) nesta escola`
                        : `Turmas activas de ${classeEtapaModulo} nesta escola`}
                  </p>
                )}
              </div>

              <ValidatedField
                label="Sala e período"
                hint="Definidos automaticamente pela turma"
              >
                <input
                  type="text"
                  readOnly
                  value={
                    selectedRealTurma
                      ? `${selectedRealTurma.turma.salaNome} · ${selectedRealTurma.turma.turno}`
                      : 'Definida pela turma'
                  }
                  className="w-full h-11 px-3.5 rounded-[14px] bg-white text-[13.5px] font-medium text-[#383B42] cursor-default select-none"
                />
              </ValidatedField>
            </div>

            {/* Aviso inline quando não há nenhuma turma real criada para a classe */}
            {realTurmaOptions.length === 0 && classeEtapaModulo && (
              <div className="rounded-[18px] bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-[#383B42] font-medium">
                  <SigreIcon name="info" size={16} className="text-[#E05A4F] shrink-0" />
                  <span>
                    Nenhuma turma criada para {classeEtapaModulo}
                    {selectedRegime56 ? ` (${getRegimePedagogicoShortLabel(selectedRegime56)})` : ''} — será gerada automaticamente a{' '}
                    <strong className="text-[#232529]">{logicalNextTurma.nextTurmaName}</strong>.
                  </span>
                </div>
                {canManageTurmas && (
                  <button
                    type="button"
                    onClick={openQuickCreateTurma}
                    className="h-8 px-4 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold cursor-pointer transition-all"
                  >
                    Criar {logicalNextTurma.nextTurmaName}
                  </button>
                )}
              </div>
            )}

            {/* Aviso inline quando TODAS as turmas da classe atingiram o limite */}
            {realTurmaOptions.length > 0 && allRealTurmasFull && (
              <div className="rounded-[18px] bg-[#E05A4F]/[0.07] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-[#232529] font-semibold">
                  <SigreIcon name="warning" size={16} className="text-[#E05A4F] shrink-0" />
                  <span>
                    Todas as {realTurmaOptions.length} turmas de {classeEtapaModulo}
                    {selectedRegime56 ? ` (${getRegimePedagogicoShortLabel(selectedRegime56)})` : ''} atingiram o limite — gere a{' '}
                    <span className="text-[#E05A4F]">{logicalNextTurma.nextTurmaName}</span>
                  </span>
                </div>
                {canManageTurmas && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={openQuickCreateTurma}
                      className="h-8 px-3.5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold cursor-pointer"
                    >
                      Criar {logicalNextTurma.nextTurmaName}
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
                      className="h-8 px-3.5 rounded-full bg-white hover:bg-[#F3F5F8] text-[#232529] text-xs font-semibold cursor-pointer"
                    >
                      Aumentar limite
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 3. Encarregado de Educação e Residência (cascata Província → Município → Bairro) */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <ValidatedField
            label="Encarregado de educação"
            required
            error={fieldErrors.encarregado}
            valid={validation.fieldState('encarregado', Boolean(encarregado.trim())) === 'valid'}
          >
            <input
              type="text"
              data-student-field="encarregado"
              value={encarregado}
              placeholder="Nome completo do encarregado"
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
            label="Parentesco"
            required
            isSelect
            error={fieldErrors.parentescoEncarregado}
          >
            <select
              data-student-field="parentescoEncarregado"
              value={parentescoEncarregado}
              onChange={(e) => {
                setParentescoEncarregado(e.target.value);
                clearErr('parentescoEncarregado');
              }}
              className={validatedSelectClass(fieldErrors.parentescoEncarregado ? 'invalid' : 'idle')}
            >
              <option value="Mãe">Mãe</option>
              <option value="Pai">Pai</option>
              <option value="Avó/Avô">Avó/Avô</option>
              <option value="Tia/Tio">Tia/Tio</option>
              <option value="Tutor Legal">Tutor Legal</option>
              <option value="Outro">Outro</option>
            </select>
          </ValidatedField>

          <ValidatedField
            label="Telefone do encarregado"
            required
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
                const v = autoStandardizeAngolaPhoneOnChange(e.target.value, telefone);
                setTelefone(v);
                validation.handleChangeRevalidate('telefone', () => validateSingleField('telefone', v));
              }}
              placeholder="+244 9XX XXX XXX"
              className={validatedInputClass(validation.fieldState('telefone', Boolean(telefone.trim())), 'font-mono')}
            />
            {!fieldErrors.telefone && (
              <AngolaPhoneLiveGuide
                value={telefone}
                required
                onApplyFormatted={(formatted) => {
                  setTelefone(formatted);
                  validation.handleChangeRevalidate('telefone', () => validateSingleField('telefone', formatted));
                }}
              />
            )}
          </ValidatedField>

          <ValidatedField
            label="Província"
            required
            hasCustomChevron
            error={fieldErrors.provincia}
          >
            <SigreLocationSelect
              kind="provincia"
              data-field="provincia"
              value={provincia}
              invalid={Boolean(fieldErrors.provincia)}
              onChange={(val) => {
                handleProvinceChange(val);
                clearErr('provincia');
                clearErr('municipio');
              }}
              aria-label="Província de residência"
            />
          </ValidatedField>

          <ValidatedField
            label="Município"
            required
            hasCustomChevron
            hint={provincia ? `Municípios de ${provincia}` : 'Seleccione primeiro a província'}
            error={fieldErrors.municipio}
          >
            <SigreLocationSelect
              kind="municipio"
              data-field="municipio"
              province={provincia}
              value={municipio}
              disabled={!provincia}
              invalid={Boolean(fieldErrors.municipio)}
              onChange={(val) => {
                handleMunicipalityChange(val);
                clearErr('municipio');
              }}
              aria-label="Município de residência"
            />
          </ValidatedField>

          <ValidatedField
            label="Morada (Bairro)"
            hasCustomChevron
            hint={municipio ? `Bairros de ${municipio}` : 'Seleccione primeiro o município'}
          >
            <SigreLocationSelect
              kind="bairro"
              province={provincia}
              municipality={municipio}
              value={endereco}
              disabled={!municipio}
              onChange={setEndereco}
              aria-label="Morada ou Bairro do aluno"
            />
          </ValidatedField>
        </div>

        {/* Acordeão discreto: Condições específicas e dados complementares */}
        <div ref={moreSectionRef} className="rounded-[20px] bg-[#F8F9FA] overflow-hidden">
          <button
            type="button"
            onClick={() => {
              setMoreOpen((prev) => {
                const next = !prev;
                if (next && typeof window !== 'undefined') {
                  window.setTimeout(() => {
                    moreSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                  }, 175);
                }
                return next;
              });
            }}
            aria-expanded={moreOpen}
            className="w-full px-4 py-3.5 flex items-center justify-between text-[13px] font-semibold text-[#383B42] hover:bg-[#F3F5F8]/70 transition cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <span>Mais dados e condições específicas</span>
              {(fieldErrors.escolaOrigem || fieldErrors.tiposDeficiencia) && (
                <span className="text-[11px] font-semibold text-[#E05A4F] bg-[#E05A4F]/10 px-2 py-0.5 rounded-full">
                  Campo obrigatório pendente
                </span>
              )}
            </span>
            <SigreIcon
              name="expand_more"
              size={18}
              hoverEffect="none"
              className={`text-[#6E6E73] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${moreOpen ? 'rotate-180 text-[#E05A4F]' : ''}`}
            />
          </button>

          <SmoothCollapse open={moreOpen}>
            <div className="px-4 pb-5 pt-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 border-t border-[#E8E8ED]">
              <div className="md:col-span-2 lg:col-span-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <SigreCheckbox
                  checked={albinismo}
                  onChange={setAlbinismo}
                  label="Albinismo"
                />
                <SigreCheckbox
                  checked={alunoRepetente}
                  onChange={setAlunoRepetente}
                  label="Repetente"
                />
                <SigreCheckbox
                  checked={transferido}
                  onChange={(checked) => {
                    setTransferido(checked);
                    if (!checked) {
                      setEscolaOrigem('');
                      clearErr('escolaOrigem');
                    }
                  }}
                  label="Transferido"
                />
                <SigreCheckbox
                  checked={temNecessidadesEspeciais}
                  onChange={(checked) => {
                    setTemNecessidadesEspeciais(checked);
                    if (!checked) {
                      setSelectedDisabilities([]);
                      clearErr('tiposDeficiencia');
                    }
                  }}
                  label="Necessidades especiais"
                />
              </div>

              {transferido && (
                <ValidatedField
                  label="Escola de origem"
                  required
                  hint="Obrigatório porque o aluno foi marcado como transferido"
                  error={fieldErrors.escolaOrigem}
                  valid={validation.fieldState('escolaOrigem', Boolean(escolaOrigem.trim())) === 'valid'}
                  className="md:col-span-2 lg:col-span-3"
                >
                  <input
                    type="text"
                    data-student-field="escolaOrigem"
                    value={escolaOrigem}
                    placeholder="Nome da escola anterior"
                    onBlur={() =>
                      validation.handleBlur('escolaOrigem', () => validateSingleField('escolaOrigem'))
                    }
                    onChange={(e) => {
                      const v = e.target.value;
                      setEscolaOrigem(v);
                      validation.handleChangeRevalidate('escolaOrigem', () =>
                        validateSingleField('escolaOrigem', v)
                      );
                    }}
                    className={validatedInputClass(
                      validation.fieldState('escolaOrigem', Boolean(escolaOrigem.trim()))
                    )}
                  />
                </ValidatedField>
              )}

              {temNecessidadesEspeciais && (
                <div className="md:col-span-2 lg:col-span-3 space-y-2" data-student-field="tiposDeficiencia">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="block text-[13px] font-medium text-[#383B42]">
                      Tipos de deficiência <span className="text-[#E05A4F] text-xs font-semibold">*</span>
                    </label>
                    <span className="text-[11.5px] text-[#6E6E73]">
                      Obrigatório por ter marcado necessidades especiais
                    </span>
                  </div>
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
                              ? 'bg-[#E05A4F] text-white'
                              : 'bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED]'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  {fieldErrors.tiposDeficiencia && (
                    <p role="alert" className="text-[12px] text-[#E05A4F] font-medium">
                      {fieldErrors.tiposDeficiencia}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className={LABEL_CLASS}>Telefone alternativo</label>
                <input
                  type="tel"
                  value={telefoneAlternativo}
                  onChange={(e) =>
                    setTelefoneAlternativo(autoStandardizeAngolaPhoneOnChange(e.target.value, telefoneAlternativo))
                  }
                  onBlur={() => setTelefoneAlternativo((prev) => normalizeAngolaPhoneInput(prev))}
                  placeholder="+244 9XX XXX XXX"
                  className={`${INPUT_CLASS} font-mono`}
                />
                <AngolaPhoneLiveGuide
                  value={telefoneAlternativo}
                  onApplyFormatted={(formatted) => setTelefoneAlternativo(formatted)}
                />
              </div>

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
                  className="w-full h-11 px-3.5 rounded-[14px] bg-[#F3F5F8] text-[13px] text-[#383B42] hover:bg-[#E8E8ED] transition flex items-center gap-2 cursor-pointer"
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
                  disabled={tipoDocumento === 'sem Documento'}
                  onChange={handleDocUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={tipoDocumento === 'sem Documento'}
                  onClick={() => docInputRef.current?.click()}
                  className="w-full h-11 px-3.5 rounded-[14px] bg-[#F3F5F8] text-[13px] text-[#383B42] hover:bg-[#E8E8ED] disabled:opacity-50 disabled:cursor-not-allowed transition flex items-center gap-2 cursor-pointer"
                >
                  <SigreIcon name="attach_file" size={18} className="text-[#6E6E73]" />
                  <span className="truncate">
                    {tipoDocumento === 'sem Documento'
                      ? 'Dispensado (sem documento)'
                      : anexoDocumentoNome || 'Anexar ficheiro'}
                  </span>
                </button>
              </div>

              <div className="md:col-span-2 lg:col-span-3">
                <label className={LABEL_CLASS}>Observações</label>
                <SigreAutoTextarea
                  minRows={2}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  placeholder="Anotações adicionais sobre o aluno..."
                  className="bg-[#F3F5F8] border-0 focus:ring-4 focus:ring-[#232529]/[0.06]"
                />
              </div>
            </div>
          </SmoothCollapse>
        </div>
      </form>
    </ModalShell>

      {/* Criação rápida de turma lógica (A -> B -> C...) perguntando apenas Sala e Período */}
      {inlineCreateTurmaOpen && (
      <ModalShell
        isOpen={inlineCreateTurmaOpen}
        zIndexClass="z-[60]"
        onClose={() => {
          if (!isSavingQuickTurma) setInlineCreateTurmaOpen(false);
        }}
        size="sm"
        icon="meeting_room"
        title={`Criar ${logicalNextTurma.nextTurmaName}`}
        subtitle={`${classeEtapaModulo || 'Turma'}${
          isCiclo2Modality(tipoEscolaModalidade) && cursosCiclo2[0] ? ` · ${cursosCiclo2[0]}` : ''
        }`}
        footer={
          <div className="w-full flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={isSavingQuickTurma}
              onClick={() => setInlineCreateTurmaOpen(false)}
              className="h-10 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <ActionProgressButton
              type="button"
              isLoading={isSavingQuickTurma}
              label={`Criar ${logicalNextTurma.nextTurmaName}`}
              loadingLabel="A criar..."
              icon="check"
              onClick={() => void handleQuickCreateLogicalTurma()}
            />
          </div>
        }
      >
        <div className="space-y-4">
          {/* Resumo da turma lógica gerada automaticamente */}
          <div className="rounded-[20px] bg-[#F8F9FA] p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-9 h-9 rounded-full bg-[#E05A4F]/[0.1] text-[#E05A4F] text-sm font-bold flex items-center justify-center shrink-0">
                  {logicalNextTurma.nextDesignacao}
                </span>
                <div>
                  <div className="text-sm font-bold text-[#232529]">
                    {classeEtapaModulo} · {logicalNextTurma.nextTurmaName}
                  </div>
                  <div className="text-[11.5px] text-[#6E6E73]">
                    Limite padrão: {DEFAULT_TURMA_CAPACITY} alunos · Ano {DEFAULT_ANO_LECTIVO}
                  </div>
                </div>
              </div>
              <StatusPill variant="neutral">Automática</StatusPill>
            </div>
            <p className="text-xs text-[#6E6E73] leading-relaxed">
              {logicalNextTurma.isFirstTurma
                ? `Primeira turma desta classe — gerada automaticamente como ${logicalNextTurma.nextTurmaName}.`
                : allRealTurmasFull
                  ? `As turmas anteriores (${logicalNextTurma.existingForClass
                      .map((t) => t.designacao)
                      .join(', ')}) atingiram o limite — a gerar automaticamente ${logicalNextTurma.nextTurmaName}.`
                  : `Já existem as turmas ${logicalNextTurma.existingForClass
                      .map((t) => t.designacao)
                      .join(', ')} — próxima turma lógica: ${logicalNextTurma.nextTurmaName}.`}
            </p>
          </div>

          {/* Pergunta 1: A que sala pertence? */}
          <div className="space-y-2.5">
            {confirmedSchoolRooms.length > 0 ? (
              <ValidatedField
                label="A que sala pertence esta turma?"
                htmlFor="std-quick-turma-sala"
                isSelect
                required
              >
                <select
                  id="std-quick-turma-sala"
                  value={quickTurmaRoomId}
                  onChange={(e) => {
                    setQuickTurmaRoomId(e.target.value);
                    setQuickTurmaError(null);
                  }}
                  className={validatedSelectClass()}
                >
                  {confirmedSchoolRooms.map((room) => (
                    <option key={room.id} value={room.id}>
                      {room.nome}
                      {room.tipo && room.tipo !== 'Regular' ? ` (${room.tipo})` : ''}
                    </option>
                  ))}
                  <option value="__new__">+ Criar nova sala física…</option>
                </select>
              </ValidatedField>
            ) : null}

            {(!quickTurmaRoomId || quickTurmaRoomId === '__new__' || confirmedSchoolRooms.length === 0) && (
              <ValidatedField
                label={
                  confirmedSchoolRooms.length === 0
                    ? 'A que sala pertence esta turma?'
                    : 'Nome / Número da nova sala'
                }
                htmlFor="std-quick-turma-new-sala"
                required
              >
                <input
                  id="std-quick-turma-new-sala"
                  type="text"
                  placeholder="Ex.: Sala 1"
                  value={quickTurmaNewRoomName}
                  onChange={(e) => {
                    setQuickTurmaNewRoomName(e.target.value);
                    setQuickTurmaError(null);
                  }}
                  className={validatedInputClass()}
                />
              </ValidatedField>
            )}

            {quickTurmaSharedNotice && (
              <div className="flex items-center gap-2 rounded-[14px] bg-[#F8F9FA] px-3 py-2 text-xs text-[#383B42] ring-1 ring-[#E8E8ED]">
                <SigreIcon name="info" size={16} className="text-[#6E6E73] shrink-0" />
                <span>{quickTurmaSharedNotice}</span>
              </div>
            )}
          </div>

          {/* Pergunta 2: Período (Manhã / Tarde / Noite) */}
          <div className="space-y-2">
            <label className="block text-[13px] font-semibold text-[#232529]">
              Período <span className="text-[#E05A4F]">*</span>
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['Manhã', 'Tarde', 'Noite'] as RealTurno[]).map((p) => {
                const active = quickTurmaTurno === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setQuickTurmaTurno(p)}
                    className={`h-10 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? 'bg-[#E05A4F] text-white hover:brightness-95'
                        : 'bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED]'
                    }`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
          </div>

          <p className="text-[11.5px] text-[#6E6E73]">
            A turma será guardada no banco de dados e aparecerá automaticamente na página{' '}
            <strong className="text-[#383B42]">Minhas Salas</strong>.
          </p>

          {quickTurmaError && (
            <div
              role="alert"
              className="rounded-[14px] bg-[#E05A4F]/[0.08] px-3.5 py-2.5 text-xs font-semibold text-[#E05A4F]"
            >
              {quickTurmaError}
            </div>
          )}
        </div>
      </ModalShell>
      )}

      {/* Atalho inline: Aumentar limite de turma lotada (> 45) */}
      {inlineCapacityOpen && (
      <ModalShell
        isOpen={inlineCapacityOpen}
        zIndexClass="z-[60]"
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
              className="h-10 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] text-xs font-semibold cursor-pointer"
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
      )}
    </>
  );
};
