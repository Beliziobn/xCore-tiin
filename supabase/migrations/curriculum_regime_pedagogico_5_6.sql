-- ============================================================================
-- SIGRE Angola — Diferenciação Curricular da 5.ª e 6.ª Classes
--   Regime Regular (9 disciplinas) vs Monodocência Assistida / Co-adjuvada (7)
-- Ficheiro: supabase/migrations/curriculum_regime_pedagogico_5_6.sql
--
-- Script 100% IDEMPOTENTE (pode ser executado várias vezes sem duplicar dados).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. FUNÇÃO AUXILIAR DE NORMALIZAÇÃO DO REGIME PEDAGÓGICO
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sigre_normalize_regime_pedagogico(raw_val text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN upper(trim(coalesce(raw_val, ''))) IN (
      'MONODOCENCIA_ASSISTIDA',
      'MONODOCENCIA_COADJUVADA',
      'MONODOCENCIA',
      'COADJUVADA',
      'ASSISTIDA'
    )
    OR lower(coalesce(raw_val, '')) LIKE '%monodoc%'
    OR lower(coalesce(raw_val, '')) LIKE '%coadjuv%'
    OR lower(coalesce(raw_val, '')) LIKE '%assistid%'
      THEN 'MONODOCENCIA_ASSISTIDA'
    ELSE 'REGIME_REGULAR'
  END;
$$;

CREATE OR REPLACE FUNCTION public.sigre_is_5_or_6_class(raw_classe text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT trim(coalesce(raw_classe, '')) ~ '^(5|6)(\.|\s|ª|a|$)';
$$;

-- ----------------------------------------------------------------------------
-- 2. COLUNA `regime_pedagogico` NAS TABELAS DE TURMAS / CLASSES
--    (compatível com o esquema SIGRE atual: `classes`, `turmas`, `rooms`)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['classes', 'turmas', 'rooms']
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;

    EXECUTE format(
      'ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS regime_pedagogico text NOT NULL DEFAULT ''REGIME_REGULAR'';',
      tbl
    );

    -- Normalizar registos legados antes de aplicar CHECK constraint
    EXECUTE format(
      'UPDATE public.%I SET regime_pedagogico = public.sigre_normalize_regime_pedagogico(coalesce(regime_pedagogico, data ->> ''regimePedagogico'', data ->> ''regime_pedagogico'', data ->> ''nivelEnsino'')) WHERE regime_pedagogico IS NULL OR regime_pedagogico NOT IN (''REGIME_REGULAR'', ''MONODOCENCIA_ASSISTIDA'');',
      tbl
    );

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = tbl || '_regime_pedagogico_check'
        AND conrelid = ('public.' || tbl)::regclass
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (regime_pedagogico IN (''REGIME_REGULAR'', ''MONODOCENCIA_ASSISTIDA''));',
        tbl, tbl || '_regime_pedagogico_check'
      );
    END IF;

    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS %I ON public.%I (regime_pedagogico);',
      'idx_' || tbl || '_regime_pedagogico', tbl
    );
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 3. TABELA DE MATRIZ CURRICULAR / DISCIPLINAS (`disciplinas`)
--    E TABELA DE VÍNCULO TURMA <-> DISCIPLINAS (`turma_disciplinas`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.disciplinas (
  id text PRIMARY KEY,
  nome text NOT NULL,
  classe text NOT NULL,
  regime_pedagogico text NOT NULL DEFAULT 'REGIME_REGULAR'
    CHECK (regime_pedagogico IN ('REGIME_REGULAR', 'MONODOCENCIA_ASSISTIDA')),
  ordem integer NOT NULL DEFAULT 1,
  obrigatoria boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (classe, regime_pedagogico, nome)
);

CREATE INDEX IF NOT EXISTS idx_disciplinas_classe_regime
  ON public.disciplinas (classe, regime_pedagogico, ordem);

CREATE TABLE IF NOT EXISTS public.turma_disciplinas (
  id text PRIMARY KEY,
  turma_id text NOT NULL,
  disciplina_id text NOT NULL REFERENCES public.disciplinas(id) ON DELETE CASCADE,
  classe text NOT NULL,
  regime_pedagogico text NOT NULL
    CHECK (regime_pedagogico IN ('REGIME_REGULAR', 'MONODOCENCIA_ASSISTIDA')),
  nome_disciplina text NOT NULL,
  ordem integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (turma_id, disciplina_id)
);

CREATE INDEX IF NOT EXISTS idx_turma_disciplinas_turma
  ON public.turma_disciplinas (turma_id, ordem);

-- Compatibilidade com `mini_pautas_disciplinas` (se existir)
DO $$
BEGIN
  IF to_regclass('public.mini_pautas_disciplinas') IS NOT NULL THEN
    ALTER TABLE public.mini_pautas_disciplinas
      ADD COLUMN IF NOT EXISTS regime_pedagogico text NOT NULL DEFAULT 'REGIME_REGULAR';
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'mini_pautas_disciplinas_regime_pedagogico_check'
        AND conrelid = 'public.mini_pautas_disciplinas'::regclass
    ) THEN
      ALTER TABLE public.mini_pautas_disciplinas
        ADD CONSTRAINT mini_pautas_disciplinas_regime_pedagogico_check
        CHECK (regime_pedagogico IN ('REGIME_REGULAR', 'MONODOCENCIA_ASSISTIDA'));
    END IF;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. SEED IDEMPOTENTE DA MATRIZ OFICIAL (5.ª E 6.ª CLASSES)
