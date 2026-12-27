/**
 * Serviço de Validação Síncrona Frontend + Cloud/Backend (Dual Validation)
 * Garante que regras de negócio e restrições de integridade (BI único, escola canónica,
 * existência do estudante) são validadas tanto no cliente como na base real (Express ou Cloud Firestore).
 */

import { isSupabaseConfigured } from '../supabase';
import { supabaseDocExists, supabaseFetchCollectionPaginated } from '../utils/supabaseSync';
import { isExpressApiAvailable, checkExpressApiResponse } from '../utils/apiAvailability';
import { initialAdminSchools, ensureAdminDataSeedLoaded } from '../data/adminData';
import {
  validateAngolaBI,
  validateAngolaPhone,
  validateEmail,
  validateGrade,
  validateFullName,
  validateBirthDate,
  validateTrimestre,
} from '../utils/formConstraints';

export interface DualValidationResult {
  isValid: boolean;
  errors: string[];
  clientValid: boolean;
  serverValid: boolean;
  sanitizedPayload?: any;
}

function normalizeStr(v?: string): string {
  return String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function normalizeBI(v?: string): string {
  const cleaned = String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[\s\-./\\]+/g, '')
    .trim();
  if (!cleaned || cleaned === 'SEMDOCUMENTO' || cleaned === 'NA' || cleaned === 'PENDENTE') {
    return '';
  }
  return cleaned;
}

async function verifySchoolExistsInCloud(schoolName?: string): Promise<boolean> {
  const target = normalizeStr(schoolName);
  if (!target) return false;

  // Fast path: check cached/loaded municipal & custom school catalogs synchronously (0ms)
  const localPools: any[] = [...initialAdminSchools];
  if (typeof localStorage !== 'undefined') {
    for (const key of ['ucore_admin_schools', 'ucore_registered_schools_v1']) {
      try {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) localPools.push(...parsed);
        }
      } catch {}
    }
  }
  const matchesSchool = (list: any[]) =>
    list.some(
      (s: any) =>
        normalizeStr(s?.name) === target ||
        normalizeStr(s?.nomeOficial) === target ||
        normalizeStr(s?.id) === target ||
        normalizeStr(s?.codigoSIGE) === target
    );
  if (matchesSchool(localPools)) return true;

  // Verify against Supabase (`schools`) only for custom/dynamic schools
  try {
    if (isSupabaseConfigured()) {
      const list = await supabaseFetchCollectionPaginated<any>('schools', {
        maxItems: 5,
        filters: [{ field: 'name', value: schoolName?.trim() || '' }],
      });
      if (list.length > 0) return true;
      const byId = await supabaseDocExists('schools', schoolName?.trim() || '');
      if (byId) return true;
    }
    await ensureAdminDataSeedLoaded();
    return matchesSchool(initialAdminSchools);
  } catch {
    return true; // Do not block on transient offline read
  }
}

interface DuplicateBIExcludeCtx {
  id?: string;
  applicationId?: string;
  userId?: string;
  originalBiNif?: string;
  originalName?: string;
  email?: string;
  isEditing?: boolean;
}

