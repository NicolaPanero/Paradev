import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { localOption } from "../shared";

const MB = 1024 * 1024;

export default command({
	description:
		"Show the worktrees of archived workspaces that can go, and their size. It deletes nothing: the user does it in Settings > Fork Settings > Storage",
	options: localOption,
	run: async ({ ctx }) => {
		const client = await resolveHostClient(ctx, {});
		const plan = await client.forkWorktreeCleanup.preview.mutate();
		const worktrees = plan.entries.map((entry) => ({
			workspace: entry.name,
			project: entry.project,
			branch: entry.branch,
			path: entry.path,
			megabytes: Math.round(entry.bytes / MB),
		}));
		const total = worktrees.reduce((sum, { megabytes }) => sum + megabytes, 0);
		return {
			data: { worktrees, totalMegabytes: total, keptForSafety: plan.skipped },
			message: worktrees.length
				? [
						...worktrees.map(
							(item) =>
								`${item.megabytes} MB  ${item.project}  ${item.workspace}  ${item.path}`,
						),
						`${total} MB in all. Nothing was deleted.`,
					].join("\n")
				: "No worktree to clean.",
		};
	},
});
