import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  mergeOutboxEntrySmart,
  partitionOutboxEntriesByOwner,
  type SigreOutboxEntry,
} from '../utils/supabaseSync';
import {
  PRESERVED_LOGOUT_KEYS,
  purgeSensitiveLocalDataOnLogout,
} from '../utils/sessionMemory';
import {
  MAX_STORAGE_UPLOAD_BYTES,
  SIGNED_URL_CACHE_TTL_MS,
  clearSignedUrlCache,
  formatStorageReference,
  getSignedUrlCacheSize,
  parseStorageReference,
  resolveSignedStorageUrl,
  validateUploadFileStrict,
} from '../utils/supabaseStorageHelper';
import {
  buildPersistedChatMediaUrl,
  hydrateChatMessagesSignedUrls,
  type ChatMessageRecord,
} from '../services/institutionalChatService';
import {
  cachePasswordVerifierLocally,
  clearInMemoryPasswordCache,
  encodePasswordVerifier,
  getUserPassword,
  verifyPassword,
} from '../utils/passwordService';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('Segurança Passo 2 — Outbox, Logout, Storage Privado & Credenciais', () => {
  const prevLocalStorage = (globalThis as any).localStorage;
  let memStorage: Storage;

  beforeEach(() => {
    memStorage = createMemoryStorage();
    (globalThis as any).localStorage = memStorage;
    clearSignedUrlCache();
    clearInMemoryPasswordCache();
  });

  afterEach(() => {
    if (prevLocalStorage === undefined) {
      delete (globalThis as any).localStorage;
    } else {
      (globalThis as any).localStorage = prevLocalStorage;
    }
    clearSignedUrlCache();
    clearInMemoryPasswordCache();
  });

  it('isola sigre_pending_outbox estritamente por ownerUid na drenagem e no merge', () => {
    const entries: SigreOutboxEntry[] = [
      {
        id: 'students::stu-1',
        op: 'upsert',
        table: 'students',
        docId: 'stu-1',
        ownerUid: 'user-a',
        payload: { nome: 'Aluno A' },
        queuedAt: 1,
        attempts: 0,
      },
      {
        id: 'students::stu-2',
        op: 'update',
        table: 'students',
        docId: 'stu-2',
        ownerUid: 'user-b',
        payload: { nome: 'Aluno B' },
        queuedAt: 2,
        attempts: 0,
      },
      {
        id: 'teachers::t-legacy',
        op: 'upsert',
        table: 'teachers',
        docId: 't-legacy',
        queuedAt: 3,
        attempts: 0,
      },
    ];

    const forA = partitionOutboxEntriesByOwner(entries, 'user-a');
    assert.equal(forA.owned.length, 1);
    assert.equal(forA.owned[0].docId, 'stu-1');
    assert.equal(forA.foreign.length, 2);

    const forB = partitionOutboxEntriesByOwner(entries, 'user-b');
    assert.equal(forB.owned.length, 1);
    assert.equal(forB.owned[0].docId, 'stu-2');
    assert.equal(forB.foreign.length, 2);

    const forGuest = partitionOutboxEntriesByOwner(entries, 'guest');
    assert.equal(forGuest.owned.length, 0);
    assert.equal(forGuest.foreign.length, 3);

    // Utilizador B não pode cancelar nem sobrescrever o registo enfileirado por A
    const merged = mergeOutboxEntrySmart(entries, {
      op: 'delete',
      table: 'students',
      docId: 'stu-1',
      ownerUid: 'user-b',
    });
    assert.equal(merged.cancelledPendingUpsert, false);
    assert.ok(merged.next.some((e) => e.ownerUid === 'user-a' && e.docId === 'stu-1' && e.op === 'upsert'));
    assert.ok(merged.next.some((e) => e.ownerUid === 'user-b' && e.docId === 'stu-1' && e.op === 'delete'));
  });

  it('purgeSensitiveLocalDataOnLogout limpa chaves sensíveis e preserva sigre_supabase_runtime_config_v1', () => {
    const legacyPwKey = ['ucore', 'user', 'passwords'].join('_');
    memStorage.setItem('sigre_supabase_runtime_config_v1', JSON.stringify({ url: 'https://example.supabase.co' }));
    memStorage.setItem('sigre_pending_outbox', '[{"id":"1"}]');
    memStorage.setItem('sigre_signature_vault_v1', '{"sig":"abc"}');
    memStorage.setItem(legacyPwKey, '{"a@b.ao":"v2_xxx"}');
    memStorage.setItem('sigre_chat_meta_v2', '{"unread":3}');
    memStorage.setItem('ucore_registered_users', '[{"id":"u1"}]');
    memStorage.setItem('ucore_registered_students', '[{"id":"s1"}]');
    memStorage.setItem('ucore_admin_schools', '[{"id":"sch1"}]');
    memStorage.setItem('ucore_director_profile', '{"name":"Dir"}');
    memStorage.setItem('ucore_teacher_profile', '{"name":"Prof"}');
    memStorage.setItem('ucore_pending_applications', '[{"id":"app1"}]');
    memStorage.setItem('sigre_efectividade_cache_2026', '{}');
    memStorage.setItem('sigre_cadastro_docente_v1', '{}');
    memStorage.setItem('ucore_dme_staff_list', '[{"id":"dme1"}]');
    memStorage.setItem('ucore_teacher_students', '[{"id":"s1"}]');
    memStorage.setItem('ucore_audit_logs_v1', '[]');
    memStorage.setItem('ucore_security_logs', '[]');
    memStorage.setItem('sigre_cadastramento_efectividade_v2', '[]');
    memStorage.setItem('sigre_turmas_cache_v1', '[]');
    memStorage.setItem('sigre_theme_pref', 'light');

    assert.ok(PRESERVED_LOGOUT_KEYS.has('sigre_supabase_runtime_config_v1'));
    const removed = purgeSensitiveLocalDataOnLogout();
    assert.ok(removed >= 18);

    assert.equal(
      memStorage.getItem('sigre_supabase_runtime_config_v1'),
      JSON.stringify({ url: 'https://example.supabase.co' })
    );
    assert.equal(memStorage.getItem('sigre_theme_pref'), 'light');

    for (const key of [
      'sigre_pending_outbox',
      'sigre_signature_vault_v1',
      legacyPwKey,
      'sigre_chat_meta_v2',
      'ucore_registered_users',
      'ucore_registered_students',
      'ucore_admin_schools',
      'ucore_director_profile',
      'ucore_teacher_profile',
      'ucore_pending_applications',
      'sigre_efectividade_cache_2026',
      'sigre_cadastro_docente_v1',
      'ucore_dme_staff_list',
      'ucore_teacher_students',
      'ucore_audit_logs_v1',
      'ucore_security_logs',
      'sigre_cadastramento_efectividade_v2',
      'sigre_turmas_cache_v1',
    ]) {
      assert.equal(memStorage.getItem(key), null, `Chave sensível não foi removida: ${key}`);
    }
  });

  it('validateUploadFileStrict exige MIME E extensão válidos, bloqueia SVG/HTML/executáveis e impõe 10 MB', () => {
    const makeBlob = (type: string, size = 128) => new Blob([new Uint8Array(size)], { type });

    // Válidos
    assert.equal(validateUploadFileStrict({ file: makeBlob('image/jpeg'), fileName: 'foto.jpg', kind: 'image' }).ok, true);
    assert.equal(validateUploadFileStrict({ file: makeBlob('image/png'), fileName: 'brasao.png', kind: 'image' }).ok, true);
    assert.equal(validateUploadFileStrict({ file: makeBlob('image/webp'), fileName: 'perfil.webp', kind: 'image' }).ok, true);
    assert.equal(
      validateUploadFileStrict({ file: makeBlob('audio/webm;codecs=opus'), fileName: 'nota.webm', kind: 'audio' }).ok,
      true
    );
    assert.equal(validateUploadFileStrict({ file: makeBlob('application/pdf'), fileName: 'pauta.pdf', kind: 'document' }).ok, true);
    assert.equal(
      validateUploadFileStrict({
        file: makeBlob('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
        fileName: 'mapa.xlsx',
        kind: 'document',
      }).ok,
      true
    );

    // Bloqueados explicitamente
    assert.equal(validateUploadFileStrict({ file: makeBlob('image/svg+xml'), fileName: 'vetor.svg', kind: 'image' }).ok, false);
    assert.equal(validateUploadFileStrict({ file: makeBlob('image/svg+xml'), fileName: 'falso.png', kind: 'image' }).ok, false);
    assert.equal(validateUploadFileStrict({ file: makeBlob('text/html'), fileName: 'pagina.html', kind: 'document' }).ok, false);
    assert.equal(
      validateUploadFileStrict({ file: makeBlob('application/x-msdownload'), fileName: 'setup.exe', kind: 'document' }).ok,
      false
    );
    assert.equal(
      validateUploadFileStrict({ file: makeBlob('application/javascript'), fileName: 'script.js', kind: 'auto' }).ok,
      false
    );

    // Spoofing MIME/extensão (só um válido -> deve falhar porque usa OU lógico na rejeição)
    assert.equal(validateUploadFileStrict({ file: makeBlob('text/plain'), fileName: 'falso.pdf', kind: 'document' }).ok, false);
    assert.equal(validateUploadFileStrict({ file: makeBlob('application/pdf'), fileName: 'falso.php', kind: 'document' }).ok, false);
    assert.equal(validateUploadFileStrict({ file: makeBlob('application/pdf'), fileName: 'falso.jpg', kind: 'auto' }).ok, false);

    // Acima de 10 MB
    assert.equal(
      validateUploadFileStrict({
        file: makeBlob('application/pdf', MAX_STORAGE_UPLOAD_BYTES + 1),
        fileName: 'grande.pdf',
        kind: 'document',
      }).ok,
      false
    );
  });

  it('resolveSignedStorageUrl cria signed URL (3600s) e cacheia em memória por 50 minutos', async () => {
    let calls = 0;
    const fakeClient = {
      storage: {
        from: (bucket: string) => ({
          createSignedUrl: async (storagePath: string, expiresIn: number) => {
            calls++;
            assert.equal(bucket, 'chat-media');
            assert.equal(expiresIn, 3600);
            return {
              data: { signedUrl: `https://signed.local/${bucket}/${storagePath}?token=t${calls}` },
              error: null,
            };
          },
        }),
      },
    };

    const t0 = 1_700_000_000_000;
    const url1 = await resolveSignedStorageUrl(fakeClient, 'chat-media', 'conv-1/audio.webm', { nowMs: t0 });
    const url2 = await resolveSignedStorageUrl(fakeClient, 'chat-media', 'conv-1/audio.webm', {
      nowMs: t0 + SIGNED_URL_CACHE_TTL_MS - 1000,
    });
    assert.equal(url1, url2);
    assert.equal(calls, 1);
    assert.equal(getSignedUrlCacheSize(), 1);

    // Após expirar janela de 50 min, renova signed URL
    const url3 = await resolveSignedStorageUrl(fakeClient, 'chat-media', 'conv-1/audio.webm', {
      nowMs: t0 + SIGNED_URL_CACHE_TTL_MS + 1000,
    });
    assert.notEqual(url3, url1);
    assert.equal(calls, 2);

    clearSignedUrlCache();
    assert.equal(getSignedUrlCacheSize(), 0);
  });

  it('persiste referência durável storage:// (nunca signedUrl expirável) e re-assina mensagens ao carregar', async () => {
    const expiredSignedUrl =
      'https://xyz.supabase.co/storage/v1/object/sign/chat-media/conv-9/1700_doc.pdf?token=expired';
    const parsed = parseStorageReference(expiredSignedUrl);
    assert.deepEqual(parsed, { bucket: 'chat-media', path: 'conv-9/1700_doc.pdf' });
    assert.equal(
      formatStorageReference('chat-media', '/conv-9/1700_doc.pdf'),
      'storage://chat-media/conv-9/1700_doc.pdf'
    );
    assert.equal(
      buildPersistedChatMediaUrl(expiredSignedUrl, {
        storagePath: 'conv-9/1700_doc.pdf',
        storageBucket: 'chat-media',
      }),
      'storage://chat-media/conv-9/1700_doc.pdf'
    );
    assert.equal(buildPersistedChatMediaUrl(expiredSignedUrl, {}), 'storage://chat-media/conv-9/1700_doc.pdf');
    assert.equal(buildPersistedChatMediaUrl('blob:https://app/123', {}), null);

    let signCalls = 0;
    const fakeClient = {
      storage: {
        from: (bucket: string) => ({
          createSignedUrl: async (storagePath: string, expiresIn: number) => {
            signCalls++;
            assert.equal(bucket, 'chat-media');
            assert.equal(storagePath, 'conv-9/1700_doc.pdf');
            assert.equal(expiresIn, 3600);
            return {
              data: { signedUrl: `https://signed.local/${bucket}/${storagePath}?token=fresh-${signCalls}` },
              error: null,
            };
          },
        }),
      },
    };

    const msgs: ChatMessageRecord[] = [
      {
        id: 'm-1',
        conversationId: 'conv-9',
        senderId: 'u1',
        senderName: 'Docente',
        senderRole: 'professor',
        contentType: 'document',
        body: 'Pauta',
        mediaUrl: 'storage://chat-media/conv-9/1700_doc.pdf',
        mediaMeta: { storagePath: 'conv-9/1700_doc.pdf', storageBucket: 'chat-media' },
        reactions: {},
        createdAt: new Date().toISOString(),
      },
    ];

    const hydrated = await hydrateChatMessagesSignedUrls(msgs, fakeClient);
    assert.equal(hydrated[0].mediaUrl, 'https://signed.local/chat-media/conv-9/1700_doc.pdf?token=fresh-1');
    assert.equal(signCalls, 1);
  });

  it('passwordService não aceita texto simples, não usa localStorage e limpa cache em memória no logout', () => {
    const email = 'docente@escola.ao';
    const hash = encodePasswordVerifier(email, 'SenhaForte123');
    assert.ok(hash.startsWith('v3_'));

    // Rejeita texto simples como verifier esperado
    assert.equal(verifyPassword(email, 'SenhaForte123', 'SenhaForte123'), false);
    cachePasswordVerifierLocally(email, 'SenhaForte123');
    assert.equal(getUserPassword(email), '');

    // Aceita hash v3_ apenas em memória (zero gravação em localStorage)
    assert.equal(verifyPassword(email, 'SenhaForte123', hash), true);
    assert.equal(getUserPassword(email), hash);
    const legacyPwKey = ['ucore', 'user', 'passwords'].join('_');
    assert.equal(memStorage.getItem(legacyPwKey), null);

    clearInMemoryPasswordCache();
    assert.equal(getUserPassword(email), '');
  });

  it('garante zero ocorrências de padrões inseguros legados em src/', () => {
    const forbiddenTokens = [
      ['get', 'Public', 'Url'].join(''),
      ['DEFAULT', 'PASSWORD', 'VERIFIERS'].join('_'),
      ['candidatePassword', '===', 'expectedVerifier'].join(' '),
      ['ucore', 'user', 'passwords'].join('_'),
      ['SERVICE', 'ROLE', 'KEY'].join('_'),
    ];

    const srcRoot = path.resolve(process.cwd(), 'src');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) files.push(full);
      }
    };
    walk(srcRoot);

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      for (const token of forbiddenTokens) {
        assert.equal(
          content.includes(token),
          false,
          `Token inseguro encontrado em ${path.relative(process.cwd(), file)}`
        );
      }
    }

    const chatService = fs.readFileSync(
      path.join(srcRoot, 'services/institutionalChatService.ts'),
      'utf8'
    );
    const toggleMatch = chatService.match(/rpc\('sigre_chat_toggle_reaction',\s*\{[\s\S]*?\}\)/);
    assert.ok(toggleMatch, 'Chamada sigre_chat_toggle_reaction deve existir');
    assert.equal(toggleMatch[0].includes('p_user_id'), false, 'sigre_chat_toggle_reaction não deve enviar p_user_id');

    const markReadMatch = chatService.match(/rpc\('sigre_chat_mark_conversation_read',\s*\{[\s\S]*?\}\)/);
    assert.ok(markReadMatch, 'Chamada sigre_chat_mark_conversation_read deve existir');
    assert.equal(
      markReadMatch[0].includes('p_user_id'),
      false,
      'sigre_chat_mark_conversation_read não deve enviar p_user_id'
    );
  });
});
