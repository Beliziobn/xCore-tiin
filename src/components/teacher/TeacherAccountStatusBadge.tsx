import React from 'react';
import { CheckCircle2, Clock, UserMinus } from 'lucide-react';
import {
  computeTeacherProfileCompleteness,
  hasLinkedLoginAccount,
} from '../../utils/teacherIdentity';

export type TeacherAccountStatusKey = 'sem_conta' | 'parcial' | 'completa';

export interface TeacherAccountStatusMeta {
  key: TeacherAccountStatusKey;
  label: string;
  shortLabel: string;
  percent: number;
  hasAccount: boolean;
  missingCount: number;
}

export function getTeacherAccountStatusMeta(teacher: any): TeacherAccountStatusMeta {
  const hasAccount = hasLinkedLoginAccount(teacher);
  const comp = computeTeacherProfileCompleteness(teacher);

  const storedStatus =
    teacher?.profileStatus || teacher?.registrationData?.profileStatus;
  const storedPercent =
    typeof teacher?.profileCompleteness === 'number'
      ? teacher.profileCompleteness
      : typeof teacher?.registrationData?.profileCompleteness === 'number'
        ? teacher.registrationData.profileCompleteness
        : undefined;

  const effectiveStatus = storedStatus === 'parcial' || storedStatus === 'completa'
    ? storedStatus
    : comp.status;
  const effectivePercent = storedPercent !== undefined ? storedPercent : comp.percent;

  if (!hasAccount) {
    return {
      key: 'sem_conta',
      label: 'Sem conta',
      shortLabel: 'Sem conta',
      percent: effectivePercent,
      hasAccount: false,
      missingCount: comp.missingFields.length,
    };
  }

  if (effectiveStatus === 'completa') {
    return {
      key: 'completa',
      label: 'Conta ligada · Completa',
      shortLabel: 'Completa',
      percent: Math.max(effectivePercent, 92),
      hasAccount: true,
      missingCount: comp.missingFields.length,
    };
  }

  return {
    key: 'parcial',
    label: 'Conta ligada · Parcial',
    shortLabel: 'Parcial',
    percent: effectivePercent,
    hasAccount: true,
    missingCount: comp.missingFields.length,
  };
}

interface TeacherAccountStatusBadgeProps {
  teacher: any;
  showPercent?: boolean;
  compact?: boolean;
}

export const TeacherAccountStatusBadge: React.FC<TeacherAccountStatusBadgeProps> = ({
  teacher,
  showPercent = false,
  compact = false,
}) => {
  const meta = getTeacherAccountStatusMeta(teacher);

  const styleClass =
    meta.key === 'completa'
      ? 'bg-[#232529] text-white'
      : meta.key === 'parcial'
        ? 'bg-[#f75142]/10 text-[#f75142]'
        : 'bg-[#F2F2F7] text-[#6E6E73]';

  const Icon =
    meta.key === 'completa'
      ? CheckCircle2
      : meta.key === 'parcial'
        ? Clock
        : UserMinus;

  const text = compact ? meta.shortLabel : meta.label;
  const tooltip =
    meta.key === 'sem_conta'
      ? `Ficha sem conta de acesso vinculada (${meta.percent}% preenchida)`
      : meta.key === 'parcial'
        ? `Conta ligada com ficha parcial (${meta.percent}% preenchida)`
        : `Conta ligada com ficha completa (${meta.percent}%)`;

  return (
    <span
      title={tooltip}
      className={`inline-flex items-center gap-1 rounded-full font-semibold whitespace-nowrap border-0 ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-0.5 text-[10px]'
      } ${styleClass}`}
    >
      <Icon className="w-3 h-3 shrink-0" />
      <span>
        {text}
        {showPercent && meta.hasAccount ? ` (${meta.percent}%)` : ''}
      </span>
    </span>
  );
};
