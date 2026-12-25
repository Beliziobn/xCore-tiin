import React from 'react';
import {
  ShieldCheck,
  Sparkles,
  Target,
  Building2,
  CheckCircle2,
  Award,
  Lock,
  FileText,
} from 'lucide-react';

interface AboutPlatformPageProps {
  onNavigateHome: () => void;
  onNavigateTerms: () => void;
  onNavigatePrivacy: () => void;
  onNavigateSecurity: () => void;
  onOpenSupport: () => void;
  onOpenGetStarted: () => void;
  isLoggedIn?: boolean;
}

export const AboutPlatformPage: React.FC<AboutPlatformPageProps> = ({
  onNavigateTerms,
  onNavigatePrivacy,
  onNavigateSecurity,
}) => {
  return (
    <div id="page-sobre-plataforma" className="w-full bg-[#F2F2F7] py-8 sm:py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Top Header Card */}
        <div className="bg-white rounded-[24px] p-8 sm:p-10 border border-[#E8E8ED] shadow-xs relative overflow-hidden">
          <div className="relative z-10 space-y-4 max-w-3xl text-left">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#F2F2F7] text-[#f75142] border border-[#f75142]/20 text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Plataforma Oficial de Gestão Escolar</span>
            </div>

            <h1 className="text-3xl sm:text-4xl font-bold text-[#232529] tracking-tight leading-tight">
              Sobre a Plataforma <span className="text-[#f75142]">Sigre</span>
            </h1>

            <p className="text-base sm:text-lg text-[#383B42] leading-relaxed font-normal">
              O <strong className="text-[#232529]">Sigre</strong> é o sistema integrado de gestão e modernização escolar utilizado pela Direcção Municipal da Educação do Quêssua para unificar directores, professores, secretarias escolares e equipa municipal num único ambiente digital seguro e transparente.
            </p>

            <div className="pt-2 flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#383B42] bg-[#F2F2F7] px-3.5 py-1.5 rounded-full border border-[#E8E8ED]">
                <Building2 className="w-3.5 h-3.5 text-[#f75142]" />
                Município do Quêssua, Malanje
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#383B42] bg-[#F2F2F7] px-3.5 py-1.5 rounded-full border border-[#E8E8ED]">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#f75142]" />
                Ano Lectivo 2026
              </span>
            </div>
          </div>
        </div>

        {/* Missão, Visão e Valores */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white rounded-[20px] p-6 sm:p-7 border border-[#E8E8ED] shadow-xs space-y-3 text-left">
            <div className="w-11 h-11 rounded-[14px] bg-[#F2F2F7] text-[#f75142] flex items-center justify-center border border-[#f75142]/15">
              <Target className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-bold text-[#232529] tracking-tight">Nossa Missão</h3>
            <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
              Reduzir a burocracia manual nas escolas do Município do Quêssua, proporcionando aos docentes mais tempo para o ensino e aos gestores dados reais e actualizados para decisões pedagógicas rigorosas.
            </p>
          </div>

          <div className="bg-white rounded-[20px] p-6 sm:p-7 border border-[#E8E8ED] shadow-xs space-y-3 text-left">
            <div className="w-11 h-11 rounded-[14px] bg-[#f75142] text-white flex items-center justify-center">
              <Award className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-bold text-[#232529] tracking-tight">Nossa Visão</h3>
            <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
              Consolidar um padrão moderno de gestão educativa na província de Malanje, conectando cada escola da rede municipal do Quêssua com transparência, rigor e equidade.
            </p>
          </div>

          <div className="bg-white rounded-[20px] p-6 sm:p-7 border border-[#E8E8ED] shadow-xs space-y-3 text-left">
            <div className="w-11 h-11 rounded-[14px] bg-[#F2F2F7] text-[#232529] flex items-center justify-center border border-[#E8E8ED]">
              <ShieldCheck className="w-5 h-5 text-[#f75142]" />
            </div>
            <h3 className="text-lg font-bold text-[#232529] tracking-tight">Nossos Valores</h3>
            <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
              Transparência pública, integridade de dados civis e académicos de menores, rigor no cumprimento dos calendários lectivos e valorização contínua da carreira docente.
            </p>
          </div>
        </div>

        {/* Pilares Funcionais da Plataforma */}
        <div className="bg-white rounded-[24px] p-8 sm:p-10 border border-[#E8E8ED] shadow-xs space-y-8 text-left">
          <div>
            <span className="text-xs font-semibold uppercase tracking-widest text-[#f75142] block mb-1">
              Arquitectura de Soluções
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-[#232529] tracking-tight">
              Os 4 Pilares Centrais do Sistema Sigre
            </h2>
            <p className="text-sm text-[#383B42] mt-2 max-w-2xl">
              Cada módulo foi estruturado para responder à realidade operacional das escolas municipais:
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-5 rounded-[18px] bg-[#F2F2F7] border border-[#E8E8ED] space-y-2.5">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-[#F2F2F7] text-[#f75142] border border-[#f75142]/20 flex items-center justify-center font-mono font-bold text-xs">
                  01
                </div>
                <h4 className="font-bold text-[#232529] text-base">Livro de Ponto e Efectividade Docente</h4>
              </div>
              <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
                Controlo diário da assiduidade docente com registo de presenças, justificativos de faltas e homologação directa pela Direcção Escolar.
              </p>
            </div>

            <div className="p-5 rounded-[18px] bg-[#F2F2F7] border border-[#E8E8ED] space-y-2.5">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-[#F2F2F7] text-[#f75142] border border-[#f75142]/20 flex items-center justify-center font-mono font-bold text-xs">
                  02
                </div>
                <h4 className="font-bold text-[#232529] text-base">Censo Discente e Regularização Documental</h4>
              </div>
              <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
                Fichas completas com acompanhamento de alunos com Bilhete de Identidade ou Cédula Pessoal e identificação de estudantes pendentes de registo civil.
              </p>
            </div>

            <div className="p-5 rounded-[18px] bg-[#F2F2F7] border border-[#E8E8ED] space-y-2.5">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-[#F2F2F7] text-[#f75142] border border-[#f75142]/20 flex items-center justify-center font-mono font-bold text-xs">
                  03
                </div>
                <h4 className="font-bold text-[#232529] text-base">Pauta Curricular e Rendimento Escolar</h4>
              </div>
              <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
                Lançamento de notas por trimestre (MAC, NPT e Médias), cálculo automático de aproveitamento e geração de mini-pautas e pautas finais em formato oficial.
              </p>
            </div>

            <div className="p-5 rounded-[18px] bg-[#F2F2F7] border border-[#E8E8ED] space-y-2.5">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-[#F2F2F7] text-[#f75142] border border-[#f75142]/20 flex items-center justify-center font-mono font-bold text-xs">
                  04
                </div>
                <h4 className="font-bold text-[#232529] text-base">Governação Multinível com Regras de Acesso</h4>
              </div>
              <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
                Separação rigorosa de atribuições: a Direcção Municipal supervisiona toda a rede, Directores gerem a sua unidade escolar e Professores gerem exclusivamente as suas turmas.
              </p>
            </div>
          </div>
        </div>

        {/* Quadro Institucional de Governança (Light Surface) */}
        <div className="bg-white rounded-[24px] p-8 sm:p-10 border border-[#E8E8ED] shadow-xs space-y-6 text-left">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <span className="text-[11px] uppercase font-semibold tracking-widest text-[#f75142]">
                Institucional e Regulatório
              </span>
              <h3 className="text-2xl font-bold text-[#232529] mt-1">
                Alinhamento com o Sistema Nacional de Ensino
              </h3>
            </div>
            <div className="px-4 py-2 rounded-full bg-[#F2F2F7] border border-[#E8E8ED] text-xs font-medium text-[#383B42] self-start">
              Lei de Bases do Sistema de Educação de Angola
            </div>
          </div>

          <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed max-w-3xl">
            A plataforma <strong className="text-[#232529]">Sigre</strong> é parametrizada de acordo com o calendário oficial e normas técnico-pedagógicas vigentes na República de Angola. Os relatórios de pauta, efectividade e registo de professores seguem os modelos oficiais exigidos pelas Direcções Municipais e Gabinetes Provinciais da Educação.
          </p>
        </div>

        {/* Links Rápidos Legais */}
        <div className="bg-white rounded-[24px] p-6 sm:p-8 border border-[#E8E8ED] shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="text-left">
            <h4 className="font-bold text-[#232529] text-lg">Consulte os Documentos Oficiais Sigre</h4>
            <p className="text-xs sm:text-sm text-[#6E6E73] mt-0.5">
              Conheça as normas de utilização, a política de privacidade e os procedimentos de protecção de dados.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
            <button
              onClick={onNavigateTerms}
              className="px-4 py-2.5 rounded-full border border-[#E8E8ED] bg-white hover:bg-[#F2F2F7] text-[#232529] text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <FileText className="w-3.5 h-3.5 text-[#f75142]" />
              <span>Termos de Utilização</span>
            </button>
            <button
              onClick={onNavigatePrivacy}
              className="px-4 py-2.5 rounded-full border border-[#E8E8ED] bg-white hover:bg-[#F2F2F7] text-[#232529] text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5 text-[#383B42]" />
              <span>Política de Privacidade</span>
            </button>
            <button
              onClick={onNavigateSecurity}
              className="px-5 py-2.5 rounded-full bg-[#f75142] hover:bg-[#f75142] text-white text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 shadow-xs"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Segurança e Protecção de Dados</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
