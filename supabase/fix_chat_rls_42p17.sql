-- SIGRE — Correção imediata do erro 500 / 42P17 em chat_participants
-- Execute uma única vez no SQL Editor do Supabase (seguro e idempotente).
-- Elimina a recursão infinita na política RLS de public.chat_participants.

CREATE OR REPLACE FUNCTION public.sigre_chat_is_participant(
  p_conversation_id TEXT,
  p_user_id TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.chat_participants cp
    WHERE cp.conversation_id = p_conversation_id
      AND cp.user_id = p_user_id
  );
$$;

DROP POLICY IF EXISTS "sigre_chat_participants_select" ON public.chat_participants;
CREATE POLICY "sigre_chat_participants_select"
  ON public.chat_participants FOR SELECT
  USING (
    public.sigre_chat_jwt_uid() IS NULL
    OR user_id = public.sigre_chat_jwt_uid()
    OR public.sigre_chat_resolve_user_tier(public.sigre_chat_jwt_uid()) = 'dme'
    OR public.sigre_chat_is_participant(chat_participants.conversation_id, public.sigre_chat_jwt_uid())
  );

DROP POLICY IF EXISTS "sigre_chat_conversations_select" ON public.chat_conversations;
CREATE POLICY "sigre_chat_conversations_select"
  ON public.chat_conversations FOR SELECT
  USING (
    public.sigre_chat_jwt_uid() IS NULL
    OR type = 'support'
    OR created_by = public.sigre_chat_jwt_uid()
    OR public.sigre_chat_resolve_user_tier(public.sigre_chat_jwt_uid()) = 'dme'
    OR public.sigre_chat_is_participant(chat_conversations.id, public.sigre_chat_jwt_uid())
  );

DROP POLICY IF EXISTS "sigre_chat_conversations_update" ON public.chat_conversations;
CREATE POLICY "sigre_chat_conversations_update"
  ON public.chat_conversations FOR UPDATE
  USING (
    public.sigre_chat_jwt_uid() IS NULL
    OR public.sigre_chat_resolve_user_tier(public.sigre_chat_jwt_uid()) = 'dme'
    OR public.sigre_chat_is_participant(chat_conversations.id, public.sigre_chat_jwt_uid())
  );

DROP POLICY IF EXISTS "sigre_chat_messages_select" ON public.chat_messages;
CREATE POLICY "sigre_chat_messages_select"
  ON public.chat_messages FOR SELECT
  USING (
    public.sigre_chat_jwt_uid() IS NULL
    OR sender_id = public.sigre_chat_jwt_uid()
    OR public.sigre_chat_resolve_user_tier(public.sigre_chat_jwt_uid()) = 'dme'
    OR public.sigre_chat_is_participant(chat_messages.conversation_id, public.sigre_chat_jwt_uid())
  );

DROP POLICY IF EXISTS "sigre_chat_messages_update" ON public.chat_messages;
CREATE POLICY "sigre_chat_messages_update"
  ON public.chat_messages FOR UPDATE
  USING (
    public.sigre_chat_jwt_uid() IS NULL
    OR sender_id = public.sigre_chat_jwt_uid()
    OR public.sigre_chat_resolve_user_tier(public.sigre_chat_jwt_uid()) = 'dme'
    OR public.sigre_chat_is_participant(chat_messages.conversation_id, public.sigre_chat_jwt_uid())
  );
