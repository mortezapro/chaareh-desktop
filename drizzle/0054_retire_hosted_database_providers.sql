UPDATE apps SET database_needs_reconnect = 1
WHERE supabase_project_id IS NOT NULL OR neon_project_id IS NOT NULL;
--> statement-breakpoint
UPDATE apps SET supabase_project_id = NULL, supabase_parent_project_id = NULL,
supabase_organization_slug = NULL, supabase_test_user_id = NULL,
neon_project_id = NULL, neon_development_branch_id = NULL,
neon_preview_branch_id = NULL, neon_active_branch_id = NULL,
neon_test_branch_id = NULL, neon_production_auth_cookie_secret = NULL,
neon_development_auth_cookie_secret = NULL, selected_database_branch_type = NULL;
