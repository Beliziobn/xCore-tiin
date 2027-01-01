import {
  OFFICIAL_DME_ADMIN_EMAIL,
  inferAdminStaffRole,
  inferSchoolStaffRole,
} from './roleCargoService';
import { areSameCanonicalSchool, normalizeSchoolText } from './schoolMatcher';
import type { UserAccount } from '../types';

export type ChatActorTier = 'dme' | 'school_leadership' | 'school_staff' | 'student';

export type ChatConversationType = 'direct' | 'support' | 'broadcast';

export interface ChatActorProfile {
  id: string;
  name: string;
  email?: string;
  role?: string;
  scope?: string;
  adminRole?: string;
  adminStaffRole?: string;
  schoolRole?: string;
  cargoTitle?: string;
  roleSnapshot?: string;
  schoolId?: string;
  schoolName?: string;
  avatarUrl?: string;
  online?: boolean;
  lastSeenAt?: string;
}

export type ChatActorInput = Partial<ChatActorProfile> | Partial<UserAccount>;

export interface ChatConversationAccessContext {
  id: string;
  type: ChatConversationType;
  initiatedByDme: boolean;
  schoolId?: string | null;
  status?: 'open' | 'resolved' | 'archived';
  otherParticipant?: ChatActorProfile | null;
}

export const SUPPORT_CHANNEL_PREFIX = 'support-';
export const SUPPORT_CHANNEL_TITLE = 'Suporte Técnico SIGRE';
export const BROADCAST_CONVERSATION_ID = 'sigre_chat_broadcast_official';
export const BROADCAST_CHANNEL_TITLE = 'Comunicados Oficiais DME';
export const DME_TEACHER_REPLY_BLOCKED_NOTICE =
  'Apenas Directores e Subdirectores podem responder diretamente à Direcção Municipal. Para ajuda, utilize o Suporte Técnico.';
export const BROADCAST_READ_ONLY_NOTICE =
  'Comunicado oficial da Direcção Municipal da Educação. Para tirar dúvidas, utilize o Suporte Técnico.';

export function getSupportConversationId(userId: string): string {
  const clean = String(userId || 'guest').trim();
  return `${SUPPORT_CHANNEL_PREFIX}${clean}`;
}

export function getDirectConversationId(userA: string, userB: string): string {
  const [first, second] = [String(userA).trim(), String(userB).trim()].sort();
  return `dm-${first}--${second}`;
}

/**
 * Classifica um utilizador SIGRE num dos 4 patamares hierárquicos oficiais de comunicação:
 * - `dme`: Administração Central + Pessoal Técnico da Direcção Municipal da Educação
 * - `school_leadership`: Director Geral, Subdirector Pedagógico e Subdirector Administrativo
 * - `school_staff`: Professores, Secretário Escolar e Coordenador Pedagógico
 * - `student`: Alunos / Estudantes
 */
export function classifyChatActor(
  actor: ChatActorInput | null | undefined
): ChatActorTier {
  if (!actor) return 'student';

  const emailLow = String(actor.email || '').trim().toLowerCase();
  if (emailLow === OFFICIAL_DME_ADMIN_EMAIL.toLowerCase()) {
    return 'dme';
  }

  const roleLow = String(actor.role || '').trim().toLowerCase();
  const snapLow = String('roleSnapshot' in actor ? actor.roleSnapshot || '' : '').trim().toLowerCase();
  const scopeLow = String(actor.scope || '').trim().toLowerCase();

  if (
    roleLow === 'aluno' ||
    roleLow === 'estudante' ||
    roleLow === 'student' ||
    snapLow === 'aluno' ||
    snapLow === 'estudante' ||
    snapLow === 'student'
  ) {
    return 'student';
  }

  const dmeTokens = new Set([
    'admin',
    'dme',
    'dme_staff',
    'diretor_municipal',
    'admin_sistema',
    'chefe_reparticao',
    'inspetor_escolar',
    'tecnico_estatistica',
    'tecnico_recursos_humanos',
  ]);

  if (
    roleLow === 'admin' ||
    scopeLow === 'administracao' ||
    dmeTokens.has(snapLow) ||
    Boolean(actor.adminRole) ||
    Boolean(actor.adminStaffRole)
  ) {
    return 'dme';
  }

  if (
    snapLow === 'diretor_geral' ||
    snapLow === 'subdiretor_pedagogico' ||
    snapLow === 'subdiretor_administrativo'
  ) {
    return 'school_leadership';
  }

  if (
    snapLow === 'professor' ||
    snapLow === 'secretario_escolar' ||
    snapLow === 'coordenador_pedagogico' ||
    snapLow === 'school_staff'
  ) {
    return 'school_staff';
  }

  const resolvedSchoolRole = inferSchoolStaffRole({
    role: actor.role,
    schoolRole: actor.schoolRole,
    cargoTitle: actor.cargoTitle,
    roleTitle: 'roleSnapshot' in actor ? actor.roleSnapshot : undefined,
  });

  if (
    resolvedSchoolRole === 'diretor_geral' ||
    resolvedSchoolRole === 'subdiretor_pedagogico' ||
    resolvedSchoolRole === 'subdiretor_administrativo'
  ) {
    return 'school_leadership';
  }

  return 'school_staff';
}