async function checkDuplicateBIInFirestore(
  collectionName: 'students' | 'teachers',
  biValue: string,
  excludeIdOrCtx?: string | DuplicateBIExcludeCtx
): Promise<{ isDuplicate: boolean; conflictName?: string; conflictSchool?: string }> {
  const cleanBI = normalizeBI(biValue);
  if (!cleanBI || cleanBI.length < 4) return { isDuplicate: false };

  const ctx: DuplicateBIExcludeCtx =
    typeof excludeIdOrCtx === 'string'
      ? { id: excludeIdOrCtx, isEditing: Boolean(excludeIdOrCtx) }
      : excludeIdOrCtx || {};

  if (ctx.isEditing && ctx.originalBiNif && normalizeBI(ctx.originalBiNif) === cleanBI) {
    return { isDuplicate: false };
  }

  const excludeIds = new Set<string>();
  [ctx.id, ctx.applicationId, ctx.userId].forEach((raw) => {
    const c = String(raw || '').trim();
    if (!c) return;
    excludeIds.add(c);
    excludeIds.add(c.toLowerCase());
    if (c.startsWith('prof-')) excludeIds.add(c.slice(5));
  });
  const normOrigName = normalizeStr(ctx.originalName);
  const normOrigEmail = String(ctx.email || '').trim().toLowerCase();

  // Check primary field in Supabase with lean query (avoid 4 redundant round-trips)
  try {
    const primaryField = collectionName === 'students' ? 'numeroDocumento' : 'biNif';
    const rawTrimmed = String(biValue || '').trim().toUpperCase();
    const valuesToCheck =
      rawTrimmed && rawTrimmed !== cleanBI ? [rawTrimmed, cleanBI] : [cleanBI];

    if (isSupabaseConfigured()) {
      const results = await Promise.all(
        valuesToCheck.map((value) =>
          supabaseFetchCollectionPaginated<any>(collectionName, {
            maxItems: 3,
            filters: [{ field: primaryField, value }],
          }).catch(() => [])
        )
      );
      for (const rows of results) {
        for (const data of rows) {
          const rowIds = [data?.id, data?.applicationId, data?.userId]
            .map((v) => String(v || '').trim())
            .filter(Boolean);
          if (rowIds.some((rid) => excludeIds.has(rid) || excludeIds.has(rid.toLowerCase()))) {
            continue;
          }
          if (ctx.isEditing) {
            const rowName = normalizeStr(data?.nomeCompleto || data?.name);
            const rowEmail = String(data?.email || '').trim().toLowerCase();
            if ((normOrigName && rowName === normOrigName) || (normOrigEmail && rowEmail === normOrigEmail)) {
              continue;
            }
          }
          return {
            isDuplicate: true,
            conflictName: data?.nomeCompleto || data?.name,
            conflictSchool: data?.escola || data?.nomeEscola || data?.schoolName,
          };
        }
      }
      return { isDuplicate: false };
    }
  } catch {
    // ignore transient offline error
  }

  return { isDuplicate: false };
}

export class DualValidationService {
  /**
   * Valida dados de Estudante simultaneamente no Frontend e no Backend/Cloud Firestore
   */
  public static async validateStudent(data: {
    id?: string;
    isEditing?: boolean;
    originalBiOuCedula?: string;
    originalName?: string;
    nomeCompleto: string;
    biOuCedula: string;
    tipoDocumento?: string;
    dataNascimento?: string;
    nomeEscola?: string;
  }): Promise<DualValidationResult> {
    const clientErrors: string[] = [];

    const nameVal = validateFullName(data.nomeCompleto);
    if (!nameVal.isValid && nameVal.error) {
      clientErrors.push(nameVal.error);
    }

    const normDocType = normalizeStr(data.tipoDocumento);
    const isNoDoc =
      normDocType === 'sem documento' ||
      normDocType === 'sem bi' ||
      normDocType.includes('sem documento') ||
      normDocType.includes('pendente') ||
      normDocType.includes('nao possui');
    const cleanDocNumber = isNoDoc ? '' : normalizeBI(data.biOuCedula);

    if (!isNoDoc && (normDocType === 'bi' || (!normDocType && Boolean(cleanDocNumber)))) {
      const biVal = validateAngolaBI(data.biOuCedula);
      if (!biVal.isValid && biVal.error) {
        clientErrors.push(biVal.error);
      }
    }

    if (data.dataNascimento) {
      const birthVal = validateBirthDate(data.dataNascimento);
      if (!birthVal.isValid && birthVal.error) {
        clientErrors.push(birthVal.error);
      }
    }

    if (!data.nomeEscola || !data.nomeEscola.trim()) {
      clientErrors.push('A instituição escolar é obrigatória.');
    }

    const clientValid = clientErrors.length === 0;

    let serverValid = true;
    const serverErrors: string[] = [];

    const shouldCheckDoc = !isNoDoc && Boolean(cleanDocNumber);
    const expressPayload = isNoDoc
      ? { ...data, tipoDocumento: 'sem Documento', biOuCedula: '' }
      : data;

    const expressCheck = (async () => {
      if (!isExpressApiAvailable()) return;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 650);
        const res = await fetch('/api/validate/student', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(expressPayload),
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (checkExpressApiResponse(res)) {
          const json = await res.json();
          if (!json.isValid && json.errors) {
            serverValid = false;
            serverErrors.push(...json.errors);
          }
        } else if (res.status === 400 || res.status === 422) {
          const json = await res.json().catch(() => ({}));
          serverValid = false;
          if (json.errors && Array.isArray(json.errors)) {
            serverErrors.push(...json.errors);
          } else if (json.error) {
            serverErrors.push(json.error);
          }
        }
      } catch {
        // Fast fallback when Express is unavailable/slow
      }
    })();

