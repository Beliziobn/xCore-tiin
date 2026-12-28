import React from 'react';
import { SigreIcon } from './SigreIcon';
import {
  computeTeacherProfileCompleteness,
  findMatchingTeacherRecord,
} from '../../utils/teacherIdentity';
import { isSubdirectorOrNonTeachingRole } from '../../utils/teacherStorage';
import { OFFICIAL_DME_ADMIN_EMAIL } from '../../utils/roleCargoService';
import type { UserAccount } from '../../types';

export type VerificationCategory =
  | 'admin'
  | 'admin_staff'
  | 'director'
  | 'subdirector'
  | 'teacher_complete'
  | 'none';

export interface VerificationResult {
  isVerified: boolean;
  category: VerificationCategory;
  label: string;
  tooltip: string;
}

const ADMIN_STAFF_ROLES = new Set([
  'diretor_municipal',
  'admin_sistema',
  'chefe_reparticao',
  'inspetor_escolar',
  'tecnico_estatistica',
  'tecnico_recursos_humanos',
]);

const SUBDIRECTOR_ROLES = new Set([
  'subdiretor_pedagogico',
  'subdiretor_administrativo',
  'coordenador_pedagogico',
  'secretario_escolar',
]);

const _verifiedArrayCache = new Map<string, { raw: string; parsed: any[] }>();

function readArraySafe(key: string): any[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) {
      _verifiedArrayCache.delete(key);
      return [];
    }
    const cached = _verifiedArrayCache.get(key);
    if (cached && cached.raw === raw) {
      return cached.parsed;
    }
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : [];
    _verifiedArrayCache.set(key, { raw, parsed: list });
    return list;
  } catch {
    return [];
  }
}

/**
 * Localiza o dossiê docente correspondente a uma conta `UserAccount` no armazenamento local
 * sem nunca depender apenas do nome completo.
 */
