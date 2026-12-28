import type { AdminTeacher, TeacherRegistrationData, UserAccount } from '../types';

export interface TeacherMediaContext {
  users?: UserAccount[];
  currentUser?: UserAccount | null;
  detailedTeachers?: TeacherRegistrationData[];
  readLocalStorage?: (key: string) => string | null;
}

export interface ResolvedTeacherContact {
  phone?: string;
  secondaryPhone?: string;
  email?: string;
}

function defaultReadLocalStorage(key: string): string | null {
  try {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function normText(val?: unknown): string {
  return String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normBi(val?: unknown): string {
  return String(val || '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

function stripIdPrefix(val?: unknown): string {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/^(usr_|usr-|app-|prof-|reg-|dir-|adm-)/i, '');
}

function isPlaceholderEmail(email?: string): boolean {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return true;
  return (
    clean.endsWith('@ucore.edu.ao') ||
    clean === 'professor@educacao.gov.ao' ||
    clean === 'docente@educacao.gov.ao'
  );
}

/**
 * Checks whether a candidate string is a valid, displayable photo source
 * (data:image/*, https://, http://, blob:, or local asset path).
 */
export function isValidDisplayPhotoUrl(raw?: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 4) return false;
  if (trimmed === 'null' || trimmed === 'undefined' || trimmed === 'none') return false;
  return (
    /^data:image\/[a-z0-9.+-]+;base64,/i.test(trimmed) ||
    /^data:image\/svg\+xml/i.test(trimmed) ||
    /^https?:\/\//i.test(trimmed) ||
    /^blob:/i.test(trimmed) ||
    trimmed.startsWith('/')
  );
}

function firstValidPhoto(...candidates: unknown[]): string {
  for (const cand of candidates) {
    if (isValidDisplayPhotoUrl(cand)) {
      return cand.trim();
    }
  }
  return '';
}

function extractPhotoFromAttachments(docs?: Array<{ nome?: string; tipo?: string; url?: string }>): string {
  if (!Array.isArray(docs) || docs.length === 0) return '';
  for (const doc of docs) {
    if (!doc || !isValidDisplayPhotoUrl(doc.url)) continue;
    const label = `${doc.tipo || ''} ${doc.nome || ''}`.toLowerCase();
    const isImageData = /^data:image\//i.test(doc.url.trim());
    const looksLikePhoto = /(foto|photo|avatar|perfil|retrato|passe|rosto)/i.test(label);
    if (looksLikePhoto || (isImageData && !/(bi|bilhete|diploma|certificado|declaracao)/i.test(label))) {
      return doc.url.trim();
    }
  }
  return '';
}

function doesRecordMatchTeacher(
  teacher: Record<string, any>,
  candidate: {
    id?: string;
    userId?: string;
    email?: string;
    biNif?: string;
    name?: string;
    schoolName?: string;
  }
): boolean {
  const tIds = [teacher.id, teacher.userId, teacher.registrationData?.id]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);
  const tBaseIds = tIds.map(stripIdPrefix).filter((v) => v.length >= 4);

  const cIds = [candidate.id, candidate.userId]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);
  const cBaseIds = cIds.map(stripIdPrefix).filter((v) => v.length >= 4);

  if (cIds.some((id) => tIds.includes(id))) return true;
  if (cBaseIds.some((id) => tBaseIds.includes(id))) return true;

  const tBi = normBi(teacher.biNif || teacher.bi || teacher.registrationData?.biNif);
  const cBi = normBi(candidate.biNif);
  if (tBi.length >= 5 && cBi.length >= 5 && tBi !== '004928172ME041' && tBi === cBi) {
    return true;
  }

  const tEmails = [teacher.email, teacher.registrationData?.email]
    .map((e) => String(e || '').trim().toLowerCase())
    .filter((e) => e && !isPlaceholderEmail(e));
  const cEmail = String(candidate.email || '').trim().toLowerCase();
  if (cEmail && !isPlaceholderEmail(cEmail) && tEmails.includes(cEmail)) {
    return true;
  }

  const tName = normText(teacher.name || teacher.nomeCompleto || teacher.registrationData?.nomeCompleto);
  const cName = normText(candidate.name);
  if (tName.length >= 4 && cName.length >= 4 && tName === cName) {
    const tSchool = normText(teacher.schoolName || teacher.nomeEscola || teacher.registrationData?.nomeEscola);
    const cSchool = normText(candidate.schoolName);
    if (!tSchool || !cSchool || tSchool === cSchool) {
      return true;
    }
  }

  return false;
}

function findMatchingUserForTeacher(
  teacher: Record<string, any>,
  users?: UserAccount[],
  currentUser?: UserAccount | null
): UserAccount | null {
  const allUsers: UserAccount[] = [];
  if (currentUser) allUsers.push(currentUser);
  if (Array.isArray(users)) {
    for (const u of users) {
      if (u && !allUsers.some((existing) => existing.id && u.id && existing.id === u.id)) {
        allUsers.push(u);
      }
    }
  }

  for (const u of allUsers) {
    if (!u) continue;
    const fullName = `${u.firstName || ''} ${u.lastName || ''}`.trim();
    if (
      doesRecordMatchTeacher(teacher, {
        id: u.id,
        email: u.email,
        biNif: u.biNumber,
        name: fullName,
        schoolName: u.schoolName,
      })
    ) {
      return u;
    }
  }
  return null;
}

function findMatchingDetailedTeacher(
  teacher: Record<string, any>,
  detailedTeachers?: TeacherRegistrationData[]
): TeacherRegistrationData | null {
  if (!Array.isArray(detailedTeachers) || detailedTeachers.length === 0) return null;
  for (const dt of detailedTeachers) {
    if (!dt) continue;
    if (
      doesRecordMatchTeacher(teacher, {
        id: dt.id,
        email: dt.email,
        biNif: dt.biNif,
        name: dt.nomeCompleto,
        schoolName: dt.nomeEscola,
      })
    ) {
      return dt;
    }
  }
  return null;
}

/**
 * Resolves the real attached photo for a teacher across all authoritative local & synced stores
 * (teacher record, registrationData, detailed teacher store, matched user account, and per-user
 * profile avatar cache). Returns an empty string when no real photo is attached — never fake stock photos.
 */
export function resolveTeacherPhoto(
  teacher: AdminTeacher | TeacherRegistrationData | Record<string, any> | null | undefined,
  ctx: TeacherMediaContext = {}
): string {
  if (!teacher || typeof teacher !== 'object') return '';
  const t = teacher as Record<string, any>;
  const reg = (t.registrationData && typeof t.registrationData === 'object' ? t.registrationData : null) as
    | Record<string, any>
    | null;
  const readStorage = ctx.readLocalStorage || defaultReadLocalStorage;

  // 1. Direct fields on the teacher record or embedded registrationData
  const directPhoto = firstValidPhoto(
    t.avatar,
    t.avatarUrl,
    t.foto,
    t.photo,
    t.photoUrl,
    reg?.avatar,
    reg?.avatarUrl,
    reg?.foto,
    reg?.photo,
    reg?.photoUrl
  );
  if (directPhoto) return directPhoto;

  // 2. Matching detailed teacher record (ucore_registered_teachers_v2)
  const matchedDetailed = findMatchingDetailedTeacher(t, ctx.detailedTeachers);
  if (matchedDetailed) {
    const detailedPhoto = firstValidPhoto(
      (matchedDetailed as any).avatar,
      (matchedDetailed as any).avatarUrl,
      (matchedDetailed as any).foto,
      (matchedDetailed as any).photo,
      (matchedDetailed as any).photoUrl,
      extractPhotoFromAttachments(matchedDetailed.documentosAnexos)
    );
    if (detailedPhoto) return detailedPhoto;
  }

  // 3. Attached image inside registrationData.documentosAnexos
  const attachmentPhoto = extractPhotoFromAttachments(
    (reg?.documentosAnexos || t.documentosAnexos) as any
  );
  if (attachmentPhoto) return attachmentPhoto;

  // 4. Matching registered user account (or currently logged-in teacher)
  const matchedUser = findMatchingUserForTeacher(t, ctx.users, ctx.currentUser);
  if (matchedUser) {
    const userPhoto = firstValidPhoto(
      matchedUser.avatar,
      matchedUser.avatarUrl,
      matchedUser.id ? readStorage(`ucore_teacher_avatar_${matchedUser.id}`) : null
    );
    if (userPhoto) return userPhoto;
  }

  // 5. Direct per-id localStorage cache written by TeacherProfilePage
  const idCandidates = [t.userId, t.id, reg?.id]
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  for (const idCand of idCandidates) {
    const cached = firstValidPhoto(readStorage(`ucore_teacher_avatar_${idCand}`));
    if (cached) return cached;
  }

  // 6. Fallback to active teacher's localStorage avatar key ONLY when this teacher is the logged-in user
  if (ctx.currentUser && ctx.currentUser.role === 'professor') {
    const currentFullName = `${ctx.currentUser.firstName || ''} ${ctx.currentUser.lastName || ''}`.trim();
    const isCurrentUser = doesRecordMatchTeacher(t, {
      id: ctx.currentUser.id,
      email: ctx.currentUser.email,
      biNif: ctx.currentUser.biNumber,
      name: currentFullName,
      schoolName: ctx.currentUser.schoolName,
    });
    if (isCurrentUser) {
      const activeCached = firstValidPhoto(
        ctx.currentUser.avatar,
        ctx.currentUser.avatarUrl,
        ctx.currentUser.id ? readStorage(`ucore_teacher_avatar_${ctx.currentUser.id}`) : null,
        readStorage('ucore_teacher_avatar'),
        readStorage('ucore_user_avatar')
      );
      if (activeCached) return activeCached;
    }
  }

  return '';
}

/**
 * Resolves the real phone, secondary phone, and email for a teacher without fabricating fake emails.
 */
export function resolveTeacherContact(
  teacher: AdminTeacher | TeacherRegistrationData | Record<string, any> | null | undefined,
  ctx: TeacherMediaContext = {}
): ResolvedTeacherContact {
  if (!teacher || typeof teacher !== 'object') return {};
  const t = teacher as Record<string, any>;
  const reg = (t.registrationData && typeof t.registrationData === 'object' ? t.registrationData : null) as
    | Record<string, any>
    | null;
  const matchedDetailed = findMatchingDetailedTeacher(t, ctx.detailedTeachers);
  const matchedUser = findMatchingUserForTeacher(t, ctx.users, ctx.currentUser);

  const pickPhone = (...vals: unknown[]): string | undefined => {
    for (const v of vals) {
      const clean = String(v || '').trim();
      if (clean && clean.replace(/\D+/g, '').length >= 7) {
        return clean;
      }
    }
    return undefined;
  };

  const phone = pickPhone(
    t.phone,
    t.telefone,
    t.telefonePrincipal,
    reg?.telefone,
    reg?.telefonePrincipal,
    matchedDetailed?.telefone,
    matchedUser?.phone
  );

  const secondaryCandidates = [
    t.secondaryPhone,
    t.telefoneAlternativo,
    t.whatsapp,
    reg?.telefoneAlternativo,
    reg?.whatsapp,
    (matchedDetailed as any)?.telefoneAlternativo,
    matchedUser?.phone,
  ];
  const primaryDigits = (phone || '').replace(/\D+/g, '');
  let secondaryPhone: string | undefined;
  for (const cand of secondaryCandidates) {
    const clean = String(cand || '').trim();
    const digits = clean.replace(/\D+/g, '');
    if (digits.length >= 7 && digits !== primaryDigits) {
      secondaryPhone = clean;
      break;
    }
  }

  const emailCandidates = [
    t.email,
    reg?.email,
    (reg as any)?.emailPessoal,
    (reg as any)?.emailInstitucional,
    matchedDetailed?.email,
    matchedUser?.email,
  ];
  let email: string | undefined;
  for (const cand of emailCandidates) {
    const clean = String(cand || '').trim();
    if (clean && clean.includes('@') && !isPlaceholderEmail(clean)) {
      email = clean;
      break;
    }
  }

  return { phone, secondaryPhone, email };
}
