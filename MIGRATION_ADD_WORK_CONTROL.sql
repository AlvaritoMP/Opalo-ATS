-- ============================================
-- Control de gestión para usuarios con seguimiento reforzado
-- ============================================
-- Marca usuarios (trabajo remoto u otro motivo), guarda el pulso diario
-- y el informe semanal prediseñado. No altera procesos ni candidatos.
--
-- INSTRUCCIONES:
-- 1. Supabase → SQL Editor
-- 2. Ejecutar este script completo
-- ============================================

ALTER TABLE public.users
ADD COLUMN IF NOT EXISTS requires_work_control BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN public.users.requires_work_control IS
'Si es verdadero, el usuario debe registrar pulso diario e informe semanal de gestión. El administrador activa este control, por ejemplo para trabajo remoto.';

CREATE TABLE IF NOT EXISTS public.work_control_daily_pulses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    app_name TEXT NOT NULL,
    user_id UUID NOT NULL,
    user_name TEXT NOT NULL,
    pulse_date DATE NOT NULL,
    process_ids TEXT[] NOT NULL DEFAULT '{}',
    process_titles TEXT[] NOT NULL DEFAULT '{}',
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT work_control_daily_pulses_unique UNIQUE (app_name, user_id, pulse_date)
);

COMMENT ON TABLE public.work_control_daily_pulses IS
'Pulso diario breve: procesos trabajados y una nota. Complementa el informe semanal.';

CREATE INDEX IF NOT EXISTS idx_work_control_daily_user_date
    ON public.work_control_daily_pulses (app_name, user_id, pulse_date DESC);

CREATE TABLE IF NOT EXISTS public.work_control_weekly_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    app_name TEXT NOT NULL,
    user_id UUID NOT NULL,
    user_name TEXT NOT NULL,
    week_start DATE NOT NULL,
    week_end DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',
    interview_goal INTEGER,
    interviews_done INTEGER,
    previous_goal INTEGER,
    previous_compliance TEXT,
    next_week_plan TEXT,
    weekly_summary TEXT,
    process_entries JSONB NOT NULL DEFAULT '[]'::jsonb,
    monitoring_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    submitted_at TIMESTAMPTZ,
    reviewed_at TIMESTAMPTZ,
    reviewed_by TEXT,
    reviewed_by_name TEXT,
    review_note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT work_control_weekly_reports_unique UNIQUE (app_name, user_id, week_start),
    CONSTRAINT work_control_weekly_reports_status CHECK (status IN ('draft', 'submitted', 'reviewed'))
);

COMMENT ON TABLE public.work_control_weekly_reports IS
'Informe semanal prediseñado de gestión. Queda almacenado para consulta.';

CREATE INDEX IF NOT EXISTS idx_work_control_weekly_user_week
    ON public.work_control_weekly_reports (app_name, user_id, week_start DESC);

CREATE INDEX IF NOT EXISTS idx_work_control_weekly_status
    ON public.work_control_weekly_reports (app_name, status, week_start DESC);

ALTER TABLE public.work_control_daily_pulses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_control_weekly_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS work_control_daily_pulses_all_opalo_ats ON public.work_control_daily_pulses;
DROP POLICY IF EXISTS work_control_daily_pulses_all_opalopy ON public.work_control_daily_pulses;
DROP POLICY IF EXISTS work_control_weekly_reports_all_opalo_ats ON public.work_control_weekly_reports;
DROP POLICY IF EXISTS work_control_weekly_reports_all_opalopy ON public.work_control_weekly_reports;

CREATE POLICY work_control_daily_pulses_all_opalo_ats
ON public.work_control_daily_pulses AS PERMISSIVE FOR ALL TO public
USING (app_name = 'Opalo ATS') WITH CHECK (app_name = 'Opalo ATS');

CREATE POLICY work_control_daily_pulses_all_opalopy
ON public.work_control_daily_pulses AS PERMISSIVE FOR ALL TO public
USING (app_name IN ('Opalopy', 'ATS Pro')) WITH CHECK (app_name IN ('Opalopy', 'ATS Pro'));

CREATE POLICY work_control_weekly_reports_all_opalo_ats
ON public.work_control_weekly_reports AS PERMISSIVE FOR ALL TO public
USING (app_name = 'Opalo ATS') WITH CHECK (app_name = 'Opalo ATS');

CREATE POLICY work_control_weekly_reports_all_opalopy
ON public.work_control_weekly_reports AS PERMISSIVE FOR ALL TO public
USING (app_name IN ('Opalopy', 'ATS Pro')) WITH CHECK (app_name IN ('Opalopy', 'ATS Pro'));

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.work_control_daily_pulses TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.work_control_weekly_reports TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
