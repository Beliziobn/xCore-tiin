export type GoogleOnboardingDecision =
  | 'enter_active'
  | 'pending_homologation'
  | 'redirect_register'
  | 'blocked_rejected'
  | 'blocked_deleted';

export interface GoogleAccountCheckInput {
  mode: 'login' | 'register';
  email: string;
  isDirectorMunicipal: boolean;
  isSuperAdmin?: boolean;
  wasDeletedByAdmin: boolean;
  hasApprovedApplication: boolean;
  approvalStatus?: string | null;
  userStatus?: string | null;
  registeredUserStatus?: string | null;
  hasExplicitUserRecord: boolean;
  hasPreRegisteredDirectoryOnly: boolean;
}

function normalizeStatus(value?: string | null): string {
  return String(value || '').trim().toLowerCase();
}

function isActiveStatus(status: string): boolean {
  return status === 'ativo' || status === 'aprovado' || status === 'homologado';
}

/**
 * Splits a Google displayName cleanly while stripping generic placeholders so
 * incomplete names remain empty and must be completed during onboarding.
 */
export function parseGoogleDisplayName(rawDisplayName?: string | null): {
  firstName: string;
  lastName: string;
} {
  const cleaned = String(rawDisplayName || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return { firstName: '', lastName: '' };
  const parts = cleaned.split(' ').filter(Boolean);
  const rawFirst = parts[0] || '';
  const rawLast = parts.slice(1).join(' ');
  const isPlaceholderFirst =
    /^(utilizador|usuario|user|google|conta)$/i.test(rawFirst);
  const isPlaceholderLast =
    /^(google|utilizador|usuario|user)$/i.test(rawLast);
  return {
    firstName: isPlaceholderFirst ? '' : rawFirst,
    lastName: isPlaceholderLast ? '' : rawLast,
  };
}

/**
 * Enforces the SIGRE Google Sign-In + Homologation policy:
 * - Official municipal admin enters directly.
 * - Deleted accounts cannot log back in via Google.
 * - Rejected/invalidated accounts stay blocked until re-homologated.
 * - Pending accounts go strictly to the PendingApprovalPage (never to the dashboard).
 * - Unregistered emails OR pre-registered directory entries without an active account/homologation
 *   must complete the full registration flow with the verified Google email locked, then wait for DME homologation.
 * - Only approved applications or explicitly active accounts enter directly.
 */
export function resolveGoogleOnboardingDecision(
  input: GoogleAccountCheckInput
): GoogleOnboardingDecision {
  if (input.isDirectorMunicipal || input.isSuperAdmin) {
    return 'enter_active';
  }

  if (input.mode === 'login' && input.wasDeletedByAdmin) {
    return 'blocked_deleted';
  }

  const appStatus = normalizeStatus(input.approvalStatus);
  const usrStatus = normalizeStatus(input.userStatus);
  const regStatus = normalizeStatus(input.registeredUserStatus);

  // Explicit rejection blocks access unless a later approval restored the application
  if (
    appStatus === 'rejeitado' ||
    ((usrStatus === 'rejeitado' || regStatus === 'rejeitado') && !input.hasApprovedApplication)
  ) {
    return 'blocked_rejected';
  }

  // Pending homologation strictly stops at PendingApprovalPage
  if (
    appStatus === 'pendente' ||
    (!input.hasApprovedApplication && (usrStatus === 'pendente' || regStatus === 'pendente'))
  ) {
    return 'pending_homologation';
  }

  // Approved application or explicitly active account enters directly
  if (input.hasApprovedApplication) {
    return 'enter_active';
  }
  if (
    input.hasExplicitUserRecord &&
    (isActiveStatus(usrStatus) || isActiveStatus(regStatus))
  ) {
    return 'enter_active';
  }

  // Pre-registered directory record ONLY (no account / no homologation yet) or completely unknown email:
  // force the full registration flow with the verified Google email locked.
  if (input.hasPreRegisteredDirectoryOnly || !input.hasExplicitUserRecord) {
    return 'redirect_register';
  }

  return 'redirect_register';
}
