import React, { useState, useMemo } from 'react';
import {
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Search,
  Calculator,
  Users,
  WifiOff,
  GraduationCap,
  Sparkles,
  MessageSquare,
  Copy,
  Check,
  ArrowRight,
  ShieldCheck,
  Building2,
  CalendarCheck,
} from 'lucide-react';

export interface FAQItem {
  id: string;
  category: string;
  categoryIcon: React.ReactNode;
  question: string;
  summary: string;
  answer: string[];
  keyHighlights: string[];
}

export const FAQ_QUESTIONS: FAQItem[] = [
  {
    id: 'visao-geral',
    category: 'Gestão Escolar Integrada',
    categoryIcon: <Building2 className="w-4 h-4 text-[#f75142]" />,
    question: '1. O que é o Sigre e como organiza a gestão das escolas do Município do Quêssua?',
    summary: 'Plataforma oficial integrada de gestão escolar desenhada para a rede educativa de Quêssua, Malanje.',
    answer: [
      'O Sigre (Sistema Integrado de Gestão Escolar) é a plataforma de modernização pedagógica e administrativa concebida para apoiar as instituições de ensino do Município do Quêssua, desde a Iniciação e Ensino Primário até ao I e II Ciclos do Ensino Secundário.',
      'A solução centraliza numa única interface o registo de escolas, directores, professores e alunos, o livro de ponto diário, a emissão de declarações de efectividade e serviço, e o arquivo digital de mini-pautas e pautas finais.',
      'Com o Sigre, direcções de escola e a Direcção Municipal da Educação do Quêssua reduzem o trabalho administrativo manual e dispõem de indicadores actualizados para apoiar a gestão pedagógica.'
    ],
    keyHighlights: [
      'Conformidade com as normas do Ministério da Educação (MED)',
      'Emissão de declarações institucionais e pautas oficiais em formato de impressão',
      'Painéis operacionais separados para Direcção Municipal, Direcção Escolar e Professores'
    ]
  },
  {
    id: 'pautas-medias',
    category: 'Avaliação e Pautas Oficiais',
    categoryIcon: <Calculator className="w-4 h-4 text-[#383B42]" />,
    question: '2. Como funciona o cálculo de médias trimestrais e exportação das pautas oficiais?',
    summary: 'Aplicação das regras do Decreto Executivo n.º 424/25: escalas oficiais, MAC, NPT, MT, MFD, MFED e RDEC/RDEA.',
    answer: [
      'O motor de cálculo do Sigre opera em conformidade com o Decreto Executivo n.º 424/25, de 18 de Junho de 2025 (Regulamento da Avaliação das Aprendizagens — RAA). A avaliação na Pré-Escolar, 1.ª, 3.ª e 4.ª Classe segue escala qualitativa, na 2.ª, 5.ª e 6.ª Classe utiliza a escala quantitativa de 0 a 10 valores (positiva ≥ 5) e no Ensino Secundário (7.ª à 13.ª) a escala de 0 a 20 valores, com arredondamento oficial às unidades.',
      'Em cada trimestre, o professor lança a Média das Avaliações Contínuas (MAC) e a Nota da Prova Trimestral (NPT), apurando automaticamente MT = (MAC + NPT) / 2. Nas classes de Exame Nacional (6.ª, 9.ª e 12.ª), o sistema aplica MT3 = MAC e calcula a MFED segundo as ponderações oficiais.',
      'As mini-pautas, pautas finais e relatórios oficiais (RDEC, RDEA e Relatório de Avaliação) podem ser exportados em PDF e folhas de cálculo compatíveis com o SIGE.'
    ],
    keyHighlights: [
      'Alinhamento com o Decreto Executivo n.º 424/25 (RAA — MED Angola)',
      'Emissão de Mini-Pautas, Pautas Finais, RDEC, RDEA e Relatórios de Avaliação',
      'Exportação em PDF e Excel compatível com o instrumento complementar SIGE'
    ]
  },
  {
    id: 'acompanhamento-escolar',
    category: 'Acompanhamento Pedagógico',
    categoryIcon: <Users className="w-4 h-4 text-[#383B42]" />,
    question: '3. Como funciona o acompanhamento de presenças, notas e documentos dos alunos?',
    summary: 'Registo centralizado de fichas de alunos, documentação civil, presenças e rendimento escolar.',
    answer: [
      'Cada escola regista os seus estudantes com identificação civil (Bilhete de Identidade, Cédula Pessoal ou estado de pendência documental), turma, turno e dados do encarregado de educação.',
      'Os professores lançam avaliações trimestrais e presenças directamente no módulo da sua turma, permitindo à direcção da escola e à Direcção Municipal acompanhar o estado documental e o aproveitamento académico.',
      'Os boletins individuais e pautas homologadas podem ser impressos pela secretaria escolar sempre que solicitados pelo encarregado de educação.'
    ],
    keyHighlights: [
      'Monitorização de alunos com e sem documento de identificação civil',
      'Boletim trimestral gerado a partir das notas lançadas pelos docentes',
      'Controlo de presenças docentes homologado pela Direcção Escolar'
    ]
  },
  {
    id: 'conectividade',
    category: 'Conectividade e Sincronização',
    categoryIcon: <WifiOff className="w-4 h-4 text-[#f75142]" />,
    question: '4. Como o Sigre lida com oscilações de rede móvel no Município do Quêssua?',
    summary: 'Sincronização resiliente na nuvem com cache local no navegador para reduzir interrupções.',
    answer: [
      'Sabemos que a ligação de rede móvel pode oscilar entre as diferentes localidades do Município do Quêssua, em Malanje. O Sigre utiliza sincronização resiliente com reconexão automática quando o sinal regressa.',
      'O sistema mantém cache temporário no navegador durante a sessão activa e alerta de forma explícita caso uma gravação na nuvem não possa ser confirmada, permitindo tentar novamente sem perda silenciosa de dados.',
      'Para garantir a persistência permanente na base de dados partilhada com a Direcção Municipal, recomenda-se confirmar a ligação de rede ao finalizar o lançamento de pautas ou declarações.'
    ],
    keyHighlights: [
      'Reconexão automática em caso de queda temporária de rede móvel',
      'Avisos claros caso uma gravação na base de dados falhe',
      'Carregamento sob demanda por módulo para reduzir o consumo de dados móveis'
    ]
  },
  {
    id: 'adesao-capacitacao',
    category: 'Acesso e Homologação',
    categoryIcon: <GraduationCap className="w-4 h-4 text-[#383B42]" />,
    question: '5. Como uma escola ou docente solicita acesso e homologação no portal Sigre?',
    summary: 'Registo institucional em 4 passos validado pela Direcção Escolar e pela Direcção Municipal da Educação.',
    answer: [
      'O processo de integração no portal Sigre segue a hierarquia institucional da rede educativa do Município do Quêssua:',
      'Passo 1: O utilizador efectua o registo no portal indicando o seu perfil (Director, Subdirector, Secretário Escolar ou Professor) e a escola correspondente.',
      'Passo 2: A Direcção Municipal da Educação do Quêssua homologa o acesso dos directores e equipas técnicas municipais; a Direcção da Escola homologa os professores afectos à sua unidade.',
      'Passo 3: Após a aprovação, o utilizador acede aos módulos correspondentes ao seu cargo, respeitando as regras de separação de permissões (RBAC).',
      'Passo 4: Em caso de dúvidas técnicas ou pedagógicas, a equipa da DME presta apoio através do canal institucional dmedoquessua@gmail.com.'
    ],
    keyHighlights: [
      'Homologação nominal controlada por escola e por cargo',
      'Permissões diferenciadas para DME, Direcção Escolar e Docentes',
      'Apoio institucional directo pela Direcção Municipal da Educação do Quêssua'
    ]
  }
];

