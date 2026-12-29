import React from 'react';
import { Eye } from 'lucide-react';

interface CargoReadOnlyBannerProps {
  cargoLabel?: string;
  sectionLabel: string;
  description?: string;
}

export const CargoReadOnlyBanner: React.FC<CargoReadOnlyBannerProps> = ({
  cargoLabel,
  sectionLabel,
  description,
}) => (
  <div
    role="status"
    className="flex items-start gap-3 rounded-2xl bg-[#F5F5F7] border border-[#E5E5EA] px-4 py-3 text-[#232529]"
  >
    <div className="w-8 h-8 rounded-xl bg-white border border-[#E5E5EA] flex items-center justify-center shrink-0 mt-0.5">
      <Eye className="w-4 h-4 text-[#6E6E73]" />
    </div>
    <div className="min-w-0">
      <p className="text-xs font-semibold text-[#232529]">
        Modo de consulta{cargoLabel ? ` · ${cargoLabel}` : ''}
      </p>
      <p className="text-[11px] leading-relaxed text-[#6E6E73] mt-0.5">
        {description ||
          `O seu cargo permite consultar ${sectionLabel}, sem criar, editar ou apagar registos.`}
      </p>
    </div>
  </div>
);
