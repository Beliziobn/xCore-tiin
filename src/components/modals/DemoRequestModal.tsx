import React, { useState } from 'react';
import { CheckCircle2, Send, ShieldCheck, GraduationCap, Phone, Mail, User, ArrowRight, School } from 'lucide-react';
import { saveQuickRequestToFirestore } from '../../utils/firestoreSync';
import { SigreAutoTextarea } from '../ui/SigreAutoTextarea';
import { ModalShell } from '../ui/SigrePrimitives';
import {
  analyzeAngolaPhone,
  analyzeEmailInput,
  autoStandardizeAngolaPhoneOnChange,
  normalizeAngolaPhoneInput,
  normalizeEmailInput,
} from '../../utils/smartFieldHelpers';
import { AngolaPhoneLiveGuide, EmailLiveGuide } from '../ui/SmartFieldGuides';

interface DemoRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStartDemoSession: (role?: 'diretor' | 'admin' | 'professor') => void;
  onOpenThankYouPage?: (details: { recipientName: string; schoolName: string; userEmail: string; referenceCode: string }) => void;
}

export const DemoRequestModal: React.FC<DemoRequestModalProps> = ({
  isOpen,
  onClose,
  onStartDemoSession,
  onOpenThankYouPage,
}) => {
  const [submitted, setSubmitted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    nome: '',
    email: '',
    telefone: '',
    escola: '',
    cargo: 'Director(a) Geral',
    numAlunos: '301 a 800 alunos',
    municipio: '',
    mensagem: '',
  });

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const emailCheck = analyzeEmailInput(formData.email, true);
    if (!emailCheck.isValid) {
      setFormError(emailCheck.error || 'Indique um endereço de e-mail válido.');
      return;
    }
    const phoneCheck = analyzeAngolaPhone(formData.telefone, true);
    if (!phoneCheck.isValid) {
      setFormError(phoneCheck.error || 'Indique um número de telefone angolano válido (+244 e 9 dígitos).');
      return;
    }
    setFormError(null);
    const normalizedPhone = phoneCheck.formatted;
    const normalizedEmail = emailCheck.normalized;

    const requestId = `inst-${Date.now()}`;
    const nowIso = new Date().toISOString();
    try {
      const existing = localStorage.getItem('ucore_demo_requests');
      const list = existing ? JSON.parse(existing) : [];
      list.push({
        ...formData,
        email: normalizedEmail,
        telefone: normalizedPhone,
        id: requestId,
        date: nowIso,
      });
      localStorage.setItem('ucore_demo_requests', JSON.stringify(list));
    } catch {}
    // Persist institutional contact request to Cloud Firestore so DME receives it across all devices
    saveQuickRequestToFirestore({
      id: requestId,
      protocolNumber: `INST-${String(Date.now()).slice(-6)}`,
      serviceType: 'outro',
      serviceTitle: `Contacto Institucional — ${formData.cargo}`,
      applicantName: formData.nome.trim() || 'Gestor Escolar',
      applicantBi: '',
      applicantPhone: normalizedPhone,
      applicantEmail: normalizedEmail,
      schoolName: formData.escola.trim() || 'Instituição de Ensino',
      municipality: formData.municipio.trim() || 'Quêssua',
      details: `${formData.numAlunos} | ${formData.mensagem.trim() || 'Pedido de apresentação institucional SIGRE.'}`,
      status: 'PENDENTE',
      createdAt: nowIso,
      updatedAt: nowIso,
    } as any).catch(() => {});
    setSubmitted(true);
  };

  const handleReset = () => {
    setSubmitted(false);
    setFormData({
      nome: '',
      email: '',
      telefone: '',
      escola: '',
      cargo: 'Director(a) Geral',
      numAlunos: '301 a 800 alunos',
      municipio: '',
      mensagem: '',
    });
    onClose();
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={handleReset}
      title={submitted ? 'Solicitação Registada com Sucesso' : 'Solicitar demonstração'}
      subtitle={
        submitted
          ? 'Enviado para a Direcção Municipal da Educação do Quêssua.'
          : 'Gestão escolar, livro de ponto, turmas e Censo Escolar num único sistema.'
      }
      icon={submitted ? <CheckCircle2 className="w-5 h-5" /> : <School className="w-5 h-5" />}
      size="md"
    >
      {!submitted ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Nome */}
            <div>
              <label className="block text-xs font-semibold text-[#383B42] mb-1.5">
                Nome Completo
              </label>
              <div className="relative">
                <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6E6E73]" />
                <input
                  type="text"
                  required
                  placeholder="Ex: Dra. Maria Santos"
                  value={formData.nome}
                  onChange={(e) => setFormData({ ...formData, nome: e.target.value })}
                  className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 bg-[#F3F5F8] ring-1 ring-[#E8E8ED] rounded-[14px] text-[16px] sm:text-sm text-[#232529] font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F] transition-all"
                />
              </div>
            </div>

            {/* Cargo */}
            <div>
              <label className="block text-xs font-semibold text-[#383B42] mb-1.5">
                Seu Cargo / Função
              </label>
              <select
                value={formData.cargo}
                onChange={(e) => setFormData({ ...formData, cargo: e.target.value })}
                className="w-full min-h-[46px] px-3.5 py-2.5 bg-[#F3F5F8] ring-1 ring-[#E8E8ED] rounded-[14px] text-[16px] sm:text-sm text-[#232529] font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F] transition-all"
              >
                <option value="Director(a) Geral">Director(a) Geral</option>
                <option value="Director(a) Pedagógico(a)">Director(a) Pedagógico(a)</option>
                <option value="Secretário(a) de Educação">Secretário(a) de Educação / SME</option>
                <option value="Coordenador(a) Pedagógico(a)">Coordenador(a) Pedagógico(a)</option>
                <option value="Secretário(a) Escolar">Secretário(a) Escolar</option>
                <option value="Professor(a)">Professor(a) / Docente</option>
                <option value="Outro">Outro Gestor Educacional</option>
              </select>
            </div>
          </div>

          {formError && (
            <p role="alert" className="text-xs font-semibold text-[#E05A4F]">
              {formError}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* E-mail */}
            <div>
              <label className="block text-xs font-semibold text-[#383B42] mb-1.5">
                E-mail Institucional
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6E6E73]" />
                <input
                  type="email"
                  required
                  placeholder="seu.email@escola.gov.ao"
                  value={formData.email}
                  onChange={(e) => {
                    setFormError(null);
                    setFormData({ ...formData, email: e.target.value });
                  }}
                  onBlur={() =>
                    setFormData((prev) => ({ ...prev, email: normalizeEmailInput(prev.email) }))
                  }
                  className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 bg-[#F3F5F8] ring-1 ring-[#E8E8ED] rounded-[14px] text-[16px] sm:text-sm text-[#232529] font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F] transition-all"
                />
              </div>
              <EmailLiveGuide
                value={formData.email}
                required
                onApplySuggestion={(nextEmail) => setFormData((prev) => ({ ...prev, email: nextEmail }))}
              />
            </div>

            {/* Telefone / WhatsApp */}
            <div>
              <label className="block text-xs font-semibold text-[#383B42] mb-1.5">
                Telefone / WhatsApp
              </label>
              <div className="relative">
                <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6E6E73]" />
                <input
                  type="tel"
                  required
                  placeholder="+244 9XX XXX XXX"
                  value={formData.telefone}
                  onChange={(e) => {
                    setFormError(null);
                    setFormData((prev) => ({
                      ...prev,
                      telefone: autoStandardizeAngolaPhoneOnChange(e.target.value, prev.telefone),
                    }));
                  }}
                  onBlur={() =>
                    setFormData((prev) => ({
                      ...prev,
                      telefone: normalizeAngolaPhoneInput(prev.telefone),
                    }))
                  }
                  className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 bg-[#F3F5F8] ring-1 ring-[#E8E8ED] rounded-[14px] text-[16px] sm:text-sm text-[#232529] font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F] transition-all"
                />
              </div>
              <AngolaPhoneLiveGuide
                value={formData.telefone}
                required
                onApplyFormatted={(formatted) => setFormData((prev) => ({ ...prev, telefone: formatted }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Nome da Escola */}
            <div>
              <label className="block text-xs font-semibold text-[#383B42] mb-1.5">
                Escola ou Rede de Ensino
              </label>
              <div className="relative">
                <School className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6E6E73]" />
                <input
                  type="text"
                  required
                  placeholder="Ex: Complexo Escolar do Quêssua"
                  value={formData.escola}
                  onChange={(e) => setFormData({ ...formData, escola: e.target.value })}
                  className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 bg-[#F3F5F8] ring-1 ring-[#E8E8ED] rounded-[14px] text-[16px] sm:text-sm text-[#232529] font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F] transition-all"
                />
              </div>
            </div>

            {/* Porte de Alunos */}
            <div>
              <label className="block text-xs font-semibold text-[#383B42] mb-1.5">
                Porte Estimado de Alunos
              </label>
              <select
                value={formData.numAlunos}
                onChange={(e) => setFormData({ ...formData, numAlunos: e.target.value })}
                className="w-full min-h-[46px] px-3.5 py-2.5 bg-[#F3F5F8] ring-1 ring-[#E8E8ED] rounded-[14px] text-[16px] sm:text-sm text-[#232529] font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F] transition-all"
              >
                <option value="Até 300 alunos">Até 300 alunos</option>
                <option value="301 a 800 alunos">301 a 800 alunos</option>
                <option value="801 a 1.500 alunos">801 a 1.500 alunos</option>
                <option value="Mais de 1.500 alunos">Mais de 1.500 alunos (Rede Municipal)</option>
              </select>
            </div>
          </div>

          {/* Mensagem Opcional */}
          <div>
            <label className="block text-xs font-semibold text-[#383B42] mb-1.5">
              Observações ou Necessidade Prioritária (opcional)
            </label>
            <SigreAutoTextarea
              minRows={2}
              placeholder="Ex: Precisamos de organizar o livro de ponto dos professores e automatizar boletins de notas."
              value={formData.mensagem}
              onChange={(e) => setFormData({ ...formData, mensagem: e.target.value })}
              className="w-full px-3.5 py-2.5 bg-[#F3F5F8] ring-1 ring-[#E8E8ED] rounded-[14px] text-[16px] sm:text-sm text-[#232529] font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E05A4F] transition-all"
            />
          </div>

          {/* Submit Button */}
          <div className="pt-2">
            <button
              type="submit"
              className="w-full min-h-[48px] py-3 px-6 rounded-full bg-[#E05A4F] hover:brightness-95 text-white shadow-[var(--shadow-soft-cta)] font-bold text-xs sm:text-sm active:scale-98 transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>Enviar Solicitação de Demonstração</span>
            </button>
          </div>

          {/* Institutional Access */}
          <div className="pt-3 border-t border-[#E8E8ED] flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
            <span className="text-xs text-[#6E6E73]">
              Já possui conta homologada pela DME ou escola?
            </span>
            <button
              type="button"
              onClick={() => {
                handleReset();
                onStartDemoSession('diretor');
              }}
              className="min-h-[44px] sm:min-h-0 px-2 text-xs font-bold text-[#232529] hover:text-[#E05A4F] cursor-pointer inline-flex items-center gap-1 transition-colors"
            >
              <span>Entrar no Portal Institucional</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </form>
      ) : (
        /* Confirmation State */
        <div className="py-4 text-center animate-in zoom-in-95 duration-200">
          <div className="w-16 h-16 rounded-[20px] bg-[#E05A4F]/10 text-[#E05A4F] flex items-center justify-center mx-auto mb-4">
            <CheckCircle2 className="w-8 h-8" />
          </div>

          <h3 className="text-2xl font-bold text-[#232529] mb-2">
            Obrigado, {formData.nome.split(' ')[0] || 'Gestor'}!
          </h3>
          <p className="text-sm text-[#6E6E73] max-w-md mx-auto leading-relaxed">
            O pedido da instituição <strong className="text-[#232529]">{formData.escola || 'sua escola'}</strong> foi enviado para a Direcção Municipal da Educação do Quêssua.
          </p>

          <div className="mt-6 p-5 bg-[#F8F9FA] rounded-[20px] ring-1 ring-[#E8E8ED] text-left max-w-md mx-auto">
            <div className="flex items-center gap-2 text-xs font-bold text-[#232529] mb-2">
              <ShieldCheck className="w-4 h-4 text-[#E05A4F]" />
              <span>Acesso Oficial ao SIGRE:</span>
            </div>
            <p className="text-xs text-[#6E6E73] mb-4 leading-relaxed">
              Para entrar no painel da escola ou submeter o seu registo oficial para homologação, utilize o acesso autenticado.
            </p>

            <button
              type="button"
              onClick={() => {
                handleReset();
                onStartDemoSession('diretor');
              }}
              className="w-full py-3 px-4 rounded-full bg-[#E05A4F] hover:brightness-95 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer mb-2.5"
            >
              <GraduationCap className="w-4 h-4 text-white" />
              <span>Entrar ou Criar Conta Oficial</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            {onOpenThankYouPage && (
              <button
                type="button"
                onClick={() => {
                  const recipient = formData.nome || 'Gestor Escolar';
                  const school = formData.escola || 'Instituição de Ensino';
                  const email = formData.email || 'contacto@escola.ao';
                  const ref = `DEMO-${Math.floor(100000 + Math.random() * 900000)}`;
                  handleReset();
                  onOpenThankYouPage({
                    recipientName: recipient,
                    schoolName: school,
                    userEmail: email,
                    referenceCode: ref,
                  });
                }}
                className="w-full py-2.5 px-4 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4 text-[#232529]" />
                <span>Ver Comprovativo Oficial (Página de Obrigado)</span>
              </button>
            )}
          </div>

          <div className="mt-5">
            <button
              type="button"
              onClick={handleReset}
              className="text-xs font-semibold text-[#6E6E73] hover:text-[#232529] cursor-pointer"
            >
              Voltar à página inicial
            </button>
          </div>
        </div>
      )}
    </ModalShell>
  );
};

