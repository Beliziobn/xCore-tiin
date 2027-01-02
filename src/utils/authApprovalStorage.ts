import type {
  PendingApplication,
  UserAccount,
  AdminSchool,
  PendingApprovalComplementaryData,
  AdminStaffRole,
  SchoolStaffRole,
} from '../types';
import { initialAdminSchools, initialAdminDirectors } from '../data/adminData';
import { getLoadedCanonicalSeedSync } from './canonicalSeedLoader';
import { buildSigreAuthHeaders } from './authHeaders';
import { directorTeachersData } from '../data/directorData';
import { saveApplicationToFirestore, fetchApplicationsFromFirestoreWithStatus, fetchApplicationsByStatusPage, fetchCollectionCount, fetchDashboardStats, type CloudPageCursor, type FirestorePageResult, PAGINATION_PAGE_SIZE, deleteApplicationFromFirestore, clearApprovedApplicationsFromFirestore, subscribeToApplications, saveSchoolToFirestore, saveTeacherToFirestore, saveDirectorToFirestore, saveDmeStaffToFirestore, saveStaffToFirestore, saveUserToFirestore, deleteUserFromFirestore, deleteTeacherFromFirestore, deleteDirectorFromFirestore, deleteDmeStaffFromFirestore, deleteStaffFromFirestore, isBannedSchoolOrEntity, isEntityTombstoned, removeEntityTombstone } from './firestoreSync';
import {
  encodePasswordVerifier,
  deleteUserCredentials,
  getUserPassword,
  cachePasswordVerifierLocally,
} from './passwordService';
import { isSupabaseConfigured, isSupabaseFirebaseJwtEnabled } from '../supabase';
import { executeSupabaseRpc } from './supabaseSync';
import { isExpressApiAvailable, checkExpressApiResponse } from './apiAvailability';
import { isPlaceholderSchoolName, resolveCanonicalSchool } from './schoolMatcher';
import { postSigreBroadcast } from './realtimeBroadcast';
import {
  ADMIN_CARGO_PROFILES,
  SCHOOL_CARGO_PROFILES,
  inferAdminStaffRole,
  inferSchoolStaffRole,
  normalizeUserCargoFields,
} from './roleCargoService';
import {
  computeTeacherProfileCompleteness,
  findMatchingTeacherRecord,
  hasLinkedLoginAccount,
  mergeTeacherRecords,
  normalizeAgentNumberKey,
  normalizeBiKey,
} from './teacherIdentity';

export const UCORE_MUNICIPALITIES = [
  'Quêssua (Malanje)',
];

export const UCORE_DISCIPLINAS = [
  'Língua Portuguesa',
  'Matemática',
  'Estudo do Meio',
  'Ciências da Natureza',
  'História',
  'Geografia',
  'Educação Moral e Cívica',
  'Educação Manual e Plástica',
  'Educação Musical',
  'Educação Física',
  'Língua Estrangeira (Inglês)',
  'Biologia',
  'Física',
  'Química',
  'Educação Visual e Plástica (EVP)',
  'Educação Laboral',
  'Informática',
  'Filosofia',
  'Regente (Monodocência - Ensino Primário)',
];

export const UCORE_GRAUS_CLASSES = [
  'Iniciação (Pré-escolar)',
  '1ª à 6ª Classe (Ensino Primário)',
  '7ª Classe (Iº Ciclo)',
  '8ª Classe (Iº Ciclo)',
  '9ª Classe (Iº Ciclo)',
  '10ª Classe (IIº Ciclo / Secundário)',
  '11ª Classe (IIº Ciclo / Secundário)',
  '12ª Classe (IIº Ciclo / Secundário)',
];

export const OFFICIAL_DME_ADMIN_EMAIL = 'dmedoquessua@gmail.com';

const STORAGE_KEY_APPLICATIONS = 'ucore_pending_applications';
const STORAGE_KEY_USERS = 'ucore_registered_users';
const STORAGE_KEY_DELETED_APPLICATIONS = 'sigre_deleted_application_ids_v1';
const STORAGE_KEY_STATUS_OVERRIDES = 'sigre_application_status_overrides_v1';

export interface ApplicationStatusOverride {
  status: 'aprovado' | 'rejeitado' | 'pendente';
  updatedAt: number;
  approvedAt?: string;
  approvedBy?: string;
  rejectionReason?: string;
  type?: PendingApplication['type'];
  scope?: 'administracao' | 'escola';
  adminRole?: AdminStaffRole;
  schoolRole?: SchoolStaffRole;
  roleRequested?: string;
  schoolName?: string;
  schoolId?: string;
  complementaryData?: Record<string, any>;
}

let _cachedStatusOverridesRaw: string | null | undefined = undefined;
let _cachedStatusOverridesMap: Record<string, ApplicationStatusOverride> = {};

function getApplicationStatusOverrides(): Record<string, ApplicationStatusOverride> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY_STATUS_OVERRIDES);
    if (raw === _cachedStatusOverridesRaw) {
      return _cachedStatusOverridesMap;
    }
    if (!raw) {
      _cachedStatusOverridesRaw = raw;
      _cachedStatusOverridesMap = {};
      return _cachedStatusOverridesMap;
    }
    const parsed = JSON.parse(raw);
    const nextMap = parsed && typeof parsed === 'object' ? parsed : {};
    _cachedStatusOverridesRaw = raw;
    _cachedStatusOverridesMap = nextMap;
    return _cachedStatusOverridesMap;
  } catch {
    return {};
  }
}

function buildStatusOverrideKeys(entity: {
  id?: string | null;
  userId?: string | null;
  email?: string | null;
  biNumber?: string | null;
}): string[] {
  const keys: string[] = [];
  const rawId = String(entity.id || '').trim().toLowerCase();
  const rawUid = String(entity.userId || '').trim().toLowerCase();
  const baseId = stripAppIdPrefix(rawUid || rawId);
  const rawEmail = String(entity.email || '').trim().toLowerCase();
  const rawBi = normalizeBi(entity.biNumber);

  if (rawId) keys.push(`id:${rawId}`);
  if (rawUid) keys.push(`uid:${rawUid}`, `id:${rawUid}`);
  if (baseId) keys.push(`base:${baseId}`);
  if (rawEmail && !rawEmail.endsWith('@ucore.edu.ao') && rawEmail !== OFFICIAL_DME_ADMIN_EMAIL) {
    keys.push(`email:${rawEmail}`);
  }
  if (rawBi && rawBi.length >= 5) {
    keys.push(`bi:${rawBi}`);
  }
  return Array.from(new Set(keys));
}

export function saveApplicationStatusOverride(
  entity: {
    id?: string | null;
    userId?: string | null;
    email?: string | null;
    biNumber?: string | null;
  },
  status: 'aprovado' | 'rejeitado' | 'pendente',
  meta?: {
    approvedAt?: string;
    approvedBy?: string;
    rejectionReason?: string;
    updatedAt?: number;
    type?: PendingApplication['type'];
    scope?: 'administracao' | 'escola';
    adminRole?: AdminStaffRole;
    schoolRole?: SchoolStaffRole;
    roleRequested?: string;
    schoolName?: string;
    schoolId?: string;
    complementaryData?: Record<string, any>;
  }
): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const keys = buildStatusOverrideKeys(entity);
    if (keys.length === 0) return;
    const map = { ...getApplicationStatusOverrides() };
    const existing = resolveApplicationStatusOverride(entity);
    const hasCargoMeta = Boolean(meta?.scope || meta?.type || meta?.roleRequested || meta?.adminRole || meta?.schoolRole);
    const resolvedScope = hasCargoMeta ? meta?.scope : existing?.scope;
    const entry: ApplicationStatusOverride = {
      ...(existing || {}),
      status,
      updatedAt: meta?.updatedAt || Date.now(),
      approvedAt: status === 'rejeitado' ? '' : (meta?.approvedAt ?? existing?.approvedAt),
      approvedBy: meta?.approvedBy ?? existing?.approvedBy,
      rejectionReason: status === 'aprovado' ? '' : (meta?.rejectionReason ?? existing?.rejectionReason),
      ...(hasCargoMeta
        ? {
            type: meta?.type,
            scope: resolvedScope,
            adminRole: resolvedScope === 'administracao' ? meta?.adminRole : undefined,
            schoolRole: resolvedScope === 'escola' ? meta?.schoolRole : undefined,
            roleRequested: meta?.roleRequested,
            schoolName: meta?.schoolName,
            schoolId: resolvedScope === 'escola' ? meta?.schoolId : undefined,
            ...(meta?.complementaryData ? { complementaryData: meta.complementaryData } : {}),
          }
        : {}),
    };
    keys.forEach((k) => {
      map[k] = entry;
    });
    const serialized = JSON.stringify(map);
    localStorage.setItem(STORAGE_KEY_STATUS_OVERRIDES, serialized);
    _cachedStatusOverridesRaw = serialized;
    _cachedStatusOverridesMap = map;
  } catch {}
}

export function resolveApplicationStatusOverride(entity: {
  id?: string | null;
  userId?: string | null;
  email?: string | null;
  biNumber?: string | null;
}): ApplicationStatusOverride | null {
  const keys = buildStatusOverrideKeys(entity);
  if (keys.length === 0) return null;
  const map = getApplicationStatusOverrides();
  let latest: ApplicationStatusOverride | null = null;
  for (const k of keys) {
    const item = map[k];
    if (item && (!latest || (item.updatedAt || 0) >= (latest.updatedAt || 0))) {
      latest = item;
    }
  }
  return latest;
}

function getAppTimestampMs(app?: Partial<PendingApplication> | null): number {
  if (!app) return 0;
  const directMax = Math.max(
    Number((app as any)._cargoUpdatedAt || 0),
    Number((app as any)._updatedAt || 0)
  );
  if (Number.isFinite(directMax) && directMax > 0) return directMax;
  return parseRegistryTimestamp(app);
}

let _cachedDeletedAppIdsRaw: string | null | undefined = undefined;
let _cachedDeletedAppIdsSet: Set<string> = new Set();

function getDeletedApplicationIds(): Set<string> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(STORAGE_KEY_DELETED_APPLICATIONS);
    if (raw === _cachedDeletedAppIdsRaw) {
      return _cachedDeletedAppIdsSet;
    }
    if (!raw) {
      _cachedDeletedAppIdsRaw = raw;
      _cachedDeletedAppIdsSet = new Set();
      return _cachedDeletedAppIdsSet;
    }
    const arr = JSON.parse(raw);
    const nextSet = new Set(Array.isArray(arr) ? arr : []);
    _cachedDeletedAppIdsRaw = raw;
    _cachedDeletedAppIdsSet = nextSet;
    return _cachedDeletedAppIdsSet;
  } catch {
    return new Set();
  }
}

export function normalizeBi(bi?: string | null): string {
  return String(bi || '').trim().replace(/\s+/g, '').toUpperCase();
}

export function addDeletedApplicationId(id: string) {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined' || !id) return;
  try {
    const clean = id.trim().toLowerCase();
    const compact = clean.replace(/\s+/g, '');
    if (!clean || clean === OFFICIAL_DME_ADMIN_EMAIL) return;
    const set = new Set(getDeletedApplicationIds());
    if (!set.has(clean) || (compact && !set.has(compact))) {
      set.add(clean);
      if (compact && compact !== clean) set.add(compact);
      const serialized = JSON.stringify(Array.from(set));
      localStorage.setItem(STORAGE_KEY_DELETED_APPLICATIONS, serialized);
      _cachedDeletedAppIdsRaw = serialized;
      _cachedDeletedAppIdsSet = set;
    }
  } catch {}
}

export function isAccountDeleted(...identifiers: (string | undefined | null)[]): boolean {
  const deletedSet = getDeletedApplicationIds();
  for (const id of identifiers) {
    if (!id) continue;
    const clean = String(id).trim().toLowerCase();
    const compact = clean.replace(/\s+/g, '');
    if (!clean || clean === OFFICIAL_DME_ADMIN_EMAIL) continue;
    if (deletedSet.has(clean) || (compact && deletedSet.has(compact))) return true;
  }
  return false;
}

/**
 * Permanently revokes all credentials, user profiles, and active sessions for a deleted account
 * across localStorage, passwordService, and Cloud Firestore.
 */
export function purgeDeletedAccountCredentials(params: {
  id?: string;
  userId?: string;
  email?: string;
  biNumber?: string;
}): void {
  const normEmail = (params.email || '').trim().toLowerCase();
  const normId = (params.id || '').trim();
  const normUserId = (params.userId || '').trim();
  const normBi = normalizeBi(params.biNumber);

  if (normEmail === OFFICIAL_DME_ADMIN_EMAIL) {
    return;
  }

  if (normId) addDeletedApplicationId(normId);
  if (normUserId) addDeletedApplicationId(normUserId);
  if (normEmail) addDeletedApplicationId(normEmail);
  if (normBi) addDeletedApplicationId(normBi);

  // 1. Revoke stored password and profile extra cache
  if (normEmail) {
    deleteUserCredentials(normEmail);
  }

  // 2. Remove from ucore_registered_users
  try {
    const rawUsers = localStorage.getItem(STORAGE_KEY_USERS);
    if (rawUsers) {
      const users = JSON.parse(rawUsers);
      if (Array.isArray(users)) {
        const nextUsers = users.filter((u: any) => {
          if (!u) return false;
          const uId = String(u.id || '').trim();
          const uEmail = String(u.email || '').trim().toLowerCase();
          const uBi = normalizeBi(u.biNumber);
          if (normId && uId === normId) return false;
          if (normUserId && uId === normUserId) return false;
          if (normEmail && uEmail === normEmail) return false;
          if (normBi && normBi.length >= 5 && uBi === normBi) return false;
          return true;
        });
        localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(nextUsers));
      }
    }
  } catch {}

  // 3. Delete from Firestore USERS_COL
  if (normEmail) {
    deleteUserFromFirestore(normEmail).catch(() => {});
  }
  if (normId) {
    deleteUserFromFirestore(normId).catch(() => {});
  }
  if (normUserId && normUserId !== normId) {
    deleteUserFromFirestore(normUserId).catch(() => {});
  }

  // 4. Terminate active session if the deleted account is currently logged in
  try {
    const rawActive = localStorage.getItem('ucore_active_user');
    if (rawActive) {
      const active = JSON.parse(rawActive);
      if (active) {
        const aId = String(active.id || '').trim();
        const aEmail = String(active.email || '').trim().toLowerCase();
        const aBi = normalizeBi(active.biNumber);
        const isCurrentDeleted =
          (normId && aId === normId) ||
          (normUserId && aId === normUserId) ||
          (normEmail && aEmail === normEmail) ||
          (normBi && normBi.length >= 5 && aBi === normBi);
        if (isCurrentDeleted) {
          localStorage.removeItem('ucore_active_user');
          localStorage.removeItem('ucore_active_role');
          localStorage.removeItem('ucore_session_view');
          localStorage.removeItem('sigre_session_persistent_active');
          localStorage.removeItem('sigre_session_last_active_at');
          sessionStorage.removeItem('ucore_session_active');
          sessionStorage.removeItem('ucore_session_view');
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('sigre-account-revoked', {
                detail: { email: normEmail, id: normUserId || normId },
              })
            );
          }
        }
      }
    }
  } catch {}
}

export function removeDeletedApplicationId(...ids: (string | undefined | null)[]) {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const set = new Set(getDeletedApplicationIds());
    let changed = false;
    ids.forEach((id) => {
      if (id) {
        const clean = String(id).trim().toLowerCase();
        const compact = clean.replace(/\s+/g, '');
        if (set.has(clean)) {
          set.delete(clean);
          changed = true;
        }
        if (compact && set.has(compact)) {
          set.delete(compact);
          changed = true;
        }
      }
    });
    if (changed) {
      const serialized = JSON.stringify(Array.from(set));
      localStorage.setItem(STORAGE_KEY_DELETED_APPLICATIONS, serialized);
      _cachedDeletedAppIdsRaw = serialized;
      _cachedDeletedAppIdsSet = set;
    }
  } catch {}
}

// Seed initial canonical municipal applications hydrated dynamically when fallback seed is needed
export const SEED_PENDING_APPLICATIONS: PendingApplication[] = [];

export function hydrateAuthApprovalSeed(seed: { CANONICAL_APPLICATIONS?: unknown[] }): void {
  if (SEED_PENDING_APPLICATIONS.length > 0 || !Array.isArray(seed.CANONICAL_APPLICATIONS)) return;
  SEED_PENDING_APPLICATIONS.push(...(seed.CANONICAL_APPLICATIONS as PendingApplication[]));
}

export function stripAppIdPrefix(val?: string): string {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/^(dir-dossier-|app-diretor-|app-professor-|app-funcionario-|app-membro_dme-|app-aluno-|app-sim-dir-|app-sim-|app_|app-)/, '');
}

export function isGenericSchoolEmail(email?: string): boolean {
  const e = String(email || '').trim().toLowerCase();
  if (!e) return true;
  return (
    e === 'dme.quessua@med.gov.ao' ||
    e === 'constantino.gomes@gmail.com' ||
    e.startsWith('escola.') ||
    e.startsWith('director@') ||
    e.startsWith('direccao@') ||
    e.startsWith('professor@') ||
    e.endsWith('@med.gov.ao')
  );
}

export function isApplicationTombstoned(rawApp?: Partial<PendingApplication> | null): boolean {
  if (!rawApp) return true;
  if (isBannedSchoolOrEntity(rawApp)) return true;
  const aId = String(rawApp.id || '').trim().toLowerCase();
  const uId = String(rawApp.userId || '').trim().toLowerCase();
  const baseId = stripAppIdPrefix(rawApp.userId || rawApp.id);
  const aEmail = String(rawApp.email || '').trim().toLowerCase();
  const aBi = normalizeBi(rawApp.biNumber);

  if (isAccountDeleted(aId, uId, baseId, !isGenericSchoolEmail(aEmail) ? aEmail : undefined, aBi)) {
    return true;
  }

  const checkCols = ['applications', 'users'];
  for (const col of checkCols) {
    if (aId && isEntityTombstoned(col, aId)) return true;
    if (uId && isEntityTombstoned(col, uId)) return true;
    if (baseId && isEntityTombstoned(col, baseId)) return true;
    if (aEmail && !isGenericSchoolEmail(aEmail) && isEntityTombstoned(col, aEmail)) return true;
    if (aBi && aBi.length >= 5 && isEntityTombstoned(col, aBi)) return true;
  }
  return false;
}

function clearTombstonesForApplication(app: Partial<PendingApplication>): void {
  const normBi = normalizeBi(app.biNumber);
  const cleanEmail = String(app.email || '').trim().toLowerCase();
  const baseId = stripAppIdPrefix(app.userId || app.id);
  removeDeletedApplicationId(
    app.id,
    app.userId,
    baseId || undefined,
    !isGenericSchoolEmail(cleanEmail) ? cleanEmail : undefined,
    normBi || undefined
  );
  const roleCol =
    app.type === 'diretor' || app.schoolRole === 'diretor_geral'
      ? 'directors'
      : app.type === 'membro_dme' || app.scope === 'administracao'
      ? 'dme_staff'
      : app.type === 'funcionario'
      ? 'staff'
      : 'teachers';
  [app.id, app.userId, baseId, !isGenericSchoolEmail(cleanEmail) ? cleanEmail : '', normBi].forEach((ident) => {
    if (ident) {
      removeEntityTombstone('applications', ident);
      removeEntityTombstone('users', ident);
      removeEntityTombstone(roleCol, ident);
    }
  });
}

/**
 * Synthesizes PendingApplication entries from registered users in localStorage
 * who are missing from applications (mirrors server.ts user->application synthesis
 * so Shared/static deployments never miss a registered candidate).
 */
let _reconciledCacheKey: string | null = null;
let _reconciledCacheResult: PendingApplication[] = [];

export function reconcileUsersIntoApplications(): PendingApplication[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return [];
  const rawUsers = localStorage.getItem(STORAGE_KEY_USERS);
  const rawDeleted = localStorage.getItem(STORAGE_KEY_DELETED_APPLICATIONS);
  const rawOverrides = localStorage.getItem(STORAGE_KEY_STATUS_OVERRIDES);
  const rawTombstones = localStorage.getItem('sigre_deleted_entities_tombstones_v1');
  const cacheKey = `${rawUsers || ''}||${rawDeleted || ''}||${rawOverrides || ''}||${rawTombstones || ''}`;
  if (_reconciledCacheKey === cacheKey) {
    return _reconciledCacheResult;
  }

  const synthesized: PendingApplication[] = [];
  try {
    const users: UserAccount[] = rawUsers ? JSON.parse(rawUsers) : [];
    if (!Array.isArray(users)) {
      _reconciledCacheKey = cacheKey;
      _reconciledCacheResult = [];
      return [];
    }

    users.forEach((u: any) => {
      if (!u || u.id === 'usr_dme_quessua') return;
      const uEmail = String(u.email || '').trim().toLowerCase();
      if (uEmail === OFFICIAL_DME_ADMIN_EMAIL) return;
      if (isBannedSchoolOrEntity(u)) return;
      const uBi = normalizeBi(u.biNumber);
      if (
        isAccountDeleted(u.id, uEmail, uBi) ||
        isEntityTombstoned('users', u.id || '') ||
        (uEmail && isEntityTombstoned('users', uEmail)) ||
        isEntityTombstoned('applications', u.id || '') ||
        (uEmail && isEntityTombstoned('applications', uEmail))
      ) {
        return;
      }

      const fullName = `${u.firstName || ''} ${u.lastName || ''}`.trim();
      if (!fullName) return;

      const isDmeScope =
        u.scope === 'administracao' || (u.role === 'admin' && u.scope !== 'escola');
      const appType: PendingApplication['type'] = isDmeScope
        ? 'membro_dme'
        : u.role === 'diretor' && (!u.schoolRole || u.schoolRole === 'diretor_geral')
        ? 'diretor'
        : u.schoolRole && u.schoolRole !== 'professor'
        ? 'funcionario'
        : 'professor';

      const userTs = Math.max(
        Number(u._cargoUpdatedAt || 0),
        Number(u._updatedAt || 0),
        Date.parse(String(u.updatedAt || '')) || 0
      );
      const ov = resolveApplicationStatusOverride({ id: u.id, userId: u.id, email: u.email, biNumber: uBi });
      const baseSlug = stripAppIdPrefix(u.id).replace(/^usr_/, '') || sanitizeIdFallback(uEmail || fullName);
      synthesized.push({
        id: `app-${appType}-${baseSlug}`,
        userId: u.id,
        type: appType,
        scope: isDmeScope ? 'administracao' : 'escola',
        schoolRole: isDmeScope ? undefined : (u.schoolRole || (appType === 'diretor' ? 'diretor_geral' : undefined)),
        adminRole: isDmeScope ? (u.adminRole || u.adminStaffRole) : undefined,
        roleRequested:
          u.cargoTitle ||
          u.roleTitle ||
          (appType === 'diretor'
            ? 'Director(a) de Escola'
            : appType === 'membro_dme'
            ? 'Quadro Técnico da DME'
            : appType === 'funcionario'
            ? 'Subdirector / Quadro Escolar'
            : 'Professor(a)'),
        fullName,
        email: u.email || '',
        phone: u.phone || '',
        biNumber: uBi,
        schoolName: (isDmeScope ? 'Direcção Municipal da Educação de Quêssua' : (u.schoolName || 'Unidade Escolar')).trim().replace(/\s+/g, ' '),
        schoolId: isDmeScope ? undefined : u.schoolId,
        municipality: u.municipalityOrDepartment || u.municipality || 'Quêssua (Malanje)',
        targetApproverRole: 'admin',
        targetApproverEmail: OFFICIAL_DME_ADMIN_EMAIL,
        approverDirectorName: `Director Municipal da Educação (${OFFICIAL_DME_ADMIN_EMAIL})`,
        subject: u.subject,
        gradeClass: u.gradeClass,
        status: (() => {
          if (ov && (!userTs || (ov.updatedAt || 0) >= userTs)) return ov.status;
          if (u.status === 'rejeitado') return 'rejeitado';
          if (u.status === 'ativo' || Boolean(u.approvedAt)) return 'aprovado';
          return 'pendente';
        })(),
        isPreRegistered: Boolean(u.isPreRegistered),
        createdAt: u.submittedAt || u.createdAt || new Date().toLocaleString('pt-AO'),
        approvedAt: u.status === 'rejeitado' ? '' : u.approvedAt,
        approvedBy: u.approvedBy,
        rejectionReason: u.rejectionReason,
        passwordVerifier: u.passwordVerifier,
        ...(userTs > 0 ? ({ _updatedAt: userTs, _cargoUpdatedAt: Number(u._cargoUpdatedAt || 0) || undefined } as any) : {}),
      });
    });
  } catch {}
  _reconciledCacheKey = cacheKey;
  _reconciledCacheResult = synthesized;
  return synthesized;
}

function sanitizeIdFallback(val: string): string {
  return val.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || String(Date.now());
}

/**
 * Ensures any approved applications received from Firestore/server also promote local users
 * and synchronize school/director/teacher/staff/DME rosters on this device.
 */
