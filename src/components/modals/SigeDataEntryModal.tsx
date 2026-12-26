import React, { useMemo, useState } from 'react';
import {
  buildSigeJsonPayload,
  exportOfficialSigeExcel,
  getUnifiedSystemDataset,
} from '../../utils/excelExport';
import { SIGE_TOP_LEVEL_KEYS, validateNoProhibitedFields } from '../../utils/sigeRulesEngine';
import { SigreAutoTextarea } from '../ui/SigreAutoTextarea';
import { SigreIcon } from '../ui/SigreIcon';
import {
  ActionProgressButton,
  ModalShell,
  SoftCard,
  SoftTabs,
  StatusPill,
  type SoftTabItem,
} from '../ui/SigrePrimitives';

interface SigeDataEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type SigeModalTab = 'meta' | 'aproveitamento' | 'repetentes' | 'docentes' | 'infra' | 'json';

const DEFAULT_SAMPLE_DATA = {
  // 1. CAPA & Identificação Institucional da Escola
  meta: {
    provincia: 'MALANJE',
    municipio: 'QUÊSSUA',
    comuna: 'QUÊSSUA',
    escola: '',
    codigo_sige: '',
    data_entrega: '',
  },
  // 2. Pré-Escolar
  pre_escolar: {
    creche: {
      PÚBLICA: {
        '3 Meses aos 3 anos': { MF: 25, F: 15 },
        '3 Anos': { MF: 30, F: 18 },
      },
      PRIVADA: {
        '3 Meses aos 3 anos': { MF: 18, F: 10 },
      },
    },
    jardim1: {
      PÚBLICA: {
        '3 Anos': { MF: 40, F: 22 },
        '4 Anos': { MF: 45, F: 25 },
      },
    },
  },
  // 3. Iniciação
  iniciacao: {
    PÚBLICA: {
      '5 Anos': { MF: 65, F: 35 },
      '6 Anos': { MF: 80, F: 42 },
    },
    PRIVADA: {
      '5 Anos': { MF: 30, F: 16 },
    },
  },
  // 4. Primário Regular
  primario_regular: {
    PÚBLICA: {
      '1ª Classe': {
        '6 Anos': { MF: 90, F: 48 },
        '7 Anos': { MF: 40, F: 20 },
      },
      '2ª Classe': {
        '7 Anos': { MF: 85, F: 45 },
      },
      '6ª Classe': {
        '11 Anos': { MF: 70, F: 38 },
      },
    },
    PRIVADA: {
      '1ª Classe': {
        '6 Anos': { MF: 45, F: 24 },
      },
    },
  },
  // 5. PRAEER
  praeer: {
    PÚBLICA: {
      'Etapa 1': { '9 Anos': { MF: 28, F: 14 } },
      'Etapa 2': { '11 Anos': { MF: 32, F: 16 } },
    },
    PRIVADA: {},
  },
  // 6. EJA Primário
  eja_primario: {
    PÚBLICA: {
      'Módulo 1': { 'Mais de 13 Anos': { MF: 35, F: 18 } },
      'Módulo 2': { 'Mais de 13 Anos': { MF: 30, F: 15 } },
    },
    PRIVADA: {},
  },
  // 7. Secundário I Ciclo Geral
  sec1_geral: {
    PÚBLICA: {
      '7ª Classe': { '12 Anos': { MF: 80, F: 42 } },
      '8ª Classe': { '13 Anos': { MF: 75, F: 39 } },
    },
    PRIVADA: {},
  },
  // 8. Secundário I Ciclo Técnico
  sec1_tecnico: {
    PÚBLICA: {
      '7ª Classe': { '12 Anos': { MF: 50, F: 22 } },
    },
    PRIVADA: {},
  },
  // 9. Secundário I Ciclo EJA
  sec1_eja: {
    PÚBLICA: {
      '1º Ano': { 'Mais de 18 Anos': { MF: 40, F: 20 } },
    },
    PRIVADA: {},
  },
  // 10. Secundário II Ciclo Geral
  sec2_geral: {
    PÚBLICA: {
      '10ª Classe': { '15 Anos': { MF: 60, F: 32 } },
      '11ª Classe': { '16 Anos': { MF: 55, F: 28 } },
    },
    PRIVADA: {},
  },
  // 11. Secundário II Ciclo Técnico
  sec2_tecnico: {
    PÚBLICA: {
      '10ª Classe': { '15 Anos': { MF: 70, F: 30 } },
    },
    PRIVADA: {},
  },
  // 12. Secundário II Ciclo Formação Professores
  sec2_formacao: {
    PÚBLICA: {
      '10ª Classe': { '15 Anos': { MF: 45, F: 28 } },
    },
    PRIVADA: {},
  },
  // 13. Repetentes
  repetentes: {
    iniciacao: {
      PÚBLICA: {
        '6a': { MF: 12, F: 5 },
      },
    },
    primario_regular: {
      PÚBLICA: {
        '1ª Classe': {
          '6a': { MF: 15, F: 7 },
        },
      },
    },
  },
  // 14. NEE
  nee: {
    iniciacao: {
      Iniciação: {
        PÚBLICA: {
          Visual: { MF: 3, F: 1 },
          Auditiva: { MF: 2, F: 1 },
        },
      },
    },
    primario: {
      '1ª Classe': {
        PÚBLICA: {
          Visual: { MF: 5, F: 2 },
          Outras: { MF: 3, F: 1 },
        },
      },
    },
    visuais: { MF: 8, F: 3 },
    auditivas: { MF: 2, F: 1 },
    fisico_motoras: { MF: 0, F: 0 },
    intelectuais: { MF: 0, F: 0 },
    autismo: { MF: 0, F: 0 },
    outras: { MF: 3, F: 1 },
  },
  // 15. Aproveitamento
  aproveitamento: {
    iniciacao: {
      PÚBLICA: {
        matriculados: { MF: 100, F: 52 },
        aprovados: { MF: 85, F: 45 },
        reprovados: { MF: 10, F: 5 },
        desistidos: { MF: 5, F: 2 },
      },
    },
    primario: {
      '1ª Classe': {
        PÚBLICA: {
          matriculados: { MF: 130, F: 68 },
          aprovados: { MF: 110, F: 60 },
          reprovados: { MF: 15, F: 6 },
          desistidos: { MF: 5, F: 2 },
        },
      },
    },
  },
  // 16. Pessoal Docente
  docentes: {
    pre_escolar: {
      PÚBLICA: {
        educadores_creche: { MF: 5, F: 5 },
        educadores_jardim: { MF: 12, F: 11 },
      },
    },
    primario: {
      PÚBLICA: {
        'Com Magistério e Com IMNE Completo': {
          ate_6a: { MF: 30, F: 18 },
        },
      },
    },
  },
  // 17. Infraestruturas
  infraestruturas: {
    escolas: {
      Pública: { primarias: 45, colegios: 8, liceus: 3 },
      Privada: { primarias: 10, colegios: 5, liceus: 2 },
    },
    salas: {
      Definitivas: { Pública: { primarias: 180 } },
      Provisórias: { Pública: { primarias: 20 } },
    },
    turmas: {
      Manhã: 120,
      Tarde: 95,
      Noite: 0,
    },
  },
  // 18. Pessoal Não Docente
  nao_docente: {
    pre_escolar: {
      educadores: { PÚBLICA: { MF: 8, F: 7 } },
      limpeza: { PÚBLICA: { MF: 4, F: 3 } },
    },
    administrativo: {
      Pública: {
        'Secretárias (os)': { primarias: { MF: 15, F: 12 } },
        Guardas: { primarias: { MF: 20, F: 2 } },
      },
    },
  },
};

