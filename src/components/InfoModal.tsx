import React, { useState } from 'react';
import { Mail, MapPin, Phone, User, CheckCircle, LogOut, MessageSquare } from 'lucide-react';
import type { UserAccount } from '../types';
import { ProfilePhotoUploader } from './ProfilePhotoUploader';
import { ModalShell, StatusPill } from './ui/SigrePrimitives';

export type InfoModalType = 'about' | 'terms' | 'support' | 'profile' | null;

interface InfoModalProps {
  type: InfoModalType;
  onClose: () => void;
  currentUser?: UserAccount | null;
  onLogout?: () => void;
  onOpenGetStarted?: () => void;
  onOpenChat?: () => void;
}

export const InfoModal: React.FC<InfoModalProps> = ({
  type,
  onClose,
  currentUser,
  onLogout,
  onOpenGetStarted,
  onOpenChat,
}) => {
  const [userAvatar, setUserAvatar] = useState<string | null>(() => {
    try {
      return localStorage.getItem('ucore_user_avatar');
    } catch {
      return null;
    }
  });

  if (!type) return null;

  const modalTitle =
    type === 'about'
      ? 'Sobre o Sigre'
      : type === 'terms'
      ? 'Termos e Políticas de Privacidade'
      : type === 'support'
      ? 'Suporte e Contacto'
      : 'Meu Perfil no Sigre';

  const modalIcon =
    type === 'about'
      ? 'info'
      : type === 'terms'
      ? 'verified_user'
      : type === 'support'
      ? 'support_agent'
      : 'person';

  return (
    <ModalShell
      isOpen={Boolean(type)}
      onClose={onClose}
      title={modalTitle}
      icon={modalIcon}
      size="sm"
      footer={
        <div className="w-full flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-6 rounded-full bg-[#F3F5F8] hover:bg-[#E8E8ED] text-[#232529] text-[13px] font-semibold transition-colors cursor-pointer"
          >
            Entendido
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-[#6E6E73] text-[13px] leading-relaxed">
        {type === 'about' && (
          <>
            <p>
              O <strong className="text-[#232529]">Sigre</strong> é a plataforma integrada de gestão escolar para direcções municipais, escolas e docentes.
            </p>
            <ul className="space-y-2.5 text-[12.5px]">
              <li className="flex items-center gap-2.5 p-3 rounded-[20px] bg-[#F8F9FA] ring-1 ring-[#232529]/[0.04]">
                <CheckCircle className="w-4 h-4 text-[#E05A4F] shrink-0" />
                <span>
                  <strong className="text-[#232529]">Gestão Centralizada:</strong> Matrículas, pautas e efectividade.
                </span>
              </li>
              <li className="flex items-center gap-2.5 p-3 rounded-[20px] bg-[#F8F9FA] ring-1 ring-[#232529]/[0.04]">
                <CheckCircle className="w-4 h-4 text-[#E05A4F] shrink-0" />
                <span>
                  <strong className="text-[#232529]">Conformidade Legal:</strong> Protecção de dados (Lei 22/11 APD).
                </span>
              </li>
            </ul>
          </>
        )}

        {type === 'terms' && (
          <div className="space-y-3 text-[12.5px]">
            <div className="p-4 bg-[#F8F9FA] rounded-[20px] ring-1 ring-[#232529]/[0.04]">
              <h5 className="font-bold text-[#232529] text-[13px]">1. Privacidade Escolar</h5>
              <p className="text-[#6E6E73] mt-1">
                Dados de alunos e docentes são tratados exclusivamente para fins escolares oficiais.
              </p>
            </div>
            <div className="p-4 bg-[#F8F9FA] rounded-[20px] ring-1 ring-[#232529]/[0.04]">
              <h5 className="font-bold text-[#232529] text-[13px]">2. Controlo de Acesso</h5>
              <p className="text-[#6E6E73] mt-1">
                Cada instituição gere as suas próprias turmas, pautas e matrículas.
              </p>
            </div>
          </div>
        )}

        {type === 'support' && (
          <>
            <p>Contacte a equipa técnica para apoio escolar ou administrativo.</p>
            <div className="space-y-3 pt-1">
              <div className="flex items-center gap-3 p-3.5 bg-[#F8F9FA] rounded-[20px] ring-1 ring-[#232529]/[0.04]">
                <div className="w-9 h-9 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] flex items-center justify-center shrink-0">
                  <Mail className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-[11px] text-[#6E6E73] block font-semibold">E-mail de Suporte</span>
                  <span className="text-[13px] font-bold text-[#232529]">suporte@sigre.edu.ao</span>
                </div>
              </div>

              <div className="flex items-center gap-3 p-3.5 bg-[#F8F9FA] rounded-[20px] ring-1 ring-[#232529]/[0.04]">
                <div className="w-9 h-9 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] flex items-center justify-center shrink-0">
                  <Phone className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-[11px] text-[#6E6E73] block font-semibold">Central Telefónica / WhatsApp</span>
                  <span className="text-[13px] font-bold text-[#232529] tabular-nums">0800 459 2026</span>
                </div>
              </div>

              <div className="flex items-center gap-3 p-3.5 bg-[#F8F9FA] rounded-[20px] ring-1 ring-[#232529]/[0.04]">
                <div className="w-9 h-9 rounded-full bg-[#E05A4F]/10 text-[#E05A4F] flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-[11px] text-[#6E6E73] block font-semibold">Atendimento</span>
                  <span className="text-[13px] font-bold text-[#232529]">Segunda a Sexta, das 07:00 às 19:00</span>
                </div>
              </div>

              {onOpenChat && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenChat();
                    }}
                    className="w-full h-11 px-5 bg-[#E05A4F] hover:brightness-95 active:scale-[0.98] text-white rounded-full text-[13px] font-semibold shadow-[0_4px_14px_rgba(247,81,66,0.22)] transition-all cursor-pointer flex items-center justify-center gap-2"
                  >
                    <MessageSquare className="w-4 h-4 text-white" />
                    <span>Abrir Conversa de Suporte em Tempo Real</span>
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        {type === 'profile' && (
          <div className="space-y-4">
            {currentUser ? (
              <>
                <div className="flex items-center gap-3.5 p-4 bg-[#F8F9FA] rounded-[20px] ring-1 ring-[#232529]/[0.04]">
                  <ProfilePhotoUploader
                    id="user-modal-photo-uploader"
                    photo={userAvatar}
                    onPhotoChange={(newPhoto) => {
                      setUserAvatar(newPhoto);
                      try {
                        if (newPhoto) localStorage.setItem('ucore_user_avatar', newPhoto);
                        else localStorage.removeItem('ucore_user_avatar');
                      } catch {
                        // ignore
                      }
                    }}
                    fallbackInitials={currentUser.firstName.charAt(0)}
                    shape="circle"
                    badgePosition="bottom-right"
                    className="w-12 h-12 rounded-full bg-[#E05A4F] text-white flex items-center justify-center font-bold text-base uppercase shadow-xs"
                  />
                  <div className="flex-1 min-w-0">
                    <h4 className="font-bold text-[#232529] text-[14px] truncate">
                      {currentUser.firstName} {currentUser.lastName}
                    </h4>
                    <p className="text-[12px] text-[#6E6E73] truncate">{currentUser.email}</p>
                    <div className="mt-1.5">
                      <StatusPill tone="neutral">
                        Sessão Activa ({currentUser.role})
                      </StatusPill>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 text-[12.5px] px-1">
                  {currentUser.schoolName && (
                    <div className="flex justify-between gap-3 py-2 border-b border-[#E8E8ED]">
                      <span className="text-[#6E6E73]">Unidade Vinculada:</span>
                      <span className="font-semibold text-[#232529] text-right">{currentUser.schoolName}</span>
                    </div>
                  )}
                  <div className="flex justify-between gap-3 py-2 border-b border-[#E8E8ED]">
                    <span className="text-[#6E6E73]">Estado do Perfil:</span>
                    <span className="font-semibold text-[#232529]">
                      {currentUser.status === 'aprovado' ? 'Verificado' : currentUser.status || 'Activo'}
                    </span>
                  </div>
                </div>

                {onLogout && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        onLogout();
                        onClose();
                      }}
                      className="w-full h-10 px-5 rounded-full bg-[#E05A4F]/10 hover:bg-[#E05A4F]/15 text-[#E05A4F] text-[13px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-2"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Encerrar Sessão</span>
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="text-center py-6 space-y-3">
                <div className="w-14 h-14 mx-auto rounded-full bg-[#F3F5F8] flex items-center justify-center text-[#6E6E73]">
                  <User className="w-6 h-6" />
                </div>
                <h4 className="font-bold text-[#232529] text-[14px]">Nenhuma sessão activa</h4>
                <p className="text-[12.5px] text-[#6E6E73] max-w-xs mx-auto">
                  Inicie a sua sessão ou crie uma conta para aceder aos registos pedagógicos e painéis de controlo.
                </p>
                {onOpenGetStarted && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenGetStarted();
                    }}
                    className="mt-2 inline-flex items-center gap-2 bg-[#E05A4F] hover:brightness-95 active:scale-[0.98] text-white font-semibold text-[13px] px-6 h-10 rounded-full shadow-[0_4px_14px_rgba(247,81,66,0.22)] transition-all cursor-pointer"
                  >
                    Começar / Entrar
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </ModalShell>
  );
};

