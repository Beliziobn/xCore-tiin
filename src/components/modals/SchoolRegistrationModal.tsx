import React, { useState, useEffect, useMemo } from 'react';
import type {
  AdminSchool,
  SchoolRegistrationData,
  SchoolNatureza,
  SchoolOfertaEducativa,
  SchoolDeficiencia,
} from '../../types';
import {
  createNewSchoolRegistrationData,
  convertRegistrationDataToAdminSchool,
  getSchoolRegistrationData,
  DEFICIENCIAS_DISPONIVEIS,
  saveRegisteredSchoolAsync,
  analyzeSchoolEditImpact,
  type SchoolCascadeReport,
} from '../../utils/schoolStorage';
import { getStoredTeachers } from '../../utils/teacherStorage';
import { getStoredStudents, getRegisteredSchoolsFromStorage } from '../../utils/studentStorage';
import { findPotentialDuplicateSchool, isPlaceholderSchoolName } from '../../utils/schoolMatcher';
import { ModalShell, ActionProgressButton } from '../ui/SigrePrimitives';
import { SigreIcon } from '../ui/SigreIcon';
import { SigreLocationSelect } from '../ui/SigreLocationSelect';
import { SigreCheckbox } from '../ui/SigreCheckbox';
import { SigreAutoTextarea } from '../ui/SigreAutoTextarea';
import { EducationLevelPicker } from '../ui/EducationLevelPicker';
import {
  autoStandardizeAngolaPhoneOnChange,
  normalizeEmailInput,
} from '../../utils/smartFieldHelpers';
import { AngolaPhoneLiveGuide, EmailLiveGuide } from '../ui/SmartFieldGuides';
import {
  applyMultiSelectionToSchoolOferta,
  II_CICLO_COURSES,
  schoolOfertaToMultiSelection,
} from '../../data/educationStructure';
import { showGlobalSaveSpinner, hideGlobalSaveSpinner } from '../ui/SaveFeedbackProvider';
import {
  getMunicipalityOptionsForProvince,
  getBairroOptionsForMunicipality,
  inferComunaFromBairroQuessua,
  normalizeGeoText,
  normalizeProvinceName,
  normalizeMunicipioName,
} from '../../data/angolaLocations';
import {
  ValidatedField,
  validatedInputClass,
  validatedTextareaClass,
  formatAngolaPhoneDisplay,
  useFormValidation,
  focusFieldByKey,
} from '../ui/ValidatedField';

interface SchoolRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (
    newSchool: AdminSchool,
    meta?: { alreadyPersisted?: boolean; cascadeReport?: SchoolCascadeReport }
  ) => void | Promise<void>;
  initialData?: SchoolRegistrationData | null;
  existingSchool?: AdminSchool | null;
  defaultProvince?: string;
  defaultMunicipality?: string;
}

type SchoolFieldKey =
  | 'nomeOficial'
  | 'directorNome'
  | 'directorEmail'
  | 'anoCriacao'
  | 'totalSalas'
  | 'turmasFuncionamento';

const SCHOOL_STEPS: ReadonlyArray<{ id: 1 | 2 | 3 | 4 | 5 | 6 | 7; label: string; icon: string }> = [
  { id: 1, label: 'Identificação', icon: 'school' },
  { id: 2, label: 'Natureza', icon: 'verified_user' },
  { id: 3, label: 'Oferta', icon: 'menu_book' },
  { id: 4, label: 'Instalações', icon: 'domain' },
  { id: 5, label: 'Efectivo', icon: 'groups' },
  { id: 6, label: 'Regime', icon: 'schedule' },
  { id: 7, label: 'Validação', icon: 'fact_check' },
];

