BEGIN;
-- Single-column indexes use the same names as Directus schema application.
-- Old equivalent names are removed only after the replacement exists.
CREATE INDEX IF NOT EXISTS instance_template_id_index ON public.instance (template_id);
DROP INDEX IF EXISTS public.idx_instance_template;
CREATE INDEX IF NOT EXISTS instance_template_raw_schema_version_id_index ON public.instance (template_raw_schema_version_id);
DROP INDEX IF EXISTS public.idx_instance_schema_version;
CREATE INDEX IF NOT EXISTS instance_created_by_index ON public.instance (created_by);
DROP INDEX IF EXISTS public.idx_instance_created_by;
CREATE INDEX IF NOT EXISTS instance_date_created_index ON public.instance (date_created);
DROP INDEX IF EXISTS public.idx_instance_date_created;
CREATE INDEX IF NOT EXISTS instance_is_closed_index ON public.instance (is_closed);
DROP INDEX IF EXISTS public.idx_instance_is_closed;
CREATE INDEX IF NOT EXISTS user_group_member_directus_user_id_index ON public.user_group_member (directus_user_id);
DROP INDEX IF EXISTS public.idx_group_member_user;
CREATE INDEX IF NOT EXISTS user_group_member_workflow_user_group_id_index ON public.user_group_member (workflow_user_group_id);
DROP INDEX IF EXISTS public.idx_group_member_group;
CREATE INDEX IF NOT EXISTS department_member_directus_user_id_index ON public.department_member (directus_user_id);
DROP INDEX IF EXISTS public.idx_dept_member_user;
CREATE INDEX IF NOT EXISTS department_member_workflow_department_id_index ON public.department_member (workflow_department_id);
DROP INDEX IF EXISTS public.idx_dept_member_dept;
CREATE INDEX IF NOT EXISTS project_member_directus_user_id_index ON public.project_member (directus_user_id);
DROP INDEX IF EXISTS public.idx_project_member_user;
CREATE INDEX IF NOT EXISTS project_member_workflow_project_id_index ON public.project_member (workflow_project_id);
DROP INDEX IF EXISTS public.idx_project_member_project;
CREATE INDEX IF NOT EXISTS assignment_preset_template_id_index ON public.assignment_preset (template_id);
DROP INDEX IF EXISTS public.assignment_preset_template_id_idx;
CREATE INDEX IF NOT EXISTS assignment_preset_owner_user_id_index ON public.assignment_preset (owner_user_id);
DROP INDEX IF EXISTS public.assignment_preset_owner_user_id_idx;
CREATE INDEX IF NOT EXISTS instance_comment_author_user_id_index ON public.instance_comment (author_user_id);
DROP INDEX IF EXISTS public.instance_comment_author_user_id_idx;
CREATE INDEX IF NOT EXISTS saml_login_audit_occurred_at_index ON public.saml_login_audit (occurred_at);
DROP INDEX IF EXISTS public.saml_login_audit_occurred_at_idx;
CREATE INDEX IF NOT EXISTS saml_login_audit_outcome_index ON public.saml_login_audit (outcome);
DROP INDEX IF EXISTS public.saml_login_audit_outcome_idx;
CREATE INDEX IF NOT EXISTS saml_login_audit_eppn_index ON public.saml_login_audit (eppn);
DROP INDEX IF EXISTS public.saml_login_audit_eppn_idx;

-- Composite indexes cannot be expressed in a Directus snapshot.
CREATE UNIQUE INDEX IF NOT EXISTS uq_group_member_pair ON public.user_group_member (directus_user_id, workflow_user_group_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_dept_member_pair ON public.department_member (directus_user_id, workflow_department_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_project_member_pair ON public.project_member (directus_user_id, workflow_project_id);
CREATE INDEX IF NOT EXISTS instance_comment_instance_id_created_idx ON public.instance_comment (instance_id, date_created);
CREATE UNIQUE INDEX IF NOT EXISTS instance_view_instance_user_uidx ON public.instance_view (instance_id, user_id);
COMMIT;
