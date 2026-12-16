import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@superset/ui/dialog";
import { Input } from "@superset/ui/input";
import { Label } from "@superset/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@superset/ui/tabs";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { LuFolder, LuX } from "react-icons/lu";
import { RemotePathPicker } from "renderer/components/RemotePathPicker";
import { addProjectFolders } from "renderer/lib/addProjectFolders";
import { getHostServiceClientByUrl } from "renderer/lib/host-service-client";
import { notifyProjectFoldersChanged } from "renderer/lib/projectFoldersChanged";
import type { ForkPrivateHostSidebar } from "../../../../hooks/useForkPrivateHostSidebarSplit";
import { repositoryName } from "./repositoryName";

type Mode = "folder" | "clone" | "empty";

interface ForkPrivateHostNewProjectDialogProps {
	host: ForkPrivateHostSidebar;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function ForkPrivateHostNewProjectDialog({
	host,
	open,
	onOpenChange,
}: ForkPrivateHostNewProjectDialogProps) {
	const { t } = useLingui();
	const navigate = useNavigate();
	const client = getHostServiceClientByUrl(host.url);
	const [mode, setMode] = useState<Mode>("folder");
	const [extraFolders, setExtraFolders] = useState<string[]>([]);
	const [folder, setFolder] = useState("");
	const [url, setUrl] = useState("");
	const [name, setName] = useState("");
	const [parentDir, setParentDir] = useState<string | null>(null);
	const [picking, setPicking] = useState<"folder" | "parent" | "extra" | null>(
		null,
	);
	const home = useQuery({
		queryKey: ["fork-private-host-home", host.url],
		queryFn: () => client.filesystem.browseHost.query({}),
		enabled: open,
		staleTime: Number.POSITIVE_INFINITY,
	});
	const parent =
		parentDir ?? (home.data ? `${home.data.homePath}/projects` : "");
	const create = useMutation({
		mutationFn: async () => {
			if ((mode === "clone" || mode === "empty") && parent)
				await client.forkHostManage.ensureFolder.mutate({ path: parent });
			const project = await client.project.create.mutate(
				mode === "folder"
					? {
							name: folder.split("/").filter(Boolean).at(-1) ?? folder,
							mode: {
								kind: "importLocal",
								repoPath: folder,
								initIfNeeded: true,
							},
						}
					: mode === "clone"
						? {
								name: repositoryName(url),
								mode: { kind: "clone", parentDir: parent, url: url.trim() },
							}
						: { name: name.trim(), mode: { kind: "empty", parentDir: parent } },
			);
			const created = await client.workspaces.create.mutate({
				projectId: project.projectId,
				checkout: "local",
			});
			await addProjectFolders(extraFolders, (path) =>
				client.projectFolders.add.mutate({
					projectId: project.projectId,
					path,
				}),
			);
			if (extraFolders.length) notifyProjectFoldersChanged();
			return created.workspace.id;
		},
		onSuccess: (workspaceId) => {
			onOpenChange(false);
			setExtraFolders([]);
			setFolder("");
			setUrl("");
			setName("");
			void navigate({ to: "/workspace/$workspaceId", params: { workspaceId } });
		},
	});
	const ready =
		mode === "folder"
			? folder !== ""
			: mode === "clone"
				? url.trim() !== "" && parent !== ""
				: name.trim() !== "" && parent !== "";

	const parentField = (
		<div className="space-y-1.5">
			<Label>
				<Trans>Parent folder on the host</Trans>
			</Label>
			<Button
				type="button"
				variant="outline"
				className="w-full justify-start font-mono text-xs"
				onClick={() => setPicking("parent")}
			>
				<LuFolder className="size-4" />
				<span className="truncate">{parent || t({ message: "Choose…" })}</span>
			</Button>
		</div>
	);

	return (
		<>
			<Dialog
				open={open && picking === null}
				onOpenChange={(next) => {
					if (!next) setExtraFolders([]);
					onOpenChange(next);
				}}
			>
				<DialogContent className="max-h-[90vh] overflow-y-auto">
					<DialogHeader>
						<DialogTitle>
							<Trans>New project on {host.name}</Trans>
						</DialogTitle>
						<DialogDescription>
							<Trans>
								The project lives on the host. Its files never come to this Mac.
							</Trans>
						</DialogDescription>
					</DialogHeader>
					<Tabs value={mode} onValueChange={(value) => setMode(value as Mode)}>
						<TabsList className="grid w-full grid-cols-3">
							<TabsTrigger value="folder">
								<Trans>Open folder</Trans>
							</TabsTrigger>
							<TabsTrigger value="clone">
								<Trans>Clone</Trans>
							</TabsTrigger>
							<TabsTrigger value="empty">
								<Trans>Empty</Trans>
							</TabsTrigger>
						</TabsList>
					</Tabs>
					{mode === "folder" && (
						<div className="space-y-1.5">
							<Label>
								<Trans>Folder on the host</Trans>
							</Label>
							<Button
								type="button"
								variant="outline"
								className="w-full justify-start font-mono text-xs"
								onClick={() => setPicking("folder")}
							>
								<LuFolder className="size-4" />
								<span className="truncate">
									{folder || t({ message: "Choose…" })}
								</span>
							</Button>
							<p className="text-xs text-muted-foreground">
								<Trans>
									A folder that is not a Git repository is initialized.
								</Trans>
							</p>
						</div>
					)}
					{mode === "clone" && (
						<div className="space-y-3">
							<div className="space-y-1.5">
								<Label htmlFor="fork-private-host-clone-url">
									<Trans>Repository URL</Trans>
								</Label>
								<Input
									id="fork-private-host-clone-url"
									value={url}
									placeholder="https://github.com/owner/repository.git"
									onChange={(event) => setUrl(event.target.value)}
								/>
							</div>
							{parentField}
						</div>
					)}
					{mode === "empty" && (
						<div className="space-y-3">
							<div className="space-y-1.5">
								<Label htmlFor="fork-private-host-project-name">
									<Trans>Project name</Trans>
								</Label>
								<Input
									id="fork-private-host-project-name"
									value={name}
									placeholder="my-project"
									onChange={(event) => setName(event.target.value)}
								/>
							</div>
							{parentField}
						</div>
					)}
					<div className="space-y-1.5">
						<div className="flex items-center justify-between">
							<Label>
								<Trans>Extra folders</Trans>
							</Label>
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={create.isPending}
								onClick={() => setPicking("extra")}
							>
								<LuFolder className="size-4" />
								<Trans>Add folder</Trans>
							</Button>
						</div>
						<div className="max-h-32 overflow-y-auto">
							{extraFolders.map((path) => (
								<div
									key={path}
									className="flex items-center justify-between gap-2"
								>
									<span title={path} className="truncate font-mono text-xs">
										{path}
									</span>
									<Button
										type="button"
										size="icon"
										variant="ghost"
										disabled={create.isPending}
										aria-label={t({ message: "Remove folder" })}
										onClick={() =>
											setExtraFolders((paths) =>
												paths.filter((item) => item !== path),
											)
										}
									>
										<LuX className="size-4" />
									</Button>
								</div>
							))}
						</div>
					</div>
					{create.error && (
						<p role="alert" className="text-sm text-destructive">
							{create.error.message}
						</p>
					)}
					<DialogFooter>
						<Button
							variant="outline"
							onClick={() => {
								setExtraFolders([]);
								onOpenChange(false);
							}}
						>
							<Trans>Cancel</Trans>
						</Button>
						<Button
							disabled={!ready || create.isPending}
							onClick={() => create.mutate()}
						>
							{create.isPending ? (
								<Trans>Creating…</Trans>
							) : (
								<Trans>Create project</Trans>
							)}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
			<RemotePathPicker
				open={picking !== null}
				onOpenChange={(next) => {
					if (!next) setPicking(null);
				}}
				hostUrl={host.url}
				hostName={host.name}
				initialPath={picking === "folder" ? folder || parent : parent}
				title={
					picking === "extra"
						? t({ message: "Add a folder to the project" })
						: picking === "folder"
							? t({ message: "Choose the project folder" })
							: t({ message: "Choose the parent folder" })
				}
				confirmLabel={t({ message: "Use this folder" })}
				onPick={(path) => {
					if (picking === "extra") {
						if (mode !== "folder" || path !== folder)
							setExtraFolders((paths) => [...new Set([...paths, path])]);
					} else if (picking === "folder") {
						setFolder(path);
						setExtraFolders((paths) => paths.filter((item) => item !== path));
					} else setParentDir(path);
					setPicking(null);
				}}
			/>
		</>
	);
}