    const withTimeout = <T,>(promise: Promise<T>, fallback: T, ms = 800): Promise<T> =>
      Promise.race([
        promise,
        new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
      ]);

    const [, schoolOk, dupBI] = await Promise.all([
      expressCheck,
      withTimeout(verifySchoolExistsInCloud(data.nomeEscola), true, 750),
      shouldCheckDoc
        ? withTimeout(
            checkDuplicateBIInFirestore('students', data.biOuCedula, {
              id: data.id,
              isEditing: data.isEditing ?? Boolean(data.id),
              originalBiNif: data.originalBiOuCedula,
              originalName: data.originalName,
            }),
            { isDuplicate: false },
            800
          )
        : Promise.resolve<{ isDuplicate: boolean; conflictName?: string; conflictSchool?: string }>({
            isDuplicate: false,
          }),
    ]);

    if (data.nomeEscola && !schoolOk) {
      serverValid = false;
      serverErrors.push(`A escola "${data.nomeEscola}" não consta no cadastro oficial da rede SIGRE.`);
    }
    if (dupBI.isDuplicate) {
      serverValid = false;
      const whereInfo = dupBI.conflictSchool ? ` na escola "${dupBI.conflictSchool}"` : '';
      const whoInfo = dupBI.conflictName ? ` para "${dupBI.conflictName}"` : '';
      serverErrors.push(
        `Matrícula bloqueada: o documento de identificação ${normalizeBI(data.biOuCedula)} já está registado${whoInfo}${whereInfo}.`
      );
    }

    const combinedErrors = Array.from(new Set([...clientErrors, ...serverErrors]));

