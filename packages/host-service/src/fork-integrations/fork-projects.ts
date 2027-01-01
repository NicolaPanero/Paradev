import {
	type ForkRepositoryRef,
	parseForkRemote,
} from "@superset/shared/fork-integrations";
import { and, eq } from "drizzle-orm";
import {
	forkIntegrationBindings,
	forkWorkspacePullRequests,
} from "../db/fork-schema";
import { projects } from "../db/schema";
import type { HostServiceContext } from "../types";
import { forkReadWorkspaceBranch } from "../workspaces/fork-sync-workspace-branch";
import { forkServices } from "./fork-services";

export interface ForkScmProject {
	projectId: string;
	name: string;
	repository: ForkRepositoryRef;
	connectionId: string | null;
	remote: string;
}

export async function forkScmProjects(
	ctx: HostServiceContext,
	projectIds?: string[],
) {
	const bindings = ctx.db
		.select()
		.from(forkIntegrationBindings)
		.where(eq(forkIntegrationBindings.scope, ctx.organizationId))
		.all();
	const selected = projectIds ? new Set(projectIds) : null;
	const rows = await Promise.all(
		ctx.db
			.select()
			.from(projects)
			.all()
			.filter((p) => !p.deletedAt && (!selected || selected.has(p.id)))
			.map(async (p): Promise<ForkScmProject | null> => {
				const binding = bindings.find((b) => b.projectId === p.id);
				try {
					const remotes = await (await ctx.git(p.repoPath)).getRemotes(true);
					const found =
						remotes.find(
							(r) => r.name === (binding?.remote ?? p.remoteName ?? "origin"),
						) ??
						remotes.find((r) => r.name === "origin") ??
						remotes[0];
					const repository = parseForkRemote(found?.refs.fetch ?? "");
					if (!repository || !found) return null;
					return {
						projectId: p.id,
						name: p.name,
						repository,
						connectionId:
							binding?.repository.provider === repository.provider
								? binding.connectionId
								: null,
						remote: found.name,
					};
				} catch {
					return null;
				}
			}),
	);
	return rows.filter((p): p is ForkScmProject => p !== null);
}

/** The repository of a workspace, with the account that the app uses for it. */
export async function forkWorkspaceRepository(
	ctx: HostServiceContext,
	workspaceId: string,
) {
	const workspace = await forkReadWorkspaceBranch(ctx, workspaceId);
	const linked =
		ctx.db
			.select()
			.from(forkWorkspacePullRequests)
			.where(
				and(
					eq(forkWorkspacePullRequests.scope, ctx.organizationId),
					eq(forkWorkspacePullRequests.workspaceId, workspaceId),
				),
			)
			.get()?.pullRequest ?? null;
	const project = workspace?.projectId
		? (await forkScmProjects(ctx, [workspace.projectId]))[0]
		: undefined;
	const repository = project?.repository ?? null;
	const candidates = forkServices(ctx)
		.store.list()
		.filter((c) => c.provider === repository?.provider && c.enabled);
	return {
		workspace,
		linked,
		repository,
		remote: project?.remote ?? "origin",
		connectionId:
			project?.connectionId ??
			candidates.find((c) => c.isDefault)?.id ??
			(candidates.length === 1 ? candidates[0]?.id : undefined),
	};
}
