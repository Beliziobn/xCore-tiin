import React from 'react';
import { Lock, ShieldCheck, SlidersHorizontal, Mail, EyeOff, CheckCircle2, Database, ArrowRight } from 'lucide-react';

interface PrivacyPolicyPageProps {
  onNavigateHome: () => void;
  onNavigateAbout: () => void;
  onNavigateTerms: () => void;
  onNavigateSecurity: () => void;
  onOpenSupport: () => void;
}

export const PrivacyPolicyPage: React.FC<PrivacyPolicyPageProps> = ({
  onNavigateSecurity,
}) => {
  const handleOpenCookiePreferences = () => {
    window.dispatchEvent(new CustomEvent('open-sigre-cookie-preferences'));
  };

  return (
    <div id="page-politica-privacidade" className="w-full bg-[#F2F2F7] py-8 sm:py-12 px-4 sm:px-6 lg:px-8 text-left">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Top Header Card */}
        <div className="bg-white rounded-[24px] p-6 sm:p-8 border border-[#E8E8ED] flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#F2F2F7] text-[#383B42] text-xs font-medium">
              <Lock className="w-3.5 h-3.5 text-[#f75142]" />
              <span>Conformidade com a Lei n.º 22/11 (APD Angola)</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold text-[#232529] tracking-[-0.02em]">
              Política de Privacidade SIGRE
            </h1>

            <p className="text-sm text-[#383B42] leading-relaxed">
              Tratamento transparente, lícito e protegido dos dados civis, pedagógicos e de registo de alunos, encarregados de educação e corpo docente da rede escolar de Quêssua.
            </p>

            <div className="flex flex-wrap items-center gap-3 text-xs text-[#6E6E73] font-medium">
              <span className="text-[#232529] bg-[#F2F2F7] px-3 py-1 rounded-full">
                Sem venda ou partilha comercial de dados
              </span>
              <span>Actualizado em 01/09/2026</span>
            </div>
          </div>

          <div className="flex flex-wrap md:flex-col items-stretch gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleOpenCookiePreferences}
              className="px-5 py-2.5 rounded-full bg-[#f75142] hover:brightness-95 text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Gerir Cookies</span>
            </button>
            <button
              type="button"
              onClick={onNavigateSecurity}
              className="px-5 py-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#383B42]" />
              <span>Protocolos de Segurança</span>
            </button>
          </div>
        </div>

        {/* Quadro Informativo */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="bg-white rounded-[20px] p-6 border border-[#E8E8ED] space-y-2.5">
            <div className="w-10 h-10 rounded-full bg-[#F2F2F7] text-[#232529] flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-[#232529]">Finalidade Exclusiva</h2>
            <p className="text-xs text-[#383B42] leading-relaxed">
              Todos os dados recolhidos servem unicamente para matrícula, assiduidade, aproveitamento escolar e comunicação institucional com encarregados de educação.
            </p>
          </div>

          <div className="bg-white rounded-[20px] p-6 border border-[#E8E8ED] space-y-2.5">
            <div className="w-10 h-10 rounded-full bg-[#F2F2F7] text-[#232529] flex items-center justify-center">
              <EyeOff className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-[#232529]">Protecção Reforçada a Menores</h2>
            <p className="text-xs text-[#383B42] leading-relaxed">
              As fichas escolares de crianças e adolescentes têm acesso restrito às direcções escolares e docentes autorizados, sem exposição pública indevida.
            </p>
          </div>

          <div className="bg-white rounded-[20px] p-6 border border-[#E8E8ED] space-y-2.5">
            <div className="w-10 h-10 rounded-full bg-[#F2F2F7] text-[#232529] flex items-center justify-center">
              <Database className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-[#232529]">Arquivo Histórico Escolar</h2>
            <p className="text-xs text-[#383B42] leading-relaxed">
              Pautas e notas trimestrais são conservadas para emissão de boletins, declarações e certificados curriculares oficiais.
            </p>
          </div>
        </div>

        {/* Secções Detalhadas */}
        <div className="bg-white rounded-[24px] p-6 sm:p-8 border border-[#E8E8ED] space-y-8">
          <div className="space-y-3 pb-6 border-b border-[#E8E8ED]">
            <h3 className="text-lg font-bold text-[#232529] flex items-center gap-2">
              <span className="text-[#f75142]">1.</span>
              <span>Enquadramento Legal e Agência de Protecção de Dados (APD)</span>
            </h3>
            <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
              A presente política segue a <strong>Lei n.º 22/11 de 17 de Junho</strong> (Lei da Protecção de Dados Pessoais da República de Angola) e as orientações da <strong>Agência de Protecção de Dados (APD)</strong>.
            </p>
            <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
              O responsável pelo tratamento dos dados no âmbito de cada unidade de ensino é a respectiva Direcção da Escola em coordenação com a Direcção Municipal da Educação de Quêssua, Província de Malanje.
            </p>
          </div>

          <div className="space-y-4 pb-6 border-b border-[#E8E8ED]">
            <h3 className="text-lg font-bold text-[#232529] flex items-center gap-2">
              <span className="text-[#f75142]">2.</span>
              <span>Categorias de Dados Recolhidos no SIGRE</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs sm:text-sm">
              <div className="p-4 rounded-[16px] bg-[#F2F2F7] border border-[#E8E8ED] space-y-2">
                <span className="font-semibold text-[#232529] text-sm block">A. Dados dos Alunos</span>
                <ul className="space-y-1 text-xs text-[#383B42] list-disc pl-4">
                  <li>Nome completo e fotografia de identificação escolar;</li>
                  <li>Filiação (Nome do Pai e da Mãe);</li>
                  <li>Data e local de nascimento, naturalidade e género;</li>
                  <li>Número do Bilhete de Identidade (B.I.) ou Cédula Pessoal;</li>
                  <li>Situação documental (com documento ou sem documento regularizado);</li>
                  <li>Histórico de notas trimestrais, exames e faltas.</li>
                </ul>
              </div>

              <div className="p-4 rounded-[16px] bg-[#F2F2F7] border border-[#E8E8ED] space-y-2">
                <span className="font-semibold text-[#232529] text-sm block">B. Dados dos Professores e Gestores</span>
                <ul className="space-y-1 text-xs text-[#383B42] list-disc pl-4">
                  <li>Nome completo e número de agente ou identificação civil;</li>
                  <li>Contacto telefónico e correio electrónico institucional;</li>
                  <li>Disciplina e classe sob regência (ex.: 4.ª Classe);</li>
                  <li>Horário lectivo e registos diários de assiduidade no Livro de Ponto;</li>
                  <li>Justificativos e ocorrências homologadas pela Direcção.</li>
                </ul>
              </div>
            </div>
          </div>

          <div className="space-y-3 pb-6 border-b border-[#E8E8ED]">
            <h3 className="text-lg font-bold text-[#232529] flex items-center gap-2">
              <span className="text-[#f75142]">3.</span>
              <span>Medidas Técnicas e Organizativas</span>
            </h3>
            <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
              O acesso à plataforma decorre sobre canais HTTPS cifrados e o isolamento de dados é garantido por regras de permissão por perfil e escola.
            </p>
            <div className="p-4 bg-[#F2F2F7] rounded-[16px] border border-[#E8E8ED] text-xs text-[#383B42] space-y-1.5">
              <div className="flex items-center gap-2 font-semibold text-[#232529]">
                <CheckCircle2 className="w-4 h-4 text-[#f75142]" />
                <span>Separação de acessos por unidade escolar</span>
              </div>
              <p className="leading-relaxed">
                Cada docente acede exclusivamente às suas turmas e pautas atribuídas, enquanto cada director gere apenas a sua unidade escolar.
              </p>
            </div>
          </div>

          <div className="space-y-3 pb-6 border-b border-[#E8E8ED]">
            <h3 className="text-lg font-bold text-[#232529] flex items-center gap-2">
              <span className="text-[#f75142]">4.</span>
              <span>Direitos dos Titulares de Dados</span>
            </h3>
            <ul className="space-y-1.5 text-xs sm:text-sm text-[#383B42] list-disc pl-5">
              <li>Consultar gratuitamente a exactidão dos seus dados de registo;</li>
              <li>Solicitar rectificação de dados biográficos ou filiação incorrecta;</li>
              <li>Apresentar documentos de identidade actualizados para regularizar o estado documental;</li>
              <li>Receber esclarecimentos sobre a finalidade e conservação dos dados escolares.</li>
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="text-lg font-bold text-[#232529] flex items-center gap-2">
              <span className="text-[#f75142]">5.</span>
              <span>Contacto Institucional de Protecção de Dados</span>
            </h3>
            <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
              Para exercer os seus direitos ou reportar qualquer ocorrência relacionada com a protecção de dados, contacte a Direcção Municipal da Educação de Quêssua:
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href="mailto:dmedoquessua@gmail.com"
                className="inline-flex items-center gap-2 text-xs font-medium text-[#232529] bg-[#F2F2F7] hover:bg-[#E8E8ED] px-4 py-2 rounded-full transition-colors"
              >
                <Mail className="w-4 h-4 text-[#f75142]" />
                <span>dmedoquessua@gmail.com</span>
              </a>
            </div>
          </div>
        </div>

        {/* Bottom Action */}
        <div className="bg-white rounded-[20px] p-6 border border-[#E8E8ED] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h4 className="font-bold text-[#232529] text-base">Consultar medidas de segurança técnica</h4>
            <p className="text-xs text-[#6E6E73] mt-0.5">
              Veja como funcionam o controlo de acesso por perfil e a persistência de dados na nuvem.
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateSecurity}
            className="px-5 py-2.5 rounded-full bg-[#f75142] hover:brightness-95 text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 shrink-0"
          >
            <span>Ver Segurança e Protecção</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
