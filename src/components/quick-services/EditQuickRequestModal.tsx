import React, { useState, useEffect } from 'react';
import { Save, Loader2, User, School, FileText } from 'lucide-react';
import type { QuickServiceRequest, QuickServiceStatus } from '../../types';
import { updateSubmittedQuickServiceRequest } from '../../utils/quickServicesStorage';
import { runWithActionProgress } from '../../utils/actionProgress';
import { SigreDatePicker } from '../ui/SigreDatePicker';
import { SigreLocationSelect } from '../ui/SigreLocationSelect';
import { SigreAutoTextarea } from '../ui/SigreAutoTextarea';
import { ModalShell } from '../ui/SigrePrimitives';
import { normalizeProvinceName, normalizeMunicipioName } from '../../data/angolaLocations';
import {
  analyzeAngolaPhone,
  analyzeEmailInput,
  analyzeSalaryKz,
  autoStandardizeAngolaPhoneOnChange,
  normalizeAngolaPhoneInput,
  normalizeEmailInput,
  normalizeSalaryKzInput,
} from '../../utils/smartFieldHelpers';
import {
  AngolaPhoneLiveGuide,
  EmailLiveGuide,
  SalaryKzLiveGuide,
  ServicePurposeSelector,
} from '../ui/SmartFieldGuides';

interface EditQuickRequestModalProps {
  isOpen: boolean;
  request: QuickServiceRequest | null;
  onClose: () => void;
  onSaved: (updated: QuickServiceRequest) => void;
  showToast?: (msg: string) => void;
}

const STUDENT_SERVICES = new Set(['BOLETIM_NOTAS', 'DECLARACAO_MATRICULA', 'GUIA_TRANSFERENCIA']);

const STATUS_OPTIONS: Array<{ value: QuickServiceStatus; label: string }> = [
  { value: 'PENDENTE', label: 'Pendente' },
  { value: 'EM_ANALISE', label: 'Em Análise' },
  { value: 'AGUARDANDO_VAGA_DESTINO', label: 'Aguardando Vaga (Destino)' },
  { value: 'VAGA_CONFIRMADA', label: 'Vaga Confirmada' },
  { value: 'SEM_VAGA_DESTINO', label: 'Sem Vaga no Destino' },
  { value: 'CONCLUIDO', label: 'Concluído / Emitido' },
  { value: 'REJEITADO', label: 'Rejeitado / Cancelado' },
];