/**
 * Snapshot normalizado para persistência em `chat_participants.role_snapshot`.
 */
export function resolveActorRoleSnapshot(
  actor: ChatActorInput | null | undefined
): string {
  if (!actor) return 'student';
  const tier = classifyChatActor(actor);
  if (tier === 'student') return 'aluno';
  if (tier === 'dme') {
    return inferAdminStaffRole({
      email: actor.email,
      adminRole: actor.adminRole,
      adminStaffRole: actor.adminStaffRole,
      cargoTitle: actor.cargoTitle,
    });
  }
  return inferSchoolStaffRole({
    role: actor.role,
    schoolRole: actor.schoolRole,
    cargoTitle: actor.cargoTitle,
    roleTitle: 'roleSnapshot' in actor ? actor.roleSnapshot : undefined,
  });
}

export function getActorCargoLabel(
  actor: ChatActorInput | null | undefined
): string {
  if (!actor) return 'Utilizador SIGRE';
  if (actor.cargoTitle && actor.cargoTitle.trim()) return actor.cargoTitle.trim();
  const snap = resolveActorRoleSnapshot(actor);
  const map: Record<string, string> = {
    diretor_municipal: 'Director Municipal da Educação',
    admin_sistema: 'Administrador Geral SIGRE',
    chefe_reparticao: 'Chefe de Repartição DME',
    inspetor_escolar: 'Inspector Escolar DME',
    tecnico_estatistica: 'Técnico de Estatística DME',
    tecnico_recursos_humanos: 'Técnico de RH — DME',
    diretor_geral: 'Director Geral',
    subdiretor_pedagogico: 'Subdirector Pedagógico',
    subdiretor_administrativo: 'Subdirector Administrativo',
    secretario_escolar: 'Secretário Escolar',
    coordenador_pedagogico: 'Coordenador Pedagógico',
    professor: 'Professor(a)',
    aluno: 'Estudante',
  };
  return map[snap] || 'Utilizador SIGRE';
}

export function areActorsInSameSchool(
  a: Partial<ChatActorProfile> | null | undefined,
  b: Partial<ChatActorProfile> | null | undefined
): boolean {
  if (!a || !b) return false;
  const rawIdA = String(a.schoolId || '').trim();
  const rawIdB = String(b.schoolId || '').trim();
  const rawNameA = String(a.schoolName || '').trim();
  const rawNameB = String(b.schoolName || '').trim();

  const hasA = Boolean(rawIdA || rawNameA);
  const hasB = Boolean(rawIdB || rawNameB);
  if (!hasA || !hasB) return false;

  if (rawIdA && rawIdB && rawIdA.toLowerCase() === rawIdB.toLowerCase()) {
    return true;
  }

  if (
    areSameCanonicalSchool(
      { id: rawIdA || undefined, name: rawNameA || undefined },
      { id: rawIdB || undefined, name: rawNameB || undefined }
    )
  ) {
    return true;
  }

  const normA = normalizeSchoolText(rawNameA || rawIdA);
  const normB = normalizeSchoolText(rawNameB || rawIdB);
  if (normA && normB && normA === normB) {
    return true;
  }

  // Cruzamento seguro quando um actor só tem schoolId e o outro só tem schoolName normalizado
  const normIdA = normalizeSchoolText(rawIdA);
  const normIdB = normalizeSchoolText(rawIdB);
  const normNameA = normalizeSchoolText(rawNameA);
  const normNameB = normalizeSchoolText(rawNameB);
  return Boolean(
    (normIdA && normNameB && normIdA === normNameB) ||
      (normIdB && normNameA && normIdB === normNameA)
  );
}

