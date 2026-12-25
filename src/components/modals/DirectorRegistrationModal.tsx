import React, { useState, useEffect, useId, useMemo } from 'react';
import { SigreIcon } from '../ui/SigreIcon';
import { ModalShell, ActionProgressButton } from '../ui/SigrePrimitives';
import { SigreDatePicker } from '../ui/SigreDatePicker';
import { SmoothCollapse } from '../ui/SmoothCollapse';
import type {
  DirectorRegistrationData,
  DirectorCargo,
  DirectorRegime,
  DirectorDedicacao,
  DirectorAttachedDoc,
  PreviousDirectorRecord,
  TeacherNaturezaEscola,
  TeacherClassificacaoPedagogica,
  TeacherNivelAcademico,
  AdminSchool,
} from '../../types';
import {
  calculateAge,
  calculateFaixaEtaria,
  computeClassificacaoPedagogica,
  DIRECTOR_CARGO_OPTIONS,
  DIRECTOR_REGIME_OPTIONS,
  NIVEL_ACADEMICO_OPTIONS,
  saveDirector,
} from '../../utils/directorStorage';
import { checkDuplicateTeacherBI } from '../../utils/teacherStorage';
import { getRegisteredSchoolsFromStorage } from '../../utils/studentStorage';
import {
  getSchoolRegistrationData,
  getOfferedLevelsBadges,
  syncSchoolsFromServer,
} from '../../utils/schoolStorage';
import { validateAngolaBI, validateAngolaPhone, validateFullName, validateEmail } from '../../utils/formConstraints';

const DIRECTOR_DRAFT_STORAGE_KEY = 'ucore_director_draft_v1';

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

interface DirectorRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (directorData: DirectorRegistrationData) => void;
  schools: AdminSchool[];
  initialData?: DirectorRegistrationData | null;
  defaultSchoolId?: string;
  authorName?: string;
}

