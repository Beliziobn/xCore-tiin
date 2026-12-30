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
    assert.match(roomSrc, /#f75142/);

    const listSrc = fs.readFileSync(
      path.resolve('src/components/chat/ChatConversationList.tsx'),
      'utf8'
    );
    assert.doesNotMatch(listSrc, /isNativeApp \? 'bg-white' : 'bg-white'/);
    assert.match(listSrc, /#f75142/);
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
    assert.match(listSrc, /SquarePen/);
    assert.match(listSrc, /rounded-full bg-white\/95/);
    assert.match(listSrc, /border-\[#E1E3E8\]/);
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
    assert.match(roomSrc, /text-\[#1F1F1F\]/);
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
    assert.match(roomSrc, /ThumbsUp/);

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
    assert.match(callSrc, /SwitchCamera/);
    assert.match(callSrc, /replaceTrack/);
    assert.match(callSrc, /facingMode/);
  });
});