    return {
      isValid: clientValid && serverValid,
      clientValid,
      serverValid,
      errors: combinedErrors,
    };
  }

  /**
   * Valida dados de Professor/Docente simultaneamente no Frontend e no Backend/Cloud Firestore
   */
  public static async validateTeacher(data: {
    id?: string;
    applicationId?: string;
    userId?: string;
    originalBiNif?: string;
    originalName?: string;
    isEditing?: boolean;
    nomeCompleto: string;
    biNif: string;
    telefone: string;
    email?: string;
    nomeEscola?: string;
  }): Promise<DualValidationResult> {
    const clientErrors: string[] = [];

    const nameVal = validateFullName(data.nomeCompleto);
    if (!nameVal.isValid && nameVal.error) {
      clientErrors.push(nameVal.error);
    }

    const biVal = validateAngolaBI(data.biNif);
    if (!biVal.isValid && biVal.error) {
      clientErrors.push(biVal.error);
    }

    const phoneVal = validateAngolaPhone(data.telefone);
    if (!phoneVal.isValid && phoneVal.error) {
      clientErrors.push(phoneVal.error);
    }

    if (data.email) {
      const emailVal = validateEmail(data.email, false);
      if (!emailVal.isValid && emailVal.error) {
        clientErrors.push(emailVal.error);
      }
    }

    if (!data.nomeEscola || !data.nomeEscola.trim()) {
      clientErrors.push('A instituição escolar onde leciona é obrigatória.');
    }

    const clientValid = clientErrors.length === 0;
    let serverValid = true;
    const serverErrors: string[] = [];

    const expressTeacherCheck = (async () => {
      if (!isExpressApiAvailable()) return;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 650);
        const res = await fetch('/api/validate/teacher', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (checkExpressApiResponse(res)) {
          const json = await res.json();
          if (!json.isValid && json.errors) {
            serverValid = false;
            serverErrors.push(...json.errors);
          }
        } else if (res.status === 400 || res.status === 422) {
          const json = await res.json().catch(() => ({}));
          serverValid = false;
          if (json.errors && Array.isArray(json.errors)) {
            serverErrors.push(...json.errors);
          } else if (json.error) {
            serverErrors.push(json.error);
          }
        }
      } catch {
        // Fast fallback when Express is unavailable/slow
      }
    })();

    const withTeacherTimeout = <T,>(promise: Promise<T>, fallback: T, ms = 800): Promise<T> =>
      Promise.race([
        promise,
        new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
      ]);

    const [, schoolOk, dupBI] = await Promise.all([
      expressTeacherCheck,
      withTeacherTimeout(verifySchoolExistsInCloud(data.nomeEscola), true, 750),
      data.biNif
        ? withTeacherTimeout(
            checkDuplicateBIInFirestore('teachers', data.biNif, {
              id: data.id,
              applicationId: data.applicationId,
              userId: data.userId,
              originalBiNif: data.originalBiNif,
              originalName: data.originalName || data.nomeCompleto,
              email: data.email,
              isEditing: Boolean(data.isEditing || data.id),
            }),
            { isDuplicate: false },
            800
          )
        : Promise.resolve<{ isDuplicate: boolean; conflictName?: string; conflictSchool?: string }>({
            isDuplicate: false,
          }),
    ]);

    if (data.nomeEscola && !schoolOk) {
      serverValid = false;
      serverErrors.push(`A escola "${data.nomeEscola}" não está registada na rede oficial SIGRE.`);
    }
    if (dupBI.isDuplicate) {
      serverValid = false;
      const whoInfo = dupBI.conflictName ? ` (${dupBI.conflictName})` : '';
      const whereInfo = dupBI.conflictSchool ? ` na escola "${dupBI.conflictSchool}"` : '';
      serverErrors.push(
        `O BI/NIF ${normalizeBI(data.biNif)} já pertence a outro docente cadastrado${whoInfo}${whereInfo}.`
      );
    }

    const combinedErrors = Array.from(new Set([...clientErrors, ...serverErrors]));

    return {
      isValid: clientValid && serverValid,
      clientValid,
      serverValid,
      errors: combinedErrors,
    };
  }

  /**
   * Valida notas e pautas escolares (0 a 20 valores) em simultâneo com verificação de integridade
   */
  public static async validateGradeEntry(data: {
    studentId: string;
    disciplina: string;
    nota: number | string;
    trimestre: number | string;
  }): Promise<DualValidationResult> {
    const clientErrors: string[] = [];

    const gradeVal = validateGrade(data.nota);
    if (!gradeVal.isValid && gradeVal.error) {
      clientErrors.push(gradeVal.error);
    }

    const trimVal = validateTrimestre(data.trimestre);
    if (!trimVal.isValid && trimVal.error) {
      clientErrors.push(trimVal.error);
    }

    if (!data.studentId) {
      clientErrors.push('O estudante é obrigatório para atribuição de notas.');
    }

    const clientValid = clientErrors.length === 0;
    let serverValid = true;
    const serverErrors: string[] = [];

    if (isExpressApiAvailable()) {
      try {
        const res = await fetch('/api/validate/grade', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });

        if (!res.ok && res.status !== 503) {
          const json = await res.json().catch(() => ({}));
          serverValid = false;
          if (json.error) serverErrors.push(json.error);
          if (json.errors) serverErrors.push(...json.errors);
        }
      } catch (err) {
        console.warn('[DualValidation] Verificação Express indisponível para nota:', err);
      }
    } else if (data.studentId) {
      // Verify student exists directly in Supabase
      let studentExists = true;
      try {
        if (isSupabaseConfigured()) {
          studentExists = await supabaseDocExists('students', data.studentId);
        }
      } catch {
        studentExists = true; // Do not block on offline read
      }

      if (!studentExists) {
        serverValid = false;
        serverErrors.push('O estudante indicado não foi encontrado no registo oficial da rede.');
      }
    }

    return {
      isValid: clientValid && serverValid,
      clientValid,
      serverValid,
      errors: Array.from(new Set([...clientErrors, ...serverErrors])),
    };
  }
}