export const DirectorRegistrationModal: React.FC<DirectorRegistrationModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  schools,
  initialData,
  defaultSchoolId,
  authorName = 'Administrador Geral',
}) => {
  const formId = useId();
  const fileInputId = useId();

  const [moreOpen, setMoreOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Core state
  const [nomeCompleto, setNomeCompleto] = useState('');
  const [biNif, setBiNif] = useState('');
  const [sexo, setSexo] = useState<'Masculino' | 'Feminino' | 'Outro'>('Feminino');
  const [dataNascimento, setDataNascimento] = useState('');
  const [telefone, setTelefone] = useState('');
  const [emailPessoal, setEmailPessoal] = useState('');
  const [emailInstitucional, setEmailInstitucional] = useState('');
  const [morada, setMorada] = useState('');
  const [provinciaResidencia, setProvinciaResidencia] = useState('Malanje');
  const [municipioResidencia, setMunicipioResidencia] = useState('Quêssua');

  const [selectedSchoolId, setSelectedSchoolId] = useState<string>(defaultSchoolId || schools[0]?.id || '');
  const [nomeEscola, setNomeEscola] = useState(schools[0]?.name || '');
  const [codigoEscola, setCodigoEscola] = useState(schools[0]?.codigoSIGE || '');
  const [naturezaEscola, setNaturezaEscola] = useState<TeacherNaturezaEscola>('Pública');
  const [provinciaEscola, setProvinciaEscola] = useState('Malanje');
  const [municipioEscola, setMunicipioEscola] = useState('Quêssua');
  const [niveisEscolaOferece, setNiveisEscolaOferece] = useState<string[]>([
    'Classe de Iniciação',
    'Ensino Primário (1.ª a 6.ª)',
  ]);
  const [niveisEscolaOutro, setNiveisEscolaOutro] = useState('');

  const [cargo, setCargo] = useState<DirectorCargo>('Director(a)');
  const [cargoOutro, setCargoOutro] = useState('');
  const [dataNomeacao, setDataNomeacao] = useState('');
  const [regime, setRegime] = useState<DirectorRegime>('Efectivo');
  const [regimeOutro, setRegimeOutro] = useState('');
  const [dedicacao, setDedicacao] = useState<DirectorDedicacao>('Tempo Inteiro');
  const [anosExperienciaDirector, setAnosExperienciaDirector] = useState<number>(0);
  const [anosServicoEducacao, setAnosServicoEducacao] = useState<number>(0);
  const [situacaoMandato, setSituacaoMandato] = useState<'Actual / Em Exercício' | 'Anterior / Histórico'>(
    'Actual / Em Exercício'
  );

  const [temFormacaoPedagogica, setTemFormacaoPedagogica] = useState<boolean>(true);
  const [temMagisterioCompleto, setTemMagisterioCompleto] = useState<boolean>(true);
  const [temImneCompleto, setTemImneCompleto] = useState<boolean>(false);
  const [temOutraFormacaoPedagogica, setTemOutraFormacaoPedagogica] = useState<boolean>(false);
  const [outraFormacaoPedagogicaDesc, setOutraFormacaoPedagogicaDesc] = useState('');
  const [nivelAcademico, setNivelAcademico] = useState<TeacherNivelAcademico>('Licenciado');
  const [nivelAcademicoOutro, setNivelAcademicoOutro] = useState('');

  const [temFormacaoAdministracaoGestao, setTemFormacaoAdministracaoGestao] = useState<boolean>(true);
  const [temFormacaoLiderancaSupervisao, setTemFormacaoLiderancaSupervisao] = useState<boolean>(true);
  const [outrasFormacoesGestao, setOutrasFormacoesGestao] = useState('');
  const [anoUltimaFormacaoGestao, setAnoUltimaFormacaoGestao] = useState<number | string>('');

  const [foiDirectorOutrasEscolas, setFoiDirectorOutrasEscolas] = useState<boolean>(false);
  const [experienciaOutrasEscolasDetalhe, setExperienciaOutrasEscolasDetalhe] = useState('');
  const [possuiValidacaoHabilitacoesCargo, setPossuiValidacaoHabilitacoesCargo] = useState<boolean>(true);
  const [observacoes, setObservacoes] = useState('');
  const [documentosAnexos, setDocumentosAnexos] = useState<DirectorAttachedDoc[]>([]);

  const [professoresSobDirecao, setProfessoresSobDirecao] = useState<number>(0);
  const [alunosSobDirecao, setAlunosSobDirecao] = useState<number>(0);
  const [desafiosGestao, setDesafiosGestao] = useState<string[]>([]);
  const [desafiosGestaoOutro, setDesafiosGestaoOutro] = useState('');
  const [disponibilidadeFormacaoContinua, setDisponibilidadeFormacaoContinua] = useState<
    'Total' | 'Parcial' | 'Não Disponível'
  >('Total');
  const [directoresAnteriores, setDirectoresAnteriores] = useState<PreviousDirectorRecord[]>([]);

  const calculatedAge = useMemo(() => calculateAge(dataNascimento), [dataNascimento]);
  const calculatedFaixaEtaria = useMemo(() => calculateFaixaEtaria(dataNascimento), [dataNascimento]);
  const calculatedPedagogicalClass: TeacherClassificacaoPedagogica = useMemo(
    () =>
      computeClassificacaoPedagogica(
        temFormacaoPedagogica,
        temMagisterioCompleto,
        temImneCompleto,
        temOutraFormacaoPedagogica
      ),
    [temFormacaoPedagogica, temMagisterioCompleto, temImneCompleto, temOutraFormacaoPedagogica]
  );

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

  const availableSchools = useMemo(() => {
    const norm = (str?: string) =>
      (str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
    const stored = getRegisteredSchoolsFromStorage();
    const list: AdminSchool[] = [];
    for (const s of [...schools, ...stored]) {
      if (!s || !s.name) continue;
      const n = norm(s.name);
      if (!n || n.includes('modelo central') || n.includes('ciencia da educacao') || n.includes('socienciadaeduca')) continue;
      const sId = String(s.id || '').trim().toLowerCase();
      const idx = list.findIndex(
        (ex) => (sId && ex.id && String(ex.id).trim().toLowerCase() === sId) || norm(ex.name) === n
      );
      if (idx >= 0) {
        list[idx] = { ...list[idx], ...s, registrationData: s.registrationData || list[idx].registrationData };
      } else {
        list.push(s);
      }
    }
    return list;
  }, [schools, schoolRefreshTick, isOpen]);

  const handleSchoolChange = (schoolIdVal: string) => {
    setSelectedSchoolId(schoolIdVal);
    const target = availableSchools.find((s) => s.id === schoolIdVal);
    if (!target) return;
    const regData = getSchoolRegistrationData(target);
    const badges = getOfferedLevelsBadges(regData.oferta);
    setNomeEscola(target.name);
    setCodigoEscola(regData.codigoSIGE || target.codigoSIGE || '');
    setProvinciaEscola(regData.endereco?.provincia || 'Malanje');
    setMunicipioEscola(regData.endereco?.municipio || 'Quêssua');
    setProfessoresSobDirecao(target.teachersCount || regData.pessoal?.totalDocentesProfessores || 0);
    setAlunosSobDirecao((target.studentsWithDocs || 0) + (target.studentsWithoutDocs || 0));
    setEmailInstitucional(target.email || regData.emailDireccao || '');
    if (badges.length > 0) setNiveisEscolaOferece(badges);
    if (regData.natureza) {
      setNaturezaEscola(regData.natureza as TeacherNaturezaEscola);
    } else if (target.category?.toLowerCase().includes('privad') && !target.category?.toLowerCase().includes('público')) {
      setNaturezaEscola('Privada');
    } else if (target.category?.toLowerCase().includes('público-privada') || target.category?.toLowerCase().includes('comunitária')) {
      setNaturezaEscola('Público-Privada');
    } else {
      setNaturezaEscola('Pública');
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setSubmitError(null);
    setFieldErrors({});
    setMoreOpen(false);

    if (initialData) {
      setNomeCompleto(initialData.nomeCompleto);
      setBiNif(initialData.biNif);
      setSexo(initialData.sexo);
      setDataNascimento(initialData.dataNascimento || '');
      setTelefone(initialData.telefone);
      setEmailPessoal(initialData.emailPessoal || '');
      setEmailInstitucional(initialData.emailInstitucional || '');
      setMorada(initialData.morada || '');
      setProvinciaResidencia(initialData.provinciaResidencia || 'Malanje');
      setMunicipioResidencia(initialData.municipioResidencia || 'Quêssua');
      if (initialData.escolaId) setSelectedSchoolId(initialData.escolaId);
      setNomeEscola(initialData.nomeEscola);
      setCodigoEscola(initialData.codigoEscola || '');
      setNaturezaEscola(initialData.naturezaEscola);
      setProvinciaEscola(initialData.provinciaEscola || 'Malanje');
      setMunicipioEscola(initialData.municipioEscola || 'Quêssua');
      setNiveisEscolaOferece(initialData.niveisEscolaOferece || ['Ensino Primário (1.ª a 6.ª)']);
      setNiveisEscolaOutro(initialData.niveisEscolaOutro || '');
      setCargo(initialData.cargo);
      setCargoOutro(initialData.cargoOutro || '');
      setDataNomeacao(initialData.dataNomeacao || '');
      setRegime(initialData.regime);
      setRegimeOutro(initialData.regimeOutro || '');
      setDedicacao(initialData.dedicacao);
      setAnosExperienciaDirector(initialData.anosExperienciaDirector || 0);
      setAnosServicoEducacao(initialData.anosServicoEducacao || 0);
      setSituacaoMandato(
        initialData.situacaoMandato === 'Anterior / Histórico' ? 'Anterior / Histórico' : 'Actual / Em Exercício'
      );
      setTemFormacaoPedagogica(initialData.temFormacaoPedagogica);
      setTemMagisterioCompleto(initialData.temMagisterioCompleto);
      setTemImneCompleto(initialData.temImneCompleto);
      setTemOutraFormacaoPedagogica(initialData.temOutraFormacaoPedagogica);
      setOutraFormacaoPedagogicaDesc(initialData.outraFormacaoPedagogicaDesc || '');
      setNivelAcademico(initialData.nivelAcademico);
      setNivelAcademicoOutro(initialData.nivelAcademicoOutro || '');
      setTemFormacaoAdministracaoGestao(initialData.temFormacaoAdministracaoGestao);
      setTemFormacaoLiderancaSupervisao(initialData.temFormacaoLiderancaSupervisao);
      setOutrasFormacoesGestao(initialData.outrasFormacoesGestao || '');
      setAnoUltimaFormacaoGestao(initialData.anoUltimaFormacaoGestao || '');
      setFoiDirectorOutrasEscolas(initialData.foiDirectorOutrasEscolas);
      setExperienciaOutrasEscolasDetalhe(initialData.experienciaOutrasEscolasDetalhe || '');
      setPossuiValidacaoHabilitacoesCargo(initialData.possuiValidacaoHabilitacoesCargo);
      setObservacoes(initialData.observacoes || '');
      setDocumentosAnexos(initialData.documentosAnexos || []);
      setProfessoresSobDirecao(initialData.professoresSobDirecao || 0);
      setAlunosSobDirecao(initialData.alunosSobDirecao || 0);
      setDesafiosGestao(initialData.desafiosGestao || []);
      setDesafiosGestaoOutro(initialData.desafiosGestaoOutro || '');
      setDisponibilidadeFormacaoContinua(initialData.disponibilidadeFormacaoContinua || 'Total');
      setDirectoresAnteriores(initialData.directoresAnteriores || []);
    } else {
      let draftLoaded = false;
      try {
        const rawDraft = localStorage.getItem(DIRECTOR_DRAFT_STORAGE_KEY);
        if (rawDraft) {
          const d = JSON.parse(rawDraft);
          if (d && typeof d === 'object') {
            if (d.nomeCompleto) setNomeCompleto(d.nomeCompleto);
            if (d.biNif) setBiNif(d.biNif);
            if (d.sexo) setSexo(d.sexo);
            if (d.dataNascimento) setDataNascimento(d.dataNascimento);
            if (d.telefone) setTelefone(d.telefone);
            if (d.emailPessoal) setEmailPessoal(d.emailPessoal);
            if (d.morada) setMorada(d.morada);
            if (d.selectedSchoolId) setSelectedSchoolId(d.selectedSchoolId);
            if (d.nomeEscola) setNomeEscola(d.nomeEscola);
            if (d.naturezaEscola) setNaturezaEscola(d.naturezaEscola);
            if (d.cargo) setCargo(d.cargo);
            if (d.regime) setRegime(d.regime);
            if (d.nivelAcademico) setNivelAcademico(d.nivelAcademico);
            draftLoaded = true;
          }
        }
      } catch {}
      if (!draftLoaded && availableSchools.length > 0 && !selectedSchoolId) {
        handleSchoolChange(availableSchools[0].id);
      }
    }
  }, [isOpen, initialData, availableSchools]);

  const clearErr = (key: string) => {
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const newDoc: DirectorAttachedDoc = {
      id: `doc-${Date.now()}`,
      nome: file.name,
      tamanho: `${(file.size / (1024 * 1024)).toFixed(2)} MB`,
      tipo: file.name.toLowerCase().includes('diploma')
        ? 'diploma'
        : file.name.toLowerCase().includes('nomeacao')
        ? 'nomeacao'
        : file.name.toLowerCase().includes('cert')
        ? 'certificado'
        : 'outro',
      data: new Date().toISOString().split('T')[0],
    };
    setDocumentosAnexos((prev) => [...prev, newDoc]);
    e.target.value = '';
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSaving) return;
    setSubmitError(null);

    const errors: Record<string, string> = {};
    const nameVal = validateFullName(nomeCompleto);
    if (!nomeCompleto.trim()) errors.nomeCompleto = 'Obrigatório';
    else if (!nameVal.isValid) errors.nomeCompleto = 'Nome inválido';

    const biVal = validateAngolaBI(biNif);
    if (!biNif.trim()) errors.biNif = 'Obrigatório';
    else if (!biVal.isValid) errors.biNif = 'B.I. inválido';
    else {
      const dup = checkDuplicateTeacherBI(biNif, initialData?.id);
      if (dup.isDuplicate) errors.biNif = 'Já registado';
    }

    if (!telefone.trim()) errors.telefone = 'Obrigatório';
    else {
      const phoneVal = validateAngolaPhone(telefone);
      if (!phoneVal.isValid) errors.telefone = 'Telefone inválido';
    }

    if (emailPessoal.trim()) {
      const emailVal = validateEmail(emailPessoal, false);
      if (!emailVal.isValid) errors.email = 'E-mail inválido';
    }

    if (!nomeEscola.trim()) errors.escola = 'Obrigatório';

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      const moreFieldKeys = ['sexo', 'dataNascimento', 'dataNomeacao', 'regimeVinculo', 'situacaoMandato', 'anosServico', 'enderecoResidencial', 'observacoes'];
      const firstMoreError = moreFieldKeys.find((k) => Boolean(errors[k]));
      if (firstMoreError) {
        setMoreOpen(true);
        requestAnimationFrame(() => {
          setTimeout(() => {
            const el = document.querySelector<HTMLElement>(`[data-director-field="${firstMoreError}"]`);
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
    try {
      const finalId = initialData?.id || `dir-${selectedSchoolId || Date.now()}`;
      const now = new Date().toISOString();

      const dossier: DirectorRegistrationData = {
        id: finalId,
        nomeCompleto: nomeCompleto.trim(),
        biNif: biNif.trim().toUpperCase(),
        sexo,
        dataNascimento,
        idade: calculatedAge,
        faixaEtaria: calculatedFaixaEtaria,
        telefone: telefone.trim(),
        emailPessoal: emailPessoal.trim(),
        emailInstitucional:
          emailInstitucional.trim() || emailPessoal.trim() || `${nomeCompleto.toLowerCase().replace(/\s+/g, '.')}@sigre.edu.ao`,
        morada: morada.trim(),
        provinciaResidencia,
        municipioResidencia,
        escolaId: selectedSchoolId,
        nomeEscola: nomeEscola.trim(),
        codigoEscola: codigoEscola.trim(),
        naturezaEscola,
        provinciaEscola,
        municipioEscola,
        niveisEscolaOferece,
        niveisEscolaOutro: niveisEscolaOutro.trim(),
        cargo,
        cargoOutro: cargo === 'Outro' ? cargoOutro.trim() : undefined,
        dataNomeacao: dataNomeacao || now.slice(0, 10),
        regime,
        regimeOutro: regime === 'Outro' ? regimeOutro.trim() : undefined,
        dedicacao,
        anosExperienciaDirector: Number(anosExperienciaDirector) || 0,
        anosServicoEducacao: Number(anosServicoEducacao) || 0,
        situacaoMandato,
        temFormacaoPedagogica,
        temMagisterioCompleto: temFormacaoPedagogica ? temMagisterioCompleto : false,
        temImneCompleto: temFormacaoPedagogica ? temImneCompleto : false,
        temOutraFormacaoPedagogica: temFormacaoPedagogica ? temOutraFormacaoPedagogica : false,
        outraFormacaoPedagogicaDesc:
          temFormacaoPedagogica && temOutraFormacaoPedagogica ? outraFormacaoPedagogicaDesc.trim() : undefined,
        classificacaoPedagogica: calculatedPedagogicalClass,
        nivelAcademico,
        nivelAcademicoOutro: nivelAcademico === 'Outro' ? nivelAcademicoOutro.trim() : undefined,
        temFormacaoAdministracaoGestao,
        temFormacaoLiderancaSupervisao,
        outrasFormacoesGestao: outrasFormacoesGestao.trim(),
        anoUltimaFormacaoGestao,
        foiDirectorOutrasEscolas,
        experienciaOutrasEscolasDetalhe: foiDirectorOutrasEscolas ? experienciaOutrasEscolasDetalhe.trim() : undefined,
        possuiValidacaoHabilitacoesCargo,
        documentosAnexos,
        observacoes: observacoes.trim(),
        professoresSobDirecao: Number(professoresSobDirecao) || 0,
        alunosSobDirecao: Number(alunosSobDirecao) || 0,
        desafiosGestao,
        desafiosGestaoOutro: desafiosGestaoOutro.trim(),
        disponibilidadeFormacaoContinua,
        directoresAnteriores,
        historicoAlteracoes: initialData?.historicoAlteracoes || [],
        criadoEm: initialData?.criadoEm || now,
        atualizadoEm: now,
      };

      try {
        localStorage.removeItem(DIRECTOR_DRAFT_STORAGE_KEY);
      } catch {}

      saveDirector(dossier, authorName);
      onSuccess(dossier);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={initialData ? 'Editar Director' : 'Registar Director'}
      icon="badge"
      maxWidthClass="max-w-[640px]"
      bodyClassName="p-6 overflow-y-auto flex-1"
      footer={
        <div className="w-full flex items-center justify-end gap-2.5">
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
            actionKey="director-registration-submit"
          >
            {initialData ? 'Guardar alterações' : 'Registar'}
          </ActionProgressButton>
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
            <label className={LABEL_CLASS}>N.º de B.I.</label>
            <input
              type="text"
              value={biNif}
              onChange={(e) => { setBiNif(e.target.value.toUpperCase()); clearErr('biNif'); }}
              className={`${INPUT_CLASS} font-mono uppercase`}
            />
            {fieldErrors.biNif && (
              <p className="mt-1 text-[12px] text-[#f75142]">{fieldErrors.biNif}</p>
            )}
          </div>

          <div>
            <label className={LABEL_CLASS}>Telefone</label>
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

          <div className="sm:col-span-2">
            <label className={LABEL_CLASS}>E-mail</label>
            <input
              type="email"
              value={emailPessoal}
              onChange={(e) => { setEmailPessoal(e.target.value); clearErr('email'); }}
              className={INPUT_CLASS}
            />
            {fieldErrors.email && (
              <p className="mt-1 text-[12px] text-[#f75142]">{fieldErrors.email}</p>
            )}
          </div>

          <div className="sm:col-span-2">
            <label className={LABEL_CLASS}>Escola atribuída</label>
            <SelectWrap>
              <select
                value={selectedSchoolId}
                onChange={(e) => { handleSchoolChange(e.target.value); clearErr('escola'); }}
                className={SELECT_CLASS}
              >
                {availableSchools.map((sc) => (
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

          <div>
            <label className={LABEL_CLASS}>Cargo / Função</label>
            <SelectWrap>
              <select
                value={cargo}
                onChange={(e) => setCargo(e.target.value as DirectorCargo)}
                className={SELECT_CLASS}
              >
                {DIRECTOR_CARGO_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </SelectWrap>
          </div>

          <div>
            <label className={LABEL_CLASS}>Formação académica</label>
            <SelectWrap>
              <select
                value={nivelAcademico}
                onChange={(e) => setNivelAcademico(e.target.value as TeacherNivelAcademico)}
                className={SELECT_CLASS}
              >
                {NIVEL_ACADEMICO_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </SelectWrap>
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
                <label className={LABEL_CLASS}>Género</label>
                <SelectWrap>
                  <select
                    value={sexo}
                    onChange={(e) => setSexo(e.target.value as 'Masculino' | 'Feminino' | 'Outro')}
                    className={SELECT_CLASS}
                  >
                    <option value="Feminino">Feminino</option>
                    <option value="Masculino">Masculino</option>
                    <option value="Outro">Outro</option>
                  </select>
                </SelectWrap>
              </div>

              <div>
                <label className={LABEL_CLASS}>Data de nascimento</label>
                <SigreDatePicker
                  value={dataNascimento}
                  onChange={setDataNascimento}
                  placeholder="DD/MM/AAAA"
                  minYear={1940}
                  maxYear={new Date().getFullYear() - 18}
                />
              </div>

              <div>
                <label className={LABEL_CLASS}>Data de nomeação</label>
                <SigreDatePicker
                  value={dataNomeacao}
                  onChange={setDataNomeacao}
                  placeholder="DD/MM/AAAA"
                  minYear={1975}
                  maxYear={new Date().getFullYear() + 1}
                />
              </div>

              <div>
                <label className={LABEL_CLASS}>Regime</label>
                <SelectWrap>
                  <select
                    value={regime}
                    onChange={(e) => setRegime(e.target.value as DirectorRegime)}
                    className={SELECT_CLASS}
                  >
                    {DIRECTOR_REGIME_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </SelectWrap>
              </div>

              <div>
                <label className={LABEL_CLASS}>Situação do mandato</label>
                <SelectWrap>
                  <select
                    value={situacaoMandato}
                    onChange={(e) =>
                      setSituacaoMandato(e.target.value as 'Actual / Em Exercício' | 'Anterior / Histórico')
                    }
                    className={SELECT_CLASS}
                  >
                    <option value="Actual / Em Exercício">Actual / Em Exercício</option>
                    <option value="Anterior / Histórico">Anterior / Histórico</option>
                  </select>
                </SelectWrap>
              </div>

              <div>
                <label className={LABEL_CLASS}>Anos de serviço</label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={anosServicoEducacao}
                  onChange={(e) => setAnosServicoEducacao(Number(e.target.value) || 0)}
                  className={`${INPUT_CLASS} tabular-nums`}
                />
              </div>

              <div className="sm:col-span-2">
                <label className={LABEL_CLASS}>Morada</label>
                <input
                  type="text"
                  value={morada}
                  onChange={(e) => setMorada(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>

              <div className="sm:col-span-2 flex flex-wrap gap-x-5 gap-y-2 pt-1">
                <label className="inline-flex items-center gap-2 text-[13px] text-[#383B42] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={temFormacaoPedagogica}
                    onChange={(e) => setTemFormacaoPedagogica(e.target.checked)}
                    className="w-4 h-4 accent-[#f75142] rounded"
                  />
                  <span>Formação pedagógica</span>
                </label>
                <label className="inline-flex items-center gap-2 text-[13px] text-[#383B42] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={temFormacaoAdministracaoGestao}
                    onChange={(e) => setTemFormacaoAdministracaoGestao(e.target.checked)}
                    className="w-4 h-4 accent-[#f75142] rounded"
                  />
                  <span>Gestão escolar</span>
                </label>
                <label className="inline-flex items-center gap-2 text-[13px] text-[#383B42] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={temFormacaoLiderancaSupervisao}
                    onChange={(e) => setTemFormacaoLiderancaSupervisao(e.target.checked)}
                    className="w-4 h-4 accent-[#f75142] rounded"
                  />
                  <span>Liderança e supervisão</span>
                </label>
              </div>

              <div className="sm:col-span-2">
                <label className={LABEL_CLASS}>Observações</label>
                <textarea
                  rows={2}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-[14px] bg-[#F2F2F7] border-0 text-[14px] text-[#232529] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#232529]/[0.06] transition resize-none"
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
