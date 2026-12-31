import { boolean, string } from "@superset/cli-framework";
import { formatISO } from "date-fns";
import { command } from "../../../lib/command";
import { readAccountLabels } from "../../../lib/fork/agent-choice";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { localOption } from "../shared";

/** Agents whose own login the app keeps apart from the accounts. */
const WITH_ACCOUNTS = ["claude", "codex"];

export default command({
	description:
		"List the accounts of the agents, with the used part of each limit and when it starts again",
	options: {
		agent: string().desc("Only the accounts of this agent, such as claude"),
		refresh: boolean().desc("Read the limits again now"),
		...localOption,
	},
	run: async ({ ctx, options }) => {
		const client = await resolveHostClient(ctx, {});
		const [rows, names] = await Promise.all([
			client.usage.quota.query({
				isolated: true,
				forceRefresh: options.refresh ?? undefined,
			}),
			readAccountLabels(client),
		]);
		const accounts = rows
			.filter(({ agent }) => !options.agent || agent === options.agent)
			.filter(
				({ agent, selection }) => selection || !WITH_ACCOUNTS.includes(agent),
			)
			.map((row) => ({
				agent: row.agent,
				account:
					names.get(row.selection ?? "") ??
					row.label ??
					row.email ??
					row.sourceLabel,
				isDefault: row.isDefault,
				plan: row.plan,
				paidByUse: row.credentialKind === "api_key",
				state: row.status,
				limits: row.windows.map((window) => ({
					name: window.label,
					usedPercent: Math.round(window.usedPercent),
					startsAgainAt: window.resetsAt && formatISO(window.resetsAt),
				})),
			}));
		return {
			data: accounts,
			message:
				accounts
					.map((account) =>
						[
							account.agent,
							`${account.account}${account.isDefault ? " (default)" : ""}`,
							...(account.state === "ok" ? [] : [account.state]),
							...account.limits.map(
								({ name, usedPercent }) => `${name} ${usedPercent}% used`,
							),
						].join("  "),
					)
					.join("\n") || "No accounts.",
		};
	},
});
