import { number, positional, string } from "@superset/cli-framework";
import { formatISO } from "date-fns";
import { command } from "../../../lib/command";
import { readAccountLabels } from "../../../lib/fork/agent-choice";
import { pick } from "../../../lib/fork/pick";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { placeOptions, readWorkspace } from "../shared";

const TITLE_LENGTH = 160;

const short = (text: string | null) =>
	text?.replace(/\s+/g, " ").trim().slice(0, TITLE_LENGTH) || null;

export default command({
	description:
		"Find the chats of a project on this computer, also those started in a terminal or in a deleted worktree. Newest first",
	args: [
		positional("text").desc(
			"Words of the title, of the first message or of the branch",
		),
	],
	options: {
		project: string().desc(
			"Project, by name or ID (default: the one of the workspace)",
		),
		agent: string().desc("Only the chats of this agent, such as codex"),
		limit: number().int().min(1).max(200).default(20).desc("How many chats"),
		...placeOptions,
	},
	run: async ({ ctx, args, options }) => {
		const client = await resolveHostClient(ctx, {});
		const place = options.project
			? {
					projectId: pick(
						await client.project.list.query(),
						options.project,
						"project",
						(project) => [project.name],
					).id,
				}
			: {
					workspaceId: readWorkspace(
						options,
						"Pass --project with the name of a project",
					),
				};
		const [found, accounts] = await Promise.all([
			client.sessionTransfer.externalSessions.query(place),
			readAccountLabels(client),
		]);
		const words = ((args.text as string | undefined) ?? "")
			.toLowerCase()
			.split(/\s+/)
			.filter(Boolean);
		const chats = found
			.filter(({ agent }) => !options.agent || agent.startsWith(options.agent))
			.filter((chat) => {
				const text = [
					chat.sessionId,
					chat.title,
					chat.preview,
					chat.gitBranch,
					chat.cwd,
				]
					.join(" ")
					.toLowerCase();
				return words.every((word) => text.includes(word));
			})
			.slice(0, options.limit)
			.map((chat) => ({
				id: chat.sessionId,
				agent: chat.agent,
				account: chat.accountSelection
					? (accounts.get(chat.accountSelection) ?? "account that is gone")
					: "CLI login",
				title: short(chat.title ?? chat.preview),
				updatedAt: formatISO(chat.updatedAt ?? chat.timestamp),
				branch: chat.gitBranch,
				folder: chat.folder,
				workspaceId: chat.workspaceId,
				isOpen: chat.terminalId !== null,
			}));
		return {
			data: chats,
			message:
				chats
					.map((chat) =>
						[
							chat.id,
							chat.updatedAt.slice(0, 16).replace("T", " "),
							chat.agent,
							chat.title ?? "(no title)",
							...(chat.isOpen ? ["open"] : []),
						].join("  "),
					)
					.join("\n") || "No chats.",
		};
	},
});
