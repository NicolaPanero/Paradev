import { boolean, CLIError, string } from "@superset/cli-framework";
import {
	type ForkFlowDraft,
	forkNewDraft,
	forkRunsPerDay,
} from "@superset/shared/fork-integrations";
import { command } from "../../../lib/command";
import {
	applyFlowOptions,
	flowOptions,
	flowRequest,
	kindOf,
	readLanguage,
	TRIGGERS,
} from "../../../lib/fork/flow-options";
import {
	accountsOf,
	type HostLists,
	readHostLists,
	readRepositories,
} from "../../../lib/fork/host-lists";
import type { HostServiceClient } from "../../../lib/host-target";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { currentWorkspaceProjectId } from "../../workspaces/create/currentWorkspaceProjectId";
import { automationLine, showAutomation } from "../shared";

/** What the user must know about an automation that works as they asked. */
async function noteOf(
	client: HostServiceClient,
	lists: HostLists,
	{ kind, schedule, steps, botId, projectId }: ForkFlowDraft,
): Promise<string | undefined> {
	if (botId) return undefined;
	if (kind === "schedule")
		return `Each run makes a new workspace, ${forkRunsPerDay(schedule.entries)} on a full day.`;
	if (!steps || steps.pull_request === "off") return undefined;
	const repository = (await readRepositories(client)).get(projectId);
	if (!repository)
		return "This project is not on GitHub or Bitbucket, so its flows stop before the pull request.";
	return repository.provider === "bitbucket" &&
		!accountsOf(lists, "bitbucket").length
		? "Bitbucket is not connected, so the flows of this project stop before the pull request. The user connects it in Settings > Fork Settings > Connections."
		: undefined;
}

export default command({
	description:
		"Create a flow, a schedule or another automation, and turn it on",
	options: {
		on: string()
			.enum(...TRIGGERS)
			.required()
			.desc("What starts it"),
		...flowOptions,
		off: boolean().desc("Leave it off"),
	},
	run: async ({ ctx, options }) => {
		const kind = kindOf(options.on);
		if (kind === "schedule" && !options.when?.length)
			throw new CLIError("No schedule", "Pass --when");
		const client = await resolveHostClient(ctx, {});
		const lists = await readHostLists(client);
		const project =
			options.project ??
			(options.bot ? undefined : await currentWorkspaceProjectId(client));
		const draft = await applyFlowOptions(
			client,
			lists,
			forkNewDraft(kind, { hasJira: false }),
			{ ...options, project },
		);
		const { id } = await client.forkTasks.automationCreate.mutate(
			await flowRequest(
				client,
				lists,
				draft,
				readLanguage(options.language, null),
			),
		);
		if (!options.off && kind !== "manual")
			await client.forkTasks.automationEnable
				.mutate({ id, enabled: true })
				.catch((error: Error) => {
					throw new CLIError(
						`The automation is saved but still off: ${error.message}`,
						`Turn it on with: paradev fork-flows resume ${id}`,
					);
				});
		const automation = await showAutomation(client, lists, id);
		const note = await noteOf(client, lists, {
			...draft,
			projectId: automation.projectId,
		});
		return {
			data: { ...automation, note },
			message: [automationLine(automation), ...(note ? [note] : [])].join("\n"),
		};
	},
});
