import React, { useState, useEffect, useMemo } from 'react';
import { SigreDatePicker } from '../ui/SigreDatePicker';
import { SigreLocationSelect } from '../ui/SigreLocationSelect';
import { ModalShell } from '../ui/SigrePrimitives';
import { normalizeProvinceName } from '../../data/angolaLocations';
import { FileText, Printer, FileDown, Check, Plus, Edit, Trash2, Search, Download, AlertTriangle, Eye, Landmark, ShieldCheck, Database, RotateCcw } from 'lucide-react';
import emblemAngolaImg from '../../assets/images/Emblem_of_Angola.svg.webp';
import {
  DeclaracaoServicoRecord,
  ANGOLA_BANCOS_SERVICO,
  fmtDateDeclaracaoServico,
  parseKz,
  fmtKz,
  extensoKz,
  getStoredDeclaracaoServicoRecords,
  saveDeclaracaoServicoRecord,
  deleteDeclaracaoServicoRecord,
  mergeDeclaracaoServicoCloudSnapshot,
  findDuplicateDeclaracaoServico,
  syncDeclaracaoServicoFromServer,
} from '../../utils/declaracaoServicoStorage';
import {
  downloadDeclaracaoServicoPdf,
  printSinglePageA4Clean,
} from '../../utils/declaracaoPdfGenerator';
import { subscribeToDeclaracaoServico } from '../../utils/firestoreSync';
import type { UserAccount } from '../../types';
import { submitQuickServiceRequest } from '../../utils/quickServicesStorage';
import { areSameCanonicalSchool } from '../../utils/schoolMatcher';
import { MobileFilterChips, NativeActionButton, NativeActionButtons } from '../mobile-native';
import { safeArray } from '../../utils/gradeDataSanitizer';

export interface DeclaracaoServicoSectionProps {
  isLoggedIn?: boolean;
  currentUser?: UserAccount | null;
}

interface DeclaracaoServicoFormState {
  id?: string;
  ref?: string;
  criadoEm?: string;

  // I. Identificação pessoal
  tratamento: '' | 'Senhor' | 'Senhora';
  nome: string;
  nascimento: string;
  naturalidade: string;
  provNat: string;

  // II. Filiação
  pai: string;
  mae: string;

  // III. Bilhete de Identidade
  bi: string;
  biData: string;

  // IV. Situação profissional
  profissao: string;
  grau: string;
  categoria: string;
  agente: string;
  municipio: string;
  escola: string;

  // V. Conta bancária e salário
  banco: string;
  bancoOutro: string;
  conta: string;
  salario: string;

  // VI. Finalidade
  finalidade: string;

  // VII. Dados da emissão
  provEmissao: string;
  municipioAdm: string;
  direccao: string;
  localEmissao: string;
  dataEmissao: string;
  director: string;
}