function reconcileApprovedAppsIntoLocalUsersAndRosters(apps: PendingApplication[]): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined' || !Array.isArray(apps) || apps.length === 0) return;
  const approvedApps = apps.filter((a) => a && a.status !== 'rejeitado' && (a.status === 'aprovado' || Boolean(a.approvedAt)));
  const rejectedApps = apps.filter((a) => a && a.status === 'rejeitado');
  if (approvedApps.length === 0 && rejectedApps.length === 0) return;

  try {
    const rawUsers = localStorage.getItem(STORAGE_KEY_USERS);
    const parsedUsers: any[] = rawUsers ? JSON.parse(rawUsers) : [];
    const nextUsers = Array.isArray(parsedUsers) ? [...parsedUsers] : [];
    let usersChanged = false;

    for (const appItem of approvedApps) {
      const aUid = String(appItem.userId || '').trim().toLowerCase();
      const aId = String(appItem.id || '').trim().toLowerCase();
      const aBase = stripAppIdPrefix(appItem.userId || appItem.id);
      const aEmail = String(appItem.email || '').trim().toLowerCase();
      const aBi = normalizeBi(appItem.biNumber);
      const isGeneric = isGenericSchoolEmail(aEmail);

      let matchedIdx = -1;
      for (let i = 0; i < nextUsers.length; i++) {
        const u = nextUsers[i];
        if (!u) continue;
        const uId = String(u.id || '').trim().toLowerCase();
        const uBase = stripAppIdPrefix(u.id);
        const uEmail = String(u.email || '').trim().toLowerCase();
        const uBi = normalizeBi(u.biNumber);
        if (
          (aUid && uId === aUid) ||
          (aId && uId === aId) ||
          (aBase && uBase && aBase === uBase) ||
          (!isGeneric && aEmail && uEmail === aEmail) ||
          (aBi.length >= 5 && uBi === aBi)
        ) {
          matchedIdx = i;
          const isMasterEmail = uEmail === OFFICIAL_DME_ADMIN_EMAIL;
          const appUpdatedTs = Number((appItem as any)._updatedAt || 0);
          const userCargoTs = Number(u._cargoUpdatedAt || 0);
          const appIsDme =
            appItem.scope === 'administracao' ||
            appItem.type === 'membro_dme' ||
            Boolean(appItem.adminRole);
          const appIsTeacher =
            appItem.type === 'professor' || appItem.schoolRole === 'professor';

          const desiredFromApp = isMasterEmail
            ? normalizeUserCargoFields({ ...u, status: 'ativo' })
            : normalizeUserCargoFields({
                ...u,
                id: u.id || appItem.userId || appItem.id,
                firstName:
                  u.firstName ||
                  String(appItem.fullName || '').trim().split(/\s+/)[0] ||
                  'Utilizador',
                lastName:
                  u.lastName !== undefined
                    ? u.lastName
                    : String(appItem.fullName || '').trim().split(/\s+/).slice(1).join(' '),
                email: u.email || aEmail,
                role: appIsDme ? 'admin' : appIsTeacher ? 'professor' : 'diretor',
                scope: appIsDme ? 'administracao' : 'escola',
                adminRole: appIsDme
                  ? appItem.adminRole || inferAdminStaffRole(appItem)
                  : undefined,
                adminStaffRole: appIsDme
                  ? appItem.adminRole || inferAdminStaffRole(appItem)
                  : undefined,
                schoolRole: appIsDme
                  ? undefined
                  : appItem.schoolRole || inferSchoolStaffRole(appItem),
                cargoTitle: appItem.roleRequested || u.cargoTitle,
                schoolName:
                  appItem.schoolName ||
                  (appIsDme
                    ? 'Direcção Municipal da Educação de Quêssua'
                    : u.schoolName),
                schoolId: appIsDme ? undefined : appItem.schoolId || u.schoolId,
                status: 'ativo',
              });

          const cargoDiffers =
            !isMasterEmail &&
            (u.role !== desiredFromApp.role ||
              u.scope !== desiredFromApp.scope ||
              u.adminRole !== desiredFromApp.adminRole ||
              u.adminStaffRole !== desiredFromApp.adminStaffRole ||
              u.schoolRole !== desiredFromApp.schoolRole ||
              (desiredFromApp.cargoTitle && u.cargoTitle !== desiredFromApp.cargoTitle) ||
              (desiredFromApp.schoolName && u.schoolName !== desiredFromApp.schoolName));

          if (u.status !== 'ativo' || (cargoDiffers && appUpdatedTs >= userCargoTs)) {
            nextUsers[i] = {
              ...desiredFromApp,
              status: 'ativo',
              approvedAt: u.approvedAt || appItem.approvedAt || new Date().toLocaleString('pt-AO'),
              approvedBy: appItem.approvedBy || u.approvedBy,
              rejectionReason: '',
              _cargoUpdatedAt: Math.max(appUpdatedTs, userCargoTs),
            };
            usersChanged = true;
          }
        }
      }

      if (matchedIdx === -1 && aEmail && !isGeneric) {
        const parts = String(appItem.fullName || '').trim().split(/\s+/).filter(Boolean);
        const isDme =
          appItem.scope === 'administracao' ||
          appItem.type === 'membro_dme' ||
          Boolean(appItem.adminRole);
        const isProf = appItem.type === 'professor' || appItem.schoolRole === 'professor';
        const normalizedNewUser = normalizeUserCargoFields({
          id: appItem.userId || appItem.id,
          firstName: parts[0] || 'Utilizador',
          lastName: parts.slice(1).join(' '),
          email: aEmail,
          role: isDme ? 'admin' : isProf ? 'professor' : 'diretor',
          scope: isDme ? 'administracao' : 'escola',
          schoolRole: isDme ? undefined : appItem.schoolRole || (isProf ? 'professor' : 'diretor_geral'),
          adminRole: isDme ? appItem.adminRole || inferAdminStaffRole(appItem) : undefined,
          adminStaffRole: isDme ? appItem.adminRole || inferAdminStaffRole(appItem) : undefined,
          cargoTitle: appItem.roleRequested || undefined,
          schoolName:
            appItem.schoolName ||
            (isDme ? 'Direcção Municipal da Educação de Quêssua' : 'Unidade Escolar'),
          schoolId: isDme ? undefined : appItem.schoolId,
          municipalityOrDepartment: appItem.municipality || 'Quêssua',
          biNumber: appItem.biNumber,
          phone: appItem.phone || '',
          subject: appItem.subject,
          gradeClass: appItem.gradeClass,
          passwordVerifier: appItem.passwordVerifier,
          status: 'ativo',
          approvedAt: appItem.approvedAt,
          approvedBy: appItem.approvedBy,
          approverTargetRole: 'admin',
          approverTargetEmail: OFFICIAL_DME_ADMIN_EMAIL,
          _cargoUpdatedAt: Number((appItem as any)._updatedAt || 0),
        });
        nextUsers.push(normalizedNewUser);
        usersChanged = true;
      }
    }

    // Reconcile rejected/invalidated applications ONLY when no approved application exists for the same identity
    for (const rejApp of rejectedApps) {
      const rUid = String(rejApp.userId || '').trim().toLowerCase();
      const rId = String(rejApp.id || '').trim().toLowerCase();
      const rBase = stripAppIdPrefix(rejApp.userId || rejApp.id);
      const rEmail = String(rejApp.email || '').trim().toLowerCase();
      const rBi = normalizeBi(rejApp.biNumber);
      const isGeneric = isGenericSchoolEmail(rEmail);
      const rejTs = getAppTimestampMs(rejApp);

      const hasMatchingApproved = approvedApps.some((ap) => {
        const aUid = String(ap.userId || '').trim().toLowerCase();
        const aId = String(ap.id || '').trim().toLowerCase();
        const aBase = stripAppIdPrefix(ap.userId || ap.id);
        const aEmail = String(ap.email || '').trim().toLowerCase();
        const aBi = normalizeBi(ap.biNumber);
        return (
          (rUid && (aUid === rUid || aId === rUid)) ||
          (rBase && aBase && aBase === rBase) ||
          (!isGeneric && rEmail && aEmail === rEmail) ||
          (rBi.length >= 5 && aBi === rBi)
        );
      });
      if (hasMatchingApproved) continue;

      for (let i = 0; i < nextUsers.length; i++) {
        const u = nextUsers[i];
        if (!u) continue;
        const uId = String(u.id || '').trim().toLowerCase();
        const uBase = stripAppIdPrefix(u.id);
        const uEmail = String(u.email || '').trim().toLowerCase();
        const uBi = normalizeBi(u.biNumber);
        if (uEmail === OFFICIAL_DME_ADMIN_EMAIL) continue;
        if (
          (rUid && uId === rUid) ||
          (rId && uId === rId) ||
          (rBase && uBase && rBase === uBase) ||
          (!isGeneric && rEmail && uEmail === rEmail) ||
          (rBi.length >= 5 && uBi === rBi)
        ) {
          const userTs = parseRegistryTimestamp(u);
          if (u.status === 'ativo' && userTs > 0 && rejTs > 0 && userTs >= rejTs) {
            continue;
          }
          if (u.status !== 'rejeitado' || u.approvedAt) {
            nextUsers[i] = {
              ...u,
              status: 'rejeitado',
              approvedAt: '',
              rejectionReason: rejApp.rejectionReason || u.rejectionReason || 'Homologação invalidada pela Administração Municipal.',
            };
            usersChanged = true;
          }
        }
      }
    }

    if (usersChanged) {
      const prevWinFlag = Boolean((window as any).__SIGRE_APPLYING_SERVER_STATE);
      (window as any).__SIGRE_APPLYING_SERVER_STATE = true;
      try {
        localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(nextUsers));
      } finally {
        (window as any).__SIGRE_APPLYING_SERVER_STATE = prevWinFlag;
      }
    }

    // Also update currently logged-in active user if their application became approved or invalidated
    const activeRaw = localStorage.getItem('ucore_active_user');
    if (activeRaw) {
      const active = JSON.parse(activeRaw);
      if (active) {
        const acId = String(active.id || '').trim().toLowerCase();
        const acEm = String(active.email || '').trim().toLowerCase();
        const acBi = normalizeBi(active.biNumber);
        const isMaster = acEm === OFFICIAL_DME_ADMIN_EMAIL;

        if (!isMaster) {
          const matchedApprovedForActive = approvedApps.find((a) => {
            const aUid = String(a.userId || '').trim().toLowerCase();
            const aId = String(a.id || '').trim().toLowerCase();
            const aEm = String(a.email || '').trim().toLowerCase();
            const aBi = normalizeBi(a.biNumber);
            return (
              (acId && (aUid === acId || aId === acId)) ||
              (acEm && !isGenericSchoolEmail(acEm) && aEm === acEm) ||
              (acBi.length >= 5 && aBi === acBi)
            );
          });
          const matchedRejected = !matchedApprovedForActive
            ? rejectedApps.find((a) => {
                const aUid = String(a.userId || '').trim().toLowerCase();
                const aId = String(a.id || '').trim().toLowerCase();
                const aEm = String(a.email || '').trim().toLowerCase();
                const aBi = normalizeBi(a.biNumber);
                return (
                  (acId && (aUid === acId || aId === acId)) ||
                  (acEm && !isGenericSchoolEmail(acEm) && aEm === acEm) ||
                  (acBi.length >= 5 && aBi === acBi)
                );
              })
            : undefined;
          if (matchedRejected && active.status !== 'rejeitado') {
            active.status = 'rejeitado';
            active.approvedAt = '';
            active.rejectionReason = matchedRejected.rejectionReason || 'Homologação invalidada pela Administração Municipal.';
            localStorage.setItem('ucore_active_user', JSON.stringify(active));
          }
        }

        if (active.status !== 'ativo' && active.status !== 'rejeitado') {
          const matchedApproved = approvedApps.find((a) => {
            const aUid = String(a.userId || '').trim().toLowerCase();
            const aId = String(a.id || '').trim().toLowerCase();
            const aEm = String(a.email || '').trim().toLowerCase();
            const aBi = normalizeBi(a.biNumber);
            return (
              (acId && (aUid === acId || aId === acId)) ||
              (acEm && !isGenericSchoolEmail(acEm) && aEm === acEm) ||
              (acBi.length >= 5 && aBi === acBi)
            );
          });
          if (matchedApproved) {
            active.status = 'ativo';
            active.approvedAt = matchedApproved.approvedAt || new Date().toLocaleString('pt-AO');
            active.approvedBy = matchedApproved.approvedBy || `Direcção Municipal da Educação (${OFFICIAL_DME_ADMIN_EMAIL})`;
            localStorage.setItem('ucore_active_user', JSON.stringify(active));
          }
        }
      }
    }
  } catch {}
}

/**
 * Canonically deduplicates and unifies homologation applications across all devices.
 * Respects explicit invalidations ('rejeitado') and re-validations ('aprovado') via timestamps and status overrides.
 */
export function deduplicateApplicationsList(apps: PendingApplication[]): PendingApplication[] {
  if (!Array.isArray(apps) || apps.length === 0) return [];
  const canonical: PendingApplication[] = [];
  const byId = new Map<string, number>();
  const byUid = new Map<string, number>();
  const byBaseId = new Map<string, number>();
  const byBi = new Map<string, number>();
  const byEmail = new Map<string, number>();
  const byNameType = new Map<string, number[]>();

  const indexCanonicalEntry = (idx: number, entry: PendingApplication) => {
    const cId = String(entry.id || '').trim().toLowerCase();
    const cUid = String(entry.userId || '').trim().toLowerCase();
    const cBase = stripAppIdPrefix(entry.userId || entry.id);
    const cBi = normalizeBi(entry.biNumber);
    const cEmail = String(entry.email || '').trim().toLowerCase();
    const cName = normalizeSchoolText(entry.fullName);
    if (cId && !byId.has(cId)) byId.set(cId, idx);
    if (cUid && !byUid.has(cUid)) byUid.set(cUid, idx);
    if (cBase && !byBaseId.has(cBase)) byBaseId.set(cBase, idx);
    if (cBi && cBi.length >= 5 && !byBi.has(cBi)) byBi.set(cBi, idx);
    if (cEmail && !isGenericSchoolEmail(cEmail) && !byEmail.has(cEmail)) byEmail.set(cEmail, idx);
    if (cName && entry.type) {
      const ntKey = `${entry.type}::${cName}`;
      const bucket = byNameType.get(ntKey);
      if (bucket) {
        if (!bucket.includes(idx)) bucket.push(idx);
      } else {
        byNameType.set(ntKey, [idx]);
      }
    }
  };

  for (const rawApp of apps) {
    if (!rawApp || isApplicationTombstoned(rawApp)) continue;
    const aId = String(rawApp.id || '').trim().toLowerCase();
    const uId = String(rawApp.userId || '').trim().toLowerCase();
    const baseId = stripAppIdPrefix(rawApp.userId || rawApp.id);
    const aEmail = String(rawApp.email || '').trim().toLowerCase();
    const aBi = normalizeBi(rawApp.biNumber);
    const aName = normalizeSchoolText(rawApp.fullName);
    const aSchool = normalizeSchoolText(rawApp.schoolName);

    const cleanSchoolName = rawApp.schoolName ? rawApp.schoolName.trim().replace(/\s+/g, ' ') : rawApp.schoolName;
    const rawTs = getAppTimestampMs(rawApp);
    const localOverride = resolveApplicationStatusOverride(rawApp);

    // If rawApp from Firestore/server has an explicit newer timestamp with 'rejeitado' or 'aprovado',
    // OR if rawApp is already approved while local override is merely a stale 'pendente', promote override.
    let activeOverride = localOverride;
    if (
      (rawApp.status === 'aprovado' && localOverride?.status === 'pendente') ||
      (rawTs > 0 &&
        (rawApp.status === 'rejeitado' || rawApp.status === 'aprovado') &&
        (!localOverride || (rawTs > (localOverride.updatedAt || 0) && localOverride.status !== rawApp.status)))
    ) {
      saveApplicationStatusOverride(rawApp, rawApp.status, {
        approvedAt: rawApp.status === 'rejeitado' ? '' : rawApp.approvedAt,
        approvedBy: rawApp.approvedBy,
        rejectionReason: rawApp.status === 'aprovado' ? '' : rawApp.rejectionReason,
        updatedAt: rawTs || Date.now(),
        type: rawApp.type,
        scope: rawApp.scope === 'administracao' || rawApp.type === 'membro_dme' ? 'administracao' : 'escola',
        adminRole: rawApp.adminRole,
        schoolRole: rawApp.schoolRole,
        roleRequested: rawApp.roleRequested,
        schoolName: cleanSchoolName,
        schoolId: rawApp.schoolId,
        complementaryData: rawApp.complementaryData,
      });
      activeOverride = resolveApplicationStatusOverride(rawApp);
    }

    const overrideTs = Number(activeOverride?.updatedAt || 0);
    const applyOverride = Boolean(
      activeOverride &&
        !(rawApp.status === 'aprovado' && activeOverride.status === 'pendente') &&
        (activeOverride.status === 'rejeitado' && (rawApp.status === 'aprovado' || Boolean(rawApp.approvedAt))
          ? rawTs > 0 && overrideTs > rawTs
          : !rawTs || overrideTs >= rawTs)
    );
    let resolvedStatus: 'pendente' | 'aprovado' | 'rejeitado';
    if (applyOverride && activeOverride) {
      resolvedStatus = activeOverride.status;
    } else if (rawApp.status === 'rejeitado') {
      resolvedStatus = 'rejeitado';
    } else if (rawApp.status === 'aprovado' || Boolean(rawApp.approvedAt)) {
      resolvedStatus = 'aprovado';
    } else {
      resolvedStatus = 'pendente';
    }

    const hasOverrideCargo = Boolean(
      applyOverride &&
        activeOverride &&
        (activeOverride.scope || activeOverride.type || activeOverride.roleRequested || activeOverride.adminRole || activeOverride.schoolRole)
    );
    const effectiveAppScope = hasOverrideCargo && activeOverride?.scope
      ? activeOverride.scope
      : rawApp.scope === 'administracao' || rawApp.type === 'membro_dme'
      ? 'administracao'
      : 'escola';
    const effectiveUpdatedTs = Math.max(rawTs, applyOverride ? (activeOverride?.updatedAt || 0) : 0);

    const app: PendingApplication = {
      ...rawApp,
      ...(aBi ? { biNumber: aBi } : {}),
      ...(cleanSchoolName ? { schoolName: cleanSchoolName } : {}),
      ...(hasOverrideCargo && activeOverride
        ? {
            type: activeOverride.type || rawApp.type,
            scope: effectiveAppScope,
            adminRole: effectiveAppScope === 'administracao' ? (activeOverride.adminRole || rawApp.adminRole) : undefined,
            schoolRole: effectiveAppScope === 'escola' ? (activeOverride.schoolRole || rawApp.schoolRole) : undefined,
            roleRequested: activeOverride.roleRequested || rawApp.roleRequested,
            schoolName:
              effectiveAppScope === 'administracao'
                ? 'Direcção Municipal da Educação de Quêssua'
                : (activeOverride.schoolName || cleanSchoolName || rawApp.schoolName),
            schoolId: effectiveAppScope === 'escola' ? (activeOverride.schoolId || rawApp.schoolId) : undefined,
            complementaryData: activeOverride.complementaryData || rawApp.complementaryData,
          }
        : {
            scope: effectiveAppScope,
            adminRole: effectiveAppScope === 'administracao' ? rawApp.adminRole : undefined,
            schoolRole: effectiveAppScope === 'escola' ? rawApp.schoolRole : undefined,
            schoolId: effectiveAppScope === 'escola' ? rawApp.schoolId : undefined,
          }),
      targetApproverRole: 'admin',
      targetApproverEmail: OFFICIAL_DME_ADMIN_EMAIL,
      approverDirectorName: `Director Municipal da Educação (${OFFICIAL_DME_ADMIN_EMAIL})`,
      status: resolvedStatus,
      ...(effectiveUpdatedTs > 0 ? ({ _updatedAt: effectiveUpdatedTs } as any) : {}),
      ...(resolvedStatus === 'rejeitado'
        ? {
            approvedAt: '',
            rejectionReason:
              activeOverride?.rejectionReason ||
              rawApp.rejectionReason ||
              'Homologação invalidada pela Administração Municipal.',
            ...(activeOverride?.approvedBy ? { approvedBy: activeOverride.approvedBy } : {}),
          }
        : resolvedStatus === 'aprovado'
        ? {
            approvedAt: activeOverride?.approvedAt || rawApp.approvedAt || new Date().toLocaleString('pt-AO'),
            approvedBy: activeOverride?.approvedBy || rawApp.approvedBy,
            rejectionReason: '',
          }
        : {}),
    };

    let existingIdx = -1;
    if (aId && byId.has(aId)) existingIdx = byId.get(aId)!;
    else if (uId && byUid.has(uId)) existingIdx = byUid.get(uId)!;
    else if (baseId && byBaseId.has(baseId)) existingIdx = byBaseId.get(baseId)!;
    else if (aBi && aBi.length >= 5 && byBi.has(aBi)) existingIdx = byBi.get(aBi)!;
    else if (aEmail && !isGenericSchoolEmail(aEmail) && byEmail.has(aEmail)) existingIdx = byEmail.get(aEmail)!;
    else if (aName && app.type) {
      const bucket = byNameType.get(`${app.type}::${aName}`);
      if (bucket) {
        for (const candIdx of bucket) {
          const c = canonical[candIdx];
          if (!c) continue;
          const cBi = normalizeBi(c.biNumber);
          const cEmail = String(c.email || '').trim().toLowerCase();
          const cSchool = normalizeSchoolText(c.schoolName);
          if (aBi.length >= 5 && cBi.length >= 5 && aBi !== cBi) continue;
          if (!isGenericSchoolEmail(aEmail) && !isGenericSchoolEmail(cEmail) && aEmail !== cEmail) continue;
          if (!aSchool || !cSchool || aSchool === cSchool || app.type === 'membro_dme') {
            existingIdx = candIdx;
            break;
          }
        }
      }
    }

    if (existingIdx >= 0) {
      const prev = canonical[existingIdx];
      const prevTs = getAppTimestampMs(prev);
      const appTs = getAppTimestampMs(app);
      const combinedOverride = resolveApplicationStatusOverride({
        id: prev.id || app.id,
        userId: prev.userId || app.userId,
        email: !isGenericSchoolEmail(prev.email) ? prev.email : app.email,
        biNumber: prev.biNumber || app.biNumber,
      });

      let finalStatus: 'pendente' | 'aprovado' | 'rejeitado';
      const maxTs = Math.max(prevTs, appTs);
      const combOvTs = Number(combinedOverride?.updatedAt || 0);
      const hasAnyApproved = prev.status === 'aprovado' || app.status === 'aprovado';
      if (
        combinedOverride &&
        (combinedOverride.status === 'rejeitado' && hasAnyApproved
          ? maxTs > 0 && combOvTs > maxTs
          : combOvTs >= maxTs)
      ) {
        finalStatus = combinedOverride.status;
      } else if (prevTs !== appTs && maxTs > 0) {
        finalStatus = appTs > prevTs ? app.status : prev.status;
      } else if (hasAnyApproved) {
        finalStatus = 'aprovado';
      } else if (prev.status === 'rejeitado' || app.status === 'rejeitado') {
        finalStatus = 'rejeitado';
      } else {
        finalStatus = 'pendente';
      }

      const preferNew =
        appTs > prevTs ||
        (appTs === prevTs && app.status === finalStatus && prev.status !== finalStatus);
      const primary = preferNew ? app : prev;
      const secondary = preferNew ? prev : app;
      const overrideWinsCargo = Boolean(
        combinedOverride &&
          (combinedOverride.updatedAt || 0) >= Math.max(prevTs, appTs) &&
          (combinedOverride.scope || combinedOverride.type || combinedOverride.roleRequested)
      );
      const mergedScope = overrideWinsCargo && combinedOverride?.scope
        ? combinedOverride.scope
        : primary.scope === 'administracao' || primary.type === 'membro_dme'
        ? 'administracao'
        : 'escola';
      const mergedTs = Math.max(prevTs, appTs, combinedOverride?.updatedAt || 0);

      const mergedEntry: PendingApplication = {
        ...secondary,
        ...primary,
        id: prev.id || app.id,
        userId: prev.userId || app.userId,
        email: !isGenericSchoolEmail(primary.email)
          ? primary.email
          : !isGenericSchoolEmail(secondary.email)
          ? secondary.email
          : primary.email || secondary.email,
        biNumber: primary.biNumber || secondary.biNumber,
        type: (overrideWinsCargo ? combinedOverride?.type : undefined) || primary.type || secondary.type,
        scope: mergedScope,
        adminRole:
          mergedScope === 'administracao'
            ? (overrideWinsCargo ? combinedOverride?.adminRole : undefined) || primary.adminRole || secondary.adminRole
            : undefined,
        schoolRole:
          mergedScope === 'escola'
            ? (overrideWinsCargo ? combinedOverride?.schoolRole : undefined) || primary.schoolRole || secondary.schoolRole
            : undefined,
        roleRequested:
          (overrideWinsCargo ? combinedOverride?.roleRequested : undefined) || primary.roleRequested || secondary.roleRequested,
        schoolName: (
          mergedScope === 'administracao'
            ? 'Direcção Municipal da Educação de Quêssua'
            : (overrideWinsCargo ? combinedOverride?.schoolName : undefined) || primary.schoolName || secondary.schoolName || ''
        )
          .trim()
          .replace(/\s+/g, ' '),
        schoolId:
          mergedScope === 'escola'
            ? (overrideWinsCargo ? combinedOverride?.schoolId : undefined) || primary.schoolId || secondary.schoolId
            : undefined,
        targetApproverRole: 'admin',
        targetApproverEmail: OFFICIAL_DME_ADMIN_EMAIL,
        approverDirectorName: `Director Municipal da Educação (${OFFICIAL_DME_ADMIN_EMAIL})`,
        status: finalStatus,
        approvedAt:
          finalStatus === 'rejeitado'
            ? ''
            : combinedOverride?.approvedAt || primary.approvedAt || secondary.approvedAt,
        approvedBy: combinedOverride?.approvedBy || primary.approvedBy || secondary.approvedBy,
        rejectionReason:
          finalStatus === 'rejeitado'
            ? combinedOverride?.rejectionReason ||
              primary.rejectionReason ||
              secondary.rejectionReason ||
              'Homologação invalidada pela Administração Municipal.'
            : '',
        complementaryData:
          (overrideWinsCargo ? combinedOverride?.complementaryData : undefined) ||
          primary.complementaryData ||
          secondary.complementaryData,
        ...(mergedTs > 0 ? ({ _updatedAt: mergedTs } as any) : {}),
      };
      canonical[existingIdx] = mergedEntry;
      indexCanonicalEntry(existingIdx, mergedEntry);
    } else {
      const nextIdx = canonical.length;
      canonical.push(app);
      indexCanonicalEntry(nextIdx, app);
    }
  }

  return canonical;
}

let _pendingAppsCacheSnap: {
  rawApps: string | null;
  rawUsers: string | null;
  rawOverrides: string | null;
  rawDeleted: string | null;
  rawTomb: string | null;
  seedLen: number;
  seedRef: unknown;
} | null = null;
let _pendingAppsCacheResult: PendingApplication[] = [];

export function getPendingApplications(type?: string): PendingApplication[] {
  const hasStorage = typeof window !== 'undefined' && typeof localStorage !== 'undefined';
  const seedMod = getLoadedCanonicalSeedSync();
  const rawAppsPre = hasStorage ? localStorage.getItem(STORAGE_KEY_APPLICATIONS) : null;
  const rawUsersPre = hasStorage ? localStorage.getItem(STORAGE_KEY_USERS) : null;
  const rawOverridesPre = hasStorage ? localStorage.getItem(STORAGE_KEY_STATUS_OVERRIDES) : null;
  const rawDeletedPre = hasStorage ? localStorage.getItem(STORAGE_KEY_DELETED_APPLICATIONS) : null;
  const rawTombPre = hasStorage ? localStorage.getItem('sigre_deleted_entities_tombstones_v1') : null;

  if (
    _pendingAppsCacheSnap &&
    _pendingAppsCacheSnap.rawApps === rawAppsPre &&
    _pendingAppsCacheSnap.rawUsers === rawUsersPre &&
    _pendingAppsCacheSnap.rawOverrides === rawOverridesPre &&
    _pendingAppsCacheSnap.rawDeleted === rawDeletedPre &&
    _pendingAppsCacheSnap.rawTomb === rawTombPre &&
    _pendingAppsCacheSnap.seedLen === SEED_PENDING_APPLICATIONS.length &&
    _pendingAppsCacheSnap.seedRef === seedMod
  ) {
    return type ? _pendingAppsCacheResult.filter((a) => a.type === type) : [..._pendingAppsCacheResult];
  }

  let list: PendingApplication[] = [];
  try {
    const seedUsers = seedMod?.CANONICAL_USERS;
    if (hasStorage && (!rawUsersPre || rawUsersPre === '[]') && Array.isArray(seedUsers) && seedUsers.length > 0) {
      localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(seedUsers));
    }
    const seedApps =
      SEED_PENDING_APPLICATIONS.length > 0
        ? SEED_PENDING_APPLICATIONS
        : ((seedMod?.CANONICAL_APPLICATIONS as PendingApplication[]) || []);
    const userBackedApps = reconcileUsersIntoApplications();
    if (rawAppsPre) {
      const parsed = JSON.parse(rawAppsPre);
      if (Array.isArray(parsed) && parsed.length > 0) {
        list = deduplicateApplicationsList([...parsed, ...userBackedApps, ...seedApps]);
      }
    }
    if (list.length === 0) {
      list = deduplicateApplicationsList([...userBackedApps, ...seedApps]);
      if (list.length > 0) {
        writeApplicationsWithoutDirtyEcho(list);
      }
    }
  } catch {
    list = deduplicateApplicationsList(SEED_PENDING_APPLICATIONS);
  }

  if (hasStorage) {
    _pendingAppsCacheSnap = {
      rawApps: localStorage.getItem(STORAGE_KEY_APPLICATIONS),
      rawUsers: localStorage.getItem(STORAGE_KEY_USERS),
      rawOverrides: localStorage.getItem(STORAGE_KEY_STATUS_OVERRIDES),
      rawDeleted: localStorage.getItem(STORAGE_KEY_DELETED_APPLICATIONS),
      rawTomb: localStorage.getItem('sigre_deleted_entities_tombstones_v1'),
      seedLen: SEED_PENDING_APPLICATIONS.length,
      seedRef: seedMod,
    };
    _pendingAppsCacheResult = list;
  }

  return type ? list.filter((a) => a.type === type) : [...list];
}

let applicationsSyncInFlight: Promise<PendingApplication[]> | null = null;
let lastApplicationsSyncAt = 0;

function writeApplicationsWithoutDirtyEcho(apps: PendingApplication[]): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  const prevWinFlag = Boolean((window as any).__SIGRE_APPLYING_SERVER_STATE);
  (window as any).__SIGRE_APPLYING_SERVER_STATE = true;
  try {
    localStorage.setItem(STORAGE_KEY_APPLICATIONS, JSON.stringify(apps));
  } catch (err) {
    console.warn('[authApprovalStorage] Falha ao gravar candidaturas no localStorage:', err);
  } finally {
    (window as any).__SIGRE_APPLYING_SERVER_STATE = prevWinFlag;
  }
}

/**
 * Synchronizes pending applications from the backend server (primary, instant) and Firestore cloud
 * so applications created on any device appear immediately in dmedoquessua@gmail.com.
 * Uses an in-flight singleton mutex so simultaneous callers share a single fast request.
 */
const pushedAppStatusToFirestore = new Map<string, string>();

/**
 * Synchronizes pending & approved applications bidirectionally between Cloud Firestore
 * (shared across ALL devices, Preview & Shared URLs) and the backend server (/api/network/applications)
 * so approvals and registrations made on ANY device reflect immediately everywhere.
 */
export async function syncApplicationsFromServer(force: boolean = false): Promise<PendingApplication[]> {
  if (applicationsSyncInFlight) {
    return applicationsSyncInFlight;
  }
  const now = Date.now();
  if (!force && now - lastApplicationsSyncAt < 10_000) {
    return getPendingApplications();
  }

  applicationsSyncInFlight = (async (): Promise<PendingApplication[]> => {
    try {
      const combined: PendingApplication[] = [];

      // 1. Fetch Express server (only when Express API backend is active) AND Cloud Firestore in parallel
      const [serverResult, firestoreResult] = await Promise.allSettled([
        isExpressApiAvailable()
          ? Promise.race([
              buildSigreAuthHeaders({ Accept: 'application/json' }).then((headers) =>
                fetch('/api/network/applications', { credentials: 'include', headers }).then((r) =>
                  checkExpressApiResponse(r) ? r.json() : null
                )
              ),
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
            ])
          : Promise.resolve(null),
        Promise.race([
          fetchApplicationsFromFirestoreWithStatus('todos', 500, { fromServer: force }),
          new Promise<{ apps: PendingApplication[]; ok: boolean; quotaExhausted: boolean }>((resolve) =>
            setTimeout(() => resolve({ apps: [], ok: false, quotaExhausted: false }), 12000)
          ),
        ]),
      ]);

      const serverApps: PendingApplication[] =
        serverResult.status === 'fulfilled' && serverResult.value && Array.isArray(serverResult.value.applications)
          ? serverResult.value.applications
          : [];
      const firestoreReadSucceeded =
        firestoreResult.status === 'fulfilled' && firestoreResult.value?.ok === true;
      const firestoreApps: PendingApplication[] =
        firestoreReadSucceeded && Array.isArray(firestoreResult.value.apps)
          ? firestoreResult.value.apps.filter((a) => a && !isApplicationTombstoned(a))
          : [];

      // Heal stale local sigre_deleted_application_ids_v1 for applications that are live (non-tombstoned) in Cloud
      if (firestoreApps.length > 0) {
        firestoreApps.forEach((fa) => {
          removeDeletedApplicationId(fa.id, fa.userId, fa.email, normalizeBi(fa.biNumber));
        });
        combined.push(...firestoreApps);
      }
      // Never wipe local/server applications when cloud returned 0 rows (e.g. unauthenticated pre-login RLS read)
      if ((!firestoreReadSucceeded || firestoreApps.length === 0) && serverApps.length > 0) {
        const liveServerApps = serverApps.filter((a) => a && !isApplicationTombstoned(a));
        liveServerApps.forEach((sa) => {
          removeDeletedApplicationId(sa.id, sa.userId, sa.email, normalizeBi(sa.biNumber));
        });
        combined.push(...liveServerApps);
      }

      // Preserve local cache whenever both cloud and Express returned empty so accounts are never wiped
      if (combined.length === 0) {
        const localApps = getPendingApplications();
        const userBackedApps = reconcileUsersIntoApplications();
        combined.push(...localApps, ...userBackedApps);
      }

      // 3. Canonically deduplicate & unify so no candidate is duplicated and 'aprovado' ALWAYS wins over 'pendente'
      const merged = deduplicateApplicationsList(combined);
      reconcileApprovedAppsIntoLocalUsersAndRosters(merged);

      const prevRaw = localStorage.getItem(STORAGE_KEY_APPLICATIONS);
      const nextRaw = JSON.stringify(merged);
      if (prevRaw !== nextRaw) {
        writeApplicationsWithoutDirtyEcho(merged);
      }
      lastApplicationsSyncAt = Date.now();
      if (typeof window !== 'undefined') {
        const pendingCount = merged.filter((a) => String(a.status || 'pendente').toLowerCase() === 'pendente').length;
        window.dispatchEvent(new CustomEvent('sigre-pending-apps-count-updated', { detail: { pending: pendingCount } }));
      }

      // 4. Mirror any missing or upgraded ('aprovado'/'rejeitado') apps to Express server in ONE batched POST
      const matchesRecordIdentity = (a: PendingApplication, b: PendingApplication): boolean => {
        if (a.id === b.id) return true;
        if (a.userId && b.userId && a.userId === b.userId) return true;
        const aBi = normalizeBi(a.biNumber);
        const bBi = normalizeBi(b.biNumber);
        if (aBi.length >= 5 && bBi === aBi) return true;
        const aEm = String(a.email || '').trim().toLowerCase();
        const bEm = String(b.email || '').trim().toLowerCase();
        return Boolean(!isGenericSchoolEmail(aEm) && !isGenericSchoolEmail(bEm) && aEm === bEm);
      };

      const missingOrUpgradedOnServer = merged.filter((ma) => {
        const srvMatch = serverApps.find((sa) => matchesRecordIdentity(sa, ma));
        if (!srvMatch) return true;
        const maTs = getAppTimestampMs(ma);
        const srvTs = getAppTimestampMs(srvMatch);
        if (maTs > srvTs) return true;
        if (ma.status !== srvMatch.status && maTs >= srvTs) return true;
        if (
          maTs >= srvTs &&
          (ma.type !== srvMatch.type ||
            ma.scope !== srvMatch.scope ||
            ma.adminRole !== srvMatch.adminRole ||
            ma.schoolRole !== srvMatch.schoolRole ||
            ma.roleRequested !== srvMatch.roleRequested ||
            ma.schoolName !== srvMatch.schoolName)
        ) {
          return true;
        }
        return false;
      });
      if (isExpressApiAvailable() && missingOrUpgradedOnServer.length > 0) {
        void buildSigreAuthHeaders({ 'Content-Type': 'application/json' }).then((headers) =>
          fetch('/api/network/applications', {
            method: 'POST',
            credentials: 'include',
            headers,
            body: JSON.stringify({ applications: missingOrUpgradedOnServer }),
            keepalive: true,
          })
        ).catch(() => {});
      }

      // 5. Mirror missing 'pendente' or newly upgraded ('aprovado'/'rejeitado'/cargo-updated) apps to Supabase
      if (firestoreReadSucceeded) {
        const missingOrUpgradedInFirestore = merged.filter((ma) => {
          const fsMatch = firestoreApps.find((fa) => matchesRecordIdentity(fa, ma));
          const maTs = getAppTimestampMs(ma);
          const fsTs = getAppTimestampMs(fsMatch);
          const cargoOrStatusDiff = fsMatch
            ? ma.status !== fsMatch.status ||
              ma.type !== fsMatch.type ||
              ma.scope !== fsMatch.scope ||
              ma.adminRole !== fsMatch.adminRole ||
              ma.schoolRole !== fsMatch.schoolRole ||
              ma.roleRequested !== fsMatch.roleRequested ||
              ma.schoolName !== fsMatch.schoolName
            : false;
          const needsPush = fsMatch
            ? (cargoOrStatusDiff && maTs >= fsTs) || maTs > fsTs
            : ma.status === 'pendente' || maTs > 0;
          if (!needsPush) return false;
          const sig = `${ma.status}:${ma.type}:${ma.scope || ''}:${ma.adminRole || ''}:${ma.schoolRole || ''}:${ma.roleRequested || ''}:${ma.schoolName || ''}:${maTs}`;
          return pushedAppStatusToFirestore.get(ma.id) !== sig;
        });

        const BATCH_SIZE = 6;
        for (let i = 0; i < missingOrUpgradedInFirestore.length; i += BATCH_SIZE) {
          const chunk = missingOrUpgradedInFirestore.slice(i, i + BATCH_SIZE);
          await Promise.allSettled(
            chunk.map(async (item) => {
              const ok = await saveApplicationToFirestore(item);
              if (ok) {
                pushedAppStatusToFirestore.set(item.id, `${item.status}:${item.approvedAt || ''}`);
              }
            })
          );
        }
      }

      return merged;
    } catch (err) {
      console.warn('[authApprovalStorage] Falha ao sincronizar candidaturas:', err);
      return getPendingApplications();
    }
  })().finally(() => {
    applicationsSyncInFlight = null;
  });

  return applicationsSyncInFlight;
}

