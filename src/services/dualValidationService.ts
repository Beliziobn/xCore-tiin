/**
 * Serviço de Validação Síncrona Frontend + Cloud/Backend (Dual Validation)
 * Garante que regras de negócio e restrições de integridade (BI único, escola canónica,
 * existência do estudante) são validadas tanto no cliente como na base real (Express ou Cloud Firestore).
 */

import { isSupabaseConfigured } from '../supabase';
import { supabaseDocExists, supabaseFetchCollectionPaginated } from '../utils/supabaseSync';
import { isExpressApiAvailable, checkExpressApiResponse } from '../utils/apiAvailability';
import { initialAdminSchools } from '../data/adminData';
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

  // Fast path: check canonical municipal catalog synchronously (0ms)
  const matchesCanonical = initialAdminSchools.some(
    (s: any) =>
      normalizeStr(s?.name) === target ||
      normalizeStr(s?.id) === target ||
      normalizeStr(s?.codigoSIGE) === target
  );
  if (matchesCanonical) return true;

  // Verify against Supabase (`schools`) only for custom/dynamic schools
  try {
    if (isSupabaseConfigured()) {
      const list = await supabaseFetchCollectionPaginated<any>('schools', {
        maxItems: 5,
        filters: [{ field: 'name', value: schoolName?.trim() || '' }],
      });
      if (list.length > 0) return true;
      const byId = await supabaseDocExists('schools', schoolName?.trim() || '');
      return Boolean(byId);
    }
    return false;
  } catch {
    return true; // Do not block on transient offline read
  }
}

async function checkDuplicateBIInFirestore(
  collectionName: 'students' | 'teachers',
  biValue: string,
  excludeId?: string
): Promise<{ isDuplicate: boolean; conflictName?: string; conflictSchool?: string }> {
  const cleanBI = normalizeBI(biValue);
  if (!cleanBI || cleanBI.length < 4) return { isDuplicate: false };

  // Check Supabase directly (single source of truth, no stale localStorage checks)
  try {
    const rawTrimmed = String(biValue || '').trim().toUpperCase();
    const fieldCandidates =
      collectionName === 'students'
        ? Array.from(new Set(['numeroDocumento', 'bi'])).flatMap((field) =>
            rawTrimmed && rawTrimmed !== cleanBI
              ? [
                  { field, value: rawTrimmed },
                  { field, value: cleanBI },
                ]
              : [{ field, value: cleanBI }]
          )
        : Array.from(new Set(['biNif', 'bi'])).flatMap((field) =>
            rawTrimmed && rawTrimmed !== cleanBI
              ? [
                  { field, value: rawTrimmed },
                  { field, value: cleanBI },
                ]
              : [{ field, value: cleanBI }]
          );

    if (isSupabaseConfigured()) {
      const results = await Promise.all(
        fieldCandidates.map(({ field, value }) =>
          supabaseFetchCollectionPaginated<any>(collectionName, {
            maxItems: 5,
            filters: [{ field, value }],
          }).catch(() => [])
        )
      );
      for (const rows of results) {
        for (const data of rows) {
          if (excludeId && data?.id === excludeId) continue;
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

    if (data.tipoDocumento === 'BI' || (!data.tipoDocumento && data.biOuCedula)) {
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

    const shouldCheckDoc = data.tipoDocumento !== 'sem Documento' && Boolean(normalizeBI(data.biOuCedula));

    const expressCheck = (async () => {
      if (!isExpressApiAvailable()) return;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 1600);
        const res = await fetch('/api/validate/student', {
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
      } catch (err) {
        console.warn('[DualValidation] Express indisponível/lento, a prosseguir com validação rápida:', err);
      }
    })();

    const withTimeout = <T,>(promise: Promise<T>, fallback: T, ms = 1800): Promise<T> =>
      Promise.race([
        promise,
        new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
      ]);

    const [, schoolOk, dupBI] = await Promise.all([
      expressCheck,
      withTimeout(verifySchoolExistsInCloud(data.nomeEscola), true),
      shouldCheckDoc
        ? withTimeout(
            checkDuplicateBIInFirestore('students', data.biOuCedula, data.id),
            { isDuplicate: false }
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

    if (isExpressApiAvailable()) {
      try {
        const res = await fetch('/api/validate/teacher', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });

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
      } catch (err) {
        console.warn('[DualValidation] Express indisponível para professor, a validar via Cloud Firestore:', err);
      }
    }

    const [schoolOk, dupBI] = await Promise.all([
      verifySchoolExistsInCloud(data.nomeEscola),
      data.biNif
        ? checkDuplicateBIInFirestore('teachers', data.biNif, data.id)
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