--    A) REGIME_REGULAR -> exatamente 9 disciplinas
--    B) MONODOCENCIA_ASSISTIDA -> exatamente 7 disciplinas
-- ----------------------------------------------------------------------------
INSERT INTO public.disciplinas (id, nome, classe, regime_pedagogico, ordem)
VALUES
  -- 5.ª Classe — Regime Regular (9 disciplinas)
  ('5_reg_1_lingua_portuguesa',       'Língua Portuguesa',          '5.ª Classe', 'REGIME_REGULAR', 1),
  ('5_reg_2_matematica',              'Matemática',                 '5.ª Classe', 'REGIME_REGULAR', 2),
  ('5_reg_3_ciencias_natureza',       'Ciências da Natureza',       '5.ª Classe', 'REGIME_REGULAR', 3),
  ('5_reg_4_historia',                'História',                   '5.ª Classe', 'REGIME_REGULAR', 4),
  ('5_reg_5_geografia',               'Geografia',                  '5.ª Classe', 'REGIME_REGULAR', 5),
  ('5_reg_6_educacao_moral_civica',   'Educação Moral e Cívica',    '5.ª Classe', 'REGIME_REGULAR', 6),
  ('5_reg_7_educacao_manual_plastica','Educação Manual e Plástica', '5.ª Classe', 'REGIME_REGULAR', 7),
  ('5_reg_8_educacao_musical',        'Educação Musical',           '5.ª Classe', 'REGIME_REGULAR', 8),
  ('5_reg_9_educacao_fisica',         'Educação Física',            '5.ª Classe', 'REGIME_REGULAR', 9),

  -- 6.ª Classe — Regime Regular (9 disciplinas)
  ('6_reg_1_lingua_portuguesa',       'Língua Portuguesa',          '6.ª Classe', 'REGIME_REGULAR', 1),
  ('6_reg_2_matematica',              'Matemática',                 '6.ª Classe', 'REGIME_REGULAR', 2),
  ('6_reg_3_ciencias_natureza',       'Ciências da Natureza',       '6.ª Classe', 'REGIME_REGULAR', 3),
  ('6_reg_4_historia',                'História',                   '6.ª Classe', 'REGIME_REGULAR', 4),
  ('6_reg_5_geografia',               'Geografia',                  '6.ª Classe', 'REGIME_REGULAR', 5),
  ('6_reg_6_educacao_moral_civica',   'Educação Moral e Cívica',    '6.ª Classe', 'REGIME_REGULAR', 6),
  ('6_reg_7_educacao_manual_plastica','Educação Manual e Plástica', '6.ª Classe', 'REGIME_REGULAR', 7),
  ('6_reg_8_educacao_musical',        'Educação Musical',           '6.ª Classe', 'REGIME_REGULAR', 8),
  ('6_reg_9_educacao_fisica',         'Educação Física',            '6.ª Classe', 'REGIME_REGULAR', 9),

  -- 5.ª Classe — Monodocência Assistida / Co-adjuvada (7 disciplinas)
  ('5_mono_1_lingua_portuguesa',      'Língua Portuguesa',          '5.ª Classe', 'MONODOCENCIA_ASSISTIDA', 1),
  ('5_mono_2_ciencias_integradas',    'Ciências Integradas',        '5.ª Classe', 'MONODOCENCIA_ASSISTIDA', 2),
  ('5_mono_3_matematica',             'Matemática',                 '5.ª Classe', 'MONODOCENCIA_ASSISTIDA', 3),
  ('5_mono_4_cidadania_desenv',       'Cidadania e Desenvolvimento','5.ª Classe', 'MONODOCENCIA_ASSISTIDA', 4),
  ('5_mono_5_ed_fisica_artistica',    'Educação Física e Artística','5.ª Classe', 'MONODOCENCIA_ASSISTIDA', 5),
  ('5_mono_6_lingua_francesa',        'Língua Francesa',            '5.ª Classe', 'MONODOCENCIA_ASSISTIDA', 6),
  ('5_mono_7_lingua_angola',          'Língua de Angola',           '5.ª Classe', 'MONODOCENCIA_ASSISTIDA', 7),

  -- 6.ª Classe — Monodocência Assistida / Co-adjuvada (7 disciplinas)
  ('6_mono_1_lingua_portuguesa',      'Língua Portuguesa',          '6.ª Classe', 'MONODOCENCIA_ASSISTIDA', 1),
  ('6_mono_2_ciencias_integradas',    'Ciências Integradas',        '6.ª Classe', 'MONODOCENCIA_ASSISTIDA', 2),
  ('6_mono_3_matematica',             'Matemática',                 '6.ª Classe', 'MONODOCENCIA_ASSISTIDA', 3),
  ('6_mono_4_cidadania_desenv',       'Cidadania e Desenvolvimento','6.ª Classe', 'MONODOCENCIA_ASSISTIDA', 4),
  ('6_mono_5_ed_fisica_artistica',    'Educação Física e Artística','6.ª Classe', 'MONODOCENCIA_ASSISTIDA', 5),
  ('6_mono_6_lingua_francesa',        'Língua Francesa',            '6.ª Classe', 'MONODOCENCIA_ASSISTIDA', 6),
  ('6_mono_7_lingua_angola',          'Língua de Angola',           '6.ª Classe', 'MONODOCENCIA_ASSISTIDA', 7)
