import React, { useState } from 'react';
import {
  FileText,
  Scale,
  AlertTriangle,
  Printer,
  HelpCircle,
  ArrowRight,
} from 'lucide-react';

interface TermsOfUsePageProps {
  onNavigateHome: () => void;
  onNavigateAbout: () => void;
  onNavigatePrivacy: () => void;
  onNavigateSecurity: () => void;
  onOpenSupport: () => void;
}

export const TermsOfUsePage: React.FC<TermsOfUsePageProps> = ({
  onNavigateAbout,
  onNavigatePrivacy,
  onNavigateSecurity,
  onOpenSupport,
}) => {
  const [activeSection, setActiveSection] = useState<string>('clausula-1');

  const scrollToClause = (id: string) => {
    setActiveSection(id);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div id="page-termos-utilizacao" className="w-full bg-[#F2F2F7] py-8 sm:py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Top Header Card */}
        <div className="bg-white rounded-[24px] p-8 sm:p-10 border border-[#E8E8ED] shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl text-left">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#F2F2F7] text-[#f75142] border border-[#f75142]/20 text-xs font-semibold">
              <Scale className="w-3.5 h-3.5" />
              <span>Documento Jurídico e Regulamentar</span>
            </div>

            <h1 className="text-3xl sm:text-4xl font-bold text-[#232529] tracking-tight">
              Termos de Utilização <span className="text-[#f75142]">Sigre</span>
            </h1>

            <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
              Normas que regulam o acesso institucional, as obrigações pedagógicas, o sigilo profissional de credenciais e a escrituração oficial no sistema de gestão escolar do Município do Quêssua.
            </p>

            <div className="flex flex-wrap items-center gap-4 text-xs text-[#6E6E73] font-medium">
              <span>Versão 2.4</span>
              <span>Vigência Ano Lectivo 2026</span>
              <span className="text-[#232529] font-semibold">Em Conformidade com o MED</span>
            </div>
          </div>

          <div className="flex flex-wrap md:flex-col items-stretch gap-2.5 shrink-0">
            <button
              onClick={handlePrint}
              className="px-4 py-2.5 rounded-full border border-[#E8E8ED] bg-white hover:bg-[#F2F2F7] text-[#232529] text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
              title="Imprimir documento oficial"
            >
              <Printer className="w-4 h-4 text-[#383B42]" />
              <span>Imprimir Termos</span>
            </button>
            <button
              onClick={onOpenSupport}
              className="px-4 py-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
            >
              <HelpCircle className="w-4 h-4 text-[#f75142]" />
              <span>Dúvidas Jurídicas</span>
            </button>
          </div>
        </div>

        {/* Layout with Quick Navigation Sidebar and Clauses Content */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white rounded-[20px] p-5 border border-[#E8E8ED] shadow-xs sticky top-24 space-y-3 text-left">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#232529] flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#f75142]" />
                <span>Índice das Cláusulas</span>
              </h3>

              <nav className="space-y-1 text-xs">
                {[
                  { id: 'clausula-1', title: '1. Objecto e Aceitação' },
                  { id: 'clausula-2', title: '2. Credenciais e Acesso Nominal' },
                  { id: 'clausula-3', title: '3. Fé Pública do Livro de Ponto' },
                  { id: 'clausula-4', title: '4. Pautas e Avaliações' },
                  { id: 'clausula-5', title: '5. Protecção de Dados de Menores' },
                  { id: 'clausula-6', title: '6. Sanções e Revogação' },
                  { id: 'clausula-7', title: '7. Legislação e Foro Aplicável' },
                ].map((item) => (
                  <button
                    key={item.id}
                    onClick={() => scrollToClause(item.id)}
                    className={`w-full text-left px-3.5 py-2 rounded-full transition-colors cursor-pointer block font-medium ${
                      activeSection === item.id
                        ? 'bg-[#f75142] text-white font-semibold'
                        : 'text-[#383B42] hover:bg-[#F2F2F7] hover:text-[#232529]'
                    }`}
                  >
                    {item.title}
                  </button>
                ))}
              </nav>

              <div className="pt-3 border-t border-[#E8E8ED] text-[11px] text-[#6E6E73] space-y-2">
                <p>
                  Ao aceder com as suas credenciais, o utilizador concorda com estas condições de uso institucional.
                </p>
                <button
                  onClick={onNavigatePrivacy}
                  className="text-[#f75142] font-semibold hover:underline block cursor-pointer"
                >
                  Ver Política de Privacidade →
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-8 space-y-5 text-left">
            <div id="clausula-1" className="bg-white rounded-[20px] p-6 sm:p-8 border border-[#E8E8ED] shadow-xs space-y-3 scroll-mt-24">
              <h3 className="text-lg font-bold text-[#232529]">1. Objecto e Âmbito de Aplicação</h3>
              <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
                Estes Termos de Utilização regulam o fornecimento, a administração e a operação do sistema digital <strong>Sigre</strong> para a rede de ensino do Município do Quêssua, em Angola. Aplicam-se a Directores de Escola, Subdirectores Pedagógicos e Administrativos, Professores, Secretários Escolares e Técnicos da Direcção Municipal da Educação.
              </p>
              <div className="p-3.5 bg-[#F2F2F7] rounded-[14px] border border-[#E8E8ED] text-xs text-[#383B42]">
                O acesso à plataforma é estritamente institucional e vinculado ao exercício de funções docentes ou de administração escolar devidamente homologadas.
              </div>
            </div>

            <div id="clausula-2" className="bg-white rounded-[20px] p-6 sm:p-8 border border-[#E8E8ED] shadow-xs space-y-3 scroll-mt-24">
              <h3 className="text-lg font-bold text-[#232529]">2. Credenciais, Sigilo e Princípio do Acesso Nominal</h3>
              <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
                As credenciais de autenticação (correio electrónico institucional e palavra-passe) são estritamente pessoais e intransmissíveis.
              </p>
              <ul className="space-y-2 text-xs sm:text-sm text-[#383B42] list-disc pl-5">
                <li>
                  <strong className="text-[#232529]">Inviolabilidade de Perfis:</strong> É proibido ceder, emprestar ou utilizar credenciais de outros colaboradores para lançar faltas, pautas ou assinar termos de presença.
                </li>
                <li>
                  <strong className="text-[#232529]">Separação de Papéis:</strong> As permissões de visualização e edição limitam-se ao âmbito do cargo formalmente validado no sistema.
                </li>
                <li>
                  <strong className="text-[#232529]">Comunicação de Extravio:</strong> Em caso de suspeita de comprometimento da palavra-passe, o docente ou director deve informar de imediato a Direcção Municipal para redefinição preventiva.
                </li>
              </ul>
            </div>

            <div id="clausula-3" className="bg-white rounded-[20px] p-6 sm:p-8 border border-[#E8E8ED] shadow-xs space-y-3 scroll-mt-24">
              <h3 className="text-lg font-bold text-[#232529]">3. Fé Pública do Livro de Ponto e Registos de Presença</h3>
              <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
                O Livro de Ponto Docente electrónico disponibilizado pelo Sigre constitui registo administrativo oficial da unidade escolar. Os lançamentos efectuados pelos docentes e homologados pelos directores servem de comprovativo para efeitos de efectividade laboral.
              </p>
              <div className="p-4 bg-[#F2F2F7] border border-[#f75142]/20 rounded-[14px] text-xs text-[#232529] flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#f75142] shrink-0 mt-0.5" />
                <span>
                  A adulteração de horários, simulação de presenças ou homologação indevida de dias não trabalhados constitui infracção disciplinar, sujeita a procedimento administrativo nos termos do Estatuto dos Agentes da Educação.
                </span>
              </div>
            </div>

            <div id="clausula-4" className="bg-white rounded-[20px] p-6 sm:p-8 border border-[#E8E8ED] shadow-xs space-y-3 scroll-mt-24">
              <h3 className="text-lg font-bold text-[#232529]">4. Pautas Curriculares, Notas e Fecho de Trimestre</h3>
              <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
                Os professores titulares são responsáveis pela fidelidade das avaliações e provas lançadas no sistema. Uma vez validada e homologada a pauta final pela Direcção da Escola, qualquer rectificação deve ser justificada e autorizada pela Subdirecção Pedagógica.
              </p>
            </div>

            <div id="clausula-5" className="bg-white rounded-[20px] p-6 sm:p-8 border border-[#E8E8ED] shadow-xs space-y-3 scroll-mt-24">
              <h3 className="text-lg font-bold text-[#232529]">5. Protecção de Dados de Menores e Confidencialidade</h3>
              <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
                Todos os dados pessoais de alunos, bilhetes de identidade, cédulas pessoais, fichas de saúde e dados de encarregados de educação destinam-se exclusivamente à gestão pedagógica e administrativa da rede escolar. É proibida a divulgação pública não autorizada de fichas de estudantes.
              </p>
            </div>

            <div id="clausula-6" className="bg-white rounded-[20px] p-6 sm:p-8 border border-[#E8E8ED] shadow-xs space-y-3 scroll-mt-24">
              <h3 className="text-lg font-bold text-[#232529]">6. Suspensão de Acesso e Sanções</h3>
              <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
                A Direcção Municipal da Educação reserva-se o direito de suspender cautelarmente o acesso de qualquer conta que evidencie utilização indevida ou tentativa de violar as regras de permissão da rede escolar.
              </p>
            </div>

            <div id="clausula-7" className="bg-white rounded-[20px] p-6 sm:p-8 border border-[#E8E8ED] shadow-xs space-y-3 scroll-mt-24">
              <h3 className="text-lg font-bold text-[#232529]">7. Legislação Aplicável e Foro</h3>
              <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
                Estes Termos são regidos pelo ordenamento jurídico da República de Angola. Para a resolução de quaisquer litígios decorrentes da interpretação ou execução deste instrumento, é competente a Comarca Judicial da Província de Malanje.
              </p>
            </div>
          </div>
        </div>

        {/* Bottom Navigation Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          <button
            onClick={onNavigateAbout}
            className="p-5 bg-white rounded-[20px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] hover:border-[#f75142]/40 shadow-xs text-left group transition-all cursor-pointer"
          >
            <span className="text-xs text-[#f75142] font-semibold block mb-1">Módulo Institucional</span>
            <div className="font-bold text-[#232529] text-sm group-hover:text-[#f75142] flex items-center justify-between">
              <span>Sobre a Plataforma</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </button>

          <button
            onClick={onNavigatePrivacy}
            className="p-5 bg-white rounded-[20px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] hover:border-[#f75142]/40 shadow-xs text-left group transition-all cursor-pointer"
          >
            <span className="text-xs text-[#6E6E73] font-semibold block mb-1">Privacidade Escolar</span>
            <div className="font-bold text-[#232529] text-sm group-hover:text-[#f75142] flex items-center justify-between">
              <span>Política de Privacidade</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </button>

          <button
            onClick={onNavigateSecurity}
            className="p-5 bg-white rounded-[20px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] hover:border-[#f75142]/40 shadow-xs text-left group transition-all cursor-pointer"
          >
            <span className="text-xs text-[#6E6E73] font-semibold block mb-1">Segurança e Auditoria</span>
            <div className="font-bold text-[#232529] text-sm group-hover:text-[#f75142] flex items-center justify-between">
              <span>Segurança e Protecção</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </button>
        </div>
      </div>
    </div>
  );
};