/**
 * Fetches archived/completed or status-filtered applications on demand via paginated getDocs (Rule 2).
 * Never attaches an onSnapshot listener to completed/rejected archives.
 */
export async function syncArchivedApplicationsPage(options: {
  status?: 'aprovado' | 'rejeitado' | 'pendente' | 'indefinido' | 'todos';
  pageSize?: number;
  cursor?: CloudPageCursor | null;
}): Promise<FirestorePageResult<PendingApplication> & { merged: PendingApplication[] }> {
  const targetStatus = options.status || 'aprovado';
  const pageSize = options.pageSize ?? PAGINATION_PAGE_SIZE;

  const page = await fetchApplicationsByStatusPage({
    status: targetStatus,
    pageSize,
    cursor: options.cursor ?? null,
  });

  const liveCloud = (page.items || []).filter((a) => a && !isApplicationTombstoned(a));
  liveCloud.forEach((fa) => {
    removeDeletedApplicationId(fa.id, fa.userId, fa.email, normalizeBi(fa.biNumber));
  });

  const localApps = getPendingApplications();
  const merged = deduplicateApplicationsList([...liveCloud, ...localApps]);
  reconcileApprovedAppsIntoLocalUsersAndRosters(merged);

  const prevRaw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY_APPLICATIONS) : null;
  const nextRaw = JSON.stringify(merged);
  if (prevRaw !== nextRaw) {
    writeApplicationsWithoutDirtyEcho(merged);
  }

  return {
    ...page,
    items: liveCloud,
    merged,
  };
}

/**
 * Returns authoritative application counts directly from Cloud Firestore via getCountFromServer()
 * (Rule 3 — Exact server counts across all devices without local inflation or 50/1000 cutoffs).
 */
export async function getApplicationsCountsFromServer(forceServer: boolean = false): Promise<{
  total: number;
  pendentes: number;
  indefinidos: number;
  aprovados: number;
  rejeitados: number;
}> {
  try {
    const countOpts = forceServer ? { forceServer: true } : undefined;
    const [total, pendentes, aprovados, homologados, rejeitados, indeferidos, indefinidos, emAnalise] = await Promise.all([
      fetchCollectionCount('applications', undefined, countOpts),
      fetchCollectionCount('applications', [{ field: 'status', value: 'pendente' }], countOpts),
      fetchCollectionCount('applications', [{ field: 'status', value: 'aprovado' }], countOpts),
      fetchCollectionCount('applications', [{ field: 'status', value: 'homologado' }], countOpts),
      fetchCollectionCount('applications', [{ field: 'status', value: 'rejeitado' }], countOpts),
      fetchCollectionCount('applications', [{ field: 'status', value: 'indeferido' }], countOpts),
      fetchCollectionCount('applications', [{ field: 'status', value: 'indefinido' }], countOpts),
      fetchCollectionCount('applications', [{ field: 'status', value: 'em_analise' }], countOpts),
    ]);
    return {
      total,
      pendentes,
      indefinidos: indefinidos + emAnalise,
      aprovados: aprovados + homologados,
      rejeitados: rejeitados + indeferidos,
    };
  } catch (err) {
    console.warn('[authApprovalStorage] Falha ao obter contagens de candidaturas:', err);
    const stats = await fetchDashboardStats().catch(() => null);
    if (stats && typeof stats.totalApplications === 'number') {
      return {
        total: stats.totalApplications,
        pendentes: stats.pendingApplications ?? 0,
        indefinidos: 0,
        aprovados: stats.approvedApplications ?? 0,
        rejeitados: stats.rejectedApplications ?? 0,
      };
    }
    const local = getPendingApplications();
    return {
      total: local.length,
      pendentes: local.filter((a) => String(a.status || 'pendente').toLowerCase() === 'pendente').length,
      indefinidos: local.filter((a) => {
        const s = String(a.status || '').toLowerCase();
        return s === 'indefinido' || s === 'em_analise';
      }).length,
      aprovados: local.filter((a) => {
        const s = String(a.status || '').toLowerCase();
        return s === 'aprovado' || s === 'homologado';
      }).length,
      rejeitados: local.filter((a) => {
        const s = String(a.status || '').toLowerCase();
        return s === 'rejeitado' || s === 'indeferido';
      }).length,
    };
  }
}

/**
 * Initializes a real-time Supabase listener for applications, propagating INSERT, UPDATE and DELETE
 * immediately across all connected users without resurrecting deleted rows from stale localStorage.
 */
let realtimeUnsubscribe: (() => void) | null = null;
export function initRealtimeApplicationsSync(
  onUpdate?: (apps: PendingApplication[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (realtimeUnsubscribe) {
    return realtimeUnsubscribe;
  }

  let latestSupabaseApps: PendingApplication[] = [];
  let hasReceivedSnapshot = false;

  const applyCombinedSnapshot = (cloudApps: PendingApplication[]) => {
    try {
      const liveCloudApps = (cloudApps || []).filter((a) => a && !isApplicationTombstoned(a));
      liveCloudApps.forEach((fa) => {
        removeDeletedApplicationId(fa.id, fa.userId, fa.email, normalizeBi(fa.biNumber));
      });
      // Supabase is authoritative: never resurrect rows that were deleted in Supabase from stale localStorage.
      const validApps = deduplicateApplicationsList(liveCloudApps);
      reconcileApprovedAppsIntoLocalUsersAndRosters(validApps);

      const prevRaw = localStorage.getItem(STORAGE_KEY_APPLICATIONS);
      const nextRaw = JSON.stringify(validApps);
      if (prevRaw !== nextRaw) {
        writeApplicationsWithoutDirtyEcho(validApps);
        if (isExpressApiAvailable() && liveCloudApps.length > 0) {
          fetch('/api/network/applications', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ applications: validApps }),
          }).catch((err) => console.error('[authApprovalStorage] Erro ao espelhar candidaturas:', err));
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('sigre-data-synced'));
        }
      }
      onUpdate?.(validApps);
    } catch (e) {
      console.error('[authApprovalStorage] Erro no listener em tempo real:', e);
      onError?.(e);
    }
  };

  const fsUnsub = subscribeToApplications(
    (cloudApps) => {
      hasReceivedSnapshot = true;
      latestSupabaseApps = cloudApps || [];
      applyCombinedSnapshot(latestSupabaseApps);
    },
    (err) => {
      console.error('[authApprovalStorage] Erro na subscrição Supabase de candidaturas:', err);
      onError?.(err);
    }
  );

  const handleUsersUpdated = () => {
    if (hasReceivedSnapshot) {
      applyCombinedSnapshot(latestSupabaseApps);
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('sigre-users-updated', handleUsersUpdated);
  }

  realtimeUnsubscribe = () => {
    fsUnsub();
    if (typeof window !== 'undefined') {
      window.removeEventListener('sigre-users-updated', handleUsersUpdated);
    }
    realtimeUnsubscribe = null;
  };

  return realtimeUnsubscribe;
}

export function normalizeSchoolText(value?: string): string {
  return (value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

export function schoolsMatch(
  appSchoolName?: string,
  directorSchoolName?: string,
  appSchoolId?: string,
  directorSchoolId?: string
): boolean {
  const normAppId = (appSchoolId || '').trim().toLowerCase();
  const normDirId = (directorSchoolId || '').trim().toLowerCase();
  if (normAppId && normDirId && normAppId === normDirId) {
    return true;
  }
  const normAppName = normalizeSchoolText(appSchoolName);
  const normDirName = normalizeSchoolText(directorSchoolName);
  if (!normAppName || !normDirName) {
    return false;
  }
  return normAppName === normDirName;
}

/**
 * All homologations are now centralized exclusively in the Municipal Admin account
 * (dmedoquessua@gmail.com). School Directors no longer receive separate approval queues.
 */
export function isSchoolDirectorApproval(
  _app?: Partial<Pick<PendingApplication, 'type' | 'scope' | 'schoolRole' | 'targetApproverRole'>> | null
): boolean {
  return false;
}

/**
 * Returns applications targeted for the school director.
 * Returns an empty list because all homologations now route centrally to dmedoquessua@gmail.com.
 */
export function getApplicationsForDirector(
  _schoolName?: string,
  _schoolId?: string
): PendingApplication[] {
  return [];
}

/**
 * Returns all applications visible to the central administrator (dmedoquessua@gmail.com).
 */
export function getApplicationsForAdmin(filterType?: string): PendingApplication[] {
  const all = getPendingApplications();
  if (filterType && filterType !== 'todos') {
    return all.filter((a) => a.type === filterType);
  }
  return all;
}

function buildNormalizedPendingApplication(app: PendingApplication): PendingApplication {
  const cleanSchool = app.schoolName ? app.schoolName.trim().replace(/\s+/g, ' ') : app.schoolName;
  const appWithCleanSchool = cleanSchool ? { ...app, schoolName: cleanSchool } : app;

  return {
    ...appWithCleanSchool,
    targetApproverEmail: OFFICIAL_DME_ADMIN_EMAIL,
    targetApproverRole: 'admin',
    approverDirectorName: `Director Municipal da Educação (${OFFICIAL_DME_ADMIN_EMAIL})`,
  };
}

export function savePendingApplication(
  app: PendingApplication,
  options?: { skipRemoteSync?: boolean }
): PendingApplication {
  try {
    const rawAdjusted = buildNormalizedPendingApplication(app);
    // Clear any previous deletion tombstones across applications/users/role collections
    clearTombstonesForApplication(rawAdjusted);

    const existing = getPendingApplications();
    const mergedList = deduplicateApplicationsList([rawAdjusted, ...existing]);
    const adjBi = normalizeBi(rawAdjusted.biNumber);
    const adjEmail = String(rawAdjusted.email || '').trim().toLowerCase();
    const canonicalApp =
      mergedList.find(
        (m) =>
          m.id === rawAdjusted.id ||
          (rawAdjusted.userId && m.userId === rawAdjusted.userId) ||
          (adjBi.length >= 5 && normalizeBi(m.biNumber) === adjBi) ||
          (!isGenericSchoolEmail(adjEmail) &&
            m.email &&
            adjEmail === m.email.trim().toLowerCase()) ||
          (normalizeSchoolText(m.fullName) === normalizeSchoolText(rawAdjusted.fullName) &&
            m.type === rawAdjusted.type &&
            schoolsMatch(m.schoolName, rawAdjusted.schoolName, m.schoolId, rawAdjusted.schoolId) &&
            (adjBi.length < 5 || normalizeBi(m.biNumber).length < 5 || normalizeBi(m.biNumber) === adjBi))
      ) || rawAdjusted;

    writeApplicationsWithoutDirtyEcho(mergedList);

    if (!options?.skipRemoteSync) {
      // Save directly to cloud database in background
      saveApplicationToFirestore(canonicalApp).catch((e) => {
        console.warn('[authApprovalStorage] Falha ao persistir no Firestore:', e);
      });

      if (typeof window !== 'undefined' && isExpressApiAvailable()) {
        fetch('/api/network/applications', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'x-sigre-client-request': 'sigre-quessua-2026',
          },
          body: JSON.stringify({ application: canonicalApp }),
          keepalive: true,
        }).catch(() => {});
      }
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sigre-data-synced'));
    }
    return canonicalApp;
  } catch (e) {
    console.error('Erro ao salvar candidatura:', e);
    return app;
  }
}

/**
 * Async version that guarantees the application (and optional user account) is persisted on the central
 * backend server (/api/network/applications) AND Cloud Firestore so it appears immediately in dmedoquessua@gmail.com across all devices.
 */
export async function savePendingApplicationAsync(
  app: PendingApplication,
  userAccount?: UserAccount
): Promise<PendingApplication> {
  const rawAdjusted = buildNormalizedPendingApplication(app);
  // Clear any deletion tombstones across applications/users/role collections
  clearTombstonesForApplication(rawAdjusted);

  const existing = getPendingApplications();
  const mergedList = deduplicateApplicationsList([rawAdjusted, ...existing]);
  const adjBi = normalizeBi(rawAdjusted.biNumber);
  const adjEmail = String(rawAdjusted.email || '').trim().toLowerCase();
  const canonicalApp =
    mergedList.find(
      (m) =>
        m.id === rawAdjusted.id ||
        (rawAdjusted.userId && m.userId === rawAdjusted.userId) ||
        (adjBi.length >= 5 && normalizeBi(m.biNumber) === adjBi) ||
        (!isGenericSchoolEmail(adjEmail) &&
          m.email &&
          adjEmail === m.email.trim().toLowerCase()) ||
        (normalizeSchoolText(m.fullName) === normalizeSchoolText(rawAdjusted.fullName) &&
          m.type === rawAdjusted.type &&
          schoolsMatch(m.schoolName, rawAdjusted.schoolName, m.schoolId, rawAdjusted.schoolId) &&
          (adjBi.length < 5 || normalizeBi(m.biNumber).length < 5 || normalizeBi(m.biNumber) === adjBi))
    ) || rawAdjusted;

  writeApplicationsWithoutDirtyEcho(mergedList);

  const postToServer = async (): Promise<boolean> => {
    if (!isExpressApiAvailable()) return false;
    const res = await Promise.race([
      fetch('/api/network/applications', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'x-sigre-client-request': 'sigre-quessua-2026',
        },
        body: JSON.stringify({ application: canonicalApp, ...(userAccount ? { user: userAccount } : {}) }),
        keepalive: true,
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Server API timeout')), 8000)),
    ]);
    if (checkExpressApiResponse(res) && res.ok) {
      const data = await res.json();
      if (data && Array.isArray(data.applications)) {
        writeApplicationsWithoutDirtyEcho(deduplicateApplicationsList(data.applications));
      }
      return true;
    }
    return false;
  };

  // Reliable server persistence (when Express is available) + Firestore cloud persistence (4.5s timeout)
  const serverPromise = isExpressApiAvailable()
    ? postToServer().catch(async () => {
        await new Promise((r) => setTimeout(r, 400));
        return postToServer().catch((err) => {
          console.warn('[authApprovalStorage] Falha ao comunicar com o servidor ao salvar candidatura:', err);
          return false;
        });
      })
    : Promise.resolve(false);

  const firestorePromise = Promise.race([
    saveApplicationToFirestore(canonicalApp).then((ok) => {
      if (ok) {
        pushedAppStatusToFirestore.set(canonicalApp.id, `${canonicalApp.status}:${canonicalApp.approvedAt || ''}`);
      }
    }),
    new Promise<void>((resolve) => setTimeout(resolve, 4500)),
  ]).catch(() => {});

  const userFirestorePromise = userAccount
    ? Promise.race([
        saveUserToFirestore(userAccount),
        new Promise<void>((resolve) => setTimeout(resolve, 4500)),
      ]).catch(() => {})
    : Promise.resolve();

  await Promise.allSettled([serverPromise, firestorePromise, userFirestorePromise]);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sigre-data-synced'));
  }

  return canonicalApp;
}

/**
 * Searches whether a teacher was already pre-registered by the School Director
 * in the school roster (without an account yet).
 */
export function searchPreRegisteredTeacher(
  email: string,
  biNumber: string,
  fullName: string,
  schoolName: string = ''
): { found: boolean; teacherName?: string; details?: string; id?: string } {
  const normEmail = email.trim().toLowerCase();
  const normBi = biNumber.trim().toUpperCase();
  const normName = fullName.trim().toLowerCase();
  const normSchool = schoolName.trim().toLowerCase();

  // 1. Check in director teachers roster
  for (const t of directorTeachersData) {
    const tSchool = (t.schoolName || '').trim().toLowerCase();
    const tEmail = (t.email || '').trim().toLowerCase();
    const tBi = (t.registrationData?.biNif || '').trim().toUpperCase();
    const tName = (t.name || '').trim().toLowerCase();

    const matchesSchool =
      normSchool.length >= 3 &&
      tSchool.length >= 3 &&
      (tSchool.includes(normSchool) || normSchool.includes(tSchool));
    const matchesEmail = normEmail.length >= 5 && tEmail.length >= 5 && tEmail === normEmail;
    const matchesBi = normBi.length >= 5 && tBi.length >= 5 && tBi === normBi;
    const matchesName =
      normName.length >= 4 &&
      tName.length >= 4 &&
      (tName.includes(normName) || normName.includes(tName));

    if (matchesEmail || matchesBi || (matchesName && matchesSchool)) {
      return {
        found: true,
        teacherName: t.name,
        id: t.id,
        details: `Docente encontrado no quadro da ${t.schoolName} (${t.subject}, ${t.gradeClass}, Sala ${t.room}). Diretor responsável: ${t.directorName}.`,
      };
    }
  }

  return { found: false };
}

/**
 * Searches whether a director was already pre-registered in the municipal census by the Admin
 */
export function searchPreRegisteredDirector(
  email: string,
  biNumber: string,
  fullName: string,
  schoolName: string = ''
): { found: boolean; directorName?: string; details?: string; schoolMatched?: string } {
  const normEmail = email.trim().toLowerCase();
  const normName = fullName.trim().toLowerCase();
  const normSchool = schoolName.trim().toLowerCase();

  // Search in initialAdminDirectors & initialAdminSchools
  for (const s of initialAdminSchools) {
    const sName = (s.name || '').trim().toLowerCase();
    const sDirectorName = (s.directorName || '').trim().toLowerCase();
    const sEmail = (s.email || '').trim().toLowerCase();

    const matchesSchool =
      normSchool.length >= 3 &&
      sName.length >= 3 &&
      sDirectorName.length >= 3 &&
      (sName.includes(normSchool) || normSchool.includes(sName));
    const matchesDirectorName =
      normName.length >= 4 &&
      sDirectorName.length >= 4 &&
      (sDirectorName.includes(normName) || normName.includes(sDirectorName));
    const matchesEmail = normEmail.length >= 5 && sEmail.length >= 5 && sEmail === normEmail;

    if (matchesSchool || matchesDirectorName || matchesEmail) {
      return {
        found: true,
        directorName: s.directorName,
        schoolMatched: s.name,
        details: `Diretor(a) pré-designado(a) no Censo Municipal para a unidade "${s.name}". Localização: ${s.location}.`,
      };
    }
  }

  for (const d of initialAdminDirectors) {
    const dEmail = (d.email || '').trim().toLowerCase();
    if (normEmail.length >= 5 && dEmail.length >= 5 && dEmail === normEmail) {
      return {
        found: true,
        directorName: d.name,
        schoolMatched: d.schoolName,
        details: `Diretor(a) homologado(a) no mapa de dirigentes escolares municipais da rede Sigre.`,
      };
    }
  }

  return { found: false };
}

/**
 * Approves a pending application and activates the corresponding user account
 */
