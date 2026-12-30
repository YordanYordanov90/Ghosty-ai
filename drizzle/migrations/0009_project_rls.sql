ALTER TABLE "ai_usage" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project_collaborators" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project_specs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "projects" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "task_runs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Fail on role collisions instead of trusting an existing role's memberships.
CREATE ROLE ghosty_web NOLOGIN NOINHERIT;
CREATE ROLE ghosty_manage NOLOGIN NOINHERIT;
CREATE ROLE ghosty_dispatch NOLOGIN NOINHERIT;
CREATE ROLE ghosty_worker NOLOGIN NOINHERIT;
GRANT ghosty_web, ghosty_manage, ghosty_dispatch, ghosty_worker TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT USAGE ON SCHEMA public TO ghosty_web, ghosty_manage, ghosty_dispatch, ghosty_worker;

ALTER TABLE public.projects FORCE ROW LEVEL SECURITY;
ALTER TABLE public.project_collaborators FORCE ROW LEVEL SECURITY;
ALTER TABLE public.project_specs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.task_runs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage FORCE ROW LEVEL SECURITY;

-- Only the migration owner can look through the membership policy. Avoid
-- projects -> project_collaborators -> projects recursion without exposing rows.
CREATE FUNCTION public.ghosty_invited(target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT nullif(current_setting('ghosty.user_id', true), '') IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.project_collaborators c
    WHERE c.project_id = target
      AND lower(c.collaborator_email) = nullif(current_setting('ghosty.email', true), '')
  )
$$;
REVOKE ALL ON FUNCTION public.ghosty_invited(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ghosty_invited(uuid) TO ghosty_web;

GRANT SELECT ON public.projects, public.project_collaborators, public.project_specs,
  public.task_runs, public.ai_usage TO ghosty_web;
GRANT INSERT, UPDATE (canvas_json_path, canvas_revision, updated_at)
  ON public.projects TO ghosty_web;
GRANT INSERT, DELETE ON public.project_collaborators TO ghosty_web;

CREATE POLICY member_projects ON public.projects FOR SELECT TO ghosty_web
  USING (deleting_at IS NULL AND (owner_id = nullif(current_setting('ghosty.user_id', true), '')
    OR public.ghosty_invited(id)));
CREATE POLICY own_new_project ON public.projects FOR INSERT TO ghosty_web
  WITH CHECK (owner_id = nullif(current_setting('ghosty.user_id', true), '')
    AND canvas_json_path IS NULL AND canvas_revision = 0 AND deleting_at IS NULL);
CREATE POLICY member_canvas ON public.projects FOR UPDATE TO ghosty_web
  USING (deleting_at IS NULL AND (owner_id = nullif(current_setting('ghosty.user_id', true), '')
    OR public.ghosty_invited(id)));

-- Subqueries against projects inherit its active membership policy.
CREATE POLICY member_list ON public.project_collaborators FOR SELECT TO ghosty_web
  USING (EXISTS (SELECT FROM public.projects p WHERE p.id = project_id));
CREATE POLICY owner_invite ON public.project_collaborators FOR INSERT TO ghosty_web
  WITH CHECK (EXISTS (SELECT FROM public.projects p WHERE p.id = project_id
    AND p.owner_id = nullif(current_setting('ghosty.user_id', true), '')));
CREATE POLICY owner_remove ON public.project_collaborators FOR DELETE TO ghosty_web
  USING (EXISTS (SELECT FROM public.projects p WHERE p.id = project_id
    AND p.owner_id = nullif(current_setting('ghosty.user_id', true), '')));
CREATE POLICY member_specs ON public.project_specs FOR SELECT TO ghosty_web
  USING (EXISTS (SELECT FROM public.projects p WHERE p.id = project_id));
CREATE POLICY requester_runs ON public.task_runs FOR SELECT TO ghosty_web
  USING (owner_id = nullif(current_setting('ghosty.user_id', true), '')
    AND EXISTS (SELECT FROM public.projects p WHERE p.id = project_id));
CREATE POLICY requester_usage ON public.ai_usage FOR SELECT TO ghosty_web
  USING (user_id = nullif(current_setting('ghosty.user_id', true), '')
    AND EXISTS (SELECT FROM public.projects p WHERE p.id = project_id));

-- Separate owner updates so collaborators never receive rename or delete grants.
-- A repeated deletion must still find its own pending project.
GRANT SELECT, UPDATE (name, deleting_at, updated_at) ON public.projects TO ghosty_manage;
CREATE POLICY owner_lookup ON public.projects FOR SELECT TO ghosty_manage
  USING (owner_id = nullif(current_setting('ghosty.user_id', true), ''));
CREATE POLICY owner_change ON public.projects FOR UPDATE TO ghosty_manage
  USING (owner_id = nullif(current_setting('ghosty.user_id', true), '') AND deleting_at IS NULL)
  WITH CHECK (owner_id = nullif(current_setting('ghosty.user_id', true), ''));

-- Quotas span users and projects, including usage retained after deletion.
GRANT SELECT (id, deleting_at) ON public.projects TO ghosty_dispatch;
CREATE POLICY dispatch_active ON public.projects FOR SELECT TO ghosty_dispatch USING (deleting_at IS NULL);
GRANT SELECT, INSERT, UPDATE (run_id, active_until, status) ON public.ai_usage TO ghosty_dispatch;
GRANT INSERT ON public.task_runs TO ghosty_dispatch, ghosty_worker;
CREATE POLICY record_run ON public.task_runs FOR INSERT TO ghosty_dispatch, ghosty_worker WITH CHECK (true);
CREATE POLICY service_usage_read ON public.ai_usage FOR SELECT TO ghosty_dispatch, ghosty_worker USING (true);
CREATE POLICY service_usage_update ON public.ai_usage FOR UPDATE TO ghosty_dispatch, ghosty_worker USING (true);
CREATE POLICY dispatch_reserve ON public.ai_usage FOR INSERT TO ghosty_dispatch
  WITH CHECK (EXISTS (SELECT FROM public.projects p WHERE p.id = project_id));

GRANT SELECT, DELETE ON public.projects TO ghosty_worker;
GRANT SELECT, INSERT ON public.project_specs TO ghosty_worker;
GRANT SELECT, UPDATE (run_id, started_at, active_until, status, design_apply_state), DELETE ON public.ai_usage TO ghosty_worker;
CREATE POLICY worker_projects ON public.projects FOR SELECT TO ghosty_worker USING (true);
CREATE POLICY cleanup_pending ON public.projects FOR DELETE TO ghosty_worker USING (deleting_at IS NOT NULL);
CREATE POLICY worker_specs ON public.project_specs FOR SELECT TO ghosty_worker USING (true);
CREATE POLICY index_active_spec ON public.project_specs FOR INSERT TO ghosty_worker
  WITH CHECK (EXISTS (SELECT FROM public.projects p WHERE p.id = project_id AND p.deleting_at IS NULL));
CREATE POLICY prune_expired_usage ON public.ai_usage FOR DELETE TO ghosty_worker
  USING (active_until <= now() AND reserved_at < date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
    AND NOT EXISTS (SELECT FROM public.projects p WHERE p.id = project_id));
