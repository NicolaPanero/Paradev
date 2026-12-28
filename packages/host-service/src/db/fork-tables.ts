const FORK_TABLES_SQL = `
CREATE TABLE IF NOT EXISTS fork_project_groups (
 project_id text PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 created_at integer NOT NULL
);
CREATE TABLE IF NOT EXISTS project_folders (
 id text PRIMARY KEY NOT NULL,
 project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 path text NOT NULL, position integer DEFAULT 0 NOT NULL,
 isolate_in_worktrees integer DEFAULT true NOT NULL, created_at integer NOT NULL
);
CREATE INDEX IF NOT EXISTS project_folders_project_id_idx ON project_folders (project_id);
CREATE UNIQUE INDEX IF NOT EXISTS project_folders_project_path_unique ON project_folders (project_id, path);
CREATE TABLE IF NOT EXISTS workspace_folder_worktrees (
 workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 folder_id text NOT NULL REFERENCES project_folders(id) ON DELETE CASCADE,
 worktree_path text NOT NULL, branch text NOT NULL, created_at integer NOT NULL,
 PRIMARY KEY(workspace_id, folder_id)
);
CREATE TABLE IF NOT EXISTS fork_jira_automations (
 id text PRIMARY KEY NOT NULL, scope text NOT NULL, connection_id text NOT NULL,
 project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 name text NOT NULL, jql text NOT NULL, agent text NOT NULL, prompt text NOT NULL,
 enabled integer NOT NULL DEFAULT 0, initialized integer NOT NULL DEFAULT 0,
 checked_at integer, error text
);
CREATE TABLE IF NOT EXISTS fork_jira_automation_launches (
 rule_id text PRIMARY KEY NOT NULL REFERENCES fork_jira_automations(id) ON DELETE CASCADE,
 surface text NOT NULL, model text, account_selection text, effort text
);
CREATE TABLE IF NOT EXISTS fork_jira_automation_runs (
 rule_id text NOT NULL REFERENCES fork_jira_automations(id) ON DELETE CASCADE,
 task_id text NOT NULL, task_key text NOT NULL, workspace_id text, error text,
 created_at integer NOT NULL, PRIMARY KEY(rule_id, task_id)
);
CREATE TABLE IF NOT EXISTS fork_jira_status_mappings (
 scope text NOT NULL, connection_id text NOT NULL, project_key text NOT NULL,
 progress_status_id text, review_status_id text,
 PRIMARY KEY(scope, connection_id, project_key)
);
CREATE TABLE IF NOT EXISTS fork_jira_worklog_ops (
 id text PRIMARY KEY NOT NULL, scope text NOT NULL, connection_id text NOT NULL,
 issue_key text NOT NULL, started text NOT NULL, seconds integer NOT NULL,
 comment text, state text NOT NULL, worklog_id text, created_at integer NOT NULL
);
CREATE TABLE IF NOT EXISTS fork_automation_rule_options (
 rule_id text PRIMARY KEY NOT NULL REFERENCES fork_jira_automations(id) ON DELETE CASCADE,
 source_kind text NOT NULL DEFAULT 'jira', source_config text NOT NULL DEFAULT '{}',
 refire text NOT NULL DEFAULT 'never', catchup_minutes integer NOT NULL DEFAULT 120,
 verify_command text, retry_limit integer NOT NULL DEFAULT 3, target_limit integer,
 paused_reason text, failures integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS fork_automation_settings (
 scope text PRIMARY KEY NOT NULL, max_running integer NOT NULL DEFAULT 2,
 max_per_project integer NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS fork_automation_seen (
 rule_id text NOT NULL REFERENCES fork_jira_automations(id) ON DELETE CASCADE,
 item_key text NOT NULL, created_at integer NOT NULL, PRIMARY KEY(rule_id, item_key)
);
CREATE TABLE IF NOT EXISTS fork_automation_attempts (
 id text PRIMARY KEY NOT NULL,
 rule_id text NOT NULL REFERENCES fork_jira_automations(id) ON DELETE CASCADE,
 event_key text NOT NULL, target text, title text NOT NULL, url text,
 prompt text NOT NULL, workspace_id text, terminal_id text,
 state text NOT NULL, previous_attempt_id text, retry_count integer NOT NULL DEFAULT 0,
 next_attempt_at integer, manual integer NOT NULL DEFAULT 0,
 error text, verify_output text, created_at integer NOT NULL, updated_at integer NOT NULL
);
CREATE INDEX IF NOT EXISTS fork_automation_attempts_rule ON fork_automation_attempts(rule_id, created_at);
CREATE INDEX IF NOT EXISTS fork_automation_attempts_state ON fork_automation_attempts(state);
CREATE INDEX IF NOT EXISTS fork_automation_attempts_terminal ON fork_automation_attempts(terminal_id);
CREATE TABLE IF NOT EXISTS fork_flow_runs (
 id text PRIMARY KEY NOT NULL,
 rule_id text NOT NULL REFERENCES fork_jira_automations(id) ON DELETE CASCADE,
 event_key text NOT NULL, target text, title text NOT NULL, url text,
 state text NOT NULL, step text NOT NULL, data text NOT NULL,
 workspace_id text, attempt_id text, ticket_id text,
 reason text, detail text, created_at integer NOT NULL, updated_at integer NOT NULL
);
CREATE INDEX IF NOT EXISTS fork_flow_runs_rule ON fork_flow_runs(rule_id, created_at);
CREATE INDEX IF NOT EXISTS fork_flow_runs_state ON fork_flow_runs(state);
CREATE TABLE IF NOT EXISTS fork_bots (
 id text PRIMARY KEY NOT NULL, scope text NOT NULL, name text NOT NULL, face text NOT NULL,
 role text NOT NULL, agent text NOT NULL, worker text, project_ids text NOT NULL,
 language text, max_wakes integer NOT NULL, max_work integer NOT NULL,
 paused integer NOT NULL DEFAULT 0, paused_reason text,
 workspace_id text, session_id text, terminal_id text,
 fresh_chat integer NOT NULL DEFAULT 0, handover text, handover_at integer, memory text,
 failures integer NOT NULL DEFAULT 0, retry_at integer,
 last_reply text, last_active_at integer, context_used integer, context_size integer,
 wakes integer NOT NULL DEFAULT 0, wakes_on text,
 created_at integer NOT NULL, updated_at integer NOT NULL
);
CREATE TABLE IF NOT EXISTS fork_bot_approvals (
 id text PRIMARY KEY NOT NULL, bot_id text NOT NULL REFERENCES fork_bots(id) ON DELETE CASCADE,
 project_id text NOT NULL, title text NOT NULL, prompt text NOT NULL,
 generation integer NOT NULL, state text NOT NULL, created_at integer NOT NULL, updated_at integer NOT NULL
);
CREATE INDEX IF NOT EXISTS fork_bot_approvals_bot ON fork_bot_approvals(bot_id, state);
CREATE TABLE IF NOT EXISTS fork_bot_events (
 id text PRIMARY KEY NOT NULL,
 bot_id text NOT NULL REFERENCES fork_bots(id) ON DELETE CASCADE,
 source text NOT NULL, rule_id text, target text, title text NOT NULL, url text,
 text text NOT NULL, data text, state text NOT NULL, manual integer NOT NULL DEFAULT 0,
 tries integer NOT NULL DEFAULT 0, error text,
 created_at integer NOT NULL, delivered_at integer, updated_at integer NOT NULL
);
CREATE INDEX IF NOT EXISTS fork_bot_events_bot ON fork_bot_events(bot_id, state, created_at);
CREATE TABLE IF NOT EXISTS fork_bot_questions (
 id text PRIMARY KEY NOT NULL,
 bot_id text NOT NULL REFERENCES fork_bots(id) ON DELETE CASCADE,
 question text NOT NULL, options text NOT NULL, state text NOT NULL, answer text,
 created_at integer NOT NULL, updated_at integer NOT NULL
);
CREATE INDEX IF NOT EXISTS fork_bot_questions_bot ON fork_bot_questions(bot_id, state);
CREATE TABLE IF NOT EXISTS fork_bot_work (
 id text PRIMARY KEY NOT NULL,
 bot_id text NOT NULL REFERENCES fork_bots(id) ON DELETE CASCADE,
 title text NOT NULL, project_id text NOT NULL, branch text,
 workspace_id text, session_id text, terminal_id text,
 state text NOT NULL, summary text, asked_at integer NOT NULL,
 created_at integer NOT NULL, updated_at integer NOT NULL
);
CREATE INDEX IF NOT EXISTS fork_bot_work_bot ON fork_bot_work(bot_id, state);
CREATE TABLE IF NOT EXISTS fork_bot_worktrees (workspace_id text PRIMARY KEY NOT NULL);
CREATE TABLE IF NOT EXISTS fork_agent_cli_updates (
 agent text PRIMARY KEY NOT NULL, checked_at integer NOT NULL,
 latest text, snoozed_until integer
);
CREATE TABLE IF NOT EXISTS fork_agent_cli_settings (
 scope text PRIMARY KEY NOT NULL, enabled integer NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS fork_timesheet_settings (
 scope text NOT NULL, connection_id text NOT NULL, settings text NOT NULL,
 PRIMARY KEY(scope, connection_id)
);
CREATE TABLE IF NOT EXISTS fork_timesheet_proposals (
 id text PRIMARY KEY NOT NULL, scope text NOT NULL, connection_id text NOT NULL,
 data text NOT NULL, created_at integer NOT NULL
);
CREATE TABLE IF NOT EXISTS fork_integration_settings (
 scope text PRIMARY KEY NOT NULL, broker_url text NOT NULL
);
CREATE TABLE IF NOT EXISTS fork_integration_connections (
 id text NOT NULL, scope text NOT NULL, provider text NOT NULL,
 metadata text NOT NULL, secret text, PRIMARY KEY(scope, id)
);
CREATE INDEX IF NOT EXISTS fork_integration_connections_scope ON fork_integration_connections(scope);
CREATE TABLE IF NOT EXISTS fork_integration_bindings (
 scope text NOT NULL, project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 repository text NOT NULL, connection_id text NOT NULL, remote text NOT NULL,
 PRIMARY KEY(scope, project_id)
);
CREATE TABLE IF NOT EXISTS fork_external_task_links (
 scope text NOT NULL, workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 task_key text NOT NULL, task text NOT NULL, PRIMARY KEY(scope, workspace_id, task_key)
);
CREATE TABLE IF NOT EXISTS fork_workspace_pull_requests (
 scope text NOT NULL, workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 pull_request text NOT NULL, PRIMARY KEY(scope, workspace_id)
);
CREATE TABLE IF NOT EXISTS chat_quota_recovery (
 workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 terminal_id text NOT NULL, switch_accounts integer NOT NULL, resume_at_reset integer NOT NULL,
 has_selection integer NOT NULL, native_session_id text, account_selection text, updated_at integer NOT NULL,
 PRIMARY KEY(workspace_id,terminal_id)
);
CREATE TABLE IF NOT EXISTS \`agent_account_aliases\` (
	\`agent\` text NOT NULL,
	\`selection\` text NOT NULL,
	\`label\` text NOT NULL,
	PRIMARY KEY(\`agent\`, \`selection\`)
);
CREATE TABLE IF NOT EXISTS \`session_lineage_nodes\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`organization_id\` text NOT NULL,
	\`workspace_id\` text NOT NULL,
	\`agent\` text NOT NULL,
	\`session_id\` text NOT NULL,
	\`store_root\` text NOT NULL,
	\`reference\` text NOT NULL,
	\`cwd\` text NOT NULL,
	\`config_id\` text NOT NULL,
	\`label\` text NOT NULL,
	\`profile_override\` text,
	\`last_terminal_id\` text,
	\`created_at\` integer NOT NULL,
	FOREIGN KEY (\`workspace_id\`) REFERENCES \`workspaces\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
CREATE UNIQUE INDEX IF NOT EXISTS \`session_lineage_nodes_native_idx\` ON \`session_lineage_nodes\` (\`organization_id\`,\`workspace_id\`,\`agent\`,\`session_id\`,\`store_root\`);
CREATE TABLE IF NOT EXISTS \`session_lineage_edges\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`organization_id\` text NOT NULL,
	\`workspace_id\` text NOT NULL,
	\`source_node_id\` text NOT NULL,
	\`target_node_id\` text NOT NULL,
	\`provider\` text NOT NULL,
	\`warnings\` text NOT NULL,
	\`created_at\` integer NOT NULL,
	FOREIGN KEY (\`workspace_id\`) REFERENCES \`workspaces\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`source_node_id\`) REFERENCES \`session_lineage_nodes\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`target_node_id\`) REFERENCES \`session_lineage_nodes\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
CREATE INDEX IF NOT EXISTS \`session_lineage_edges_workspace_idx\` ON \`session_lineage_edges\` (\`organization_id\`,\`workspace_id\`,\`created_at\`,\`id\`);
CREATE INDEX IF NOT EXISTS \`session_lineage_edges_source_idx\` ON \`session_lineage_edges\` (\`source_node_id\`);
CREATE INDEX IF NOT EXISTS \`session_lineage_edges_target_idx\` ON \`session_lineage_edges\` (\`target_node_id\`);
CREATE TABLE IF NOT EXISTS \`background_chats\` (
	\`terminal_id\` text PRIMARY KEY NOT NULL,
	\`workspace_id\` text NOT NULL,
	\`title\` text NOT NULL,
	\`pane_data\` text NOT NULL,
	\`parked_at\` integer NOT NULL,
	FOREIGN KEY (\`workspace_id\`) REFERENCES \`workspaces\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
CREATE INDEX IF NOT EXISTS \`background_chats_workspace_idx\` ON \`background_chats\` (\`workspace_id\`,\`parked_at\`);
`;

