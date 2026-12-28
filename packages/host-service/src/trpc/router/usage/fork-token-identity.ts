import { createHash } from "node:crypto";
import { basename } from "node:path";
import { localClaudeLabel, localClaudeToken } from "./local-claude-token";

/** A token does not tell whose it is: its folder stands for the account, its label for the email. */
export async function forkTokenIdentity(agent: string, directory: string) {
	if (agent !== "claude" || !(await localClaudeToken(directory))) return null;
	return {
		identity: createHash("sha256")
			.update(JSON.stringify(["claude-token", directory]))
			.digest("hex"),
		email: (await localClaudeLabel(directory)) || basename(directory),
	};
}