export function approveApplication(
  applicationId: string,
  approverName: string = 'Administrador Sigre',
  complementaryData?: PendingApprovalComplementaryData
): { success: boolean; app?: PendingApplication; activatedUser?: UserAccount; roleSyncPromises?: Promise<any>[] } {
  try {
    const applications = getPendingApplications();
    const target = applications.find((a) => a.id === applicationId);
    if (!target) return { success: false };

    const roleSyncPromises: Promise<any>[] = [];
    const nowTs = Date.now();
    const nowIso = new Date(nowTs).toISOString();
    const nowLocale = new Date(nowTs).toLocaleString('pt-AO');

    removeDeletedApplicationId(target.id, target.userId, target.email, normalizeBi(target.biNumber));

    // Resolve effective Scope & Cargo (honoring admin cargo assignment/override via complementaryData)
    const defaultIsDme =
      target.scope === 'administracao' ||
      target.type === 'membro_dme' ||
      Boolean(target.adminRole);
    const effectiveScope: 'escola' | 'administracao' =
      complementaryData?.assignedScope || (defaultIsDme ? 'administracao' : 'escola');

    const effectiveAdminRole: AdminStaffRole | undefined =
      effectiveScope === 'administracao'
        ? complementaryData?.assignedAdminRole || target.adminRole || inferAdminStaffRole(target)
        : undefined;

    const effectiveSchoolRole: SchoolStaffRole | undefined =
      effectiveScope === 'escola'
        ? complementaryData?.assignedSchoolRole ||
          (target.scope === 'administracao'
            ? 'diretor_geral'
            : target.schoolRole || inferSchoolStaffRole(target))
        : undefined;

    const effectiveType: string =
      effectiveScope === 'administracao'
        ? 'membro_dme'
        : complementaryData?.assignedType ||
          (effectiveSchoolRole === 'professor'
            ? 'professor'
            : effectiveSchoolRole === 'secretario_escolar'
            ? 'funcionario'
            : 'diretor');

    const effectiveCargoTitle: string =
      complementaryData?.assignedCargoTitle ||
      (effectiveScope === 'administracao' && effectiveAdminRole
        ? ADMIN_CARGO_PROFILES[effectiveAdminRole]?.label || target.roleRequested || 'Quadro Técnico da DME'
        : effectiveSchoolRole
        ? SCHOOL_CARGO_PROFILES[effectiveSchoolRole]?.label || target.roleRequested || 'Director(a) Geral'
        : target.roleRequested || 'Utilizador Institucional');

    // Resolve canonical target school (honoring admin reassignment via complementaryData.targetSchoolName / targetSchoolId if supplied)
    let canonicalTargetSchoolId =
      effectiveScope === 'administracao' ? undefined : complementaryData?.targetSchoolId || target.schoolId;
    let canonicalTargetSchoolName =
      effectiveScope === 'administracao'
        ? 'Direcção Municipal da Educação de Quêssua'
        : complementaryData?.targetSchoolName || target.schoolName;
    if (effectiveScope === 'escola') {
      try {
        const rawSchools = localStorage.getItem('ucore_admin_schools');
        const schoolsList: AdminSchool[] = rawSchools ? JSON.parse(rawSchools) : [];
        if (Array.isArray(schoolsList) && schoolsList.length > 0) {
          const matchedSc = resolveCanonicalSchool(schoolsList, {
            schoolId: canonicalTargetSchoolId,
            schoolName: canonicalTargetSchoolName,
          });
          if (matchedSc) {
            canonicalTargetSchoolId = matchedSc.id;
            canonicalTargetSchoolName = matchedSc.name;
          }
        }
      } catch {}
    }

    const updatedApp: PendingApplication & { _updatedAt?: number } = {
      ...target,
      type: effectiveType,
      scope: effectiveScope,
      adminRole: effectiveAdminRole,
      schoolRole: effectiveSchoolRole,
      roleRequested: effectiveCargoTitle,
      schoolName:
        effectiveScope === 'administracao'
          ? 'Direcção Municipal da Educação de Quêssua'
          : canonicalTargetSchoolName && !isPlaceholderSchoolName(canonicalTargetSchoolName)
          ? canonicalTargetSchoolName
          : target.schoolName,
      schoolId: effectiveScope === 'administracao' ? undefined : canonicalTargetSchoolId,
      status: 'aprovado',
      approvedBy: approverName,
      approvedAt: nowLocale,
      rejectionReason: '',
      updatedAt: nowIso,
      _updatedAt: nowTs,
      ...(complementaryData ? {
        complementaryData,
        nivelAcademico: complementaryData.nivelAcademico || target.nivelAcademico,
        nivelAcademicoOutro: complementaryData.nivelAcademicoOutro || target.nivelAcademicoOutro,
        anosServico: typeof complementaryData.anosServico === 'number' ? complementaryData.anosServico : target.anosServico,
        regimeTrabalho: complementaryData.regimeTrabalho || target.regimeTrabalho,
        classificacaoPedagogica: complementaryData.classificacaoPedagogica || target.classificacaoPedagogica,
        especialidadeCurso: complementaryData.especialidadeCurso || target.especialidadeCurso,
        numeroMecanograficoOuNif: complementaryData.numeroMecanograficoOuNif || target.numeroMecanograficoOuNif,
        numeroCertificadoDiploma: complementaryData.numeroCertificadoDiploma || target.numeroCertificadoDiploma,
        documentosConferidosPresencialmente: complementaryData.documentosConferidosPresencialmente ?? target.documentosConferidosPresencialmente,
        dataInicioFuncoes: complementaryData.dataInicioFuncoes || target.dataInicioFuncoes,
      } : {}),
    };

    saveApplicationStatusOverride(updatedApp, 'aprovado', {
      approvedAt: nowLocale,
      approvedBy: approverName,
      rejectionReason: '',
      updatedAt: nowTs,
      type: updatedApp.type,
      scope: updatedApp.scope,
      adminRole: updatedApp.adminRole,
      schoolRole: updatedApp.schoolRole,
      roleRequested: updatedApp.roleRequested,
      schoolName: updatedApp.schoolName,
      schoolId: updatedApp.schoolId,
      complementaryData: updatedApp.complementaryData,
    });

    const updatedList = deduplicateApplicationsList(
      applications.map((a) =>
        a.id === applicationId || (Boolean(target.userId) && a.userId === target.userId) ? updatedApp : a
      )
    );
    localStorage.setItem(STORAGE_KEY_APPLICATIONS, JSON.stringify(updatedList));

    // Build canonical activated candidate UserAccount (even when the candidate is NOT in the admin's localStorage)
    const buildActivatedCandidateUser = (existingUser?: any): UserAccount => {
      const nameParts = (target.fullName || '').trim().split(/\s+/).filter(Boolean);
      const isDmeMember = effectiveScope === 'administracao';
      const isTeacher = effectiveType === 'professor' || effectiveSchoolRole === 'professor';
      const resolvedRole: 'admin' | 'diretor' | 'professor' = isDmeMember
        ? 'admin'
        : isTeacher
        ? 'professor'
        : 'diretor';
      const firstName = existingUser?.firstName || nameParts[0] || 'Utilizador';
      const lastName = existingUser?.lastName !== undefined ? existingUser.lastName : nameParts.slice(1).join(' ');

      return normalizeUserCargoFields({
        ...(existingUser || {}),
        id: existingUser?.id || target.userId || target.id,
        firstName,
        lastName,
        email: (existingUser?.email || target.email || '').trim().toLowerCase(),
        role: resolvedRole,
        scope: effectiveScope,
        schoolRole: effectiveScope === 'escola' ? effectiveSchoolRole : undefined,
        adminRole: effectiveScope === 'administracao' ? effectiveAdminRole : undefined,
        adminStaffRole: effectiveScope === 'administracao' ? effectiveAdminRole : undefined,
        cargoTitle: effectiveCargoTitle,
        schoolName:
          isDmeMember
            ? 'Direcção Municipal da Educação de Quêssua'
            : (canonicalTargetSchoolName && !isPlaceholderSchoolName(canonicalTargetSchoolName)
                ? canonicalTargetSchoolName
                : '') ||
              existingUser?.schoolName ||
              target.schoolName ||
              'Unidade Escolar',
        schoolId: isDmeMember ? undefined : canonicalTargetSchoolId || existingUser?.schoolId || target.schoolId,
        municipalityOrDepartment: existingUser?.municipalityOrDepartment || target.municipality || 'Quêssua',
        biNumber: existingUser?.biNumber || target.biNumber,
        phone: existingUser?.phone || target.phone,
        subject: existingUser?.subject || target.subject,
        gradeClass: existingUser?.gradeClass || target.gradeClass,
        passwordVerifier: existingUser?.passwordVerifier || target.passwordVerifier,
        status: 'ativo',
        rejectionReason: '',
        approvedAt: updatedApp.approvedAt,
        approvedBy: approverName,
        approverTargetRole: 'admin',
        approverTargetEmail: OFFICIAL_DME_ADMIN_EMAIL,
        _cargoUpdatedAt: nowTs,
        _updatedAt: nowTs,
        updatedAt: nowIso,
        ...(complementaryData ? {
          nivelAcademico: complementaryData.nivelAcademico || existingUser?.nivelAcademico || target.nivelAcademico,
          anosServico: typeof complementaryData.anosServico === 'number' ? complementaryData.anosServico : (existingUser?.anosServico ?? target.anosServico),
          regimeTrabalho: complementaryData.regimeTrabalho || existingUser?.regimeTrabalho || target.regimeTrabalho,
          classificacaoPedagogica: complementaryData.classificacaoPedagogica || existingUser?.classificacaoPedagogica || target.classificacaoPedagogica,
          numeroMecanograficoOuNif: complementaryData.numeroMecanograficoOuNif || existingUser?.numeroMecanograficoOuNif || target.numeroMecanograficoOuNif,
          documentosConferidosPresencialmente:
            typeof complementaryData.documentosConferidosPresencialmente === 'boolean'
              ? complementaryData.documentosConferidosPresencialmente
              : existingUser?.documentosConferidosPresencialmente,
        } : {}),
      });
    };

    // Always upsert candidate in ucore_registered_users with status: 'ativo' and sync to Firestore users collection
    let activatedCandidateUser: UserAccount = buildActivatedCandidateUser();
    try {
      const rawUsers = localStorage.getItem('ucore_registered_users');
      const parsedUsers = rawUsers ? JSON.parse(rawUsers) : [];
      const nextUsers: any[] = Array.isArray(parsedUsers) ? [...parsedUsers] : [];
      let matchedUser = false;
      const targetBiNorm = normalizeBi(target.biNumber);
      for (let i = 0; i < nextUsers.length; i++) {
        const u = nextUsers[i];
        if (
          u &&
          (u.id === target.userId ||
            u.id === target.id ||
            (targetBiNorm.length >= 5 && normalizeBi(u.biNumber) === targetBiNorm) ||
            (u.email && target.email && !isGenericSchoolEmail(u.email) && u.email.trim().toLowerCase() === target.email.trim().toLowerCase()))
        ) {
          activatedCandidateUser = buildActivatedCandidateUser(u);
          nextUsers[i] = activatedCandidateUser;
          matchedUser = true;
        }
      }
      if (!matchedUser && activatedCandidateUser.email) {
        nextUsers.push(activatedCandidateUser);
      }
      localStorage.setItem('ucore_registered_users', JSON.stringify(nextUsers));
    } catch {}

    // Always push candidate's active UserAccount to Firestore so login from ANY device immediately sees status: 'ativo'
    if (activatedCandidateUser.email || activatedCandidateUser.id) {
      roleSyncPromises.push(
        saveUserToFirestore(activatedCandidateUser).catch((e) => {
          console.warn('[authApprovalStorage] Falha ao ativar utilizador no Firestore:', e);
        })
      );
    }

    // Referential integrity: distinguish General Director (Diretor Geral) from Subdirectors / Secretaries / Coordinators
    const targetSchoolRole = String(effectiveSchoolRole || '').trim().toLowerCase();
    const targetRoleLabel = String(effectiveCargoTitle || '').trim().toLowerCase();
    const isSubdirectorOrSecretaryTarget =
      effectiveScope === 'escola' &&
      (targetSchoolRole === 'subdiretor_pedagogico' ||
        targetSchoolRole === 'subdiretor_administrativo' ||
        targetSchoolRole === 'secretario_escolar' ||
        targetSchoolRole === 'coordenador_pedagogico' ||
        targetRoleLabel.includes('subdirect') ||
        targetRoleLabel.includes('subdiret') ||
        targetRoleLabel.includes('secret') ||
        targetRoleLabel.includes('coordenad'));
    const isRealGeneralDirectorTarget =
      effectiveScope === 'escola' &&
      (effectiveSchoolRole === 'diretor_geral' || (effectiveType === 'diretor' && !targetSchoolRole)) &&
      !isSubdirectorOrSecretaryTarget;

    // Resolve canonical school identity once so schoolId & schoolName stay canonically linked
    let resolvedDirSchoolId = canonicalTargetSchoolId || updatedApp.schoolId;
    let resolvedDirSchoolName = canonicalTargetSchoolName || updatedApp.schoolName;
    if (effectiveScope === 'escola') {
      try {
        const rawSchools = localStorage.getItem('ucore_admin_schools');
        const schoolsList: AdminSchool[] = rawSchools ? JSON.parse(rawSchools) : [];
        if (Array.isArray(schoolsList) && schoolsList.length > 0) {
          const matchedSc = resolveCanonicalSchool(schoolsList, {
            schoolId: resolvedDirSchoolId,
            schoolName: resolvedDirSchoolName,
          });
          if (matchedSc) {
            resolvedDirSchoolId = matchedSc.id;
            resolvedDirSchoolName = matchedSc.name;
          }
        }
      } catch {}
    }

    // ONLY a true General Director (Diretor Geral) updates the school's titular directorName.
    // Subdirectors & Secretaries must NEVER overwrite the General Director of the school!
    if (isRealGeneralDirectorTarget && resolvedDirSchoolName) {
      ['ucore_admin_schools', 'ucore_registered_schools_v1'].forEach((storageKey) => {
        try {
          const rawSchools = localStorage.getItem(storageKey);
          if (rawSchools) {
            const parsedSchools = JSON.parse(rawSchools);
            if (Array.isArray(parsedSchools)) {
              const updatedSchoolItems: any[] = [];
              const nextSchools = parsedSchools.map((sc: any) => {
                const scName = sc.name || sc.nomeOficial || '';
                if (schoolsMatch(resolvedDirSchoolName, scName, resolvedDirSchoolId, sc.id)) {
                  const updatedSc = {
                    ...sc,
                    directorName: target.fullName,
                    ...(target.email ? { directorEmail: target.email } : {}),
                    ...(target.phone ? { directorPhone: target.phone } : {}),
                    registrationData: sc.registrationData
                      ? {
                          ...sc.registrationData,
                          director: {
                            ...(sc.registrationData.director || {}),
                            nome: target.fullName,
                            email: target.email || sc.registrationData.director?.email,
                            contacto: target.phone || sc.registrationData.director?.contacto,
                            telefone: target.phone || sc.registrationData.director?.telefone,
                            ...(target.biNumber ? { biNif: target.biNumber } : {}),
                          },
                        }
                      : sc.registrationData,
                  };
                  updatedSchoolItems.push(updatedSc);
                  return updatedSc;
                }
                return sc;
              });
              localStorage.setItem(storageKey, JSON.stringify(nextSchools));
              updatedSchoolItems.forEach((sc) => {
                roleSyncPromises.push(saveSchoolToFirestore(sc).catch(() => {}));
              });
            }
          }
        } catch {}
      });
    }

    // School leadership (Diretor Geral, Subdirectores, Secretários, Coordenadores) are synced into the leadership directory with exact cargo/schoolRole
    if (
      effectiveScope === 'escola' &&
      (effectiveType === 'diretor' ||
        effectiveSchoolRole === 'diretor_geral' ||
        isSubdirectorOrSecretaryTarget)
    ) {
      const resolvedLeadershipRole =
        effectiveSchoolRole || (isRealGeneralDirectorTarget ? 'diretor_geral' : 'subdiretor_pedagogico');
      const resolvedLeadershipCargo =
        resolvedLeadershipRole === 'subdiretor_pedagogico'
          ? 'Subdirector Pedagógico'
          : resolvedLeadershipRole === 'subdiretor_administrativo'
          ? 'Subdirector Administrativo'
          : resolvedLeadershipRole === 'secretario_escolar'
          ? 'Secretário(a) Escolar'
          : resolvedLeadershipRole === 'coordenador_pedagogico'
          ? 'Coordenador(a) Pedagógico(a)'
          : 'Director Geral';

      const directorEntry = {
        id: target.userId || target.id,
        userId: target.userId || target.id,
        name: target.fullName,
        nomeCompleto: target.fullName,
        phone: target.phone || '',
        email: target.email,
        biNif: target.biNumber,
        schoolName: resolvedDirSchoolName || updatedApp.schoolName,
        nomeEscola: resolvedDirSchoolName || updatedApp.schoolName,
        schoolId: resolvedDirSchoolId || updatedApp.schoolId,
        schoolRole: resolvedLeadershipRole,
        cargo: resolvedLeadershipCargo,
        roleTitle: resolvedLeadershipCargo,
        location: target.municipality || 'Quêssua',
        yearsInRole: target.anosServico || 1,
        presenceRate: 100,
        schoolPerformance: 92,
        status: 'Ativo',
        approvedAt: updatedApp.approvedAt,
      };
      ['ucore_admin_directors', 'ucore_registered_directors_v2'].forEach((dirKey) => {
        try {
          const rawDirs = localStorage.getItem(dirKey);
          const dirList = rawDirs ? JSON.parse(rawDirs) : [];
          if (Array.isArray(dirList)) {
            const idx = dirList.findIndex(
              (d: any) =>
                d &&
                (d.id === directorEntry.id ||
                  (d.email && target.email && !isGenericSchoolEmail(d.email) && d.email.toLowerCase() === target.email.toLowerCase()) ||
                  (normalizeBi(d.biNif || d.biNumber).length >= 5 && normalizeBi(d.biNif || d.biNumber) === normalizeBi(target.biNumber)))
            );
            const nextDirs = [...dirList];
            if (idx >= 0) {
              nextDirs[idx] = { ...nextDirs[idx], ...directorEntry };
            } else {
              nextDirs.unshift(directorEntry);
            }
            localStorage.setItem(dirKey, JSON.stringify(nextDirs));
          }
        } catch {}
      });
      roleSyncPromises.push(saveDirectorToFirestore(directorEntry).catch(() => {}));
    }

    // If a Teacher (Professor) is approved, ensure their record is saved consistently across all 3 teacher stores + Firestore + Express
    if (effectiveScope === 'escola' && (effectiveType === 'professor' || effectiveSchoolRole === 'professor')) {
      try {
        const rawAdmins = localStorage.getItem('ucore_admin_teachers');
        const adminTeachers = rawAdmins ? JSON.parse(rawAdmins) : [];
        const rawDirs = localStorage.getItem('ucore_director_teachers_v1');
        const dirTeachers = rawDirs ? JSON.parse(rawDirs) : [];
        const rawReg = localStorage.getItem('ucore_registered_teachers_v2');
        const regTeachers = rawReg ? JSON.parse(rawReg) : [];

        let resolvedSchoolId = canonicalTargetSchoolId || target.schoolId;
        let teacherSchool =
          (canonicalTargetSchoolName && !isPlaceholderSchoolName(canonicalTargetSchoolName)
            ? canonicalTargetSchoolName
            : target.schoolName) || '';
        try {
          const rawSchools = localStorage.getItem('ucore_admin_schools');
          const schoolsList: AdminSchool[] = rawSchools ? JSON.parse(rawSchools) : [];
          if (Array.isArray(schoolsList) && schoolsList.length > 0) {
            const matchedSchool = resolveCanonicalSchool(schoolsList, {
              schoolId: resolvedSchoolId,
              schoolName: teacherSchool,
            });
            if (matchedSchool) {
              resolvedSchoolId = matchedSchool.id;
              teacherSchool = matchedSchool.name;
            }
          }
        } catch {}

        const teacherSubject = complementaryData?.especialidadeCurso || target.subject || 'Língua Portuguesa';
        const teacherClass = target.gradeClass || '';
        const teacherRoom = target.assignedRoom || '';
        const teacherTurma = target.assignedTurma || '';
        const teacherShift = (target.assignedShift as any) || 'Manhã';
        const canonicalId = target.userId || target.id;
        const linkCandidate = {
          id: target.linkedTeacherId || canonicalId,
          linkedTeacherId: target.linkedTeacherId,
          userId: canonicalId,
          biNif: target.biNumber,
          numeroAgente: target.numeroAgente || complementaryData?.numeroMecanograficoOuNif || target.numeroMecanograficoOuNif,
          email: target.email,
        };

        const regMatch = findMatchingTeacherRecord(regTeachers, linkCandidate);
        const adminMatch = findMatchingTeacherRecord(adminTeachers, linkCandidate);
        const dirMatch = findMatchingTeacherRecord(dirTeachers, linkCandidate);
        const existingReg = regMatch?.match;
        const existingAdmin = adminMatch?.match;
        const existingDir = dirMatch?.match;

        const isSameTeacherRow = (t: any): boolean => {
          if (!t) return false;
          if (existingReg && t === existingReg) return true;
          if (existingAdmin && t === existingAdmin) return true;
          if (existingDir && t === existingDir) return true;
          return Boolean(findMatchingTeacherRecord([t], linkCandidate));
        };

        const resolvedRegId =
          target.linkedTeacherId ||
          existingReg?.id ||
          existingAdmin?.id ||
          existingDir?.id ||
          canonicalId;

        const preservedAssignedTurmas =
          (Array.isArray(existingReg?.assignedTurmas) && existingReg.assignedTurmas.length > 0
            ? existingReg.assignedTurmas
            : undefined) ||
          (Array.isArray(existingAdmin?.assignedTurmas) && existingAdmin.assignedTurmas.length > 0
            ? existingAdmin.assignedTurmas
            : undefined) ||
          (Array.isArray(existingDir?.assignedTurmas) && existingDir.assignedTurmas.length > 0
            ? existingDir.assignedTurmas
            : undefined) ||
          [];

        const nowTs = Date.now();
        const nowIso = new Date(nowTs).toISOString();
        const firstPreserved = preservedAssignedTurmas[0];

        const incomingTeacherPayload: any = {
          id: resolvedRegId,
          userId: canonicalId,
          hasAccount: true,
          nomeCompleto: target.fullName,
          biNif: String(target.biNumber || '').trim().toUpperCase(),
          numeroAgente:
            target.numeroAgente ||
            complementaryData?.numeroMecanograficoOuNif ||
            target.numeroMecanograficoOuNif ||
            undefined,
          telefone: target.phone || undefined,
          email: target.email || undefined,
          municipioResidencia: target.municipality || undefined,
          escolaId: resolvedSchoolId || undefined,
          nomeEscola: teacherSchool || undefined,
          municipioEscola: target.municipality || undefined,
          niveisLecciona: teacherClass ? [{ id: 'primario', nome: teacherClass }] : undefined,
          funcaoCategoria: target.roleRequested || 'Docente / Professor',
          classificacaoPedagogica:
            complementaryData?.classificacaoPedagogica ||
            target.classificacaoPedagogica ||
            undefined,
          nivelAcademico:
            complementaryData?.nivelAcademico ||
            target.nivelAcademico ||
            undefined,
          regimeTrabalho:
            complementaryData?.regimeTrabalho ||
            target.regimeTrabalho ||
            undefined,
          anosServico:
            typeof complementaryData?.anosServico === 'number'
              ? complementaryData.anosServico
              : (typeof target.anosServico === 'number' ? target.anosServico : undefined),
          disciplinas: teacherSubject || undefined,
          possuiValidacaoHabilitacoes:
            complementaryData?.documentosConferidosPresencialmente ?? undefined,
          turnos: teacherShift ? [teacherShift] : undefined,
          primaryShift: firstPreserved?.shift || teacherShift || undefined,
          assignedTurmas: preservedAssignedTurmas,
          status: 'Ativo',
          rejectionReason: '',
          historicoAlteracoes: [
            {
              id: `log-${nowTs}`,
              data: nowIso.replace('T', ' ').substring(0, 16),
              autor: approverName,
              acao: existingReg || existingAdmin || existingDir ? 'Vínculo de Conta' : 'Homologação',
              detalhes:
                existingReg || existingAdmin || existingDir
                  ? `Conta de acesso (${target.email}) vinculada à ficha docente existente sem duplicação.`
                  : `Docente homologado(a) e ativado(a) para ${teacherSchool}.`,
            },
          ],
          criadoEm: existingReg?.criadoEm || nowIso,
          atualizadoEm: nowIso,
          _updatedAt: nowTs,
        };

        const mergedSourceBase = existingReg || existingAdmin?.registrationData || existingDir?.registrationData || null;
        const regTeacherEntry: any = mergeTeacherRecords(
          mergedSourceBase ? { ...mergedSourceBase, id: resolvedRegId, assignedTurmas: preservedAssignedTurmas } : null,
          incomingTeacherPayload,
          { mode: 'account_link', preserveAssignedTurmas: true }
        );
        // Ensure canonical display/assignment properties stay synchronized
        regTeacherEntry.id = resolvedRegId;
        regTeacherEntry.userId = canonicalId;
        regTeacherEntry.hasAccount = true;
        regTeacherEntry.status = 'Ativo';
        regTeacherEntry.rejectionReason = '';
        regTeacherEntry.numeroTurmas = preservedAssignedTurmas.length;
        regTeacherEntry.numeroAlunosAproximado =
          preservedAssignedTurmas.length > 0 ? (existingReg?.numeroAlunosAproximado ?? 0) : 0;
        regTeacherEntry.primaryGradeClass = firstPreserved?.gradeClass || existingReg?.primaryGradeClass || '';
        regTeacherEntry.primaryRoom = firstPreserved?.room || existingReg?.primaryRoom || '';
        regTeacherEntry.primaryTurma = firstPreserved?.turma || existingReg?.primaryTurma || '';
        regTeacherEntry.primaryShift = firstPreserved?.shift || existingReg?.primaryShift || teacherShift;
        regTeacherEntry._assignmentsUpdatedAt = existingReg?._assignmentsUpdatedAt || nowTs;
        const completeness = computeTeacherProfileCompleteness(regTeacherEntry);
        regTeacherEntry.profileStatus = completeness.status;
        regTeacherEntry.profileCompleteness = completeness.percent;

        const existingRegIdx = regMatch ? regMatch.index : regTeachers.findIndex(isSameTeacherRow);
        if (existingRegIdx >= 0) {
          regTeachers[existingRegIdx] = regTeacherEntry;
        } else {
          regTeachers.unshift(regTeacherEntry);
        }
        localStorage.setItem('ucore_registered_teachers_v2', JSON.stringify(regTeachers));

        const resolvedGradeDisplay = firstPreserved?.gradeClass || 'Sem turma atribuída';
        const resolvedRoomDisplay = firstPreserved?.room || 'A definir';
        const resolvedTurmaDisplay = firstPreserved?.turma || '---';

        const teacherEntry: any = {
          id: resolvedRegId,
          userId: canonicalId,
          hasAccount: true,
          profileStatus: completeness.status,
          profileCompleteness: completeness.percent,
          numeroAgente: regTeacherEntry.numeroAgente,
          name: regTeacherEntry.nomeCompleto || target.fullName,
          nomeCompleto: regTeacherEntry.nomeCompleto || target.fullName,
          schoolName: regTeacherEntry.nomeEscola || teacherSchool,
          nomeEscola: regTeacherEntry.nomeEscola || teacherSchool,
          school: regTeacherEntry.nomeEscola || teacherSchool,
          schoolId: regTeacherEntry.escolaId || resolvedSchoolId,
          escolaId: regTeacherEntry.escolaId || resolvedSchoolId,
          subject: regTeacherEntry.disciplinas || teacherSubject,
          classAssigned: resolvedGradeDisplay,
          gradeClass: resolvedGradeDisplay,
          room: resolvedRoomDisplay,
          turma: resolvedTurmaDisplay,
          shift: regTeacherEntry.primaryShift || teacherShift,
          directorName: existingAdmin?.directorName || existingDir?.directorName || approverName,
          location: `${regTeacherEntry.municipioEscola || 'Quêssua'} (${regTeacherEntry.provinciaEscola || 'Malanje'})`,
          category: regTeacherEntry.funcaoCategoria,
          status: 'Ativo',
          rejectionReason: '',
          email: target.email,
          phone: regTeacherEntry.telefone || '',
          biNif: regTeacherEntry.biNif,
          qualification: regTeacherEntry.nivelAcademico,
          gender: regTeacherEntry.sexo ? (regTeacherEntry.sexo === 'Feminino' ? 'F' : 'M') : undefined,
          presenceRate: existingAdmin?.presenceRate ?? existingDir?.presenceRate ?? 100,
          approvedAt: updatedApp.approvedAt,
          assignedTurmas: preservedAssignedTurmas,
          _clearAssignments: preservedAssignedTurmas.length === 0,
          _assignmentsUpdatedAt: regTeacherEntry._assignmentsUpdatedAt,
          _updatedAt: nowTs,
          registrationData: regTeacherEntry,
        };

        const existingAdminIdx = adminMatch ? adminMatch.index : adminTeachers.findIndex(isSameTeacherRow);
        if (existingAdminIdx >= 0) {
          adminTeachers[existingAdminIdx] = {
            ...adminTeachers[existingAdminIdx],
            ...teacherEntry,
            assignedTurmas: preservedAssignedTurmas,
          };
        } else {
          adminTeachers.unshift(teacherEntry);
        }
        localStorage.setItem('ucore_admin_teachers', JSON.stringify(adminTeachers));

        const existingDirIdx = dirMatch ? dirMatch.index : dirTeachers.findIndex(isSameTeacherRow);
        if (existingDirIdx >= 0) {
          dirTeachers[existingDirIdx] = {
            ...dirTeachers[existingDirIdx],
            ...teacherEntry,
            assignedTurmas: preservedAssignedTurmas,
          };
        } else {
          dirTeachers.unshift(teacherEntry);
        }
        localStorage.setItem('ucore_director_teachers_v1', JSON.stringify(dirTeachers));
        localStorage.setItem('ucore_teachers_sync_ping', String(nowTs));
        roleSyncPromises.push(
          saveTeacherToFirestore({
            ...regTeacherEntry,
            gradeClass: resolvedGradeDisplay,
            room: resolvedRoomDisplay,
            turma: resolvedTurmaDisplay,
          }).catch(() => {})
        );
        if (typeof window !== 'undefined' && isExpressApiAvailable()) {
          roleSyncPromises.push(
            fetch('/api/network/sync', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ teachers: adminTeachers }),
              keepalive: true,
            }).catch(() => {})
          );
        }
        window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
      } catch (err) {
        console.warn('Erro ao integrar professor no quadro após aprovação:', err);
      }
    }

    // If a School Administrative Staff / Subdirector / Secretary / Coordinator is approved, persist into ucore_registered_staff_v1
    if (
      effectiveScope === 'escola' &&
      (effectiveType === 'funcionario' ||
        effectiveSchoolRole === 'subdiretor_pedagogico' ||
        effectiveSchoolRole === 'subdiretor_administrativo' ||
        effectiveSchoolRole === 'secretario_escolar' ||
        effectiveSchoolRole === 'coordenador_pedagogico')
    ) {
      try {
        const rawStaff = localStorage.getItem('ucore_registered_staff_v1');
        const staffList = rawStaff ? JSON.parse(rawStaff) : [];
        const roleLabel =
          effectiveCargoTitle ||
          (effectiveSchoolRole === 'subdiretor_pedagogico'
            ? 'Subdirector Pedagógico'
            : effectiveSchoolRole === 'subdiretor_administrativo'
            ? 'Subdirector Administrativo'
            : effectiveSchoolRole === 'secretario_escolar'
            ? 'Secretário(a) Escolar'
            : effectiveSchoolRole === 'coordenador_pedagogico'
            ? 'Coordenador(a) Pedagógico(a)'
            : 'Funcionário Administrativo');

        const staffEntry = {
          id: target.userId || target.id,
          name: target.fullName,
          fullName: target.fullName,
          role: roleLabel,
          schoolRole: effectiveSchoolRole || 'funcionario',
          schoolName: resolvedDirSchoolName || updatedApp.schoolName || 'Unidade Escolar do Quêssua',
          schoolId: resolvedDirSchoolId || updatedApp.schoolId,
          email: target.email,
          phone: target.phone || '',
          biNumber: target.biNumber,
          qualification: complementaryData?.nivelAcademico || target.nivelAcademico || 'Licenciado',
          status: 'Ativo' as const,
          approvedAt: updatedApp.approvedAt,
          approvedBy: approverName,
        };

        const nextStaff = Array.isArray(staffList) ? [...staffList] : [];
        const existingIdx = nextStaff.findIndex(
          (s: any) =>
            s &&
            (s.id === staffEntry.id ||
              (s.email && target.email && !isGenericSchoolEmail(s.email) && s.email.toLowerCase() === target.email.toLowerCase()) ||
              (normalizeBi(s.biNumber).length >= 5 && normalizeBi(s.biNumber) === normalizeBi(target.biNumber)))
        );
        if (existingIdx >= 0) {
          nextStaff[existingIdx] = { ...nextStaff[existingIdx], ...staffEntry };
        } else {
          nextStaff.unshift(staffEntry);
        }
        localStorage.setItem('ucore_registered_staff_v1', JSON.stringify(nextStaff));
        roleSyncPromises.push(saveStaffToFirestore(staffEntry).catch(() => {}));
      } catch (err) {
        console.warn('Erro ao integrar subdirector/funcionário escolar após aprovação:', err);
      }
    }

    // If a Municipal Directorate Staff member (Membro DME) is approved, save to DME Staff roster (never to School Directors)
    if (effectiveScope === 'administracao' || effectiveType === 'membro_dme') {
      try {
        const rawDme = localStorage.getItem('ucore_dme_staff_list');
        const dmeList = rawDme ? JSON.parse(rawDme) : [];
        const dmeRole = effectiveAdminRole || 'chefe_reparticao';
        const dmeEntry = {
          id: target.userId || target.id,
          name: target.fullName,
          role: dmeRole,
          cargoTitle: effectiveCargoTitle || ADMIN_CARGO_PROFILES[dmeRole]?.label || 'Quadro Técnico da Direcção Municipal',
          department: ADMIN_CARGO_PROFILES[dmeRole]?.department || 'Direcção Municipal da Educação de Quêssua',
          email: target.email,
          phone: target.phone || '',
          biNumber: target.biNumber,
          status: 'Ativo' as const,
          approvedAt: updatedApp.approvedAt,
        };
        const targetBiNorm = normalizeBi(target.biNumber);
        const existingIdx = Array.isArray(dmeList)
          ? dmeList.findIndex(
              (m: any) =>
                m &&
                (m.id === dmeEntry.id ||
                  (m.email && target.email && m.email.toLowerCase() === target.email.toLowerCase()) ||
                  (targetBiNorm.length >= 5 && normalizeBi(m.biNumber) === targetBiNorm))
            )
          : -1;
        const nextList = Array.isArray(dmeList) ? [...dmeList] : [];
        if (existingIdx >= 0) {
          nextList[existingIdx] = { ...nextList[existingIdx], ...dmeEntry };
        } else {
          nextList.unshift(dmeEntry);
        }
        localStorage.setItem('ucore_dme_staff_list', JSON.stringify(nextList));
        roleSyncPromises.push(saveDmeStaffToFirestore(dmeEntry).catch(() => {}));
      } catch (err) {
        console.warn('Erro ao integrar membro DME no quadro da Direcção Municipal:', err);
      }
    }

    // Update active user in localStorage ONLY if the currently logged-in user IS the candidate
    let activatedUser: UserAccount = activatedCandidateUser;
    const activeUserRaw = localStorage.getItem('ucore_active_user');
    if (activeUserRaw) {
      try {
        const activeUser: UserAccount = JSON.parse(activeUserRaw);
        if (activeUser.id === target.userId || (activeUser.email && target.email && activeUser.email.toLowerCase() === target.email.toLowerCase())) {
          const mergedActive = normalizeUserCargoFields({
            ...activeUser,
            ...activatedCandidateUser,
            status: 'ativo',
            approvedAt: updatedApp.approvedAt,
            approvedBy: approverName,
            rejectionReason: '',
          });
          localStorage.setItem('ucore_active_user', JSON.stringify(mergedActive));
          localStorage.setItem('ucore_active_role', mergedActive.role);
          activatedUser = mergedActive;
        }
      } catch {}
    }

    // Push approval to Firestore cloud (also cleans any duplicate ghost 'pendente' docs for the same person)
    saveApplicationToFirestore(updatedApp).catch((e) => {
      console.warn('[authApprovalStorage] Falha ao atualizar homologação no Firestore:', e);
    });

    if (typeof window !== 'undefined') {
      if (isExpressApiAvailable()) {
        fetch('/api/network/applications', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ application: updatedApp, user: activatedUser }),
          keepalive: true,
        }).catch(() => {});
      }
      broadcastSigreRealtimeUpdate('CARGO_UPDATED', ['ucore-teachers-updated', 'ucore-schools-updated'], {
        applicationId: updatedApp.id,
        schoolName: updatedApp.schoolName,
      });
    }

    return { success: true, app: updatedApp, activatedUser, roleSyncPromises };
  } catch (e) {
    console.error('Erro ao aprovar candidatura:', e);
    return { success: false };
  }
}

/**
 * Async version of approveApplication that AWAITS persistence to BOTH Cloud Firestore
 * (applications, users, and role collections across ALL devices) and /api/network/applications
 * BEFORE returning, eliminating any race condition where an approved user still lands on 'pendente'.
 */
async function callApproveUserAccountRpc(params: {
  targetUserId?: string;
  decision: 'aprovado' | 'rejeitado';
  role?: string | null;
}): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const targetUserId = String(params.targetUserId || '').trim();
  if (!targetUserId) return { ok: false, skipped: true };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, skipped: true };
  }
  if (!isSupabaseConfigured() || !isSupabaseFirebaseJwtEnabled()) {
    return { ok: false, skipped: true };
  }
  try {
    const { error } = await executeSupabaseRpc('sigre_approve_user_account', {
      p_target_user_id: targetUserId,
      p_decision: params.decision,
      p_role: params.role ? String(params.role).trim().toLowerCase() : null,
    });
    if (error) {
      const code = String((error as any)?.code || '');
      const msg = String(error.message || '');
      // Fallback seguro apenas se a RPC ainda não existir no ambiente local/dev
      if (code === 'PGRST202' || code === '42883' || msg.includes('Could not find the function')) {
        return { ok: false, skipped: true };
      }
      return { ok: false, error: msg };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Falha ao invocar sigre_approve_user_account.' };
  }
}