export function resolveTeacherDossierForUser(user?: UserAccount | null): any | null {
  if (!user) return null;
  const candidate = {
    id: user.id,
    userId: user.id,
    biNif: user.biNumber,
    email: user.email,
    numeroAgente: user.numeroMecanograficoOuNif,
  };
  for (const key of [
    'ucore_registered_teachers_v2',
    'ucore_admin_teachers',
    'ucore_director_teachers_v1',
  ]) {
    const list = readArraySafe(key);
    const found = findMatchingTeacherRecord(list, candidate);
    if (found?.match) {
      const rec = found.match;
      return rec.registrationData && typeof rec.registrationData === 'object'
        ? { ...rec, ...rec.registrationData, id: rec.id, userId: rec.userId || user.id }
        : rec;
    }
  }
  return {
    id: user.id,
    userId: user.id,
    nomeCompleto: `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.fullName || '',
    biNif: user.biNumber || '',
    sexo: user.gender || '',
    dataNascimento: user.birthDate || '',
    telefone: user.phone || '',
    email: user.email || '',
    nomeEscola: user.schoolName || '',
    nivelAcademico: user.nivelAcademico || '',
    regimeTrabalho: user.regimeTrabalho || '',
    disciplinas: user.subject || '',
    anosServico: user.anosServico,
    numeroAgente: user.numeroMecanograficoOuNif || '',
  };
}

/**
 * Verifica se um registo docente (AdminTeacher, DirectorTeacher ou TeacherRegistrationData)
 * está completamente preenchido e elegível para o selo de verificação.
 */
export function isTeacherRecordComplete(record: any): boolean {
  if (!record || typeof record !== 'object') return false;
  const comp = computeTeacherProfileCompleteness(record);
  if (comp.status === 'completa') return true;
  // Se tiver metadado explícito actualizado e todos os campos obrigatórios preenchidos
  const storedStatus = record.profileStatus || record.registrationData?.profileStatus;
  if (storedStatus === 'completa' && comp.percent >= 92) return true;
  return false;
}

/**
 * Determina o estado do selo de verificação para qualquer utilizador ou ficha institucional:
 * - Admin e pessoal da administração (DME): sempre verificados.
 * - Directores e Subdirectores (bem como coordenação/secretaria escolar): sempre verificados.
 * - Professores: verificados exclusivamente quando a ficha tem todos os dados obrigatórios completos.
 * - Alunos e visitantes: não verificados.
 */
export function getVerificationStatus(
  entity: any,
  hint?: VerificationCategory
): VerificationResult {
  if (hint === 'admin') {
    return {
      isVerified: true,
      category: 'admin',
      label: 'Verificado',
      tooltip: 'Administrador oficial da Direcção Municipal da Educação',
    };
  }
  if (hint === 'admin_staff') {
    return {
      isVerified: true,
      category: 'admin_staff',
      label: 'Verificado',
      tooltip: 'Pessoal verificado da Administração Municipal (DME)',
    };
  }
  if (hint === 'director') {
    return {
      isVerified: true,
      category: 'director',
      label: 'Verificado',
      tooltip: 'Director(a) de Escola verificado(a)',
    };
  }
  if (hint === 'subdirector') {
    return {
      isVerified: true,
      category: 'subdirector',
      label: 'Verificado',
      tooltip: 'Subdirector(a) / Cargo Directivo verificado',
    };
  }
  if (hint === 'teacher_complete') {
    const ok = isTeacherRecordComplete(entity);
    return ok
      ? {
          isVerified: true,
          category: 'teacher_complete',
          label: 'Verificado',
          tooltip: 'Professor(a) verificado(a) — ficha completa',
        }
      : {
          isVerified: false,
          category: 'none',
          label: '',
          tooltip: '',
        };
  }

  if (!entity || typeof entity !== 'object') {
    return { isVerified: false, category: 'none', label: '', tooltip: '' };
  }

  const email = String(entity.email || '').trim().toLowerCase();
  const role = String(entity.role || '').trim().toLowerCase();
  const scope = String(entity.scope || '').trim().toLowerCase();
  const schoolRole = String(entity.schoolRole || '').trim().toLowerCase();
  const adminRole = String(entity.adminRole || entity.adminStaffRole || '').trim().toLowerCase();

  // 1. Admin oficial ou Administrador do Sistema / Director Municipal
  if (
    email === OFFICIAL_DME_ADMIN_EMAIL.toLowerCase() ||
    adminRole === 'admin_sistema' ||
    adminRole === 'diretor_municipal' ||
    (role === 'admin' && (!adminRole || adminRole === 'admin_sistema' || adminRole === 'diretor_municipal'))
  ) {
    return {
      isVerified: true,
      category: 'admin',
      label: 'Verificado',
      tooltip: 'Administrador oficial da Direcção Municipal da Educação',
    };
  }

  // 2. Pessoal da Administração (DME)
  if (
    role === 'admin' ||
    scope === 'administracao' ||
    ADMIN_STAFF_ROLES.has(adminRole) ||
    entity.type === 'membro_dme'
  ) {
    return {
      isVerified: true,
      category: 'admin_staff',
      label: 'Verificado',
      tooltip: 'Pessoal verificado da Administração Municipal (DME)',
    };
  }

  // 3. Directores de Escola
  if (
    role === 'diretor' ||
    schoolRole === 'diretor_geral' ||
    entity.type === 'diretor' ||
    typeof entity.appointmentYear === 'number'
  ) {
    return {
      isVerified: true,
      category: 'director',
      label: 'Verificado',
      tooltip: 'Director(a) de Escola verificado(a)',
    };
  }

  // 4. Subdirectores e cargos directivos / secretaria escolar
  if (SUBDIRECTOR_ROLES.has(schoolRole) || isSubdirectorOrNonTeachingRole(entity)) {
    return {
      isVerified: true,
      category: 'subdirector',
      label: 'Verificado',
      tooltip: 'Subdirector(a) / Cargo Directivo verificado',
    };
  }

  // 5. Alunos não recebem selo institucional
  if (role === 'aluno') {
    return { isVerified: false, category: 'none', label: '', tooltip: '' };
  }

  // 6. Professores — apenas quando a ficha está completa com os dados obrigatórios
  const teacherTarget =
    role === 'professor' && !entity.registrationData && !entity.nomeCompleto
      ? resolveTeacherDossierForUser(entity as UserAccount)
      : entity;

  if (isTeacherRecordComplete(teacherTarget)) {
    return {
      isVerified: true,
      category: 'teacher_complete',
      label: 'Verificado',
      tooltip: 'Professor(a) verificado(a) — ficha completa',
    };
  }

  return { isVerified: false, category: 'none', label: '', tooltip: '' };
}

export interface VerifiedBadgeProps {
  /** Registo ou utilizador avaliado automaticamente. */
  entity?: any;
  /** Categoria explícita quando conhecida (ex.: 'director', 'admin', 'admin_staff', 'subdirector'). */
  category?: VerificationCategory;
  /** Força exibição sem reavaliar `entity`. */
  verified?: boolean;
  /** Texto opcional para tooltip personalizado. */
  tooltip?: string;
  /** Tamanho base do ícone (px). */
  size?: number;
  /** Mostra rótulo textual discreto ao lado do selo (ex.: em cabeçalhos de perfil). */
  showLabel?: boolean;
  /** Tom para fundos escuros ou coral (Navbar). */
  onBrand?: boolean;
  className?: string;
}

/**
 * Selo oficial de verificação com ícone Google Material Symbols Rounded (`verified`).
 */
export const VerifiedBadge: React.FC<VerifiedBadgeProps> = ({
  entity,
  category,
  verified,
  tooltip,
  size = 16,
  showLabel = false,
  onBrand = false,
  className = '',
}) => {
  const status =
    verified !== undefined
      ? {
          isVerified: verified,
          label: 'Verificado',
          tooltip: tooltip || 'Conta verificada',
        }
      : getVerificationStatus(entity, category);

  if (!status.isVerified) return null;

  const resolvedTooltip = tooltip || status.tooltip || 'Conta verificada';

  if (showLabel) {
    return (
      <span
        title={resolvedTooltip}
        aria-label={resolvedTooltip}
        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold shrink-0 whitespace-nowrap select-none ${
          onBrand
            ? 'bg-white/20 text-white'
            : 'bg-[#E05A4F]/10 text-[#E05A4F]'
        } ${className}`}
      >
        <SigreIcon
          name="verified"
          size={size}
          filled
          hoverEffect="pop"
          className={onBrand ? 'text-white' : 'text-[#E05A4F]'}
        />
        <span>{status.label}</span>
      </span>
    );
  }

  return (
    <span
      title={resolvedTooltip}
      aria-label={resolvedTooltip}
      className={`inline-flex items-center justify-center shrink-0 align-middle select-none ${className}`}
    >
      <SigreIcon
        name="verified"
        size={size}
        filled
        hoverEffect="pop"
        className={onBrand ? 'text-white' : 'text-[#E05A4F]'}
      />
    </span>
  );
};

export default VerifiedBadge;
