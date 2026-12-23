import { getSupabaseClient, isSupabaseConfigured } from '../supabase';
import { supabaseGetDoc, supabaseSetDoc } from '../utils/supabaseSync';
import type { UserAccount } from '../types';

export async function getUserProfile(userId: string): Promise<UserAccount | null> {
  if (!isSupabaseConfigured()) return null;
  const data = await supabaseGetDoc<any>('users', userId);
  if (!data) return null;
  const sbClient = getSupabaseClient();
  const sbSession = sbClient
    ? (await sbClient.auth.getUser().catch(() => ({ data: { user: null } })))?.data?.user
    : null;
  return {
    id: userId,
    firstName: data.firstName || '',
    lastName: data.lastName || '',
    email: data.email || '',
    role: data.role || 'diretor',
    scope: data.scope,
    schoolRole: data.schoolRole,
    adminRole: data.adminRole,
    cargoTitle: data.cargoTitle,
    schoolName: data.schoolName,
    municipalityOrDepartment: data.municipalityOrDepartment,
    titlePrefix: data.titlePrefix,
    greeting: `Olá ${data.titlePrefix ? data.titlePrefix + ' ' : ''}${data.firstName}`,
    accountValidated: data.accountValidated ?? false,
    emailVerified: Boolean(sbSession?.email_confirmed_at) || Boolean(data.emailVerified),
    status: data.status || 'ativo',
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    rememberMe: true,
  };
}

export async function saveUserProfile(user: UserAccount): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const payload: Record<string, any> = {
    userId: user.id,
    email: user.email,
    firstName: user.firstName,
    role: user.role,
    status: user.status || 'ativo',
    createdAt: user.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    accountValidated: user.accountValidated ?? false,
    emailVerified: user.emailVerified ?? false,
  };
  if (user.lastName) payload.lastName = user.lastName;
  if (user.scope) payload.scope = user.scope;
  if (user.schoolRole) payload.schoolRole = user.schoolRole;
  if (user.adminRole) payload.adminRole = user.adminRole;
  if (user.cargoTitle) payload.cargoTitle = user.cargoTitle;
  if (user.schoolName) payload.schoolName = user.schoolName;
  if (user.municipalityOrDepartment) payload.municipalityOrDepartment = user.municipalityOrDepartment;
  if (user.titlePrefix) payload.titlePrefix = user.titlePrefix;
  await supabaseSetDoc('users', user.id, payload, true);
}

export async function updateAccountValidation(
  userId: string,
  validated: boolean,
  status: 'ativo' | 'validado' | 'pendente' | 'em_analise'
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  await supabaseSetDoc(
    'users',
    userId,
    {
      accountValidated: validated,
      status,
      updatedAt: new Date().toISOString(),
    },
    true
  );
}