export async function approveApplicationAsync(
  applicationId: string,
  approverName: string = 'Administrador Sigre',
  complementaryData?: PendingApprovalComplementaryData
): Promise<{ success: boolean; app?: PendingApplication; activatedUser?: UserAccount }> {
  const res = approveApplication(applicationId, approverName, complementaryData);
  if (!res.success || !res.app) {
    return res;
  }

  const updatedApp = res.app;
  const activatedUser = res.activatedUser;
  const roleSyncPromises = res.roleSyncPromises || [];

  const targetUserId = activatedUser?.id || updatedApp.userId;
  const assignedRole =
    complementaryData?.assignedSchoolRole ||
    complementaryData?.assignedAdminRole ||
    activatedUser?.role ||
    updatedApp.type;
  const rpcResult = await callApproveUserAccountRpc({
    targetUserId,
    decision: 'aprovado',
    role: assignedRole,
  });
  if (!rpcResult.ok && !rpcResult.skipped) {
    console.warn('[SIGRE Security] RPC sigre_approve_user_account recusou aprovação:', rpcResult.error);
  }

  const postToServer = async () => {
    if (!isExpressApiAvailable()) return;
    await Promise.race([
      fetch('/api/network/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ application: updatedApp, ...(activatedUser ? { user: activatedUser } : {}) }),
        keepalive: true,
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 6000)),
    ]);
  };

  await Promise.allSettled([
    Promise.race([
      saveApplicationToFirestore(updatedApp).then((ok) => {
        if (ok) {
          pushedAppStatusToFirestore.set(updatedApp.id, `${updatedApp.status}:${updatedApp.approvedAt || ''}`);
        }
      }),
      new Promise<void>((resolve) => setTimeout(resolve, 4500)),
    ]),
    ...(activatedUser
      ? [
          Promise.race([
            saveUserToFirestore(activatedUser),
            new Promise<void>((resolve) => setTimeout(resolve, 4500)),
          ]),
        ]
      : []),
    ...roleSyncPromises.map((p) =>
      Promise.race([p, new Promise<void>((resolve) => setTimeout(resolve, 4500))])
    ),
    ...(isExpressApiAvailable() ? [postToServer().catch(() => postToServer().catch(() => {}))] : []),
  ]);

  broadcastSigreRealtimeUpdate('CARGO_UPDATED', ['ucore-teachers-updated', 'ucore-schools-updated'], {
    applicationId: updatedApp.id,
    schoolName: updatedApp.schoolName,
  });

  return res;
}

/**
 * Rejects or invalidates an application (pending or already approved) with a reason,
 * setting the user's account and rosters to inactive while preserving their credentials for future re-validation.
 */
export function rejectApplication(
  applicationId: string,
  reason: string,
  rejectorName: string = 'Responsável Sigre'
): { success: boolean; app?: PendingApplication; deactivatedUser?: UserAccount; roleSyncPromises?: Promise<any>[] } {
  try {
    const applications = getPendingApplications();
    const target = applications.find((a) => a.id === applicationId);
    if (!target) return { success: false };

    const nowTs = Date.now();
    const nowIso = new Date(nowTs).toISOString();
    const roleSyncPromises: Promise<any>[] = [];

    const updatedApp: PendingApplication & { _updatedAt?: number } = {
      ...target,
      status: 'rejeitado',
      approvedAt: '',
      rejectionReason: reason,
      approvedBy: rejectorName,
      updatedAt: nowIso,
      _updatedAt: nowTs,
    };

    saveApplicationStatusOverride(updatedApp, 'rejeitado', {
      approvedAt: '',
      approvedBy: rejectorName,
      rejectionReason: reason,
      updatedAt: nowTs,
    });

    const updatedList = deduplicateApplicationsList(
      applications.map((a) =>
        a.id === applicationId || (Boolean(target.userId) && a.userId === target.userId) ? updatedApp : a
      )
    );
    localStorage.setItem(STORAGE_KEY_APPLICATIONS, JSON.stringify(updatedList));

    // 1. Mark user account in ucore_registered_users as 'rejeitado' (inactive) while keeping credentials intact
    let deactivatedUser: UserAccount | undefined;
    try {
      const rawUsers = localStorage.getItem(STORAGE_KEY_USERS);
      const parsedUsers = rawUsers ? JSON.parse(rawUsers) : [];
      const nextUsers: any[] = Array.isArray(parsedUsers) ? [...parsedUsers] : [];
      const targetBiNorm = normalizeBi(target.biNumber);
      const targetEmailNorm = String(target.email || '').trim().toLowerCase();
      const targetBaseId = stripAppIdPrefix(target.userId || target.id);
      let matchedUser = false;

      for (let i = 0; i < nextUsers.length; i++) {
        const u = nextUsers[i];
        if (!u) continue;
        const uEmail = String(u.email || '').trim().toLowerCase();
        if (uEmail === OFFICIAL_DME_ADMIN_EMAIL) continue;
        const uBi = normalizeBi(u.biNumber);
        const uBase = stripAppIdPrefix(u.id);
        if (
          u.id === target.userId ||
          u.id === target.id ||
          (targetBaseId && uBase && uBase === targetBaseId) ||
          (targetBiNorm.length >= 5 && uBi === targetBiNorm) ||
          (targetEmailNorm && !isGenericSchoolEmail(targetEmailNorm) && uEmail === targetEmailNorm)
        ) {
          const updatedU: UserAccount = {
            ...u,
            status: 'rejeitado',
            approvedAt: '',
            rejectionReason: reason,
            approvedBy: rejectorName,
          };
          nextUsers[i] = updatedU;
          deactivatedUser = updatedU;
          matchedUser = true;
        }
      }

      if (!matchedUser && (targetEmailNorm || target.userId || target.id)) {
        const nameParts = (target.fullName || '').trim().split(/\s+/).filter(Boolean);
        const isDmeMember = target.scope === 'administracao' || target.type === 'membro_dme' || Boolean(target.adminRole);
        const isTeacher = target.type === 'professor' || target.schoolRole === 'professor';
        deactivatedUser = {
          id: target.userId || target.id,
          firstName: nameParts[0] || 'Utilizador',
          lastName: nameParts.slice(1).join(' '),
          email: targetEmailNorm,
          role: isDmeMember ? 'admin' : isTeacher ? 'professor' : 'diretor',
          scope: isDmeMember ? 'administracao' : 'escola',
          schoolRole: isDmeMember ? undefined : target.schoolRole || (isTeacher ? 'professor' : 'diretor_geral'),
          adminRole: isDmeMember ? target.adminRole || 'chefe_reparticao' : undefined,
          cargoTitle: target.roleRequested || (isTeacher ? 'Professor(a) / Docente' : 'Director(a) Geral'),
          schoolName: target.schoolName || (isDmeMember ? 'Direcção Municipal da Educação de Quêssua' : 'Unidade Escolar'),
          schoolId: target.schoolId,
          municipalityOrDepartment: target.municipality || 'Quêssua',
          titlePrefix: isDmeMember ? 'Quadro DME' : isTeacher ? 'Prof.' : 'Director',
          greeting: `Olá ${nameParts[0] || 'Utilizador'}`,
          biNumber: target.biNumber,
          phone: target.phone,
          subject: target.subject,
          gradeClass: target.gradeClass,
          passwordVerifier: target.passwordVerifier,
          status: 'rejeitado',
          approvedAt: '',
          approvedBy: rejectorName,
          rejectionReason: reason,
        };
        if (targetEmailNorm && !isGenericSchoolEmail(targetEmailNorm)) {
          nextUsers.push(deactivatedUser);
        }
      }
      localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(nextUsers));
    } catch {}

    if (deactivatedUser && (deactivatedUser.email || deactivatedUser.id)) {
      roleSyncPromises.push(
        saveUserToFirestore(deactivatedUser).catch((e) => {
          console.warn('[authApprovalStorage] Falha ao desativar utilizador no Firestore:', e);
        })
      );
    }

    // 2. Mark matching entries in teacher/director/staff/DME rosters as 'Inativo'
    const targetBiNorm = normalizeBi(target.biNumber);
    const targetEmailNorm = String(target.email || '').trim().toLowerCase();
    const targetBaseId = stripAppIdPrefix(target.userId || target.id);
    const matchesEntity = (item: any): boolean => {
      if (!item) return false;
      const itemId = String(item.id || '').trim();
      const itemBase = stripAppIdPrefix(itemId);
      const itemEm = String(item.email || '').trim().toLowerCase();
      const itemBi = normalizeBi(item.biNif || item.biNumber || item.bi);
      if (itemId && (itemId === target.id || itemId === target.userId)) return true;
      if (targetBaseId && itemBase && itemBase === targetBaseId) return true;
      if (targetBiNorm.length >= 5 && itemBi === targetBiNorm) return true;
      if (targetEmailNorm && !isGenericSchoolEmail(targetEmailNorm) && itemEm === targetEmailNorm) return true;
      return false;
    };

    const markRosterInactive = (storageKey: string, firestoreSaver?: (entry: any) => Promise<any>) => {
      try {
        const raw = localStorage.getItem(storageKey);
        if (!raw) return;
        const list = JSON.parse(raw);
        if (!Array.isArray(list)) return;
        let changed = false;
        const nextList = list.map((item: any) => {
          if (matchesEntity(item)) {
            changed = true;
            const updatedItem = { ...item, status: 'Inativo', rejectionReason: reason };
            if (firestoreSaver) {
              roleSyncPromises.push(firestoreSaver(updatedItem).catch(() => {}));
            }
            return updatedItem;
          }
          return item;
        });
        if (changed) {
          localStorage.setItem(storageKey, JSON.stringify(nextList));
        }
      } catch {}
    };

    markRosterInactive('ucore_admin_teachers', saveTeacherToFirestore);
    markRosterInactive('ucore_director_teachers_v1');
    markRosterInactive('ucore_registered_teachers_v2', saveTeacherToFirestore);
    markRosterInactive('ucore_admin_directors', saveDirectorToFirestore);
    markRosterInactive('ucore_registered_directors_v2');
    markRosterInactive('ucore_registered_staff_v1', saveStaffToFirestore);
    markRosterInactive('ucore_dme_staff_list', saveDmeStaffToFirestore);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
    }

    // 3. Update or terminate active user session in localStorage if matching
    const activeUserRaw = localStorage.getItem('ucore_active_user');
    if (activeUserRaw) {
      try {
        const activeUser: UserAccount = JSON.parse(activeUserRaw);
        const activeEmail = String(activeUser?.email || '').trim().toLowerCase();
        const activeBi = normalizeBi(activeUser?.biNumber);
        const isMaster = activeEmail === OFFICIAL_DME_ADMIN_EMAIL;
        if (
          !isMaster &&
          (activeUser.id === target.userId ||
            activeUser.id === target.id ||
            (targetBiNorm.length >= 5 && activeBi === targetBiNorm) ||
            (activeEmail && targetEmailNorm && !isGenericSchoolEmail(activeEmail) && activeEmail === targetEmailNorm))
        ) {
          activeUser.status = 'rejeitado';
          activeUser.approvedAt = '';
          activeUser.rejectionReason = reason;
          localStorage.setItem('ucore_active_user', JSON.stringify(activeUser));
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('sigre-account-revoked', {
                detail: { email: activeEmail, id: activeUser.id, reason },
              })
            );
          }
        }
      } catch {}
    }

    // Push rejection to Firestore cloud
    saveApplicationToFirestore(updatedApp).catch((e) => {
      console.warn('[authApprovalStorage] Falha ao atualizar rejeição no Firestore:', e);
    });

    if (typeof window !== 'undefined') {
      if (isExpressApiAvailable()) {
        fetch('/api/network/applications', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ application: updatedApp, ...(deactivatedUser ? { user: deactivatedUser } : {}) }),
          keepalive: true,
        }).catch(() => {});
      }
      broadcastSigreRealtimeUpdate('CARGO_UPDATED', ['ucore-teachers-updated', 'ucore-schools-updated'], {
        applicationId: updatedApp.id,
        schoolName: updatedApp.schoolName,
      });
    }

    return { success: true, app: updatedApp, deactivatedUser, roleSyncPromises };
  } catch (e) {
    console.error('Erro ao rejeitar candidatura:', e);
    return { success: false };
  }
}

export async function rejectApplicationAsync(
  applicationId: string,
  reason: string,
  rejectorName: string = 'Responsável Sigre'
): Promise<{ success: boolean; app?: PendingApplication }> {
  const res = rejectApplication(applicationId, reason, rejectorName);
  if (!res.success || !res.app) {
    return res;
  }
  const updatedApp = res.app;
  const deactivatedUser = res.deactivatedUser;
  const roleSyncPromises = res.roleSyncPromises || [];
  const rpcResult = await callApproveUserAccountRpc({
    targetUserId: deactivatedUser?.id || updatedApp.userId,
    decision: 'rejeitado',
    role: deactivatedUser?.role || updatedApp.type,
  });
  if (!rpcResult.ok && !rpcResult.skipped) {
    console.warn('[SIGRE Security] RPC sigre_approve_user_account recusou rejeição:', rpcResult.error);
  }
  await Promise.allSettled([
    Promise.race([
      saveApplicationToFirestore(updatedApp).then((ok) => {
        if (ok) {
          pushedAppStatusToFirestore.set(updatedApp.id, `${updatedApp.status}:${updatedApp.approvedAt || ''}`);
        }
      }),
      new Promise<void>((resolve) => setTimeout(resolve, 4500)),
    ]),
    ...(deactivatedUser
      ? [
          Promise.race([
            saveUserToFirestore(deactivatedUser),
            new Promise<void>((resolve) => setTimeout(resolve, 4500)),
          ]),
        ]
      : []),
    ...roleSyncPromises.map((p) =>
      Promise.race([p, new Promise<void>((resolve) => setTimeout(resolve, 4500))])
    ),
    ...(isExpressApiAvailable()
      ? [
          fetch('/api/network/applications', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ application: updatedApp, ...(deactivatedUser ? { user: deactivatedUser } : {}) }),
            keepalive: true,
          }).catch(() => {}),
          ...(updatedApp.type === 'professor'
            ? [
                (() => {
                  try {
                    const rawT = localStorage.getItem('ucore_admin_teachers');
                    const teachersList = rawT ? JSON.parse(rawT) : [];
                    if (Array.isArray(teachersList) && teachersList.length > 0) {
                      return fetch('/api/network/sync', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ teachers: teachersList }),
                        keepalive: true,
                      }).catch(() => {});
                    }
                  } catch {}
                  return Promise.resolve();
                })(),
              ]
            : []),
        ]
      : []),
  ]);
  broadcastSigreRealtimeUpdate('CARGO_UPDATED', ['ucore-teachers-updated', 'ucore-schools-updated'], {
    applicationId: updatedApp.id,
    schoolName: updatedApp.schoolName,
  });
  return res;
}

/**
 * Checks the real-time approval status of a given user ID, email, or BI number.
 * Respects invalidated ('rejeitado') homologations so an invalidated account cannot log in until re-validated.
 */
export function checkUserApprovalStatus(
  userId: string,
  userEmail?: string,
  biNumber?: string
): { status: 'ativo' | 'pendente' | 'rejeitado'; app?: PendingApplication } {
  const normUid = (userId || '').trim().toLowerCase();
  const normBase = stripAppIdPrefix(userId);
  const normEmail = (userEmail || '').trim().toLowerCase();
  const normBi = normalizeBi(biNumber);

  if (normEmail === OFFICIAL_DME_ADMIN_EMAIL) {
    return { status: 'ativo' };
  }

  const applications = getPendingApplications();
  const matches = applications.filter((a) => {
    if (!a) return false;
    const aId = (a.id || '').trim().toLowerCase();
    const aUid = (a.userId || '').trim().toLowerCase();
    const aBase = stripAppIdPrefix(a.userId || a.id);
    const aEmail = (a.email || '').trim().toLowerCase();
    const aBi = normalizeBi(a.biNumber);
    if (normUid && (aUid === normUid || aId === normUid)) return true;
    if (normBase && aBase && aBase === normBase) return true;
    if (normEmail && !isGenericSchoolEmail(normEmail) && aEmail === normEmail) return true;
    if (normBi && normBi.length >= 5 && aBi === normBi) return true;
    return false;
  });

  const explicitOverride = resolveApplicationStatusOverride({
    id: userId,
    userId,
    email: userEmail,
    biNumber,
  });

  if (matches.length > 0) {
    if (explicitOverride?.status === 'rejeitado') {
      const rejApp = matches.find((m) => m.status === 'rejeitado') || {
        ...matches[0],
        status: 'rejeitado' as const,
        rejectionReason: explicitOverride.rejectionReason || matches[0].rejectionReason,
      };
      return { status: 'rejeitado', app: rejApp };
    }
    if (explicitOverride?.status === 'aprovado') {
      const appMatch = matches.find((m) => m.status === 'aprovado') || {
        ...matches[0],
        status: 'aprovado' as const,
        approvedAt: explicitOverride.approvedAt || matches[0].approvedAt,
      };
      return { status: 'ativo', app: appMatch };
    }

    const approvedMatch = matches.find((m) => m.status === 'aprovado' || (Boolean(m.approvedAt) && m.status !== 'rejeitado'));
    if (approvedMatch) {
      return { status: 'ativo', app: approvedMatch };
    }
    const rejectedMatch = matches.find((m) => m.status === 'rejeitado');
    if (rejectedMatch) {
      return { status: 'rejeitado', app: rejectedMatch };
    }
    return { status: 'pendente', app: matches[0] };
  }

  if (explicitOverride) {
    return {
      status:
        explicitOverride.status === 'aprovado'
          ? 'ativo'
          : explicitOverride.status === 'rejeitado'
          ? 'rejeitado'
          : 'pendente',
    };
  }

  try {
    const rawUsers = localStorage.getItem(STORAGE_KEY_USERS);
    if (rawUsers) {
      const users = JSON.parse(rawUsers);
      if (Array.isArray(users)) {
        const matchedUser = users.find((u: any) => {
          if (!u) return false;
          const uId = String(u.id || '').trim().toLowerCase();
          const uBase = stripAppIdPrefix(u.id);
          const uEmail = String(u.email || '').trim().toLowerCase();
          const uBi = normalizeBi(u.biNumber);
          if (normUid && uId === normUid) return true;
          if (normBase && uBase && uBase === normBase) return true;
          if (normEmail && !isGenericSchoolEmail(normEmail) && uEmail === normEmail) return true;
          if (normBi && normBi.length >= 5 && uBi === normBi) return true;
          return false;
        });
        if (matchedUser) {
          if (matchedUser.status === 'rejeitado') return { status: 'rejeitado' };
          if (matchedUser.status === 'pendente') return { status: 'pendente' };
        }
      }
    }
  } catch {}

  return { status: 'ativo' };
}

/**
 * Returns a map of occupied cargos in the Municipal Directorate (DME).
 * Because the Master Admin account (dmedoquessua@gmail.com) already exists,
 * 'diretor_municipal' and 'admin_sistema' are permanently occupied, and any other
 * DME cargo ('chefe_reparticao', 'inspetor_escolar', 'tecnico_estatistica', 'tecnico_recursos_humanos')
 * that has an active/pending registration or DME staff entry cannot be registered again.
 */
export function getOccupiedDmeCargos(): Record<
  string,
  { occupied: boolean; holderName: string; holderEmail: string; status: 'ativo' | 'pendente' }
> {
  const occupiedMap: Record<
    string,
    { occupied: boolean; holderName: string; holderEmail: string; status: 'ativo' | 'pendente' }
  > = {
    diretor_municipal: {
      occupied: true,
      holderName: 'Director Municipal da Educação (Conta Titular DME)',
      holderEmail: OFFICIAL_DME_ADMIN_EMAIL,
      status: 'ativo',
    },
    admin_sistema: {
      occupied: true,
      holderName: 'Administração Central do Sistema Sigre',
      holderEmail: OFFICIAL_DME_ADMIN_EMAIL,
      status: 'ativo',
    },
  };

  try {
    // 1. Check applications (pending or approved) for administration scope
    const apps = getPendingApplications();
    apps.forEach((app) => {
      if (app.status === 'rejeitado') return;
      if (app.scope === 'administracao' || app.type === 'membro_dme' || app.adminRole) {
        let roleKey = app.adminRole;
        if (!roleKey && app.roleRequested) {
          const reqLow = app.roleRequested.toLowerCase();
          if (reqLow.includes('chefe') || reqLow.includes('repartição') || reqLow.includes('reparticao')) {
            roleKey = 'chefe_reparticao';
          } else if (reqLow.includes('inspetor') || reqLow.includes('inspector')) {
            roleKey = 'inspetor_escolar';
          } else if (reqLow.includes('estatística') || reqLow.includes('estatistica') || reqLow.includes('planeamento')) {
            roleKey = 'tecnico_estatistica';
          } else if (reqLow.includes('recursos humanos') || reqLow.includes('secretaria')) {
            roleKey = 'tecnico_recursos_humanos';
          }
        }
        if (roleKey && !occupiedMap[roleKey]) {
          occupiedMap[roleKey] = {
            occupied: true,
            holderName: app.fullName,
            holderEmail: app.email,
            status: app.status === 'aprovado' ? 'ativo' : 'pendente',
          };
        }
      }
    });

    // 2. Check DME staff list in localStorage
    const rawDme = localStorage.getItem('ucore_dme_staff_list');
    if (rawDme) {
      const dmeList = JSON.parse(rawDme);
      if (Array.isArray(dmeList)) {
        dmeList.forEach((member: any) => {
          const roleKey = member?.role;
          if (roleKey && !occupiedMap[roleKey]) {
            occupiedMap[roleKey] = {
              occupied: true,
              holderName: member.name || 'Funcionário DME',
              holderEmail: member.email || '',
              status: 'ativo',
            };
          }
        });
      }
    }
  } catch {
    // ignore
  }

  return occupiedMap;
}

/**
 * Checks whether an email or BI number is already registered in the system,
 * preventing any user from overwriting, hijacking, or duplicating another person's account.
 */
export interface DuplicateRegistrationResult {
  duplicate: boolean;
  reason?: string;
  canLinkExistingTeacher?: boolean;
  matchedTeacher?: {
    id: string;
    name: string;
    schoolId?: string;
    schoolName?: string;
    biNif?: string;
    numeroAgente?: string;
    hasAccount: boolean;
  };
}

export function checkDuplicateRegistration(
  email: string,
  biNumber?: string,
  excludeId?: string,
  numeroAgente?: string
): DuplicateRegistrationResult {
  const normEmail = (email || '').trim().toLowerCase();
  const normBi = normalizeBiKey(biNumber);
  const normAgent = normalizeAgentNumberKey(numeroAgente);

  if (normEmail === OFFICIAL_DME_ADMIN_EMAIL) {
    return {
      duplicate: true,
      reason:
        'Este endereço de e-mail pertence à conta titular da Direcção Municipal da Educação e já se encontra registado. Ninguém pode criar uma nova conta com o e-mail de outro utilizador.',
    };
  }

  // Check pending and approved applications
  const apps = getPendingApplications();
  for (const app of apps) {
    if (app.status === 'rejeitado') continue;
    if (excludeId && (app.id === excludeId || app.userId === excludeId)) continue;
    if (normEmail && app.email && app.email.trim().toLowerCase() === normEmail) {
      return {
        duplicate: true,
        reason: `O e-mail "${email.trim()}" já possui uma conta registada (${app.fullName}, ${app.roleRequested || 'Utilizador'}). Por segurança, não é permitido registar nem aceder à conta de outro utilizador.`,
      };
    }
    if (normBi && normalizeBiKey(app.biNumber) === normBi) {
      return {
        duplicate: true,
        reason: `O Bilhete de Identidade nº "${biNumber?.trim().toUpperCase()}" já se encontra vinculado à conta de ${app.fullName} (${app.roleRequested || 'Utilizador'}). Não é permitido ter duas contas ou registos com o mesmo número do BI.`,
      };
    }
  }

  // Check DME staff list
  try {
    const rawDme = localStorage.getItem('ucore_dme_staff_list');
    if (rawDme) {
      const dmeList = JSON.parse(rawDme);
      if (Array.isArray(dmeList)) {
        for (const m of dmeList) {
          if (!m) continue;
          if (excludeId && m.id === excludeId) continue;
          if (normEmail && m.email && m.email.trim().toLowerCase() === normEmail) {
            return {
              duplicate: true,
              reason: `Este e-mail já está registado no quadro da Direcção Municipal (${m.name}, ${m.cargoTitle}).`,
            };
          }
          if (normBi && normalizeBiKey(m.biNumber) === normBi) {
            return {
              duplicate: true,
              reason: `O Bilhete de Identidade nº "${biNumber?.trim().toUpperCase()}" já pertence ao registo de ${m.name} (${m.cargoTitle || 'Direcção Municipal'}). Não pode haver duas contas no mesmo nº do BI.`,
            };
          }
        }
      }
    }
  } catch {}

  // Check registered teachers across all teacher stores by BI or numeroAgente
  if (normBi || normAgent) {
    for (const teacherKey of ['ucore_registered_teachers_v2', 'ucore_admin_teachers', 'ucore_director_teachers_v1']) {
      try {
        const rawT = localStorage.getItem(teacherKey);
        if (rawT) {
          const listT = JSON.parse(rawT);
          if (Array.isArray(listT)) {
            for (const t of listT) {
              if (!t) continue;
              if (excludeId && t.id === excludeId) continue;
              const tBi = normalizeBiKey(t.biNif || t.bi || t.registrationData?.biNif);
              const tAgent = normalizeAgentNumberKey(
                t.numeroAgente ||
                  t.agentNumber ||
                  t.registrationData?.numeroAgente ||
                  t.registrationData?.agentNumber
              );
              const tEmail = (t.email || t.registrationData?.email || '').trim().toLowerCase();
              const matchedByBi = Boolean(normBi && tBi && tBi === normBi);
              const matchedByAgent = Boolean(normAgent && tAgent && tAgent === normAgent);
              if (!matchedByBi && !matchedByAgent) continue;

              const linked = hasLinkedLoginAccount(t);
              const sameEmail = Boolean(normEmail && tEmail && tEmail === normEmail);
              if (sameEmail && !linked) {
                continue;
              }
              if (linked && sameEmail) {
                const tName = t.nomeCompleto || t.name || 'Docente';
                const tSchool = t.nomeEscola || t.schoolName || 'Quadro Docente';
                return {
                  duplicate: true,
                  canLinkExistingTeacher: false,
                  reason: `Já existe uma conta de acesso activa para ${tName} (${tSchool}) com este e-mail.`,
                };
              }
              const tName = t.nomeCompleto || t.name || 'Docente';
              const tSchool = t.nomeEscola || t.schoolName || 'Quadro Docente';
              const tSchoolId = t.escolaId || t.schoolId || t.registrationData?.escolaId;
              const tRawBi = t.biNif || t.bi || t.registrationData?.biNif || '';
              const tRawAgent =
                t.numeroAgente ||
                t.agentNumber ||
                t.registrationData?.numeroAgente ||
                t.registrationData?.agentNumber;

              if (!linked) {
                // Dossier created by Director/Subdirector without a login account yet -> eligible for linking request!
                return {
                  duplicate: true,
                  canLinkExistingTeacher: true,
                  matchedTeacher: {
                    id: String(t.id || ''),
                    name: String(tName),
                    schoolId: tSchoolId ? String(tSchoolId) : undefined,
                    schoolName: String(tSchool),
                    biNif: tRawBi ? String(tRawBi) : undefined,
                    numeroAgente: tRawAgent ? String(tRawAgent) : undefined,
                    hasAccount: false,
                  },
                  reason: `Encontrámos a ficha docente de ${tName} já registada em ${tSchool} (ainda sem conta de acesso). Pode solicitar o vínculo da sua nova conta a esta ficha.`,
                };
              }

              return {
                duplicate: true,
                canLinkExistingTeacher: false,
                reason: `O Bilhete de Identidade nº "${biNumber?.trim().toUpperCase()}" já está vinculado à conta de ${tName} (${tSchool}). Não pode haver duas contas com o mesmo nº do BI.`,
              };
            }
          }
        }
      } catch {}
    }

    // Check registered directors by BI number
    for (const dirKey of ['ucore_registered_directors_v2', 'ucore_admin_directors']) {
      try {
        const rawD = localStorage.getItem(dirKey);
        if (rawD) {
          const listD = JSON.parse(rawD);
          if (Array.isArray(listD)) {
            for (const d of listD) {
              if (!d) continue;
              if (excludeId && d.id === excludeId) continue;
              const dBi = (d.biNif || d.registrationData?.biNif || '').trim().toUpperCase();
              const dEmail = (d.emailPessoal || d.emailInstitucional || d.email || '').trim().toLowerCase();
              if (dBi && dBi === normBi && (!normEmail || !dEmail || dEmail !== normEmail)) {
                const dName = d.nomeCompleto || d.name || 'Director(a)';
                return {
                  duplicate: true,
                  reason: `O Bilhete de Identidade nº "${biNumber?.trim().toUpperCase()}" já pertence ao registo de ${dName} (Direcção Escolar). Não pode haver duas contas com o mesmo nº do BI.`,
                };
              }
            }
          }
        }
      } catch {}
    }
  }

  return { duplicate: false };
}

/**
 * Looks up an existing registered account by email across all official stores
 * so that login strictly authenticates existing users with their true role and cargo.
 */
