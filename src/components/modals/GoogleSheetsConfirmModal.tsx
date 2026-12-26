import React from 'react';
import { AlertTriangle, Check, FileSpreadsheet } from 'lucide-react';
import { ModalShell, ActionProgressButton } from '../ui/SigrePrimitives';

interface GoogleSheetsConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  affectedItem: string;
  details?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  isDangerous?: boolean;
  isLoading?: boolean;
}

export const GoogleSheetsConfirmModal: React.FC<GoogleSheetsConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  affectedItem,
  details = [],
  confirmLabel = 'Confirmar Operação',
  cancelLabel = 'Cancelar',
  isDangerous = true,
  isLoading = false,
}) => {
  return (
    <ModalShell
      isOpen={isOpen}
      onClose={isLoading ? () => {} : onClose}
      title={title}
      subtitle="Confirmação obrigatória de modificação de dados"
      icon={<AlertTriangle className="w-5 h-5" />}
      size="sm"
      zIndexClass="z-[70]"
      closeOnBackdrop={!isLoading}
      footer={
        <div className="flex items-center justify-end gap-2.5 w-full">
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="px-4 py-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E8E8ED] text-xs font-semibold text-[#383B42] transition-colors cursor-pointer disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <ActionProgressButton
            type="button"
            onClick={onConfirm}
            busy={isLoading}
            busyLabel="A processar..."
            variant={isDangerous ? 'danger' : 'primary'}
            icon={<Check className="w-4 h-4" />}
          >
            {confirmLabel}
          </ActionProgressButton>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-[#383B42] leading-relaxed">
          {description}
        </p>

        <div className="p-4 bg-[#FBFBFD] rounded-[20px] ring-1 ring-[#E8E8ED] flex items-center gap-3">
          <div className="w-9 h-9 rounded-[12px] bg-[#f75142]/10 text-[#f75142] flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-[#6E6E73]">
              Folha de Cálculo / Recurso Afectado
            </div>
            <div className="text-sm font-bold text-[#232529] truncate">
              {affectedItem}
            </div>
          </div>
        </div>

        {details.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <span className="text-xs font-semibold text-[#383B42]">
              Alterações que serão efectuadas:
            </span>
            <ul className="text-xs text-[#6E6E73] space-y-1 pl-4 list-disc marker:text-[#6E6E73]">
              {details.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </ModalShell>
  );
};