export const EditQuickRequestModal: React.FC<EditQuickRequestModalProps> = ({
  isOpen,
  request,
  onClose,
  onSaved,
  showToast,
}) => {
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Core request fields
  const [serviceTitle, setServiceTitle] = useState('');
  const [status, setStatus] = useState<QuickServiceStatus>('PENDENTE');
  const [requesterName, setRequesterName] = useState('');
  const [requesterPhone, setRequesterPhone] = useState('');
  const [requesterEmail, setRequesterEmail] = useState('');
  const [targetSchoolName, setTargetSchoolName] = useState('');
  const [destinationSchoolName, setDestinationSchoolName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [notes, setNotes] = useState('');
  const [responseMessage, setResponseMessage] = useState('');

  // Student academic fields
  const [studentName, setStudentName] = useState('');
  const [studentBiOrProcesso, setStudentBiOrProcesso] = useState('');
  const [studentClasse, setStudentClasse] = useState('');
  const [studentTurma, setStudentTurma] = useState('');
  const [studentPeriodo, setStudentPeriodo] = useState('');
  const [trimestre, setTrimestre] = useState('');
  const [academicYear, setAcademicYear] = useState('');

  // Employee / RH SIGRE document fields
  const [employeeName, setEmployeeName] = useState('');
  const [tratamento, setTratamento] = useState<'Senhor' | 'Senhora'>('Senhor');
  const [employeeBi, setEmployeeBi] = useState('');
  const [biData, setBiData] = useState('');
  const [employeeAgente, setEmployeeAgente] = useState('');
  const [pai, setPai] = useState('');
  const [mae, setMae] = useState('');
  const [naturalidade, setNaturalidade] = useState('');
  const [provinciaNaturalidade, setProvinciaNaturalidade] = useState('');
  const [nascimento, setNascimento] = useState('');
  const [sector, setSector] = useState('');
  const [funcao, setFuncao] = useState('');
  const [categoria, setCategoria] = useState('');
  const [grau, setGrau] = useState('');
  const [municipio, setMunicipio] = useState('');
  const [dataEmissao, setDataEmissao] = useState('');
  const [director, setDirector] = useState('');

  // Service-specific RH fields
  const [banco, setBanco] = useState('');
  const [conta, setConta] = useState('');
  const [salario, setSalario] = useState('');
  const [feriasTipo, setFeriasTipo] = useState('');
  const [feriasDias, setFeriasDias] = useState('');
  const [feriasIni, setFeriasIni] = useState('');
  const [feriasFim, setFeriasFim] = useState('');
  const [colocacaoDespacho, setColocacaoDespacho] = useState('');
  const [colocacaoNumeroGuia, setColocacaoNumeroGuia] = useState('');

  useEffect(() => {
    if (!isOpen || !request) return;
    setErrorMsg(null);
    const d = request.details || {};
    const ef = d.sigreEfectividade || {};
    const sv = d.sigreServico || {};
    const gf = d.sigreGuiaFerias || {};
    const gc = d.sigreGuiaColocacao || {};

    setServiceTitle(request.title || '');
    setStatus(request.status || 'PENDENTE');
    setRequesterName(request.requesterName || '');
    setRequesterPhone(request.requesterPhone || '');
    setRequesterEmail(request.requesterEmail || '');
    setTargetSchoolName(request.targetSchoolName || ef.escola || sv.escola || gf.escola || gc.escola || '');
    setDestinationSchoolName(request.destinationSchoolName || d.destinationSchool || '');
    setPurpose(d.purpose || ef.finalidade || sv.finalidade || '');
    setNotes(d.notes || '');
    setResponseMessage(d.responseMessage || '');

    setStudentName(d.studentName || request.requesterName || '');
    setStudentBiOrProcesso(d.studentBiOrProcesso || '');
    setStudentClasse(d.studentClasse || d.enrolledClasse || '');
    setStudentTurma(d.studentTurma || d.enrolledTurma || '');
    setStudentPeriodo(d.studentPeriodo || d.enrolledPeriodo || '');
    setTrimestre(d.trimestre || '');
    setAcademicYear(d.academicYear || '2026/2027');

    setEmployeeName(ef.nome || sv.nome || gf.nome || gc.nome || d.employeeName || request.requesterName || '');
    const rawTrat = ef.tratamento || sv.tratamento || gf.tratamento || gc.tratamento || d.tratamento || 'Senhor';
    setTratamento(rawTrat === 'Senhora' ? 'Senhora' : 'Senhor');
    setEmployeeBi(ef.bi || sv.bi || gf.bi || gc.bi || d.employeeBi || '');
    setBiData(ef.biData || sv.biData || d.biData || '');
    setEmployeeAgente(ef.agente || sv.agente || gf.agente || gc.agente || d.employeeAgente || '');
    setPai(ef.pai || sv.pai || d.pai || '');
    setMae(ef.mae || sv.mae || d.mae || '');
    setNaturalidade(ef.naturalidade || sv.naturalidade || d.naturalidade || '');
    setProvinciaNaturalidade(ef.provinciaNaturalidade || sv.provinciaNaturalidade || d.provinciaNaturalidade || '');
    setNascimento(ef.nascimento || sv.nascimento || d.nascimento || '');
    setSector(ef.sector || sv.sector || gf.sector || d.sector || '');
    setFuncao(ef.funcao || sv.funcao || gf.funcao || gc.funcao || d.funcao || '');
    setCategoria(ef.categoria || sv.categoria || gf.categoria || gc.categoria || d.categoria || '');
    setGrau(ef.grau || sv.grau || gf.grau || gc.grau || d.grau || '');
    setMunicipio(ef.municipio || sv.municipio || d.municipio || 'Quêssua');
    setDataEmissao(ef.dataEmissao || sv.dataEmissao || gf.dataEmissao || gc.dataEmissao || d.dataEmissao || new Date().toISOString().slice(0, 10));
    setDirector(ef.director || sv.director || gf.director || gc.director || d.director || '');

    setBanco(sv.bancoFinal || sv.banco || '');
    setConta(sv.conta || '');
    setSalario(sv.salarioFormatado || (sv.salario != null ? String(sv.salario) : ''));
    setFeriasTipo(gf.tipolic || '');
    setFeriasDias(gf.dias != null ? String(gf.dias) : '');
    setFeriasIni(gf.ini || '');
    setFeriasFim(gf.fim || '');
    setColocacaoDespacho(gc.despacho || '');
    setColocacaoNumeroGuia(gc.numeroGuia || '');
  }, [isOpen, request]);

  if (!isOpen || !request) return null;

  const isStudentService = STUDENT_SERVICES.has(request.serviceType);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requesterName.trim()) {
      setErrorMsg('O nome do requerente é obrigatório.');
      return;
    }
    if (requesterPhone.trim()) {
      const phoneCheck = analyzeAngolaPhone(requesterPhone, false);
      if (!phoneCheck.isValid) {
        setErrorMsg(phoneCheck.error || 'Número de telefone angolano inválido.');
        return;
      }
    }
    if (requesterEmail.trim()) {
      const emailCheck = analyzeEmailInput(requesterEmail, false);
      if (!emailCheck.isValid) {
        setErrorMsg(emailCheck.error || 'Endereço de e-mail inválido.');
        return;
      }
    }
    if (request.serviceType === 'DECLARACAO_SERVICO' && salario.trim()) {
      const salaryCheck = analyzeSalaryKz(salario, false);
      if (!salaryCheck.isValid) {
        setErrorMsg(salaryCheck.error || 'O salário não pode ser inferior a 100.000,00 Kz.');
        return;
      }
    }

    setIsSaving(true);
    setErrorMsg(null);

    try {
      const prevDetails = request.details || {};
      const nextDetails: Record<string, any> = {
        ...prevDetails,
        purpose: purpose.trim(),
        notes: notes.trim(),
        responseMessage: responseMessage.trim() || prevDetails.responseMessage,
      };

      if (isStudentService) {
        nextDetails.studentName = studentName.trim();
        nextDetails.studentBiOrProcesso = studentBiOrProcesso.trim();
        nextDetails.studentClasse = studentClasse.trim();
        nextDetails.studentTurma = studentTurma.trim();
        nextDetails.studentPeriodo = studentPeriodo.trim();
        nextDetails.trimestre = trimestre.trim();
        nextDetails.academicYear = academicYear.trim();
        if (request.serviceType === 'GUIA_TRANSFERENCIA') {
          nextDetails.destinationSchool = destinationSchoolName.trim();
        }
      } else {
        const cleanEmpName = employeeName.trim() || requesterName.trim();
        const cleanSchool = targetSchoolName.trim();
        nextDetails.employeeName = cleanEmpName;
        nextDetails.tratamento = tratamento;
        nextDetails.employeeBi = employeeBi.trim().toUpperCase();
        nextDetails.biData = biData.trim();
        nextDetails.employeeAgente = employeeAgente.trim();
        nextDetails.pai = pai.trim();
        nextDetails.mae = mae.trim();
        nextDetails.naturalidade = naturalidade.trim();
        nextDetails.provinciaNaturalidade = provinciaNaturalidade.trim();
        nextDetails.nascimento = nascimento.trim();
        nextDetails.sector = sector.trim();
        nextDetails.funcao = funcao.trim();
        nextDetails.categoria = categoria.trim();
        nextDetails.grau = grau.trim();
        nextDetails.municipio = municipio.trim();
        nextDetails.dataEmissao = dataEmissao.trim();
        nextDetails.director = director.trim();

        const sharedSigrePatch = {
          nome: cleanEmpName,
          tratamento,
          bi: employeeBi.trim().toUpperCase(),
          biData: biData.trim(),
          agente: employeeAgente.trim(),
          pai: pai.trim(),
          mae: mae.trim(),
          naturalidade: naturalidade.trim(),
          provinciaNaturalidade: provinciaNaturalidade.trim(),
          nascimento: nascimento.trim(),
          escola: cleanSchool,
          sector: sector.trim(),
          funcao: funcao.trim(),
          categoria: categoria.trim(),
          grau: grau.trim(),
          municipio: municipio.trim(),
          finalidade: purpose.trim(),
          dataEmissao: dataEmissao.trim(),
          director: director.trim(),
        };

        if (request.serviceType === 'DECLARACAO_EFECTIVIDADE') {
          nextDetails.sigreEfectividade = {
            ...(prevDetails.sigreEfectividade || {}),
            ...sharedSigrePatch,
          };
        } else if (request.serviceType === 'DECLARACAO_SERVICO') {
          const salaryNorm = normalizeSalaryKzInput(salario);
          nextDetails.sigreServico = {
            ...(prevDetails.sigreServico || {}),
            ...sharedSigrePatch,
            banco: banco.trim(),
            bancoFinal: banco.trim(),
            conta: conta.trim(),
            salarioFormatado: salaryNorm || salario.trim(),
          };
        } else if (request.serviceType === 'GUIA_FERIAS') {
          nextDetails.sigreGuiaFerias = {
            ...(prevDetails.sigreGuiaFerias || {}),
            ...sharedSigrePatch,
            tipolic: feriasTipo.trim(),
            dias: feriasDias ? Number(feriasDias) || prevDetails.sigreGuiaFerias?.dias || 22 : prevDetails.sigreGuiaFerias?.dias,
            ini: feriasIni.trim(),
            fim: feriasFim.trim(),
          };
        } else if (request.serviceType === 'GUIA_COLOCACAO') {
          nextDetails.sigreGuiaColocacao = {
            ...(prevDetails.sigreGuiaColocacao || {}),
            ...sharedSigrePatch,
            despacho: colocacaoDespacho.trim(),
            numeroGuia: colocacaoNumeroGuia.trim(),
          };
        } else if (request.serviceType === 'PEDIDO_VAGA') {
          nextDetails.destinationSchool = destinationSchoolName.trim() || prevDetails.destinationSchool;
          nextDetails.sigrePedidoVaga = {
            ...(prevDetails.sigrePedidoVaga || {}),
            nome: employeeName.trim() || requesterName.trim(),
            trat: tratamento,
            agente: employeeAgente.trim(),
            cat: categoria.trim(),
            grau: grau.trim(),
            instAct: targetSchoolName.trim(),
            munAct: municipio.trim(),
            escola: destinationSchoolName.trim() || prevDetails.sigrePedidoVaga?.escola || '',
            motivo: purpose.trim(),
            motivoDet: notes.trim(),
            director: director.trim(),
          };
        }
      }

      const payload = {
        title: serviceTitle.trim() || request.title,
        status,
        requesterName: requesterName.trim(),
        requesterPhone: normalizeAngolaPhoneInput(requesterPhone),
        requesterEmail: normalizeEmailInput(requesterEmail),
        targetSchoolName: targetSchoolName.trim(),
        destinationSchoolName:
          request.serviceType === 'GUIA_TRANSFERENCIA' || request.serviceType === 'PEDIDO_VAGA'
            ? destinationSchoolName.trim()
            : request.destinationSchoolName,
        details: nextDetails,
      };

      const res = await runWithActionProgress(
        {
          label: 'A guardar alterações do pedido',
          detail: request.protocol,
          category: 'save',
        },
        () => updateSubmittedQuickServiceRequest(request.id, payload)
      );

      if (!res.success || !res.request) {
        const msg = res.error || 'Não foi possível guardar as alterações na nuvem.';
        setErrorMsg(msg);
        showToast?.(msg);
        return;
      }

      onSaved(res.request);
      showToast?.(`Pedido ${request.protocol} actualizado e sincronizado na nuvem!`);
      onClose();
    } catch (err: any) {
      const msg = err?.message || 'Erro inesperado ao guardar alterações do pedido.';
      setErrorMsg(msg);
      showToast?.(msg);
    } finally {
      setIsSaving(false);
    }
  };

  const inputClass =
    'w-full px-3.5 py-2.5 rounded-[14px] bg-[#F3F5F8] border border-[#E8E8ED] focus:bg-white focus:border-[#E05A4F] text-xs sm:text-sm text-[#232529] outline-none transition-colors';
  const labelClass = 'block text-[11px] font-semibold text-[#6E6E73] mb-1';

  return (
    <ModalShell
      isOpen={isOpen && Boolean(request)}
      onClose={onClose}
      title="Editar Pedido e Documento Oficial"
      subtitle={
        <>
          Protocolo <span className="font-mono text-[#232529]">{request.protocol}</span> — {request.title}
        </>
      }
      icon="edit_document"
      maxWidthClass="max-w-3xl"
      zIndexClass="z-[170]"
      bodyClassName="p-5 sm:p-6 overflow-y-auto flex-1 bg-[#F8F9FA]"
      footer={
        <div className="w-full flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="px-5 h-10 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] text-[13px] font-semibold cursor-pointer transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            form="edit-quick-request-form"
            disabled={isSaving}
            className="px-6 h-10 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer transition-opacity disabled:opacity-60 shadow-[0_4px_14px_rgba(224, 90, 79,0.22)]"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{isSaving ? 'A guardar...' : 'Guardar Alterações'}</span>
          </button>
        </div>
      }
    >
      <form id="edit-quick-request-form" onSubmit={handleSubmit} className="space-y-5 text-left">
        {errorMsg && (
          <div className="p-3.5 rounded-[20px] bg-white ring-1 ring-[#E05A4F]/40 text-xs font-semibold text-[#E05A4F]">
            {errorMsg}
          </div>
        )}

        {/* Section 1: Dados do Pedido e Requerente */}
        <div className="bg-white rounded-[20px] p-4 sm:p-5 ring-1 ring-[#232529]/[0.04] space-y-4">
          <div className="flex items-center gap-2 text-[13px] font-bold text-[#232529]">
            <User className="w-4 h-4 text-[#E05A4F]" />
            <span>Dados do Pedido e Requerente</span>
          </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className={labelClass}>Título / Designação do Serviço</label>
                <input
                  type="text"
                  value={serviceTitle}
                  onChange={(e) => setServiceTitle(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Estado do Pedido</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as QuickServiceStatus)}
                  className={inputClass}
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Nome do Requerente</label>
                <input
                  type="text"
                  required
                  value={requesterName}
                  onChange={(e) => setRequesterName(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Telefone / WhatsApp</label>
                <input
                  type="tel"
                  value={requesterPhone}
                  onChange={(e) =>
                    setRequesterPhone(autoStandardizeAngolaPhoneOnChange(e.target.value, requesterPhone))
                  }
                  onBlur={() => setRequesterPhone((prev) => normalizeAngolaPhoneInput(prev))}
                  placeholder="+244 9XX XXX XXX"
                  className={inputClass}
                />
                <AngolaPhoneLiveGuide
                  value={requesterPhone}
                  onApplyFormatted={(formatted) => setRequesterPhone(formatted)}
                />
              </div>
              <div>
                <label className={labelClass}>E-mail</label>
                <input
                  type="email"
                  value={requesterEmail}
                  onChange={(e) => setRequesterEmail(e.target.value)}
                  onBlur={() => setRequesterEmail((prev) => normalizeEmailInput(prev))}
                  placeholder="exemplo@dominio.ao"
                  className={inputClass}
                />
                <EmailLiveGuide
                  value={requesterEmail}
                  onApplySuggestion={(nextEmail) => setRequesterEmail(nextEmail)}
                />
              </div>
              <div>
                <label className={labelClass}>Escola / Entidade de Origem</label>
                <input
                  type="text"
                  value={targetSchoolName}
                  onChange={(e) => setTargetSchoolName(e.target.value)}
                  className={inputClass}
                />
              </div>
              {request.serviceType === 'GUIA_TRANSFERENCIA' && (
                <div className="sm:col-span-2">
                  <label className={labelClass}>Escola de Destino</label>
                  <input
                    type="text"
                    value={destinationSchoolName}
                    onChange={(e) => setDestinationSchoolName(e.target.value)}
                    className={inputClass}
                  />
                </div>
              )}
              <div className="sm:col-span-2">
                <label className={labelClass}>Finalidade do Documento</label>
                <input
                  type="text"
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  className={inputClass}
                />
                <ServicePurposeSelector
                  serviceType={request.serviceType}
                  value={purpose}
                  onSelect={(text) => setPurpose(text)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass}>Observações / Notas do Pedido</label>
                <SigreAutoTextarea
                  minRows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className={inputClass.replace(/\bh-11\b/, '')}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass}>Despacho / Mensagem Administrativa</label>
                <SigreAutoTextarea
                  minRows={2}
                  value={responseMessage}
                  onChange={(e) => setResponseMessage(e.target.value)}
                  placeholder="Opcional: nota de despacho administrativo visível no requerimento."
                  className={inputClass.replace(/\bh-11\b/, '')}
                />
              </div>
            </div>
          </div>

          {/* Section 2: Student Fields OR RH Document Fields */}
          {isStudentService ? (
            <div className="bg-white rounded-[20px] p-4 sm:p-5 ring-1 ring-[#232529]/[0.04] space-y-4">
              <div className="flex items-center gap-2 text-[13px] font-bold text-[#232529]">
                <School className="w-4 h-4 text-[#E05A4F]" />
                <span>Dados Académicos do Estudante (Documento Oficial)</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className={labelClass}>Nome Completo do Estudante</label>
                  <input
                    type="text"
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>B.I. / N.º de Processo ou Matrícula</label>
                  <input
                    type="text"
                    value={studentBiOrProcesso}
                    onChange={(e) => setStudentBiOrProcesso(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Classe</label>
                  <input
                    type="text"
                    value={studentClasse}
                    onChange={(e) => setStudentClasse(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Turma</label>
                  <input
                    type="text"
                    value={studentTurma}
                    onChange={(e) => setStudentTurma(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Período / Turno</label>
                  <input
                    type="text"
                    value={studentPeriodo}
                    onChange={(e) => setStudentPeriodo(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Trimestre</label>
                  <input
                    type="text"
                    value={trimestre}
                    onChange={(e) => setTrimestre(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Ano Lectivo</label>
                  <input
                    type="text"
                    value={academicYear}
                    onChange={(e) => setAcademicYear(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-[20px] p-4 sm:p-5 ring-1 ring-[#232529]/[0.04] space-y-4">
              <div className="flex items-center gap-2 text-[13px] font-bold text-[#232529]">
                <FileText className="w-4 h-4 text-[#E05A4F]" />
                <span>Dados do Funcionário & Documento Oficial A4</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className={labelClass}>Nome Completo do Funcionário</label>
                  <input
                    type="text"
                    value={employeeName}
                    onChange={(e) => setEmployeeName(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Tratamento</label>
                  <select
                    value={tratamento}
                    onChange={(e) => setTratamento(e.target.value === 'Senhora' ? 'Senhora' : 'Senhor')}
                    className={inputClass}
                  >
                    <option value="Senhor">Senhor</option>
                    <option value="Senhora">Senhora</option>
                  </select>
                </div>
                <div>
                  <label className={labelClass}>N.º do B.I.</label>
                  <input
                    type="text"
                    value={employeeBi}
                    onChange={(e) => setEmployeeBi(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Data de Emissão do B.I.</label>
                  <SigreDatePicker
                    value={biData}
                    onChange={(val) => setBiData(val)}
                    aria-label="Data de Emissão do B.I."
                  />
                </div>
                <div>
                  <label className={labelClass}>N.º de Agente</label>
                  <input
                    type="text"
                    value={employeeAgente}
                    onChange={(e) => setEmployeeAgente(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Data de Nascimento</label>
                  <SigreDatePicker
                    value={nascimento}
                    onChange={(val) => setNascimento(val)}
                    aria-label="Data de Nascimento"
                  />
                </div>
                <div>
                  <label className={labelClass}>Nome do Pai</label>
                  <input
                    type="text"
                    value={pai}
                    onChange={(e) => setPai(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Nome da Mãe</label>
                  <input
                    type="text"
                    value={mae}
                    onChange={(e) => setMae(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Naturalidade</label>
                  <input
                    type="text"
                    value={naturalidade}
                    onChange={(e) => setNaturalidade(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Província de Naturalidade</label>
                  <SigreLocationSelect
                    kind="provincia"
                    value={provinciaNaturalidade || 'Malanje'}
                    onChange={(val) => setProvinciaNaturalidade(normalizeProvinceName(val))}
                    aria-label="Província de Naturalidade"
                  />
                </div>
                <div>
                  <label className={labelClass}>Sector</label>
                  <input
                    type="text"
                    value={sector}
                    onChange={(e) => setSector(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Função / Cargo</label>
                  <input
                    type="text"
                    value={funcao}
                    onChange={(e) => setFuncao(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Categoria</label>
                  <input
                    type="text"
                    value={categoria}
                    onChange={(e) => setCategoria(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Grau</label>
                  <input
                    type="text"
                    value={grau}
                    onChange={(e) => setGrau(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Município</label>
                  <SigreLocationSelect
                    kind="municipio"
                    province="Malanje"
                    value={municipio || 'Quêssua'}
                    onChange={(val) => setMunicipio(normalizeMunicipioName(val, 'Malanje'))}
                    aria-label="Município de colocação"
                  />
                </div>
                <div>
                  <label className={labelClass}>Data de Emissão do Documento</label>
                  <SigreDatePicker
                    value={dataEmissao}
                    onChange={(val) => setDataEmissao(val)}
                    aria-label="Data de Emissão do Documento"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelClass}>Director Assinante</label>
                  <input
                    type="text"
                    value={director}
                    onChange={(e) => setDirector(e.target.value)}
                    className={inputClass}
                  />
                </div>

                {request.serviceType === 'DECLARACAO_SERVICO' && (
                  <>
                    <div>
                      <label className={labelClass}>Banco</label>
                      <input
                        type="text"
                        value={banco}
                        onChange={(e) => setBanco(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>N.º de Conta / IBAN</label>
                      <input
                        type="text"
                        value={conta}
                        onChange={(e) => setConta(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className={labelClass}>Salário Líquido / Base (Kz)</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={salario}
                        onChange={(e) => setSalario(e.target.value)}
                        onBlur={() => setSalario((prev) => normalizeSalaryKzInput(prev))}
                        placeholder="Ex.: 219.000,00"
                        className={`${inputClass} tabular-nums`}
                      />
                      <SalaryKzLiveGuide
                        value={salario}
                        onApplyNormalized={(formatted) => setSalario(formatted)}
                      />
                    </div>
                  </>
                )}

                {request.serviceType === 'GUIA_FERIAS' && (
                  <>
                    <div>
                      <label className={labelClass}>Tipo de Licença</label>
                      <input
                        type="text"
                        value={feriasTipo}
                        onChange={(e) => setFeriasTipo(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Dias de Férias</label>
                      <input
                        type="number"
                        min={1}
                        value={feriasDias}
                        onChange={(e) => setFeriasDias(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Data de Início</label>
                      <SigreDatePicker
                        value={feriasIni}
                        onChange={(val) => setFeriasIni(val)}
                        aria-label="Data de Início"
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Data de Término</label>
                      <SigreDatePicker
                        value={feriasFim}
                        onChange={(val) => setFeriasFim(val)}
                        aria-label="Data de Término"
                      />
                    </div>
                  </>
                )}

                {request.serviceType === 'GUIA_COLOCACAO' && (
                  <>
                    <div>
                      <label className={labelClass}>N.º da Guia de Colocação</label>
                      <input
                        type="text"
                        value={colocacaoNumeroGuia}
                        onChange={(e) => setColocacaoNumeroGuia(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Despacho / Referência</label>
                      <input
                        type="text"
                        value={colocacaoDespacho}
                        onChange={(e) => setColocacaoDespacho(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

        </form>
    </ModalShell>
  );
};