/** Creates the tables in fork-schema.ts. Runs after upstream migrations. */
const FORK_ADDED_COLUMNS = [
	"ALTER TABLE fork_bots ADD COLUMN max_requests integer NOT NULL DEFAULT 200",
	"ALTER TABLE fork_bots ADD COLUMN requests integer NOT NULL DEFAULT 0",
	"ALTER TABLE fork_bots ADD COLUMN requests_on text",
	"ALTER TABLE fork_bots ADD COLUMN profile text NOT NULL DEFAULT 'developer'",
	"ALTER TABLE fork_bots ADD COLUMN read_only_projects text NOT NULL DEFAULT '[]'",
	"ALTER TABLE fork_bots ADD COLUMN max_delegations integer NOT NULL DEFAULT 10",
	"ALTER TABLE fork_bots ADD COLUMN max_minutes integer NOT NULL DEFAULT 60",
	"ALTER TABLE fork_bots ADD COLUMN stopped integer NOT NULL DEFAULT 0",
	"ALTER TABLE fork_bots ADD COLUMN generation integer NOT NULL DEFAULT 0",
	"ALTER TABLE fork_jira_status_mappings ADD COLUMN events text",
	"ALTER TABLE fork_external_task_links ADD COLUMN open_pr_url text",
	"ALTER TABLE fork_jira_automation_launches ADD COLUMN effort text",
	"ALTER TABLE fork_agent_cli_updates ADD COLUMN snoozed_version text",
	"ALTER TABLE fork_automation_attempts ADD COLUMN jira_move text",
	"ALTER TABLE fork_automation_attempts ADD COLUMN flow_run_id text",
	"ALTER TABLE fork_automation_attempts ADD COLUMN flow_task text",
	"ALTER TABLE fork_automation_attempts ADD COLUMN continue_terminal_id text",
	"ALTER TABLE fork_automation_rule_options ADD COLUMN flow text",
	"ALTER TABLE fork_jira_automation_launches ADD COLUMN ultracode integer",
	"ALTER TABLE fork_automation_rule_options ADD COLUMN bot_id text",
];

export function ensureForkTables(sqlite: { exec(sql: string): unknown }): void {
	sqlite.exec(FORK_TABLES_SQL);
	for (const statement of FORK_ADDED_COLUMNS) {
		try {
			sqlite.exec(statement);
		} catch (error) {
			if (!String(error).includes("duplicate column")) throw error;
		}
	}
}
