import { boolean, positional, string } from "@superset/cli-framework";
import { readPublicEnv } from "@superset/shared/public-env";
import type { CliContext } from "../../lib/command";
import { resolveHostClient } from "../../lib/resolve-host-client";

export { readFields, readText } from "../../lib/fork/read-text";

export const issueArg = positional("issue")
	.required()
	.desc("Issue key, such as APP-12, or its link");

export const jiraOptions = {
	site: string().desc("Jira site, when more than one is connected"),
	workspace: string().desc("Workspace ID (default: this one)"),
	local: boolean().desc("The account is on this machine (always the case)"),
};

export const fieldOption = {
	field: string()
		.variadic()
		.desc('A field that Jira asks for, as "Name=Value". Repeatable'),
};

/** The host with the Jira account, and where the command runs. */
export async function jiraHost(
	ctx: CliContext,
	options: { site?: string | null; workspace?: string | null },
) {
	return {
		client: await resolveHostClient(ctx, {}),
		place: {
			site: options.site ?? undefined,
			workspaceId:
				options.workspace ?? readPublicEnv("WORKSPACE_ID") ?? undefined,
		},
	};
}

export const issueLine = (issue: {
	key: string;
	status: string;
	title: string;
}) => `${issue.key}  ${issue.status}  ${issue.title}`;
