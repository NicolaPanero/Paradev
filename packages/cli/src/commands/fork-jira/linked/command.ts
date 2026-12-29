import { CLIError } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { jiraHost, jiraOptions } from "../shared";

const { workspace, local } = jiraOptions;

export default command({
	description: "List the Jira issues linked to a workspace",
	options: { workspace, local },
	run: async ({ ctx, options }) => {
		const { client, place } = await jiraHost(ctx, options);
		if (!place.workspaceId)
			throw new CLIError("No workspace", "Pass --workspace");
		const issues = await client.forkTasks.agentLinkedIssues.query({
			workspaceId: place.workspaceId,
		});
		return {
			data: issues,
			message:
				issues.map((issue) => `${issue.key}  ${issue.title}`).join("\n") ||
				"No Jira issue is linked to this workspace.",
		};
	},
});
