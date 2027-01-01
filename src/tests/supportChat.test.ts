import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DME_TEACHER_REPLY_BLOCKED_NOTICE,
  canInitiateCall,
  canInitiateConversation,
  canViewContactInDirectory,
  canViewUserQuickNote,
  classifyChatActor,
  evaluateConversationReplyPermission,
  filterVisibleDirectoryContacts,
  getSupportConversationId,
  type ChatActorProfile,
} from '../utils/chatHierarchy';
import { getSupportChannelId, slugifySchoolChannelId } from '../utils/realtimeChat';
import {
  _resetChatOutboxRuntimeForTests,
  deleteOwnChatMessage,
  drainChatOutbox,
  getCachedMessagesForConversation,
  getChatOutboxItems,
  restoreDeletedChatMessage,
  sendInstitutionalMessage,
  uploadChatMedia,
  type ChatConversationRecord,
} from '../services/institutionalChatService';

const dmeAdmin: ChatActorProfile = {
  id: 'usr-dme-admin',
  name: 'Director Municipal Quêssua',
  email: 'dmedoquessua@gmail.com',
  role: 'admin',
  scope: 'administracao',
  adminRole: 'diretor_municipal',
};

const dmeInspector: ChatActorProfile = {
  id: 'usr-dme-insp',
  name: 'Inspector DME',
  role: 'admin',
  scope: 'administracao',
  adminRole: 'inspetor_escolar',
};

const directorSchoolA: ChatActorProfile = {
  id: 'usr-dir-a',
  name: 'Director Escola A',
  role: 'diretor',
  scope: 'escola',
  schoolRole: 'diretor_geral',
  schoolId: 'sch-a',
  schoolName: 'Escola Primária n.º 209 - São Paulo',
};

const subdirectorSchoolA: ChatActorProfile = {
  id: 'usr-subdir-a',
  name: 'Subdirector Pedagógico Escola A',
  role: 'diretor',
  scope: 'escola',
  schoolRole: 'subdiretor_pedagogico',
  schoolId: 'sch-a',
  schoolName: 'Escola Primária n.º 209 - São Paulo',
};

const directorSchoolB: ChatActorProfile = {
  id: 'usr-dir-b',
  name: 'Director Escola B',
  role: 'diretor',
  scope: 'escola',
  schoolRole: 'diretor_geral',
  schoolId: 'sch-b',
  schoolName: 'Complexo Escolar n.º 291 MJE – Quissol',
};

const teacherSchoolA: ChatActorProfile = {
  id: 'usr-prof-a',
  name: 'Professor Escola A',
  role: 'professor',
  scope: 'escola',
  schoolRole: 'professor',
  schoolId: 'sch-a',
  schoolName: 'Escola Primária n.º 209 - São Paulo',
};

const teacherSchoolB: ChatActorProfile = {
  id: 'usr-prof-b',
  name: 'Professor Escola B',
  role: 'professor',
  scope: 'escola',
  schoolRole: 'professor',
  schoolId: 'sch-b',
  schoolName: 'Complexo Escolar n.º 291 MJE – Quissol',
};

const secretarySchoolA: ChatActorProfile = {
  id: 'usr-sec-a',
  name: 'Secretário Escola A',
  role: 'diretor',
  scope: 'escola',
  schoolRole: 'secretario_escolar',
  schoolId: 'sch-a',
  schoolName: 'Escola Primária n.º 209 - São Paulo',
};

const studentUser: ChatActorProfile = {
  id: 'usr-student-1',
  name: 'Aluno SIGRE',
  role: 'aluno',
  schoolId: 'sch-a',
};