export function findRegisteredAccountByEmail(email: string): {
  exists: boolean;
  wasDeletedByAdmin?: boolean;
  isMasterAdmin?: boolean;
  expectedVerifier?: string;
  fullName?: string;
  app?: PendingApplication;
  dmeStaff?: any;
  director?: any;
  teacher?: any;
  registeredUser?: UserAccount;
} {
  const normEmail = (email || '').trim().toLowerCase();
  if (!normEmail) return { exists: false };

  if (normEmail === OFFICIAL_DME_ADMIN_EMAIL) {
    return {
      exists: true,
      isMasterAdmin: true,
      fullName: 'Director Municipal da Educação',
    };
  }

  // Strictly block any account whose email was deleted by the Admin/Director
  if (isAccountDeleted(normEmail)) {
    return { exists: false, wasDeletedByAdmin: true };
  }

  // 1. Check applications (pending, approved, or rejected)
  const apps = getPendingApplications();
  const matchedApp = apps.find((a) => a.email && a.email.trim().toLowerCase() === normEmail);
  if (matchedApp) {
    if (isAccountDeleted(matchedApp.id, matchedApp.userId, matchedApp.email, matchedApp.biNumber)) {
      return { exists: false, wasDeletedByAdmin: true };
    }
    return {
      exists: true,
      app: matchedApp,
      expectedVerifier: matchedApp.passwordVerifier,
      fullName: matchedApp.fullName,
    };
  }

  // 2. Check DME Staff list
  try {
    const rawDme = localStorage.getItem('ucore_dme_staff_list');
    if (rawDme) {
      const dmeList = JSON.parse(rawDme);
      if (Array.isArray(dmeList)) {
        const matchedDme = dmeList.find(
          (m: any) => m && m.email && m.email.trim().toLowerCase() === normEmail
        );
        if (matchedDme) {
          if (isAccountDeleted(matchedDme.id, matchedDme.email, matchedDme.biNumber)) {
            return { exists: false, wasDeletedByAdmin: true };
          }
          return { exists: true, dmeStaff: matchedDme };
        }
      }
    }
  } catch {}

  // 3. Check registered school directors
  for (const dirKey of ['ucore_admin_directors', 'ucore_registered_directors_v2']) {
    try {
      const rawDirs = localStorage.getItem(dirKey);
      if (rawDirs) {
        const parsedDirs = JSON.parse(rawDirs);
        if (Array.isArray(parsedDirs)) {
          const matchedDir = parsedDirs.find(
            (d: any) =>
              d &&
              ((d.email && d.email.trim().toLowerCase() === normEmail) ||
                (d.emailPessoal && d.emailPessoal.trim().toLowerCase() === normEmail))
          );
          if (matchedDir) {
            if (isAccountDeleted(matchedDir.id, matchedDir.email, matchedDir.emailPessoal, matchedDir.biNif)) {
              return { exists: false, wasDeletedByAdmin: true };
            }
            return { exists: true, director: matchedDir };
          }
        }
      }
    } catch {}
  }

  // 4. Check registered teachers
  for (const tKey of ['ucore_admin_teachers', 'ucore_director_teachers_v1', 'ucore_registered_teachers_v2']) {
    try {
      const rawTeachers = localStorage.getItem(tKey);
      if (rawTeachers) {
        const parsedTeachers = JSON.parse(rawTeachers);
        if (Array.isArray(parsedTeachers)) {
          const matchedTeacher = parsedTeachers.find(
            (t: any) => t && t.email && t.email.trim().toLowerCase() === normEmail
          );
          if (matchedTeacher) {
            if (isAccountDeleted(matchedTeacher.id, matchedTeacher.email, matchedTeacher.biNif || matchedTeacher.registrationData?.biNif)) {
              return { exists: false, wasDeletedByAdmin: true };
            }
            return { exists: true, teacher: matchedTeacher };
          }
        }
      }
    } catch {}
  }

  // 5. Check ucore_registered_users
  try {
    const rawUsers = localStorage.getItem(STORAGE_KEY_USERS);
    if (rawUsers) {
      const usersList = JSON.parse(rawUsers);
      if (Array.isArray(usersList)) {
        const matchedUser = usersList.find(
          (u: any) => u && u.email && u.email.trim().toLowerCase() === normEmail
        );
        if (matchedUser) {
          if (isAccountDeleted(matchedUser.id, matchedUser.email, matchedUser.biNumber)) {
            return { exists: false, wasDeletedByAdmin: true };
          }
          return {
            exists: true,
            registeredUser: matchedUser,
            expectedVerifier: matchedUser.passwordVerifier,
            fullName: `${matchedUser.firstName || ''} ${matchedUser.lastName || ''}`.trim(),
          };
        }
      }
    }
  } catch {}

  return { exists: false };
}

/**
 * Hydrates account records fetched directly from Cloud Firestore (users, applications,
 * directors, teachers, dme_staff) into localStorage so fresh sessions on new domains
 * (e.g. sigredmedoquessua.com) immediately recognize the user's true role, approval status,
 * school link, and passwordVerifier.
 */
export function hydrateAccountRecordsFromCloud(records: {
  user?: UserAccount | null;
  application?: PendingApplication | null;
  director?: any | null;
  teacher?: any | null;
  dmeStaff?: any | null;
}): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined' || !records) return;

  const prevWinFlag = Boolean((window as any).__SIGRE_APPLYING_SERVER_STATE);
  (window as any).__SIGRE_APPLYING_SERVER_STATE = true;
  try {
    // 1. Hydrate application if present (heal stale local tombstones/overrides when server returns live record)
    if (records.application) {
      const app = records.application;
      const isLiveServerApp = app.status === 'aprovado' || app.status === 'pendente';
      if (isLiveServerApp) {
        clearTombstonesForApplication(app);
      }
      if (!isApplicationTombstoned(app)) {
        removeDeletedApplicationId(app.id, app.userId, app.email, normalizeBi(app.biNumber));
        if (app.status === 'aprovado') {
          const existingOv = resolveApplicationStatusOverride(app);
          const appTs = getAppTimestampMs(app) || Date.now();
          if (!existingOv || existingOv.status !== 'aprovado' || appTs >= (existingOv.updatedAt || 0)) {
            saveApplicationStatusOverride(app, 'aprovado', {
              approvedAt: app.approvedAt,
              approvedBy: app.approvedBy,
              rejectionReason: '',
              updatedAt: Math.max(appTs, Date.now()),
              type: app.type,
              scope: app.scope === 'administracao' || app.type === 'membro_dme' ? 'administracao' : 'escola',
              adminRole: app.adminRole,
              schoolRole: app.schoolRole,
              roleRequested: app.roleRequested,
              schoolName: app.schoolName,
              schoolId: app.schoolId,
            });
          }
        }
        const existingApps = getPendingApplications();
        const merged = deduplicateApplicationsList([app, ...existingApps]);
        reconcileApprovedAppsIntoLocalUsersAndRosters(merged);
        writeApplicationsWithoutDirtyEcho(merged);
      }
    }

    // 2. Hydrate user into ucore_registered_users (heal stale local tombstones/overrides when server returns live user)
    if (records.user && records.user.email) {
      const u = records.user;
      const uEmail = String(u.email).trim().toLowerCase();
      if (u.status === 'ativo' || u.status === 'pendente') {
        removeDeletedApplicationId(u.id, uEmail, normalizeBi(u.biNumber));
        if (u.id) {
          removeEntityTombstone('users', u.id);
          removeEntityTombstone('applications', u.id);
        }
        removeEntityTombstone('users', uEmail);
        removeEntityTombstone('applications', uEmail);
      }
      if (!isAccountDeleted(u.id, uEmail, u.biNumber)) {
        if (u.status === 'ativo') {
          const existingOv = resolveApplicationStatusOverride({
            id: u.id,
            userId: u.id,
            email: uEmail,
            biNumber: u.biNumber,
          });
          if (existingOv && existingOv.status !== 'aprovado') {
            saveApplicationStatusOverride(
              { id: u.id, userId: u.id, email: uEmail, biNumber: u.biNumber },
              'aprovado',
              {
                approvedAt: u.approvedAt,
                approvedBy: u.approvedBy,
                rejectionReason: '',
                updatedAt: Math.max(parseRegistryTimestamp(u), Date.now()),
              }
            );
          }
        }
        const rawUsers = localStorage.getItem(STORAGE_KEY_USERS);
        const parsedUsers: UserAccount[] = rawUsers ? JSON.parse(rawUsers) : [];
        const list = Array.isArray(parsedUsers) ? [...parsedUsers] : [];
        const idx = list.findIndex(
          (item) =>
            item &&
            ((item.email && item.email.trim().toLowerCase() === uEmail) ||
              (u.id && item.id === u.id))
        );
        const normalized = normalizeUserCargoFields({
          ...u,
          email: uEmail,
        });
        if (idx >= 0) {
          const prev = list[idx];
          list[idx] = {
            ...prev,
            ...normalized,
            passwordVerifier: normalized.passwordVerifier || prev.passwordVerifier,
          };
        } else {
          list.unshift(normalized);
        }
        localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(list));
      }
    }

    // 3. Hydrate director / teacher / dmeStaff records when found in Firestore
    const upsertByKey = (storageKey: string, record: any) => {
      if (!record) return;
      const rEmail = String(record.email || record.emailPessoal || '').trim().toLowerCase();
      if (!rEmail && !record.id) return;
      try {
        const raw = localStorage.getItem(storageKey);
        const arr = raw ? JSON.parse(raw) : [];
        const list = Array.isArray(arr) ? [...arr] : [];
        const idx = list.findIndex(
          (item: any) =>
            item &&
            ((record.id && item.id === record.id) ||
              (rEmail &&
                (String(item.email || '').trim().toLowerCase() === rEmail ||
                  String(item.emailPessoal || '').trim().toLowerCase() === rEmail)))
        );
        if (idx >= 0) {
          list[idx] = { ...list[idx], ...record };
        } else {
          list.unshift(record);
        }
        localStorage.setItem(storageKey, JSON.stringify(list));
      } catch {}
    };

    if (records.director) upsertByKey('ucore_admin_directors', records.director);
    if (records.teacher) upsertByKey('ucore_admin_teachers', records.teacher);
    if (records.dmeStaff) upsertByKey('ucore_dme_staff_list', records.dmeStaff);
  } catch (err) {
    console.warn('[authApprovalStorage] Erro ao hidratar conta da nuvem:', err);
  } finally {
    (window as any).__SIGRE_APPLYING_SERVER_STATE = prevWinFlag;
  }
}

export function broadcastSigreRealtimeUpdate(
  type: string,
  extraEvents: string[] = [],
  payload?: Record<string, any>
): void {
  const ts = Date.now();
  postSigreBroadcast({ type, timestamp: ts, ...(payload || {}) });
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('sigre-data-synced'));
      extraEvents.forEach((evt) => {
        if (evt && evt !== 'sigre-data-synced') {
          window.dispatchEvent(new CustomEvent(evt, payload ? { detail: payload } : undefined));
        }
      });
    } catch {}
  }
}

function parseRegistryTimestamp(entry: any): number {
  if (!entry || typeof entry !== 'object') return 0;
  const numericFields = [entry._cargoUpdatedAt, entry._assignmentsUpdatedAt, entry._updatedAt];
  for (const val of numericFields) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  }
  const strFields = [entry.updatedAt, entry.approvedAt, entry.createdAt];
  for (const raw of strFields) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const trimmed = raw.trim();
    const direct = Date.parse(trimmed);
    if (!Number.isNaN(direct) && direct > 0) return direct;
    const dmy = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,\s*(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (dmy) {
      const parsed = new Date(
        Number(dmy[3]),
        Number(dmy[2]) - 1,
        Number(dmy[1]),
        Number(dmy[4] || 0),
        Number(dmy[5] || 0),
        Number(dmy[6] || 0)
      ).getTime();
      if (!Number.isNaN(parsed) && parsed > 0) return parsed;
    }
  }
  return 0;
}

export interface ResolvedSchoolLeadership {
  directorName: string;
  subdirectorPedagogicoName: string;
  isDirectorRegistered: boolean;
  isSubdirectorRegistered: boolean;
}

/**
 * Resolves live, verified school leadership (Diretor Geral and Subdiretor Pedagógico)
 * directly from active system registrations, honoring cargo reassignments and recency.
 */
export function resolveSchoolLeadership(
  school?: AdminSchool | null,
  fallbackSchoolName?: string
): ResolvedSchoolLeadership {
  const rawTarget = school?.name || fallbackSchoolName || '';
  const targetName = normalizeSchoolText(rawTarget);
  const cleanTargetNoParens = normalizeSchoolText(rawTarget.replace(/\([^)]*\)/g, ''));

  const isValidPersonName = (name?: string | null): name is string => {
    if (!name || typeof name !== 'string') return false;
    const trimmed = name.trim();
    if (!trimmed) return false;
    const low = trimmed.toLowerCase();
    return (
      !low.includes('a designar') &&
      !low.includes('não informado') &&
      !low.includes('nao informado') &&
      !low.includes('não registad') &&
      !low.includes('nao registad') &&
      !low.includes('não preenchid') &&
      !low.includes('nao preenchid') &&
      !low.includes('fert horlan') &&
      low !== 'direção geral da escola' &&
      low !== 'direcao geral da escola' &&
      low !== 'direcção geral da escola' &&
      low !== 'direcção escolar' &&
      low !== 'direção escolar' &&
      low !== 'direção da escola' &&
      low !== 'o director da escola' &&
      !low.includes('subdirecção pedagógica') &&
      !low.includes('subdireção pedagógica') &&
      !low.includes('sub-direcção pedagógica')
    );
  };

  const isEntryInactive = (entry: any): boolean => {
    if (!entry) return true;
    const statusLow = String(entry.status || '').trim().toLowerCase();
    if (
      statusLow === 'inativo' ||
      statusLow === 'inactivo' ||
      statusLow === 'rejeitado' ||
      statusLow === 'pendente' ||
      statusLow === 'revogado'
    ) {
      return true;
    }
    if (entry.id && isEntityTombstoned('directors', String(entry.id))) return true;
    if (entry.id && isEntityTombstoned('users', String(entry.id))) return true;
    return false;
  };

  const getCargoText = (entry: any): string =>
    String(
      entry?.roleRequested ||
        entry?.cargoTitle ||
        entry?.roleTitle ||
        entry?.cargo ||
        entry?.funcao ||
        entry?.funcaoCategoria ||
        entry?.category ||
        entry?.registrationData?.cargo ||
        entry?.registrationData?.funcao ||
        ''
    )
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

  const isSubdirectorOrSecretaryEntry = (entry: any): boolean => {
    if (!entry) return false;
    const sr = String(entry.schoolRole || '').trim().toLowerCase();
    if (
      sr === 'subdiretor_pedagogico' ||
      sr === 'subdiretor_administrativo' ||
      sr === 'secretario_escolar' ||
      sr === 'professor' ||
      sr === 'coordenador_turno' ||
      sr === 'coordenador_pedagogico'
    ) {
      return true;
    }
    const sc = String(entry.scope || '').trim().toLowerCase();
    if (sc === 'administracao') return true;
    const rl = String(entry.role || '').trim().toLowerCase();
    if (rl === 'admin' || rl === 'professor') return true;
    const cargoText = getCargoText(entry);
    return (
      cargoText.includes('subdirector') ||
      cargoText.includes('subdiretor') ||
      cargoText.includes('sub-director') ||
      cargoText.includes('administrativ') ||
      cargoText.includes('pedagogic') ||
      cargoText.includes('secretari')
    );
  };

  const isSubPedRole = (entry: any): boolean => {
    if (!entry) return false;
    const sr = String(entry.schoolRole || '').trim().toLowerCase();
    if (sr === 'subdiretor_pedagogico') return true;
    if (sr && sr !== 'subdiretor_pedagogico') return false;
    const cargoText = getCargoText(entry);
    return (
      (cargoText.includes('subdirector') ||
        cargoText.includes('subdiretor') ||
        cargoText.includes('sub-director')) &&
      cargoText.includes('pedagogic')
    );
  };

  const matchesTargetSchool = (candidateName?: string, candidateId?: string) => {
    if (schoolsMatch(candidateName, rawTarget, candidateId, school?.id)) return true;
    const normCand = normalizeSchoolText(candidateName);
    if (!normCand || !cleanTargetNoParens) return false;
    return normCand === cleanTargetNoParens;
  };

  const hasStorage = typeof localStorage !== 'undefined';

  // Index current registered users & applications so stale entries in secondary lists
  // never overwrite a user whose cargo/status/school has already changed.
  const latestUsers: UserAccount[] = [];
  if (hasStorage) {
    try {
      const rawUsers = localStorage.getItem(STORAGE_KEY_USERS);
      if (rawUsers) {
        const parsed = JSON.parse(rawUsers);
        if (Array.isArray(parsed)) latestUsers.push(...parsed.filter(Boolean));
      }
      const rawActive = localStorage.getItem('ucore_active_user');
      if (rawActive) {
        const activeU = JSON.parse(rawActive);
        if (activeU && typeof activeU === 'object') latestUsers.unshift(activeU);
      }
    } catch {}
  }

  const findAuthoritativeUser = (entry: any): UserAccount | undefined => {
    if (!entry || latestUsers.length === 0) return undefined;
    const eId = stripAppIdPrefix(String(entry.userId || entry.id || '')).trim().toLowerCase();
    const eEmail = String(entry.email || entry.emailPessoal || entry.emailInstitucional || '').trim().toLowerCase();
    const eBi = normalizeBi(entry.biNumber || entry.biNif || entry.registrationData?.biNif || '');
    return latestUsers.find((u) => {
      const uId = stripAppIdPrefix(String(u.id || '')).trim().toLowerCase();
      if (eId && uId && eId === uId) return true;
      const uEmail = String(u.email || '').trim().toLowerCase();
      if (eEmail && !isGenericSchoolEmail(eEmail) && uEmail === eEmail) return true;
      const uBi = normalizeBi(u.biNumber || '');
      if (eBi.length >= 5 && uBi.length >= 5 && eBi === uBi) return true;
      return false;
    });
  };

  const getUserFullName = (u: any): string =>
    (u?.fullName || u?.nomeCompleto || u?.name || `${u?.firstName || ''} ${u?.lastName || ''}`).trim();

  const isAuthoritativelyStillDirectorHere = (entry: any): boolean => {
    const authUser = findAuthoritativeUser(entry);
    if (!authUser) return true;
    if (isEntryInactive(authUser)) return false;
    const normUser = normalizeUserCargoFields(authUser);
    if (normUser.role !== 'diretor' || isSubdirectorOrSecretaryEntry(normUser)) return false;
    if (targetName && !matchesTargetSchool(normUser.schoolName, normUser.schoolId)) return false;
    return true;
  };

  const isAuthoritativelyStillSubPedHere = (entry: any): boolean => {
    const authUser = findAuthoritativeUser(entry);
    if (!authUser) return true;
    if (isEntryInactive(authUser)) return false;
    const normUser = normalizeUserCargoFields(authUser);
    if (!isSubPedRole(normUser)) return false;
    if (targetName && !matchesTargetSchool(normUser.schoolName, normUser.schoolId)) return false;
    return true;
  };

  interface RankedCandidate {
    name: string;
    ts: number;
    tier: number;
  }

  const directorCandidates: RankedCandidate[] = [];
  const subPedCandidates: RankedCandidate[] = [];

  const pushCandidate = (
    list: RankedCandidate[],
    name: string | undefined | null,
    entry: any,
    tier: number
  ) => {
    if (!isValidPersonName(name)) return;
    list.push({
      name: name.trim(),
      ts: parseRegistryTimestamp(entry),
      tier,
    });
  };

  const pickBestCandidate = (candidates: RankedCandidate[]): string | null => {
    if (candidates.length === 0) return null;
    const sorted = [...candidates].sort((a, b) => {
      if (b.ts !== a.ts) return b.ts - a.ts;
      return b.tier - a.tier;
    });
    return sorted[0].name;
  };

  if (targetName) {
    // 1. Live active & registered users (highest authority)
    latestUsers.forEach((rawU, idx) => {
      if (!rawU || isEntryInactive(rawU)) return;
      const u = normalizeUserCargoFields(rawU);
      if (!matchesTargetSchool(u.schoolName, u.schoolId)) return;
      const tier = idx === 0 && hasStorage && localStorage.getItem('ucore_active_user') ? 105 : 100;
      const fullName = getUserFullName(u);
      if (u.role === 'diretor' && !isSubdirectorOrSecretaryEntry(u)) {
        pushCandidate(directorCandidates, fullName, u, tier);
      }
      if (isSubPedRole(u)) {
        pushCandidate(subPedCandidates, fullName, u, tier);
      }
    });

    // 2. Approved applications
    if (hasStorage) {
      try {
        const apps = getPendingApplications();
        apps.forEach((a) => {
          if (!a || a.status !== 'aprovado' || !a.schoolName) return;
          if (!matchesTargetSchool(a.schoolName, a.schoolId)) return;
          if (a.type === 'diretor' && !isSubdirectorOrSecretaryEntry(a) && isAuthoritativelyStillDirectorHere(a)) {
            pushCandidate(directorCandidates, a.fullName, a, 92);
          }
          if (isSubPedRole(a) && isAuthoritativelyStillSubPedHere(a)) {
            pushCandidate(subPedCandidates, a.fullName, a, 92);
          }
        });
      } catch {}

      // 3. Registered staff (Subdirecção Pedagógica)
      try {
        const rawStaff = localStorage.getItem('ucore_registered_staff_v1');
        if (rawStaff) {
          const list = JSON.parse(rawStaff);
          if (Array.isArray(list)) {
            list.forEach((s: any) => {
              if (!s || isEntryInactive(s)) return;
              if (!matchesTargetSchool(s.schoolName || s.nomeEscola, s.schoolId)) return;
              if (isSubPedRole(s) && isAuthoritativelyStillSubPedHere(s)) {
                pushCandidate(subPedCandidates, s.fullName || s.name, s, 88);
              }
            });
          }
        }
      } catch {}

      // 4. Director & School leadership dossiers
      for (const dirKey of ['ucore_admin_directors', 'sigre_admin_directors', 'ucore_registered_directors_v2']) {
        try {
          const rawDirs = localStorage.getItem(dirKey);
          if (rawDirs) {
            const parsedDirs = JSON.parse(rawDirs);
            if (Array.isArray(parsedDirs)) {
              parsedDirs.forEach((d: any) => {
                if (!d || isEntryInactive(d)) return;
                const dSchool = d.schoolName || d.nomeEscola || d.registrationData?.nomeEscola || '';
                if (!matchesTargetSchool(dSchool, d.schoolId)) return;
                const dName = d.name || d.nomeCompleto || d.registrationData?.nomeCompleto;
                if (!isSubdirectorOrSecretaryEntry(d) && isAuthoritativelyStillDirectorHere(d)) {
                  pushCandidate(directorCandidates, dName, d, 84);
                }
                if (isSubPedRole(d) && isAuthoritativelyStillSubPedHere(d)) {
                  pushCandidate(subPedCandidates, dName, d, 84);
                }
              });
            }
          }
        } catch {}
      }

      // 5. Teacher rosters that may store subdiretor_pedagogico assignments
      for (const key of ['ucore_registered_teachers_v2', 'ucore_admin_teachers', 'ucore_director_teachers_v1']) {
        try {
          const raw = localStorage.getItem(key);
          if (raw) {
            const list = JSON.parse(raw);
            if (Array.isArray(list)) {
              list.forEach((t: any) => {
                if (!t || isEntryInactive(t)) return;
                if (!matchesTargetSchool(t.schoolName || t.nomeEscola, t.schoolId || t.escolaId)) return;
                if (isSubPedRole(t) && isAuthoritativelyStillSubPedHere(t)) {
                  pushCandidate(subPedCandidates, t.nomeCompleto || t.name, t, 80);
                }
              });
            }
          }
        } catch {}
      }

      // 6. Stored school records & detailed registration (only if not contradicted by a revoked/reassigned user)
      const isNameRevokedElsewhere = (candidateName: string): boolean => {
        const normCandName = normalizeSchoolText(candidateName);
        if (!normCandName) return false;
        const matchingUser = latestUsers.find((u) => normalizeSchoolText(getUserFullName(u)) === normCandName);
        if (!matchingUser) return false;
        if (isEntryInactive(matchingUser)) return true;
        const normUser = normalizeUserCargoFields(matchingUser);
        if (normUser.role !== 'diretor' || isSubdirectorOrSecretaryEntry(normUser)) return true;
        if (targetName && !matchesTargetSchool(normUser.schoolName, normUser.schoolId)) return true;
        return false;
      };

      if (school) {
        const fromObj = school.directorName || school.registrationData?.director?.nome;
        if (isValidPersonName(fromObj) && !isNameRevokedElsewhere(fromObj)) {
          pushCandidate(directorCandidates, fromObj, school, 60);
        }
      }

      for (const scKey of ['ucore_admin_schools', 'ucore_registered_schools_v1']) {
        try {
          const rawSchools = localStorage.getItem(scKey);
          if (rawSchools) {
            const parsedSchools = JSON.parse(rawSchools);
            if (Array.isArray(parsedSchools)) {
              parsedSchools.forEach((s: any) => {
                if (!s) return;
                const sName = s.name || s.nomeOficial || '';
                if (!matchesTargetSchool(sName, s.id)) return;
                const sDir = s.directorName || s.registrationData?.director?.nome || s.director?.nome;
                if (isValidPersonName(sDir) && !isNameRevokedElsewhere(sDir)) {
                  pushCandidate(directorCandidates, sDir, s, 65);
                }
              });
            }
          }
        } catch {}
      }

      try {
        const rawRegs = localStorage.getItem('sigre_school_registrations');
        if (rawRegs) {
          const regsObj = JSON.parse(rawRegs);
          if (regsObj && typeof regsObj === 'object') {
            const entries = Array.isArray(regsObj) ? regsObj : Object.values(regsObj);
            entries.forEach((r: any) => {
              if (!r || !matchesTargetSchool(r.nomeOficial || r.name, r.id)) return;
              const regDirName = r.director?.nome;
              if (isValidPersonName(regDirName) && !isNameRevokedElsewhere(regDirName)) {
                pushCandidate(directorCandidates, regDirName, r, 62);
              }
            });
          }
        }
      } catch {}
    } else if (school) {
      const fromObj = school.directorName || school.registrationData?.director?.nome;
      pushCandidate(directorCandidates, fromObj, school, 60);
    }

    // 7. Lowest-priority seed fallback only when no live registry record exists for the school
    if (directorCandidates.length === 0) {
      const seedSchool = initialAdminSchools.find((s) => matchesTargetSchool(s.name, s.id));
      if (seedSchool) {
        pushCandidate(directorCandidates, seedSchool.directorName, seedSchool, 10);
      }
      const seedDirector = initialAdminDirectors.find(
        (d) => !isSubdirectorOrSecretaryEntry(d) && matchesTargetSchool(d.schoolName, (d as any).schoolId)
      );
      if (seedDirector) {
        pushCandidate(directorCandidates, seedDirector.name, seedDirector, 10);
      }
    }
  } else if (school && isValidPersonName(school.directorName)) {
    pushCandidate(directorCandidates, school.directorName, school, 60);
  }

  const bestDirector = pickBestCandidate(directorCandidates);
  const bestSubdirector = pickBestCandidate(subPedCandidates);

  return {
    directorName: bestDirector || 'Director(a) não registado(a)',
    subdirectorPedagogicoName: bestSubdirector || 'Subdirector(a) Pedagógico(a) não registado(a)',
    isDirectorRegistered: Boolean(bestDirector),
    isSubdirectorRegistered: Boolean(bestSubdirector),
  };
}

/**
 * Resolves the active Director's name for a given school from live registered users,
 * approved applications, director dossiers, or the school record itself.
 */
export function resolveSchoolDirectorName(
  school?: AdminSchool | null,
  fallbackSchoolName?: string
): string {
  return resolveSchoolLeadership(school, fallbackSchoolName).directorName;
}

/**
 * Resolves the active Subdirector(a) Pedagógico(a) name for a given school from live
 * registered users, approved applications, leadership dossiers, or staff rosters.
 */
export function resolveSchoolSubdirectorPedagogicoName(
  school?: AdminSchool | null,
  fallbackSchoolName?: string
): string {
  return resolveSchoolLeadership(school, fallbackSchoolName).subdirectorPedagogicoName;
}

/**
 * Resolves the active Director's email for a given school from approved applications,
 * registered director dossiers, or the school record itself.
 */
export function resolveSchoolDirectorEmail(
  school?: AdminSchool | null,
  fallbackSchoolName?: string,
  fallbackSchoolId?: string
): string | undefined {
  const targetName = school?.name || fallbackSchoolName || '';
  const targetId = school?.id || fallbackSchoolId || '';

  if (targetName || targetId) {
    // 1. Check approved director applications for this school
    try {
      const apps = getPendingApplications();
      const approvedDir = apps.find(
        (a) =>
          a.type === 'diretor' &&
          a.status === 'aprovado' &&
          schoolsMatch(a.schoolName, targetName, a.schoolId, targetId)
      );
      if (approvedDir?.email && approvedDir.email.trim()) {
        return approvedDir.email.trim();
      }
    } catch {
      // ignore
    }

    // 2. Check registered director dossiers in localStorage
    for (const dirKey of ['ucore_admin_directors', 'sigre_admin_directors', 'ucore_registered_directors_v2']) {
      try {
        const rawDirs = localStorage.getItem(dirKey);
        if (rawDirs) {
          const parsedDirs = JSON.parse(rawDirs);
          if (Array.isArray(parsedDirs)) {
            const matchedDir = parsedDirs.find((d: any) => {
              const dSchool = d.schoolName || d.nomeEscola || d.registrationData?.nomeEscola || '';
              return schoolsMatch(dSchool, targetName, d.schoolId, targetId);
            });
            const dEmail =
              matchedDir?.email ||
              matchedDir?.emailPessoal ||
              matchedDir?.emailInstitucional ||
              matchedDir?.registrationData?.emailPessoal;
            if (dEmail && typeof dEmail === 'string' && dEmail.trim()) {
              return dEmail.trim();
            }
          }
        }
      } catch {
        // ignore
      }
    }

    // 3. Check school object passed in
    const fromSchoolObj =
      (school as any)?.directorEmail ||
      school?.registrationData?.director?.email;
    if (fromSchoolObj && typeof fromSchoolObj === 'string' && fromSchoolObj.trim()) {
      return fromSchoolObj.trim();
    }

    // 4. Check stored schools in localStorage
    for (const scKey of ['ucore_admin_schools', 'ucore_registered_schools_v1']) {
      try {
        const rawSchools = localStorage.getItem(scKey);
        if (rawSchools) {
          const parsedSchools = JSON.parse(rawSchools);
          if (Array.isArray(parsedSchools)) {
            const matchedSc = parsedSchools.find((s: any) => {
              const sName = s.name || s.nomeOficial || '';
              return schoolsMatch(sName, targetName, s.id, targetId);
            });
            const sEmail =
              matchedSc?.directorEmail ||
              matchedSc?.registrationData?.director?.email ||
              matchedSc?.director?.email;
            if (sEmail && typeof sEmail === 'string' && sEmail.trim()) {
              return sEmail.trim();
            }
          }
        }
      } catch {
        // ignore
      }
    }
  }

  return undefined;
}

/**
 * Helper to get the director's name for a given school name
 */
export function getDirectorForSchool(schoolName: string): string {
  return resolveSchoolDirectorName(null, schoolName);
}

/**
 * Permanently deletes a single application (and rolls back linked records if needed)
 */
