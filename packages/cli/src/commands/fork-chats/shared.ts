import { boolean, CLIError, string } from "@superset/cli-framework";
import { readPublicEnv } from "@superset/shared/public-env";

export const placeOptions = {
	workspace: string().desc("Workspace ID (default: this one)"),
	local: boolean().desc("The chats are on this machine (always the case)"),
};

export function readWorkspace(
	options: { workspace?: string | null },
	hint: string,
): string {
	const workspaceId = options.workspace ?? readPublicEnv("WORKSPACE_ID");
	if (!workspaceId) throw new CLIError("No workspace", hint);
	return workspaceId;
}