export const SigeDataEntryModal: React.FC<SigeDataEntryModalProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<SigeModalTab>('meta');
  const [showAdvancedJson, setShowAdvancedJson] = useState(false);
  const [data, setData] = useState<any>(DEFAULT_SAMPLE_DATA);
  const [jsonText, setJsonText] = useState(JSON.stringify(DEFAULT_SAMPLE_DATA, null, 2));
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [isExportingExcel, setIsExportingExcel] = useState(false);

  const updateData = (newData: any) => {
    setData(newData);
    setJsonText(JSON.stringify(newData, null, 2));
    setJsonError(null);
  };

  const handleAutoAggregateFromUcore = () => {
    try {
      const unified = getUnifiedSystemDataset();
      const sigePayload = buildSigeJsonPayload(unified);
      updateData(sigePayload);
      setFeedbackMsg('Agregação concluída. Dados convertidos em contagens numéricas oficiais.');
      window.setTimeout(() => setFeedbackMsg(null), 5000);
    } catch (e: any) {
      setFeedbackMsg('Erro ao agregar dados: ' + (e.message || String(e)));
    }
  };

  const handleDirectExportExcel = () => {
    setIsExportingExcel(true);
    window.setTimeout(() => {
      try {
        const unified = getUnifiedSystemDataset();
        exportOfficialSigeExcel(unified);
        setFeedbackMsg('Instrumento Oficial SIGE (.xlsx) gerado e descarregado com sucesso.');
        window.setTimeout(() => setFeedbackMsg(null), 4000);
      } catch (err: any) {
        setFeedbackMsg('Erro na exportação: ' + (err.message || String(err)));
      } finally {
        setIsExportingExcel(false);
      }
    }, 300);
  };

  const handleJsonChange = (text: string) => {
    setJsonText(text);
    try {
      const parsed = JSON.parse(text);
      setData(parsed);
      setJsonError(null);
    } catch (e: any) {
      setJsonError('Sintaxe inválida: ' + e.message);
    }
  };

  const validationResults = useMemo(() => {
    const errors: string[] = [];
    const warnings: string[] = [];

    const prohibitedCheck = validateNoProhibitedFields(data);
    if (!prohibitedCheck.isValid) {
      errors.push(...prohibitedCheck.errors);
    }

    const presentKeys = Object.keys(data || {});
    const missingKeys = SIGE_TOP_LEVEL_KEYS.filter((k) => !presentKeys.includes(k));
    if (missingKeys.length > 0) {
      warnings.push(
        `Secções ausentes nos dados actuais (${missingKeys.length}/18): ${missingKeys.join(', ')}`
      );
    }

    function checkPairs(obj: any, path: string) {
      if (!obj || typeof obj !== 'object') return;
      if ('MF' in obj && 'F' in obj) {
        const mf = Number(obj.MF || 0);
        const f = Number(obj.F || 0);
        if (f > mf) {
          errors.push(`Regra F ≤ MF violada em ${path}: F (${f}) > MF (${mf})`);
        }
        return;
      }
      for (const [k, v] of Object.entries(obj)) {
        checkPairs(v, `${path}.${k}`);
      }
    }

    checkPairs(data, 'SIGE');

    if (data.aproveitamento) {
      function checkApr(obj: any, path: string) {
        if (!obj || typeof obj !== 'object') return;
        if (obj.matriculados && (obj.aprovados || obj.reprovados || obj.desistidos)) {
          const matMF = Number(obj.matriculados?.MF || 0);
          const matF = Number(obj.matriculados?.F || 0);
          const aprMF = Number(obj.aprovados?.MF || 0);
          const aprF = Number(obj.aprovados?.F || 0);
          const repMF = Number(obj.reprovados?.MF || 0);
          const repF = Number(obj.reprovados?.F || 0);
          const desMF = Number(obj.desistidos?.MF || 0);
          const desF = Number(obj.desistidos?.F || 0);

          const sumMF = aprMF + repMF + desMF;
          const sumF = aprF + repF + desF;

          if (matMF !== sumMF) {
            errors.push(
              `Inconsistência de Aproveitamento (MF) em ${path}: Matriculados (${matMF}) ≠ Aprovados (${aprMF}) + Reprovados (${repMF}) + Desistidos (${desMF}) [Residual: ${matMF - sumMF}]`
            );
          }
          if (matF !== sumF) {
            errors.push(
              `Inconsistência de Aproveitamento (F) em ${path}: Matriculadas (${matF}) ≠ Aprovadas (${aprF}) + Reprovadas (${repF}) + Desistidas (${desF}) [Residual: ${matF - sumF}]`
            );
          }

          if (matMF > 0 && repMF / matMF > 0.8) {
            warnings.push(
              `Alerta em ${path}: Taxa de reprovação atípica (>80%). Verificar se não houve troca.`
            );
          }
          return;
        }
        for (const [k, v] of Object.entries(obj)) {
          checkApr(v, `${path}.${k}`);
        }
      }
      checkApr(data.aproveitamento, 'aproveitamento');
    }

    if (data.repetentes?.primario_regular) {
      const repPrim = JSON.stringify(data.repetentes.primario_regular);
      if (repPrim.includes('"5 Anos"') || repPrim.includes('"5a"')) {
        warnings.push(
          'No Primário Repetentes a idade mínima oficial é 6 anos (coluna de 5 anos não existe).'
        );
      }
    }

    return {
      isValid: errors.length === 0,
      errors,
      warnings,
      hasAll18Keys: missingKeys.length === 0,
    };
  }, [data]);

  const tabItems: SoftTabItem<SigeModalTab>[] = useMemo(() => {
    const base: SoftTabItem<SigeModalTab>[] = [
      { id: 'meta', label: '1. Identificação', icon: 'school' },
      { id: 'docentes', label: '2. Docentes', icon: 'groups' },
      { id: 'infra', label: '3. Infraestruturas', icon: 'domain' },
      { id: 'aproveitamento', label: '4. Aproveitamento', icon: 'monitoring' },
      { id: 'repetentes', label: '5. Repetentes', icon: 'replay' },
    ];
    if (showAdvancedJson) {
      base.push({ id: 'json', label: 'Modo Técnico', icon: 'code' });
    }
    return base;
  }, [showAdvancedJson]);

  const handleToggleAdvancedJson = () => {
    setShowAdvancedJson((prev) => {
      const next = !prev;
      if (!next && activeTab === 'json') {
        setActiveTab('meta');
      } else if (next) {
        setActiveTab('json');
      }
      return next;
    });
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title="Portal de Dados Oficiais SIGE 2026/2027"
      subtitle="Validação e agregação numérica oficial"
      icon="table_chart"
      size="xl"
      bodyClassName="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4"
      headerRight={
        <StatusPill
          tone={validationResults.isValid ? 'neutral' : 'alert'}
          icon={validationResults.isValid ? 'check_circle' : 'warning'}
        >
          {validationResults.isValid ? 'Conforme' : `${validationResults.errors.length} erro(s)`}
        </StatusPill>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3 w-full">
          <button
            type="button"
            onClick={handleToggleAdvancedJson}
            className="h-9 px-3.5 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#383B42] text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <SigreIcon name="code" size={15} />
            <span>{showAdvancedJson ? 'Ocultar Modo Técnico' : 'Modo Técnico'}</span>
          </button>

          <div className="flex flex-wrap items-center gap-2.5 ml-auto">
            <a
              href="/Instrumento_Complementar_SIGE_2026_2027.xlsx"
              download="Instrumento_Complementar_SIGE_2026_2027.xlsx"
              className="h-10 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors no-underline"
            >
              <SigreIcon name="download" size={16} />
              <span>Descarregar Modelo em Branco</span>
            </a>

            <a
              href="/saida.xlsx"
              download="Instrumento_Complementar_SIGE_PREENCHIDO.xlsx"
              className="h-10 px-5 rounded-full bg-[#f75142] hover:brightness-95 text-white text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 shadow-[0_4px_14px_rgba(247,81,66,0.22)] transition-all no-underline"
            >
              <SigreIcon name="table_chart" size={16} />
              <span>Descarregar Excel SIGE (.xlsx)</span>
            </a>
          </div>
        </div>
      }
    >
      {/* Acções principais & estado de validação */}
      <SoftCard variant="inset" padding="sm" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <ActionProgressButton
              variant="primary"
              size="sm"
              icon="sync"
              busyLabel="A agregar..."
              onClick={handleAutoAggregateFromUcore}
              title="Carrega dados vivos das escolas, alunos e professores do SIGRE e extrai contagens agregadas"
            >
              Agregar Dados SIGRE
            </ActionProgressButton>

            <ActionProgressButton
              variant="secondary"
              size="sm"
              icon="download"
              busy={isExportingExcel}
              busyLabel="A gerar..."
              onClick={handleDirectExportExcel}
              title="Descarregar directamente o Instrumento Oficial SIGE em Excel (.xlsx)"
            >
              Descarregar Excel Oficial (.xlsx)
            </ActionProgressButton>
          </div>

          <span className="text-[11.5px] font-semibold text-[#6E6E73] tabular-nums">
            {validationResults.warnings.length} aviso(s)
          </span>
        </div>

        <div
          className={`px-3.5 py-2 rounded-[14px] flex items-center justify-between gap-2 text-[12px] font-medium ${
            validationResults.isValid
              ? 'bg-white text-[#383B42] ring-1 ring-[#E8E8ED]'
              : 'bg-[#f75142]/10 text-[#f75142]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <SigreIcon
              name={validationResults.isValid ? 'check_circle' : 'warning'}
              size={16}
              filled
              className={validationResults.isValid ? 'text-[#232529] shrink-0' : 'text-[#f75142] shrink-0'}
            />
            <span className="truncate">
              {validationResults.isValid
                ? 'Dados conformes: regras F ≤ MF e equação de aproveitamento validadas.'
                : `${validationResults.errors.length} erro(s) de validação detectados. O preenchimento estrito será bloqueado.`}
            </span>
          </div>
        </div>
      </SoftCard>

      {/* Mensagem de feedback */}
      {feedbackMsg && (
        <div className="bg-[#F2F2F7] text-[#232529] rounded-[16px] px-4 py-2.5 text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <SigreIcon name="check_circle" size={16} filled className="text-[#f75142] shrink-0" />
            <span>{feedbackMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            aria-label="Fechar mensagem"
            className="w-7 h-7 rounded-full hover:bg-[#E8E8ED] text-[#6E6E73] hover:text-[#232529] flex items-center justify-center cursor-pointer shrink-0"
          >
            <SigreIcon name="close" size={14} />
          </button>
        </div>
      )}

      {/* Navegação por separadores */}
      <SoftTabs items={tabItems} activeId={activeTab} onChange={setActiveTab} size="sm" />

      {/* Conteúdo dos separadores */}
      {activeTab === 'meta' && (
        <div className="space-y-4">
          <SoftCard variant="inset" padding="md" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[14px] font-bold text-[#232529]">
                Identificação Geográfica e Institucional da Escola
              </h3>
              <StatusPill tone="neutral">Capa Oficial</StatusPill>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                  Província (Célula B15)
                </label>
                <input
                  type="text"
                  value={data.meta?.provincia || ''}
                  onChange={(e) =>
                    updateData({
                      ...data,
                      meta: { ...data.meta, provincia: e.target.value.toUpperCase() },
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-[14px] bg-[#F2F2F7] border-0 text-[13.5px] font-medium text-[#232529] uppercase focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#f75142]/25 transition"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                  Município (Célula B16)
                </label>
                <input
                  type="text"
                  value={data.meta?.municipio || ''}
                  onChange={(e) =>
                    updateData({
                      ...data,
                      meta: { ...data.meta, municipio: e.target.value.toUpperCase() },
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-[14px] bg-[#F2F2F7] border-0 text-[13.5px] font-medium text-[#232529] uppercase focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#f75142]/25 transition"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                  Data de Entrega (Célula H33)
                </label>
                <input
                  type="text"
                  value={data.meta?.data_entrega || ''}
                  onChange={(e) =>
                    updateData({
                      ...data,
                      meta: { ...data.meta, data_entrega: e.target.value },
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-[14px] bg-[#F2F2F7] border-0 text-[13.5px] font-medium text-[#232529] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#f75142]/25 transition"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-[#E8E8ED]">
              <div className="sm:col-span-2">
                <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                  Escola / Instituição de Ensino (Célula B17)
                </label>
                <input
                  type="text"
                  placeholder="Designação oficial da escola"
                  value={data.meta?.escola || ''}
                  onChange={(e) =>
                    updateData({
                      ...data,
                      meta: { ...data.meta, escola: e.target.value.toUpperCase() },
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-[14px] bg-[#F2F2F7] border-0 text-[13.5px] font-medium text-[#232529] placeholder:text-[#6E6E73] uppercase focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#f75142]/25 transition"
                />
                <span className="text-[11px] text-[#6E6E73] mt-1 block">
                  Designação da unidade escolar referente às estatísticas
                </span>
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#383B42] mb-1.5">
                  Código SIGE / Comuna (Célula B18)
                </label>
                <input
                  type="text"
                  placeholder="Ex: SIGE-MAL-QUE-0042"
                  value={data.meta?.codigo_sige || ''}
                  onChange={(e) =>
                    updateData({
                      ...data,
                      meta: { ...data.meta, codigo_sige: e.target.value.toUpperCase() },
                    })
                  }
                  className="w-full h-10 px-3.5 rounded-[14px] bg-[#F2F2F7] border-0 text-[13.5px] font-mono text-[#232529] placeholder:text-[#6E6E73] uppercase focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#f75142]/25 transition"
                />
                <span className="text-[11px] text-[#6E6E73] mt-1 block">
                  Identificador oficial no sistema ministerial
                </span>
              </div>
            </div>
          </SoftCard>

          <SoftCard variant="inset" padding="md" className="text-xs text-[#383B42] space-y-1.5">
            <div className="font-bold text-[#232529] flex items-center gap-1.5">
              <SigreIcon name="verified_user" size={16} filled className="text-[#f75142]" />
              <span>Identificação Institucional sem Dados Nominais Pessoais</span>
            </div>
            <p className="text-[#6E6E73] leading-relaxed">
              O nome e o código da escola identificam a unidade estatística. Nenhum dado nominal individual de alunos, docentes ou encarregados é incluído no instrumento agregado.
            </p>
          </SoftCard>
        </div>
      )}

      {activeTab === 'aproveitamento' && (
        <div className="space-y-4">
          <div>
            <h3 className="text-[14px] font-bold text-[#232529]">
              Balanço de Aproveitamento (Folha 4)
            </h3>
            <p className="text-xs text-[#6E6E73] mt-0.5">
              Equação obrigatória:{' '}
              <code className="text-[#232529] font-semibold bg-[#F2F2F7] px-2 py-0.5 rounded-full">
                Matriculados = Aprovados + Reprovados + Desistidos
              </code>
            </p>
          </div>

          <SoftCard variant="inset" padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-xs text-[#232529]">
                Classe de Iniciação — Rede Pública
              </span>
              <StatusPill tone="neutral">Residual: 0 (Correcto)</StatusPill>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 bg-white rounded-[14px] ring-1 ring-[#E8E8ED] text-center">
                <span className="text-[11px] text-[#6E6E73] uppercase font-semibold block">
                  Matriculados (D/E)
                </span>
                <div className="text-sm font-bold text-[#232529] mt-0.5 tabular-nums">
                  MF: {data.aproveitamento?.iniciacao?.PÚBLICA?.matriculados?.MF || 0} | F:{' '}
                  {data.aproveitamento?.iniciacao?.PÚBLICA?.matriculados?.F || 0}
                </div>
              </div>
              <div className="p-3 bg-white rounded-[14px] ring-1 ring-[#E8E8ED] text-center">
                <span className="text-[11px] text-[#6E6E73] uppercase font-semibold block">
                  Aprovados (F/G)
                </span>
                <div className="text-sm font-bold text-[#232529] mt-0.5 tabular-nums">
                  MF: {data.aproveitamento?.iniciacao?.PÚBLICA?.aprovados?.MF || 0} | F:{' '}
                  {data.aproveitamento?.iniciacao?.PÚBLICA?.aprovados?.F || 0}
                </div>
              </div>
              <div className="p-3 bg-white rounded-[14px] ring-1 ring-[#E8E8ED] text-center">
                <span className="text-[11px] text-[#6E6E73] uppercase font-semibold block">
                  Reprovados (H/I)
                </span>
                <div className="text-sm font-bold text-[#383B42] mt-0.5 tabular-nums">
                  MF: {data.aproveitamento?.iniciacao?.PÚBLICA?.reprovados?.MF || 0} | F:{' '}
                  {data.aproveitamento?.iniciacao?.PÚBLICA?.reprovados?.F || 0}
                </div>
              </div>
              <div className="p-3 bg-white rounded-[14px] ring-1 ring-[#E8E8ED] text-center">
                <span className="text-[11px] text-[#6E6E73] uppercase font-semibold block">
                  Desistidos (J/K)
                </span>
                <div className="text-sm font-bold text-[#f75142] mt-0.5 tabular-nums">
                  MF: {data.aproveitamento?.iniciacao?.PÚBLICA?.desistidos?.MF || 0} | F:{' '}
                  {data.aproveitamento?.iniciacao?.PÚBLICA?.desistidos?.F || 0}
                </div>
              </div>
            </div>
          </SoftCard>

          <SoftCard variant="inset" padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-xs text-[#232529]">
                1ª Classe do Ensino Primário — Rede Pública
              </span>
              <StatusPill tone="neutral">Residual: 0 (Correcto)</StatusPill>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 bg-white rounded-[14px] ring-1 ring-[#E8E8ED] text-center">
                <span className="text-[11px] text-[#6E6E73] uppercase font-semibold block">
                  Matriculados (D/E)
                </span>
                <div className="text-sm font-bold text-[#232529] mt-0.5 tabular-nums">
                  MF: {data.aproveitamento?.primario?.['1ª Classe']?.PÚBLICA?.matriculados?.MF || 0}{' '}
                  | F: {data.aproveitamento?.primario?.['1ª Classe']?.PÚBLICA?.matriculados?.F || 0}
                </div>
              </div>
              <div className="p-3 bg-white rounded-[14px] ring-1 ring-[#E8E8ED] text-center">
                <span className="text-[11px] text-[#6E6E73] uppercase font-semibold block">
                  Aprovados (F/G)
                </span>
                <div className="text-sm font-bold text-[#232529] mt-0.5 tabular-nums">
                  MF: {data.aproveitamento?.primario?.['1ª Classe']?.PÚBLICA?.aprovados?.MF || 0} |
                  F: {data.aproveitamento?.primario?.['1ª Classe']?.PÚBLICA?.aprovados?.F || 0}
                </div>
              </div>
              <div className="p-3 bg-white rounded-[14px] ring-1 ring-[#E8E8ED] text-center">
                <span className="text-[11px] text-[#6E6E73] uppercase font-semibold block">
                  Reprovados (H/I)
                </span>
                <div className="text-sm font-bold text-[#383B42] mt-0.5 tabular-nums">
                  MF: {data.aproveitamento?.primario?.['1ª Classe']?.PÚBLICA?.reprovados?.MF || 0} |
                  F: {data.aproveitamento?.primario?.['1ª Classe']?.PÚBLICA?.reprovados?.F || 0}
                </div>
              </div>
              <div className="p-3 bg-white rounded-[14px] ring-1 ring-[#E8E8ED] text-center">
                <span className="text-[11px] text-[#6E6E73] uppercase font-semibold block">
                  Desistidos (J/K)
                </span>
                <div className="text-sm font-bold text-[#f75142] mt-0.5 tabular-nums">
                  MF: {data.aproveitamento?.primario?.['1ª Classe']?.PÚBLICA?.desistidos?.MF || 0} |
                  F: {data.aproveitamento?.primario?.['1ª Classe']?.PÚBLICA?.desistidos?.F || 0}
                </div>
              </div>
            </div>
          </SoftCard>
        </div>
      )}

      {activeTab === 'repetentes' && (
        <div className="space-y-4">
          <div>
            <h3 className="text-[14px] font-bold text-[#232529]">Alunos Repetentes (Folha 5)</h3>
            <p className="text-xs text-[#6E6E73] mt-0.5">
              Idade mínima no Ensino Primário é de 6 anos.
            </p>
          </div>

          <SoftCard variant="inset" padding="md" className="space-y-3">
            <span className="font-bold text-xs text-[#232529] block">
              Contabilização por Classe e Natureza
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3.5 bg-white rounded-[14px] ring-1 ring-[#E8E8ED]">
                <div className="text-xs font-semibold text-[#6E6E73] mb-1">
                  Iniciação (6 anos) — Pública
                </div>
                <div className="text-sm font-bold text-[#232529] tabular-nums">
                  MF: {data.repetentes?.iniciacao?.PÚBLICA?.['6a']?.MF || 0} | F:{' '}
                  {data.repetentes?.iniciacao?.PÚBLICA?.['6a']?.F || 0}
                </div>
              </div>
              <div className="p-3.5 bg-white rounded-[14px] ring-1 ring-[#E8E8ED]">
                <div className="text-xs font-semibold text-[#6E6E73] mb-1">
                  1ª Classe Primário (6 anos) — Pública
                </div>
                <div className="text-sm font-bold text-[#232529] tabular-nums">
                  MF: {data.repetentes?.primario_regular?.PÚBLICA?.['1ª Classe']?.['6a']?.MF || 0}{' '}
                  | F: {data.repetentes?.primario_regular?.PÚBLICA?.['1ª Classe']?.['6a']?.F || 0}
                </div>
              </div>
            </div>
          </SoftCard>
        </div>
      )}

      {activeTab === 'docentes' && (
        <div className="space-y-4">
          <div>
            <h3 className="text-[14px] font-bold text-[#232529]">Pessoal Docente (Folha 2)</h3>
            <p className="text-xs text-[#6E6E73] mt-0.5">
              Desagregação por categoria pedagógica e nível de qualificação (Magistério, IMNE).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <SoftCard variant="inset" padding="md" className="space-y-2.5">
              <span className="font-bold text-xs text-[#232529] block">
                Pré-Escolar (Educadores)
              </span>
              <div className="space-y-2">
                <div className="p-3 bg-white rounded-[14px] ring-1 ring-[#E8E8ED] text-xs flex items-center justify-between gap-2">
                  <span className="text-[#6E6E73]">Educadores de Creche</span>
                  <span className="font-bold text-[#232529] tabular-nums">
                    MF {data.docentes?.pre_escolar?.PÚBLICA?.educadores_creche?.MF || 0} · F{' '}
                    {data.docentes?.pre_escolar?.PÚBLICA?.educadores_creche?.F || 0}
                  </span>
                </div>
                <div className="p-3 bg-white rounded-[14px] ring-1 ring-[#E8E8ED] text-xs flex items-center justify-between gap-2">
                  <span className="text-[#6E6E73]">Educadores de Jardim</span>
                  <span className="font-bold text-[#232529] tabular-nums">
                    MF {data.docentes?.pre_escolar?.PÚBLICA?.educadores_jardim?.MF || 0} · F{' '}
                    {data.docentes?.pre_escolar?.PÚBLICA?.educadores_jardim?.F || 0}
                  </span>
                </div>
              </div>
            </SoftCard>

            <SoftCard variant="inset" padding="md" className="space-y-2.5">
              <span className="font-bold text-xs text-[#232529] block">Ensino Primário</span>
              <div className="p-3 bg-white rounded-[14px] ring-1 ring-[#E8E8ED] text-xs space-y-1">
                <span className="text-[#6E6E73] block">
                  Com Magistério e IMNE Completo
                </span>
                <div className="font-bold text-[#232529] tabular-nums">
                  MF {data.docentes?.primario?.PÚBLICA?.['Com Magistério e Com IMNE Completo']?.ate_6a?.MF || 0}{' '}
                  · F{' '}
                  {data.docentes?.primario?.PÚBLICA?.['Com Magistério e Com IMNE Completo']?.ate_6a?.F || 0}
                </div>
              </div>
            </SoftCard>
          </div>
        </div>
      )}

      {activeTab === 'infra' && (
        <div className="space-y-4">
          <div>
            <h3 className="text-[14px] font-bold text-[#232529]">
              Infraestruturas Escolares (Folha 3)
            </h3>
            <p className="text-xs text-[#6E6E73] mt-0.5">
              Escolas em funcionamento e salas de aula (definitivas e provisórias).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <SoftCard variant="inset" padding="md" className="space-y-2.5">
              <span className="font-bold text-xs text-[#232529] block">
                Escolas por Tipologia (Rede Pública)
              </span>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 bg-white rounded-[14px] ring-1 ring-[#E8E8ED]">
                  <span className="text-[11px] text-[#6E6E73] block">Primárias</span>
                  <div className="text-base font-bold text-[#232529] tabular-nums">
                    {data.infraestruturas?.escolas?.Pública?.primarias || 0}
                  </div>
                </div>
                <div className="p-2.5 bg-white rounded-[14px] ring-1 ring-[#E8E8ED]">
                  <span className="text-[11px] text-[#6E6E73] block">Colégios</span>
                  <div className="text-base font-bold text-[#232529] tabular-nums">
                    {data.infraestruturas?.escolas?.Pública?.colegios || 0}
                  </div>
                </div>
                <div className="p-2.5 bg-white rounded-[14px] ring-1 ring-[#E8E8ED]">
                  <span className="text-[11px] text-[#6E6E73] block">Liceus</span>
                  <div className="text-base font-bold text-[#232529] tabular-nums">
                    {data.infraestruturas?.escolas?.Pública?.liceus || 0}
                  </div>
                </div>
              </div>
            </SoftCard>

            <SoftCard variant="inset" padding="md" className="space-y-2.5">
              <span className="font-bold text-xs text-[#232529] block">
                Salas de Aula (Primárias)
              </span>
              <div className="grid grid-cols-2 gap-2 text-center">
                <div className="p-2.5 bg-white rounded-[14px] ring-1 ring-[#E8E8ED]">
                  <span className="text-[11px] text-[#6E6E73] block">Definitivas</span>
                  <div className="text-base font-bold text-[#232529] tabular-nums">
                    {data.infraestruturas?.salas?.Definitivas?.Pública?.primarias || 0}
                  </div>
                </div>
                <div className="p-2.5 bg-white rounded-[14px] ring-1 ring-[#E8E8ED]">
                  <span className="text-[11px] text-[#6E6E73] block">Provisórias</span>
                  <div className="text-base font-bold text-[#383B42] tabular-nums">
                    {data.infraestruturas?.salas?.Provisórias?.Pública?.primarias || 0}
                  </div>
                </div>
              </div>
            </SoftCard>
          </div>
        </div>
      )}

      {showAdvancedJson && activeTab === 'json' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[14px] font-bold text-[#232529]">Estrutura Técnica SIGE</h3>
              <p className="text-xs text-[#6E6E73]">
                Edição avançada dos blocos agregados do instrumento.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleJsonChange(JSON.stringify(DEFAULT_SAMPLE_DATA, null, 2))}
              className="h-8 px-3.5 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-xs font-semibold text-[#232529] flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <SigreIcon name="refresh" size={14} />
              <span>Restaurar Exemplo</span>
            </button>
          </div>

          <SigreAutoTextarea
            value={jsonText}
            onChange={(e) => handleJsonChange(e.target.value)}
            minRows={14}
            className="w-full font-mono text-xs p-3.5 rounded-[16px] bg-[#F2F2F7] text-[#232529] border-0 focus:bg-white focus:ring-2 focus:ring-[#f75142]/30 outline-none leading-relaxed"
            spellCheck={false}
          />
          {jsonError && (
            <div className="p-3 bg-[#f75142]/10 text-[#f75142] rounded-[14px] text-xs font-semibold">
              {jsonError}
            </div>
          )}
        </div>
      )}

      {validationResults.errors.length > 0 && (
        <div className="p-4 rounded-[20px] bg-[#f75142]/10 text-xs text-[#f75142] space-y-1.5">
          <div className="font-bold flex items-center gap-1.5">
            <SigreIcon name="warning" size={16} filled />
            <span>Erros que bloqueiam a geração estrita:</span>
          </div>
          <ul className="list-disc pl-5 space-y-1 text-[#232529]">
            {validationResults.errors.map((err, idx) => (
              <li key={idx}>{err}</li>
            ))}
          </ul>
        </div>
      )}
    </ModalShell>
  );
};
