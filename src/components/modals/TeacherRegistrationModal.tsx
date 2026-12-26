import React, { useState, useEffect, useId, useMemo, useRef } from 'react';
import { SigreIcon } from '../ui/SigreIcon';
import { ModalShell, ActionProgressButton } from '../ui/SigrePrimitives';
import { SigreDatePicker } from '../ui/SigreDatePicker';
import { SmoothCollapse } from '../ui/SmoothCollapse';
import { SigreLocationSelect } from '../ui/SigreLocationSelect';
import { SigreCheckbox } from '../ui/SigreCheckbox';
import { SigreAutoTextarea } from '../ui/SigreAutoTextarea';
import { showGlobalSaveSpinner, hideGlobalSaveSpinner } from '../ui/SaveFeedbackProvider';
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
  AdminSchool,
  TeacherRegistrationData,
  TeacherNaturezaEscola,
  TeacherTipoInstituicao,
  TeacherFuncaoCategoria,
  TeacherNivelAcademico,
  TeacherRegimeTrabalho,
  TeacherTeachingLevel,
  TeacherAttachedDoc,
} from '../../types';
import {
  calculateFaixaEtaria,
  computeClassificacaoPedagogica,
  saveTeacher,
  TEACHING_LEVELS_CATALOG,
  checkDuplicateTeacherBI,
} from '../../utils/teacherStorage';
import {
  getAssignableDisciplinasForClass,
  NO_DISCIPLINES_LABEL,
  isZeroDisciplinesMarker,
} from '../../utils/miniPautaStorage';
import { initialAdminSchools } from '../../data/adminData';
import { getRegisteredSchoolsFromStorage } from '../../utils/studentStorage';
import { syncSchoolsFromServer } from '../../utils/schoolStorage';
import {
  validateAngolaBI,
  validateAngolaPhone,
  validateFullName,
  validateEmail,
} from '../../utils/formConstraints';
import { AuditLogger } from '../../services/auditLogger';
import { SearchIndexer } from '../../utils/searchIndexer';
import { DualValidationService } from '../../services/dualValidationService';
import { RollbackManager } from '../../services/rollbackManager';
import { deduplicateSchoolsCanonical, isPlaceholderSchoolName, resolveCanonicalSchool } from '../../utils/schoolMatcher';

const TEACHER_DRAFT_STORAGE_KEY = 'ucore_teacher_draft_v1';

const INPUT_CLASS =
  'w-full h-11 px-3.5 rounded-[14px] bg-[#F2F2F7] border-0 text-[14px] text-[#232529] placeholder:text-[#6E6E73]/70 focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#232529]/[0.06] transition';

const SELECT_CLASS = `${INPUT_CLASS} no-soft-select appearance-none pr-10 cursor-pointer`;

const LABEL_CLASS = 'block text-[13px] font-medium text-[#383B42] mb-1.5';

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

interface TeacherRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (teacher: TeacherRegistrationData) => void | Promise<void>;
  initialData?: TeacherRegistrationData | null;
  defaultSchoolName?: string;
  defaultSchoolId?: string;
  schools?: AdminSchool[];
  lockSchool?: boolean;
  defaultMunicipality?: string;
  defaultProvince?: string;
  authorName?: string;
}

