import {
	boolean,
	CLIError,
	number,
	positional,
	string,
} from "@superset/cli-framework";
import { readPublicEnv } from "@superset/shared/public-env";
import type { CliContext } from "../../lib/command";
import { readText } from "../../lib/fork/read-text";
import { resolveHostClient } from "../../lib/resolve-host-client";

export const pullRequestArg = positional("number").desc(
	"Pull request number (default: the one of the workspace)",
);
export const commentArg = positional("comment")
	.required()
	.desc("Comment ID (see: fork-prs comments)");

export const placeOptions = {
	workspace: string().desc("Workspace ID (default: this one)"),
	local: boolean().desc("The account is on this machine (always the case)"),
};
export const pullRequestOption = {
	pr: number()
		.int()
		.min(1)
		.desc("Pull request number (default: the one of the workspace)"),
};
export const bodyOptions = {
	body: string().desc("Text, in Markdown"),
	bodyFile: string().desc("File with the text, or - for stdin"),
};

export function readBody(options: {
	body?: string | null;
	bodyFile?: string | null;
}): string {
	const body = readText(options.body, options.bodyFile)?.trim();
	if (!body) throw new CLIError("No text", "Pass --body or --body-file");
	return body;
}

function readNumber(value: unknown): number | undefined {
	if (value == null) return undefined;
	const number = Number(String(value).replace(/^#/, ""));
	if (!Number.isInteger(number) || number < 1)
		throw new CLIError(
			`"${value}" is not a pull request number`,
			"Pass a number, such as 12",
		);
	return number;
}

/** The host with the account, and the pull request that the command is about. */
export async function pullRequestHost(
	ctx: CliContext,
	options: { workspace?: string | null },
	number?: unknown,
) {
	const workspaceId = options.workspace ?? readPublicEnv("WORKSPACE_ID");
	if (!workspaceId)
		throw new CLIError(
			"No workspace",
			"Run it in a workspace, or pass --workspace",
		);
	return {
		client: await resolveHostClient(ctx, {}),
		place: { workspaceId, number: readNumber(number) },
	};
}

export const pullRequestLine = (pr: {
	number: number;
	state: string;
	title: string;
	from: string;
	into: string;
}) => `#${pr.number}  ${pr.state}  ${pr.title}  (${pr.from} -> ${pr.into})`;