/**
 * Regra de visibilidade na Lista de Contactos para INICIAR uma conversa nova.
 *
 * - Blindagem de Privacidade da DME: nenhum utilizador externo à DME (nem Directores)
 *   vê Admin ou Pessoal da DME no directório de contactos para iniciar conversa.
 * - DME vê equipa DME + Directores/Subdirectores + todos os utilizadores da rede (para comunicados/mensagens directas).
 * - Directores/Subdirectores vêem todos os membros da própria escola + outros Directores/Subdirectores da rede.
 * - Professores vêem professores iguais entre si + todos os integrantes da mesma escola
 *   (Director, Subdirectores, Secretário, Coordenador), mas NUNCA Directores ou secretários/coordenadores de outras escolas nem DME.
 * - Restante equipa escolar (Secretário Escolar, Coordenador Pedagógico) vê estritamente membros da própria escola.
 * - Alunos não iniciam conversas directas pelo directório (utilizam Suporte Técnico SIGRE).
 */
export function canViewContactInDirectory(
  actor: ChatActorInput,
  target: ChatActorInput
): boolean {
  if (!actor?.id || !target?.id) return false;
  if (String(actor.id).trim() === String(target.id).trim()) return false;

  const actorTier = classifyChatActor(actor);
  const targetTier = classifyChatActor(target);

  // Blindagem de Privacidade da DME: externos nunca vêem DME no directório para iniciar conversa
  if (targetTier === 'dme' && actorTier !== 'dme') {
    return false;
  }

  if (actorTier === 'dme') {
    // Admin / Pessoal DME vê equipa interna DME, Directores/Subdirectores e qualquer utilizador da rede
    return true;
  }

  if (actorTier === 'school_leadership') {
    // Directores e Subdirectores vêem outros Directores/Subdirectores da rede OU membros da própria escola
    if (targetTier === 'school_leadership') return true;
    if (targetTier === 'school_staff') return areActorsInSameSchool(actor, target);
    return false;
  }

  if (actorTier === 'school_staff') {
    const actorSnap = resolveActorRoleSnapshot(actor);
    const targetSnap = resolveActorRoleSnapshot(target);

    // Membros da mesma escola (Direcção, Professores, Secretários, Coordenadores) vêem-se entre si
    if (
      (targetTier === 'school_leadership' || targetTier === 'school_staff') &&
      areActorsInSameSchool(actor, target)
    ) {
      return true;
    }

    // Professores podem conversar com outros professores da rede municipal;
    // Secretários Escolares e Coordenadores Pedagógicos restringem-se estritamente à própria escola.
    if (actorSnap === 'professor' && targetTier === 'school_staff' && targetSnap === 'professor') {
      return true;
    }

    return false;
  }

  // Alunos usam o Canal Oficial Suporte Técnico SIGRE
  return false;
}

/**
 * Verifica se o utilizador pode INICIAR uma conversa directa com o destinatário.
 */
export function canInitiateConversation(
  actor: ChatActorInput,
  target: ChatActorInput
): boolean {
  return canViewContactInDirectory(actor, target);
}

/**
 * Verifica se o utilizador pode enviar mensagens numa conversa já existente e devolve
 * o motivo institucional caso o envio esteja bloqueado (ex.: Professor a ler mensagem da DME).
 */