export const TeacherRegistrationModal: React.FC<TeacherRegistrationModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialData,
  defaultSchoolName = '',
  defaultSchoolId,
  schools: propSchools,
  lockSchool = false,
  defaultMunicipality = 'Quêssua',
  defaultProvince = 'Malanje',
  authorName = 'Administrador',
}) => {
  const formId = useId();
  const fileInputId = useId();
  const prevIsOpenRef = useRef(false);

  const [moreOpen, setMoreOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const validation = useFormValidation<'nomeCompleto' | 'biNif' | 'telefone' | 'email' | 'escola' | 'niveis'>();

  // Core state
  const [nomeCompleto, setNomeCompleto] = useState('');
  const [biNif, setBiNif] = useState('');
  const [sexo, setSexo] = useState<'Masculino' | 'Feminino' | 'Outro'>('Feminino');
  const [dataNascimento, setDataNascimento] = useState('');
  const [telefone, setTelefone] = useState('');
  const [email, setEmail] = useState('');
  const [morada, setMorada] = useState('');
  const [provinciaResidencia, setProvinciaResidencia] = useState(defaultProvince);
  const [municipioResidencia, setMunicipioResidencia] = useState(defaultMunicipality);

  const [escolaId, setEscolaId] = useState<string>('');
  const [naturezaEscola, setNaturezaEscola] = useState<TeacherNaturezaEscola>('Pública');
  const [nomeEscola, setNomeEscola] = useState(defaultSchoolName);
  const [codigoEscola, setCodigoEscola] = useState('');
  const [provinciaEscola, setProvinciaEscola] = useState(defaultProvince);
  const [municipioEscola, setMunicipioEscola] = useState(defaultMunicipality);
  const [tipoInstituicao, setTipoInstituicao] = useState<TeacherTipoInstituicao>('Escola com classe de Iniciação');
  const [tipoInstituicaoOutro, setTipoInstituicaoOutro] = useState('');

  const [selectedLevels, setSelectedLevels] = useState<Record<string, { selected: boolean; detalhe?: string }>>({
    primario: { selected: true, detalhe: '1ª Classe' },
  });
  const [outroNivelTexto, setOutroNivelTexto] = useState('');

  const [funcaoCategoria, setFuncaoCategoria] = useState<TeacherFuncaoCategoria>('Docente / Professor');
  const [funcaoCategoriaOutro, setFuncaoCategoriaOutro] = useState('');

  const [temFormacaoPedagogica, setTemFormacaoPedagogica] = useState<boolean>(true);
  const [temMagisterioCompleto, setTemMagisterioCompleto] = useState<boolean>(true);
  const [temImneCompleto, setTemImneCompleto] = useState<boolean>(false);
  const [temOutraFormacaoPedagogica, setTemOutraFormacaoPedagogica] = useState<boolean>(false);
  const [outraFormacaoPedagogicaDesc, setOutraFormacaoPedagogicaDesc] = useState('');

  const [nivelAcademico, setNivelAcademico] = useState<TeacherNivelAcademico>('Licenciado');
  const [nivelAcademicoOutro, setNivelAcademicoOutro] = useState('');

  const [regimeTrabalho, setRegimeTrabalho] = useState<TeacherRegimeTrabalho>('Efectivo');
  const [anosServico, setAnosServico] = useState<number>(5);
  const [disciplinas, setDisciplinas] = useState('Língua Portuguesa, Matemática');
  const [possuiValidacaoHabilitacoes, setPossuiValidacaoHabilitacoes] = useState<boolean>(true);
  const [documentoValidacaoNome, setDocumentoValidacaoNome] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [documentosAnexos, setDocumentosAnexos] = useState<TeacherAttachedDoc[]>([]);
  const [numeroTurmas, setNumeroTurmas] = useState<number>(1);
  const [numeroAlunosAproximado, setNumeroAlunosAproximado] = useState<number>(0);
  const [turnos, setTurnos] = useState<('Manhã' | 'Tarde' | 'Noite')[]>(['Manhã']);
  const [necessidadesFormacaoContinua, setNecessidadesFormacaoContinua] = useState('');
  const [disponibilidadeOutrosNiveis, setDisponibilidadeOutrosNiveis] = useState('');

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

  const availableSchools = useMemo<AdminSchool[]>(() => {
    const norm = (str?: string) =>
      (str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
    const stored = getRegisteredSchoolsFromStorage();
    const combined = [...(propSchools || []), ...stored, ...initialAdminSchools].filter((sc) => {
      if (!sc || !sc.name) return false;
      const n = norm(sc.name);
      return Boolean(n && !n.includes('modelo central') && !n.includes('ciencia da educacao') && !n.includes('socienciadaeduca'));
    });
    return deduplicateSchoolsCanonical(combined);
  }, [propSchools, isOpen, schoolRefreshTick]);

  const lockedSchoolObj = useMemo<AdminSchool | null>(() => {
    let targetId = String(defaultSchoolId || '').trim();
    let targetName = String(defaultSchoolName || '').trim();
    let forceLockFromUser = false;

    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      try {
        const rawUser = localStorage.getItem('ucore_active_user');
        if (rawUser) {
          const activeUser = JSON.parse(rawUser);
          if (activeUser && activeUser.role !== 'admin') {
            forceLockFromUser = true;
            if (!targetId && activeUser.schoolId) targetId = String(activeUser.schoolId).trim();
            if ((!targetName || isPlaceholderSchoolName(targetName)) && activeUser.schoolName && !isPlaceholderSchoolName(activeUser.schoolName)) {
              targetName = String(activeUser.schoolName).trim();
            }
          }
        }
      } catch {}
    }

    const hasExplicitTarget = Boolean(targetId || (targetName && !isPlaceholderSchoolName(targetName)));
    if (!((lockSchool || forceLockFromUser) && hasExplicitTarget)) return null;

    const matched = resolveCanonicalSchool(availableSchools, {
      schoolId: targetId || undefined,
      schoolName: targetName && !isPlaceholderSchoolName(targetName) ? targetName : undefined,
    });
    if (matched) return matched;

    const cleanName = (targetName && !isPlaceholderSchoolName(targetName) ? targetName : '').trim() || 'Unidade Escolar';
    return {
      id: targetId || `esc-locked-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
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
  }, [lockSchool, defaultSchoolId, defaultSchoolName, availableSchools]);

  const isSchoolLocked = Boolean(lockedSchoolObj);
  const selectableSchools = useMemo<AdminSchool[]>(
    () => (lockedSchoolObj ? [lockedSchoolObj] : availableSchools),
    [lockedSchoolObj, availableSchools]
  );

  const currentMatchedSchool = useMemo<AdminSchool | undefined>(() => {
    if (lockedSchoolObj) return lockedSchoolObj;
    return (
      resolveCanonicalSchool(selectableSchools, {
        schoolId: escolaId || undefined,
        schoolName: nomeEscola && !isPlaceholderSchoolName(nomeEscola) ? nomeEscola : undefined,
      }) ||
      resolveCanonicalSchool(selectableSchools, {
        schoolId: defaultSchoolId,
        schoolName: defaultSchoolName.trim(),
      }) ||
      selectableSchools[0]
    );
  }, [lockedSchoolObj, selectableSchools, escolaId, nomeEscola, defaultSchoolId, defaultSchoolName]);

  const applySchoolSelection = (found: AdminSchool) => {
    setEscolaId(found.id);
    setNomeEscola(found.name);
    setNaturezaEscola(
      (found.natureza as TeacherNaturezaEscola) ||
        found.registrationData?.natureza ||
        'Pública'
    );
    const code = found.codigoSIGE || found.registrationData?.codigoSIGE || '';
    if (code) setCodigoEscola(code);
    if (found.registrationData?.endereco?.provincia) setProvinciaEscola(found.registrationData.endereco.provincia);
    if (found.registrationData?.endereco?.municipio) setMunicipioEscola(found.registrationData.endereco.municipio);
  };

  useEffect(() => {
    if (!isOpen) {
      prevIsOpenRef.current = false;
      return;
    }
    const justOpened = !prevIsOpenRef.current;
    prevIsOpenRef.current = true;
    if (!justOpened && !initialData) return;

    setSubmitError(null);
    validation.resetValidation();
    if (justOpened) setMoreOpen(false);

    if (initialData) {
      setNomeCompleto(initialData.nomeCompleto);
      setBiNif(initialData.biNif);
      setSexo(initialData.sexo);
      setDataNascimento(initialData.dataNascimento);
      setTelefone(formatAngolaPhoneDisplay(initialData.telefone || ''));
      setEmail(initialData.email || '');
      setMorada(initialData.morada || '');
      const initProv = normalizeProvinceName(initialData.provinciaResidencia || defaultProvince);
      setProvinciaResidencia(initProv);
      setMunicipioResidencia(
        normalizeMunicipioName(initialData.municipioResidencia || defaultMunicipality, initProv)
      );

      if (lockedSchoolObj) {
        applySchoolSelection(lockedSchoolObj);
      } else {
        const matchedInit = resolveCanonicalSchool(selectableSchools, {
          schoolId: initialData.escolaId,
          schoolName: initialData.nomeEscola,
        });
        if (matchedInit) {
          applySchoolSelection(matchedInit);
        } else {
          setEscolaId(initialData.escolaId || '');
          setNaturezaEscola(initialData.naturezaEscola);
          setNomeEscola(initialData.nomeEscola);
          setCodigoEscola(initialData.codigoEscola || '');
          setProvinciaEscola(initialData.provinciaEscola || defaultProvince);
          setMunicipioEscola(initialData.municipioEscola || defaultMunicipality);
        }
      }
      setTipoInstituicao(initialData.tipoInstituicao);
      setTipoInstituicaoOutro(initialData.tipoInstituicaoOutro || '');

      const levelsMap: Record<string, { selected: boolean; detalhe?: string }> = {};
      (initialData.niveisLecciona || []).forEach((nl) => {
        if (!nl?.id) return;
        if (nl.id === 'primario' && nl.detalhe) {
          const parts = String(nl.detalhe).split(',').map((s) => s.trim()).filter(Boolean);
          const p14 = parts.filter((p) => /^(1|2|3|4)/.test(p));
          const p56 = parts.filter((p) => /^(5|6)/.test(p));
          if (p56.length > 0) {
            levelsMap['monodocencia_coadjuvada'] = { selected: true, detalhe: p56.join(', ') };
            if (p14.length > 0) {
              levelsMap['primario'] = { selected: true, detalhe: p14.join(', ') };
            }
            return;
          }
        }
        levelsMap[nl.id] = { selected: true, detalhe: nl.detalhe };
      });
      setSelectedLevels(Object.keys(levelsMap).length > 0 ? levelsMap : { primario: { selected: true, detalhe: '1ª Classe' } });

      setFuncaoCategoria(initialData.funcaoCategoria || 'Docente / Professor');
      setFuncaoCategoriaOutro(initialData.funcaoCategoriaOutro || '');
      setTemFormacaoPedagogica(initialData.temFormacaoPedagogica ?? true);
      setTemMagisterioCompleto(initialData.temMagisterioCompleto ?? true);
      setTemImneCompleto(initialData.temImneCompleto ?? false);
      setTemOutraFormacaoPedagogica(initialData.temOutraFormacaoPedagogica ?? false);
      setOutraFormacaoPedagogicaDesc(initialData.outraFormacaoPedagogicaDesc || '');
      setNivelAcademico(initialData.nivelAcademico || 'Licenciado');
      setNivelAcademicoOutro(initialData.nivelAcademicoOutro || '');
      setRegimeTrabalho(initialData.regimeTrabalho || 'Efectivo');
      setAnosServico(initialData.anosServico ?? 5);
      setDisciplinas(initialData.disciplinas || '');
      setPossuiValidacaoHabilitacoes(initialData.possuiValidacaoHabilitacoes ?? true);
      setDocumentoValidacaoNome(initialData.documentoValidacaoNome || '');
      setObservacoes(initialData.observacoes || '');
      setDocumentosAnexos(initialData.documentosAnexos || []);
      setNumeroTurmas(initialData.numeroTurmas ?? 1);
      setNumeroAlunosAproximado(initialData.numeroAlunosAproximado ?? 0);
      setTurnos(Array.isArray(initialData.turnos) && initialData.turnos.length > 0 ? initialData.turnos : ['Manhã']);
      setNecessidadesFormacaoContinua(initialData.necessidadesFormacaoContinua || '');
      setDisponibilidadeOutrosNiveis(initialData.disponibilidadeOutrosNiveis || '');
    } else if (justOpened) {
      const hasExplicitCallerSchool = Boolean(
        lockedSchoolObj || defaultSchoolId || (defaultSchoolName.trim() && !isPlaceholderSchoolName(defaultSchoolName))
      );
      try {
        const rawDraft = localStorage.getItem(TEACHER_DRAFT_STORAGE_KEY);
        if (rawDraft) {
          const d = JSON.parse(rawDraft);
          if (d && typeof d === 'object') {
            if (d.nomeCompleto) setNomeCompleto(d.nomeCompleto);
            if (d.biNif) setBiNif(d.biNif);
            if (d.sexo) setSexo(d.sexo);
            if (d.dataNascimento) setDataNascimento(d.dataNascimento);
            if (d.telefone) setTelefone(d.telefone);
            if (d.email) setEmail(d.email);
            if (d.morada) setMorada(d.morada);
            if (!hasExplicitCallerSchool && (d.escolaId || d.nomeEscola)) {
              const matched = resolveCanonicalSchool(selectableSchools, { schoolId: d.escolaId, schoolName: d.nomeEscola });
              if (matched) applySchoolSelection(matched);
            }
            if (d.selectedLevels) setSelectedLevels(d.selectedLevels);
            if (d.funcaoCategoria) setFuncaoCategoria(d.funcaoCategoria);
            if (d.nivelAcademico) setNivelAcademico(d.nivelAcademico);
            if (d.regimeTrabalho) setRegimeTrabalho(d.regimeTrabalho);
            if (d.disciplinas) setDisciplinas(d.disciplinas);
          }
        }
      } catch {}

      if (lockedSchoolObj) {
        applySchoolSelection(lockedSchoolObj);
      } else {
        const matched =
          resolveCanonicalSchool(selectableSchools, { schoolId: defaultSchoolId, schoolName: defaultSchoolName.trim() }) ||
          selectableSchools[0];
        if (matched) applySchoolSelection(matched);
      }
    }
  }, [isOpen, initialData, defaultProvince, defaultMunicipality, defaultSchoolId, defaultSchoolName, lockedSchoolObj, selectableSchools]);

  useEffect(() => {
    if (isOpen && lockedSchoolObj) {
      setEscolaId(lockedSchoolObj.id);
      setNomeEscola(lockedSchoolObj.name);
      const code = lockedSchoolObj.codigoSIGE || lockedSchoolObj.registrationData?.codigoSIGE || '';
      if (code) setCodigoEscola(code);
    }
  }, [isOpen, lockedSchoolObj]);

  const calculatedFaixaEtaria = useMemo(() => calculateFaixaEtaria(dataNascimento), [dataNascimento]);
  const calculatedClassificacaoPedagogica = useMemo(
    () =>
      computeClassificacaoPedagogica(
        temFormacaoPedagogica,
        temMagisterioCompleto,
        temImneCompleto,
        temOutraFormacaoPedagogica
      ),
    [temFormacaoPedagogica, temMagisterioCompleto, temImneCompleto, temOutraFormacaoPedagogica]
  );

  const livePedagogicalSummary = useMemo(() => {
    if (!temFormacaoPedagogica) return 'Sem formação pedagógica';
    const parts: string[] = [];
    if (temMagisterioCompleto) parts.push('Magistério completo');
    if (temImneCompleto) parts.push('IMNE completo');
    if (temOutraFormacaoPedagogica) parts.push('outra formação pedagógica');
    if (parts.length === 0) return 'Com formação pedagógica';
    if (parts.length === 1) return `Com ${parts[0]}`;
    if (parts.length === 2) return `Com ${parts[0]} e ${parts[1]}`;
    return `Com ${parts[0]}, ${parts[1]} e ${parts[2]}`;
  }, [temFormacaoPedagogica, temMagisterioCompleto, temImneCompleto, temOutraFormacaoPedagogica]);

  const availableDisciplinas = useMemo(() => {
    const discSet = new Set<string>();
    (Object.entries(selectedLevels) as Array<[string, { selected?: boolean; detalhe?: string }]>).forEach(([id, data]) => {
      if (!data?.selected) return;
      const detailItems = String(data.detalhe || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const classKeys: string[] = [];
      if (id === 'pre_escola') {
        classKeys.push('Iniciação');
      } else if (id === 'primario') {
        classKeys.push(...(detailItems.length > 0 ? detailItems : ['1ª Classe']));
      } else if (id === 'monodocencia_coadjuvada') {
        classKeys.push(...(detailItems.length > 0 ? detailItems : ['5ª Classe', '6ª Classe']));
      } else if (id === 'praeer') {
        classKeys.push(
          ...(detailItems.length > 0
            ? detailItems.map((d) => (d.toLowerCase().includes('praeer') ? d : `PRAEER ${d}`))
            : ['PRAEER Etapa 1'])
        );
      } else if (id === 'alfabetizacao' || id === 'eja') {
        classKeys.push(...(detailItems.length > 0 ? detailItems : ['Módulo 1']));
      } else if (id === 'i_ciclo_geral' || id === 'i_ciclo_tecnico') {
        classKeys.push(...(detailItems.length > 0 ? detailItems : ['7ª Classe']));
      } else if (
        id === 'ii_ciclo_geral' ||
        id === 'ii_ciclo_tecnico' ||
        id === 'ii_ciclo_formacao_prof'
      ) {
        classKeys.push('10ª Classe');
      } else {
        classKeys.push('1ª Classe');
      }
      classKeys.forEach((ck) => {
        getAssignableDisciplinasForClass(ck).forEach((d) => discSet.add(d));
      });
    });
    return Array.from(discSet);
  }, [selectedLevels]);

  const selectedDisciplinasList = useMemo(() => {
    if (isZeroDisciplinesMarker(disciplinas) || !disciplinas.trim()) return [];
    return disciplinas
      .split(/[,&;]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }, [disciplinas]);

  const clearErr = (key: 'nomeCompleto' | 'biNif' | 'telefone' | 'email' | 'escola' | 'niveis') => {
    validation.setFieldError(key, undefined);
  };

  const validateSingleField = (
    key: 'nomeCompleto' | 'biNif' | 'telefone' | 'email' | 'escola',
    overrideValue?: string
  ): string | undefined => {
    switch (key) {
      case 'nomeCompleto': {
        const v = (overrideValue ?? nomeCompleto).trim();
        if (!v) return 'Campo obrigatório';
        return validateFullName(v).isValid ? undefined : 'Indique nome e apelido completos';
      }
      case 'biNif': {
        const v = (overrideValue ?? biNif).trim().toUpperCase();
        if (!v) return 'Campo obrigatório';
        if (!validateAngolaBI(v).isValid) return 'Formato esperado: 9 dígitos, 2 letras e 3 dígitos';
        return checkDuplicateTeacherBI(v, {
          id: initialData?.id,
          applicationId: (initialData as any)?.applicationId,
          userId: initialData?.userId,
          originalBiNif: initialData?.biNif,
          nomeCompleto: initialData?.nomeCompleto || nomeCompleto,
          email: initialData?.email || email,
          isEditing: Boolean(initialData),
        }).isDuplicate
          ? 'Já registado'
          : undefined;
      }
      case 'telefone': {
        const v = (overrideValue ?? telefone).trim();
        if (!v) return 'Campo obrigatório';
        return validateAngolaPhone(v).isValid ? undefined : 'Telefone inválido';
      }
      case 'email': {
        const v = (overrideValue ?? email).trim();
        if (!v) return undefined;
        return validateEmail(v, false).isValid ? undefined : 'E-mail inválido';
      }
      case 'escola': {
        return (overrideValue ?? nomeEscola).trim() ? undefined : 'Campo obrigatório';
      }
    }
  };

  const handleToggleLevel = (catalogId: string, defaultDetalhe?: string) => {
    setSelectedLevels((prev) => {
      if (prev[catalogId]?.selected) {
        const next = { ...prev };
        delete next[catalogId];
        return next;
      }
      const catalogItem = TEACHING_LEVELS_CATALOG.find((c) => c.id === catalogId);
      const initialDetalhe =
        catalogId === 'monodocencia_coadjuvada'
          ? catalogItem?.opcoesDetalhe?.join(', ') || '5ª Classe, 6ª Classe'
          : defaultDetalhe || catalogItem?.opcoesDetalhe?.[0] || '';
      return {
        ...prev,
        [catalogId]: { selected: true, detalhe: initialDetalhe },
      };
    });
    clearErr('niveis');
  };

  const handleToggleLevelDetail = (catalogId: string, optionLabel: string) => {
    setSelectedLevels((prev) => {
      const current = prev[catalogId];
      if (!current?.selected) return prev;
      const existingList = String(current.detalhe || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const exists = existingList.includes(optionLabel);
      let nextList: string[];
      if (exists) {
        if (existingList.length <= 1) return prev;
        nextList = existingList.filter((item) => item !== optionLabel);
      } else {
        const catalogOrder = TEACHING_LEVELS_CATALOG.find((c) => c.id === catalogId)?.opcoesDetalhe || [];
        const combined = Array.from(new Set([...existingList, optionLabel]));
        nextList = catalogOrder.length > 0
          ? catalogOrder.filter((o) => combined.includes(o))
          : combined;
      }
      return {
        ...prev,
        [catalogId]: { ...current, detalhe: nextList.join(', ') },
      };
    });
    clearErr('niveis');
  };

  const handleToggleSubjectOption = (subj: string) => {
    const current = new Set(selectedDisciplinasList);
    if (current.has(subj)) current.delete(subj);
    else current.add(subj);
    const ordered = Array.from(current);
    setDisciplinas(ordered.length > 0 ? ordered.join(', ') : NO_DISCIPLINES_LABEL);
  };

  const handleToggleTurno = (t: 'Manhã' | 'Tarde' | 'Noite') => {
    setTurnos((prev) => {
      if (prev.includes(t)) return prev.length === 1 ? prev : prev.filter((item) => item !== t);
      return [...prev, t];
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSubmitError(null);

    if (file.type.startsWith('image/')) {
      try {
        const compressed = await compressImageFileToDataUrl(file, {
          maxWidth: 480,
          maxHeight: 480,
          quality: 0.6,
          mimeType: 'image/jpeg',
          maxBytes: 28 * 1024,
        });
        const approxKb = Math.max(1, Math.round((compressed.length * 0.75) / 1024));
        setDocumentosAnexos((prev) => [
          {
            id: `doc-${Date.now()}`,
            nome: file.name,
            tamanho: `${approxKb} KB`,
            tipo: 'image/jpeg',
            data: new Date().toISOString().substring(0, 10),
            url: compressed,
          },
          ...prev,
        ]);
        if (!documentoValidacaoNome) setDocumentoValidacaoNome(file.name);
      } catch {
        setSubmitError('Não foi possível processar a imagem.');
      }
      return;
    }

    const baseDoc: TeacherAttachedDoc = {
      id: `doc-${Date.now()}`,
      nome: file.name,
      tamanho: `${(file.size / 1024).toFixed(1)} KB`,
      tipo: file.type || 'Ficheiro',
      data: new Date().toISOString().substring(0, 10),
    };
    if (file.size > MAX_INLINE_IMAGE_BYTES) {
      setDocumentosAnexos((prev) => [baseDoc, ...prev]);
      if (!documentoValidacaoNome) setDocumentoValidacaoNome(file.name);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setDocumentosAnexos((prev) => [
        { ...baseDoc, url: typeof reader.result === 'string' ? reader.result : undefined },
        ...prev,
      ]);
      if (!documentoValidacaoNome) setDocumentoValidacaoNome(file.name);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSaving) return;
    setSubmitError(null);

    const nextErrors: Partial<Record<'nomeCompleto' | 'biNif' | 'telefone' | 'email' | 'escola' | 'niveis', string>> = {};
    nextErrors.nomeCompleto = validateSingleField('nomeCompleto');
    nextErrors.biNif = validateSingleField('biNif');
    nextErrors.telefone = validateSingleField('telefone');
    nextErrors.email = validateSingleField('email');

    const canonicalSubmitSchool =
      lockedSchoolObj ||
      resolveCanonicalSchool(selectableSchools, {
        schoolId: escolaId || currentMatchedSchool?.id,
        schoolName: nomeEscola || currentMatchedSchool?.name,
      }) ||
      currentMatchedSchool;

    const effectiveSchoolName = (canonicalSubmitSchool?.name || lockedSchoolObj?.name || nomeEscola).trim();
    const effectiveSchoolId = canonicalSubmitSchool?.id || lockedSchoolObj?.id || currentMatchedSchool?.id || escolaId;
    if (!effectiveSchoolName) nextErrors.escola = 'Campo obrigatório';

    const levelsToSave: TeacherTeachingLevel[] = [];
    (Object.entries(selectedLevels) as Array<[string, { selected?: boolean; detalhe?: string }]>).forEach(([id, data]) => {
      if (!data?.selected) return;
      const catalogItem = TEACHING_LEVELS_CATALOG.find((c) => c.id === id);
      if (catalogItem) {
        levelsToSave.push({
          id,
          nome: catalogItem.nome,
          detalhe: id === 'outro' ? outroNivelTexto : data.detalhe,
        });
      }
    });
    if (levelsToSave.length === 0) nextErrors.niveis = 'Seleccione pelo menos um nível';

    const result = validation.validateAll(nextErrors);
    if (!result.valid) {
      if (result.firstErrorKey) focusFieldByKey(result.firstErrorKey, 'data-teacher-field');
      return;
    }

    validation.setErrors({});
    setIsSaving(true);
    showGlobalSaveSpinner(initialData ? 'A actualizar professor...' : 'A guardar professor...');
    try {
      const dualVal = await DualValidationService.validateTeacher({
        id: initialData?.id,
        applicationId: (initialData as any)?.applicationId,
        userId: initialData?.userId,
        originalBiNif: initialData?.biNif,
        originalName: initialData?.nomeCompleto,
        isEditing: Boolean(initialData),
        nomeCompleto,
        biNif,
        telefone,
        email,
        nomeEscola: effectiveSchoolName,
      });
      if (!dualVal.isValid) {
        setSubmitError(dualVal.errors[0] || 'Dados inválidos.');
        setIsSaving(false);
        return;
      }

      const payload: TeacherRegistrationData = {
        ...(initialData?.userId ? { userId: initialData.userId } : {}),
        ...((initialData as any)?.applicationId
          ? { applicationId: (initialData as any).applicationId }
          : {}),
        ...(typeof initialData?.hasAccount === 'boolean'
          ? { hasAccount: initialData.hasAccount }
          : {}),
        ...(initialData?.numeroAgente ? { numeroAgente: initialData.numeroAgente } : {}),
        id: initialData?.id || `prof-${Date.now()}`,
        nomeCompleto: nomeCompleto.trim(),
        biNif: biNif.trim().toUpperCase(),
        sexo,
        dataNascimento,
        faixaEtaria: calculatedFaixaEtaria,
        telefone: telefone.trim(),
        email: email.trim() || `${nomeCompleto.toLowerCase().replace(/\s+/g, '.')}@sigre.edu.ao`,
        morada: morada.trim(),
        provinciaResidencia,
        municipioResidencia,
        escolaId: effectiveSchoolId || undefined,
        naturezaEscola,
        nomeEscola: effectiveSchoolName,
        codigoEscola: codigoEscola.trim(),
        provinciaEscola,
        municipioEscola,
        tipoInstituicao,
        tipoInstituicaoOutro: tipoInstituicao === 'Outro' ? tipoInstituicaoOutro : undefined,
        niveisLecciona: levelsToSave,
        funcaoCategoria,
        funcaoCategoriaOutro: funcaoCategoria === 'Outro' ? funcaoCategoriaOutro : undefined,
        temFormacaoPedagogica,
        temMagisterioCompleto: temFormacaoPedagogica ? temMagisterioCompleto : false,
        temImneCompleto: temFormacaoPedagogica ? temImneCompleto : false,
        temOutraFormacaoPedagogica: temFormacaoPedagogica ? temOutraFormacaoPedagogica : false,
        outraFormacaoPedagogicaDesc:
          temFormacaoPedagogica && temOutraFormacaoPedagogica ? outraFormacaoPedagogicaDesc : undefined,
        classificacaoPedagogica: calculatedClassificacaoPedagogica,
        nivelAcademico,
        nivelAcademicoOutro: nivelAcademico === 'Outro' ? nivelAcademicoOutro : undefined,
        regimeTrabalho,
        anosServico: Number(anosServico) || 0,
        disciplinas:
          selectedDisciplinasList.length > 0
            ? selectedDisciplinasList.join(', ')
            : disciplinas.trim() || NO_DISCIPLINES_LABEL,
        possuiValidacaoHabilitacoes,
        documentoValidacaoNome: documentoValidacaoNome || undefined,
        observacoes: observacoes.trim(),
        documentosAnexos,
        numeroTurmas: Array.isArray(initialData?.assignedTurmas) ? initialData.assignedTurmas.length : Number(numeroTurmas) || 0,
        numeroAlunosAproximado:
          Array.isArray(initialData?.assignedTurmas) && initialData.assignedTurmas.length > 0
            ? Number(numeroAlunosAproximado) || 0
            : 0,
        turnos,
        necessidadesFormacaoContinua: necessidadesFormacaoContinua.trim(),
        disponibilidadeOutrosNiveis: disponibilidadeOutrosNiveis.trim(),
        status: initialData?.status || 'Ativo',
        assignedTurmas: Array.isArray(initialData?.assignedTurmas) ? initialData.assignedTurmas : [],
        _clearAssignments: !Array.isArray(initialData?.assignedTurmas) || initialData.assignedTurmas.length === 0,
        primaryGradeClass: Array.isArray(initialData?.assignedTurmas) && initialData.assignedTurmas.length > 0 ? initialData.assignedTurmas[0].gradeClass : '',
        primaryRoom: Array.isArray(initialData?.assignedTurmas) && initialData.assignedTurmas.length > 0 ? initialData.assignedTurmas[0].room : '',
        primaryTurma: Array.isArray(initialData?.assignedTurmas) && initialData.assignedTurmas.length > 0 ? initialData.assignedTurmas[0].turma : '',
        primaryShift: initialData?.primaryShift || (turnos[0] === 'Tarde' ? 'Tarde' : 'Manhã'),
        historicoAlteracoes: initialData?.historicoAlteracoes || [],
        criadoEm: initialData?.criadoEm || new Date().toISOString(),
        atualizadoEm: new Date().toISOString(),
      };

      const searchTokens = SearchIndexer.generateSearchTokens([
        payload.nomeCompleto,
        payload.biNif,
        payload.nomeEscola,
        payload.funcaoCategoria,
        payload.disciplinas,
        payload.email,
      ]);

      const updated = saveTeacher({ ...payload, searchTokens } as TeacherRegistrationData, authorName);
      const savedRecord = updated.find((t) => t.id === payload.id) || ({ ...payload, searchTokens } as TeacherRegistrationData);

      try {
        localStorage.removeItem(TEACHER_DRAFT_STORAGE_KEY);
      } catch {}

      RollbackManager.recordTransaction({
        entityType: 'teacher',
        entityId: savedRecord.id,
        action: initialData ? 'UPDATE' : 'CREATE',
        description: `${initialData ? 'Actualização' : 'Registo'} do professor ${savedRecord.nomeCompleto} (${savedRecord.nomeEscola || ''})`,
        authorId: 'admin-current',
        authorName: authorName || 'Administrador',
        authorRole: 'admin',
        previousState: initialData || null,
        newState: savedRecord,
      });

      AuditLogger.log({
        action: initialData ? 'TEACHER_UPDATE' : 'TEACHER_CREATE',
        severity: 'INFO',
        targetId: savedRecord.id,
        targetType: 'Docente',
        schoolId: savedRecord.nomeEscola,
        details: `${initialData ? 'Actualização' : 'Registo'} do professor ${savedRecord.nomeCompleto} em ${savedRecord.nomeEscola}.`,
      });

      await Promise.resolve(onSuccess(savedRecord));
      onClose();
    } finally {
      hideGlobalSaveSpinner();
      setIsSaving(false);
    }
  };

  const fieldErrors = validation.errors;

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={initialData ? 'Editar Professor' : 'Registar Professor'}
      icon="person"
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
              className="h-10 px-5 rounded-full bg-[#F2F2F7] text-[#232529] text-[13.5px] font-medium hover:bg-[#E8E8ED] transition cursor-pointer"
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
              actionKey="teacher-registration-submit"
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
              data-teacher-field="nomeCompleto"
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

          <ValidatedField
            label="N.º de B.I."
            required
            error={fieldErrors.biNif}
            valid={validation.fieldState('biNif', Boolean(biNif.trim())) === 'valid'}
          >
            <input
              type="text"
              data-teacher-field="biNif"
              value={biNif}
              onBlur={() => validation.handleBlur('biNif', () => validateSingleField('biNif'))}
              onChange={(e) => {
                const v = e.target.value.toUpperCase();
                setBiNif(v);
                validation.handleChangeRevalidate('biNif', () => validateSingleField('biNif', v));
              }}
              className={validatedInputClass(validation.fieldState('biNif', Boolean(biNif.trim())), 'font-mono uppercase')}
            />
          </ValidatedField>

          <ValidatedField label="Género" isSelect>
            <select
              value={sexo}
              onChange={(e) => setSexo(e.target.value as 'Masculino' | 'Feminino' | 'Outro')}
              className={validatedSelectClass()}
            >
              <option value="Feminino">Feminino</option>
              <option value="Masculino">Masculino</option>
              <option value="Outro">Outro</option>
            </select>
          </ValidatedField>

          <ValidatedField
            label="Telefone"
            required
            error={fieldErrors.telefone}
            valid={validation.fieldState('telefone', Boolean(telefone.trim())) === 'valid'}
          >
            <input
              type="tel"
              data-teacher-field="telefone"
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

          <ValidatedField
            label="E-mail"
            error={fieldErrors.email}
            valid={validation.fieldState('email', Boolean(email.trim())) === 'valid'}
          >
            <input
              type="email"
              data-teacher-field="email"
              value={email}
              onBlur={() => validation.handleBlur('email', () => validateSingleField('email'))}
              onChange={(e) => {
                const v = e.target.value;
                setEmail(v);
                validation.handleChangeRevalidate('email', () => validateSingleField('email', v));
              }}
              className={validatedInputClass(validation.fieldState('email', Boolean(email.trim())))}
            />
          </ValidatedField>

          {!isSchoolLocked && (
            <ValidatedField
              label="Escola"
              required
              isSelect
              error={fieldErrors.escola}
              className="md:col-span-2 lg:col-span-3"
            >
              <select
                data-teacher-field="escola"
                value={escolaId || ''}
                onChange={(e) => {
                  const found = selectableSchools.find((s) => s.id === e.target.value);
                  if (found) applySchoolSelection(found);
                  clearErr('escola');
                }}
                className={validatedSelectClass(fieldErrors.escola ? 'invalid' : 'idle')}
              >
                {selectableSchools.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.name.replace(/\bN[º°]\s*/g, 'N.º ')}
                  </option>
                ))}
              </select>
            </ValidatedField>
          )}

          <div className="md:col-span-2 lg:col-span-3">
            <label className={LABEL_CLASS}>
              Níveis<span aria-hidden="true" className="text-[#f75142] text-xs font-semibold ml-0.5">*</span>
            </label>
            <div className="flex flex-wrap gap-2">
              {TEACHING_LEVELS_CATALOG.filter((c) => c.id !== 'outro').map((item) => {
                const active = Boolean(selectedLevels[item.id]?.selected);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleToggleLevel(item.id, item.opcoesDetalhe?.[0])}
                    className={`px-3 py-1.5 rounded-full text-[12.5px] font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#f75142] text-white'
                        : 'bg-[#F2F2F7] text-[#383B42] hover:bg-[#E8E8ED]'
                    }`}
                  >
                    {item.nome}
                  </button>
                );
              })}
            </div>
            {TEACHING_LEVELS_CATALOG.some(
              (item) => selectedLevels[item.id]?.selected && item.opcoesDetalhe && item.opcoesDetalhe.length > 0
            ) && (
              <div className="mt-2.5 bg-[#FBFBFD] rounded-[16px] px-3.5 py-3 space-y-2.5">
                {TEACHING_LEVELS_CATALOG.filter(
                  (item) => selectedLevels[item.id]?.selected && item.opcoesDetalhe && item.opcoesDetalhe.length > 0
                ).map((item) => {
                  const activeDetails = String(selectedLevels[item.id]?.detalhe || '')
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);
                  return (
                    <div key={`${item.id}-details`} className="space-y-1.5">
                      <span className="block text-[12px] font-medium text-[#6E6E73]">
                        Classes em {item.nome}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {item.opcoesDetalhe!.map((opt) => {
                          const isOptActive = activeDetails.includes(opt);
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => handleToggleLevelDetail(item.id, opt)}
                              className={`px-3 py-1.5 rounded-full text-[12px] font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
                                isOptActive
                                  ? 'bg-[#232529] text-white'
                                  : 'bg-white text-[#383B42] ring-1 ring-[#E8E8ED] hover:bg-[#F2F2F7]'
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {fieldErrors.niveis && (
              <p role="alert" className="mt-1 text-[12px] text-[#f75142] font-medium">{fieldErrors.niveis}</p>
            )}
          </div>

          <div className="md:col-span-2 lg:col-span-3">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="block text-[13px] font-medium text-[#383B42]">Disciplinas</label>
              <span className="text-[12px] text-[#6E6E73] tabular-nums">
                {selectedDisciplinasList.length > 0
                  ? `${selectedDisciplinasList.length} ${selectedDisciplinasList.length === 1 ? 'seleccionada' : 'seleccionadas'}`
                  : 'Nenhuma seleccionada'}
              </span>
            </div>
            {availableDisciplinas.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {availableDisciplinas.map((d) => {
                  const active = selectedDisciplinasList.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => handleToggleSubjectOption(d)}
                      className={`px-3 py-1.5 rounded-full text-[12px] font-medium transition cursor-pointer ${
                        active
                          ? 'bg-[#f75142] text-white'
                          : 'bg-[#F2F2F7] text-[#383B42] hover:bg-[#E8E8ED]'
                      }`}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-[12.5px] text-[#6E6E73] bg-[#FBFBFD] rounded-[14px] px-3.5 py-2.5">
                Seleccione primeiro pelo menos um nível de ensino acima.
              </p>
            )}
          </div>

          {/* Formação pedagógica agrupada com Magistério / IMNE / Outra formação */}
          <div className="md:col-span-2 lg:col-span-3 bg-[#FBFBFD] rounded-[16px] px-4 py-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
                <SigreCheckbox
                  variant="inline"
                  checked={temFormacaoPedagogica}
                  onChange={setTemFormacaoPedagogica}
                  label={<span className="font-medium text-[#232529]">Formação pedagógica</span>}
                />

                {temFormacaoPedagogica && (
                  <>
                    <SigreCheckbox
                      variant="inline"
                      checked={temMagisterioCompleto}
                      onChange={setTemMagisterioCompleto}
                      label="Magistério"
                    />
                    <SigreCheckbox
                      variant="inline"
                      checked={temImneCompleto}
                      onChange={setTemImneCompleto}
                      label="IMNE"
                    />
                    <SigreCheckbox
                      variant="inline"
                      checked={temOutraFormacaoPedagogica}
                      onChange={setTemOutraFormacaoPedagogica}
                      label="Outra formação"
                    />
                  </>
                )}
              </div>
              <span className="text-[12.5px] font-medium text-[#6E6E73]">
                {livePedagogicalSummary}
              </span>
            </div>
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
                <label className={LABEL_CLASS}>Data de nascimento</label>
                <SigreDatePicker
                  value={dataNascimento}
                  onChange={setDataNascimento}
                  placeholder="DD/MM/AAAA"
                  minYear={1945}
                  maxYear={new Date().getFullYear() - 16}
                />
              </div>

              <div>
                <label className={LABEL_CLASS}>Nível académico</label>
                <SelectWrap>
                  <select
                    value={nivelAcademico}
                    onChange={(e) => setNivelAcademico(e.target.value as TeacherNivelAcademico)}
                    className={SELECT_CLASS}
                  >
                    <option value="Técnico Médio">Técnico Médio</option>
                    <option value="Bacharel">Bacharel</option>
                    <option value="Licenciado">Licenciado</option>
                    <option value="Mestre">Mestre</option>
                    <option value="Doutor">Doutor</option>
                    <option value="Outro">Outro</option>
                  </select>
                </SelectWrap>
              </div>

              <div>
                <label className={LABEL_CLASS}>Categoria / Função</label>
                <SelectWrap>
                  <select
                    value={funcaoCategoria}
                    onChange={(e) => setFuncaoCategoria(e.target.value as TeacherFuncaoCategoria)}
                    className={SELECT_CLASS}
                  >
                    <option value="Docente / Professor">Docente / Professor</option>
                    <option value="Subdirector Pedagógico">Subdirector Pedagógico</option>
                    <option value="Subdirector Administrativo">Subdirector Administrativo</option>
                    <option value="Coordenador de Classe">Coordenador de Classe</option>
                    <option value="Coordenador de Disciplina">Coordenador de Disciplina</option>
                    <option value="Outro">Outro</option>
                  </select>
                </SelectWrap>
              </div>

              <div>
                <label className={LABEL_CLASS}>Regime</label>
                <SelectWrap>
                  <select
                    value={regimeTrabalho}
                    onChange={(e) => setRegimeTrabalho(e.target.value as TeacherRegimeTrabalho)}
                    className={SELECT_CLASS}
                  >
                    <option value="Efectivo">Efectivo</option>
                    <option value="Contratado">Contratado</option>
                    <option value="Eventual">Eventual</option>
                    <option value="Colaborador">Colaborador</option>
                  </select>
                </SelectWrap>
              </div>

              <div>
                <label className={LABEL_CLASS}>Anos de serviço</label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={anosServico}
                  onChange={(e) => setAnosServico(Number(e.target.value) || 0)}
                  className={`${INPUT_CLASS} tabular-nums`}
                />
              </div>

              <div>
                <label className={LABEL_CLASS}>Turnos</label>
                <div className="flex gap-2 h-11 items-center">
                  {(['Manhã', 'Tarde', 'Noite'] as const).map((t) => {
                    const active = turnos.includes(t);
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => handleToggleTurno(t)}
                        className={`flex-1 h-9 rounded-full text-[12.5px] font-medium transition cursor-pointer ${
                          active ? 'bg-[#f75142] text-white' : 'bg-[#F2F2F7] text-[#383B42] hover:bg-[#E8E8ED]'
                        }`}
                      >
                        {t}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <ValidatedField label="Província" hasCustomChevron>
                  <SigreLocationSelect
                    kind="provincia"
                    value={provinciaResidencia}
                    onChange={(nextProv) => {
                      const normProv = normalizeProvinceName(nextProv);
                      setProvinciaResidencia(normProv);
                      const allowedMuns = getMunicipalityOptionsForProvince(normProv);
                      if (
                        !allowedMuns.some(
                          (m) => normalizeGeoText(m.name) === normalizeGeoText(municipioResidencia)
                        )
                      ) {
                        const nextMun =
                          normProv === 'Malanje' ? 'Quêssua' : allowedMuns[0]?.name || '';
                        setMunicipioResidencia(nextMun);
                        const allowedBairros = getBairroOptionsForMunicipality(nextMun);
                        if (
                          !allowedBairros.some(
                            (b) => normalizeGeoText(b.name) === normalizeGeoText(morada)
                          )
                        ) {
                          setMorada('');
                        }
                      }
                    }}
                    aria-label="Província de residência do docente"
                  />
                </ValidatedField>
              </div>

              <div>
                <ValidatedField label="Município" hasCustomChevron>
                  <SigreLocationSelect
                    kind="municipio"
                    province={provinciaResidencia}
                    value={municipioResidencia}
                    onChange={(nextMun) => {
                      const normMun = normalizeMunicipioName(nextMun, provinciaResidencia);
                      setMunicipioResidencia(normMun);
                      const allowedBairros = getBairroOptionsForMunicipality(normMun);
                      if (
                        !allowedBairros.some(
                          (b) => normalizeGeoText(b.name) === normalizeGeoText(morada)
                        )
                      ) {
                        setMorada('');
                      }
                    }}
                    aria-label="Município de residência do docente"
                  />
                </ValidatedField>
              </div>

              <div className="sm:col-span-2">
                <ValidatedField label="Morada (Bairro)" hasCustomChevron>
                  <SigreLocationSelect
                    kind="bairro"
                    province={provinciaResidencia}
                    municipality={municipioResidencia}
                    value={morada}
                    onChange={setMorada}
                    aria-label="Morada ou Bairro do docente"
                  />
                </ValidatedField>
              </div>

              <div className="sm:col-span-2">
                <label className={LABEL_CLASS}>Observações</label>
                <SigreAutoTextarea
                  minRows={2}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  placeholder="Observações adicionais sobre o docente..."
                  className="bg-[#F2F2F7] border-0 focus:ring-4 focus:ring-[#232529]/[0.06]"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor={fileInputId} className={LABEL_CLASS}>
                  Anexos
                </label>
                <input
                  id={fileInputId}
                  type="file"
                  accept="image/*,.pdf"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <label
                  htmlFor={fileInputId}
                  className="w-full h-11 px-3.5 rounded-[14px] bg-[#F2F2F7] text-[13px] text-[#383B42] hover:bg-[#E8E8ED] transition flex items-center gap-2 cursor-pointer"
                >
                  <SigreIcon name="attach_file" size={18} className="text-[#6E6E73]" />
                  <span>Anexar ficheiro</span>
                </label>
                {documentosAnexos.length > 0 && (
                  <ul className="mt-2 space-y-1.5">
                    {documentosAnexos.map((doc) => (
                      <li
                        key={doc.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-[12px] bg-white text-[12.5px] text-[#383B42]"
                      >
                        <span className="truncate">{doc.nome}</span>
                        <button
                          type="button"
                          onClick={() => setDocumentosAnexos((prev) => prev.filter((d) => d.id !== doc.id))}
                          className="text-[#6E6E73] hover:text-[#f75142] cursor-pointer"
                          aria-label="Remover anexo"
                        >
                          <SigreIcon name="delete" size={16} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </SmoothCollapse>
        </div>
      </form>
    </ModalShell>
  );
};