const FIELD_TAB_MAP: Record<SchoolFieldKey, 1 | 2 | 3 | 4 | 5 | 6 | 7> = {
  nomeOficial: 1,
  directorNome: 1,
  directorEmail: 1,
  anoCriacao: 1,
  totalSalas: 4,
  turmasFuncionamento: 6,
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const SchoolRegistrationModal: React.FC<SchoolRegistrationModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialData,
  existingSchool,
  defaultProvince = 'Malanje',
  defaultMunicipality = 'Quêssua',
}) => {
  const isEditing = Boolean(existingSchool || initialData);

  const [activeTab, setActiveTab] = useState<1 | 2 | 3 | 4 | 5 | 6 | 7>(1);

  // 1. Identificação da Escola
  const [nomeOficial, setNomeOficial] = useState('');
  const [codigoSIGE, setCodigoSIGE] = useState('');
  const [hadExistingSige, setHadExistingSige] = useState(false);
  const [rua, setRua] = useState('');
  const [bairro, setBairro] = useState('');
  const [comuna, setComuna] = useState('Quêssua Sede');
  const [municipio, setMunicipio] = useState(defaultMunicipality);
  const [provincia, setProvincia] = useState(defaultProvince);
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [contactoTelefonico, setContactoTelefonico] = useState('');
  const [emailDireccao, setEmailDireccao] = useState('');
  const [directorNome, setDirectorNome] = useState('');
  const [directorContacto, setDirectorContacto] = useState('');
  const [directorEmail, setDirectorEmail] = useState('');
  const [anoCriacao, setAnoCriacao] = useState<string>('');

  // 2. Natureza da Escola
  const [natureza, setNatureza] = useState<SchoolNatureza>('Pública');

  // 3. Oferta Educativa
  const [oferta, setOferta] = useState<SchoolOfertaEducativa>({
    preEscolar: {
      activo: false,
      creche: false,
      jardim1: false,
      jardim2: false,
      centroInfantil: false,
      cicCec: false,
      iniciacao: false,
    },
    primario: {
      activo: true,
      regular1a6: true,
      adultosModulos: false,
      praeerEtapas: false,
    },
    secundario: {
      activo: false,
      ciclo1Geral: false,
      ciclo1TecnicoProfissional: false,
      ciclo1AdultosEJA: false,
      ciclo2Geral: false,
      ciclo2TecnicoProfissional: false,
      ciclo2FormacaoProfessores: false,
    },
    ensinoEspecial: {
      activo: false,
      preEscolarIniciacao: false,
      primarioEspecial: false,
      ciclo1Especial: false,
      ciclo2Especial: false,
      tiposDeficiencia: [],
    },
  });

  // 4. Infra-estruturas e Capacidade
  const [salasDefinitivas, setSalasDefinitivas] = useState(0);
  const [salasProvisorias, setSalasProvisorias] = useState(0);
  const [salasImprovisadas, setSalasImprovisadas] = useState(0);
  const [salasAoArLivre, setSalasAoArLivre] = useState(0);
  const [turmasFuncionamento, setTurmasFuncionamento] = useState(0);
  const [turnos, setTurnos] = useState<('Manhã' | 'Tarde' | 'Noite')[]>(['Manhã']);
  const [temBiblioteca, setTemBiblioteca] = useState(false);
  const [temCantinaRefeitorio, setTemCantinaRefeitorio] = useState(false);
  const [temAguaPotavel, setTemAguaPotavel] = useState(false);
  const [tipoAgua, setTipoAgua] = useState('');
  const [temElectricidade, setTemElectricidade] = useState(false);
  const [tipoElectricidade, setTipoElectricidade] = useState('');
  const [acessibilidadeDeficiencia, setAcessibilidadeDeficiencia] = useState(false);
  const [detalhesAcessibilidade, setDetalhesAcessibilidade] = useState('');

  // 5. Pessoal e Quota de Alunos
  const [totalAlunosDeclarados, setTotalAlunosDeclarados] = useState(0);
  const [totalEducadoresInfancia, setTotalEducadoresInfancia] = useState(0);
  const [totalAuxiliaresAccaoEducativa, setTotalAuxiliaresAccaoEducativa] = useState(0);
  const [totalDocentesProfessores, setTotalDocentesProfessores] = useState(0);
  const [totalAlfabetizadores, setTotalAlfabetizadores] = useState(0);
  const [totalPessoalNaoDocente, setTotalPessoalNaoDocente] = useState(0);
  const [docentesComFormacao, setDocentesComFormacao] = useState(0);
  const [docentesSemFormacao, setDocentesSemFormacao] = useState(0);

  // 6. Situação de Funcionamento
  const [emPlenoFuncionamento, setEmPlenoFuncionamento] = useState(true);
  const [escolaNovaCriada, setEscolaNovaCriada] = useState(false);
  const [regimeComplexoEscolar, setRegimeComplexoEscolar] = useState(false);
  const [observacoesDificuldades, setObservacoesDificuldades] = useState('');

  // 7. Validação e Documentos
  const [documentoCriacaoNumero, setDocumentoCriacaoNumero] = useState('');
  const [dataDocumentoCriacao, setDataDocumentoCriacao] = useState('');
  const [orgaoEmissor, setOrgaoEmissor] = useState('');
  const [responsavelNome, setResponsavelNome] = useState('');
  const [responsavelCargo, setResponsavelCargo] = useState('');

  const [submitBanner, setSubmitBanner] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmLevelReduction, setConfirmLevelReduction] = useState(false);

  const {
    errors,
    errorCount,
    handleBlur,
    handleChangeRevalidate,
    validateAll,
    resetValidation,
    fieldState,
    setFieldError,
  } = useFormValidation<SchoolFieldKey>();

  useEffect(() => {
    if (!isOpen) return;
    setConfirmLevelReduction(false);

    const effectiveInitialData =
      initialData ||
      existingSchool?.registrationData ||
      (existingSchool ? getSchoolRegistrationData(existingSchool) : null);

    if (effectiveInitialData) {
      setNomeOficial(existingSchool?.name || effectiveInitialData.nomeOficial || '');
      const existingSige = (existingSchool?.codigoSIGE || effectiveInitialData.codigoSIGE || '').trim();
      setCodigoSIGE(existingSige);
      setHadExistingSige(Boolean(existingSige));
      setRua(effectiveInitialData.endereco?.rua || '');
      setBairro(effectiveInitialData.endereco?.bairro || '');
      setComuna(effectiveInitialData.endereco?.comuna || 'Quêssua Sede');
      const initProv = normalizeProvinceName(effectiveInitialData.endereco?.provincia || defaultProvince);
      setProvincia(initProv);
      setMunicipio(normalizeMunicipioName(effectiveInitialData.endereco?.municipio || defaultMunicipality, initProv));
      setLatitude(effectiveInitialData.coordenadas?.latitude || '');
      setLongitude(effectiveInitialData.coordenadas?.longitude || '');
      setContactoTelefonico(
        formatAngolaPhoneDisplay(existingSchool?.phone || effectiveInitialData.contactoTelefonico || '')
      );
      setEmailDireccao(existingSchool?.email || effectiveInitialData.emailDireccao || '');
      setDirectorNome(existingSchool?.directorName || effectiveInitialData.director?.nome || '');
      setDirectorContacto(
        formatAngolaPhoneDisplay(effectiveInitialData.director?.contacto || existingSchool?.phone || '')
      );
      setDirectorEmail(effectiveInitialData.director?.email || '');
      const rawAno = effectiveInitialData.anoCriacao;
      setAnoCriacao(rawAno !== undefined && rawAno !== null && String(rawAno).trim() !== '' && String(rawAno) !== '0' ? String(rawAno) : '');
      const rawNat = String(existingSchool?.natureza || effectiveInitialData.natureza || 'Pública');
      setNatureza((rawNat.toLowerCase().includes('comparticipada') ? 'Público-Privada' : rawNat) as SchoolNatureza);
      if (effectiveInitialData.oferta) {
        setOferta(effectiveInitialData.oferta);
      }

      setSalasDefinitivas(
        effectiveInitialData.infraestrutura?.salasDefinitivas ??
          (existingSchool ? Math.max(0, Math.round(existingSchool.roomsCount * 0.8)) : 0)
      );
      setSalasProvisorias(
        effectiveInitialData.infraestrutura?.salasProvisorias ??
          (existingSchool ? Math.max(0, Math.round(existingSchool.roomsCount * 0.2)) : 0)
      );
      setSalasImprovisadas(effectiveInitialData.infraestrutura?.salasImprovisadas || 0);
      setSalasAoArLivre(effectiveInitialData.infraestrutura?.salasAoArLivre || 0);
      setTurmasFuncionamento(
        effectiveInitialData.infraestrutura?.turmasFuncionamento ??
          existingSchool?.turmasCount ??
          0
      );
      setTurnos(effectiveInitialData.infraestrutura?.turnos || ['Manhã']);
      setTemBiblioteca(Boolean(effectiveInitialData.infraestrutura?.temBiblioteca));
      setTemCantinaRefeitorio(Boolean(effectiveInitialData.infraestrutura?.temCantinaRefeitorio));
      setTemAguaPotavel(Boolean(effectiveInitialData.infraestrutura?.temAguaPotavel));
      setTipoAgua(effectiveInitialData.infraestrutura?.tipoAgua || '');
      setTemElectricidade(Boolean(effectiveInitialData.infraestrutura?.temElectricidade));
      setTipoElectricidade(effectiveInitialData.infraestrutura?.tipoElectricidade || '');
      setAcessibilidadeDeficiencia(Boolean(effectiveInitialData.infraestrutura?.acessibilidadeDeficiencia));
      setDetalhesAcessibilidade(effectiveInitialData.infraestrutura?.detalhesAcessibilidade || '');

      setTotalEducadoresInfancia(effectiveInitialData.pessoal?.totalEducadoresInfancia || 0);
      setTotalAuxiliaresAccaoEducativa(effectiveInitialData.pessoal?.totalAuxiliaresAccaoEducativa || 0);
      setTotalDocentesProfessores(
        effectiveInitialData.pessoal?.totalDocentesProfessores ??
          existingSchool?.teachersCount ??
          0
      );
      setTotalAlfabetizadores(effectiveInitialData.pessoal?.totalAlfabetizadores || 0);
      setTotalPessoalNaoDocente(effectiveInitialData.pessoal?.totalPessoalNaoDocente || 0);
      setDocentesComFormacao(
        effectiveInitialData.pessoal?.docentesComFormacaoPedagogica ??
          (existingSchool ? Math.max(0, Math.round(existingSchool.teachersCount * 0.85)) : 0)
      );
      setDocentesSemFormacao(
        effectiveInitialData.pessoal?.docentesSemFormacaoPedagogica ??
          (existingSchool ? Math.max(0, Math.round(existingSchool.teachersCount * 0.15)) : 0)
      );
      setTotalAlunosDeclarados(
        typeof effectiveInitialData.pessoal?.totalAlunosDeclarados === 'number'
          ? effectiveInitialData.pessoal.totalAlunosDeclarados
          : existingSchool?.declaredStudentsCount ??
            ((existingSchool?.studentsWithDocs || 0) + (existingSchool?.studentsWithoutDocs || 0))
      );

      setEmPlenoFuncionamento(effectiveInitialData.situacao?.emPlenoFuncionamento ?? true);
      setEscolaNovaCriada(Boolean(effectiveInitialData.situacao?.escolaNovaCriada));
      setRegimeComplexoEscolar(Boolean(effectiveInitialData.situacao?.regimeComplexoEscolar));
      setObservacoesDificuldades(effectiveInitialData.situacao?.observacoesDificuldades || '');

      setDocumentoCriacaoNumero(effectiveInitialData.validacao?.documentoCriacaoNumero || '');
      setDataDocumentoCriacao(effectiveInitialData.validacao?.dataDocumentoCriacao || '');
      setOrgaoEmissor(effectiveInitialData.validacao?.orgaoEmissor || '');
      setResponsavelNome(effectiveInitialData.validacao?.responsavelPreenchimentoNome || '');
      setResponsavelCargo(effectiveInitialData.validacao?.responsavelPreenchimentoCargo || '');
    } else {
      const template = createNewSchoolRegistrationData({
        endereco: {
          rua: '',
          bairro: '',
          comuna: 'Quêssua Sede',
          municipio: defaultMunicipality,
          provincia: defaultProvince,
        },
      });
      setNomeOficial('');
      setCodigoSIGE('');
      setHadExistingSige(false);
      setRua('');
      setBairro('');
      setComuna('Quêssua Sede');
      setMunicipio(defaultMunicipality);
      setProvincia(defaultProvince);
      setLatitude('');
      setLongitude('');
      setContactoTelefonico('');
      setEmailDireccao('');
      setDirectorNome('');
      setDirectorContacto('');
      setDirectorEmail('');
      setAnoCriacao('');
      setNatureza('Pública');
      setOferta(template.oferta);
      setSalasDefinitivas(0);
      setSalasProvisorias(0);
      setSalasImprovisadas(0);
      setSalasAoArLivre(0);
      setTurmasFuncionamento(0);
      setTurnos(['Manhã']);
      setTemBiblioteca(false);
      setTemCantinaRefeitorio(false);
      setTemAguaPotavel(false);
      setTipoAgua('');
      setTemElectricidade(false);
      setTipoElectricidade('');
      setAcessibilidadeDeficiencia(false);
      setDetalhesAcessibilidade('');
      setTotalEducadoresInfancia(0);
      setTotalAuxiliaresAccaoEducativa(0);
      setTotalDocentesProfessores(0);
      setTotalAlfabetizadores(0);
      setTotalPessoalNaoDocente(0);
      setDocentesComFormacao(0);
      setDocentesSemFormacao(0);
      setTotalAlunosDeclarados(0);
      setEmPlenoFuncionamento(true);
      setEscolaNovaCriada(false);
      setRegimeComplexoEscolar(false);
      setObservacoesDificuldades('');
      setDocumentoCriacaoNumero('');
      setDataDocumentoCriacao('');
      setOrgaoEmissor('');
      setResponsavelNome('');
      setResponsavelCargo('');
    }
    setActiveTab(1);
    setSubmitBanner(null);
    resetValidation();
  }, [isOpen, initialData, existingSchool, defaultMunicipality, defaultProvince, resetValidation]);

  const handleToggleSpecialEducation = (enabled: boolean) => {
    setOferta((prev) => ({
      ...prev,
      ensinoEspecial: {
        ...prev.ensinoEspecial,
        activo: enabled,
        tiposDeficiencia:
          enabled && prev.ensinoEspecial.tiposDeficiencia.length === 0
            ? ['Auditiva', 'Intelectual', 'Visual']
            : prev.ensinoEspecial.tiposDeficiencia,
        primarioEspecial: enabled ? true : prev.ensinoEspecial.primarioEspecial,
      },
    }));
    if (enabled) {
      setNatureza('Pública');
    }
  };

  const handleToggleTurno = (t: 'Manhã' | 'Tarde' | 'Noite') => {
    setTurnos((prev) => {
      if (prev.includes(t)) {
        if (prev.length === 1) return prev;
        return prev.filter((item) => item !== t);
      }
      return [...prev, t];
    });
  };

  const handleToggleDeficiencia = (def: SchoolDeficiencia) => {
    setOferta((prev) => {
      const exists = prev.ensinoEspecial.tiposDeficiencia.includes(def);
      const updated = exists
        ? prev.ensinoEspecial.tiposDeficiencia.filter((d) => d !== def)
        : [...prev.ensinoEspecial.tiposDeficiencia, def];
      return {
        ...prev,
        ensinoEspecial: {
          ...prev.ensinoEspecial,
          tiposDeficiencia: updated,
        },
      };
    });
  };

  const applyEducationalPreset = (preset: 'primario' | 'complexo' | 'secundario' | 'especial') => {
    if (preset === 'primario') {
      setOferta((prev) => ({
        ...applyMultiSelectionToSchoolOferta(prev, {
          pre_escolar: ['Iniciação'],
          primario_regular: ['1.ª Classe', '2.ª Classe', '3.ª Classe', '4.ª Classe', '5.ª Classe', '6.ª Classe'],
        }),
        ensinoEspecial: { ...prev.ensinoEspecial, activo: false },
      }));
    } else if (preset === 'complexo') {
      setOferta((prev) => ({
        ...applyMultiSelectionToSchoolOferta(prev, {
          pre_escolar: ['Iniciação'],
          primario_regular: ['1.ª Classe', '2.ª Classe', '3.ª Classe', '4.ª Classe', '5.ª Classe', '6.ª Classe'],
          secundario_i_ciclo: ['7.ª Classe', '8.ª Classe', '9.ª Classe'],
        }),
        ensinoEspecial: { ...prev.ensinoEspecial, activo: false },
      }));
      setRegimeComplexoEscolar(true);
    } else if (preset === 'secundario') {
      setOferta((prev) =>
        applyMultiSelectionToSchoolOferta(prev, {
          secundario_i_ciclo: ['7.ª Classe', '8.ª Classe', '9.ª Classe'],
          secundario_ii_ciclo: [...II_CICLO_COURSES],
        })
      );
    } else if (preset === 'especial') {
      handleToggleSpecialEducation(true);
    }
  };

  const totalSalas = salasDefinitivas + salasProvisorias + salasImprovisadas + salasAoArLivre;

  const existingSchoolsList = useMemo(() => {
    if (!isOpen) return [];
    return getRegisteredSchoolsFromStorage();
  }, [isOpen]);

  const duplicateCheck = useMemo(() => {
    if (!nomeOficial.trim()) return null;
    const editingId = initialData?.id || existingSchool?.id;
    return findPotentialDuplicateSchool(nomeOficial, existingSchoolsList, {
      excludeId: editingId,
      codigoSIGE,
    });
  }, [nomeOficial, codigoSIGE, existingSchoolsList, initialData?.id, existingSchool?.id]);

  const validateNomeOficial = (val = nomeOficial): string | undefined => {
    const trimmed = val.trim();
    if (!trimmed) return 'Informe o nome oficial da escola.';
    if (isPlaceholderSchoolName(trimmed)) return 'Informe o nome real da escola.';
    if (duplicateCheck) {
      return `Já existe "${duplicateCheck.matchedSchool.name}". Edite o registo existente.`;
    }
    return undefined;
  };

  const validateDirectorNome = (val = directorNome): string | undefined => {
    if (!val.trim()) return 'Informe o nome do director.';
    return undefined;
  };

  const validateDirectorEmail = (val = directorEmail): string | undefined => {
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    if (!EMAIL_RE.test(trimmed)) return 'E-mail inválido.';
    return undefined;
  };

  const validateAnoCriacao = (val = anoCriacao): string | undefined => {
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    const num = Number(trimmed);
    if (!Number.isInteger(num) || num < 1900 || num > new Date().getFullYear() + 1) {
      return 'Indique um ano válido.';
    }
    return undefined;
  };

  const validateTotalSalas = (count = totalSalas): string | undefined => {
    if (count < 1) return 'Informe pelo menos 1 sala de aula.';
    return undefined;
  };

  const validateCurrentStepAndAdvance = () => {
    if (activeTab === 1) {
      const eNome = validateNomeOficial();
      const eDir = validateDirectorNome();
      const eEmail = validateDirectorEmail();
      const eAno = validateAnoCriacao();
      if (eNome) setFieldError('nomeOficial', eNome);
      if (eDir) setFieldError('directorNome', eDir);
      if (eEmail) setFieldError('directorEmail', eEmail);
      if (eAno) setFieldError('anoCriacao', eAno);
      const first = eNome ? 'nomeOficial' : eDir ? 'directorNome' : eEmail ? 'directorEmail' : eAno ? 'anoCriacao' : null;
      if (first) {
        focusFieldByKey(first);
        return;
      }
    }
    if (activeTab === 4) {
      const eSalas = validateTotalSalas();
      if (eSalas) {
        setFieldError('totalSalas', eSalas);
        focusFieldByKey('salasDefinitivas');
        return;
      }
    }
    setActiveTab((prev) => Math.min(7, prev + 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7);
  };

  const performSave = async () => {
    setSubmitBanner(null);

    const validation = validateAll({
      nomeOficial: validateNomeOficial(),
      directorNome: validateDirectorNome(),
      directorEmail: validateDirectorEmail(),
      anoCriacao: validateAnoCriacao(),
      totalSalas: validateTotalSalas(),
    });

    if (!validation.valid) {
      const firstKey = validation.firstErrorKey;
      if (firstKey) {
        setActiveTab(FIELD_TAB_MAP[firstKey]);
        focusFieldByKey(firstKey === 'totalSalas' ? 'salasDefinitivas' : firstKey);
      }
      return;
    }

    if (oferta.ensinoEspecial.activo && natureza !== 'Pública') {
      setNatureza('Pública');
      setSubmitBanner('Escolas com Ensino Especial são da rede pública.');
      setActiveTab(2);
      return;
    }

    if (editImpact?.hasLevelReductionConflict && !confirmLevelReduction) {
      setActiveTab(7);
      setSubmitBanner('Confirme o impacto da redução de oferta educativa antes de guardar.');
      return;
    }

    setIsSaving(true);
    showGlobalSaveSpinner(isEditing ? 'A actualizar escola...' : 'A guardar escola...');
    try {
      const parsedAno = anoCriacao.trim() ? Number(anoCriacao.trim()) : '';
      const cleanedSchoolPhone = formatAngolaPhoneDisplay(contactoTelefonico);
      const cleanedDirectorPhone = formatAngolaPhoneDisplay(directorContacto);

      const registrationData: SchoolRegistrationData = {
        id: initialData?.id || existingSchool?.id || `sch-${Date.now()}`,
        nomeOficial: nomeOficial.trim(),
        codigoSIGE: codigoSIGE.trim() || `SIGE-${Math.floor(100000 + Math.random() * 900000)}`,
        natureza,
        anoCriacao: parsedAno,
        contactoTelefonico: cleanedSchoolPhone,
        emailDireccao: emailDireccao.trim(),
        endereco: {
          rua: rua.trim(),
          bairro: bairro.trim(),
          comuna: comuna.trim(),
          municipio: municipio.trim(),
          provincia: provincia.trim(),
        },
        coordenadas: {
          latitude: latitude.trim(),
          longitude: longitude.trim(),
        },
        director: {
          nome: directorNome.trim(),
          contacto: cleanedDirectorPhone,
          email: directorEmail.trim(),
        },
        oferta,
        infraestrutura: {
          salasDefinitivas: Number(salasDefinitivas) || 0,
          salasProvisorias: Number(salasProvisorias) || 0,
          salasImprovisadas: Number(salasImprovisadas) || 0,
          salasAoArLivre: Number(salasAoArLivre) || 0,
          totalSalas: Number(totalSalas) || 0,
          turmasFuncionamento: Number(turmasFuncionamento) || 0,
          turnos,
          temBiblioteca,
          temCantinaRefeitorio,
          temAguaPotavel,
          tipoAgua,
          temElectricidade,
          tipoElectricidade,
          acessibilidadeDeficiencia,
          detalhesAcessibilidade,
        },
        pessoal: {
          totalEducadoresInfancia: Number(totalEducadoresInfancia) || 0,
          totalAuxiliaresAccaoEducativa: Number(totalAuxiliaresAccaoEducativa) || 0,
          totalDocentesProfessores: Number(totalDocentesProfessores) || 0,
          totalAlfabetizadores: Number(totalAlfabetizadores) || 0,
          totalPessoalNaoDocente: Number(totalPessoalNaoDocente) || 0,
          docentesComFormacaoPedagogica: Number(docentesComFormacao) || 0,
          docentesSemFormacaoPedagogica: Number(docentesSemFormacao) || 0,
          totalAlunosDeclarados: Number(totalAlunosDeclarados) || 0,
        },
        situacao: {
          emPlenoFuncionamento,
          escolaNovaCriada,
          regimeComplexoEscolar,
          observacoesDificuldades: observacoesDificuldades.trim(),
        },
        validacao: {
          documentoCriacaoNumero: documentoCriacaoNumero.trim(),
          dataDocumentoCriacao: dataDocumentoCriacao.trim(),
          orgaoEmissor: orgaoEmissor.trim(),
          dataUltimaActualizacao: new Date().toISOString(),
          responsavelPreenchimentoNome: responsavelNome.trim(),
          responsavelPreenchimentoCargo: responsavelCargo.trim(),
        },
        historicoAlteracoes: [
          ...(initialData?.historicoAlteracoes || []),
          {
            id: `audit-${Date.now()}`,
            data: new Date().toISOString(),
            usuario: responsavelNome.trim() || 'Administrador Municipal',
            cargo: responsavelCargo.trim() || 'Técnico de Estatística',
            acao: isEditing ? 'Actualização de Escola' : 'Novo Registo de Escola',
            detalhes: `Registo actualizado para ${nomeOficial.trim()} (${natureza}).`,
          },
        ],
      };

      const finalSchool = convertRegistrationDataToAdminSchool(
        registrationData,
        existingSchool || undefined
      );
      const saveRes = await saveRegisteredSchoolAsync(finalSchool);
      if (!saveRes.ok) {
        setSubmitBanner(saveRes.error || 'Não foi possível confirmar a gravação da escola no servidor.');
        return;
      }
      await Promise.resolve(
        onSuccess(saveRes.school!, {
          alreadyPersisted: true,
          cascadeReport: saveRes.cascadeReport,
        })
      );
      onClose();
    } finally {
      hideGlobalSaveSpinner();
      setIsSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    performSave();
  };

  const schoolQuotaStats = useMemo(() => {
    if (!isOpen || activeTab !== 5) return { regStudents: 0, pendStudents: 0, regTeachers: 0, pendTeachers: 0 };
    const normName = nomeOficial.trim().toLowerCase();
    const schId = existingSchool?.id || initialData?.id || '';
    const regStudents = getStoredStudents().filter((s) => {
      const mId = Boolean(schId && s.schoolId === schId);
      const sSchool = (s.escola || (s as any).nomeEscola || '').trim().toLowerCase();
      return mId || Boolean(normName && sSchool === normName);
    }).length;
    const regTeachers = getStoredTeachers().filter((t) => {
      const mId = Boolean(schId && t.escolaId === schId);
      const mName = Boolean(normName && t.nomeEscola.trim().toLowerCase() === normName);
      return mId || mName;
    }).length;
    return {
      regStudents,
      pendStudents: Math.max(0, totalAlunosDeclarados - regStudents),
      regTeachers,
      pendTeachers: Math.max(0, totalDocentesProfessores - regTeachers),
    };
  }, [isOpen, activeTab, nomeOficial, existingSchool?.id, initialData?.id, totalAlunosDeclarados, totalDocentesProfessores]);

  const editImpact = useMemo(() => {
    if (!isOpen || !isEditing || !existingSchool) return null;
    const baseReg = existingSchool.registrationData || getSchoolRegistrationData(existingSchool);
    return analyzeSchoolEditImpact(existingSchool, {
      ...baseReg,
      nomeOficial: nomeOficial.trim() || baseReg.nomeOficial,
      natureza,
      oferta,
      situacao: {
        ...baseReg.situacao,
        emPlenoFuncionamento,
        escolaNovaCriada,
        regimeComplexoEscolar,
        observacoesDificuldades,
      },
    });
  }, [
    isOpen,
    isEditing,
    existingSchool,
    nomeOficial,
    natureza,
    oferta,
    emPlenoFuncionamento,
    escolaNovaCriada,
    regimeComplexoEscolar,
    observacoesDificuldades,
  ]);

  const footer = (
    <div className="w-full flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        {activeTab > 1 && (
          <button
            type="button"
            onClick={() => setActiveTab((prev) => Math.max(1, prev - 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7)}
            className="h-10 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <SigreIcon name="chevron_left" size={18} hoverEffect="none" />
            <span>Voltar</span>
          </button>
        )}
        {errorCount > 0 && (
          <span className="text-[12.5px] font-semibold text-[#E05A4F] inline-flex items-center gap-1.5">
            <SigreIcon name="error" size={16} hoverEffect="none" />
            <span>
              {errorCount} {errorCount === 1 ? 'campo por corrigir' : 'campos por corrigir'}
            </span>
          </span>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onClose}
          className="h-10 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] text-[13px] font-semibold transition-colors cursor-pointer"
        >
          Cancelar
        </button>

        {activeTab < 7 ? (
          <button
            type="button"
            onClick={validateCurrentStepAndAdvance}
            className="h-10 px-5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <span>Continuar</span>
            <SigreIcon name="chevron_right" size={18} hoverEffect="none" />
          </button>
        ) : (
          <ActionProgressButton
            type="button"
            onClick={performSave}
            isLoading={isSaving}
            label={isEditing ? 'Guardar alterações' : 'Registar escola'}
            loadingLabel="A guardar..."
            icon="check"
          />
        )}
      </div>
    </div>
  );

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      icon="school"
      title={isEditing ? 'Editar Escola' : 'Registar Nova Escola'}
      subtitle={`Passo ${activeTab} de 7`}
      bodyClassName="flex-1 overflow-y-auto px-6 sm:px-7 py-5 space-y-5"
      footer={footer}
    >
      {/* Clean wrapped step tabs — zero horizontal clip */}
      <div className="bg-[#F3F5F8] p-1.5 rounded-[18px] flex flex-wrap items-center gap-1">
        {SCHOOL_STEPS.map((step) => {
          const isActive = activeTab === step.id;
          return (
            <button
              key={step.id}
              type="button"
              onClick={() => setActiveTab(step.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[12px] text-[12.5px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-white text-[#232529] shadow-[0_2px_8px_rgba(35,37,41,0.06)]'
                  : 'text-[#6E6E73] hover:text-[#232529]'
              }`}
            >
              <SigreIcon
                name={step.icon}
                size={16}
                filled={isActive}
                hoverEffect="none"
                className={isActive ? 'text-[#E05A4F]' : 'text-[#6E6E73]'}
              />
              <span>{step.label}</span>
            </button>
          );
        })}
      </div>

      {submitBanner && (
        <div
          role="alert"
          className="px-4 py-3 rounded-[16px] bg-[#E05A4F]/[0.06] text-[#E05A4F] text-[13px] font-medium flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 min-w-0">
            <SigreIcon name="error" size={18} hoverEffect="none" className="shrink-0" />
            <span>{submitBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setSubmitBanner(null)}
            className="text-xs font-semibold hover:underline cursor-pointer shrink-0"
          >
            Fechar
          </button>
        </div>
      )}

      <form id="school-registration-modal" onSubmit={handleSubmit} noValidate className="space-y-5">
        {/* ================= STEP 1: IDENTIFICAÇÃO ================= */}
        {activeTab === 1 && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <ValidatedField
                label="Nome Oficial da Escola"
                htmlFor="sch-nome"
                required
                error={errors.nomeOficial}
                valid={fieldState('nomeOficial', Boolean(nomeOficial.trim())) === 'valid'}
                className="md:col-span-2"
              >
                <input
                  id="sch-nome"
                  data-field="nomeOficial"
                  type="text"
                  value={nomeOficial}
                  onChange={(e) => {
                    setNomeOficial(e.target.value);
                    handleChangeRevalidate('nomeOficial', () => validateNomeOficial(e.target.value));
                  }}
                  onBlur={() => handleBlur('nomeOficial', () => validateNomeOficial())}
                  placeholder="Escola Primária N.º 42 de Quêssua"
                  className={validatedInputClass(
                    fieldState('nomeOficial', Boolean(nomeOficial.trim())),
                    'font-medium'
                  )}
                />
              </ValidatedField>

              <ValidatedField
                label="Código SIGE"
                htmlFor="sch-sige"
              >
                <input
                  id="sch-sige"
                  type="text"
                  value={codigoSIGE}
                  onChange={(e) => setCodigoSIGE(e.target.value)}
                  placeholder="SIGE-774102"
                  className={validatedInputClass('idle', 'font-mono text-[13px]')}
                />
              </ValidatedField>
            </div>

            {!isEditing && (
              <div className="flex items-center gap-1.5 flex-wrap -mt-2">
                {[
                  'Escola Primária N.º ',
                  'Complexo Escolar N.º ',
                  'Colégio ',
                  'Liceu ',
                  'Magistério Primário ',
                ].map((prefix) => (
                  <button
                    key={prefix}
                    type="button"
                    onClick={() => {
                      setNomeOficial(prefix);
                      handleChangeRevalidate('nomeOficial', () => validateNomeOficial(prefix));
                    }}
                    className="px-2.5 py-1 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#383B42] text-[11.5px] font-medium transition-colors cursor-pointer"
                  >
                    {prefix.trim()}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <ValidatedField
                label="Ano de Fundação"
                htmlFor="sch-ano"
                error={errors.anoCriacao}
                valid={fieldState('anoCriacao', Boolean(anoCriacao.trim())) === 'valid'}
              >
                <input
                  id="sch-ano"
                  data-field="anoCriacao"
                  type="number"
                  min={1900}
                  max={new Date().getFullYear() + 1}
                  value={anoCriacao}
                  onChange={(e) => {
                    setAnoCriacao(e.target.value);
                    handleChangeRevalidate('anoCriacao', () => validateAnoCriacao(e.target.value));
                  }}
                  onBlur={() => handleBlur('anoCriacao', () => validateAnoCriacao())}
                  placeholder="1998"
                  className={validatedInputClass(
                    fieldState('anoCriacao', Boolean(anoCriacao.trim())),
                    'tabular-nums'
                  )}
                />
              </ValidatedField>

              <ValidatedField label="Telefone da Escola" htmlFor="sch-tel">
                <input
                  id="sch-tel"
                  type="tel"
                  value={contactoTelefonico}
                  onChange={(e) =>
                    setContactoTelefonico(autoStandardizeAngolaPhoneOnChange(e.target.value, contactoTelefonico))
                  }
                  onBlur={() => setContactoTelefonico((v) => formatAngolaPhoneDisplay(v))}
                  placeholder="+244 9XX XXX XXX"
                  className={validatedInputClass('idle', 'tabular-nums')}
                />
                <AngolaPhoneLiveGuide
                  value={contactoTelefonico}
                  onApplyFormatted={(formatted) => setContactoTelefonico(formatted)}
                />
              </ValidatedField>

              <ValidatedField label="E-mail da Direcção" htmlFor="sch-email">
                <input
                  id="sch-email"
                  type="email"
                  value={emailDireccao}
                  onChange={(e) => setEmailDireccao(e.target.value)}
                  onBlur={() => setEmailDireccao((v) => normalizeEmailInput(v))}
                  placeholder="escola@exemplo.ao"
                  className={validatedInputClass('idle')}
                />
                <EmailLiveGuide
                  value={emailDireccao}
                  onApplySuggestion={(nextEmail) => setEmailDireccao(nextEmail)}
                />
              </ValidatedField>
            </div>

            {/* Localização */}
            <div className="p-4 sm:p-5 rounded-[20px] bg-[#F8F9FA] space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-[13px] font-semibold text-[#232529]">
                  <SigreIcon name="location_on" size={18} className="text-[#E05A4F]" hoverEffect="none" />
                  <span>Localização</span>
                </div>
                {comuna && (
                  <span className="text-[12px] font-medium text-[#6E6E73]">
                    Comuna / Área: <span className="text-[#232529]">{comuna}</span>
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <ValidatedField label="Província" htmlFor="sch-provincia" hasCustomChevron>
                  <SigreLocationSelect
                    id="sch-provincia"
                    kind="provincia"
                    value={provincia}
                    onChange={(nextProv) => {
                      const normProv = normalizeProvinceName(nextProv);
                      setProvincia(normProv);
                      const allowedMuns = getMunicipalityOptionsForProvince(normProv);
                      if (
                        !allowedMuns.some(
                          (m) => normalizeGeoText(m.name) === normalizeGeoText(municipio)
                        )
                      ) {
                        const nextMun =
                          normProv === 'Malanje' ? 'Quêssua' : allowedMuns[0]?.name || '';
                        setMunicipio(nextMun);
                        const allowedBairros = getBairroOptionsForMunicipality(nextMun);
                        if (
                          !allowedBairros.some(
                            (b) => normalizeGeoText(b.name) === normalizeGeoText(bairro)
                          )
                        ) {
                          setBairro('');
                          setComuna(nextMun === 'Quêssua' ? 'Quêssua Sede' : nextMun ? `${nextMun} Sede` : '');
                        }
                      }
                    }}
                    aria-label="Província da escola"
                  />
                </ValidatedField>

                <ValidatedField label="Município" htmlFor="sch-municipio" hasCustomChevron>
                  <SigreLocationSelect
                    id="sch-municipio"
                    kind="municipio"
                    province={provincia}
                    value={municipio}
                    onChange={(nextMun) => {
                      const normMun = normalizeMunicipioName(nextMun, provincia);
                      setMunicipio(normMun);
                      const allowedBairros = getBairroOptionsForMunicipality(normMun);
                      if (
                        !allowedBairros.some(
                          (b) => normalizeGeoText(b.name) === normalizeGeoText(bairro)
                        )
                      ) {
                        setBairro('');
                        setComuna(normMun === 'Quêssua' ? 'Quêssua Sede' : normMun ? `${normMun} Sede` : '');
                      }
                    }}
                    aria-label="Município da escola"
                  />
                </ValidatedField>

                <ValidatedField label="Morada / Bairro" htmlFor="sch-bairro" hasCustomChevron>
                  <SigreLocationSelect
                    id="sch-bairro"
                    kind="bairro"
                    province={provincia}
                    municipality={municipio}
                    value={bairro}
                    onChange={(nextBairro) => {
                      setBairro(nextBairro);
                      if (normalizeGeoText(municipio) === 'quessua') {
                        setComuna(inferComunaFromBairroQuessua(nextBairro));
                      } else {
                        const matchedOpt = getBairroOptionsForMunicipality(municipio).find(
                          (b) => normalizeGeoText(b.name) === normalizeGeoText(nextBairro)
                        );
                        setComuna(matchedOpt?.comuna || (municipio ? `${municipio} Sede` : ''));
                      }
                    }}
                    aria-label="Bairro ou localidade da escola"
                  />
                </ValidatedField>
              </div>
            </div>

            {/* Director */}
            <div className="p-4 sm:p-5 pb-6 mb-3 rounded-[20px] bg-[#F8F9FA] space-y-4">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-[#232529]">
                <SigreIcon name="person" size={18} className="text-[#E05A4F]" hoverEffect="none" />
                <span>Director da Escola</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <ValidatedField
                  label="Nome do Director"
                  htmlFor="sch-dir-nome"
                  required
                  error={errors.directorNome}
                  valid={fieldState('directorNome', Boolean(directorNome.trim())) === 'valid'}
                >
                  <input
                    id="sch-dir-nome"
                    data-field="directorNome"
                    type="text"
                    value={directorNome}
                    onChange={(e) => {
                      setDirectorNome(e.target.value);
                      handleChangeRevalidate('directorNome', () => validateDirectorNome(e.target.value));
                    }}
                    onBlur={() => handleBlur('directorNome', () => validateDirectorNome())}
                    placeholder="Nome completo"
                    className={validatedInputClass(
                      fieldState('directorNome', Boolean(directorNome.trim()))
                    )}
                  />
                </ValidatedField>

                <ValidatedField label="Telefone do Director" htmlFor="sch-dir-tel">
                  <input
                    id="sch-dir-tel"
                    type="tel"
                    value={directorContacto}
                    onChange={(e) =>
                      setDirectorContacto(autoStandardizeAngolaPhoneOnChange(e.target.value, directorContacto))
                    }
                    onBlur={() => setDirectorContacto((v) => formatAngolaPhoneDisplay(v))}
                    placeholder="+244 9XX XXX XXX"
                    className={validatedInputClass('idle', 'tabular-nums')}
                  />
                  <AngolaPhoneLiveGuide
                    value={directorContacto}
                    onApplyFormatted={(formatted) => setDirectorContacto(formatted)}
                  />
                </ValidatedField>

                <ValidatedField
                  label="E-mail do Director"
                  htmlFor="sch-dir-email"
                  error={errors.directorEmail}
                  valid={fieldState('directorEmail', Boolean(directorEmail.trim())) === 'valid'}
                >
                  <input
                    id="sch-dir-email"
                    data-field="directorEmail"
                    type="email"
                    value={directorEmail}
                    onChange={(e) => {
                      setDirectorEmail(e.target.value);
                      handleChangeRevalidate('directorEmail', () => validateDirectorEmail(e.target.value));
                    }}
                    onBlur={() => {
                      const normalized = normalizeEmailInput(directorEmail);
                      if (normalized !== directorEmail) setDirectorEmail(normalized);
                      handleBlur('directorEmail', () => validateDirectorEmail(normalized));
                    }}
                    placeholder="director@exemplo.ao"
                    className={validatedInputClass(
                      fieldState('directorEmail', Boolean(directorEmail.trim()))
                    )}
                  />
                  <EmailLiveGuide
                    value={directorEmail}
                    onApplySuggestion={(nextEmail) => {
                      setDirectorEmail(nextEmail);
                      handleChangeRevalidate('directorEmail', () => validateDirectorEmail(nextEmail));
                    }}
                  />
                </ValidatedField>
              </div>
            </div>
          </div>
        )}

        {/* ================= STEP 2: NATUREZA ================= */}
        {activeTab === 2 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                {
                  id: 'Pública' as SchoolNatureza,
                  title: 'Pública',
                  subtitle: 'Rede estatal',
                  desc: 'Financiada e administrada pelo Estado.',
                },
                {
                  id: 'Público-Privada' as SchoolNatureza,
                  title: 'Público-Privada',
                  subtitle: 'Ensino em convénio / Missão',
                  desc: 'Convénio entre missão/comunidade e o Ministério da Educação.',
                },
                {
                  id: 'Privada' as SchoolNatureza,
                  title: 'Privada',
                  subtitle: 'Ensino particular',
                  desc: 'Gerida por alvará oficial do Ministério da Educação.',
                },
              ].map((item) => {
                const isSelected = natureza === item.id;
                const isLocked = oferta.ensinoEspecial.activo && item.id !== 'Pública';
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={isLocked}
                    onClick={() => {
                      if (!isLocked) setNatureza(item.id);
                    }}
                    className={`p-5 rounded-[20px] text-left transition-all flex flex-col justify-between cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      isSelected
                        ? 'bg-[#E05A4F] text-white'
                        : 'bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <span className="text-[16px] font-bold">{item.title}</span>
                        <span
                          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                            isSelected ? 'bg-white text-[#E05A4F]' : 'bg-white/70 text-transparent'
                          }`}
                        >
                          <SigreIcon name="check" size={16} hoverEffect="none" />
                        </span>
                      </div>
                      <p className={`text-[12.5px] font-medium ${isSelected ? 'text-white/90' : 'text-[#383B42]'}`}>
                        {item.subtitle}
                      </p>
                      <p className={`text-[12px] mt-2 leading-relaxed ${isSelected ? 'text-white/80' : 'text-[#6E6E73]'}`}>
                        {item.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
            {oferta.ensinoEspecial.activo && (
              <p className="text-[12px] text-[#6E6E73] flex items-center gap-1.5">
                <SigreIcon name="info" size={16} hoverEffect="none" className="text-[#E05A4F]" />
                <span>Escolas com Ensino Especial pertencem à rede pública.</span>
              </p>
            )}
          </div>
        )}

        {/* ================= STEP 3: OFERTA EDUCATIVA ================= */}
        {activeTab === 3 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] font-medium text-[#6E6E73]">Atalhos:</span>
              {[
                { key: 'primario' as const, label: '1.ª à 6.ª Classe' },
                { key: 'complexo' as const, label: 'Complexo (1.ª à 9.ª)' },
                { key: 'secundario' as const, label: 'Secundário (7.ª à 12.ª)' },
                { key: 'especial' as const, label: 'Ensino Especial' },
              ].map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => applyEducationalPreset(p.key)}
                  className="px-3 py-1.5 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] text-[12px] font-semibold transition-colors cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <EducationLevelPicker
              mode="multi"
              value={schoolOfertaToMultiSelection(oferta)}
              onChange={(nextSel) =>
                setOferta((prev) => applyMultiSelectionToSchoolOferta(prev, nextSel))
              }
              showEvaluationHint
            />

            {/* Ensino Especial */}
            <div className="p-4 sm:p-5 rounded-[20px] bg-[#F8F9FA] space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-[14px] font-semibold text-[#232529]">Educação Especial e Inclusiva</h4>
                  <p className="text-[12px] text-[#6E6E73]">Rede pública</p>
                </div>
                <SigreCheckbox
                  variant="inline"
                  checked={oferta.ensinoEspecial.activo}
                  onChange={handleToggleSpecialEducation}
                  label="Activo"
                />
              </div>
              {oferta.ensinoEspecial.activo && (
                <div className="flex flex-wrap gap-2 pt-2 border-t border-[#E8E8ED]">
                  {DEFICIENCIAS_DISPONIVEIS.map((defItem) => {
                    const isChecked = oferta.ensinoEspecial.tiposDeficiencia.includes(defItem.id);
                    return (
                      <button
                        key={defItem.id}
                        type="button"
                        onClick={() => handleToggleDeficiencia(defItem.id)}
                        className={`px-3 py-1.5 rounded-full text-[12px] font-semibold transition-colors cursor-pointer ${
                          isChecked
                            ? 'bg-[#E05A4F] text-white'
                            : 'bg-white text-[#383B42] hover:bg-[#E8E8ED]'
                        }`}
                      >
                        {defItem.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {editImpact?.hasLevelReductionConflict && (
              <div
                role="alert"
                className="p-4 rounded-[16px] bg-[#FDECEB] border border-[#E05A4F]/25 text-[#1E2024] text-[13px] space-y-1"
              >
                <div className="flex items-center gap-2 font-semibold text-[#C94237]">
                  <SigreIcon name="warning" size={17} hoverEffect="none" className="shrink-0" />
                  <span>Redução de oferta com registos activos</span>
                </div>
                <p className="text-[#383B42] text-[12.5px]">
                  {editImpact.outOfOfferStudentsCount > 0 && (
                    <span>
                      <strong className="tabular-nums">{editImpact.outOfOfferStudentsCount}</strong>{' '}
                      {editImpact.outOfOfferStudentsCount === 1 ? 'aluno' : 'alunos'}
                    </span>
                  )}
                  {editImpact.outOfOfferStudentsCount > 0 && editImpact.outOfOfferClassesCount > 0 && ' e '}
                  {editImpact.outOfOfferClassesCount > 0 && (
                    <span>
                      <strong className="tabular-nums">{editImpact.outOfOfferClassesCount}</strong>{' '}
                      {editImpact.outOfOfferClassesCount === 1 ? 'turma' : 'turmas'}
                    </span>
                  )}
                  {editImpact.outOfOfferGrades.length > 0 && ` (${editImpact.outOfOfferGrades.join(', ')})`}{' '}
                  ficam fora da nova oferta. Os registos serão preservados e poderá confirmar no passo final.
                </p>
              </div>
            )}
          </div>
        )}

        {/* ================= STEP 4: INSTALAÇÕES ================= */}
        {activeTab === 4 && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <ValidatedField
                label="Salas definitivas"
                htmlFor="sch-salas-def"
                error={errors.totalSalas}
                hint="Alvenaria"
              >
                <input
                  id="sch-salas-def"
                  data-field="salasDefinitivas"
                  type="number"
                  min={0}
                  value={salasDefinitivas}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10) || 0;
                    setSalasDefinitivas(v);
                    const total = v + salasProvisorias + salasImprovisadas + salasAoArLivre;
                    handleChangeRevalidate('totalSalas', () => validateTotalSalas(total));
                  }}
                  className={validatedInputClass(
                    errors.totalSalas ? 'invalid' : 'idle',
                    'tabular-nums font-semibold'
                  )}
                />
              </ValidatedField>

              <ValidatedField label="Salas provisórias" htmlFor="sch-salas-prov" hint="Tendas / chapas">
                <input
                  id="sch-salas-prov"
                  type="number"
                  min={0}
                  value={salasProvisorias}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10) || 0;
                    setSalasProvisorias(v);
                    const total = salasDefinitivas + v + salasImprovisadas + salasAoArLivre;
                    handleChangeRevalidate('totalSalas', () => validateTotalSalas(total));
                  }}
                  className={validatedInputClass('idle', 'tabular-nums font-semibold')}
                />
              </ValidatedField>

              <ValidatedField label="Improvisadas" htmlFor="sch-salas-imp" hint="Varandas / anexos">
                <input
                  id="sch-salas-imp"
                  type="number"
                  min={0}
                  value={salasImprovisadas}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10) || 0;
                    setSalasImprovisadas(v);
                    const total = salasDefinitivas + salasProvisorias + v + salasAoArLivre;
                    handleChangeRevalidate('totalSalas', () => validateTotalSalas(total));
                  }}
                  className={validatedInputClass('idle', 'tabular-nums font-semibold')}
                />
              </ValidatedField>

              <ValidatedField label="Ao ar livre" htmlFor="sch-salas-ar" hint="Sem cobertura">
                <input
                  id="sch-salas-ar"
                  type="number"
                  min={0}
                  value={salasAoArLivre}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10) || 0;
                    setSalasAoArLivre(v);
                    const total = salasDefinitivas + salasProvisorias + salasImprovisadas + v;
                    handleChangeRevalidate('totalSalas', () => validateTotalSalas(total));
                  }}
                  className={validatedInputClass('idle', 'tabular-nums font-semibold')}
                />
              </ValidatedField>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Água */}
              <div className="p-4 rounded-[20px] bg-[#F8F9FA] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-[#232529]">
                    <SigreIcon name="water_drop" size={18} className="text-[#E05A4F]" hoverEffect="none" />
                    <span>Água potável</span>
                  </div>
                  <div className="flex items-center gap-1 bg-white p-1 rounded-full">
                    <button
                      type="button"
                      onClick={() => setTemAguaPotavel(true)}
                      className={`px-3 py-1 rounded-full text-[12px] font-semibold cursor-pointer transition-colors ${
                        temAguaPotavel ? 'bg-[#E05A4F] text-white' : 'text-[#6E6E73]'
                      }`}
                    >
                      Sim
                    </button>
                    <button
                      type="button"
                      onClick={() => setTemAguaPotavel(false)}
                      className={`px-3 py-1 rounded-full text-[12px] font-semibold cursor-pointer transition-colors ${
                        !temAguaPotavel ? 'bg-[#F3F5F8] text-[#232529]' : 'text-[#6E6E73]'
                      }`}
                    >
                      Não
                    </button>
                  </div>
                </div>
                {temAguaPotavel && (
                  <ValidatedField label="Origem da água" htmlFor="sch-agua">
                    <input
                      id="sch-agua"
                      type="text"
                      value={tipoAgua}
                      onChange={(e) => setTipoAgua(e.target.value)}
                      placeholder="Furo artesiano ou rede pública"
                      className={validatedInputClass('idle')}
                    />
                  </ValidatedField>
                )}
              </div>

              {/* Energia */}
              <div className="p-4 rounded-[20px] bg-[#F8F9FA] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-[#232529]">
                    <SigreIcon name="bolt" size={18} className="text-[#E05A4F]" hoverEffect="none" />
                    <span>Energia eléctrica</span>
                  </div>
                  <div className="flex items-center gap-1 bg-white p-1 rounded-full">
                    <button
                      type="button"
                      onClick={() => setTemElectricidade(true)}
                      className={`px-3 py-1 rounded-full text-[12px] font-semibold cursor-pointer transition-colors ${
                        temElectricidade ? 'bg-[#E05A4F] text-white' : 'text-[#6E6E73]'
                      }`}
                    >
                      Sim
                    </button>
                    <button
                      type="button"
                      onClick={() => setTemElectricidade(false)}
                      className={`px-3 py-1 rounded-full text-[12px] font-semibold cursor-pointer transition-colors ${
                        !temElectricidade ? 'bg-[#F3F5F8] text-[#232529]' : 'text-[#6E6E73]'
                      }`}
                    >
                      Não
                    </button>
                  </div>
                </div>
                {temElectricidade && (
                  <ValidatedField label="Fonte de energia" htmlFor="sch-luz">
                    <input
                      id="sch-luz"
                      type="text"
                      value={tipoElectricidade}
                      onChange={(e) => setTipoElectricidade(e.target.value)}
                      placeholder="Rede pública ou gerador"
                      className={validatedInputClass('idle')}
                    />
                  </ValidatedField>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {[
                { label: 'Cantina / Refeitório', checked: temCantinaRefeitorio, set: setTemCantinaRefeitorio },
                { label: 'Biblioteca Escolar', checked: temBiblioteca, set: setTemBiblioteca },
                { label: 'Rampas de Acesso', checked: acessibilidadeDeficiencia, set: setAcessibilidadeDeficiencia },
              ].map((item) => (
                <SigreCheckbox
                  key={item.label}
                  checked={item.checked}
                  onChange={item.set}
                  label={item.label}
                />
              ))}
            </div>
          </div>
        )}

        {/* ================= STEP 5: EFECTIVO ================= */}
        {activeTab === 5 && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 sm:p-5 rounded-[20px] bg-[#F8F9FA] space-y-3">
                <ValidatedField label="Quota de Alunos Declarados" htmlFor="sch-q-alunos">
                  <input
                    id="sch-q-alunos"
                    type="number"
                    min={0}
                    value={totalAlunosDeclarados}
                    onChange={(e) => setTotalAlunosDeclarados(parseInt(e.target.value, 10) || 0)}
                    className={validatedInputClass('idle', 'tabular-nums font-semibold')}
                  />
                </ValidatedField>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-white rounded-[12px] p-2">
                    <span className="block text-[11px] text-[#6E6E73]">Declarados</span>
                    <span className="text-[15px] font-semibold text-[#232529] tabular-nums">
                      {totalAlunosDeclarados}
                    </span>
                  </div>
                  <div className="bg-white rounded-[12px] p-2">
                    <span className="block text-[11px] text-[#6E6E73]">Registados</span>
                    <span className="text-[15px] font-semibold text-[#232529] tabular-nums">
                      {schoolQuotaStats.regStudents}
                    </span>
                  </div>
                  <div className="bg-white rounded-[12px] p-2">
                    <span className="block text-[11px] text-[#6E6E73]">Pendentes</span>
                    <span
                      className={`text-[15px] font-semibold tabular-nums ${
                        schoolQuotaStats.pendStudents > 0 ? 'text-[#E05A4F]' : 'text-[#6E6E73]'
                      }`}
                    >
                      {schoolQuotaStats.pendStudents}
                    </span>
                  </div>
                </div>
              </div>

              <div className="p-4 sm:p-5 rounded-[20px] bg-[#F8F9FA] space-y-3">
                <ValidatedField label="Quota de Docentes Declarados" htmlFor="sch-q-doc">
                  <input
                    id="sch-q-doc"
                    type="number"
                    min={0}
                    value={totalDocentesProfessores}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10) || 0;
                      setTotalDocentesProfessores(val);
                      setDocentesComFormacao(Math.round(val * 0.8));
                      setDocentesSemFormacao(Math.max(0, val - Math.round(val * 0.8)));
                    }}
                    className={validatedInputClass('idle', 'tabular-nums font-semibold')}
                  />
                </ValidatedField>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-white rounded-[12px] p-2">
                    <span className="block text-[11px] text-[#6E6E73]">Declarados</span>
                    <span className="text-[15px] font-semibold text-[#232529] tabular-nums">
                      {totalDocentesProfessores}
                    </span>
                  </div>
                  <div className="bg-white rounded-[12px] p-2">
                    <span className="block text-[11px] text-[#6E6E73]">Registados</span>
                    <span className="text-[15px] font-semibold text-[#232529] tabular-nums">
                      {schoolQuotaStats.regTeachers}
                    </span>
                  </div>
                  <div className="bg-white rounded-[12px] p-2">
                    <span className="block text-[11px] text-[#6E6E73]">Pendentes</span>
                    <span
                      className={`text-[15px] font-semibold tabular-nums ${
                        schoolQuotaStats.pendTeachers > 0 ? 'text-[#E05A4F]' : 'text-[#6E6E73]'
                      }`}
                    >
                      {schoolQuotaStats.pendTeachers}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <ValidatedField label="Com formação pedagógica" htmlFor="sch-doc-com">
                <input
                  id="sch-doc-com"
                  type="number"
                  min={0}
                  max={totalDocentesProfessores}
                  value={docentesComFormacao}
                  onChange={(e) => setDocentesComFormacao(parseInt(e.target.value, 10) || 0)}
                  className={validatedInputClass('idle', 'tabular-nums')}
                />
              </ValidatedField>
              <ValidatedField label="Sem formação pedagógica" htmlFor="sch-doc-sem">
                <input
                  id="sch-doc-sem"
                  type="number"
                  min={0}
                  max={totalDocentesProfessores}
                  value={docentesSemFormacao}
                  onChange={(e) => setDocentesSemFormacao(parseInt(e.target.value, 10) || 0)}
                  className={validatedInputClass('idle', 'tabular-nums')}
                />
              </ValidatedField>
              <ValidatedField label="Pessoal não docente" htmlFor="sch-nao-doc">
                <input
                  id="sch-nao-doc"
                  type="number"
                  min={0}
                  value={totalPessoalNaoDocente}
                  onChange={(e) => setTotalPessoalNaoDocente(parseInt(e.target.value, 10) || 0)}
                  className={validatedInputClass('idle', 'tabular-nums')}
                />
              </ValidatedField>
              <ValidatedField label="Educadores de infância" htmlFor="sch-educ">
                <input
                  id="sch-educ"
                  type="number"
                  min={0}
                  value={totalEducadoresInfancia}
                  onChange={(e) => setTotalEducadoresInfancia(parseInt(e.target.value, 10) || 0)}
                  className={validatedInputClass('idle', 'tabular-nums')}
                />
              </ValidatedField>
            </div>
          </div>
        )}

        {/* ================= STEP 6: REGIME ================= */}
        {activeTab === 6 && (
          <div className="space-y-5">
            <div>
              <span className="block text-[13px] font-medium text-[#383B42] mb-2">Turnos em funcionamento</span>
              <div className="flex flex-wrap gap-2">
                {[
                  { id: 'Manhã' as const, label: 'Manhã (07h00–12h00)', icon: 'wb_twilight' },
                  { id: 'Tarde' as const, label: 'Tarde (12h30–17h30)', icon: 'light_mode' },
                  { id: 'Noite' as const, label: 'Noite / Pós-laboral', icon: 'dark_mode' },
                ].map((t) => {
                  const isSelected = turnos.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleToggleTurno(t.id)}
                      className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-[13px] font-semibold transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#E05A4F] text-white'
                          : 'bg-[#F3F5F8] text-[#383B42] hover:bg-[#E8E8ED]'
                      }`}
                    >
                      <SigreIcon name={t.icon} size={16} hoverEffect="none" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <ValidatedField label="Turmas em funcionamento" htmlFor="sch-turmas">
                <input
                  id="sch-turmas"
                  type="number"
                  min={0}
                  value={turmasFuncionamento}
                  onChange={(e) => setTurmasFuncionamento(parseInt(e.target.value, 10) || 0)}
                  className={validatedInputClass('idle', 'tabular-nums font-semibold')}
                />
              </ValidatedField>

              <SigreCheckbox
                checked={emPlenoFuncionamento}
                onChange={setEmPlenoFuncionamento}
                label="Em pleno funcionamento"
                containerClassName="min-h-[44px]"
              />

              <SigreCheckbox
                checked={regimeComplexoEscolar}
                onChange={setRegimeComplexoEscolar}
                label="Complexo escolar"
                containerClassName="min-h-[44px]"
              />
            </div>

            <ValidatedField label="Observações e necessidades" htmlFor="sch-obs">
              <SigreAutoTextarea
                id="sch-obs"
                minRows={3}
                value={observacoesDificuldades}
                onChange={(e) => setObservacoesDificuldades(e.target.value)}
                placeholder="Necessidade de manuais ou reabilitação de salas"
                className={validatedTextareaClass('idle')}
              />
            </ValidatedField>
          </div>
        )}

        {/* ================= STEP 7: VALIDAÇÃO ================= */}
        {activeTab === 7 && (
          <div className="space-y-5">
            <div className="p-5 rounded-[20px] bg-[#F8F9FA] space-y-4">
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#E8E8ED]">
                <div className="min-w-0">
                  <h4 className="text-[16px] font-bold text-[#232529] truncate">
                    {nomeOficial || 'Escola'}
                  </h4>
                  <p className="text-[12px] text-[#6E6E73] font-mono">
                    {codigoSIGE || 'SIGE provisório'} {comuna ? `• ${comuna}` : ''} {municipio ? `• ${municipio}` : ''}
                  </p>
                </div>
                <span className="px-3 py-1 rounded-full bg-white text-[12px] font-semibold text-[#232529] shrink-0">
                  {natureza}
                </span>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-[13px]">
                <div>
                  <span className="block text-[11.5px] text-[#6E6E73]">Director</span>
                  <span className="font-semibold text-[#232529]">{directorNome || '—'}</span>
                </div>
                <div>
                  <span className="block text-[11.5px] text-[#6E6E73]">Docentes declarados</span>
                  <span className="font-semibold text-[#232529] tabular-nums">{totalDocentesProfessores}</span>
                </div>
                <div>
                  <span className="block text-[11.5px] text-[#6E6E73]">Alunos declarados</span>
                  <span className="font-semibold text-[#232529] tabular-nums">{totalAlunosDeclarados}</span>
                </div>
                <div>
                  <span className="block text-[11.5px] text-[#6E6E73]">Salas e turnos</span>
                  <span className="font-semibold text-[#232529] tabular-nums">
                    {totalSalas} ({turnos.join(', ')})
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <ValidatedField label="Responsável pelo registo" htmlFor="sch-resp">
                <input
                  id="sch-resp"
                  type="text"
                  value={responsavelNome}
                  onChange={(e) => setResponsavelNome(e.target.value)}
                  className={validatedInputClass('idle')}
                />
              </ValidatedField>

              <ValidatedField label="Documento / Despacho" htmlFor="sch-doc-num">
                <input
                  id="sch-doc-num"
                  type="text"
                  value={documentoCriacaoNumero}
                  onChange={(e) => setDocumentoCriacaoNumero(e.target.value)}
                  className={validatedInputClass('idle')}
                />
              </ValidatedField>
            </div>

            {editImpact?.hasStructuralMigration && (
              <div
                className={`p-4 sm:p-5 rounded-[18px] border space-y-3 ${
                  editImpact.hasLevelReductionConflict
                    ? 'bg-[#FDECEB] border-[#E05A4F]/30'
                    : 'bg-[#F3F5F8] border-[#E8E8ED]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <SigreIcon
                      name={editImpact.hasLevelReductionConflict ? 'warning' : 'sync'}
                      size={18}
                      hoverEffect="none"
                      className={editImpact.hasLevelReductionConflict ? 'text-[#E05A4F]' : 'text-[#1E2024]'}
                    />
                    <span className="text-[13.5px] font-bold text-[#1E2024]">
                      Impacto da migração institucional
                    </span>
                  </div>
                  <span className="text-[11.5px] font-semibold text-[#6E6E73] tabular-nums shrink-0">
                    {editImpact.linkedCounts.students} alunos · {editImpact.linkedCounts.teachers} docentes ·{' '}
                    {editImpact.linkedCounts.classes} turmas
                  </span>
                </div>

                <div className="space-y-1.5 text-[12.5px] text-[#383B42]">
                  {editImpact.isRenamed && (
                    <p>
                      <span className="text-[#6E6E73]">Nome:</span>{' '}
                      <span className="line-through text-[#6E6E73]">{editImpact.oldName}</span> →{' '}
                      <strong className="text-[#1E2024]">{editImpact.nextName}</strong>
                    </p>
                  )}
                  {editImpact.isCategoryChanged && (
                    <p>
                      <span className="text-[#6E6E73]">Categoria:</span> {editImpact.oldCategory} →{' '}
                      <strong className="text-[#1E2024]">{editImpact.nextCategory}</strong>
                    </p>
                  )}
                  {editImpact.isNaturezaChanged && (
                    <p>
                      <span className="text-[#6E6E73]">Natureza:</span> {editImpact.oldNatureza} →{' '}
                      <strong className="text-[#1E2024]">{editImpact.nextNatureza}</strong> (propagada aos alunos e
                      docentes)
                    </p>
                  )}
                  {editImpact.addedLevelLabels.length > 0 && (
                    <p>
                      <span className="text-[#6E6E73]">Níveis adicionados:</span>{' '}
                      <strong className="text-[#1E2024]">{editImpact.addedLevelLabels.join(', ')}</strong>
                    </p>
                  )}
                  {editImpact.removedLevelLabels.length > 0 && (
                    <p>
                      <span className="text-[#6E6E73]">Níveis removidos:</span>{' '}
                      <strong className="text-[#C94237]">{editImpact.removedLevelLabels.join(', ')}</strong>
                    </p>
                  )}
                  {!editImpact.hasLevelReductionConflict && (
                    <p className="text-[#6E6E73]">
                      Todos os alunos, docentes, turmas, salas, mini-pautas, presenças e avisos serão sincronizados
                      automaticamente.
                    </p>
                  )}
                </div>

                {editImpact.hasLevelReductionConflict && (
                  <div className="pt-2.5 border-t border-[#E05A4F]/20 space-y-2.5">
                    <p className="text-[12.5px] font-medium text-[#C94237]">
                      Existem <strong className="tabular-nums">{editImpact.outOfOfferStudentsCount}</strong>{' '}
                      {editImpact.outOfOfferStudentsCount === 1 ? 'aluno' : 'alunos'} e{' '}
                      <strong className="tabular-nums">{editImpact.outOfOfferClassesCount}</strong>{' '}
                      {editImpact.outOfOfferClassesCount === 1 ? 'turma' : 'turmas'} fora da nova oferta
                      {editImpact.outOfOfferGrades.length > 0
                        ? ` (${editImpact.outOfOfferGrades.join(', ')})`
                        : ''}
                      . Os registos históricos não serão apagados.
                    </p>
                    <SigreCheckbox
                      checked={confirmLevelReduction}
                      onChange={setConfirmLevelReduction}
                      label="Confirmo a redução de oferta mantendo os registos históricos intactos"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </form>
    </ModalShell>
  );
};
