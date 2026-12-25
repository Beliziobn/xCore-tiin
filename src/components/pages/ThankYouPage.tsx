import React from 'react';
import {
  CheckCircle2,
  Home,
  FileCheck,
  Calendar,
  Clock,
  Sparkles,
  Printer,
  ShieldCheck,
  Video,
  Mail,
} from 'lucide-react';

export interface ThankYouPageProps {
  onNavigateHome: () => void;
  onNavigateCases?: () => void;
  onNavigateMeetings?: () => void;
  title?: string;
  subtitle?: string;
  type?: 'enrollment' | 'school-registration' | 'contact' | 'support' | 'general';
  referenceCode?: string;
  recipientName?: string;
  userEmail?: string;
  schoolName?: string;
}

export const ThankYouPage: React.FC<ThankYouPageProps> = ({
  onNavigateHome,
  onNavigateMeetings,
  title,
  subtitle,
  type = 'general',
  referenceCode,
  recipientName,
  userEmail,
  schoolName,
}) => {
  const protocol =
    referenceCode ||
    `SIGRE-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;

  const currentDate = new Date().toLocaleDateString('pt-AO', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  const currentTime = new Date().toLocaleTimeString('pt-AO', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const getDynamicContent = () => {
    switch (type) {
      case 'school-registration':
        return {
          badge: 'Registo Institucional Submetido',
          defaultTitle: 'Registo Escolar Recebido no Sigre',
          defaultSubtitle:
            'A solicitação da sua instituição de ensino foi encaminhada à Direcção Municipal da Educação do Quêssua.',
          steps: [
            {
              step: '01',
              title: 'Validação Documental',
              desc: 'A equipa técnica da Direcção Municipal verificará os dados institucionais e da direcção.',
            },
            {
              step: '02',
              title: 'Configuração da Unidade',
              desc: 'Após validação, o acesso institucional fica associado à escola correspondente no portal.',
            },
            {
              step: '03',
              title: 'Activação Operacional',
              desc: 'Início do registo de professores, turmas, presenças e pautas trimestrais.',
            },
          ],
        };
      case 'enrollment':
        return {
          badge: 'Inscrição Submetida',
          defaultTitle: 'Inscrição Escolar Recebida',
          defaultSubtitle:
            'Os dados do estudante foram registados para análise da Secretaria Escolar. Guarde o protocolo de acompanhamento.',
          steps: [
            {
              step: '01',
              title: 'Conferência de Vagas',
              desc: 'A Direcção Pedagógica confirmará a disponibilidade na turma e turno solicitados.',
            },
            {
              step: '02',
              title: 'Homologação da Matrícula',
              desc: 'Validação dos documentos e atribuição do número de processo escolar.',
            },
            {
              step: '03',
              title: 'Acompanhamento Escolar',
              desc: 'Consulta do estado da matrícula e emissão do boletim pela secretaria da escola.',
            },
          ],
        };
      case 'support':
      case 'contact':
        return {
          badge: 'Pedido Registado',
          defaultTitle: 'Mensagem Enviada com Sucesso',
          defaultSubtitle:
            'A sua solicitação foi encaminhada para a equipa de apoio técnico e pedagógico da DME do Quêssua.',
          steps: [
            {
              step: '01',
              title: 'Triagem Técnica',
              desc: 'Registo do pedido e encaminhamento para a secção responsável.',
            },
            {
              step: '02',
              title: 'Análise e Verificação',
              desc: 'Verificação dos dados na base institucional da rede municipal.',
            },
            {
              step: '03',
              title: 'Resposta Institucional',
              desc: 'Retorno através do correio electrónico ou contacto indicado no pedido.',
            },
          ],
        };
      default:
        return {
          badge: 'Confirmação Oficial',
          defaultTitle: 'Registo Confirmado',
          defaultSubtitle:
            'A operação foi concluída no Sistema Integrado de Gestão Escolar do Município do Quêssua.',
          steps: [
            {
              step: '01',
              title: 'Recepção no Sistema',
              desc: 'O registo foi gravado com código de referência institucional.',
            },
            {
              step: '02',
              title: 'Sincronização',
              desc: 'Os dados ficam disponíveis nos módulos autorizados da plataforma.',
            },
            {
              step: '03',
              title: 'Acompanhamento',
              desc: 'Pode consultar o estado do processo no painel da sua conta.',
            },
          ],
        };
    }
  };

  const content = getDynamicContent();
  const pageTitle = title || content.defaultTitle;
  const pageSubtitle = subtitle || content.defaultSubtitle;

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      id="sigre-thank-you-page"
      className="min-h-[82vh] bg-[#F2F2F7] text-[#232529] py-12 px-4 sm:px-6 lg:px-8 flex flex-col justify-between"
    >
      <div className="max-w-4xl mx-auto w-full">
        {/* Header */}
        <div className="text-left space-y-3 mb-8">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#F2F2F7] text-[#f75142] border border-[#f75142]/20 text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{content.badge}</span>
          </div>

          <h1 className="text-3xl sm:text-4xl font-bold text-[#232529] tracking-tight flex items-center gap-3">
            <CheckCircle2 className="w-8 h-8 text-[#f75142] shrink-0" />
            <span>{pageTitle}</span>
          </h1>

          <p className="text-sm sm:text-base text-[#383B42] max-w-2xl leading-relaxed">
            {pageSubtitle}
          </p>
        </div>

        {/* Official Voucher / Protocol Card */}
        <div className="bg-white rounded-[24px] shadow-[var(--shadow-soft-card)] ring-1 ring-[#232529]/[0.04] shadow-xs p-6 sm:p-8 relative overflow-hidden text-left">
          <div className="absolute top-0 left-0 right-0 h-1 bg-[#f75142]" />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#E8E8ED]">
            <div>
              <span className="text-[11px] font-semibold text-[#6E6E73] uppercase tracking-wider block">
                Comprovativo Oficial de Envio
              </span>
              <div className="text-lg font-bold text-[#232529] font-mono mt-0.5">
                {protocol}
              </div>
            </div>

            <button
              type="button"
              id="thank-you-print-btn"
              onClick={handlePrint}
              className="px-4 py-2 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer self-start sm:self-auto"
              title="Imprimir comprovativo"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir Recibo</span>
            </button>
          </div>

          {/* Details Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-6 text-xs sm:text-sm border-b border-[#E8E8ED]">
            <div className="flex items-start gap-3">
              <Calendar className="w-4 h-4 text-[#6E6E73] mt-0.5 shrink-0" />
              <div>
                <span className="text-[#6E6E73] block text-[11px]">Data de Submissão</span>
                <strong className="text-[#232529] font-semibold font-mono">{currentDate}</strong>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Clock className="w-4 h-4 text-[#6E6E73] mt-0.5 shrink-0" />
              <div>
                <span className="text-[#6E6E73] block text-[11px]">Hora Oficial de Angola</span>
                <strong className="text-[#232529] font-semibold font-mono">{currentTime} (WAT)</strong>
              </div>
            </div>

            {recipientName && (
              <div className="flex items-start gap-3">
                <FileCheck className="w-4 h-4 text-[#6E6E73] mt-0.5 shrink-0" />
                <div>
                  <span className="text-[#6E6E73] block text-[11px]">Nome do Solicitante</span>
                  <strong className="text-[#232529] font-semibold">{recipientName}</strong>
                </div>
              </div>
            )}

            {schoolName && (
              <div className="flex items-start gap-3">
                <FileCheck className="w-4 h-4 text-[#6E6E73] mt-0.5 shrink-0" />
                <div>
                  <span className="text-[#6E6E73] block text-[11px]">Instituição / Escola</span>
                  <strong className="text-[#232529] font-semibold">{schoolName}</strong>
                </div>
              </div>
            )}

            {userEmail && (
              <div className="flex items-start gap-3 sm:col-span-2">
                <Mail className="w-4 h-4 text-[#6E6E73] mt-0.5 shrink-0" />
                <div>
                  <span className="text-[#6E6E73] block text-[11px]">Correio Electrónico</span>
                  <strong className="text-[#232529] font-semibold">{userEmail}</strong>
                </div>
              </div>
            )}
          </div>

          {/* Next Steps */}
          <div className="pt-6">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#232529] mb-4 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#f75142]" />
              <span>Próximas Etapas</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {content.steps.map((item, index) => (
                <div
                  key={index}
                  className="bg-[#F2F2F7] rounded-[16px] p-4 border border-[#E8E8ED]"
                >
                  <span className="text-xs font-bold text-[#f75142] font-mono mb-1 block">
                    Etapa {item.step}
                  </span>
                  <h4 className="text-xs font-bold text-[#232529] mb-1">{item.title}</h4>
                  <p className="text-[11px] text-[#6E6E73] leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <button
            type="button"
            id="thank-you-btn-home"
            onClick={onNavigateHome}
            className="px-6 py-3 rounded-full bg-[#f75142] hover:bg-[#f75142] text-white text-xs sm:text-sm font-semibold shadow-xs transition-all flex items-center gap-2 cursor-pointer"
          >
            <Home className="w-4 h-4" />
            <span>Voltar à Página Principal</span>
          </button>

          {onNavigateMeetings && (
            <button
              type="button"
              id="thank-you-btn-meetings"
              onClick={onNavigateMeetings}
              className="px-6 py-3 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] border border-[#E8E8ED] text-[#232529] text-xs sm:text-sm font-semibold transition-all flex items-center gap-2 cursor-pointer"
            >
              <Video className="w-4 h-4 text-[#f75142]" />
              <span>Salas de Reunião Sigre</span>
            </button>
          )}
        </div>

        {/* Support notification banner */}
        <div className="mt-8 p-4 rounded-[20px] bg-white border border-[#E8E8ED] text-[#232529] text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div>
            <strong>Precisa de alterar alguma informação deste envio?</strong>
            <p className="text-[11px] text-[#6E6E73] mt-0.5">
              Contacte a Direcção Municipal da Educação do Quêssua através de{' '}
              <code className="font-mono text-[#232529]">dmedoquessua@gmail.com</code> mencionando o protocolo{' '}
              <span className="font-bold font-mono text-[#232529]">{protocol}</span>.
            </p>
          </div>
          <span className="text-[11px] font-semibold px-3 py-1 rounded-full bg-[#F2F2F7] text-[#383B42] shrink-0">
            DME Quêssua
          </span>
        </div>
      </div>
    </div>
  );
};