export async function deleteApplication(applicationId: string): Promise<boolean> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_APPLICATIONS);
    const list: PendingApplication[] = raw ? JSON.parse(raw) : [];
    const target = list.find((a) => a.id === applicationId || a.userId === applicationId);

    // Permanently revoke account credentials, password, user record, and active session
    purgeDeletedAccountCredentials({
      id: applicationId,
      userId: target?.userId,
      email: target?.email,
      biNumber: target?.biNumber,
    });

    const targetEmailNorm = (target?.email || '').trim().toLowerCase();
    const targetBiNorm = (target?.biNumber || '').trim().toUpperCase();

    const remaining = list.filter((a) => {
      if (a.id === applicationId || a.userId === applicationId) return false;
      if (target?.userId && (a.id === target.userId || a.userId === target.userId)) return false;
      if (targetEmailNorm && !isGenericSchoolEmail(targetEmailNorm) && (a.email || '').trim().toLowerCase() === targetEmailNorm) return false;
      return true;
    });
    writeApplicationsWithoutDirtyEcho(remaining);

    // Also remove from local director, teacher, staff, and DME staff rosters if it was approved
    ['ucore_admin_teachers', 'ucore_director_teachers_v1', 'ucore_registered_teachers_v2'].forEach((k) => {
      try {
        const r = localStorage.getItem(k);
        if (r) {
          const arr = JSON.parse(r);
          if (Array.isArray(arr)) {
            const f = arr.filter((t: any) => {
              if (!t) return false;
              if (t.id === applicationId || (target?.userId && t.id === target.userId) || (target?.id && t.id === target.id)) return false;
              if (targetEmailNorm && !isGenericSchoolEmail(targetEmailNorm) && (t.email || '').trim().toLowerCase() === targetEmailNorm) return false;
              if (targetBiNorm && targetBiNorm.length >= 5 && (normalizeBi(t.biNif || t.registrationData?.biNif) === normalizeBi(targetBiNorm))) return false;
              return true;
            });
            localStorage.setItem(k, JSON.stringify(f));
          }
        }
      } catch {}
    });

    ['ucore_admin_directors', 'sigre_admin_directors', 'ucore_registered_directors_v2'].forEach((k) => {
      try {
        const r = localStorage.getItem(k);
        if (r) {
          const arr = JSON.parse(r);
          if (Array.isArray(arr)) {
            const f = arr.filter((d: any) => {
              if (!d) return false;
              if (d.id === applicationId || (target?.userId && d.id === target.userId) || (target?.id && d.id === target.id)) return false;
              if (targetEmailNorm && !isGenericSchoolEmail(targetEmailNorm) && ((d.email || '').trim().toLowerCase() === targetEmailNorm || (d.emailPessoal || '').trim().toLowerCase() === targetEmailNorm)) return false;
              if (targetBiNorm && targetBiNorm.length >= 5 && (normalizeBi(d.biNif || d.registrationData?.biNif) === normalizeBi(targetBiNorm))) return false;
              return true;
            });
            localStorage.setItem(k, JSON.stringify(f));
          }
        }
      } catch {}
    });

    try {
      const rStaff = localStorage.getItem('ucore_registered_staff_v1');
      if (rStaff) {
        const arrStaff = JSON.parse(rStaff);
        if (Array.isArray(arrStaff)) {
          const fStaff = arrStaff.filter((s: any) => {
            if (!s) return false;
            if (s.id === applicationId || (target?.userId && s.id === target.userId) || (target?.id && s.id === target.id)) return false;
            if (targetEmailNorm && !isGenericSchoolEmail(targetEmailNorm) && (s.email || '').trim().toLowerCase() === targetEmailNorm) return false;
            if (targetBiNorm && targetBiNorm.length >= 5 && normalizeBi(s.biNumber || s.bi) === normalizeBi(targetBiNorm)) return false;
            return true;
          });
          localStorage.setItem('ucore_registered_staff_v1', JSON.stringify(fStaff));
        }
      }
    } catch {}

    try {
      const r = localStorage.getItem('ucore_dme_staff_list');
      if (r) {
        const arr = JSON.parse(r);
        if (Array.isArray(arr)) {
          const f = arr.filter(
            (m: any) =>
              m &&
              m.id !== applicationId &&
              (!target?.userId || m.id !== target.userId) &&
              (!target?.id || m.id !== target.id) &&
              (!targetEmailNorm || (m.email || '').trim().toLowerCase() !== targetEmailNorm)
          );
          localStorage.setItem('ucore_dme_staff_list', JSON.stringify(f));
        }
      }
    } catch {}

    // Delete from Firestore cloud
    deleteApplicationFromFirestore(applicationId).catch(() => {});
    if (target?.userId && target.userId !== applicationId) {
      deleteApplicationFromFirestore(target.userId).catch(() => {});
    }
    if (target?.type === 'professor') {
      deleteTeacherFromFirestore(target.userId || target.id).catch(() => {});
    }
    if (target?.type === 'diretor') {
      deleteDirectorFromFirestore(target.userId || target.id).catch(() => {});
    }
    if (target?.type === 'funcionario') {
      deleteStaffFromFirestore(target.userId || target.id).catch(() => {});
    }
    if (target?.type === 'membro_dme' || target?.scope === 'administracao') {
      deleteDmeStaffFromFirestore(target.userId || target.id).catch(() => {});
    }

    // Call server DELETE when Express API is available
    if (isExpressApiAvailable()) {
      try {
        const headers = await buildSigreAuthHeaders({ 'Content-Type': 'application/json' });
        await fetch(`/api/network/applications/${encodeURIComponent(applicationId)}`, {
          method: 'DELETE',
          credentials: 'include',
          headers,
        });
      } catch (err) {
        console.warn('Falha ao comunicar exclusão ao servidor:', err);
      }
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sigre-data-synced'));
    }

    return true;
  } catch (err) {
    console.error('Erro ao eliminar candidatura:', err);
    return false;
  }
}

/**
 * Permanently deletes all already homologated (approved) data across all layers:
 * applications, homologated directors, homologated teachers, DME staff, and efectividade records.
 */
export async function clearAllHomologatedData(): Promise<{ success: boolean; count: number; message?: string }> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_APPLICATIONS);
    const list: PendingApplication[] = raw ? JSON.parse(raw) : [];

    // Collect IDs of approved applications to mark them as permanently deleted and revoke credentials
    const approved = list.filter((a) => a.status === 'aprovado' || a.approvedAt);
    approved.forEach((a) => {
      purgeDeletedAccountCredentials({
        id: a.id,
        userId: a.userId,
        email: a.email,
        biNumber: a.biNumber,
      });
    });

    // 1. Keep only pending or rejected applications locally
    const remaining = list.filter((a) => a.status !== 'aprovado' && !a.approvedAt);
    writeApplicationsWithoutDirtyEcho(remaining);

    // 2. Clear homologated teachers from local rosters
    ['ucore_admin_teachers', 'ucore_director_teachers_v1', 'ucore_registered_teachers_v2'].forEach((k) => {
      try {
        const r = localStorage.getItem(k);
        if (r) {
          const arr = JSON.parse(r);
          if (Array.isArray(arr)) {
            const f = arr.filter((t: any) => !t.approvedAt && !approved.some((a) => a.userId === t.id || a.email === t.email));
            localStorage.setItem(k, JSON.stringify(f));
          }
        }
      } catch {}
    });

    // 3. Clear homologated directors from local storage
    ['ucore_admin_directors', 'sigre_admin_directors', 'ucore_registered_directors_v2'].forEach((k) => {
      try {
        const r = localStorage.getItem(k);
        if (r) {
          const arr = JSON.parse(r);
          if (Array.isArray(arr)) {
            const f = arr.filter((d: any) => {
              if (d.approvedAt) return false;
              if (d.id && approved.some((a) => a.userId === d.id || a.id === d.id || a.email === d.email || a.email === d.emailPessoal)) return false;
              return true;
            });
            localStorage.setItem(k, JSON.stringify(f));
          }
        }
      } catch {}
    });

    // 3b. Clear homologated DME staff from local storage
    try {
      const rDme = localStorage.getItem('ucore_dme_staff_list');
      if (rDme) {
        const arrDme = JSON.parse(rDme);
        if (Array.isArray(arrDme)) {
          const fDme = arrDme.filter(
            (m: any) =>
              !m.approvedAt &&
              !approved.some((a) => a.userId === m.id || a.id === m.id || a.email === m.email)
          );
          localStorage.setItem('ucore_dme_staff_list', JSON.stringify(fDme));
        }
      }
    } catch {}

    // 5. Clear approved records from Firestore cloud database
    try {
      await clearApprovedApplicationsFromFirestore();
    } catch (e) {
      console.warn('[authApprovalStorage] Falha ao limpar homologados no Firestore:', e);
    }

    // Call server to clear disk store when Express API is active
    let serverCount = approved.length;
    if (isExpressApiAvailable()) {
      try {
        const headers = await buildSigreAuthHeaders({ 'Content-Type': 'application/json' });
        const res = await fetch('/api/network/clear-homologated', {
          method: 'POST',
          credentials: 'include',
          headers,
        });
        if (checkExpressApiResponse(res) && res.ok) {
          const data = await res.json();
          if (data.removed?.total) {
            serverCount = data.removed.total;
          }
        }
      } catch (err) {
        console.warn('Falha na chamada ao servidor para limpar homologados:', err);
      }
    }

    // 6. Broadcast event so UI everywhere updates instantly
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sigre-data-synced'));
      window.dispatchEvent(new CustomEvent('sigre-homologados-cleared', { detail: { count: serverCount } }));
    }

    return {
      success: true,
      count: serverCount,
      message: 'Todos os registos homologados foram eliminados com sucesso do sistema.',
    };
  } catch (err) {
    console.error('Erro ao limpar dados homologados:', err);
    return { success: false, count: 0, message: 'Erro ao limpar dados homologados.' };
  }
}

export interface UserProfileSyncUpdates {
  name?: string;
  email?: string;
  phone?: string;
  roleTitle?: string;
  biNumber?: string;
  agentNumber?: string;
  schoolName?: string;
  avatar?: string;
  birthDate?: string;
  gender?: string;
  address?: string;
  emergencyContact?: string;
  emergencyPhone?: string;
  turma?: string;
  classe?: string;
  sala?: string;
  periodo?: string;
  subject?: string;
  signatureDataUrl?: string;
  autoApplySignatureOnPdf?: boolean;
}

/**
 * Propagates user profile/settings changes (name, phone, email, BI, agent number, role, school, etc.)
 * across active user session, registered users, pending/approved applications, DME staff,
 * director rosters, teacher rosters, school records, Cloud Firestore, and backend server APIs.
 */