describe('Bate-Papo Institucional SIGRE — Hierarquia, Blindagem DME e Infraestrutura', () => {
  test('classifies SIGRE actors into the 4 official institutional communication tiers', () => {
    assert.equal(classifyChatActor(dmeAdmin), 'dme');
    assert.equal(classifyChatActor(dmeInspector), 'dme');
    assert.equal(classifyChatActor(directorSchoolA), 'school_leadership');
    assert.equal(classifyChatActor(subdirectorSchoolA), 'school_leadership');
    assert.equal(classifyChatActor(teacherSchoolA), 'school_staff');
    assert.equal(classifyChatActor(secretarySchoolA), 'school_staff');
    assert.equal(classifyChatActor(studentUser), 'student');
  });

  test('Rule 1: Canal Oficial Suporte Técnico SIGRE is open to 100% of users', () => {
    for (const actor of [dmeAdmin, directorSchoolA, subdirectorSchoolA, teacherSchoolA, secretarySchoolA, studentUser]) {
      const perm = evaluateConversationReplyPermission(actor, {
        id: getSupportConversationId(actor.id),
        type: 'support',
        initiatedByDme: false,
      });
      assert.equal(perm.allowed, true, `Expected support channel allowed for ${actor.id}`);
    }
  });

  test('Rule 2: DME Privacy Shield hides Admin/DME from external directory and restricts replies strictly to Directors/Subdirectors', () => {
    const allContacts = [
      dmeAdmin,
      dmeInspector,
      directorSchoolA,
      subdirectorSchoolA,
      directorSchoolB,
      teacherSchoolA,
      teacherSchoolB,
      secretarySchoolA,
    ];

    // DME vê equipa DME, directores e qualquer utilizador da rede
    assert.equal(canViewContactInDirectory(dmeAdmin, dmeInspector), true);
    assert.equal(canViewContactInDirectory(dmeAdmin, directorSchoolA), true);
    assert.equal(canViewContactInDirectory(dmeAdmin, teacherSchoolA), true);

    // Blindagem: NENHUM utilizador externo (nem Directores) vê Admin/DME no directório ou notas
    for (const external of [directorSchoolA, subdirectorSchoolA, teacherSchoolA, secretarySchoolA, studentUser]) {
      assert.equal(canViewContactInDirectory(external, dmeAdmin), false);
      assert.equal(canViewContactInDirectory(external, dmeInspector), false);
      assert.equal(canViewUserQuickNote(external, dmeAdmin), false);
    }

    // Conversa iniciada pela DME: Director e Subdirector PODEM responder; Professor/Secretário/Aluno NÃO podem
    const dmeInitiatedCtx = {
      id: 'dm-dme-external',
      type: 'direct' as const,
      initiatedByDme: true,
      otherParticipant: dmeAdmin,
    };

    assert.equal(evaluateConversationReplyPermission(directorSchoolA, dmeInitiatedCtx).allowed, true);
    assert.equal(evaluateConversationReplyPermission(subdirectorSchoolA, dmeInitiatedCtx).allowed, true);
    assert.equal(canInitiateCall(directorSchoolA, dmeInitiatedCtx), true);

    const teacherPerm = evaluateConversationReplyPermission(teacherSchoolA, dmeInitiatedCtx);
    assert.equal(teacherPerm.allowed, false);
    assert.equal(teacherPerm.blockedReason, DME_TEACHER_REPLY_BLOCKED_NOTICE);
    assert.equal(canInitiateCall(teacherSchoolA, dmeInitiatedCtx), false);

    const filteredForDirector = filterVisibleDirectoryContacts(directorSchoolA, allContacts);
    assert.equal(filteredForDirector.some((c) => c.id === dmeAdmin.id), false);
    assert.equal(filteredForDirector.some((c) => c.id === directorSchoolB.id), true);
    assert.equal(filteredForDirector.some((c) => c.id === teacherSchoolA.id), true);
    assert.equal(filteredForDirector.some((c) => c.id === teacherSchoolB.id), false);
  });

  test('Rule 3 & 4: Teachers chat with peer teachers & same-school leadership, never with Directors of other schools', () => {
    // Mesmo estabelecimento: professor <-> director/subdirector/secretário
    assert.equal(canInitiateConversation(teacherSchoolA, directorSchoolA), true);
    assert.equal(canInitiateConversation(teacherSchoolA, subdirectorSchoolA), true);
    assert.equal(canInitiateConversation(teacherSchoolA, secretarySchoolA), true);
    // Professores iguais entre si (mesmo de escolas diferentes)
    assert.equal(canInitiateConversation(teacherSchoolA, teacherSchoolB), true);
    // Proibição estrita: professor NÃO inicia conversa com Director de OUTRA escola nem DME
    assert.equal(canInitiateConversation(teacherSchoolA, directorSchoolB), false);
    assert.equal(canInitiateConversation(teacherSchoolA, dmeAdmin), false);
  });

  test('SQL migration defines all 4 institutional chat tables, RLS hierarchy function, chat-media bucket, and Realtime publication', () => {
    const sqlSrc = fs.readFileSync(
      path.resolve('supabase/migrations/20261230_institutional_chat.sql'),
      'utf8'
    );
    assert.match(sqlSrc, /CREATE TABLE IF NOT EXISTS public\.chat_conversations/);
    assert.match(sqlSrc, /CREATE TABLE IF NOT EXISTS public\.chat_participants/);
    assert.match(sqlSrc, /CREATE TABLE IF NOT EXISTS public\.chat_messages/);
    assert.match(sqlSrc, /CREATE TABLE IF NOT EXISTS public\.chat_notes/);
    assert.match(sqlSrc, /sigre_chat_can_send_message/);
    assert.match(sqlSrc, /'chat-media'/);
    assert.match(sqlSrc, /ALTER PUBLICATION supabase_realtime ADD TABLE/);
  });

  test('Obsolete SupportChatModal is removed and ChatHub is wired cleanly across App.tsx and routePrefetch.ts', () => {
    assert.equal(
      fs.existsSync(path.resolve('src/components/chat/SupportChatModal.tsx')),
      false
    );
    assert.equal(fs.existsSync(path.resolve('src/components/chat/ChatHub.tsx')), true);

    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    assert.doesNotMatch(appSrc, /SupportChatModal/);
    assert.match(appSrc, /loadChatHub/);
    assert.match(appSrc, /<ChatHub/);

    const prefetchSrc = fs.readFileSync(path.resolve('src/utils/routePrefetch.ts'), 'utf8');
    assert.match(prefetchSrc, /loadChatHub/);
    assert.doesNotMatch(prefetchSrc, /SupportChatModal/);
  });

  test('Legacy realtimeChat helper IDs remain deterministic for compatibility', () => {
    assert.equal(getSupportChannelId('usr_12345'), 'support-usr_12345');
    assert.equal(
      slugifySchoolChannelId('Complexo Escolar N.º 789 - Maria Raimundo dos Santos'),
      'school-complexo-escolar-n-789-maria-raimundo-dos-santos'
    );
  });

  test('Stage 1: Secretários e Coordenadores ficam restritos à própria escola e schoolId/schoolName normalizados fazem match', () => {
    const secretarySchoolB: ChatActorProfile = {
      id: 'usr-sec-b',
      name: 'Secretário Escola B',
      role: 'diretor',
      scope: 'escola',
      schoolRole: 'secretario_escolar',
      schoolId: 'sch-b',
      schoolName: 'Complexo Escolar n.º 291 MJE – Quissol',
    };
    const coordSchoolA: ChatActorProfile = {
      id: 'usr-coord-a',
      name: 'Coordenador Escola A',
      role: 'professor',
      scope: 'escola',
      schoolRole: 'coordenador_pedagogico',
      schoolId: '  SCH-A  ',
    };

    // Secretário da Escola A vê colegas e direcção da Escola A, mas NÃO vê ninguém da Escola B
    assert.equal(canViewContactInDirectory(secretarySchoolA, directorSchoolA), true);
    assert.equal(canViewContactInDirectory(secretarySchoolA, teacherSchoolA), true);
    assert.equal(canViewContactInDirectory(secretarySchoolA, coordSchoolA), true);
    assert.equal(canViewContactInDirectory(secretarySchoolA, teacherSchoolB), false);
    assert.equal(canViewContactInDirectory(secretarySchoolA, secretarySchoolB), false);
    assert.equal(canViewContactInDirectory(secretarySchoolA, directorSchoolB), false);

    // Professor da Escola A vê colegas da mesma escola e outros professores da rede,
    // mas NÃO vê secretário de outra escola
    assert.equal(canViewContactInDirectory(teacherSchoolA, secretarySchoolA), true);
    assert.equal(canViewContactInDirectory(teacherSchoolA, teacherSchoolB), true);
    assert.equal(canViewContactInDirectory(teacherSchoolA, secretarySchoolB), false);
  });

  test('Stage 1: Infraestrutura usa directório Supabase + IDB, sem Base64 no localStorage, backoff retry, Realtime global e viewport mobile/tablet/3-ambientes', () => {
    const svcSrc = fs.readFileSync(
      path.resolve('src/services/institutionalChatService.ts'),
      'utf8'
    );
    assert.match(svcSrc, /fetchInstitutionalDirectory/);
    assert.match(svcSrc, /from\('schools'\)/);
    assert.match(svcSrc, /from\('users'\)/);
    assert.match(svcSrc, /from\('directors'\)/);
    assert.match(svcSrc, /from\('teachers'\)/);
    assert.doesNotMatch(svcSrc, /fileToDataUrl/);
    assert.doesNotMatch(svcSrc, /let remoteTablesMissing/);
    assert.match(svcSrc, /REMOTE_BACKOFF_SCHEDULE_MS/);

    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    assert.match(appSrc, /subscribeInstitutionalChatRealtime/);
    assert.match(appSrc, /GlobalCallOverlayModal/);

    const hubSrc = fs.readFileSync(path.resolve('src/components/chat/ChatHub.tsx'), 'utf8');
    assert.match(hubSrc, /visualViewport/);
    assert.match(hubSrc, /100dvh/);
    assert.match(hubSrc, /w-\[280px\] lg:w-\[340px\]/);

    const roomSrc = fs.readFileSync(path.resolve('src/components/chat/ChatRoomView.tsx'), 'utf8');
    assert.match(roomSrc, /min-\[1180px\]:static/);
    assert.match(roomSrc, /#E05A4F/i);

    const listSrc = fs.readFileSync(
      path.resolve('src/components/chat/ChatConversationList.tsx'),
      'utf8'
    );
    assert.doesNotMatch(listSrc, /isNativeApp \? 'bg-white' : 'bg-white'/);
    assert.match(listSrc, /#E05A4F/i);
  });

  test('Stage 2: Gaveta esquerda ≡, Dock Flutuante em Pílula de 3 Abas, Carrossel de Notas 24h e Ecrãs Eu / Código QR', () => {
    assert.equal(
      fs.existsSync(path.resolve('src/components/chat/ChatNavigationDrawer.tsx')),
      true
    );

    const drawerSrc = fs.readFileSync(
      path.resolve('src/components/chat/ChatNavigationDrawer.tsx'),
      'utf8'
    );
    assert.match(drawerSrc, /Definições/);
    assert.match(drawerSrc, /Código QR/);
    assert.match(drawerSrc, /Comunidades \/ Escolas/);
    assert.match(drawerSrc, /Pedidos de mensagem/);
    assert.match(drawerSrc, /Arquivo/);
    assert.match(drawerSrc, /Colegas e Contactos/);
    assert.match(drawerSrc, /Suporte Técnico SIGRE/);
    assert.match(drawerSrc, /Escape/);

    const listSrc = fs.readFileSync(
      path.resolve('src/components/chat/ChatConversationList.tsx'),
      'utf8'
    );
    assert.match(listSrc, /Publicar uma nota\.\.\./);
    assert.match(listSrc, /edit_square/);
    assert.match(listSrc, /rounded-full bg-white\/95/);
    assert.match(listSrc, /border-\[#E8E8ED\]/);
    assert.match(listSrc, /Registo de Chamadas/);
    assert.match(listSrc, /Notificações/);

    const qrSrc = fs.readFileSync(
      path.resolve('src/components/chat/ChatQrProfileSheet.tsx'),
      'utf8'
    );
    assert.match(qrSrc, /BrandFlameIcon/);
    assert.match(qrSrc, /Repor código QR/);
    assert.match(qrSrc, /Partilhar/);
    assert.match(qrSrc, /A tua conta/);
    assert.match(qrSrc, /Estado online/);
    assert.match(qrSrc, /h-\[88px\] w-\[88px\]/);

    const hubSrc = fs.readFileSync(path.resolve('src/components/chat/ChatHub.tsx'), 'utf8');
    assert.match(hubSrc, /<ChatNavigationDrawer/);
    assert.match(hubSrc, /profileSheetView/);
    assert.match(hubSrc, /collectRecentCallLogs/);
  });

  test('Stage 3: Balões Messenger 20px/4px, banner offline, citação externa, toque longo/swipe, barra 4-ícones + gaveta rica, onda Web Audio e WebRTC Altifalante/Câmara', () => {
    const roomSrc = fs.readFileSync(
      path.resolve('src/components/chat/ChatRoomView.tsx'),
      'utf8'
    );
    assert.match(roomSrc, /Sem ligação à Internet/);
    assert.match(roomSrc, /formatTimelineDivider/);
    assert.match(roomSrc, /rounded-l-\[20px\]/);
    assert.match(roomSrc, /rounded-tr-\[4px\]/);
    assert.match(roomSrc, /text-\[#1E2024\]/);
    assert.match(roomSrc, /Respondeste a/);
    assert.match(roomSrc, /respondeu a/);
    assert.match(roomSrc, /Math\.abs\(deltaX\) > Math\.abs\(deltaY\) \* 1\.6 && Math\.abs\(deltaX\) > 52/);
    assert.match(roomSrc, /text-\[16px\]/);
    assert.match(roomSrc, /placeholder=.*Mensagem/s);
    assert.match(roomSrc, /Localização/);
    assert.match(roomSrc, /Ficheiros/);
    assert.match(roomSrc, /Pautas \/ Notas/);
    assert.match(roomSrc, /Guardado/);
    assert.match(roomSrc, /Padrão Comprimido/);
    assert.match(roomSrc, /HD \(Alta Definição\)/);
    assert.match(roomSrc, /EMOJI_CATEGORIES/);
    assert.match(roomSrc, /thumb_up/);

    const voiceSrc = fs.readFileSync(
      path.resolve('src/components/chat/VoiceRecorderPlayer.tsx'),
      'utf8'
    );
    assert.match(voiceSrc, /createAnalyser/);
    assert.match(voiceSrc, /getByteFrequencyData/);
    assert.match(voiceSrc, /requestAnimationFrame/);

    const callSrc = fs.readFileSync(
      path.resolve('src/components/chat/CallOverlayModal.tsx'),
      'utf8'
    );
    assert.match(callSrc, /handleToggleSpeaker/);
    assert.match(callSrc, /setSinkId/);
    assert.match(callSrc, /handleSwitchCamera/);
    assert.match(callSrc, /flip_camera_ios/);
    assert.match(callSrc, /replaceTrack/);
    assert.match(callSrc, /facingMode/);
  });

  test('Passo 1 (Saneamento Visual): 100% SigreIcon, zero slate/hexes legados/sombras pesadas e SaveFeedback acima do Chat', () => {
    const chatFiles = [
      'ChatHub.tsx',
      'ChatConversationList.tsx',
      'ChatRoomView.tsx',
      'VoiceRecorderPlayer.tsx',
      'CallOverlayModal.tsx',
      'ChatQrProfileSheet.tsx',
      'ChatNavigationDrawer.tsx',
    ];

    for (const file of chatFiles) {
      const src = fs.readFileSync(path.resolve('src/components/chat', file), 'utf8');
      assert.doesNotMatch(src, /lucide-react/, `${file} must not import lucide-react`);
      assert.doesNotMatch(src, /\bslate-/, `${file} must not use Tailwind slate-* classes`);
      assert.doesNotMatch(src, /#(1F1F1F|232529|E1E3E8|FAFAFC)/i, `${file} must not use legacy hex tokens`);
      assert.doesNotMatch(src, /\bshadow-(2xl|xl|lg|md|sm|xs|2xs)\b/, `${file} must use official soft shadow tokens`);
    }

    const feedbackSrc = fs.readFileSync(
      path.resolve('src/components/ui/SaveFeedbackProvider.tsx'),
      'utf8'
    );
    assert.match(feedbackSrc, /z-\[10100\]/);
    assert.match(feedbackSrc, /z-\[10150\]/);
  });

  test('Passo 2: Fila offline sigre_chat_outbox preserva Blob de áudio/imagem e drena automaticamente ao regressar online', async () => {
    _resetChatOutboxRuntimeForTests();
    const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const setOnlineState = (online: boolean) => {
      Object.defineProperty(globalThis, 'navigator', {
        value: { onLine: online },
        configurable: true,
        writable: true,
      });
    };

    try {
      setOnlineState(false);

      const convId = 'conv-offline-test-1';
      const conv: ChatConversationRecord = {
        id: convId,
        type: 'direct',
        schoolId: 'sch-a',
        initiatedByDme: false,
        title: 'Director Escola A',
        status: 'open',
        lastMessageAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        participants: [],
        unreadCount: 0,
        otherParticipant: directorSchoolA,
      };

      const audioBlob = new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'audio/webm' });
      const uploadRes = await uploadChatMedia({
        file: audioBlob,
        kind: 'audio',
        conversationId: convId,
        senderId: teacherSchoolA.id,
        durationSec: 4,
      });

      assert.equal(uploadRes.pending, true);
      assert.ok(uploadRes.pendingBlob instanceof Blob);
      assert.equal(uploadRes.pendingBlob?.size, 5);

      const sent = await sendInstitutionalMessage({
        actor: teacherSchoolA,
        conversation: conv,
        contentType: 'audio',
        body: 'Mensagem de voz',
        mediaUrl: uploadRes.mediaUrl,
        mediaMeta: uploadRes.mediaMeta,
        pendingBlob: uploadRes.pendingBlob,
        mediaPending: uploadRes.pending,
      });

      assert.equal(sent.pending, true);

      const queuedBeforeDrain = await getChatOutboxItems();
      const matchingQueued = queuedBeforeDrain.find((item) => item.msgId === sent.id);
      assert.ok(matchingQueued, 'Message must be queued inside sigre_chat_outbox');
      assert.ok(matchingQueued?.attachment?.blob instanceof Blob, 'Original Blob must stay preserved in outbox');
      assert.equal(matchingQueued?.attachment?.blob.size, 5);

      // Enquanto ainda offline, drenagem não descarta itens
      const offlineDrain = await drainChatOutbox({
        onDrainItem: async () => ({ ok: true, mediaUrl: 'https://cdn.sigre.local/should-not-run.webm' }),
      });
      assert.equal(offlineDrain.sentCount, 0);
      assert.equal(offlineDrain.remainingCount, 1);

      // Regressa a rede -> drenagem automática remove da outbox e actualiza pending: false
      setOnlineState(true);
      const onlineDrain = await drainChatOutbox({
        onDrainItem: async (item) => {
          assert.ok(item.attachment?.blob instanceof Blob);
          return { ok: true, mediaUrl: 'https://cdn.sigre.local/chat-media/audio-final.webm' };
        },
      });
      assert.equal(onlineDrain.sentCount, 1);
      assert.equal(onlineDrain.remainingCount, 0);

      const queuedAfterDrain = await getChatOutboxItems();
      assert.equal(queuedAfterDrain.length, 0);

      const cached = getCachedMessagesForConversation(convId);
      const confirmed = cached.find((m) => m.id === sent.id);
      assert.ok(confirmed);
      assert.equal(confirmed?.pending, false);
      assert.equal(confirmed?.mediaUrl, 'https://cdn.sigre.local/chat-media/audio-final.webm');
    } finally {
      _resetChatOutboxRuntimeForTests();
      if (prevNavigator) {
        Object.defineProperty(globalThis, 'navigator', prevNavigator);
      } else {
        delete (globalThis as Record<string, unknown>).navigator;
      }
    }
  });

  test('Passo 2: Eliminar e restaurar mensagem própria remove da outbox/cache e permite Desfazer', async () => {
    _resetChatOutboxRuntimeForTests();
    const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: false },
      configurable: true,
      writable: true,
    });

    try {
      const convId = 'conv-undo-msg-1';
      const conv: ChatConversationRecord = {
        id: convId,
        type: 'direct',
        schoolId: 'sch-a',
        initiatedByDme: false,
        title: 'Director Escola A',
        status: 'open',
        lastMessageAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        participants: [],
        unreadCount: 0,
        otherParticipant: directorSchoolA,
      };

      const msg = await sendInstitutionalMessage({
        actor: teacherSchoolA,
        conversation: conv,
        contentType: 'audio',
        body: 'Mensagem de voz para desfazer',
        pendingBlob: new Blob([new Uint8Array([9, 8, 7])], { type: 'audio/webm' }),
        mediaPending: true,
      });
      assert.equal(getCachedMessagesForConversation(convId).length, 1);

      await deleteOwnChatMessage({
        conversationId: convId,
        messageId: msg.id,
        actorId: teacherSchoolA.id,
        deferRemoteMs: 8000,
      });
      assert.equal(getCachedMessagesForConversation(convId).length, 0);
      assert.equal((await getChatOutboxItems()).some((i) => i.msgId === msg.id), false);

      await restoreDeletedChatMessage({
        actor: teacherSchoolA,
        conversation: conv,
        message: msg,
      });
      const restoredList = getCachedMessagesForConversation(convId);
      assert.equal(restoredList.length, 1);
      assert.equal(restoredList[0].id, msg.id);
      assert.equal(restoredList[0].body, 'Mensagem de voz para desfazer');
      const restoredOutbox = await getChatOutboxItems();
      const restoredQueueItem = restoredOutbox.find((i) => i.msgId === msg.id);
      assert.ok(restoredQueueItem?.attachment?.blob instanceof Blob, 'Deferred Undo must preserve pending Blob');
      assert.equal(restoredQueueItem?.attachment?.blob.size, 3);
    } finally {
      _resetChatOutboxRuntimeForTests();
      if (prevNavigator) {
        Object.defineProperty(globalThis, 'navigator', prevNavigator);
      } else {
        delete (globalThis as Record<string, unknown>).navigator;
      }
    }
  });

  test('Passo 2 (Prova Real): Drenagem FIFO bloqueia mensagens posteriores da mesma conversa quando a anterior falha', async () => {
    _resetChatOutboxRuntimeForTests();
    const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const setOnline = (online: boolean) =>
      Object.defineProperty(globalThis, 'navigator', {
        value: { onLine: online },
        configurable: true,
        writable: true,
      });

    try {
      setOnline(false);
      const convId = 'conv-fifo-test-1';
      const conv: ChatConversationRecord = {
        id: convId,
        type: 'direct',
        schoolId: 'sch-a',
        initiatedByDme: false,
        title: 'Director Escola A',
        status: 'open',
        lastMessageAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        participants: [],
        unreadCount: 0,
        otherParticipant: directorSchoolA,
      };

      const msg1 = await sendInstitutionalMessage({
        id: 'fifo-msg-1',
        actor: teacherSchoolA,
        conversation: conv,
        contentType: 'text',
        body: 'Primeira',
      });
      await new Promise((r) => setTimeout(r, 5));
      const msg2 = await sendInstitutionalMessage({
        id: 'fifo-msg-2',
        actor: teacherSchoolA,
        conversation: conv,
        contentType: 'text',
        body: 'Segunda',
      });

      setOnline(true);
      const attemptedOrder: string[] = [];
      const res = await drainChatOutbox({
        onDrainItem: async (item) => {
          attemptedOrder.push(item.msgId);
          return { ok: false };
        },
      });
      assert.deepEqual(attemptedOrder, [msg1.id]);
      assert.equal(res.sentCount, 0);
      assert.equal(res.remainingCount, 2);

      const secondPassOrder: string[] = [];
      const res2 = await drainChatOutbox({
        onDrainItem: async (item) => {
          secondPassOrder.push(item.msgId);
          return { ok: true };
        },
      });
      assert.deepEqual(secondPassOrder, [msg1.id, msg2.id]);
      assert.equal(res2.sentCount, 2);
      assert.equal(res2.remainingCount, 0);
    } finally {
      _resetChatOutboxRuntimeForTests();
      if (prevNavigator) {
        Object.defineProperty(globalThis, 'navigator', prevNavigator);
      } else {
        delete (globalThis as Record<string, unknown>).navigator;
      }
    }
  });

  test('Passo 2: Áudio blindado (useRef/useCallback + slide-to-cancel), Composer 360px, indicador A aguardar rede e Undo 8s com haptics', () => {
    const svcSrc = fs.readFileSync(
      path.resolve('src/services/institutionalChatService.ts'),
      'utf8'
    );
    assert.match(svcSrc, /sigre_chat_outbox/);
    assert.match(svcSrc, /ensureChatOutboxAutoDrain/);
    assert.match(svcSrc, /drainChatOutbox/);
    assert.match(svcSrc, /deleteOwnChatMessage/);
    assert.match(svcSrc, /restoreDeletedChatMessage/);
    assert.match(svcSrc, /safeRevokeObjectUrl/);
    assert.match(svcSrc, /blockedConvs/);

    const voiceSrc = fs.readFileSync(
      path.resolve('src/components/chat/VoiceRecorderPlayer.tsx'),
      'utf8'
    );
    assert.match(voiceSrc, /onSendAudioRef/);
    assert.match(voiceSrc, /onCancelRef/);
    assert.match(voiceSrc, /cancelledRef\.current = false/);
    assert.match(voiceSrc, /setPointerCapture/);
    assert.match(voiceSrc, /← Deslize para cancelar/);
    assert.match(voiceSrc, /min-h-\[36px\] min-w-\[44px\]/);
    assert.match(voiceSrc, /triggerHaptic/);
    assert.match(voiceSrc, /}, \[\]\);/);

    const roomSrc = fs.readFileSync(
      path.resolve('src/components/chat/ChatRoomView.tsx'),
      'utf8'
    );
    assert.match(roomSrc, /useCallback/);
    assert.match(roomSrc, /useVisualViewportKeyboard/);
    assert.match(roomSrc, /isNearBottomRef/);
    assert.match(roomSrc, /isMobileLayout && isInputFocused/);
    assert.match(roomSrc, /A aguardar rede/);
    assert.match(roomSrc, /name="schedule"/);
    assert.match(roomSrc, /onDeleteMessage/);
    assert.match(roomSrc, /triggerHaptic/);
    assert.match(roomSrc, /active:scale-\[0\.97\]/);

    const listSrc = fs.readFileSync(
      path.resolve('src/components/chat/ChatConversationList.tsx'),
      'utf8'
    );
    assert.match(listSrc, /useVisualViewportKeyboard/);
    assert.match(listSrc, /Publicar nota/);
    assert.match(listSrc, /actionLabel:\s*'Desfazer'/);
    assert.match(listSrc, /durationMs:\s*8000/);
    assert.match(listSrc, /triggerHaptic/);

    const hubSrc = fs.readFileSync(
      path.resolve('src/components/chat/ChatHub.tsx'),
      'utf8'
    );
    assert.match(hubSrc, /actionLabel:\s*'Desfazer'/);
    assert.match(hubSrc, /deferRemoteMs:\s*8000/);
    assert.match(hubSrc, /pendingBlob/);
    assert.match(hubSrc, /handleDeleteMessage/);
    assert.match(hubSrc, /triggerHaptic/);

    const callSrc = fs.readFileSync(
      path.resolve('src/components/chat/CallOverlayModal.tsx'),
      'utf8'
    );
    assert.match(callSrc, /triggerHaptic/);
    assert.match(callSrc, /active:scale-\[0\.97\]/);
  });
});
