import { boolean } from "@superset/cli-framework";
import { forkOpenToAgents } from "@superset/shared/fork-integrations";
import { command } from "../../../lib/command";
import { accountName } from "../../../lib/fork/host-lists";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { localOption } from "../shared";

export default command({
	description:
		"Show the connected services, what agents can use, the versions of the agents and the MCP servers",
	options: {
		check: boolean().desc("Look for new versions of the agents now"),
		...localOption,
	},
	run: async ({ ctx, options }) => {
		const client = await resolveHostClient(ctx, {});
		const [{ connections }, tools, { servers }, attachments] =
			await Promise.all([
				client.forkConnections.list.query(),
				client.forkAgentCli.status.query({
					force: options.check ?? undefined,
				}),
				client.forkMcp.list.query(),
				client.forkAttachments.retention.query(),
			]);
		const data = {
			connections: connections
				.filter(({ enabled }) => enabled)
				.map((account) => ({
					service: account.provider,
					name: accountName(account),
					isDefault: account.isDefault ?? false,
					agentsCanUseIt: forkOpenToAgents(account),
					...(account.error ? { problem: account.error } : {}),
				})),
			agents: tools.agents
				.filter(({ installed }) => installed)
				.map((agent) => ({
					agent: agent.id,
					installed: agent.installed,
					latest: agent.latest,
					canUpdate: agent.newer && agent.command !== null,
				})),
			dailyVersionCheck: tools.enabled,
			...(tools.enabled || options.check
				? {}
				: {
						note: "The daily check of the agents is off. Pass --check to see their versions",
					}),
			mcpServers: servers.map(({ name, enabled }) => ({ name, on: enabled })),
			attachmentsKeptForDays: attachments.days || null,
		};
		return {
			data,
			message: [
				"Connections",
				...(data.connections.length
					? data.connections.map(
							(item) =>
								`  ${item.service}  ${item.name}  ${item.agentsCanUseIt ? "open to agents" : "closed to agents"}`,
						)
					: ["  none"]),
				"Agents",
				...data.agents.map(
					(item) =>
						`  ${item.agent}  ${item.installed}${item.canUpdate ? `  (${item.latest} is out)` : ""}`,
				),
				...(data.note ? [`  ${data.note}`] : []),
				"MCP servers",
				...(data.mcpServers.length
					? data.mcpServers.map(
							(item) => `  ${item.name}  ${item.on ? "on" : "off"}`,
						)
					: ["  none"]),
				data.attachmentsKeptForDays
					? `Attachments are kept for ${data.attachmentsKeptForDays} days`
					: "Attachments are never deleted",
			].join("\n"),
		};
	},
});