export function syncUpdatedUserProfileAcrossSystem(
  currentUser: UserAccount | null | undefined,
  updates: UserProfileSyncUpdates
): Partial<UserAccount> {
  const nowTs = Date.now();
  const nowIso = new Date(nowTs).toISOString();
  const oldEmail = (currentUser?.email || '').trim().toLowerCase();
  const newEmail = (updates.email || currentUser?.email || '').trim();
  const normNewEmail = newEmail.toLowerCase();
  const targetUserId = currentUser?.id || '';

  const fullName = (
    updates.name ||
    (currentUser ? `${currentUser.firstName} ${currentUser.lastName}`.trim() : '')
  ).trim();
  const nameParts = fullName.split(/\s+/).filter(Boolean);
  const firstName = nameParts[0] || currentUser?.firstName || 'Utilizador';
  const lastName = nameParts.slice(1).join(' ') || currentUser?.lastName || '';

  const updatedUserFields: Partial<UserAccount> = {
    ...(fullName ? { firstName, lastName } : {}),
    ...(newEmail ? { email: newEmail } : {}),
    ...(updates.phone !== undefined ? { phone: updates.phone } : {}),
    ...(updates.biNumber !== undefined ? { biNumber: updates.biNumber } : {}),
    ...(updates.agentNumber !== undefined ? { numeroMecanograficoOuNif: updates.agentNumber } : {}),
    ...(updates.roleTitle !== undefined ? { cargoTitle: updates.roleTitle } : {}),
    ...(updates.schoolName !== undefined ? { schoolName: updates.schoolName } : {}),
    ...(updates.avatar !== undefined ? { avatar: updates.avatar } : {}),
    ...(updates.subject !== undefined ? { disciplina: updates.subject } : {}),
    ...(updates.classe !== undefined ? { grauClasse: updates.classe } : {}),
    ...(updates.signatureDataUrl !== undefined ? { signatureDataUrl: updates.signatureDataUrl } : {}),
    ...(updates.autoApplySignatureOnPdf !== undefined ? { autoApplySignatureOnPdf: updates.autoApplySignatureOnPdf } : {}),
  };

  // 1. If email changed, migrate in-memory cached verifier (never persists password map in localStorage)
  let newVerifier: string | undefined;
  try {
    const existingPw = getUserPassword(oldEmail) || getUserPassword(normNewEmail);
    if (existingPw && typeof existingPw === 'string') {
      if (oldEmail && oldEmail !== normNewEmail) {
        deleteUserCredentials(oldEmail);
      }
      if (existingPw.startsWith('v3_') || existingPw.startsWith('v2_')) {
        cachePasswordVerifierLocally(normNewEmail, existingPw);
        newVerifier = existingPw;
      } else {
        newVerifier = encodePasswordVerifier(normNewEmail, existingPw);
        cachePasswordVerifierLocally(normNewEmail, newVerifier);
      }
    }
  } catch {}

  const matchesRecord = (idCandidate?: string, emailCandidate?: string) => {
    const normId = (idCandidate || '').trim();
    const normEm = (emailCandidate || '').trim().toLowerCase();
    if (targetUserId && normId && normId === targetUserId) return true;
    if (oldEmail && normEm && normEm === oldEmail) return true;
    if (normNewEmail && normEm && normEm === normNewEmail) return true;
    return false;
  };

  const syncedUserKeys = new Set<string>();

  // 2. Update ucore_active_user
  try {
    const rawActive = localStorage.getItem('ucore_active_user');
    const baseActive = rawActive ? JSON.parse(rawActive) : currentUser || {};
    if (baseActive && (baseActive.id || baseActive.email || currentUser)) {
      const mergedActive = {
        ...currentUser,
        ...baseActive,
        ...updatedUserFields,
        ...(newVerifier ? { passwordVerifier: newVerifier } : {}),
        ...(updates.birthDate !== undefined ? { birthDate: updates.birthDate } : {}),
        ...(updates.gender !== undefined ? { gender: updates.gender } : {}),
        ...(updates.address !== undefined ? { address: updates.address } : {}),
        ...(updates.emergencyContact !== undefined ? { emergencyContact: updates.emergencyContact } : {}),
        ...(updates.emergencyPhone !== undefined ? { emergencyPhone: updates.emergencyPhone } : {}),
        updatedAt: nowIso,
        _updatedAt: nowTs,
      };
      localStorage.setItem('ucore_active_user', JSON.stringify(mergedActive));
      if (mergedActive.id || mergedActive.email) {
        const syncKey = String(mergedActive.email || mergedActive.id).trim().toLowerCase();
        syncedUserKeys.add(syncKey);
        saveUserToFirestore(mergedActive).catch((err) =>
          console.warn('[authApprovalStorage] Falha ao sincronizar utilizador ativo no Firestore:', err)
        );
      }
    }
  } catch {}

  // 3. Update ucore_registered_users
  try {
    const rawUsers = localStorage.getItem(STORAGE_KEY_USERS);
    const users: any[] = rawUsers ? JSON.parse(rawUsers) : [];
    if (Array.isArray(users)) {
      let foundUser = false;
      const nextUsers = users.map((u) => {
        if (u && matchesRecord(u.id, u.email)) {
          foundUser = true;
          const nextU = {
            ...u,
            ...updatedUserFields,
            ...(newVerifier ? { passwordVerifier: newVerifier } : {}),
            ...(updates.birthDate !== undefined ? { birthDate: updates.birthDate } : {}),
            ...(updates.gender !== undefined ? { gender: updates.gender } : {}),
            ...(updates.address !== undefined ? { address: updates.address } : {}),
            updatedAt: nowIso,
            _updatedAt: nowTs,
          };
          const syncKey = String(nextU.email || nextU.id || '').trim().toLowerCase();
          if (syncKey && !syncedUserKeys.has(syncKey)) {
            syncedUserKeys.add(syncKey);
            saveUserToFirestore(nextU).catch((err) =>
              console.warn('[authApprovalStorage] Falha ao sincronizar utilizador registado no Firestore:', err)
            );
          }
          return nextU;
        }
        return u;
      });
      if (!foundUser && currentUser?.id) {
        const addedU = {
          ...currentUser,
          ...updatedUserFields,
          updatedAt: nowIso,
          _updatedAt: nowTs,
        };
        nextUsers.push(addedU);
        const syncKey = String(addedU.email || addedU.id || '').trim().toLowerCase();
        if (syncKey && !syncedUserKeys.has(syncKey)) {
          syncedUserKeys.add(syncKey);
          saveUserToFirestore(addedU as UserAccount).catch((err) =>
            console.warn('[authApprovalStorage] Falha ao sincronizar novo utilizador no Firestore:', err)
          );
        }
      }
      localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(nextUsers));
    }
  } catch {}

  // 4. Update ucore_pending_applications
  try {
    const rawApps = localStorage.getItem(STORAGE_KEY_APPLICATIONS);
    if (rawApps) {
      const apps: PendingApplication[] = JSON.parse(rawApps);
      if (Array.isArray(apps)) {
        let updatedAnyApp = false;
        const nextApps = apps.map((app) => {
          if (app && (matchesRecord(app.id, app.email) || matchesRecord(app.userId, app.email))) {
            updatedAnyApp = true;
            const nextApp: PendingApplication = {
              ...app,
              ...(fullName ? { fullName } : {}),
              ...(newEmail ? { email: newEmail } : {}),
              ...(updates.phone !== undefined ? { phone: updates.phone } : {}),
              ...(updates.biNumber !== undefined ? { biNumber: updates.biNumber } : {}),
              ...(updates.agentNumber !== undefined
                ? { numeroMecanograficoOuNif: updates.agentNumber }
                : {}),
              ...(updates.roleTitle !== undefined ? { roleRequested: updates.roleTitle } : {}),
              ...(updates.schoolName !== undefined ? { schoolName: updates.schoolName } : {}),
              ...(updates.subject !== undefined ? { disciplina: updates.subject } : {}),
              ...(updates.classe !== undefined ? { grauClasse: updates.classe } : {}),
              ...(newVerifier ? { passwordVerifier: newVerifier } : {}),
              complementaryData: {
                ...(app.complementaryData || {}),
                ...(updates.birthDate !== undefined ? { dataNascimento: updates.birthDate } : {}),
                ...(updates.gender !== undefined ? { genero: updates.gender as any } : {}),
                ...(updates.address !== undefined ? { morada: updates.address } : {}),
                ...(updates.agentNumber !== undefined ? { numeroAgente: updates.agentNumber } : {}),
              },
              updatedAt: nowIso,
              _updatedAt: nowTs,
            } as PendingApplication;

            saveApplicationToFirestore(nextApp).catch(() => {});
            if (isExpressApiAvailable()) {
              fetch('/api/network/applications', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'X-Sigre-Client-Request': 'sigre-quessua-2026',
                },
                body: JSON.stringify({ application: nextApp }),
                keepalive: true,
              }).catch(() => {});
            }

            return nextApp;
          }
          return app;
        });
        if (updatedAnyApp) {
          writeApplicationsWithoutDirtyEcho(nextApps);
        }
      }
    }
  } catch {}

  // 5. Update DME Staff List (ucore_dme_staff_list)
  try {
    const rawDme = localStorage.getItem('ucore_dme_staff_list');
    if (rawDme) {
      const dmeList = JSON.parse(rawDme);
      if (Array.isArray(dmeList)) {
        let dmeChanged = false;
        const nextDme = dmeList.map((m: any) => {
          if (m && matchesRecord(m.id, m.email)) {
            dmeChanged = true;
            const nextM = {
              ...m,
              ...(fullName ? { name: fullName } : {}),
              ...(newEmail ? { email: newEmail } : {}),
              ...(updates.phone !== undefined ? { phone: updates.phone } : {}),
              ...(updates.biNumber !== undefined ? { biNumber: updates.biNumber } : {}),
              ...(updates.agentNumber !== undefined ? { agentNumber: updates.agentNumber } : {}),
              ...(updates.roleTitle !== undefined ? { cargoTitle: updates.roleTitle } : {}),
              ...(updates.birthDate !== undefined ? { birthDate: updates.birthDate } : {}),
              ...(updates.gender !== undefined ? { gender: updates.gender } : {}),
              ...(updates.address !== undefined ? { address: updates.address } : {}),
              updatedAt: nowIso,
              _updatedAt: nowTs,
            };
            saveDmeStaffToFirestore(nextM).catch(() => {});
            return nextM;
          }
          return m;
        });
        if (dmeChanged) {
          localStorage.setItem('ucore_dme_staff_list', JSON.stringify(nextDme));
        }
      }
    }
  } catch {}

  // 6. Update Director stores (ucore_admin_directors, sigre_admin_directors, ucore_registered_directors_v2)
  for (const dirKey of ['ucore_admin_directors', 'sigre_admin_directors', 'ucore_registered_directors_v2']) {
    try {
      const rawDirs = localStorage.getItem(dirKey);
      if (rawDirs) {
        const dirs = JSON.parse(rawDirs);
        if (Array.isArray(dirs)) {
          let dirChanged = false;
          const nextDirs = dirs.map((d: any) => {
            if (
              d &&
              (matchesRecord(d.id, d.email) ||
                matchesRecord(d.id, d.emailPessoal) ||
                matchesRecord(d.id, d.emailInstitucional))
            ) {
              dirChanged = true;
              const nextD = {
                ...d,
                ...(fullName ? { name: fullName, nomeCompleto: fullName } : {}),
                ...(newEmail ? { email: newEmail, emailPessoal: newEmail } : {}),
                ...(updates.phone !== undefined
                  ? { phone: updates.phone, telefonePrincipal: updates.phone }
                  : {}),
                ...(updates.biNumber !== undefined ? { biNif: updates.biNumber, biNumber: updates.biNumber } : {}),
                ...(updates.agentNumber !== undefined ? { numeroAgente: updates.agentNumber } : {}),
                ...(updates.schoolName !== undefined
                  ? { schoolName: updates.schoolName, nomeEscola: updates.schoolName }
                  : {}),
                ...(updates.avatar !== undefined ? { avatar: updates.avatar } : {}),
                registrationData: {
                  ...(d.registrationData || {}),
                  ...(fullName ? { nomeCompleto: fullName } : {}),
                  ...(newEmail ? { emailPessoal: newEmail } : {}),
                  ...(updates.phone !== undefined ? { telefonePrincipal: updates.phone } : {}),
                  ...(updates.biNumber !== undefined ? { biNif: updates.biNumber } : {}),
                  ...(updates.agentNumber !== undefined ? { numeroAgente: updates.agentNumber } : {}),
                  ...(updates.schoolName !== undefined ? { nomeEscola: updates.schoolName } : {}),
                  ...(updates.birthDate !== undefined ? { dataNascimento: updates.birthDate } : {}),
                  ...(updates.gender !== undefined ? { genero: updates.gender } : {}),
                  ...(updates.address !== undefined ? { morada: updates.address } : {}),
                },
                updatedAt: nowIso,
                _updatedAt: nowTs,
              };
              saveDirectorToFirestore(nextD).catch(() => {});
              return nextD;
            }
            return d;
          });
          if (dirChanged) {
            localStorage.setItem(dirKey, JSON.stringify(nextDirs));
          }
        }
      }
    } catch {}
  }

  // 7. Update Teacher stores (ucore_admin_teachers, ucore_director_teachers_v1, ucore_registered_teachers_v2)
  const normTargetBi = normalizeBi(updates.biNumber || currentUser?.biNumber);
  const normTargetName = fullName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  const normTargetSchool = (updates.schoolName || currentUser?.schoolName || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  const matchesTeacherRecord = (t: any): boolean => {
    if (!t || typeof t !== 'object') return false;
    if (
      matchesRecord(t.id, t.email) ||
      matchesRecord(t.userId, t.email) ||
      matchesRecord(t.id, t.registrationData?.email) ||
      matchesRecord(t.userId, t.registrationData?.email)
    ) {
      return true;
    }
    const tBi = normalizeBi(t.biNif || t.bi || t.registrationData?.biNif);
    if (normTargetBi.length >= 5 && tBi.length >= 5 && tBi === normTargetBi) {
      return true;
    }
    if (currentUser?.role === 'professor' && normTargetName.length >= 4) {
      const tName = String(t.name || t.nomeCompleto || t.registrationData?.nomeCompleto || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toLowerCase();
      if (tName === normTargetName) {
        const tSchool = String(t.schoolName || t.nomeEscola || t.registrationData?.nomeEscola || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim()
          .toLowerCase();
        if (!normTargetSchool || !tSchool || tSchool === normTargetSchool) {
          return true;
        }
      }
    }
    return false;
  };
  let anyTeacherStoreUpdated = false;
  for (const tKey of ['ucore_admin_teachers', 'ucore_director_teachers_v1', 'ucore_registered_teachers_v2']) {
    try {
      const rawTeachers = localStorage.getItem(tKey);
      if (rawTeachers) {
        const teachers = JSON.parse(rawTeachers);
        if (Array.isArray(teachers)) {
          let teacherChanged = false;
          const nextTeachers = teachers.map((t: any) => {
            if (matchesTeacherRecord(t)) {
              teacherChanged = true;
              anyTeacherStoreUpdated = true;
              const nextAvatarVal = updates.avatar !== undefined ? (updates.avatar || '') : undefined;
              const nextT = {
                ...t,
                ...(targetUserId && !t.userId ? { userId: targetUserId } : {}),
                ...(fullName ? { name: fullName, nomeCompleto: fullName } : {}),
                ...(newEmail ? { email: newEmail } : {}),
                ...(updates.phone !== undefined
                  ? { phone: updates.phone, telefone: updates.phone, telefonePrincipal: updates.phone }
                  : {}),
                ...(updates.biNumber !== undefined ? { biNif: updates.biNumber, bi: updates.biNumber } : {}),
                ...(updates.agentNumber !== undefined
                  ? { agentNumber: updates.agentNumber, numeroAgente: updates.agentNumber }
                  : {}),
                ...(updates.schoolName !== undefined
                  ? { schoolName: updates.schoolName, escola: updates.schoolName, nomeEscola: updates.schoolName }
                  : {}),
                ...(nextAvatarVal !== undefined ? { avatar: nextAvatarVal, foto: nextAvatarVal } : {}),
                ...(updates.turma !== undefined ? { turma: updates.turma } : {}),
                ...(updates.classe !== undefined
                  ? { classe: updates.classe, gradeClass: updates.classe }
                  : {}),
                ...(updates.sala !== undefined ? { sala: updates.sala, room: updates.sala } : {}),
                ...(updates.periodo !== undefined ? { periodo: updates.periodo, period: updates.periodo } : {}),
                ...(updates.subject !== undefined ? { subject: updates.subject } : {}),
                registrationData: {
                  ...(t.registrationData || {}),
                  ...(fullName ? { nomeCompleto: fullName } : {}),
                  ...(newEmail ? { email: newEmail } : {}),
                  ...(updates.phone !== undefined ? { telefone: updates.phone, telefonePrincipal: updates.phone } : {}),
                  ...(updates.biNumber !== undefined ? { biNif: updates.biNumber } : {}),
                  ...(updates.agentNumber !== undefined ? { numeroAgente: updates.agentNumber } : {}),
                  ...(updates.schoolName !== undefined ? { nomeEscola: updates.schoolName } : {}),
                  ...(nextAvatarVal !== undefined ? { avatar: nextAvatarVal, foto: nextAvatarVal } : {}),
                  ...(updates.birthDate !== undefined ? { dataNascimento: updates.birthDate } : {}),
                  ...(updates.gender !== undefined ? { genero: updates.gender } : {}),
                  ...(updates.address !== undefined ? { morada: updates.address } : {}),
                },
                updatedAt: nowIso,
                _updatedAt: nowTs,
              };
              saveTeacherToFirestore(nextT).catch(() => {});
              return nextT;
            }
            return t;
          });
          if (teacherChanged) {
            localStorage.setItem(tKey, JSON.stringify(nextTeachers));
          }
        }
      }
    } catch {}
  }

  // 8. ONLY if the logged-in user is the General Director (Diretor Geral), update the school's titular director fields.
  // Subdirectors and Secretaries must NEVER overwrite the school's General Director when editing their own profile!
  const currentUserSchoolRole = String(currentUser?.schoolRole || '').trim().toLowerCase();
  const currentUserCargo = String(currentUser?.cargoTitle || (currentUser as any)?.roleTitle || '').trim().toLowerCase();
  const isCurrentUserSubOrSec =
    currentUserSchoolRole === 'subdiretor_pedagogico' ||
    currentUserSchoolRole === 'subdiretor_administrativo' ||
    currentUserSchoolRole === 'secretario_escolar' ||
    currentUserCargo.includes('subdirect') ||
    currentUserCargo.includes('subdiret') ||
    currentUserCargo.includes('secret');
  const isCurrentUserGeneralDirector =
    currentUser?.role === 'diretor' &&
    !isCurrentUserSubOrSec &&
    (!currentUserSchoolRole || currentUserSchoolRole === 'diretor_geral');

  if (isCurrentUserGeneralDirector) {
    const targetSchoolId = String(currentUser?.schoolId || '').trim().toLowerCase();
    const targetSchoolName = (updates.schoolName || currentUser.schoolName || '').trim().toLowerCase();
    for (const scKey of ['ucore_admin_schools', 'ucore_registered_schools_v1']) {
      try {
        const rawSchools = localStorage.getItem(scKey);
        if (rawSchools) {
          const schools = JSON.parse(rawSchools);
          if (Array.isArray(schools)) {
            let schoolChanged = false;
            const nextSchools = schools.map((s: any) => {
              if (!s) return s;
              const sId = String(s.id || '').trim().toLowerCase();
              const sName = (s.name || s.nomeOficial || '').trim().toLowerCase();
              const sDirEmail = (s.directorEmail || s.registrationData?.director?.email || '')
                .trim()
                .toLowerCase();
              if (
                (targetSchoolId && sId === targetSchoolId) ||
                (targetSchoolName && sName && sName === targetSchoolName) ||
                (oldEmail && sDirEmail === oldEmail) ||
                (normNewEmail && sDirEmail === normNewEmail)
              ) {
                schoolChanged = true;
                const nextS = {
                  ...s,
                  ...(fullName ? { directorName: fullName } : {}),
                  ...(updates.phone !== undefined ? { directorPhone: updates.phone } : {}),
                  ...(newEmail ? { directorEmail: newEmail } : {}),
                  registrationData: s.registrationData
                    ? {
                        ...s.registrationData,
                        director: {
                          ...(s.registrationData.director || {}),
                          ...(fullName ? { nome: fullName } : {}),
                          ...(updates.phone !== undefined ? { telefone: updates.phone } : {}),
                          ...(newEmail ? { email: newEmail } : {}),
                          ...(updates.biNumber !== undefined ? { biNif: updates.biNumber } : {}),
                        },
                      }
                    : s.registrationData,
                  updatedAt: nowIso,
                };
                if (scKey === 'ucore_admin_schools') {
                  saveSchoolToFirestore(nextS).catch(() => {});
                }
                return nextS;
              }
              return s;
            });
            if (schoolChanged) {
              localStorage.setItem(scKey, JSON.stringify(nextSchools));
            }
          }
        }
      } catch {}
    }
  }

  // Persist updated rosters to Express server store so edits survive refresh even during Firestore 429 quota
  if (typeof window !== 'undefined' && isExpressApiAvailable()) {
    try {
      const nowTs = Date.now();
      const pickMatching = (key: string, extraEmails: boolean = false) => {
        const raw = localStorage.getItem(key);
        if (!raw) return [];
        const arr = JSON.parse(raw);
        if (!Array.isArray(arr)) return [];
        return arr
          .filter(
            (item: any) =>
              item &&
              (matchesRecord(item.id, item.email) ||
                (extraEmails &&
                  (matchesRecord(item.id, item.emailPessoal) ||
                    matchesRecord(item.id, item.emailInstitucional))))
          )
          .map((item: any) => ({ ...item, updatedAt: nowIso, _updatedAt: nowTs }));
      };
      const payload: Record<string, any> = {};
      const matchedDme = pickMatching('ucore_dme_staff_list');
      const matchedDirs = pickMatching('ucore_admin_directors', true);
      const matchedTeachers = pickMatching('ucore_admin_teachers');
      if (matchedDme.length > 0) payload.dmeStaff = matchedDme;
      if (matchedDirs.length > 0) payload.directors = matchedDirs;
      if (matchedTeachers.length > 0) payload.teachers = matchedTeachers;
      if (isCurrentUserGeneralDirector) {
        const rawSc = localStorage.getItem('ucore_admin_schools');
        if (rawSc) {
          const scList = JSON.parse(rawSc);
          if (Array.isArray(scList)) {
            const matchedSc = scList
              .filter((s: any) => {
                if (!s) return false;
                const sId = String(s.id || '').trim().toLowerCase();
                const sName = (s.name || s.nomeOficial || '').trim().toLowerCase();
                const sDirEmail = (s.directorEmail || s.registrationData?.director?.email || '').trim().toLowerCase();
                const targetScId = String(currentUser?.schoolId || '').trim().toLowerCase();
                const targetScName = (updates.schoolName || currentUser?.schoolName || '').trim().toLowerCase();
                return (
                  (targetScId && sId === targetScId) ||
                  (targetScName && sName && sName === targetScName) ||
                  (oldEmail && sDirEmail === oldEmail) ||
                  (normNewEmail && sDirEmail === normNewEmail)
                );
              })
              .map((s: any) => ({ ...s, updatedAt: nowIso, _updatedAt: nowTs }));
            if (matchedSc.length > 0) payload.schools = matchedSc;
          }
        }
      }
      if (Object.keys(payload).length > 0 && isExpressApiAvailable()) {
        fetch('/api/network/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          keepalive: true,
        }).catch(() => {});
      }
    } catch {}
  }

  if (typeof window !== 'undefined') {
    if (anyTeacherStoreUpdated) {
      window.dispatchEvent(new CustomEvent('ucore-teachers-updated'));
    }
    window.dispatchEvent(new CustomEvent('sigre-data-synced'));
  }

  return updatedUserFields;
}

export interface AssignUserCargoParams {
  userId?: string;
  email?: string;
  biNumber?: string;
  fullName?: string;
  phone?: string;
  scope: 'escola' | 'administracao';
  adminRole?: AdminStaffRole;
  schoolRole?: SchoolStaffRole;
  cargoTitle?: string;
  schoolId?: string;
  schoolName?: string;
  assignedBy?: string;
  passwordPlain?: string;
}

/**
 * Authoritatively assigns or changes a user's functional cargo (DME or School),
 * propagates the new permissions across localStorage, rosters, Express, and Firestore,
 * and pushes the update live into the active user session if matching.
 */
export async function assignUserCargoAsync(
  params: AssignUserCargoParams
): Promise<{ success: boolean; updatedUser?: UserAccount; updatedApp?: PendingApplication; error?: string }> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return { success: false, error: 'Ambiente sem armazenamento local.' };
  }

  const normEmail = String(params.email || '').trim().toLowerCase();
  if (normEmail === OFFICIAL_DME_ADMIN_EMAIL) {
    return { success: false, error: 'O cargo do Titular/Administrador Mestre da DME não pode ser alterado.' };
  }

  const nowTs = Date.now();
  const nowIso = new Date(nowTs).toISOString();
  const nowLocale = new Date(nowTs).toLocaleString('pt-AO');
  const normBi = normalizeBi(params.biNumber);
  const targetBaseId = stripAppIdPrefix(params.userId);
  const assignedBy = params.assignedBy || 'Administração Municipal (DME)';

  const matchesTarget = (rec: { id?: string; userId?: string; email?: string; emailPessoal?: string; biNumber?: string; biNif?: string; bi?: string } | null | undefined): boolean => {
    if (!rec) return false;
    const rId = String(rec.id || '').trim().toLowerCase();
    const rUid = String(rec.userId || '').trim().toLowerCase();
    const rBase = stripAppIdPrefix(rec.userId || rec.id);
    const rEmail = String(rec.email || rec.emailPessoal || '').trim().toLowerCase();
    const rBi = normalizeBi(rec.biNumber || rec.biNif || rec.bi);

    if (params.userId) {
      const pId = params.userId.trim().toLowerCase();
      if (rId === pId || rUid === pId) return true;
      if (targetBaseId && rBase && targetBaseId === rBase) return true;
    }
    if (normEmail && !isGenericSchoolEmail(normEmail) && rEmail && rEmail === normEmail) return true;
    if (normBi.length >= 5 && rBi === normBi) return true;
    return false;
  };

  // Resolve target school if scope === 'escola'
  let resolvedSchoolId = params.scope === 'administracao' ? undefined : params.schoolId;
  let resolvedSchoolName =
    params.scope === 'administracao'
      ? 'Direcção Municipal da Educação de Quêssua'
      : params.schoolName || '';

  if (params.scope === 'escola') {
    try {
      const rawSchools = localStorage.getItem('ucore_admin_schools');
      const schoolsList: AdminSchool[] = rawSchools ? JSON.parse(rawSchools) : [];
      if (Array.isArray(schoolsList) && schoolsList.length > 0) {
        const matchedSc = resolveCanonicalSchool(schoolsList, {
          schoolId: resolvedSchoolId,
          schoolName: resolvedSchoolName,
        });
        if (matchedSc) {
          resolvedSchoolId = matchedSc.id;
          resolvedSchoolName = matchedSc.name;
        }
      }
    } catch {}
    if (!resolvedSchoolName || isPlaceholderSchoolName(resolvedSchoolName)) {
      resolvedSchoolName = 'Unidade Escolar de Quêssua';
    }
  }

  const effectiveAdminRole: AdminStaffRole | undefined =
    params.scope === 'administracao' ? params.adminRole || 'chefe_reparticao' : undefined;
  const effectiveSchoolRole: SchoolStaffRole | undefined =
    params.scope === 'escola' ? params.schoolRole || 'diretor_geral' : undefined;

  const cargoProfLabel =
    params.scope === 'administracao' && effectiveAdminRole
      ? ADMIN_CARGO_PROFILES[effectiveAdminRole].label
      : effectiveSchoolRole
      ? SCHOOL_CARGO_PROFILES[effectiveSchoolRole].label
      : 'Quadro Institucional';

  const effectiveCargoTitle = (params.cargoTitle || '').trim() || cargoProfLabel;
  const effectiveAppType =
    params.scope === 'administracao'
      ? 'membro_dme'
      : effectiveSchoolRole === 'professor'
      ? 'professor'
      : effectiveSchoolRole === 'secretario_escolar'
      ? 'funcionario'
      : 'diretor';

  // Compute optional passwordVerifier if passwordPlain provided (cached in memory only)
  let passwordVerifier: string | undefined;
  if (params.passwordPlain && params.passwordPlain.length >= 6 && normEmail) {
    passwordVerifier = encodePasswordVerifier(normEmail, params.passwordPlain);
    cachePasswordVerifierLocally(normEmail, passwordVerifier);
  }

  // Locate existing user & application to preserve identity details
  let existingUser: UserAccount | undefined;
  let allUsers: UserAccount[] = [];
  try {
    const rawUsers = localStorage.getItem(STORAGE_KEY_USERS);
    const parsed = rawUsers ? JSON.parse(rawUsers) : [];
    if (Array.isArray(parsed)) {
      allUsers = parsed;
      existingUser = parsed.find((u) => matchesTarget(u));
    }
  } catch {}

  const allApps = getPendingApplications();
  const existingApp = allApps.find((a) => matchesTarget(a));

  const canonicalUserId =
    existingUser?.id ||
    existingApp?.userId ||
    params.userId ||
    `usr_${normEmail ? normEmail.replace(/[^a-z0-9]/g, '_') : nowTs}`;

  const resolvedFullName = (
    params.fullName ||
    existingApp?.fullName ||
    (existingUser ? `${existingUser.firstName} ${existingUser.lastName}`.trim() : '') ||
    'Utilizador Institucional'
  ).trim();
  const nameParts = resolvedFullName.split(/\s+/).filter(Boolean);
  const firstName = nameParts[0] || 'Utilizador';
  const lastName = nameParts.slice(1).join(' ');

  const resolvedEmail = normEmail || existingUser?.email || existingApp?.email || '';
  const resolvedPhone = params.phone || existingUser?.phone || existingApp?.phone || '';
  const resolvedBi = params.biNumber || existingUser?.biNumber || existingApp?.biNumber || '';

  const normalizedUser = normalizeUserCargoFields({
    ...(existingUser || {}),
    id: canonicalUserId,
    firstName,
    lastName,
    email: resolvedEmail,
    phone: resolvedPhone,
    biNumber: resolvedBi,
    role:
      params.scope === 'administracao'
        ? 'admin'
        : effectiveSchoolRole === 'professor'
        ? 'professor'
        : 'diretor',
    scope: params.scope,
    adminRole: effectiveAdminRole,
    adminStaffRole: effectiveAdminRole,
    schoolRole: effectiveSchoolRole,
    cargoTitle: effectiveCargoTitle,
    schoolName: resolvedSchoolName,
    schoolId: resolvedSchoolId,
    municipalityOrDepartment: existingUser?.municipalityOrDepartment || existingApp?.municipality || 'Quêssua',
    status: 'ativo',
    rejectionReason: '',
    approvedAt: existingUser?.approvedAt || existingApp?.approvedAt || nowLocale,
    approvedBy: assignedBy,
    approverTargetRole: 'admin',
    approverTargetEmail: OFFICIAL_DME_ADMIN_EMAIL,
    ...(passwordVerifier ? { passwordVerifier } : existingApp?.passwordVerifier ? { passwordVerifier: existingApp.passwordVerifier } : {}),
    _cargoUpdatedAt: nowTs,
    _updatedAt: nowTs,
    updatedAt: nowIso,
  });

  // 1. Update ucore_registered_users
  try {
    let found = false;
    const nextUsers = allUsers.map((u) => {
      if (matchesTarget(u)) {
        found = true;
        return normalizedUser;
      }
      return u;
    });
    if (!found && (normalizedUser.email || normalizedUser.id)) {
      nextUsers.unshift(normalizedUser);
    }
    localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(nextUsers));
  } catch {}

  // 2. Update or create PendingApplication (status: 'aprovado')
  const updatedApp: PendingApplication & { _updatedAt?: number } = {
    ...(existingApp || {
      id: existingApp?.id || `app_${canonicalUserId.replace(/^app_/, '')}`,
      userId: canonicalUserId,
      fullName: resolvedFullName,
      email: resolvedEmail,
      phone: resolvedPhone,
      biNumber: resolvedBi,
      municipality: 'Quêssua',
      targetApproverRole: 'admin',
      targetApproverEmail: OFFICIAL_DME_ADMIN_EMAIL,
      isPreRegistered: false,
      createdAt: nowLocale,
    }),
    type: effectiveAppType,
    scope: params.scope,
    adminRole: effectiveAdminRole,
    schoolRole: effectiveSchoolRole,
    roleRequested: effectiveCargoTitle,
    schoolName: resolvedSchoolName,
    schoolId: resolvedSchoolId,
    status: 'aprovado',
    rejectionReason: '',
    approvedAt: existingApp?.approvedAt || nowLocale,
    approvedBy: assignedBy,
    ...(passwordVerifier ? { passwordVerifier } : {}),
    updatedAt: nowIso,
    _updatedAt: nowTs,
    complementaryData: {
      ...(existingApp?.complementaryData || {}),
      assignedScope: params.scope,
      assignedAdminRole: effectiveAdminRole,
      assignedSchoolRole: effectiveSchoolRole,
      assignedCargoTitle: effectiveCargoTitle,
      assignedType: effectiveAppType,
      ...(params.scope === 'escola'
        ? { targetSchoolId: resolvedSchoolId, targetSchoolName: resolvedSchoolName }
        : { targetSchoolId: undefined, targetSchoolName: resolvedSchoolName }),
    },
  };

  saveApplicationStatusOverride(updatedApp, 'aprovado', {
    approvedAt: updatedApp.approvedAt,
    approvedBy: assignedBy,
    rejectionReason: '',
    updatedAt: nowTs,
    type: updatedApp.type,
    scope: updatedApp.scope,
    adminRole: updatedApp.adminRole,
    schoolRole: updatedApp.schoolRole,
    roleRequested: updatedApp.roleRequested,
    schoolName: updatedApp.schoolName,
    schoolId: updatedApp.schoolId,
    complementaryData: updatedApp.complementaryData,
  });

  const nextApps = deduplicateApplicationsList(
    existingApp
      ? allApps.map((a) => (matchesTarget(a) ? updatedApp : a))
      : [updatedApp, ...allApps]
  );
  localStorage.setItem(STORAGE_KEY_APPLICATIONS, JSON.stringify(nextApps));

  // 3. Reconcile role rosters across localStorage + Firestore
  const roleSyncPromises: Promise<any>[] = [];

  if (params.scope === 'administracao' && effectiveAdminRole) {
    const dmeProfile = ADMIN_CARGO_PROFILES[effectiveAdminRole];
    const dmeEntry = {
      id: canonicalUserId,
      name: resolvedFullName,
      role: effectiveAdminRole,
      cargoTitle: effectiveCargoTitle,
      department: dmeProfile.department,
      email: resolvedEmail,
      phone: resolvedPhone,
      biNumber: resolvedBi,
      status: 'Ativo' as const,
      approvedAt: updatedApp.approvedAt || nowLocale,
      updatedAt: nowIso,
      _updatedAt: nowTs,
      _cargoUpdatedAt: nowTs,
    };

    try {
      const rawDme = localStorage.getItem('ucore_dme_staff_list');
      const dmeList = rawDme ? JSON.parse(rawDme) : [];
      const nextDme = Array.isArray(dmeList) ? [...dmeList] : [];
      const dmeIdx = nextDme.findIndex((m: any) => matchesTarget(m));
      if (dmeIdx >= 0) {
        nextDme[dmeIdx] = { ...nextDme[dmeIdx], ...dmeEntry };
      } else {
        nextDme.unshift(dmeEntry);
      }
      localStorage.setItem('ucore_dme_staff_list', JSON.stringify(nextDme));
    } catch {}
    roleSyncPromises.push(saveDmeStaffToFirestore(dmeEntry).catch(() => {}));

    // Clean stale director / school staff entries if user moved from School -> DME
    for (const dirKey of ['ucore_admin_directors', 'ucore_registered_directors_v2']) {
      try {
        const rawDirs = localStorage.getItem(dirKey);
        if (rawDirs) {
          const parsed = JSON.parse(rawDirs);
          if (Array.isArray(parsed)) {
            const removed = parsed.filter((d: any) => matchesTarget(d));
            if (removed.length > 0) {
              localStorage.setItem(dirKey, JSON.stringify(parsed.filter((d: any) => !matchesTarget(d))));
              removed.forEach((r: any) => {
                if (r?.id) roleSyncPromises.push(deleteDirectorFromFirestore(String(r.id)).catch(() => {}));
              });
            }
          }
        }
      } catch {}
    }
    try {
      const rawStaff = localStorage.getItem('ucore_registered_staff_v1');
      if (rawStaff) {
        const parsed = JSON.parse(rawStaff);
        if (Array.isArray(parsed)) {
          const removed = parsed.filter((s: any) => matchesTarget(s));
          if (removed.length > 0) {
            localStorage.setItem('ucore_registered_staff_v1', JSON.stringify(parsed.filter((s: any) => !matchesTarget(s))));
            removed.forEach((r: any) => {
              if (r?.id) roleSyncPromises.push(deleteStaffFromFirestore(String(r.id)).catch(() => {}));
            });
          }
        }
      }
    } catch {}
  } else if (params.scope === 'escola' && effectiveSchoolRole) {
    // Clean stale DME entry if user moved from DME -> School
    try {
      const rawDme = localStorage.getItem('ucore_dme_staff_list');
      if (rawDme) {
        const parsed = JSON.parse(rawDme);
        if (Array.isArray(parsed)) {
          const removed = parsed.filter((m: any) => matchesTarget(m));
          if (removed.length > 0) {
            localStorage.setItem('ucore_dme_staff_list', JSON.stringify(parsed.filter((m: any) => !matchesTarget(m))));
            removed.forEach((r: any) => {
              if (r?.id) roleSyncPromises.push(deleteDmeStaffFromFirestore(String(r.id)).catch(() => {}));
            });
          }
        }
      }
    } catch {}

    if (effectiveSchoolRole === 'professor') {
      // Remove from director / administrative staff rosters if moving into Teacher role
      for (const dirKey of ['ucore_admin_directors', 'ucore_registered_directors_v2']) {
        try {
          const rawDirs = localStorage.getItem(dirKey);
          if (rawDirs) {
            const parsed = JSON.parse(rawDirs);
            if (Array.isArray(parsed)) {
              const removed = parsed.filter((d: any) => matchesTarget(d));
              if (removed.length > 0) {
                localStorage.setItem(dirKey, JSON.stringify(parsed.filter((d: any) => !matchesTarget(d))));
                removed.forEach((r: any) => {
                  if (r?.id) roleSyncPromises.push(deleteDirectorFromFirestore(String(r.id)).catch(() => {}));
                });
              }
            }
          }
        } catch {}
      }
    } else {
      // School Leadership (Diretor Geral, Subdiretores, Secretário, Coordenador Pedagógico)
      const directorEntry = {
        id: canonicalUserId,
        userId: canonicalUserId,
        name: resolvedFullName,
        nomeCompleto: resolvedFullName,
        phone: resolvedPhone,
        email: resolvedEmail,
        biNif: resolvedBi,
        schoolName: resolvedSchoolName,
        nomeEscola: resolvedSchoolName,
        schoolId: resolvedSchoolId,
        schoolRole: effectiveSchoolRole,
        cargo: effectiveCargoTitle,
        roleTitle: effectiveCargoTitle,
        location: 'Quêssua',
        yearsInRole: 1,
        presenceRate: 100,
        schoolPerformance: 92,
        status: 'Ativo',
        approvedAt: updatedApp.approvedAt || nowLocale,
        updatedAt: nowIso,
        _updatedAt: nowTs,
        _cargoUpdatedAt: nowTs,
      };
      for (const dirKey of ['ucore_admin_directors', 'ucore_registered_directors_v2']) {
        try {
          const rawDirs = localStorage.getItem(dirKey);
          const dirList = rawDirs ? JSON.parse(rawDirs) : [];
          const nextDirs = Array.isArray(dirList) ? [...dirList] : [];
          const dIdx = nextDirs.findIndex((d: any) => matchesTarget(d));
          if (dIdx >= 0) {
            nextDirs[dIdx] = {
              ...nextDirs[dIdx],
              ...directorEntry,
              registrationData: nextDirs[dIdx]?.registrationData
                ? {
                    ...nextDirs[dIdx].registrationData,
                    cargo: effectiveCargoTitle,
                    nomeEscola: resolvedSchoolName,
                    escolaId: resolvedSchoolId,
                    _updatedAt: nowTs,
                  }
                : undefined,
            };
          } else {
            nextDirs.unshift(directorEntry);
          }
          localStorage.setItem(dirKey, JSON.stringify(nextDirs));
        } catch {}
      }
      roleSyncPromises.push(saveDirectorToFirestore(directorEntry).catch(() => {}));

      if (effectiveSchoolRole !== 'diretor_geral') {
        const staffEntry = {
          id: canonicalUserId,
          name: resolvedFullName,
          fullName: resolvedFullName,
          role: effectiveCargoTitle,
          schoolRole: effectiveSchoolRole,
          schoolName: resolvedSchoolName,
          schoolId: resolvedSchoolId,
          email: resolvedEmail,
          phone: resolvedPhone,
          biNumber: resolvedBi,
          qualification: existingUser?.nivelAcademico || 'Licenciado',
          status: 'Ativo' as const,
          approvedAt: updatedApp.approvedAt || nowLocale,
          approvedBy: assignedBy,
          updatedAt: nowIso,
          _updatedAt: nowTs,
          _cargoUpdatedAt: nowTs,
        };
        try {
          const rawStaff = localStorage.getItem('ucore_registered_staff_v1');
          const staffList = rawStaff ? JSON.parse(rawStaff) : [];
          const nextStaff = Array.isArray(staffList) ? [...staffList] : [];
          const sIdx = nextStaff.findIndex((s: any) => matchesTarget(s));
          if (sIdx >= 0) {
            nextStaff[sIdx] = { ...nextStaff[sIdx], ...staffEntry };
          } else {
            nextStaff.unshift(staffEntry);
          }
          localStorage.setItem('ucore_registered_staff_v1', JSON.stringify(nextStaff));
        } catch {}
        roleSyncPromises.push(saveStaffToFirestore(staffEntry).catch(() => {}));
      } else if (resolvedSchoolName) {
        // Diretor Geral updates titular directorName on school record
        for (const scKey of ['ucore_admin_schools', 'ucore_registered_schools_v1']) {
          try {
            const rawSchools = localStorage.getItem(scKey);
            if (rawSchools) {
              const schools = JSON.parse(rawSchools);
              if (Array.isArray(schools)) {
                const updatedSchoolItems: any[] = [];
                const nextSchools = schools.map((sc: any) => {
                  const scName = sc.name || sc.nomeOficial || '';
                  if (schoolsMatch(resolvedSchoolName, scName, resolvedSchoolId, sc.id)) {
                    const nextSc = {
                      ...sc,
                      directorName: resolvedFullName,
                      ...(resolvedEmail ? { directorEmail: resolvedEmail } : {}),
                      ...(resolvedPhone ? { directorPhone: resolvedPhone } : {}),
                      _updatedAt: nowTs,
                    };
                    updatedSchoolItems.push(nextSc);
                    return nextSc;
                  }
                  return sc;
                });
                localStorage.setItem(scKey, JSON.stringify(nextSchools));
                updatedSchoolItems.forEach((sc) => {
                  if (scKey === 'ucore_admin_schools') {
                    roleSyncPromises.push(saveSchoolToFirestore(sc).catch(() => {}));
                  }
                });
              }
            }
          } catch {}
        }
      }
    }
  }

  // 4. Update active session immediately if target matches currently logged-in user
  try {
    const rawActive = localStorage.getItem('ucore_active_user');
    if (rawActive) {
      const activeUser: UserAccount = JSON.parse(rawActive);
      if (matchesTarget(activeUser)) {
        localStorage.setItem('ucore_active_user', JSON.stringify(normalizedUser));
        localStorage.setItem('ucore_active_role', normalizedUser.role);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('sigre-user-cargo-updated', { detail: { user: normalizedUser } })
          );
        }
      }
    }
  } catch {}

  // 5. Persist across Cloud Firestore and Express network API
  const postToServer = async () => {
    if (!isExpressApiAvailable()) return;
    await Promise.race([
      fetch('/api/network/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ application: updatedApp, user: normalizedUser }),
        keepalive: true,
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 6000)),
    ]);
  };

  await Promise.allSettled([
    Promise.race([
      saveApplicationToFirestore(updatedApp).then((ok) => {
        if (ok) {
          pushedAppStatusToFirestore.set(updatedApp.id, `${updatedApp.status}:${updatedApp.approvedAt || ''}`);
        }
      }),
      new Promise<void>((resolve) => setTimeout(resolve, 4500)),
    ]),
    Promise.race([
      saveUserToFirestore(normalizedUser),
      new Promise<void>((resolve) => setTimeout(resolve, 4500)),
    ]),
    ...roleSyncPromises.map((p) =>
      Promise.race([p, new Promise<void>((resolve) => setTimeout(resolve, 4500))])
    ),
    ...(isExpressApiAvailable() ? [postToServer().catch(() => {})] : []),
  ]);

  broadcastSigreRealtimeUpdate(
    'CARGO_UPDATED',
    ['ucore-teachers-updated', 'ucore-schools-updated'],
    { user: normalizedUser, schoolName: resolvedSchoolName }
  );

  return { success: true, updatedUser: normalizedUser, updatedApp };
}

/**
 * Creates or updates a DME Staff member across localStorage, Firestore (dme_staff, users, applications),
 * and optionally registers their login password so the account works immediately.
 */
export async function createOrUpdateDmeStaffMemberAsync(params: {
  id?: string;
  name: string;
  role: AdminStaffRole;
  cargoTitle?: string;
  department?: string;
  email: string;
  phone?: string;
  biNumber?: string;
  passwordPlain?: string;
  assignedBy?: string;
}): Promise<{ success: boolean; updatedUser?: UserAccount; error?: string }> {
  const cargoProf = ADMIN_CARGO_PROFILES[params.role];
  return assignUserCargoAsync({
    userId: params.id,
    email: params.email,
    biNumber: params.biNumber,
    fullName: params.name,
    phone: params.phone,
    scope: 'administracao',
    adminRole: params.role,
    cargoTitle: params.cargoTitle || cargoProf.label,
    assignedBy: params.assignedBy || 'Administração Municipal (DME)',
    passwordPlain: params.passwordPlain,
  });
}

/**
 * Deletes a DME Staff member from ucore_dme_staff_list + Firestore, and revokes their active DME user/application status.
 */
export async function deleteDmeStaffMemberAsync(member: {
  id?: string;
  email?: string;
  biNumber?: string;
  name?: string;
}): Promise<{ success: boolean }> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return { success: false };
  }
  const normEmail = String(member.email || '').trim().toLowerCase();
  if (normEmail === OFFICIAL_DME_ADMIN_EMAIL) {
    return { success: false };
  }

  const nowTs = Date.now();
  const nowIso = new Date(nowTs).toISOString();
  const syncPromises: Promise<any>[] = [];

  try {
    const rawDme = localStorage.getItem('ucore_dme_staff_list');
    if (rawDme) {
      const parsed = JSON.parse(rawDme);
      if (Array.isArray(parsed)) {
        const nextList = parsed.filter((m: any) => {
          if (!m) return false;
          const mEmail = String(m.email || '').trim().toLowerCase();
          if (member.id && m.id === member.id) return false;
          if (normEmail && mEmail === normEmail) return false;
          return true;
        });
        localStorage.setItem('ucore_dme_staff_list', JSON.stringify(nextList));
      }
    }
  } catch {}

  if (member.id) {
    syncPromises.push(deleteDmeStaffFromFirestore(member.id).catch(() => {}));
  }

  // Revoke active DME privileges on matching UserAccount and PendingApplication
  try {
    const rawUsers = localStorage.getItem(STORAGE_KEY_USERS);
    if (rawUsers) {
      const users: UserAccount[] = JSON.parse(rawUsers);
      if (Array.isArray(users)) {
        const nextUsers = users.map((u) => {
          const uEmail = String(u?.email || '').trim().toLowerCase();
          if ((member.id && u.id === member.id) || (normEmail && uEmail === normEmail)) {
            const revoked: UserAccount = {
              ...u,
              status: 'rejeitado',
              approvedAt: '',
              rejectionReason: 'Nomeação DME revogada pela Administração Municipal.',
              updatedAt: nowIso,
              _cargoUpdatedAt: nowTs,
            };
            syncPromises.push(saveUserToFirestore(revoked).catch(() => {}));
            return revoked;
          }
          return u;
        });
        localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(nextUsers));
      }
    }
  } catch {}

  try {
    const apps = getPendingApplications();
    const matchedApp = apps.find((a) => {
      const aEmail = String(a?.email || '').trim().toLowerCase();
      return (member.id && (a.userId === member.id || a.id === member.id)) || (normEmail && aEmail === normEmail);
    });
    if (matchedApp) {
      const revokedApp: PendingApplication & { _updatedAt?: number } = {
        ...matchedApp,
        status: 'rejeitado',
        approvedAt: '',
        rejectionReason: 'Nomeação DME revogada pela Administração Municipal.',
        updatedAt: nowIso,
        _updatedAt: nowTs,
      };
      saveApplicationStatusOverride(revokedApp, 'rejeitado', {
        approvedAt: '',
        rejectionReason: revokedApp.rejectionReason,
        updatedAt: nowTs,
      });
      localStorage.setItem(
        STORAGE_KEY_APPLICATIONS,
        JSON.stringify(deduplicateApplicationsList(apps.map((a) => (a.id === matchedApp.id ? revokedApp : a))))
      );
      syncPromises.push(saveApplicationToFirestore(revokedApp).catch(() => {}));
    }
  } catch {}

  try {
    const rawActive = localStorage.getItem('ucore_active_user');
    if (rawActive) {
      const activeUser: UserAccount = JSON.parse(rawActive);
      const aEmail = String(activeUser?.email || '').trim().toLowerCase();
      if ((member.id && activeUser.id === member.id) || (normEmail && aEmail === normEmail)) {
        const revokedActive = {
          ...activeUser,
          status: 'rejeitado' as const,
          rejectionReason: 'Nomeação DME revogada pela Administração Municipal.',
        };
        localStorage.setItem('ucore_active_user', JSON.stringify(revokedActive));
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('sigre-user-cargo-updated', { detail: { user: revokedActive } })
          );
        }
      }
    }
  } catch {}

  await Promise.allSettled(
    syncPromises.map((p) => Promise.race([p, new Promise<void>((resolve) => setTimeout(resolve, 4000))]))
  );

  broadcastSigreRealtimeUpdate('CARGO_UPDATED', ['ucore-teachers-updated', 'ucore-schools-updated'], {
    revokedDmeId: member.id,
  });

  return { success: true };
}




