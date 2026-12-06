import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import { Checkbox } from "@superset/ui/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@superset/ui/dialog";
import { toast } from "@superset/ui/sonner";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { getHostServiceClientByUrl } from "renderer/lib/host-service-client";

interface ForkPrivateHostDeleteProjectDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	hostUrl: string;
	projectId: string;
	projectName: string;
	workspaceIds: string[];
}

export function ForkPrivateHostDeleteProjectDialog({
	open,
	onOpenChange,
	hostUrl,
	projectId,
	projectName,
	workspaceIds,
}: ForkPrivateHostDeleteProjectDialogProps) {
	const { t } = useLingui();
	const navigate = useNavigate();
	const params = useParams({ strict: false }) as { workspaceId?: string };
	const client = getHostServiceClientByUrl(hostUrl);
	const impact = useQuery({
		queryKey: ["fork-private-host-project-impact", hostUrl, projectId],
		queryFn: () => client.forkHostManage.inspectProject.query({ projectId }),
		enabled: open,
		staleTime: 0,
	});
	const [deleteFolder, setDeleteFolder] = useState(true);
	const canDeleteFolder = impact.data?.folderRefusal == null;
	useEffect(() => {
		if (open) setDeleteFolder(true);
	}, [open]);
	const hasRisk = Boolean(
		impact.data?.hasChanges || impact.data?.hasUnpushedCommits,
	);
	const destroy = useMutation({
		mutationFn: () =>
			client.forkHostManage.destroyProject.mutate({
				projectId,
				deleteFolder: deleteFolder && canDeleteFolder,
				force: hasRisk,
			}),
		onSuccess: () => {
			toast.success(t({ message: `${projectName} deleted from the host` }));
			onOpenChange(false);
			if (params.workspaceId && workspaceIds.includes(params.workspaceId))
				void navigate({ to: "/" });
		},
	});
	const refusal = impact.data?.folderRefusal;
	const refusalText =
		refusal === "system-folder"
			? t({ message: "it is a system or home folder" })
			: refusal === "contains-app-data"
				? t({ message: "it contains the host data" })
				: refusal === "shared-with-project"
					? t({ message: "another project uses it" })
					: refusal === "not-a-repository"
						? t({ message: "it is not a Git repository" })
						: refusal === "missing"
							? t({ message: "it is already missing" })
							: null;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>
						<Trans>Delete {projectName} from the host</Trans>
					</DialogTitle>
					<DialogDescription>
						{impact.data ? (
							<Trans>
								The project and its {impact.data.worktreeCount} worktrees are
								removed from the host, with their local branches.
							</Trans>
						) : (
							<Trans>Checking the project on the host…</Trans>
						)}
					</DialogDescription>
				</DialogHeader>
				{impact.data && (
					<div className="space-y-3 text-sm">
						<label
							htmlFor="fork-private-host-delete-folder"
							className="flex items-start gap-2"
						>
							<Checkbox
								id="fork-private-host-delete-folder"
								checked={deleteFolder && canDeleteFolder}
								disabled={!canDeleteFolder}
								onCheckedChange={(value) => setDeleteFolder(value === true)}
							/>
							<span>
								<Trans>Also delete the folder</Trans>{" "}
								<code className="break-all text-xs">
									{impact.data.repoPath}
								</code>
								{refusalText && (
									<span className="text-muted-foreground">
										{" "}
										<Trans>(not possible: {refusalText})</Trans>
									</span>
								)}
							</span>
						</label>
						{hasRisk && (
							<p className="text-amber-600 dark:text-amber-400">
								<Trans>
									There are changes that are not committed or pushed. They will
									be lost.
								</Trans>
							</p>
						)}
					</div>
				)}
				{(impact.error || destroy.error) && (
					<p role="alert" className="text-sm text-destructive">
						{(destroy.error ?? impact.error)?.message}
					</p>
				)}
				<DialogFooter>
					<Button variant="outline" onClick={() => onOpenChange(false)}>
						<Trans>Cancel</Trans>
					</Button>
					<Button
						variant="destructive"
						disabled={!impact.data || destroy.isPending}
						onClick={() => destroy.mutate()}
					>
						{destroy.isPending ? (
							<Trans>Deleting…</Trans>
						) : (
							<Trans>Delete project</Trans>
						)}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
