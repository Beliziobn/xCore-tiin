import React from 'react';
import { ShieldCheck, Lock, KeyRound, Server, Activity, CheckCircle2 } from 'lucide-react';

interface SecurityDataProtectionPageProps {
  onNavigateHome: () => void;
  onNavigateAbout: () => void;
  onNavigateTerms: () => void;
  onNavigatePrivacy: () => void;
  onOpenSupport: () => void;
  currentUserRole?: string;
}

export const SecurityDataProtectionPage: React.FC<SecurityDataProtectionPageProps> = ({
  onNavigatePrivacy,
  onOpenSupport,
}) => {
  return (
    <div id="page-seguranca-protecao" className="w-full bg-[#F2F2F7] py-8 sm:py-12 px-4 sm:px-6 lg:px-8 text-left">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Top Header Card */}
        <div className="bg-white rounded-[24px] p-6 sm:p-8 border border-[#E8E8ED] flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#F2F2F7] text-[#383B42] text-xs font-medium">
              <ShieldCheck className="w-3.5 h-3.5 text-[#f75142]" />
              <span>Protecção de Dados Institucionais</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold text-[#232529] tracking-[-0.02em]">
              Segurança e Protecção de Dados SIGRE
            </h1>

            <p className="text-sm text-[#383B42] leading-relaxed">
              Controlo de acesso por perfil (RBAC), comunicações cifradas via HTTPS e separação rigorosa das permissões entre Administração Municipal, Direcção Escolar e Corpo Docente.
            </p>
          </div>

          <div className="flex flex-wrap md:flex-col items-stretch gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onNavigatePrivacy}
              className="px-5 py-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-[#232529] text-xs font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <Lock className="w-3.5 h-3.5 text-[#383B42]" />
              <span>Política de Privacidade</span>
            </button>
            <button
              type="button"
              onClick={onOpenSupport}
              className="px-5 py-2.5 rounded-full bg-[#f75142] hover:brightness-95 text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
            >
              <span>Contactar Suporte</span>
            </button>
          </div>
        </div>

        {/* Os 4 Pilares de Segurança Técnica (Honestos e verificáveis no código) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="bg-white rounded-[20px] p-6 border border-[#E8E8ED] space-y-3">
            <div className="w-10 h-10 rounded-full bg-[#f75142]/10 text-[#f75142] flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-[#232529]">
              1. Comunicações Cifradas em Trânsito
            </h2>
            <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
              Todas as ligações entre o navegador dos utilizadores e a base de dados em nuvem operam exclusivamente através de HTTPS/TLS, protegendo credenciais de acesso e registos académicos durante a transmissão.
            </p>
            <div className="pt-1 flex items-center gap-2 text-xs font-medium text-[#232529]">
              <CheckCircle2 className="w-4 h-4 text-[#f75142]" />
              <span>Ligação segura HTTPS obrigatória</span>
            </div>
          </div>

          <div className="bg-white rounded-[20px] p-6 border border-[#E8E8ED] space-y-3">
            <div className="w-10 h-10 rounded-full bg-[#F2F2F7] text-[#232529] flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-[#232529]">
              2. Isolamento de Permissões por Perfil (RBAC)
            </h2>
            <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
              Cada conta acede apenas às funcionalidades correspondentes ao seu cargo homologado: professores gerem as suas turmas, directores administram a sua unidade escolar e a Direcção Municipal supervisiona a rede de Quêssua.
            </p>
            <div className="pt-1 flex items-center gap-2 text-xs font-medium text-[#232529]">
              <CheckCircle2 className="w-4 h-4 text-[#f75142]" />
              <span>Validação de acesso por perfil e escola</span>
            </div>
          </div>

          <div className="bg-white rounded-[20px] p-6 border border-[#E8E8ED] space-y-3">
            <div className="w-10 h-10 rounded-full bg-[#F2F2F7] text-[#232529] flex items-center justify-center">
              <Activity className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-[#232529]">
              3. Homologação e Registo de Alterações
            </h2>
            <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
              Novas contas de directores, subdirectores e docentes requerem aprovação institucional antes da activação, mantendo a integridade dos registos escolares e das declarações oficiais emitidas.
            </p>
            <div className="pt-1 flex items-center gap-2 text-xs font-medium text-[#232529]">
              <CheckCircle2 className="w-4 h-4 text-[#f75142]" />
              <span>Fluxo formal de homologação de contas</span>
            </div>
          </div>

          <div className="bg-white rounded-[20px] p-6 border border-[#E8E8ED] space-y-3">
            <div className="w-10 h-10 rounded-full bg-[#F2F2F7] text-[#232529] flex items-center justify-center">
              <Server className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-[#232529]">
              4. Persistência em Nuvem e Exportação de Cópias
            </h2>
            <p className="text-xs sm:text-sm text-[#383B42] leading-relaxed">
              Os dados escolares são guardados de forma persistente na nuvem com sincronização em tempo real e suporte a exportação de pautas e cópias de segurança pela administração municipal.
            </p>
            <div className="pt-1 flex items-center gap-2 text-xs font-medium text-[#232529]">
              <CheckCircle2 className="w-4 h-4 text-[#f75142]" />
              <span>Sincronização contínua com a base de dados</span>
            </div>
          </div>
        </div>

        {/* Boas práticas */}
        <div className="bg-white rounded-[20px] p-6 sm:p-8 border border-[#E8E8ED] space-y-5">
          <div>
            <span className="text-xs font-semibold text-[#f75142] block mb-1">
              Boas Práticas Institucionais
            </span>
            <h2 className="text-lg sm:text-xl font-bold text-[#232529]">
              Recomendações de Segurança para os Utilizadores da Escola
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-[16px] bg-[#F2F2F7] border border-[#E8E8ED] space-y-1.5">
              <strong className="text-[#232529] block text-sm font-semibold">
                1. Proteja a sua palavra-passe
              </strong>
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                Não partilhe as suas credenciais de acesso com terceiros nem as deixe anotadas em computadores públicos.
              </p>
            </div>

            <div className="p-4 rounded-[16px] bg-[#F2F2F7] border border-[#E8E8ED] space-y-1.5">
              <strong className="text-[#232529] block text-sm font-semibold">
                2. Encerre a sessão ao sair
              </strong>
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                Em equipamentos partilhados na secretaria ou sala dos professores, termine sempre a sessão após o trabalho.
              </p>
            </div>

            <div className="p-4 rounded-[16px] bg-[#F2F2F7] border border-[#E8E8ED] space-y-1.5">
              <strong className="text-[#232529] block text-sm font-semibold">
                3. Comunique anomalias de imediato
              </strong>
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                Se detectar alterações indevidas em notas ou presenças, informe imediatamente a Direcção da Escola ou a DME de Quêssua.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
