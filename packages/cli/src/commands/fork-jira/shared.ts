import { readFileSync } from "node:fs";
import { boolean, CLIError, positional, string } from "@superset/cli-framework";
import { readPublicEnv } from "@superset/shared/public-env";
import type { CliContext } from "../../lib/command";
import { resolveHostClient } from "../../lib/resolve-host-client";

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

/** Text from an option, from a file, or from stdin when the file is `-`. */
export function readText(
	text: string | null | undefined,
	file: string | null | undefined,
): string | undefined {
	if (text != null) return text;
	if (file == null) return undefined;
	return readFileSync(file === "-" ? 0 : file, "utf-8");
}

export function readFields(
	entries: string[] | null | undefined,
): Record<string, string> | undefined {
	if (!entries?.length) return undefined;
	return Object.fromEntries(
		entries.map((entry) => {
			const split = entry.indexOf("=");
			if (split < 1)
				throw new CLIError(
					`"${entry}" is not a field`,
					'Pass --field "Name=Value"',
				);
			return [entry.slice(0, split).trim(), entry.slice(split + 1)];
		}),
	);
}

export const issueLine = (issue: {
	key: string;
	status: string;
	title: string;
}) => `${issue.key}  ${issue.status}  ${issue.title}`;
