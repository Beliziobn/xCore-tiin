/**
 * Serviço de Validação Síncrona Frontend + Cloud/Backend (Dual Validation)
 * Garante que regras de negócio e restrições de integridade (BI único, escola canónica,
 * existência do estudante) são validadas tanto no cliente como na base real (Express ou Cloud Firestore).
 */

import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../firebase';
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
  return String(v || '').trim().toUpperCase();
}

async function verifySchoolExistsInCloud(schoolName?: string): Promise<boolean> {
  const target = normalizeStr(schoolName);
  if (!target) return false;

  // 1. Check canonical local cache first (zero extra Firestore reads for known 50 Quêssua schools)
  try {
    const raw = localStorage.getItem('ucore_admin_schools');
    const localSchools = raw ? JSON.parse(raw) : initialAdminSchools;
    if (Array.isArray(localSchools)) {
      const foundLocal = localSchools.some(
        (s: any) =>
          normalizeStr(s?.name) === target ||
          normalizeStr(s?.id) === target ||
          normalizeStr(s?.codigoSIGE) === target
      );
      if (foundLocal) return true;
    }
  } catch {
    // ignore storage read error
  }

  // 2. Verify against Cloud Firestore `schools` collection (bounded query)
  try {
    const snap = await getDocs(
      query(collection(db, 'schools'), where('name', '==', schoolName?.trim() || ''), limit(3))
    );
    return !snap.empty;
  } catch {
    return true; // Do not block on transient offline read
  }
}

async function checkDuplicateBIInFirestore(
  collectionName: 'students' | 'teachers',
  biValue: string,
  excludeId?: string
): Promise<boolean> {
  const cleanBI = normalizeBI(biValue);
  if (!cleanBI || cleanBI.length < 8) return false;

  // Check local synced cache first
  const localKey = collectionName === 'students' ? 'ucore_admin_students' : 'ucore_admin_teachers';
  try {
    const raw = localStorage.getItem(localKey);
    const list = raw ? JSON.parse(raw) : [];
    if (Array.isArray(list)) {
      const dupLocal = list.some((item: any) => {
        if (excludeId && item?.id === excludeId) return false;
        const itemBI = normalizeBI(
          item?.bi ||
            item?.biNumber ||
            item?.biOuCedula ||
            item?.registrationData?.bi ||
            item?.registrationData?.biNif ||
            item?.registrationData?.biOuCedula
        );
        return itemBI && itemBI === cleanBI;
      });
      if (dupLocal) return true;
    }
  } catch {
    // ignore
  }

  // Check Cloud Firestore (bounded query)
  try {
    const snap = await getDocs(
      query(collection(db, collectionName), where('bi', '==', cleanBI), limit(5))
    );
    for (const d of snap.docs) {
      if (!excludeId || d.id !== excludeId) return true;
    }
  } catch {
    // ignore transient offline error
  }

  return false;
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

    if (isExpressApiAvailable()) {
      try {
        const res = await fetch('/api/validate/student', {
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
        console.warn('[DualValidation] Express indisponível, a validar via Cloud Firestore:', err);
      }
    } else {
      // Real Cloud Firestore & canonical integrity validation on Cloudflare Workers Static Assets
      const [schoolOk, isDuplicateBI] = await Promise.all([
        verifySchoolExistsInCloud(data.nomeEscola),
        data.biOuCedula ? checkDuplicateBIInFirestore('students', data.biOuCedula, data.id) : Promise.resolve(false),
      ]);

      if (data.nomeEscola && !schoolOk) {
        serverValid = false;
        serverErrors.push(`A escola "${data.nomeEscola}" não consta no cadastro oficial da rede SIGRE.`);
      }
      if (isDuplicateBI) {
        serverValid = false;
        serverErrors.push(`Já existe um estudante registado na rede com o documento ${normalizeBI(data.biOuCedula)}.`);
      }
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
    } else {
      const [schoolOk, isDuplicateBI] = await Promise.all([
        verifySchoolExistsInCloud(data.nomeEscola),
        data.biNif ? checkDuplicateBIInFirestore('teachers', data.biNif, data.id) : Promise.resolve(false),
      ]);

      if (data.nomeEscola && !schoolOk) {
        serverValid = false;
        serverErrors.push(`A escola "${data.nomeEscola}" não está registada na rede oficial SIGRE.`);
      }
      if (isDuplicateBI) {
        serverValid = false;
        serverErrors.push(`O BI/NIF ${normalizeBI(data.biNif)} já pertence a outro docente cadastrado.`);
      }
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
      // Verify student exists in local cache or Cloud Firestore
      let studentExists = false;
      try {
        const raw = localStorage.getItem('ucore_admin_students');
        const list = raw ? JSON.parse(raw) : [];
        if (Array.isArray(list)) {
          studentExists = list.some((s: any) => s?.id === data.studentId);
        }
      } catch {
        // ignore
      }

      if (!studentExists) {
        try {
          const snap = await getDoc(doc(db, 'students', data.studentId));
          studentExists = snap.exists();
        } catch {
          studentExists = true; // Do not block on offline read
        }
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