ON CONFLICT (classe, regime_pedagogico, nome) DO UPDATE
SET ordem = EXCLUDED.ordem,
    updated_at = now();

-- ----------------------------------------------------------------------------
-- 5. RPC + TRIGGER AUTOMÁTICO: VINCULA APENAS AS DISCIPLINAS DO REGIME DA TURMA
--    (Sempre que uma turma da 5.ª ou 6.ª Classe é criada ou editada)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_turma_disciplinas_by_regime(
  p_turma_id text,
  p_classe text,
  p_regime text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_norm_classe text;
  v_norm_regime text;
  v_count integer := 0;
BEGIN
  IF coalesce(trim(p_turma_id), '') = '' OR NOT public.sigre_is_5_or_6_class(p_classe) THEN
    RETURN 0;
  END IF;

  v_norm_classe := CASE
    WHEN trim(p_classe) ~ '^5' THEN '5.ª Classe'
    ELSE '6.ª Classe'
  END;
  v_norm_regime := public.sigre_normalize_regime_pedagogico(p_regime);

  -- Remove vínculos incompatíveis (ex.: troca de REGIME_REGULAR <-> MONODOCENCIA_ASSISTIDA)
  DELETE FROM public.turma_disciplinas
  WHERE turma_id = p_turma_id
    AND (classe <> v_norm_classe OR regime_pedagogico <> v_norm_regime);

  -- Insere exclusivamente as 9 (Regular) ou 7 (Monodocência Assistida) disciplinas oficiais
  INSERT INTO public.turma_disciplinas (
    id, turma_id, disciplina_id, classe, regime_pedagogico, nome_disciplina, ordem
  )
  SELECT
    p_turma_id || '__' || d.id,
    p_turma_id,
    d.id,
    d.classe,
    d.regime_pedagogico,
    d.nome,
    d.ordem
  FROM public.disciplinas d
  WHERE d.classe = v_norm_classe
    AND d.regime_pedagogico = v_norm_regime
  ORDER BY d.ordem ASC
  ON CONFLICT (turma_id, disciplina_id) DO UPDATE
  SET ordem = EXCLUDED.ordem,
      regime_pedagogico = EXCLUDED.regime_pedagogico,
      nome_disciplina = EXCLUDED.nome_disciplina,
      updated_at = now();

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.sigre_trg_normalize_turma_regime()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.regime_pedagogico := public.sigre_normalize_regime_pedagogico(
    coalesce(NEW.regime_pedagogico, NEW.data ->> 'regimePedagogico', NEW.data ->> 'regime_pedagogico', NEW.data ->> 'nivelEnsino')
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sigre_trg_sync_turma_disciplinas()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_classe text;
  v_regime text;
BEGIN
  v_classe := coalesce(NEW.data ->> 'classe', NEW.data ->> 'gradeClass', NEW.data ->> 'name', '');
  v_regime := public.sigre_normalize_regime_pedagogico(
    coalesce(NEW.regime_pedagogico, NEW.data ->> 'regimePedagogico', NEW.data ->> 'regime_pedagogico', NEW.data ->> 'nivelEnsino')
  );

  IF public.sigre_is_5_or_6_class(v_classe) THEN
    PERFORM public.sync_turma_disciplinas_by_regime(NEW.id, v_classe, v_regime);
  END IF;

  RETURN NEW;
END;
$$;

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['turmas', 'classes']
  LOOP
    IF to_regclass('public.' || tbl) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS trg_norm_regime_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_norm_regime_%I BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.sigre_trg_normalize_turma_regime();',
      tbl, tbl
    );
    EXECUTE format('DROP TRIGGER IF EXISTS trg_sync_disciplinas_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_sync_disciplinas_%I AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.sigre_trg_sync_turma_disciplinas();',
      tbl, tbl
    );
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 6. RPC DE LEITURA RÁPIDA (FILTRADA POR CLASSE + REGIME)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_disciplinas_by_turma_regime(
  p_classe text,
  p_regime text DEFAULT 'REGIME_REGULAR'
)
RETURNS TABLE (id text, nome text, classe text, regime_pedagogico text, ordem integer)
LANGUAGE sql
STABLE
AS $$
  SELECT d.id, d.nome, d.classe, d.regime_pedagogico, d.ordem
  FROM public.disciplinas d
  WHERE d.classe = CASE
      WHEN trim(coalesce(p_classe, '')) ~ '^5' THEN '5.ª Classe'
      WHEN trim(coalesce(p_classe, '')) ~ '^6' THEN '6.ª Classe'
      ELSE trim(coalesce(p_classe, ''))
    END
    AND d.regime_pedagogico = public.sigre_normalize_regime_pedagogico(p_regime)
  ORDER BY d.ordem ASC;
$$;

-- RLS segura (leitura livre para o app; escrita controlada)
ALTER TABLE public.disciplinas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.turma_disciplinas ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.disciplinas TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.turma_disciplinas TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_disciplinas_by_turma_regime(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_turma_disciplinas_by_regime(text, text, text) TO anon, authenticated;

DROP POLICY IF EXISTS sigre_select_disciplinas ON public.disciplinas;
CREATE POLICY sigre_select_disciplinas ON public.disciplinas FOR SELECT USING (true);

DROP POLICY IF EXISTS sigre_all_turma_disciplinas ON public.turma_disciplinas;
CREATE POLICY sigre_all_turma_disciplinas ON public.turma_disciplinas
  FOR ALL USING (coalesce(trim(id), '') <> '') WITH CHECK (coalesce(trim(id), '') <> '');

-- Vincular turmas existentes da 5.ª e 6.ª classes de forma idempotente
DO $$
DECLARE
  rec record;
BEGIN
  IF to_regclass('public.turmas') IS NOT NULL THEN
    FOR rec IN
      SELECT id,
             coalesce(data ->> 'classe', data ->> 'gradeClass', '') AS cls,
             coalesce(regime_pedagogico, data ->> 'regimePedagogico', 'REGIME_REGULAR') AS reg
      FROM public.turmas
      WHERE public.sigre_is_5_or_6_class(coalesce(data ->> 'classe', data ->> 'gradeClass', ''))
    LOOP
      PERFORM public.sync_turma_disciplinas_by_regime(rec.id, rec.cls, rec.reg);
    END LOOP;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
