-- ============================================================================
-- SIGRE Angola — Migração Real: public.chat_messages (Mensagens de Chat)
-- Origem: data/sigre-network-store.json (chatMessages)
-- Registos reais: 2
-- Snapshot atualizado em: 2026-12-22T22:27:42.830Z
-- Idempotente: INSERT ... ON CONFLICT (id) DO UPDATE
-- ============================================================================
BEGIN;

INSERT INTO public.chat_messages (id, data, room_id, sender_id, school_id, status, updated_at_ms, sync_source, pending_firestore_sync, updated_at) VALUES ('msg-1793258046388-h8kf', '{"channelId":"emc-mural-interno","senderId":"user-director-municipal-da-educação","id":"msg-1793258046388-h8kf","senderName":"Director Municipal da Educação","content":"v","status":"sent","senderRole":"admin","schoolName":"Direcção Municipal da Educação de Quêssua","timestamp":"07:14","_updatedAt":1795596043598}'::jsonb, 'emc-mural-interno', 'user-director-municipal-da-educação', NULL, 'sent', 1795596043598, 'firestore', FALSE, '2026-11-25T08:40:43.598Z') ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, room_id = EXCLUDED.room_id, sender_id = EXCLUDED.sender_id, school_id = EXCLUDED.school_id, status = EXCLUDED.status, updated_at_ms = EXCLUDED.updated_at_ms, sync_source = EXCLUDED.sync_source, pending_firestore_sync = EXCLUDED.pending_firestore_sync, updated_at = EXCLUDED.updated_at;
INSERT INTO public.chat_messages (id, data, room_id, sender_id, school_id, status, updated_at_ms, sync_source, pending_firestore_sync, updated_at) VALUES ('msg-1793258046617-luvq', '{"senderRole":"admin","id":"msg-1793258046617-luvq","senderName":"Director Municipal da Educação","channelId":"emc-mural-interno","schoolName":"Direcção Municipal da Educação de Quêssua","content":"v","status":"sent","senderId":"usr_dme_quessua","timestamp":"07:14","_updatedAt":1795596043598}'::jsonb, 'emc-mural-interno', 'usr_dme_quessua', NULL, 'sent', 1795596043598, 'firestore', FALSE, '2026-11-25T08:40:43.598Z') ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, room_id = EXCLUDED.room_id, sender_id = EXCLUDED.sender_id, school_id = EXCLUDED.school_id, status = EXCLUDED.status, updated_at_ms = EXCLUDED.updated_at_ms, sync_source = EXCLUDED.sync_source, pending_firestore_sync = EXCLUDED.pending_firestore_sync, updated_at = EXCLUDED.updated_at;

COMMIT;