export function evaluateConversationReplyPermission(
  actor: ChatActorInput,
  conversation: ChatConversationAccessContext
): { allowed: boolean; blockedReason?: string } {
  const actorTier = classifyChatActor(actor);

  // 1. Canal Oficial "Suporte Técnico SIGRE" — 100% dos utilizadores podem enviar mensagens
  if (conversation.type === 'support') {
    return { allowed: true };
  }

  // 2. Comunicados Oficiais (Broadcast) — apenas DME escreve
  if (conversation.type === 'broadcast') {
    if (actorTier === 'dme') return { allowed: true };
    return {
      allowed: false,
      blockedReason: BROADCAST_READ_ONLY_NOTICE,
    };
  }

  // 3. Conversa Directa iniciada pelo Admin ou Pessoal da DME
  const otherTier = conversation.otherParticipant
    ? classifyChatActor(conversation.otherParticipant)
    : null;

  if (conversation.initiatedByDme || otherTier === 'dme') {
    if (actorTier === 'dme') {
      return { allowed: true };
    }
    // Blindagem DME: apenas Directores e Subdirectores podem responder à DME (e só se DME iniciou)
    if (conversation.initiatedByDme && actorTier === 'school_leadership') {
      return { allowed: true };
    }
    return {
      allowed: false,
      blockedReason: DME_TEACHER_REPLY_BLOCKED_NOTICE,
    };
  }

  // 4. Conversa Directa entre utilizadores escolares
  if (actorTier === 'dme') {
    return { allowed: true };
  }

  if (conversation.otherParticipant) {
    if (canInitiateConversation(actor, conversation.otherParticipant)) {
      return { allowed: true };
    }
    return {
      allowed: false,
      blockedReason:
        'A sua função institucional não permite enviar mensagens diretas neste canal. Utilize o Suporte Técnico SIGRE.',
    };
  }

  return { allowed: actorTier !== 'student' };
}

export function canReplyInConversation(
  actor: ChatActorInput,
  conversation: ChatConversationAccessContext
): boolean {
  return evaluateConversationReplyPermission(actor, conversation).allowed;
}

/**
 * Chamadas de voz e vídeo 1-para-1 (WebRTC):
 * Obedecem rigorosamente às mesmas permissões da hierarquia institucional.
 */
export function canInitiateCall(
  actor: ChatActorInput,
  conversation: ChatConversationAccessContext
): boolean {
  if (conversation.type !== 'direct') return false;
  if (!conversation.otherParticipant) return false;
  return canReplyInConversation(actor, conversation);
}

/**
 * Filtra a lista de contactos do directório segundo a hierarquia e agrupa-a
 * por secções úteis para o utilizador actual.
 */
export function filterVisibleDirectoryContacts(
  actor: ChatActorInput,
  allContacts: ChatActorProfile[]
): ChatActorProfile[] {
  const seen = new Set<string>();
  return allContacts.filter((contact) => {
    if (!contact?.id) return false;
    const key = String(contact.id).trim();
    if (seen.has(key)) return false;
    if (!canViewContactInDirectory(actor, contact)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Determina se uma Nota Rápida 24h de outro utilizador deve aparecer no carrossel do utilizador actual.
 * Respeita a blindagem de privacidade da DME: externos nunca vêem notas da DME.
 */
export function canViewUserQuickNote(
  actor: ChatActorInput,
  noteAuthor: ChatActorInput
): boolean {
  if (!actor?.id || !noteAuthor?.id) return false;
  if (String(actor.id).trim() === String(noteAuthor.id).trim()) return true;
  return canViewContactInDirectory(actor, noteAuthor);
}

export function getContactDirectoryGroupLabel(
  actor: ChatActorInput,
  contact: ChatActorProfile
): string {
  const actorTier = classifyChatActor(actor);
  const targetTier = classifyChatActor(contact);

  if (actorTier === 'dme') {
    if (targetTier === 'dme') return 'Equipa Interna DME';
    if (targetTier === 'school_leadership') return 'Directores & Subdirectores da Rede';
    return 'Professores & Equipa Escolar (Envio Unidireccional)';
  }

  if (areActorsInSameSchool(actor, contact)) {
    return 'Minha Escola';
  }

  if (targetTier === 'school_leadership') {
    return 'Directores & Subdirectores da Rede';
  }

  return 'Docentes da Rede Municipal';
}
