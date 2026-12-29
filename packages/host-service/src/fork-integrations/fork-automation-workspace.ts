import {
	FORK_AUTOMATION_TAG,
	type ForkTaskLink,
} from "@superset/shared/fork-integrations";
import { workspacesRouter } from "../trpc/router/workspaces/workspaces";
import type { HostServiceContext } from "../types";
import { getLocalWorkspace } from "../workspaces/local-workspace-store";
import {
	type ForkAutomationRule,
	forkAutomationWorkspaceTags,
} from "./fork-automation-sources";
import { forkLinkTask } from "./fork-jira-workflow";

export function forkAutomationSlug(value: string): string {
	return (
		value
			.normalize("NFKD")
			.replace(/[\u0300-\u036f]/g, "")
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-|-$/g, "")
			.slice(0, 40)
			.replace(/-$/, "") || "run"
	);
}

/**
 * The workspace an automation runs in, made when it is not there yet. An issue
 * run again gets the workspace that already has its branch, so use the
 * returned ID.
 */
export async function forkAutomationWorkspace(
	ctx: HostServiceContext,
	rule: ForkAutomationRule,
	input: {
		id: string;
		name: string;
		branch: string;
		task: ForkTaskLink | null;
	},
): Promise<string> {
	const existing = getLocalWorkspace(ctx.db, input.id);
	if (existing?.archivedAt)
		throw new Error("The workspace for this run is archived");
	if (existing) return existing.id;
	const { workspace } = await workspacesRouter.createCaller(ctx).create({
		id: input.id,
		projectId: rule.projectId,
		name: input.name,
		branch: input.branch,
		tags: forkAutomationWorkspaceTags(rule) ?? [FORK_AUTOMATION_TAG],
	});
	if (input.task) forkLinkTask(ctx, workspace.id, input.task);
	return workspace.id;
}
