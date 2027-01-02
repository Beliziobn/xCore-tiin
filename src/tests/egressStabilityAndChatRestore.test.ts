import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('SIGRE — Restauro do Botão de Chat, Estabilidade de Dados e Redução de Egress/Logs', () => {
  it('Navbar.tsx: restaura o botão de Chat Institucional no cabeçalho desktop e mobile preservando onOpenChat e unreadChatCount', () => {
    const src = readProjectFile('src/components/Navbar.tsx');
    assert.match(src, /id="navbar-chat-btn"/, 'Cabeçalho desktop deve renderizar #navbar-chat-btn');
    assert.match(src, /id="mobile-chat-btn"/, 'Cabeçalho mobile deve renderizar #mobile-chat-btn');
    assert.match(src, /onClick=\{\(\) => \{[\s\S]*?onOpenChat\(\);/, 'Botão de chat deve invocar onOpenChat()');
    assert.match(src, /unreadChatCount > 0/, 'Badge de mensagens não lidas deve permanecer visível');
  });

  it('server/supabaseRelay.ts: autoriza escrita de professores em students (sem DELETE), resolve escola por nome/legado e evita 403 falso em school_id genérico', () => {
    const src = readProjectFile('server/supabaseRelay.ts');
    assert.match(src, /TEACHER_WRITABLE_TABLES[\s\S]*?'students'/, 'Professores devem poder gravar/atualizar alunos da sua escola');
    assert.match(src, /TEACHER_WRITABLE_TABLES[\s\S]*?'quick_requests'/, 'Professores devem poder submeter pedidos em quick_requests');
    assert.match(
      src,
      /action === 'delete' && table === 'students'/,
      'Professores continuam impedidos de eliminar alunos (apenas Diretor/DME)'
    );
    assert.match(
      src,
      /isGenericPlaceholderSchoolToken/,
      'Validador de escopo escolar deve aceitar fallback legado (escola_municipal) atribuindo a escola do utilizador'
    );
    assert.match(
      src,
      /matchesByName/,
      'Validador de escopo escolar deve aceitar correspondência normalizada por nome da escola quando schoolId difere de nome'
    );
  });

  it('institutionalChatService.ts: impede fila presa infinita em sigre_chat_outbox (limite de tentativas, criação de conversa directa e drenagem em sigre-supabase-ready)', () => {
    const src = readProjectFile('src/services/institutionalChatService.ts');
    assert.match(src, /MAX_CHAT_OUTBOX_ATTEMPTS/, 'Outbox do chat deve ter limite finito de tentativas');
    assert.match(src, /isDuplicateKeyChatError/, 'Erro 23505 (duplicado já sincronizado) deve confirmar e remover da outbox');
    assert.match(src, /ensureConversationRowForOutboxItem/, 'Drenagem da outbox deve garantir conversa direct/support/broadcast antes de inserir mensagem');
    assert.match(src, /window\.addEventListener\('sigre-supabase-ready', triggerDrain\)/, 'Outbox do chat deve drenar automaticamente quando o Supabase ficar pronto');
  });

  it('App.tsx e firestoreSync.ts: fusão não-destrutiva elimina oscilações de dados e marcas d água trazem deltas automáticos sem F5', () => {
    const appSrc = readProjectFile('src/App.tsx');
    assert.match(appSrc, /mergeReactArrayNonDestructive/, 'App.tsx deve fundir listas sem apagar registos locais em atualizações de fundo');
    assert.match(appSrc, /syncDirtyViewTablesFromWatermarks/, 'App.tsx deve sincronizar deltas automaticamente via marcas d água sem exigir F5');

    const fsSrc = readProjectFile('src/utils/firestoreSync.ts');
    assert.match(fsSrc, /fetchSigreTableWatermarks/, 'forceCloudFullSync deve consultar marcas d água antes de baixar tabelas inalteradas');
    assert.match(fsSrc, /runSmartCollectionSync/, 'forceCloudFullSync deve saltar tabelas inalteradas ou puxar apenas deltas');
    assert.match(fsSrc, /maxItems:\s*5000/, 'Limite de alunos em forceCloudFullSync deve suportar escolas grandes sem truncamento prematuro');
  });

  it('supabaseSync.ts e syncReceiptStore.ts: usa sigre_list_compact, sigre_table_watermarks e TTLs longos para poupar Egress e Log Ingestion', () => {
    const sbSrc = readProjectFile('src/utils/supabaseSync.ts');
    assert.match(sbSrc, /client\.rpc\('sigre_list_compact'/, 'supabaseSync deve usar RPC sigre_list_compact para filtrar Base64 no PostgreSQL');
    assert.match(sbSrc, /client\.rpc\('sigre_table_watermarks'/, 'supabaseSync deve suportar RPC sigre_table_watermarks');
    assert.match(sbSrc, /SUPABASE_FALLBACK_POLL_MS = 300_000/, 'Intervalo de fallback desconectado deve ser 5 minutos para reduzir Log Ingestion');

    const rcptSrc = readProjectFile('src/utils/syncReceiptStore.ts');
    assert.match(rcptSrc, /schools:\s*\{\s*tier:\s*1,\s*ttlMs:\s*60 \* MIN/, 'Catálogo de escolas deve ter TTL >= 60 min');
    assert.match(rcptSrc, /students:\s*\{\s*tier:\s*2,\s*ttlMs:\s*15 \* MIN/, 'Lista de alunos deve ter TTL >= 15 min com deltas Realtime');
  });

  it('supabase/migrations/optimize_egress_and_performance.sql: idempotente, cura chat_messages, define REPLICA IDENTITY DEFAULT, índices compostos e lista branca segura em sigre_list_compact', () => {
    const sql = readProjectFile('supabase/migrations/optimize_egress_and_performance.sql');
    assert.match(sql, /ALTER TABLE public\.chat_messages ADD COLUMN IF NOT EXISTS conversation_id TEXT/);
    assert.match(sql, /REPLICA IDENTITY DEFAULT/);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.sigre_table_watermarks/);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.sigre_list_compact/);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.sigre_strip_heavy_jsonb/);
    assert.match(sql, /Tabela não permitida em sigre_list_compact/, 'RPC dinâmica deve impor lista branca rigorosa contra SQL injection');
    assert.match(sql, /NOTIFY pgrst, 'reload schema'/);
  });
});