function getTodayIso(): string {
  const now = new Date();
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function getInitialServicoFormState(): DeclaracaoServicoFormState {
  return {
    tratamento: 'Senhor',
    nome: '',
    nascimento: '',
    naturalidade: 'Malanje',
    provNat: 'Malanje',
    pai: '',
    mae: '',
    bi: '',
    biData: '',
    profissao: 'Professor do Ensino Primário',
    grau: '11º Grau',
    categoria: 'P.E.P.E.S do 11º',
    agente: '',
    municipio: 'Quêssua',
    escola: 'Complexo Escolar Católico n.º 166 MJE São Pedro – Quêssua',
    banco: 'Banco Sol',
    bancoOutro: '',
    conta: '',
    salario: '',
    finalidade: 'à regularização da conta bancária',
    provEmissao: 'Malanje',
    municipioAdm: 'Quêssua',
    direccao: 'Direcção Municipal de Educação',
    localEmissao: 'Quêssua',
    dataEmissao: getTodayIso(),
    director: 'Belízio Miguel dos Santos António',
  };
}

export const DeclaracaoServicoSection: React.FC<DeclaracaoServicoSectionProps> = ({
  isLoggedIn = false,
  currentUser,
}) => {
  const isAdminOrDirector = Boolean(
    isLoggedIn &&
      currentUser &&
      (currentUser.role === 'admin' || currentUser.role === 'diretor')
  );
  const [records, setRecords] = useState<DeclaracaoServicoRecord[]>(() =>
    getStoredDeclaracaoServicoRecords()
  );
  const [formData, setFormData] = useState<DeclaracaoServicoFormState>(() =>
    getInitialServicoFormState()
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [formErrorBanner, setFormErrorBanner] = useState<string | null>(null);
  const [submittedRecord, setSubmittedRecord] = useState<DeclaracaoServicoRecord | null>(null);
  const [copyNote, setCopyNote] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [bancoFilter, setBancoFilter] = useState('ALL');
  const [recordToDelete, setRecordToDelete] = useState<DeclaracaoServicoRecord | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [servicoSubView, setServicoSubView] = useState<'database' | 'preview' | 'form'>('form');

  const todayISO = useMemo(() => getTodayIso(), []);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const reloadRecords = () => {
    setRecords(getStoredDeclaracaoServicoRecords());
  };

  useEffect(() => {
    reloadRecords();
    syncDeclaracaoServicoFromServer()
      .then((synced) => {
        if (Array.isArray(synced)) {
          setRecords(synced);
        }
      })
      .catch((err) => {
        console.warn('[DeclaracaoServico] Falha ao sincronizar declarações:', err);
      });

    const unsub = subscribeToDeclaracaoServico(
      (cloudRecords) => {
        const merged = mergeDeclaracaoServicoCloudSnapshot(cloudRecords);
        setRecords(merged);
      },
      (err) => {
        console.error('[DeclaracaoServico] Erro no listener onSnapshot:', err);
      }
    );

    const handleUpdated = () => reloadRecords();
    window.addEventListener('sigre-declaracao-servico-updated', handleUpdated);
    window.addEventListener('sigre-data-synced', handleUpdated);
    window.addEventListener('sigre-database-restored', handleUpdated);

    return () => {
      unsub();
      window.removeEventListener('sigre-declaracao-servico-updated', handleUpdated);
      window.removeEventListener('sigre-data-synced', handleUpdated);
      window.removeEventListener('sigre-database-restored', handleUpdated);
    };
  }, []);

  // Salary in words (Por extenso)
  const salarioNumero = useMemo(() => parseKz(formData.salario), [formData.salario]);
  const salarioExtenso = useMemo(
    () => (salarioNumero > 0 ? extensoKz(salarioNumero) : ''),
    [salarioNumero]
  );

  // Live preview record derived from current formData (or submittedRecord if explicitly viewing one)
  const livePreviewRecord: DeclaracaoServicoRecord = useMemo(() => {
    if (submittedRecord) return submittedRecord;
    const salKz = parseKz(formData.salario);
    const ext = salKz > 0 ? extensoKz(salKz) : 'valor por extenso';
    const bancoFinal =
      formData.banco === 'Outro'
        ? formData.bancoOutro.trim() || 'Banco Comercial'
        : formData.banco.trim() || 'Banco Comercial';

    return {
      id: formData.id || 'preview-live',
      ref: formData.ref || 'PRE-VISUALIZAÇÃO',
      criadoEm: formData.criadoEm || todayISO,
      tratamento: (formData.tratamento as 'Senhor' | 'Senhora') || 'Senhor',
      nome: formData.nome.trim() || '[Nome Completo do Funcionário]',
      nascimento: formData.nascimento.trim() || '1988-05-12',
      naturalidade: formData.naturalidade.trim() || 'Malanje',
      provNat: formData.provNat.trim() || 'Malanje',
      pai: formData.pai.trim() || '[Nome do Pai]',
      mae: formData.mae.trim() || '[Nome da Mãe]',
      bi: formData.bi.trim().toUpperCase() || '[000000000AA000]',
      biData: formData.biData.trim() || todayISO,
      profissao: formData.profissao.trim() || 'Professor do Ensino Primário',
      grau: formData.grau.trim() || '11º Grau',
      categoria: formData.categoria.trim() || 'P.E.P.E.S do 11º',
      agente: formData.agente.trim() || '[N.º Agente]',
      municipio: formData.municipio.trim() || 'Quêssua',
      escola:
        formData.escola.trim() ||
        'Complexo Escolar Católico n.º 166 MJE São Pedro – Quêssua',
      banco: formData.banco.trim() || 'Banco Sol',
      bancoOutro: formData.bancoOutro.trim(),
      bancoNome: bancoFinal,
      conta: formData.conta.trim() || '[0000-000000-000]',
      salario: salKz > 0 ? fmtKz(salKz) : '0,00',
      salarioKz: salKz,
      extenso: ext,
      finalidade: formData.finalidade.trim() || 'à regularização da conta bancária',
      provEmissao: formData.provEmissao.trim() || 'Malanje',
      municipioAdm: formData.municipioAdm.trim() || 'Quêssua',
      direccao: formData.direccao.trim() || 'Direcção Municipal de Educação',
      localEmissao: formData.localEmissao.trim() || 'Quêssua',
      dataEmissao: formData.dataEmissao.trim() || todayISO,
      director: formData.director.trim() || 'Belízio Miguel dos Santos António',
    };
  }, [formData, submittedRecord, todayISO]);

  // Real-time duplicate check in Declaração de Serviço database (only for new registrations)
  const duplicateWarning = useMemo(() => {
    if (formData.id) return null;
    if (!formData.bi && !formData.agente) return null;
    const dup = findDuplicateDeclaracaoServico(formData.bi, formData.agente, formData.id);
    return dup.isDuplicate ? dup : null;
  }, [formData.bi, formData.agente, formData.id, records]);

  // Field validation
  const validateSingleField = (
    name: keyof DeclaracaoServicoFormState,
    val: string,
    currentState: DeclaracaoServicoFormState
  ): string => {
    const v = (val || '').trim();

    switch (name) {
      case 'tratamento':
        if (!v) return 'Escolha o tratamento.';
        return '';
      case 'nome':
        if (!v) return 'Indique o nome completo.';
        if (v.split(/\s+/).length < 2) return 'Escreva o nome e o apelido.';
        return '';
      case 'nascimento':
        if (!v) return 'Indique a data de nascimento.';
        if (v > todayISO) return 'A data não pode ser futura.';
        return '';
      case 'naturalidade':
        if (!v) return 'Indique o município de naturalidade.';
        return '';
      case 'provNat':
        if (!v) return 'Escolha a província.';
        return '';
      case 'mae':
        if (!v) return 'Indique o nome da mãe.';
        return '';
      case 'bi': {
        const clean = v.toUpperCase().replace(/\s/g, '');
        if (!clean) return 'Indique o número do BI.';
        if (!/^\d{9}[A-Z]{2}\d{3}$/.test(clean)) {
          return 'O BI tem 9 números, 2 letras e 3 números. Exemplo: 000000000AA000.';
        }
        return '';
      }
      case 'biData':
        if (!v) return 'Indique a data de emissão do BI.';
        if (v > todayISO) return 'A data não pode ser futura.';
        return '';
      case 'profissao':
        if (!v) return 'Escolha ou escreva a profissão.';
        return '';
      case 'grau':
        if (!v) return 'Indique o grau.';
        return '';
      case 'categoria':
        if (!v || v.toUpperCase() === 'P.E.P.E.S DO') {
          return 'Indique o grau na categoria (ex.: P.E.P.E.S do 12º).';
        }
        return '';
      case 'agente':
        if (!v) return 'Indique o número de agente.';
        if (!/^\d{4,12}$/.test(v)) return 'Use só números, entre 4 e 12 dígitos.';
        return '';
      case 'municipio':
        if (!v) return 'Indique o município de colocação.';
        return '';
      case 'escola':
        if (!v) return 'Indique a escola ou o local de trabalho.';
        return '';
      case 'banco':
        if (!v) return 'Escolha o banco.';
        return '';
      case 'bancoOutro':
        if (currentState.banco === 'Outro' && !v) return 'Indique o nome do banco.';
        return '';
      case 'conta':
        if (!v) return 'Indique o número da conta.';
        if (!/^[0-9A-Za-z][0-9A-Za-z\- ]{5,}$/.test(v)) {
          return 'Confira o número da conta. Use letras, números e hífens.';
        }
        return '';
      case 'salario':
        if (!v) return 'Indique o salário líquido.';
        if (!(parseKz(v) > 0)) return 'Indique um valor maior que zero.';
        return '';
      case 'finalidade':
        if (!v) return 'Indique a finalidade da declaração.';
        return '';
      default:
        return '';
    }
  };

  const handleFieldChange = (field: keyof DeclaracaoServicoFormState, rawValue: string) => {
    let value = rawValue;
    if (field === 'bi') {
      value = rawValue.toUpperCase().replace(/\s/g, '');
    }

    if (submittedRecord) {
      setSubmittedRecord(null);
    }

    setFormData((prev) => {
      const next = { ...prev, [field]: value };
      if (field === 'banco' && value !== 'Outro') {
        next.bancoOutro = '';
      }
      if (touched[field] || errors[field]) {
        const msg = validateSingleField(field, value, next);
        setErrors((prevErr) => ({ ...prevErr, [field]: msg }));
      }
      return next;
    });
  };

  const handleFieldBlur = (field: keyof DeclaracaoServicoFormState) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    setFormData((prev) => {
      const next = { ...prev };
      if (field === 'salario') {
        const n = parseKz(prev.salario);
        if (n > 0) {
          next.salario = fmtKz(n);
        }
      }
      const msg = validateSingleField(field, String(next[field] || ''), next);
      setErrors((prevErr) => ({ ...prevErr, [field]: msg }));
      return next;
    });
  };

  const handleSelectChip = (text: string) => {
    if (submittedRecord) setSubmittedRecord(null);
    setFormData((prev) => ({ ...prev, finalidade: text }));
    setErrors((prev) => ({ ...prev, finalidade: '' }));
  };

  const handleResetForm = () => {
    setFormData(getInitialServicoFormState());
    setErrors({});
    setTouched({});
    setFormErrorBanner(null);
    setSubmittedRecord(null);
    setCopyNote(null);
    setServicoSubView('form');
    showToast('Formulário de Declaração de Serviço limpo.');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const requiredKeys: (keyof DeclaracaoServicoFormState)[] = [
      'tratamento',
      'nome',
      'nascimento',
      'naturalidade',
      'provNat',
      'mae',
      'bi',
      'biData',
      'profissao',
      'grau',
      'categoria',
      'agente',
      'municipio',
      'escola',
      'banco',
      ...(formData.banco === 'Outro' ? (['bancoOutro'] as (keyof DeclaracaoServicoFormState)[]) : []),
      'conta',
      'salario',
      'finalidade',
    ];

    const newErrors: Record<string, string> = {};
    let firstInvalidField: string | null = null;

    requiredKeys.forEach((k) => {
      const msg = validateSingleField(k, String(formData[k] || ''), formData);
      if (msg) {
        newErrors[k] = msg;
        if (!firstInvalidField) firstInvalidField = k;
      }
    });

    setErrors(newErrors);

    if (firstInvalidField) {
      setFormErrorBanner('Há campos obrigatórios por corrigir. Confira as mensagens assinaladas.');
      const el = document.getElementById(`f-servico-${firstInvalidField}`);
      if (el) el.focus();
      return;
    }

    setFormErrorBanner(null);

    const salKz = parseKz(formData.salario);
    const ext = extensoKz(salKz);
    const bancoFinal = formData.banco === 'Outro' ? formData.bancoOutro.trim() : formData.banco.trim();

    // Regra de privacidade: Cidadão sem sessão iniciada apenas preenche o seu e envia para a Admin
    if (!isAdminOrDirector) {
      const fullServicoRecord = {
        id: formData.id,
        ref: formData.ref,
        criadoEm: formData.criadoEm,
        tratamento: formData.tratamento as 'Senhor' | 'Senhora',
        nome: formData.nome.trim(),
        nascimento: formData.nascimento.trim(),
        naturalidade: formData.naturalidade.trim(),
        provNat: formData.provNat.trim(),
        pai: formData.pai.trim(),
        mae: formData.mae.trim(),
        bi: formData.bi.trim().toUpperCase(),
        biData: formData.biData.trim(),
        profissao: formData.profissao.trim(),
        grau: formData.grau.trim(),
        categoria: formData.categoria.trim(),
        agente: formData.agente.trim(),
        municipio: formData.municipio.trim(),
        escola: formData.escola.trim(),
        banco: formData.banco.trim(),
        bancoOutro: formData.bancoOutro.trim(),
        bancoNome: bancoFinal,
        conta: formData.conta.trim(),
        salario: fmtKz(salKz),
        salarioKz: salKz,
        extenso: ext,
        finalidade: formData.finalidade.trim(),
        provEmissao: formData.provEmissao.trim() || 'Malanje',
        municipioAdm: formData.municipioAdm.trim() || 'Quêssua',
        direccao: formData.direccao.trim() || 'Direcção Municipal de Educação',
        localEmissao: formData.localEmissao.trim() || 'Quêssua',
        dataEmissao: formData.dataEmissao.trim() || todayISO,
        director: formData.director.trim() || 'Belízio Miguel dos Santos António',
      };
      submitQuickServiceRequest({
        serviceType: 'DECLARACAO_SERVICO',
        title: `Declaração de Serviço - ${formData.nome.trim()}`,
        requesterName: formData.nome.trim(),
        requesterPhone: formData.bi.trim(),
        requesterRoleTitle: formData.profissao || 'Docente',
        targetRole: 'ADMIN',
        targetAdminEmail: 'dmedoquessua@gmail.com',
        targetSchoolName: formData.escola.trim(),
        details: {
          employeeName: formData.nome.trim(),
          employeeBi: formData.bi.trim().toUpperCase(),
          employeeAgente: formData.agente.trim(),
          employeeSchoolOrDepartment: formData.escola,
          employeeCategory: formData.categoria,
          referenceMonthYear: formData.dataEmissao,
          purpose: formData.finalidade,
          tratamento: formData.tratamento,
          pai: formData.pai.trim(),
          mae: formData.mae.trim(),
          naturalidade: formData.naturalidade.trim(),
          provNat: formData.provNat.trim(),
          nascimento: formData.nascimento.trim(),
          biEmissao: formData.biData.trim(),
          funcao: formData.profissao.trim(),
          grau: formData.grau.trim(),
          municipio: formData.municipio.trim(),
          dataEmissao: formData.dataEmissao.trim() || todayISO,
          director: formData.director.trim() || 'Belízio Miguel dos Santos António',
          sigreServico: fullServicoRecord,
        },
      }).then((req) => {
        showToast(`Pedido de Declaração de Serviço enviado com sucesso para a Admin Municipal! Protocolo: ${req.protocol || req.request?.protocol || ''}`);
        handleResetForm();
      }).catch(() => {
        showToast('Erro ao enviar para a Administração.');
      });
      return;
    }

    const saveRes = saveDeclaracaoServicoRecord({
      id: formData.id,
      ref: formData.ref,
      criadoEm: formData.criadoEm,
      tratamento: formData.tratamento as 'Senhor' | 'Senhora',
      nome: formData.nome.trim(),
      nascimento: formData.nascimento.trim(),
      naturalidade: formData.naturalidade.trim(),
      provNat: formData.provNat.trim(),
      pai: formData.pai.trim(),
      mae: formData.mae.trim(),
      bi: formData.bi.trim().toUpperCase(),
      biData: formData.biData.trim(),
      profissao: formData.profissao.trim(),
      grau: formData.grau.trim(),
      categoria: formData.categoria.trim(),
      agente: formData.agente.trim(),
      municipio: formData.municipio.trim(),
      escola: formData.escola.trim(),
      banco: formData.banco.trim(),
      bancoOutro: formData.bancoOutro.trim(),
      bancoNome: bancoFinal,
      conta: formData.conta.trim(),
      salario: fmtKz(salKz),
      salarioKz: salKz,
      extenso: ext,
      finalidade: formData.finalidade.trim(),
      provEmissao: formData.provEmissao.trim() || 'Malanje',
      municipioAdm: formData.municipioAdm.trim() || 'Quêssua',
      direccao: formData.direccao.trim() || 'Direcção Municipal de Educação',
      localEmissao: formData.localEmissao.trim() || 'Quêssua',
      dataEmissao: formData.dataEmissao.trim() || todayISO,
      director: formData.director.trim() || 'Belízio Miguel dos Santos António',
    });

    if (!saveRes.success || !saveRes.record) {
      setFormErrorBanner(saveRes.error || 'Erro ao guardar o cadastro.');
      return;
    }

    reloadRecords();
    setSubmittedRecord(saveRes.record);
    setServicoSubView('preview');
    setCopyNote(null);
    showToast(
      formData.id
        ? `Declaração de Serviço de ${saveRes.record.nome} actualizada!`
        : `Declaração de Serviço registada com sucesso (${saveRes.record.ref})!`
    );
  };

  const handleExportCsv = () => {
    if (!records.length) return;
    const cols: (keyof DeclaracaoServicoRecord)[] = [
      'ref',
      'criadoEm',
      'tratamento',
      'nome',
      'nascimento',
      'naturalidade',
      'provNat',
      'pai',
      'mae',
      'bi',
      'biData',
      'profissao',
      'grau',
      'categoria',
      'agente',
      'municipio',
      'escola',
      'bancoNome',
      'conta',
      'salarioKz',
      'extenso',
      'finalidade',
      'provEmissao',
      'municipioAdm',
      'direccao',
      'localEmissao',
      'dataEmissao',
      'director',
    ];
    const esc = (v: unknown) => {
      const s = v == null ? '' : String(v);
      return `"${s.replace(/"/g, '""')}"`;
    };
    const csv =
      '\uFEFF' +
      cols.join(';') +
      '\n' +
      records.map((r) => cols.map((c) => esc(r[c])).join(';')).join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cadastro-pessoal-declaracao-servico.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Ficheiro CSV exportado com sucesso.');
  };

  const handleEditRecord = (r: DeclaracaoServicoRecord) => {
    setFormData({
      id: r.id,
      ref: r.ref,
      criadoEm: r.criadoEm,
      tratamento: r.tratamento,
      nome: r.nome,
      nascimento: r.nascimento,
      naturalidade: r.naturalidade,
      provNat: r.provNat,
      pai: r.pai || '',
      mae: r.mae,
      bi: r.bi,
      biData: r.biData,
      profissao: r.profissao,
      grau: r.grau,
      categoria: r.categoria,
      agente: r.agente,
      municipio: r.municipio,
      escola: r.escola,
      banco: r.banco,
      bancoOutro: r.bancoOutro || '',
      conta: r.conta,
      salario: fmtKz(r.salarioKz),
      finalidade: r.finalidade,
      provEmissao: r.provEmissao || 'Malanje',
      municipioAdm: r.municipioAdm || 'Quêssua',
      direccao: r.direccao || 'Direcção Municipal de Educação',
      localEmissao: r.localEmissao || 'Quêssua',
      dataEmissao: r.dataEmissao || todayISO,
      director: r.director ? r.director.replace(/Belizio/g, 'Belízio') : 'Belízio Miguel dos Santos António',
    });
    setSubmittedRecord(null);
    setErrors({});
    setFormErrorBanner(null);
    setServicoSubView('form');
    showToast(`Registo de ${r.nome} (${r.ref}) carregado para edição e pré-visualização.`);
  };

  const scopedRecords = useMemo(() => {
    const isAdmin = Boolean(isLoggedIn && currentUser?.role === 'admin');
    const userSchool = (currentUser?.schoolName || '').trim();
    return isAdmin
      ? records
      : userSchool
      ? records.filter((r) => {
          const recSchool = (r.escola || '').trim();
          return recSchool ? areSameCanonicalSchool({ name: recSchool }, { name: userSchool }) : false;
        })
      : [];
  }, [records, isLoggedIn, currentUser?.role, currentUser?.schoolName]);

  const bankChips = useMemo(() => {
    const counts = new Map<string, number>();
    scopedRecords.forEach((r) => {
      const b = (r.bancoNome || r.banco || '').trim();
      if (b) counts.set(b, (counts.get(b) || 0) + 1);
    });
    const list: { id: string; label: string; count?: number }[] = [
      { id: 'ALL', label: 'Todos', count: scopedRecords.length },
    ];
    Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .forEach(([bank, cnt]) => {
        list.push({ id: bank, label: bank, count: cnt });
      });
    return list;
  }, [scopedRecords]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedRecords.filter((r) => {
      const matchesBanco =
        bancoFilter === 'ALL' || (r.bancoNome || r.banco || '').trim() === bancoFilter;
      if (!matchesBanco) return false;
      if (!q) return true;
      return [r.ref, r.nome, r.bi, r.agente, r.municipio, r.escola, r.bancoNome]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [scopedRecords, searchQuery, bancoFilter]);

  const pillInputClass = (hasError?: boolean) =>
    `w-full min-h-[50px] md:min-h-0 h-auto md:h-11 px-4 rounded-[12px] md:rounded-[14px] border bg-[#FFFFFF] text-[16px] text-[#1F1F1F] placeholder:text-[#5F6368] outline-none transition-all ${
      hasError
        ? 'border-[#E05A4F] bg-[#E05A4F]/[0.04] focus:bg-[#FFFFFF] focus:border-2 focus:border-[#E05A4F] focus:ring-2 focus:ring-[#E05A4F]/15'
        : 'border-[#C4C7C5] border-[#E1E3E8] focus:bg-[#FFFFFF] focus:border-2 focus:border-[#E05A4F] focus:ring-2 focus:ring-[#1F1F1F]/10'
    }`;

  return (
    <div id="declaracao-servico-module" className="w-full space-y-6 animate-in fade-in duration-150">
      {/* Toast Feedback */}
      {toastMsg && (
        <div className="no-print fixed top-20 left-4 right-4 sm:left-auto sm:right-6 z-50 bg-white text-[#1F1F1F] px-4 py-3 rounded-[20px] shadow-[var(--shadow-soft-modal)] ring-1 ring-[#1F1F1F]/[0.08] flex items-center gap-2.5 text-xs sm:text-sm font-semibold">
          <Check className="w-4 h-4 text-[#E05A4F] shrink-0" />
          <span className="min-w-0 break-words">{toastMsg}</span>
        </div>
      )}

      {/* ================================================================= */}
      {/* EXEMPLAR HEADER: Circular Icon + Title + Actions + Hairline       */}
      {/* ================================================================= */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#E1E3E8]">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-full bg-[#F3F5F8] flex items-center justify-center text-[#1F1F1F] shrink-0">
            <Landmark className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-[#1F1F1F] tracking-tight">
              Declaração de Serviço
            </h1>
          </div>
        </div>

        {isAdminOrDirector ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleResetForm}
              className="h-10 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E1E3E8] text-xs font-semibold text-[#1F1F1F] flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Novo Registo</span>
            </button>
            <button
              type="button"
              onClick={() => downloadDeclaracaoServicoPdf(livePreviewRecord)}
              className="h-10 px-4 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold flex items-center gap-1.5 transition-all  cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Transferir PDF</span>
            </button>
            <button
              type="button"
              onClick={() => printSinglePageA4Clean('declaracao-servico-a4-sheet')}
              className="h-10 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir A4</span>
            </button>
          </div>
        ) : (
          <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#F3F5F8] text-[#1F1F1F] ring-1 ring-[#1F1F1F]/[0.06] text-xs font-semibold">
            <ShieldCheck className="w-3.5 h-3.5 text-[#E05A4F]" />
            <span>Envio Directo para a Administração Municipal</span>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* BARRA DE OPÇÕES NO TOPO: Base de Dados | Pré-visualização | Formulário */}
      {/* ================================================================= */}
      {isAdminOrDirector && (
        <div className="no-print flex flex-wrap items-center gap-1.5 sm:gap-2 bg-white p-1.5 sm:p-2 rounded-[20px] sm:rounded-full border border-[#E1E3E8]  w-full sm:w-fit">
          <button
            type="button"
            onClick={() => setServicoSubView('database')}
            className={`flex-1 sm:flex-initial justify-center h-10 px-3.5 sm:px-5 rounded-full text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              servicoSubView === 'database'
                ? 'bg-[#F3F5F8] text-[#1F1F1F] font-bold'
                : 'text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F3F5F8]'
            }`}
          >
            <Database className="w-4 h-4 shrink-0" />
            <span>Base de Dados ({records.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setServicoSubView('preview')}
            className={`flex-1 sm:flex-initial justify-center h-10 px-3.5 sm:px-5 rounded-full text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              servicoSubView === 'preview'
                ? 'bg-[#F3F5F8] text-[#1F1F1F] font-bold'
                : 'text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F3F5F8]'
            }`}
          >
            <FileText className="w-4 h-4 shrink-0" />
            <span>Pré-visualização</span>
          </button>

          <button
            type="button"
            onClick={() => setServicoSubView('form')}
            className={`flex-1 sm:flex-initial justify-center h-10 px-3.5 sm:px-5 rounded-full text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              servicoSubView === 'form'
                ? 'bg-[#F3F5F8] text-[#1F1F1F] font-bold'
                : 'text-[#5F6368] hover:text-[#1F1F1F] hover:bg-[#F3F5F8]'
            }`}
          >
            <Edit className="w-4 h-4 shrink-0" />
            <span>Formulário</span>
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* OPÇÃO 1: BASE DE DADOS DA DECLARAÇÃO DE SERVIÇO                   */}
      {/* ================================================================= */}
      {servicoSubView === 'database' && (
        <section
          id="servico-admin-list"
          className="no-print bg-white rounded-[28px] p-4 sm:p-6 border border-[#E1E3E8]  space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-[#F3F5F8] flex items-center justify-center text-[#1F1F1F]">
                <Database className="w-4 h-4" />
              </div>
              <h2 className="text-sm sm:text-base font-bold text-[#1F1F1F]">
                Registos ({records.length})
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-[#5F6368] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Pesquisar nome, B.I. ou agente..."
                  aria-label="Pesquisar registos"
                  className="w-full min-h-[48px] h-12 pl-10 pr-3.5 rounded-full border border-[#C4C7C5] bg-[#FFFFFF] text-[16px] text-[#1F1F1F] placeholder:text-[#5F6368] outline-none focus:bg-[#FFFFFF] focus:border-2 focus:border-[#E05A4F] focus:ring-2 focus:ring-[#1F1F1F]/10"
                />
              </div>

              {records.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="min-h-[48px] h-12 px-3.5 rounded-full bg-[#F3F5F8] hover:bg-[#E1E3E8] text-xs font-semibold text-[#1F1F1F] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Exportar CSV</span>
                </button>
              )}
            </div>
          </div>

          {bankChips.length > 1 && (
            <div className="md:hidden">
              <MobileFilterChips
                chips={bankChips}
                activeId={bancoFilter}
                onChange={setBancoFilter}
              />
            </div>
          )}

          {/* Mobile Compact Cards (< 768px) */}
          <div className="md:hidden space-y-3">
            {safeArray(filteredRecords).length === 0 ? (
              <div className="p-6 text-center text-sm text-[#5F6368] bg-[#F8F9FA] rounded-[16px] border border-[#E1E3E8]">
                Nenhum registo encontrado na Base de Dados de Declaração de Serviço.
              </div>
            ) : (
              safeArray(filteredRecords).map((r) => (
                <div
                  key={r.id}
                  className={`rounded-[16px] bg-[#FFFFFF] border p-4 space-y-3 ${
                    formData.id === r.id || submittedRecord?.id === r.id
                      ? 'border-[#E05A4F] ring-1 ring-[#E05A4F]/20'
                      : 'border-[#E1E3E8]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-[16px] font-semibold text-[#1F1F1F] leading-snug break-words">
                        {r.nome}
                      </h3>
                      <p className="text-xs text-[#5F6368] font-mono mt-0.5">
                        Ref. {r.ref} · Agente {r.agente}
                      </p>
                    </div>
                    <span className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#F3F4F6] text-[#1F1F1F]">
                      {r.bancoNome}
                    </span>
                  </div>

                  <div className="space-y-1 text-xs text-[#1F1F1F]">
                    <p className="font-mono">
                      Conta {r.conta || '—'} · B.I. {r.bi || '—'}
                    </p>
                    <p className="font-semibold text-[#1F1F1F] tabular-nums">
                      Salário: {typeof r.salarioKz === 'number' ? fmtKz(r.salarioKz) : r.salario} Kz
                    </p>
                    <p className="line-clamp-1 text-[#5F6368]">{r.escola}</p>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E1E3E8]">
                    <button
                      type="button"
                      onClick={() => {
                        handleEditRecord(r);
                        setServicoSubView('preview');
                      }}
                      className="min-h-[44px] px-3 rounded-[12px] bg-[#F3F4F6] text-[#1F1F1F] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-4 h-4" />
                      <span>Ver Documento</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSubmittedRecord(r);
                        setTimeout(() => {
                          downloadDeclaracaoServicoPdf(r);
                        }, 60);
                      }}
                      className="min-h-[44px] px-3 rounded-[12px] bg-[#E05A4F] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <FileDown className="w-4 h-4" />
                      <span>PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleEditRecord(r)}
                      className="min-h-[44px] px-3 rounded-[12px] border border-[#E1E3E8] bg-white text-[#1F1F1F] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Edit className="w-4 h-4" />
                      <span>Editar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecordToDelete(r)}
                      className="min-h-[44px] px-3 rounded-[12px] border border-[#E05A4F]/30 bg-[#E05A4F]/5 text-[#E05A4F] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Eliminar</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="hidden md:block overflow-x-auto max-h-[460px] overflow-y-auto rounded-[20px] ring-1 ring-[#1F1F1F]/[0.05]">
            <table className="w-full border-collapse text-xs min-w-[780px]">
              <thead className="sticky top-0 z-10 bg-[#F3F5F8]">
                <tr>
                  <th className="text-left px-3.5 py-2.5 border-b border-[#E1E3E8] font-semibold text-[#5F6368]">
                    Ref.
                  </th>
                  <th className="text-left px-3.5 py-2.5 border-b border-[#E1E3E8] font-semibold text-[#5F6368]">
                    Nome Completo
                  </th>
                  <th className="text-left px-3.5 py-2.5 border-b border-[#E1E3E8] font-semibold text-[#5F6368]">
                    B.I.
                  </th>
                  <th className="text-left px-3.5 py-2.5 border-b border-[#E1E3E8] font-semibold text-[#5F6368]">
                    N.º Agente
                  </th>
                  <th className="text-left px-3.5 py-2.5 border-b border-[#E1E3E8] font-semibold text-[#5F6368]">
                    Banco & Conta
                  </th>
                  <th className="text-right px-3.5 py-2.5 border-b border-[#E1E3E8] font-semibold text-[#5F6368]">
                    Salário (Kz)
                  </th>
                  <th className="text-right px-3.5 py-2.5 border-b border-[#E1E3E8] font-semibold text-[#5F6368]">
                    Acções
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E1E3E8]">
                {filteredRecords.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-[#5F6368]">
                      Nenhum registo encontrado na Base de Dados de Declaração de Serviço.
                    </td>
                  </tr>
                ) : (
                  filteredRecords.map((r) => (
                    <tr
                      key={r.id}
                      className={`hover:bg-[#F3F5F8] transition-colors ${
                        formData.id === r.id || submittedRecord?.id === r.id ? 'bg-[#F3F5F8]/70' : ''
                      }`}
                    >
                      <td className="px-3.5 py-2.5 font-mono text-xs whitespace-nowrap font-semibold text-[#1F1F1F]">
                        {r.ref}
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap font-bold text-[#1F1F1F]">
                        {r.nome}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-xs whitespace-nowrap text-[#1F1F1F]">
                        {r.bi}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-xs whitespace-nowrap text-[#1F1F1F]">
                        {r.agente}
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap text-[#1F1F1F]">
                        <span className="font-medium">{r.bancoNome}</span>,{' '}
                        <span className="font-mono text-[11px] text-[#5F6368]">{r.conta}</span>
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-xs whitespace-nowrap text-right font-semibold text-[#1F1F1F] tabular-nums">
                        {typeof r.salarioKz === 'number' ? fmtKz(r.salarioKz) : r.salario}
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              handleEditRecord(r);
                              setServicoSubView('preview');
                            }}
                            className="px-2.5 py-1 rounded-full bg-[#F3F5F8] text-[#1F1F1F] text-[11px] font-semibold hover:bg-[#E1E3E8] transition-colors cursor-pointer inline-flex items-center gap-1"
                            title="Ver pré-visualização da declaração"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Ver Documento</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSubmittedRecord(r);
                              setTimeout(() => {
                                downloadDeclaracaoServicoPdf(r);
                              }, 60);
                            }}
                            className="px-2.5 py-1 rounded-full bg-[#E05A4F] text-white text-[11px] font-semibold hover:brightness-95 cursor-pointer inline-flex items-center gap-1"
                            title="Transferir PDF (1 Página A4)"
                          >
                            <FileDown className="w-3 h-3" />
                            <span>PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEditRecord(r)}
                            className="p-1.5 rounded-full bg-[#F3F5F8] text-[#1F1F1F] hover:bg-[#E1E3E8] transition-colors cursor-pointer"
                            title="Editar no formulário"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRecordToDelete(r)}
                            className="p-1.5 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] hover:bg-[#E05A4F]/20 transition-colors cursor-pointer"
                            title="Eliminar registo"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* OPÇÃO 2: PRÉ-VISUALIZAÇÃO DO DOCUMENTO SENDO PREENCHIDO (A4)      */}
      {/* ================================================================= */}
      <section
        id="servico-live-preview-panel"
        aria-live="polite"
        className={`${
          servicoSubView === 'preview' ? 'block' : 'hidden print:block'
        } bg-white rounded-[28px] p-5 sm:p-6 border border-[#E1E3E8]  space-y-4 print:border-0 print:ring-0 print:p-0 print:shadow-none`}
      >
        <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E1E3E8]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-[#F3F5F8] flex items-center justify-center text-[#1F1F1F]">
              <FileText className="w-4 h-4" />
            </div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-[#1F1F1F]">
                Pré-visualização A4
              </h2>
              <span className="text-xs font-bold text-[#E05A4F]">— {livePreviewRecord.nome}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center bg-[#F3F5F8] p-1 rounded-full">
              <button
                type="button"
                onClick={() => handleFieldChange('tratamento', 'Senhor')}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  livePreviewRecord.tratamento !== 'Senhora'
                    ? 'bg-white text-[#1F1F1F] shadow-[var(--shadow-soft-pill)]'
                    : 'text-[#5F6368] hover:text-[#1F1F1F]'
                }`}
              >
                Senhor
              </button>
              <button
                type="button"
                onClick={() => handleFieldChange('tratamento', 'Senhora')}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  livePreviewRecord.tratamento === 'Senhora'
                    ? 'bg-white text-[#1F1F1F] shadow-[var(--shadow-soft-pill)]'
                    : 'text-[#5F6368] hover:text-[#1F1F1F]'
                }`}
              >
                Senhora
              </button>
            </div>

            <button
              type="button"
              onClick={() => downloadDeclaracaoServicoPdf(livePreviewRecord)}
              className="hidden md:inline-flex h-9 px-3.5 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-xs font-semibold items-center gap-1.5  cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Transferir PDF</span>
            </button>

            <button
              type="button"
              onClick={() => printSinglePageA4Clean('declaracao-servico-a4-sheet')}
              className="hidden md:inline-flex h-9 px-3.5 rounded-full bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] text-xs font-semibold items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir A4</span>
            </button>
          </div>
        </div>

        <div className="flex justify-start sm:justify-center overflow-x-auto w-full bg-[#F3F5F8] p-2.5 sm:p-6 rounded-[20px] border border-[#E1E3E8] print:overflow-visible print:bg-white print:block print:m-0 print:p-0 print:border-0 print:ring-0">
          <div
            id="declaracao-servico-a4-sheet"
            className="bg-white w-full min-w-[640px] md:min-w-0 print:min-w-0 max-w-[210mm] min-h-[297mm] p-6 sm:p-10 md:px-[20mm] md:py-[18mm] border border-slate-200/90 print:border-0 shadow-xs print:shadow-none text-black mx-auto flex flex-col justify-between"
            style={{ fontFamily: "'Times New Roman', Times, Georgia, serif" }}
          >
            <div style={{ lineHeight: 1.65 }}>
              <div className="a4-header-block" style={{ marginBottom: '26pt' }}>
                <div className="flex justify-center" style={{ marginBottom: '14pt' }}>
                  <img
                    src={emblemAngolaImg}
                    alt="Insígnia da República de Angola"
                    className="a4-emblem-img"
                    style={{ margin: '0 auto' }}
                  />
                </div>
                <p className="a4-republic-title" style={{ marginBottom: '6pt', lineHeight: 1.35 }}>
                  REPÚBLICA DE ANGOLA
                </p>
                {livePreviewRecord.provEmissao && (
                  <p className="a4-inst-line" style={{ margin: '3.5pt 0', lineHeight: 1.35 }}>
                    GOVERNO PROVINCIAL DE {livePreviewRecord.provEmissao.toUpperCase()}
                  </p>
                )}
                {livePreviewRecord.municipioAdm && (
                  <p className="a4-inst-line" style={{ margin: '3.5pt 0', lineHeight: 1.35 }}>
                    ADMINISTRAÇÃO MUNICIPAL DE {livePreviewRecord.municipioAdm.toUpperCase()}
                  </p>
                )}
                {livePreviewRecord.direccao && (
                  <p className="a4-inst-line" style={{ margin: '3.5pt 0', lineHeight: 1.35 }}>
                    {livePreviewRecord.direccao.toUpperCase()}
                  </p>
                )}
              </div>

              <div
                className="a4-title-wrap"
                style={{ paddingTop: '14pt', paddingBottom: '12pt', marginBottom: '20pt' }}
              >
                <h1>DECLARAÇÃO DE SERVIÇO</h1>
              </div>

              {(() => {
                const f = livePreviewRecord.tratamento === 'Senhora';
                const fil = `${f ? 'filha' : 'filho'} de ${
                  livePreviewRecord.pai && livePreviewRecord.pai.trim()
                    ? `${livePreviewRecord.pai.trim()} e de ${livePreviewRecord.mae}`
                    : livePreviewRecord.mae
                }`;
                const local = [livePreviewRecord.direccao, livePreviewRecord.localEmissao]
                  .filter(Boolean)
                  .join(', ');

                return (
                  <>
                    <div
                      className="a4-body-copy"
                      style={{ marginTop: '18pt', lineHeight: 1.75 }}
                    >
                      <p style={{ lineHeight: 1.75, marginBottom: '18pt' }}>
                        Para os devidos efeitos achados convenientes, declara-se que{' '}
                        {f ? 'a senhora ' : 'o senhor '}
                        <strong className="a4-cadastrado-nome" style={{ color: '#c00000' }}>{livePreviewRecord.nome}</strong>, {fil}, natural de{' '}
                        {livePreviewRecord.naturalidade}, Província de {livePreviewRecord.provNat},{' '}
                        {f ? 'nascida' : 'nascido'} aos{' '}
                        {fmtDateDeclaracaoServico(livePreviewRecord.nascimento)},{' '}
                        {f ? 'portadora' : 'portador'} do BI nº{' '}
                        <strong>{livePreviewRecord.bi}</strong>, emitido aos{' '}
                        {fmtDateDeclaracaoServico(livePreviewRecord.biData)},{' '}
                        {livePreviewRecord.profissao} do {livePreviewRecord.grau},{' '}
                        {f ? 'colocada' : 'colocado'} no Município de{' '}
                        {livePreviewRecord.municipio}, local de trabalho:{' '}
                        <strong>{livePreviewRecord.escola}</strong>, com a categoria de{' '}
                        {livePreviewRecord.categoria}, Agente nº{' '}
                        <strong>{livePreviewRecord.agente}</strong>, é cliente do{' '}
                        <strong>{livePreviewRecord.bancoNome}</strong>, titular da conta bancária
                        nº <strong>{livePreviewRecord.conta}</strong>, auferindo o salário líquido
                        de{' '}
                        <strong>
                          {fmtKz(livePreviewRecord.salarioKz)} Kz ({livePreviewRecord.extenso})
                        </strong>
                        .
                      </p>

                      <p style={{ lineHeight: 1.75, marginBottom: '18pt' }}>
                        <strong>Observação:</strong> A presente declaração destina-se{' '}
                        {livePreviewRecord.finalidade.replace(/\.$/, '')}.
                      </p>

                      <p style={{ lineHeight: 1.75, marginBottom: '18pt' }}>
                        Por ser verdade e me ter sido pedido, mandei passar a presente
                        declaração, que vai por mim assinada e autenticada com carimbo a óleo em
                        uso nesta Direcção.
                      </p>
                    </div>

                    <div className="a4-footer-block" style={{ marginTop: '38pt', paddingTop: '8pt' }}>
                      {(local || livePreviewRecord.dataEmissao) && (
                        <div
                          className="a4-date-line"
                          style={{ textAlign: 'center', marginBottom: '34pt' }}
                        >
                          <span>
                            {local ? `${local} ` : ''}
                            {livePreviewRecord.dataEmissao
                              ? `aos ${fmtDateDeclaracaoServico(livePreviewRecord.dataEmissao)}.`
                              : ''}
                          </span>
                        </div>
                      )}

                      <div className="flex flex-col items-center justify-center">
                        <div className="a4-sig-container">
                          <p className="a4-sig-role" style={{ marginBottom: '34pt' }}>
                            O Director Municipal
                          </p>
                          <div className="a4-sig-line"></div>
                          {livePreviewRecord.director && (
                            <p className="a4-sig-name" style={{ marginTop: '6pt' }}>
                              {livePreviewRecord.director.replace(/Belizio/g, 'Belízio')}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </div>

        <div className="md:hidden no-print sticky bottom-3 z-20 pt-1">
          <div className="bg-white/95 backdrop-blur-xs rounded-[18px] p-2 border border-[#E1E3E8]">
            <NativeActionButtons direction="row">
              <NativeActionButton
                variant="primary"
                fullWidth
                icon={<FileDown className="w-4 h-4" />}
                onClick={() => downloadDeclaracaoServicoPdf(livePreviewRecord)}
              >
                Transferir PDF
              </NativeActionButton>
              <NativeActionButton
                variant="outlined"
                fullWidth
                icon={<Printer className="w-4 h-4" />}
                onClick={() => printSinglePageA4Clean('declaracao-servico-a4-sheet')}
              >
                Imprimir A4
              </NativeActionButton>
            </NativeActionButtons>
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* OPÇÃO 3: FORMULÁRIO NO ESTILO DO EXEMPLAR                         */}
      {/* ================================================================= */}
      {servicoSubView === 'form' && (
        <div className="no-print bg-white rounded-[28px] p-4 sm:p-6 md:p-8 border border-[#E1E3E8]  space-y-6 sm:space-y-7">
        {/* Duplicate Alert */}
        {duplicateWarning && duplicateWarning.duplicateRecord && (
          <div
            role="alert"
            className="bg-[#F3F5F8] ring-1 ring-[#E05A4F]/25 rounded-[20px] p-4 flex items-start gap-3 text-[#1F1F1F]"
          >
            <AlertTriangle className="w-5 h-5 text-[#E05A4F] shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm space-y-1 flex-1">
              <p className="font-bold">
                Registo já existente na Declaração de Serviço ({duplicateWarning.duplicateRecord.ref})
              </p>
              <p className="text-[#1F1F1F]">
                Já consta <strong className="text-[#1F1F1F]">{duplicateWarning.duplicateRecord.nome}</strong> com o mesmo{' '}
                {duplicateWarning.reason === 'bi' ? 'número de B.I.' : 'número de Agente'}.
              </p>
              <div className="pt-1 flex gap-2">
                <button
                  type="button"
                  onClick={() => handleEditRecord(duplicateWarning.duplicateRecord!)}
                  className="px-3.5 py-1.5 bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] rounded-full text-xs font-semibold transition-colors cursor-pointer"
                >
                  Carregar Registo Existente
                </button>
              </div>
            </div>
          </div>
        )}

        {formData.id && (
          <div className="flex items-center justify-end gap-4">
            <span className="px-3 py-1 rounded-full bg-[#F3F5F8] text-xs font-semibold text-[#1F1F1F]">
              A editar registo {formData.ref}
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-7">
          {/* SECÇÃO 1: Identificação do funcionário */}
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              <h3 className="text-[13px] font-bold text-[#1F1F1F] whitespace-nowrap">
                Identificação pessoal e filiação
              </h3>
              <div className="h-px bg-[#E1E3E8] flex-1" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
              <div>
                <label htmlFor="f-servico-nome" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Nome completo
                </label>
                <input
                  id="f-servico-nome"
                  type="text"
                  value={formData.nome}
                  onChange={(e) => handleFieldChange('nome', e.target.value)}
                  onBlur={() => handleFieldBlur('nome')}
                  placeholder="Ex.: Maria Teresa Domingos"
                  className={pillInputClass(Boolean(errors.nome))}
                />
                {errors.nome && <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.nome}</p>}
              </div>

              <div>
                <label htmlFor="f-servico-tratamento" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Tratamento oficial
                </label>
                <select
                  id="f-servico-tratamento"
                  value={formData.tratamento}
                  onChange={(e) => handleFieldChange('tratamento', e.target.value)}
                  onBlur={() => handleFieldBlur('tratamento')}
                  className={pillInputClass(Boolean(errors.tratamento))}
                >
                  <option value="">Escolha</option>
                  <option value="Senhor">Senhor (Masculino)</option>
                  <option value="Senhora">Senhora (Feminino)</option>
                </select>
                {errors.tratamento && (
                  <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.tratamento}</p>
                )}
              </div>

              <div>
                <label htmlFor="f-servico-pai" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Nome do pai
                </label>
                <input
                  id="f-servico-pai"
                  type="text"
                  value={formData.pai}
                  onChange={(e) => handleFieldChange('pai', e.target.value)}
                  placeholder="Ex.: Domingos Manuel"
                  className={pillInputClass(false)}
                />
              </div>

              <div>
                <label htmlFor="f-servico-mae" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Nome da mãe
                </label>
                <input
                  id="f-servico-mae"
                  type="text"
                  value={formData.mae}
                  onChange={(e) => handleFieldChange('mae', e.target.value)}
                  onBlur={() => handleFieldBlur('mae')}
                  placeholder="Ex.: Ana Paula Gomes"
                  className={pillInputClass(Boolean(errors.mae))}
                />
                {errors.mae && <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.mae}</p>}
              </div>

              <div>
                <label htmlFor="f-servico-nascimento" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Data de nascimento
                </label>
                <SigreDatePicker
                  id="f-servico-nascimento"
                  value={formData.nascimento}
                  onChange={(val) => handleFieldChange('nascimento', val)}
                  aria-label="Data de nascimento"
                />
                {errors.nascimento && (
                  <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.nascimento}</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="f-servico-naturalidade" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                    Natural de (município)
                  </label>
                  <input
                    id="f-servico-naturalidade"
                    type="text"
                    value={formData.naturalidade}
                    onChange={(e) => handleFieldChange('naturalidade', e.target.value)}
                    onBlur={() => handleFieldBlur('naturalidade')}
                    placeholder="Ex.: Cacuso"
                    className={pillInputClass(Boolean(errors.naturalidade))}
                  />
                  {errors.naturalidade && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.naturalidade}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="f-servico-provNat" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                    Província
                  </label>
                  <SigreLocationSelect
                    id="f-servico-provNat"
                    kind="provincia"
                    value={formData.provNat}
                    invalid={Boolean(errors.provNat)}
                    onChange={(val) => handleFieldChange('provNat', normalizeProvinceName(val))}
                    onBlur={() => handleFieldBlur('provNat')}
                    aria-label="Província de naturalidade"
                  />
                  {errors.provNat && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.provNat}</p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* SECÇÃO 2: Bilhete de Identidade e Enquadramento */}
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              <h3 className="text-[13px] font-bold text-[#1F1F1F] whitespace-nowrap">
                Bilhete de Identidade e situação profissional
              </h3>
              <div className="h-px bg-[#E1E3E8] flex-1" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
              <div>
                <label htmlFor="f-servico-bi" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Número do Bilhete de Identidade (B.I.)
                </label>
                <input
                  id="f-servico-bi"
                  type="text"
                  maxLength={14}
                  value={formData.bi}
                  onChange={(e) => handleFieldChange('bi', e.target.value)}
                  onBlur={() => handleFieldBlur('bi')}
                  placeholder="Ex.: 005417082ME010"
                  className={`${pillInputClass(Boolean(errors.bi))} font-mono uppercase`}
                />
                {errors.bi && <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.bi}</p>}
              </div>

              <div>
                <label htmlFor="f-servico-biData" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Data de emissão do B.I.
                </label>
                <SigreDatePicker
                  id="f-servico-biData"
                  value={formData.biData}
                  onChange={(val) => handleFieldChange('biData', val)}
                  aria-label="Data de emissão do B.I."
                />
                {errors.biData && <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.biData}</p>}
              </div>

              <div>
                <label htmlFor="f-servico-profissao" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Profissão / Carreira docente
                </label>
                <input
                  id="f-servico-profissao"
                  type="text"
                  list="f-servico-profissao-list"
                  value={formData.profissao}
                  onChange={(e) => handleFieldChange('profissao', e.target.value)}
                  onBlur={() => handleFieldBlur('profissao')}
                  placeholder="Escolha da lista ou escreva a profissão..."
                  className={pillInputClass(Boolean(errors.profissao))}
                />
                <datalist id="f-servico-profissao-list">
                  <option value="Professor do Ensino Primário" />
                  <option value="Professor do Ensino Secundário" />
                  <option value="Professor do Ensino Primário e Secundário" />
                  <option value="Director Escolar" />
                  <option value="Subdirector Pedagógico" />
                  <option value="Subdirector Administrativo" />
                  <option value="Secretário Escolar" />
                  <option value="Técnico Administrativo" />
                  <option value="Auxiliar de Limpeza" />
                  <option value="Vigilante Escolar" />
                </datalist>
                <div className="flex flex-wrap gap-1.5 pt-2">
                  {[
                    'Professor do Ensino Primário',
                    'Professor do Ensino Secundário',
                    'Professor do Ensino Primário e Secundário',
                  ].map((opcao) => (
                    <button
                      key={opcao}
                      type="button"
                      onClick={() => handleFieldChange('profissao', opcao)}
                      className={`text-[11px] font-medium rounded-full px-3 py-1 transition-colors cursor-pointer ${
                        formData.profissao === opcao
                          ? 'bg-white text-[#1F1F1F] shadow-[var(--shadow-soft-pill)] ring-1 ring-[#1F1F1F]/[0.08]'
                          : 'bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F]'
                      }`}
                    >
                      {opcao}
                    </button>
                  ))}
                </div>
                {errors.profissao && (
                  <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.profissao}</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="f-servico-grau" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                    Grau
                  </label>
                  <input
                    id="f-servico-grau"
                    type="text"
                    value={formData.grau}
                    onChange={(e) => handleFieldChange('grau', e.target.value)}
                    onBlur={() => handleFieldBlur('grau')}
                    placeholder="Ex.: 12.º Grau"
                    className={pillInputClass(Boolean(errors.grau))}
                  />
                  {errors.grau && <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.grau}</p>}
                </div>

                <div>
                  <label htmlFor="f-servico-categoria" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                    Categoria
                  </label>
                  <input
                    id="f-servico-categoria"
                    type="text"
                    value={formData.categoria}
                    onChange={(e) => handleFieldChange('categoria', e.target.value)}
                    onBlur={() => handleFieldBlur('categoria')}
                    placeholder="Ex.: P.E.P.E.S do 12.º"
                    className={pillInputClass(Boolean(errors.categoria))}
                  />
                  {errors.categoria && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.categoria}</p>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="f-servico-agente" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Número de Agente
                </label>
                <input
                  id="f-servico-agente"
                  type="text"
                  inputMode="numeric"
                  value={formData.agente}
                  onChange={(e) => handleFieldChange('agente', e.target.value)}
                  onBlur={() => handleFieldBlur('agente')}
                  placeholder="Ex.: 54170829"
                  className={`${pillInputClass(Boolean(errors.agente))} font-mono`}
                />
                {errors.agente && <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.agente}</p>}
              </div>

              <div>
                <label htmlFor="f-servico-municipio" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Município de colocação
                </label>
                <input
                  id="f-servico-municipio"
                  type="text"
                  value={formData.municipio}
                  onChange={(e) => handleFieldChange('municipio', e.target.value)}
                  onBlur={() => handleFieldBlur('municipio')}
                  placeholder="Ex.: Quêssua"
                  className={pillInputClass(Boolean(errors.municipio))}
                />
                {errors.municipio && (
                  <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.municipio}</p>
                )}
              </div>

              <div className="md:col-span-2">
                <label htmlFor="f-servico-escola" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Escola ou local de trabalho
                </label>
                <input
                  id="f-servico-escola"
                  type="text"
                  list="f-servico-escola-list"
                  value={formData.escola}
                  onChange={(e) => handleFieldChange('escola', e.target.value)}
                  onBlur={() => handleFieldBlur('escola')}
                  placeholder="Seleccione uma escola da lista ou escreva o nome da escola..."
                  className={pillInputClass(Boolean(errors.escola))}
                />
                <datalist id="f-servico-escola-list">
                  <option value="Complexo Escolar Católico n.º 269 MJE – Lar Nazaré – Quêssua" />
                  <option value="Complexo Escolar Católico n.º 274 MJE – Nossa Senhora de Guadalupe – Quêssua" />
                  <option value="Complexo Escolar Católico n.º 282 MJE – Kudyelela – Quêssua" />
                  <option value="Complexo Escolar Católico n.º 290 MJE – Paz e Amor – Quêssua" />
                  <option value="Complexo Escolar Católico n.º 293 MJE – São Francisco de Assis – Quêssua" />
                  <option value="Complexo Escolar Metodista n.º 294 MJE – Missão do Quêssua – Quêssua" />
                  <option value="Complexo Escolar Metodista Sião n.º 288 MJE – Episcopal Africana – Quêssua" />
                  <option value="Complexo Escolar Metodista Sião n.º 289 MJE – Monte Sinai – Quêssua" />
                  <option value="Complexo Escolar Missionário n.º 263 MJE – Bom Deus – Quêssua" />
                  <option value="Complexo Escolar n.º 285 MJE – Cambondo – Quêssua" />
                  <option value="Complexo Escolar n.º 291 MJE – Quissol – Quêssua" />
                  <option value="Complexo Escolar n.º 292 MJE – Samora Machel – Quêssua" />
                  <option value="Escola Primária Metodista n.º 209 MJE – São Paulo – Quêssua" />
                  <option value="Escola Primária Metodista Sião n.º 207 MJE – Rei Salomão – Quêssua" />
                  <option value="Escola Primária Católica n.º 202 MJE – Edith Al MJEida De Sousa - Quêssua" />
                  <option value="Escola Primária Católica n.º 208 MJE – Santa Teresinha – Quêssua" />
                  <option value="Escola Primária Católica n.º 210 MJE – Vila Matilde – Quêssua" />
                  <option value="Escola Primária IEPA n.º 163 MJE – Rev. Ferreira Francisco – Quêssua" />
                  <option value="Escola Primária n.º 115 MJE – Cabuabuata – Quêssua" />
                  <option value="Escola Primária n.º 199 MJE – Campo da Vitória – Quêssua" />
                  <option value="Escola Primária n.º 200 MJE – Comandante Gika – Quêssua" />
                  <option value="Escola Primária n.º 201 MJE – Dr. António Agostinho Neto – Quêssua" />
                  <option value="Escola Primária n.º 203 MJE – Luzia Inglês Van – Quêssua" />
                  <option value="Escola Primária n.º 204 MJE – Major Kanhangulo – Quêssua" />
                  <option value="Escola Primária n.º 205 MJE – Quizanga – Quêssua" />
                  <option value="Escola Primária n.º 206 MJE – Quizanga da Barraca – Quêssua" />
                  <option value="Escola Primária n.º 125 – Cazeta – Quêssua" />
                  <option value="Complexo Escolar Católico n.º 166 MJE São Pedro Quêssua" />
                </datalist>
                <div className="mt-2">
                  <select
                    aria-label="Seleccionar escola da lista de opções"
                    value={
                      [
                        'Complexo Escolar Católico n.º 269 MJE – Lar Nazaré – Quêssua',
                        'Complexo Escolar Católico n.º 274 MJE – Nossa Senhora de Guadalupe – Quêssua',
                        'Complexo Escolar Católico n.º 282 MJE – Kudyelela – Quêssua',
                        'Complexo Escolar Católico n.º 290 MJE – Paz e Amor – Quêssua',
                        'Complexo Escolar Católico n.º 293 MJE – São Francisco de Assis – Quêssua',
                        'Complexo Escolar Metodista n.º 294 MJE – Missão do Quêssua – Quêssua',
                        'Complexo Escolar Metodista Sião n.º 288 MJE – Episcopal Africana – Quêssua',
                        'Complexo Escolar Metodista Sião n.º 289 MJE – Monte Sinai – Quêssua',
                        'Complexo Escolar Missionário n.º 263 MJE – Bom Deus – Quêssua',
                        'Complexo Escolar n.º 285 MJE – Cambondo – Quêssua',
                        'Complexo Escolar n.º 291 MJE – Quissol – Quêssua',
                        'Complexo Escolar n.º 292 MJE – Samora Machel – Quêssua',
                        'Escola Primária Metodista n.º 209 MJE – São Paulo – Quêssua',
                        'Escola Primária Metodista Sião n.º 207 MJE – Rei Salomão – Quêssua',
                        'Escola Primária Católica n.º 202 MJE – Edith Al MJEida De Sousa - Quêssua',
                        'Escola Primária Católica n.º 208 MJE – Santa Teresinha – Quêssua',
                        'Escola Primária Católica n.º 210 MJE – Vila Matilde – Quêssua',
                        'Escola Primária IEPA n.º 163 MJE – Rev. Ferreira Francisco – Quêssua',
                        'Escola Primária n.º 115 MJE – Cabuabuata – Quêssua',
                        'Escola Primária n.º 199 MJE – Campo da Vitória – Quêssua',
                        'Escola Primária n.º 200 MJE – Comandante Gika – Quêssua',
                        'Escola Primária n.º 201 MJE – Dr. António Agostinho Neto – Quêssua',
                        'Escola Primária n.º 203 MJE – Luzia Inglês Van – Quêssua',
                        'Escola Primária n.º 204 MJE – Major Kanhangulo – Quêssua',
                        'Escola Primária n.º 205 MJE – Quizanga – Quêssua',
                        'Escola Primária n.º 206 MJE – Quizanga da Barraca – Quêssua',
                        'Escola Primária n.º 125 – Cazeta – Quêssua',
                        'Complexo Escolar Católico n.º 166 MJE São Pedro Quêssua',
                      ].includes(formData.escola)
                        ? formData.escola
                        : ''
                    }
                    onChange={(e) => {
                      if (e.target.value) {
                        handleFieldChange('escola', e.target.value);
                      }
                    }}
                    className="w-full min-h-[50px] md:min-h-0 rounded-[12px] md:rounded-[14px] border border-[#C4C7C5] bg-[#FFFFFF] px-3.5 py-2.5 text-[16px] font-medium text-[#1F1F1F] ring-1 ring-[#1F1F1F]/[0.05] hover:bg-[#F3F5F8] focus:border-2 focus:border-[#E05A4F] focus:bg-white focus:outline-none transition-colors"
                  >
                    <option value="">— Ou escolha rapidamente uma das 28 escolas da lista oficial —</option>
                    <option value="Complexo Escolar Católico n.º 269 MJE – Lar Nazaré – Quêssua">Complexo Escolar Católico n.º 269 MJE – Lar Nazaré – Quêssua</option>
                    <option value="Complexo Escolar Católico n.º 274 MJE – Nossa Senhora de Guadalupe – Quêssua">Complexo Escolar Católico n.º 274 MJE – Nossa Senhora de Guadalupe – Quêssua</option>
                    <option value="Complexo Escolar Católico n.º 282 MJE – Kudyelela – Quêssua">Complexo Escolar Católico n.º 282 MJE – Kudyelela – Quêssua</option>
                    <option value="Complexo Escolar Católico n.º 290 MJE – Paz e Amor – Quêssua">Complexo Escolar Católico n.º 290 MJE – Paz e Amor – Quêssua</option>
                    <option value="Complexo Escolar Católico n.º 293 MJE – São Francisco de Assis – Quêssua">Complexo Escolar Católico n.º 293 MJE – São Francisco de Assis – Quêssua</option>
                    <option value="Complexo Escolar Metodista n.º 294 MJE – Missão do Quêssua – Quêssua">Complexo Escolar Metodista n.º 294 MJE – Missão do Quêssua – Quêssua</option>
                    <option value="Complexo Escolar Metodista Sião n.º 288 MJE – Episcopal Africana – Quêssua">Complexo Escolar Metodista Sião n.º 288 MJE – Episcopal Africana – Quêssua</option>
                    <option value="Complexo Escolar Metodista Sião n.º 289 MJE – Monte Sinai – Quêssua">Complexo Escolar Metodista Sião n.º 289 MJE – Monte Sinai – Quêssua</option>
                    <option value="Complexo Escolar Missionário n.º 263 MJE – Bom Deus – Quêssua">Complexo Escolar Missionário n.º 263 MJE – Bom Deus – Quêssua</option>
                    <option value="Complexo Escolar n.º 285 MJE – Cambondo – Quêssua">Complexo Escolar n.º 285 MJE – Cambondo – Quêssua</option>
                    <option value="Complexo Escolar n.º 291 MJE – Quissol – Quêssua">Complexo Escolar n.º 291 MJE – Quissol – Quêssua</option>
                    <option value="Complexo Escolar n.º 292 MJE – Samora Machel – Quêssua">Complexo Escolar n.º 292 MJE – Samora Machel – Quêssua</option>
                    <option value="Escola Primária Metodista n.º 209 MJE – São Paulo – Quêssua">Escola Primária Metodista n.º 209 MJE – São Paulo – Quêssua</option>
                    <option value="Escola Primária Metodista Sião n.º 207 MJE – Rei Salomão – Quêssua">Escola Primária Metodista Sião n.º 207 MJE – Rei Salomão – Quêssua</option>
                    <option value="Escola Primária Católica n.º 202 MJE – Edith Al MJEida De Sousa - Quêssua">Escola Primária Católica n.º 202 MJE – Edith Al MJEida De Sousa - Quêssua</option>
                    <option value="Escola Primária Católica n.º 208 MJE – Santa Teresinha – Quêssua">Escola Primária Católica n.º 208 MJE – Santa Teresinha – Quêssua</option>
                    <option value="Escola Primária Católica n.º 210 MJE – Vila Matilde – Quêssua">Escola Primária Católica n.º 210 MJE – Vila Matilde – Quêssua</option>
                    <option value="Escola Primária IEPA n.º 163 MJE – Rev. Ferreira Francisco – Quêssua">Escola Primária IEPA n.º 163 MJE – Rev. Ferreira Francisco – Quêssua</option>
                    <option value="Escola Primária n.º 115 MJE – Cabuabuata – Quêssua">Escola Primária n.º 115 MJE – Cabuabuata – Quêssua</option>
                    <option value="Escola Primária n.º 199 MJE – Campo da Vitória – Quêssua">Escola Primária n.º 199 MJE – Campo da Vitória – Quêssua</option>
                    <option value="Escola Primária n.º 200 MJE – Comandante Gika – Quêssua">Escola Primária n.º 200 MJE – Comandante Gika – Quêssua</option>
                    <option value="Escola Primária n.º 201 MJE – Dr. António Agostinho Neto – Quêssua">Escola Primária n.º 201 MJE – Dr. António Agostinho Neto – Quêssua</option>
                    <option value="Escola Primária n.º 203 MJE – Luzia Inglês Van – Quêssua">Escola Primária n.º 203 MJE – Luzia Inglês Van – Quêssua</option>
                    <option value="Escola Primária n.º 204 MJE – Major Kanhangulo – Quêssua">Escola Primária n.º 204 MJE – Major Kanhangulo – Quêssua</option>
                    <option value="Escola Primária n.º 205 MJE – Quizanga – Quêssua">Escola Primária n.º 205 MJE – Quizanga – Quêssua</option>
                    <option value="Escola Primária n.º 206 MJE – Quizanga da Barraca – Quêssua">Escola Primária n.º 206 MJE – Quizanga da Barraca – Quêssua</option>
                    <option value="Escola Primária n.º 125 – Cazeta – Quêssua">Escola Primária n.º 125 – Cazeta – Quêssua</option>
                    <option value="Complexo Escolar Católico n.º 166 MJE São Pedro Quêssua">Complexo Escolar Católico n.º 166 MJE São Pedro Quêssua</option>
                  </select>
                </div>
                {errors.escola && <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.escola}</p>}
              </div>
            </div>
          </div>

          {/* SECÇÃO 3: Conta bancária e salário */}
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              <h3 className="text-[13px] font-bold text-[#1F1F1F] whitespace-nowrap">
                Conta bancária e salário líquido
              </h3>
              <div className="h-px bg-[#E1E3E8] flex-1" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
              <div>
                <label htmlFor="f-servico-banco" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Instituição bancária
                </label>
                <select
                  id="f-servico-banco"
                  value={formData.banco}
                  onChange={(e) => handleFieldChange('banco', e.target.value)}
                  onBlur={() => handleFieldBlur('banco')}
                  className={pillInputClass(Boolean(errors.banco))}
                >
                  <option value="">Escolha</option>
                  {ANGOLA_BANCOS_SERVICO.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
                {errors.banco && <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.banco}</p>}
              </div>

              {formData.banco === 'Outro' ? (
                <div>
                  <label htmlFor="f-servico-bancoOutro" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                    Nome do banco
                  </label>
                  <input
                    id="f-servico-bancoOutro"
                    type="text"
                    value={formData.bancoOutro}
                    onChange={(e) => handleFieldChange('bancoOutro', e.target.value)}
                    onBlur={() => handleFieldBlur('bancoOutro')}
                    placeholder="Indique o nome do banco"
                    className={pillInputClass(Boolean(errors.bancoOutro))}
                  />
                  {errors.bancoOutro && (
                    <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.bancoOutro}</p>
                  )}
                </div>
              ) : (
                <div>
                  <label htmlFor="f-servico-conta" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                    Número da conta bancária
                  </label>
                  <input
                    id="f-servico-conta"
                    type="text"
                    value={formData.conta}
                    onChange={(e) => handleFieldChange('conta', e.target.value)}
                    onBlur={() => handleFieldBlur('conta')}
                    placeholder="Ex.: 0000-X00000-000"
                    className={`${pillInputClass(Boolean(errors.conta))} font-mono`}
                  />
                  {errors.conta && <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.conta}</p>}
                </div>
              )}

              {formData.banco === 'Outro' && (
                <div>
                  <label htmlFor="f-servico-conta" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                    Número da conta bancária
                  </label>
                  <input
                    id="f-servico-conta"
                    type="text"
                    value={formData.conta}
                    onChange={(e) => handleFieldChange('conta', e.target.value)}
                    onBlur={() => handleFieldBlur('conta')}
                    placeholder="Ex.: 0000-X00000-000"
                    className={`${pillInputClass(Boolean(errors.conta))} font-mono`}
                  />
                  {errors.conta && <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.conta}</p>}
                </div>
              )}

              {/* Read-only Currency field */}
              <div>
                <label className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Moeda oficial de vencimento
                </label>
                <div className="w-full min-h-[50px] md:min-h-0 md:h-11 px-4 rounded-[12px] md:rounded-[14px] bg-[#F3F5F8] ring-1 ring-[#1F1F1F]/[0.05] text-[15px] md:text-sm text-[#1F1F1F] font-medium flex items-center truncate">
                  Kwanza (Kz){salarioExtenso ? ` — ${salarioExtenso}` : ''}
                </div>
                <p className="text-[11px] text-[#5F6368] mt-1.5">
                  O sistema usa Kz como moeda oficial e converte automaticamente o valor por extenso.
                </p>
              </div>

              <div>
                <label htmlFor="f-servico-salario" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Salário líquido mensal (Kz)
                </label>
                <input
                  id="f-servico-salario"
                  type="text"
                  inputMode="decimal"
                  value={formData.salario}
                  onChange={(e) => handleFieldChange('salario', e.target.value)}
                  onBlur={() => handleFieldBlur('salario')}
                  placeholder="Ex.: 185.400,00"
                  className={`${pillInputClass(Boolean(errors.salario))} font-mono tabular-nums`}
                />
                {errors.salario && (
                  <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.salario}</p>
                )}
              </div>
            </div>
          </div>

          {/* SECÇÃO 4: Finalidade e Entidade Emissora */}
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              <h3 className="text-[13px] font-bold text-[#1F1F1F] whitespace-nowrap">
                Finalidade e entidade emissora
              </h3>
              <div className="h-px bg-[#E1E3E8] flex-1" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
              <div className="md:col-span-2">
                <label htmlFor="f-servico-finalidade" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Finalidade da declaração (A presente declaração destina-se...)
                </label>
                <input
                  id="f-servico-finalidade"
                  type="text"
                  value={formData.finalidade}
                  onChange={(e) => handleFieldChange('finalidade', e.target.value)}
                  onBlur={() => handleFieldBlur('finalidade')}
                  placeholder="Ex.: à regularização da conta bancária"
                  className={pillInputClass(Boolean(errors.finalidade))}
                />
                <div className="flex flex-wrap gap-2 pt-2">
                  {[
                    { label: 'Regularização da conta', fill: 'à regularização da conta bancária' },
                    { label: 'Abertura de conta', fill: 'à abertura de conta bancária' },
                    { label: 'Pedido de crédito', fill: 'ao pedido de crédito bancário' },
                  ].map((chip) => (
                    <button
                      key={chip.fill}
                      type="button"
                      onClick={() => handleSelectChip(chip.fill)}
                      className="text-xs bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] font-medium rounded-full px-3.5 py-1.5 transition-colors cursor-pointer"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
                {errors.finalidade && (
                  <p className="text-xs text-[#E05A4F] mt-1 font-medium">{errors.finalidade}</p>
                )}
              </div>

              <div>
                <label htmlFor="f-servico-direccao" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Direcção emissora
                </label>
                <input
                  id="f-servico-direccao"
                  type="text"
                  value={formData.direccao}
                  onChange={(e) => handleFieldChange('direccao', e.target.value)}
                  placeholder="Ex.: Direcção Municipal de Educação"
                  className={pillInputClass(false)}
                />
              </div>

              <div>
                <label htmlFor="f-servico-director" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Nome do Director Municipal
                </label>
                <input
                  id="f-servico-director"
                  type="text"
                  value={formData.director}
                  onChange={(e) => handleFieldChange('director', e.target.value)}
                  placeholder="Nome de quem assina"
                  className={pillInputClass(false)}
                />
              </div>

              <div>
                <label htmlFor="f-servico-localEmissao" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Local de emissão
                </label>
                <input
                  id="f-servico-localEmissao"
                  type="text"
                  value={formData.localEmissao}
                  onChange={(e) => handleFieldChange('localEmissao', e.target.value)}
                  placeholder="Ex.: Quêssua"
                  className={pillInputClass(false)}
                />
              </div>

              <div>
                <label htmlFor="f-servico-dataEmissao" className="block text-[13px] font-semibold text-[#1F1F1F] mb-1.5">
                  Data de emissão
                </label>
                <SigreDatePicker
                  id="f-servico-dataEmissao"
                  value={formData.dataEmissao}
                  onChange={(val) => handleFieldChange('dataEmissao', val)}
                  aria-label="Data de emissão"
                />
              </div>
            </div>
          </div>

          {formErrorBanner && (
            <p role="alert" className="text-[#E05A4F] font-semibold text-xs sm:text-sm m-0">
              {formErrorBanner}
            </p>
          )}

          {/* Submit Footer */}
          <div className="pt-4 border-t border-[#E1E3E8] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                className="h-11 px-7 rounded-full bg-[#E05A4F] hover:brightness-95 text-white font-semibold text-sm transition-all cursor-pointer flex items-center gap-2 "
              >
                <Check className="w-4 h-4" />
                <span>
                  {!isAdminOrDirector
                    ? 'Enviar Requerimento à Administração Municipal'
                    : formData.id
                    ? 'Guardar alterações no registo'
                    : 'Guardar na Base de Dados & Gerar Declaração'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleResetForm}
                className="h-11 px-5 rounded-full bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] font-semibold text-sm transition-colors cursor-pointer flex items-center gap-2"
              >
                <RotateCcw className="w-4 h-4 text-[#5F6368]" />
                <span>Limpar campos</span>
              </button>
            </div>
          </div>
        </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {recordToDelete && (
        <ModalShell
          isOpen={Boolean(recordToDelete)}
          onClose={() => setRecordToDelete(null)}
          title="Eliminar Registo de Declaração de Serviço?"
          maxWidthClass="max-w-md"
        >
          <div className="space-y-4">
            <p className="text-sm text-[#1F1F1F]">
              Tem a certeza que deseja eliminar o registo de{' '}
              <strong className="text-[#1F1F1F]">{recordToDelete.nome}</strong> (Ref.{' '}
              <span className="font-mono">{recordToDelete.ref}</span>)?
            </p>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-3 pt-2">
              <button
                type="button"
                onClick={() => setRecordToDelete(null)}
                className="w-full sm:flex-1 h-11 rounded-full bg-[#F3F5F8] hover:bg-[#E1E3E8] text-[#1F1F1F] text-sm font-semibold transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteDeclaracaoServicoRecord(recordToDelete.id);
                  if (submittedRecord?.id === recordToDelete.id) {
                    setSubmittedRecord(null);
                  }
                  setRecordToDelete(null);
                  reloadRecords();
                  showToast('Registo eliminado da Declaração de Serviço.');
                }}
                className="w-full sm:flex-1 h-11 rounded-full bg-[#E05A4F] hover:brightness-95 text-white text-sm font-semibold  transition-all cursor-pointer"
              >
                Eliminar
              </button>
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  );
};
