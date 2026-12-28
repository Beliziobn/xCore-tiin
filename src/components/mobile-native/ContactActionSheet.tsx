import React, { useState } from 'react';
import { Phone, MessageSquare, MessageCircle, Mail, Copy, Check } from 'lucide-react';
import { NativeBottomSheet } from './NativeBottomSheet';

export interface ContactActionSheetProps {
  isOpen: boolean;
  onClose: () => void;
  name: string;
  subtitle?: string;
  phone?: string | null;
  secondaryPhone?: string | null;
  email?: string | null;
  zIndexClass?: string;
}

interface NormalizedAngolaPhone {
  digits: string;
  localDigits: string;
  e164: string;
  waNumber: string;
  display: string;
}

/**
 * Normalizes Angolan phone numbers into E.164 (+244...) and WhatsApp (244...) formats.
 * Returns null when there are not enough digits for a valid callable number.
 */
export function normalizeAngolaPhone(raw?: string | null): NormalizedAngolaPhone | null {
  if (!raw) return null;
  const digits = String(raw).replace(/\D+/g, '');
  if (digits.length < 7) return null;

  let localDigits = digits;
  if (digits.startsWith('00244') && digits.length >= 14) {
    localDigits = digits.slice(5);
  } else if (digits.startsWith('244') && digits.length >= 12) {
    localDigits = digits.slice(3);
  }

  const fullDigits = localDigits.length === 9 ? `244${localDigits}` : digits.startsWith('244') ? digits : `244${localDigits}`;
  const formattedLocal =
    localDigits.length === 9
      ? `${localDigits.slice(0, 3)} ${localDigits.slice(3, 6)} ${localDigits.slice(6, 9)}`
      : localDigits;

  return {
    digits,
    localDigits,
    e164: `+${fullDigits}`,
    waNumber: fullDigits,
    display: `+244 ${formattedLocal}`,
  };
}