interface FAQPageProps {
  onNavigateHome: () => void;
  onNavigateMeetings?: () => void;
  onNavigateMaps?: () => void;
  onNavigateCases?: () => void;
  onOpenDemoRequest?: () => void;
  onOpenSupportModal?: () => void;
}

export const FAQPage: React.FC<FAQPageProps> = ({
  onNavigateHome,
  onNavigateMeetings,
  onNavigateMaps,
  onOpenDemoRequest,
  onOpenSupportModal,
}) => {
  const [openQuestionId, setOpenQuestionId] = useState<string | null>('visao-geral');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const toggleQuestion = (id: string) => {
    setOpenQuestionId((prev) => (prev === id ? null : id));
  };

  const filteredQuestions = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return FAQ_QUESTIONS;
    return FAQ_QUESTIONS.filter((item) => {
      const matchQ = item.question.toLowerCase().includes(q);
      const matchCat = item.category.toLowerCase().includes(q);
      const matchSummary = item.summary.toLowerCase().includes(q);
      const matchAnswers = item.answer.some((a) => a.toLowerCase().includes(q));
      const matchHighlights = item.keyHighlights.some((h) => h.toLowerCase().includes(q));
      return matchQ || matchCat || matchSummary || matchAnswers || matchHighlights;
    });
  }, [searchQuery]);

  const handleCopyQuestionLink = (id: string) => {
    try {
      const url = `${window.location.origin}${window.location.pathname}#/faq`;
      navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2500);
    } catch {
      // fallback
    }
  };

  return (
    <div className="min-h-screen bg-[#F2F2F7] text-[#232529] pb-20 pt-8 sm:pt-12">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
          <button
            onClick={onNavigateHome}
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#383B42] hover:text-[#f75142] transition-colors cursor-pointer bg-white px-4 py-2 rounded-full border border-[#E8E8ED] shadow-xs"
          >
            <span>&larr; Voltar à Página Inicial</span>
          </button>

          <div className="inline-flex items-center gap-2 text-xs text-[#6E6E73] font-medium">
            <HelpCircle className="w-4 h-4 text-[#f75142]" />
            <span>Central de Ajuda e Perguntas Frequentes</span>
          </div>
        </div>

        {/* Header */}
        <div className="max-w-3xl mb-10 text-left">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#F2F2F7] text-[#f75142] border border-[#f75142]/20 text-xs font-semibold mb-4">
            <HelpCircle className="w-3.5 h-3.5" />
            <span>Perguntas Frequentes</span>
          </div>
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold text-[#232529] tracking-tight leading-tight mb-3">
            Esclarecimento Directo sobre o <span className="text-[#f75142]">Sigre Quêssua</span>
          </h1>
          <p className="text-sm sm:text-base text-[#383B42] leading-relaxed">
            Consulte as principais dúvidas operacionais e pedagógicas sobre o funcionamento da plataforma, cálculo de médias do MED, conectividade na rede municipal e homologação institucional.
          </p>

          {/* Search Box */}
          <div className="mt-6 relative max-w-xl">
            <Search className="w-4 h-4 text-[#6E6E73] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Pesquisar por notas, pautas SIGE, conectividade, homologação..."
              className="w-full pl-11 pr-20 py-3 rounded-[12px] border border-[#E8E8ED] bg-white text-sm text-[#232529] placeholder:text-[#6E6E73] shadow-xs focus:outline-none focus:ring-2 focus:ring-[#f75142]/25 focus:border-[#f75142] transition-all"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#383B42] hover:text-[#232529] bg-[#F2F2F7] px-3 py-1 rounded-full cursor-pointer"
              >
                Limpar
              </button>
            )}
          </div>
        </div>

        {/* 5 Questions Accordion Container */}
        <div className="space-y-4">
          {filteredQuestions.length === 0 ? (
            <div className="bg-white rounded-[20px] p-8 text-left border border-[#E8E8ED] shadow-xs">
              <HelpCircle className="w-10 h-10 text-[#6E6E73] mb-3" />
              <h3 className="text-base font-bold text-[#232529] mb-1">Nenhuma pergunta encontrada para &ldquo;{searchQuery}&rdquo;</h3>
              <p className="text-xs text-[#6E6E73] mb-4">Tente utilizar termos como pautas, MED, médias, conectividade ou homologação.</p>
              <button
                onClick={() => setSearchQuery('')}
                className="text-xs font-semibold text-[#f75142] hover:underline cursor-pointer"
              >
                Ver todas as 5 perguntas fundamentais
              </button>
            </div>
          ) : (
            filteredQuestions.map((item, index) => {
              const isOpen = openQuestionId === item.id;
              return (
                <div
                  key={item.id}
                  id={item.id}
                  className={`bg-white rounded-[20px] border transition-all duration-200 overflow-hidden shadow-xs ${
                    isOpen ? 'border-[#f75142]/50 ring-2 ring-[#f75142]/10' : 'border-[#E8E8ED] hover:border-[#E8E8ED]'
                  }`}
                >
                  <button
                    onClick={() => toggleQuestion(item.id)}
                    className="w-full text-left p-5 sm:p-6 flex items-start justify-between gap-4 cursor-pointer select-none"
                    aria-expanded={isOpen}
                  >
                    <div className="space-y-1.5 flex-1 pr-2">
                      <div className="flex items-center gap-3 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-[#F2F2F7] text-[#383B42] text-[11px] font-semibold">
                          {item.categoryIcon}
                          <span>{item.category}</span>
                        </span>
                        <span className="text-[11px] font-medium text-[#6E6E73]">
                          Pergunta {index + 1} de {FAQ_QUESTIONS.length}
                        </span>
                      </div>

                      <h2 className="text-base sm:text-lg font-bold text-[#232529] leading-snug">
                        {item.question}
                      </h2>

                      {!isOpen && (
                        <p className="text-xs text-[#6E6E73] line-clamp-1">
                          {item.summary}
                        </p>
                      )}
                    </div>

                    <div className="shrink-0 pt-1">
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                          isOpen ? 'bg-[#f75142] text-white' : 'bg-[#F2F2F7] text-[#383B42]'
                        }`}
                      >
                        {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </div>
                    </div>
                  </button>

                  {isOpen && (
                    <div className="px-5 sm:px-6 pb-6 pt-3 border-t border-[#E8E8ED] bg-[#F2F2F7]">
                      <div className="space-y-3.5 text-xs sm:text-sm text-[#383B42] leading-relaxed mb-5">
                        {item.answer.map((paragraph, pIdx) => (
                          <p key={pIdx}>{paragraph}</p>
                        ))}
                      </div>

                      <div className="bg-white rounded-[16px] p-4 border border-[#E8E8ED] mb-4">
                        <div className="text-[11px] font-semibold text-[#383B42] uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-[#f75142]" />
                          <span>Pontos Essenciais</span>
                        </div>
                        <ul className="space-y-2">
                          {item.keyHighlights.map((highlight, hIdx) => (
                            <li key={hIdx} className="flex items-start gap-2.5 text-xs text-[#232529] font-medium">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#f75142] shrink-0 mt-1.5"></span>
                              <span>{highlight}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-[#E8E8ED] flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleCopyQuestionLink(item.id)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6E6E73] hover:text-[#232529] transition-colors py-1.5 px-3 rounded-full hover:bg-[#F2F2F7] cursor-pointer"
                        >
                          {copiedId === item.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#f75142]" />
                              <span className="text-[#232529]">Ligação copiada</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copiar ligação</span>
                            </>
                          )}
                        </button>

                        {onOpenDemoRequest && (
                          <button
                            type="button"
                            onClick={onOpenDemoRequest}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#f75142] hover:text-[#f75142] transition-colors cursor-pointer"
                          >
                            <span>Contactar equipa técnica</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Bottom Institutional Contact Card (Light Unified Surface) */}
        <div className="mt-10 bg-white rounded-[24px] p-6 sm:p-8 border border-[#E8E8ED] shadow-xs">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="space-y-2 text-left">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#F2F2F7] text-[#383B42] text-xs font-semibold">
                <ShieldCheck className="w-3.5 h-3.5 text-[#f75142]" />
                <span>Apoio Institucional — Município do Quêssua</span>
              </div>
              <h3 className="text-xl sm:text-2xl font-bold text-[#232529] tracking-tight">
                A sua escola precisa de apoio técnico ou pedagógico?
              </h3>
              <p className="text-xs sm:text-sm text-[#383B42] max-w-xl leading-relaxed">
                A equipa da Direcção Municipal da Educação do Quêssua está disponível para apoiar directores, secretários escolares e professores na utilização da plataforma Sigre.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto shrink-0">
              {onOpenDemoRequest && (
                <button
                  type="button"
                  onClick={onOpenDemoRequest}
                  className="px-5 py-3 rounded-full bg-[#f75142] hover:bg-[#f75142] text-white font-semibold text-xs sm:text-sm transition-all shadow-xs cursor-pointer flex items-center justify-center gap-2"
                >
                  <CalendarCheck className="w-4 h-4" />
                  <span>Solicitar Apoio</span>
                </button>
              )}

              {onOpenSupportModal && (
                <button
                  type="button"
                  onClick={onOpenSupportModal}
                  className="px-5 py-3 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] font-semibold text-xs sm:text-sm transition-all border border-[#E8E8ED] cursor-pointer flex items-center justify-center gap-2"
                >
                  <MessageSquare className="w-4 h-4 text-[#f75142]" />
                  <span>Falar com o Suporte</span>
                </button>
              )}
            </div>
          </div>

          <div className="mt-6 pt-5 border-t border-[#E8E8ED] flex flex-wrap items-center gap-5 text-xs text-[#6E6E73]">
            <span className="font-semibold text-[#232529]">Explorar também:</span>
            {onNavigateMaps && (
              <button onClick={onNavigateMaps} className="hover:text-[#f75142] underline cursor-pointer">
                Rede de Escolas e Rotas
              </button>
            )}
            {onNavigateMeetings && (
              <button onClick={onNavigateMeetings} className="hover:text-[#f75142] underline cursor-pointer">
                Salas Virtuais de Reunião
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
