import React, { useState, useId, useRef, useEffect, useMemo } from 'react';
import { SigreIcon } from '../ui/SigreIcon';
import { ModalShell, ActionProgressButton } from '../ui/SigrePrimitives';
import { SigreDatePicker } from '../ui/SigreDatePicker';
import { SmoothCollapse } from '../ui/SmoothCollapse';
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
  STANDARD_ROOMS,
  STANDARD_TURMAS,
} from '../../data/classesConfig';
import { syncSchoolsFromServer } from '../../utils/schoolStorage';
import { resolveCanonicalSchool, isPlaceholderSchoolName } from '../../utils/schoolMatcher';
import { BoletimMatriculaModal } from './BoletimMatriculaModal';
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

interface StudentRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (studentData: StudentRegistrationData) => void;
  initialData?: StudentRegistrationData | null;
  defaultGradeClass?: string;
  defaultTurma?: string;
  defaultRoom?: string;
  defaultPeriod?: string;
  schoolName?: string;
  schoolId?: string;
  schools?: AdminSchool[];
  lockSchool?: boolean;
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
  const [saveProgress, setSaveProgress] = useState(0);
  const [saveStepLabel, setSaveStepLabel] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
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
    initialData?.tipoEscolaModalidade || getSuggestedModalityForSchool(initialTargetSchool)
  );
  const [naturezaEscola, setNaturezaEscola] = useState<StudentNaturezaEscola>(
    initialData?.naturezaEscola || (initialTargetSchool?.natureza as StudentNaturezaEscola) || 'Pública'
  );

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

  const [classeEtapaModulo, setClasseEtapaModulo] = useState<string>(() => {
    return (
      initialData?.classeEtapaModulo ||
      defaultGradeClass ||
      selectedModalityConfig.etapasOuClasses[0] ||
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
    initialData?.temNecessidadesEspeciais || selectedModalityConfig.isSpecialEducation || false
  );
  const [turno, setTurno] = useState<'Manhã' | 'Tarde' | 'Noite' | 'Integral'>(
    initialData?.turno || (initialData?.periodo as any) || (defaultPeriod as any) || 'Manhã'
  );
  const [turma, setTurma] = useState<string>(initialData?.turma || defaultTurma);
  const [sala, setSala] = useState<string>(initialData?.sala || defaultRoom);
  const [transferido, setTransferido] = useState<boolean>(initialData?.transferido || false);
  const [escolaOrigem, setEscolaOrigem] = useState<string>(initialData?.escolaOrigem || '');
  const [observacoes, setObservacoes] = useState<string>(initialData?.observacoes || '');
  const [foto, setFoto] = useState<string | undefined>(initialData?.foto);
  const [anexoDocumento, setAnexoDocumento] = useState<string | undefined>(initialData?.anexoDocumento);
  const [anexoDocumentoNome, setAnexoDocumentoNome] = useState<string | undefined>(initialData?.anexoDocumentoNome);

  const handleSelectSchoolFromSystem = (school: AdminSchool) => {
    const targetSchool = lockedSchoolObj || school;
    setNomeEscola(targetSchool.name);
    setSelectedSchoolId(targetSchool.id);
    if (targetSchool.natureza) {
      setNaturezaEscola(targetSchool.natureza as StudentNaturezaEscola);
    }
    if (targetSchool.registrationData?.endereco?.provincia) {
      setProvincia(targetSchool.registrationData.endereco.provincia);
    }
    if (targetSchool.registrationData?.endereco?.municipio) {
      setMunicipio(targetSchool.registrationData.endereco.municipio);
    }
    setTipoEscolaModalidade(getSuggestedModalityForSchool(targetSchool));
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
      setFieldErrors({});
      setMoreOpen(false);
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
  }, [isOpen, initialData, lockedSchoolObj, selectableSchools, schoolName, schoolId]);

  useEffect(() => {
    if (isOpen && lockedSchoolObj) {
      setNomeEscola(lockedSchoolObj.name);
      setSelectedSchoolId(lockedSchoolObj.id);
    }
  }, [isOpen, lockedSchoolObj]);

  useEffect(() => {
    if (!selectedModalityConfig.etapasOuClasses.includes(classeEtapaModulo)) {
      setClasseEtapaModulo(calculatedAgeData.suggestedClass || selectedModalityConfig.etapasOuClasses[0] || '');
    }
    if (calculatedAgeData.suggestedFaixa && selectedModalityConfig.agePresets.includes(calculatedAgeData.suggestedFaixa)) {
      setIdadeEspecificaNivel(calculatedAgeData.suggestedFaixa);
    }
    if (selectedModalityConfig.isSpecialEducation) {
      setNaturezaEscola('Pública');
      setTemNecessidadesEspeciais(true);
    }
  }, [tipoEscolaModalidade, selectedModalityConfig, calculatedAgeData.suggestedFaixa, calculatedAgeData.suggestedClass]);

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
      setTelefone(initialData.telefone || '');
      setTelefoneAlternativo(initialData.telefoneAlternativo || '');
      setEndereco(initialData.endereco || '');
      setProvincia(initialData.provincia || 'Malanje');
      setMunicipio(initialData.municipio || 'Quêssua');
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
      if (initialData.tipoEscolaModalidade) setTipoEscolaModalidade(initialData.tipoEscolaModalidade);
      if (initialData.naturezaEscola) setNaturezaEscola(initialData.naturezaEscola);
      if (initialData.classeEtapaModulo) setClasseEtapaModulo(initialData.classeEtapaModulo);
      if (initialData.idadeEspecificaNivel) setIdadeEspecificaNivel(initialData.idadeEspecificaNivel);
      setSelectedDisabilities(initialData.tiposDeficiencia || initialData.deficienciasInclusivas || []);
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

  const clearErr = (key: string) => {
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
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

    const errors: Record<string, string> = {};
    const trimmedName = nomeCompleto.trim();
    const trimmedDoc = numeroDocumento.trim();
    const effectiveDocType: StudentDocumentType =
      !trimmedDoc ? 'sem Documento' : tipoDocumento === 'sem Documento' ? 'BI' : tipoDocumento;

    const nameVal = validateFullName(trimmedName);
    if (!trimmedName) errors.nomeCompleto = 'Obrigatório';
    else if (!nameVal.isValid) errors.nomeCompleto = 'Nome inválido';

    const birthVal = validateBirthDate(dataNascimento);
    if (!dataNascimento) errors.dataNascimento = 'Obrigatório';
    else if (!birthVal.isValid) errors.dataNascimento = 'Data inválida';

    if (!encarregado.trim()) errors.encarregado = 'Obrigatório';

    if (telefone.trim()) {
      const phoneVal = validateAngolaPhone(telefone, false);
      if (!phoneVal.isValid) errors.telefone = 'Telefone inválido';
    }

    if (effectiveDocType === 'BI' && trimmedDoc) {
      const biVal = validateAngolaBI(trimmedDoc);
      if (!biVal.isValid) {
        errors.numeroDocumento = 'B.I. inválido';
        setMoreOpen(true);
      }
    }

    if (effectiveDocType !== 'sem Documento' && trimmedDoc) {
      const dup = checkDuplicateStudentByIdentification({
        numeroDocumento: trimmedDoc,
        tipoDocumento: effectiveDocType,
        excludeId: initialData?.id,
      });
      if (dup.isDuplicate) {
        errors.numeroDocumento = 'Já registado';
        setMoreOpen(true);
      }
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

    if (!effectiveSchoolName) errors.escola = 'Obrigatório';
    if (!classeEtapaModulo) errors.classeEtapaModulo = 'Obrigatório';

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      const moreFieldKeys = ['numeroDocumento'];
      const firstMoreError = moreFieldKeys.find((k) => Boolean(errors[k]));
      if (firstMoreError) {
        setMoreOpen(true);
        requestAnimationFrame(() => {
          setTimeout(() => {
            const el = document.querySelector<HTMLElement>(`[data-student-field="${firstMoreError}"]`);
            if (el) {
              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
              el.focus({ preventScroll: true });
            }
          }, 50);
        });
      }
      return;
    }

    setFieldErrors({});
    setIsSaving(true);
    setSaveProgress(15);
    setSaveStepLabel('A validar dados...');
    const yieldFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
    try {
      await yieldFrame();
      setSaveProgress(40);
      setSaveStepLabel('A verificar escola e documento...');

      const dualVal = await DualValidationService.validateStudent({
        id: initialData?.id,
        nomeCompleto: trimmedName,
        biOuCedula: trimmedDoc,
        tipoDocumento: effectiveDocType,
        dataNascimento,
        nomeEscola: effectiveSchoolName,
      });
      if (!dualVal.isValid) {
        setSubmitError(dualVal.errors[0] || 'Dados inválidos.');
        setSaveProgress(0);
        setSaveStepLabel('');
        setIsSaving(false);
        return;
      }

      setSaveProgress(72);
      setSaveStepLabel('A guardar matrícula...');
      await yieldFrame();

      const payload: StudentRegistrationData = {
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
        isEnsinoEspecial: selectedModalityConfig.isSpecialEducation,
        tiposDeficiencia: selectedDisabilities,
        classe: classeEtapaModulo,
        turma,
        periodo: turno,
        turno,
        sala,
        escola: effectiveSchoolName,
        schoolId: effectiveSchoolId,
        categoriaEscola: (lockedSchoolObj || selectedSchoolObj)?.category || selectedModalityConfig.categoryName,
        condicaoMatricula: alunoRepetente ? 'repetente' : 'primeira_vez',
        alunoRepetente,
        temNecessidadesEspeciais: temNecessidadesEspeciais || selectedModalityConfig.isSpecialEducation,
        deficienciasInclusivas: selectedDisabilities,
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
      };

      const searchTokens = SearchIndexer.generateSearchTokens([
        payload.nomeCompleto,
        payload.name,
        payload.numeroDocumento,
        payload.escola,
        payload.turma,
        payload.classe,
      ]);

      const saved = saveStudent({ ...payload, searchTokens } as StudentRegistrationData);

      setSaveProgress(90);
      setSaveStepLabel('A actualizar turma e histórico...');
      await yieldFrame();

      incrementTurmaOccupancy(classeEtapaModulo, turma);

      try {
        localStorage.removeItem(STUDENT_DRAFT_STORAGE_KEY);
      } catch {}

      RollbackManager.recordTransaction({
        entityType: 'student',
        entityId: saved.id,
        action: initialData ? 'UPDATE' : 'CREATE',
        description: `${initialData ? 'Actualização de registo' : 'Matrícula'} do aluno ${saved.nomeCompleto || saved.name} (${saved.classe || ''} - ${saved.turma || ''})`,
        authorId: 'admin-current',
        authorName: 'Administrador Escolar',
        authorRole: 'admin',
        previousState: initialData || null,
        newState: saved,
      });

      AuditLogger.log({
        action: initialData ? 'STUDENT_UPDATE' : 'STUDENT_CREATE',
        severity: 'INFO',
        targetId: saved.id,
        targetType: 'Aluno',
        schoolId: saved.escola,
        details: `${initialData ? 'Actualização' : 'Matrícula'} de ${saved.nomeCompleto || saved.name} (${saved.classe || ''} - ${saved.turma}) em ${saved.escola || ''}.`,
      });

      setSaveProgress(100);
      setSaveStepLabel('Concluído');
      onSuccess(saved);
      await new Promise<void>((r) => setTimeout(r, 180));
      setRegisteredStudentForBoletim(saved);
    } finally {
      setIsSaving(false);
      setSaveProgress(0);
      setSaveStepLabel('');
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

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={initialData ? 'Editar Aluno' : 'Registar Aluno'}
      icon="school"
      maxWidthClass="max-w-[640px]"
      bodyClassName="p-6 overflow-y-auto flex-1"
      footer={
        <div className="w-full space-y-3">
          {isSaving && (
            <div className="space-y-1.5" role="status" aria-live="polite">
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-[#383B42] font-medium truncate">
                  {saveStepLabel || 'A processar...'}
                </span>
                <span className="text-[#232529] font-bold tabular-nums shrink-0">
                  {saveProgress}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-[#E8E8ED] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#f75142] transition-[width] duration-200 ease-out"
                  style={{ width: `${saveProgress}%` }}
                />
              </div>
            </div>
          )}

          <div className="w-full flex items-center justify-end gap-2.5">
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
              busyLabel={`${saveProgress}%`}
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

        {/* Campos essenciais */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className={LABEL_CLASS}>Nome completo</label>
            <input
              type="text"
              value={nomeCompleto}
              onChange={(e) => { setNomeCompleto(e.target.value); clearErr('nomeCompleto'); }}
              className={INPUT_CLASS}
            />
            {fieldErrors.nomeCompleto && (
              <p className="mt-1 text-[12px] text-[#f75142]">{fieldErrors.nomeCompleto}</p>
            )}
          </div>

          <div>
            <label className={LABEL_CLASS}>Género</label>
            <SelectWrap>
              <select
                value={genero}
                onChange={(e) => setGenero(e.target.value as 'M' | 'F' | 'Outro')}
                className={SELECT_CLASS}
              >
                <option value="F">Feminino</option>
                <option value="M">Masculino</option>
                <option value="Outro">Outro</option>
              </select>
            </SelectWrap>
          </div>

          <div>
            <label className={LABEL_CLASS}>Data de nascimento</label>
            <SigreDatePicker
              value={dataNascimento}
              onChange={(val) => { setDataNascimento(val); clearErr('dataNascimento'); }}
              placeholder="DD/MM/AAAA"
              minYear={1990}
              maxYear={new Date().getFullYear()}
            />
            {fieldErrors.dataNascimento && (
              <p className="mt-1 text-[12px] text-[#f75142]">{fieldErrors.dataNascimento}</p>
            )}
          </div>

          {!isSchoolLocked && (
            <div className="sm:col-span-2">
              <label className={LABEL_CLASS}>Escola</label>
              <SelectWrap>
                <select
                  value={selectedSchoolId || ''}
                  onChange={(e) => {
                    const found = selectableSchools.find((s) => s.id === e.target.value);
                    if (found) handleSelectSchoolFromSystem(found);
                    clearErr('escola');
                  }}
                  className={SELECT_CLASS}
                >
                  {selectableSchools.map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {sc.name}
                    </option>
                  ))}
                </select>
              </SelectWrap>
              {fieldErrors.escola && (
                <p className="mt-1 text-[12px] text-[#f75142]">{fieldErrors.escola}</p>
              )}
            </div>
          )}

          <div>
            <label className={LABEL_CLASS}>Classe</label>
            <SelectWrap>
              <select
                value={classeEtapaModulo}
                onChange={(e) => { setClasseEtapaModulo(e.target.value); clearErr('classeEtapaModulo'); }}
                className={SELECT_CLASS}
              >
                {selectedModalityConfig.etapasOuClasses.map((cl) => (
                  <option key={cl} value={cl}>
                    {cl}
                  </option>
                ))}
              </select>
            </SelectWrap>
            {fieldErrors.classeEtapaModulo && (
              <p className="mt-1 text-[12px] text-[#f75142]">{fieldErrors.classeEtapaModulo}</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL_CLASS}>Turma</label>
              <SelectWrap>
                <select
                  value={turma}
                  onChange={(e) => setTurma(e.target.value)}
                  className={SELECT_CLASS}
                >
                  {STANDARD_TURMAS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </SelectWrap>
            </div>
            <div>
              <label className={LABEL_CLASS}>Sala</label>
              <SelectWrap>
                <select
                  value={sala}
                  onChange={(e) => setSala(e.target.value)}
                  className={SELECT_CLASS}
                >
                  {STANDARD_ROOMS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </SelectWrap>
            </div>
          </div>

          <div>
            <label className={LABEL_CLASS}>Encarregado</label>
            <input
              type="text"
              value={encarregado}
              onChange={(e) => { setEncarregado(e.target.value); clearErr('encarregado'); }}
              className={INPUT_CLASS}
            />
            {fieldErrors.encarregado && (
              <p className="mt-1 text-[12px] text-[#f75142]">{fieldErrors.encarregado}</p>
            )}
          </div>

          <div>
            <label className={LABEL_CLASS}>Telefone do encarregado</label>
            <input
              type="tel"
              value={telefone}
              onChange={(e) => { setTelefone(e.target.value); clearErr('telefone'); }}
              placeholder="+244 9XX XXX XXX"
              className={`${INPUT_CLASS} font-mono`}
            />
            {fieldErrors.telefone && (
              <p className="mt-1 text-[12px] text-[#f75142]">{fieldErrors.telefone}</p>
            )}
          </div>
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
            <div className="px-4 pb-5 pt-2 grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-[#E8E8ED]">
              <div>
                <label className={LABEL_CLASS}>Tipo de documento</label>
                <SelectWrap>
                  <select
                    value={tipoDocumento}
                    onChange={(e) => setTipoDocumento(e.target.value as StudentDocumentType)}
                    className={SELECT_CLASS}
                  >
                    <option value="BI">Bilhete de Identidade</option>
                    <option value="Cedula">Cédula Pessoal</option>
                    <option value="Assento">Assento de Nascimento</option>
                    <option value="sem Documento">Sem documento</option>
                  </select>
                </SelectWrap>
              </div>

              <div>
                <label className={LABEL_CLASS}>N.º de B.I. / Cédula</label>
                <input
                  type="text"
                  data-student-field="numeroDocumento"
                  value={numeroDocumento}
                  disabled={tipoDocumento === 'sem Documento'}
                  onChange={(e) => { setNumeroDocumento(e.target.value.toUpperCase()); clearErr('numeroDocumento'); }}
                  className={`${INPUT_CLASS} font-mono uppercase disabled:opacity-50`}
                />
                {(fieldErrors.numeroDocumento || liveDocumentConflict) && (
                  <p className="mt-1 text-[12px] text-[#f75142]">
                    {fieldErrors.numeroDocumento || 'Já registado'}
                  </p>
                )}
              </div>

              <div>
                <label className={LABEL_CLASS}>Modalidade</label>
                <SelectWrap>
                  <select
                    value={tipoEscolaModalidade}
                    onChange={(e) => setTipoEscolaModalidade(e.target.value as StudentModalidadeKey)}
                    className={SELECT_CLASS}
                  >
                    {STUDENT_MODALITIES_CATALOG.map((m) => (
                      <option key={m.key} value={m.key}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </SelectWrap>
              </div>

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

              <div className="sm:col-span-2">
                <label className={LABEL_CLASS}>Morada</label>
                <input
                  type="text"
                  value={endereco}
                  onChange={(e) => setEndereco(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label className={LABEL_CLASS}>Província</label>
                <input
                  type="text"
                  value={provincia}
                  onChange={(e) => setProvincia(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label className={LABEL_CLASS}>Município</label>
                <input
                  type="text"
                  value={municipio}
                  onChange={(e) => setMunicipio(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>

              <div className="sm:col-span-2 flex flex-wrap gap-x-5 gap-y-2.5 pt-1">
                <label className="inline-flex items-center gap-2 text-[13px] text-[#383B42] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={albinismo}
                    onChange={(e) => setAlbinismo(e.target.checked)}
                    className="w-4 h-4 accent-[#f75142] rounded"
                  />
                  <span>Albinismo</span>
                </label>
                <label className="inline-flex items-center gap-2 text-[13px] text-[#383B42] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={temNecessidadesEspeciais}
                    onChange={(e) => setTemNecessidadesEspeciais(e.target.checked)}
                    className="w-4 h-4 accent-[#f75142] rounded"
                  />
                  <span>Necessidades especiais</span>
                </label>
                <label className="inline-flex items-center gap-2 text-[13px] text-[#383B42] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alunoRepetente}
                    onChange={(e) => setAlunoRepetente(e.target.checked)}
                    className="w-4 h-4 accent-[#f75142] rounded"
                  />
                  <span>Repetente</span>
                </label>
                <label className="inline-flex items-center gap-2 text-[13px] text-[#383B42] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={transferido}
                    onChange={(e) => setTransferido(e.target.checked)}
                    className="w-4 h-4 accent-[#f75142] rounded"
                  />
                  <span>Transferido</span>
                </label>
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

              {(temNecessidadesEspeciais || selectedModalityConfig.isSpecialEducation) && (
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
                <textarea
                  rows={2}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-[14px] bg-[#F2F2F7] border border-transparent text-[14px] text-[#232529] focus:bg-white focus:outline-none focus:border-[#f75142] focus:ring-3 focus:ring-[#f75142]/15 transition resize-y"
                />
              </div>
            </div>
          </SmoothCollapse>
        </div>
      </form>
    </ModalShell>
  );
};