export const ContactActionSheet: React.FC<ContactActionSheetProps> = ({
  isOpen,
  onClose,
  name,
  subtitle,
  phone,
  secondaryPhone,
  email,
  zIndexClass = 'z-[150]',
}) => {
  const [copiedKey, setCopiedKey] = useState<'primary' | 'secondary' | 'email' | null>(null);

  const primary = normalizeAngolaPhone(phone);
  const secondary = normalizeAngolaPhone(secondaryPhone);
  const activePhone = primary || secondary;
  const cleanEmail = (email || '').trim();

  const handleCopy = (value: string, key: 'primary' | 'secondary' | 'email') => {
    try {
      void navigator.clipboard?.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  return (
    <NativeBottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Contactar"
      subtitle={subtitle ? `${name} · ${subtitle}` : name}
      desktopMaxWidth="md:max-w-md"
      zIndexClass={zIndexClass}
    >
      <div className="space-y-3 py-1">
        {activePhone ? (
          <div className="rounded-[16px] border border-[#E1E3E8] bg-white overflow-hidden divide-y divide-[#E1E3E8]">
            <a
              href={`tel:${activePhone.e164}`}
              onClick={onClose}
              className="flex items-center gap-3.5 px-4 py-3.5 min-h-[56px] hover:bg-[#F3F5F8] active:bg-[#E8EAED] transition-colors text-[#1F1F1F]"
            >
              <span className="w-10 h-10 rounded-full bg-[#FDECEB] text-[#E05A4F] flex items-center justify-center shrink-0">
                <Phone className="w-[18px] h-[18px]" strokeWidth={2.2} />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-semibold leading-tight">Ligar agora</span>
                <span className="block text-[13px] text-[#5F6368] font-mono tabular-nums mt-0.5 truncate">
                  {activePhone.display}
                </span>
              </span>
            </a>

            <a
              href={`sms:${activePhone.e164}`}
              onClick={onClose}
              className="flex items-center gap-3.5 px-4 py-3.5 min-h-[56px] hover:bg-[#F3F5F8] active:bg-[#E8EAED] transition-colors text-[#1F1F1F]"
            >
              <span className="w-10 h-10 rounded-full bg-[#F3F5F8] text-[#1F1F1F] flex items-center justify-center shrink-0">
                <MessageSquare className="w-[18px] h-[18px]" strokeWidth={2.1} />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-semibold leading-tight">Enviar SMS</span>
                <span className="block text-[13px] text-[#5F6368] mt-0.5 truncate">
                  Mensagem de texto para o número
                </span>
              </span>
            </a>

            <a
              href={`https://wa.me/${activePhone.waNumber}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onClose}
              className="flex items-center gap-3.5 px-4 py-3.5 min-h-[56px] hover:bg-[#F3F5F8] active:bg-[#E8EAED] transition-colors text-[#1F1F1F]"
            >
              <span className="w-10 h-10 rounded-full bg-[#E8F5E9] text-[#1E7E34] flex items-center justify-center shrink-0">
                <MessageCircle className="w-[18px] h-[18px]" strokeWidth={2.1} />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-semibold leading-tight">Conversar no WhatsApp</span>
                <span className="block text-[13px] text-[#5F6368] mt-0.5 truncate">
                  Abrir conversa directa em wa.me
                </span>
              </span>
            </a>
          </div>
        ) : (
          <div className="rounded-[16px] border border-[#E1E3E8] bg-[#F8F9FA] px-4 py-4 text-[13.5px] text-[#5F6368]">
            Nenhum número de telefone registado para contacto telefónico.
          </div>
        )}

        {/* Secondary phone if distinct from primary */}
        {primary && secondary && secondary.waNumber !== primary.waNumber && (
          <div className="rounded-[16px] border border-[#E1E3E8] bg-white overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-3 min-h-[52px]">
              <div className="min-w-0">
                <span className="block text-[12px] font-medium text-[#5F6368]">Contacto alternativo</span>
                <span className="block text-[14px] font-mono tabular-nums text-[#1F1F1F] truncate">
                  {secondary.display}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href={`tel:${secondary.e164}`}
                  onClick={onClose}
                  aria-label="Ligar para contacto alternativo"
                  className="w-9 h-9 rounded-full bg-[#FDECEB] text-[#E05A4F] inline-flex items-center justify-center"
                >
                  <Phone className="w-4 h-4" />
                </a>
                <a
                  href={`https://wa.me/${secondary.waNumber}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onClose}
                  aria-label="WhatsApp do contacto alternativo"
                  className="w-9 h-9 rounded-full bg-[#E8F5E9] text-[#1E7E34] inline-flex items-center justify-center"
                >
                  <MessageCircle className="w-4 h-4" />
                </a>
                <button
                  type="button"
                  onClick={() => handleCopy(secondary.display, 'secondary')}
                  aria-label="Copiar contacto alternativo"
                  className="w-9 h-9 rounded-full bg-[#F3F5F8] text-[#1F1F1F] inline-flex items-center justify-center cursor-pointer"
                >
                  {copiedKey === 'secondary' ? <Check className="w-4 h-4 text-[#1E7E34]" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Email & quick copy row */}
        {(activePhone || cleanEmail) && (
          <div className="rounded-[16px] border border-[#E1E3E8] bg-white overflow-hidden divide-y divide-[#E1E3E8]">
            {activePhone && (
              <button
                type="button"
                onClick={() => handleCopy(activePhone.display, 'primary')}
                className="w-full text-left flex items-center gap-3.5 px-4 py-3 min-h-[50px] hover:bg-[#F3F5F8] transition-colors text-[#1F1F1F] cursor-pointer"
              >
                <span className="w-9 h-9 rounded-full bg-[#F3F5F8] text-[#5F6368] flex items-center justify-center shrink-0">
                  {copiedKey === 'primary' ? (
                    <Check className="w-4 h-4 text-[#1E7E34]" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </span>
                <span className="text-[14px] font-medium">
                  {copiedKey === 'primary' ? 'Número copiado' : 'Copiar número de telefone'}
                </span>
              </button>
            )}

            {cleanEmail && (
              <a
                href={`mailto:${cleanEmail}`}
                onClick={onClose}
                className="flex items-center gap-3.5 px-4 py-3 min-h-[52px] hover:bg-[#F3F5F8] transition-colors text-[#1F1F1F]"
              >
                <span className="w-9 h-9 rounded-full bg-[#F3F5F8] text-[#5F6368] flex items-center justify-center shrink-0">
                  <Mail className="w-4 h-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-medium leading-tight">Enviar e-mail</span>
                  <span className="block text-[12.5px] text-[#5F6368] truncate mt-0.5">{cleanEmail}</span>
                </span>
              </a>
            )}
          </div>
        )}
      </div>
    </NativeBottomSheet>
  );
};

export default ContactActionSheet;
