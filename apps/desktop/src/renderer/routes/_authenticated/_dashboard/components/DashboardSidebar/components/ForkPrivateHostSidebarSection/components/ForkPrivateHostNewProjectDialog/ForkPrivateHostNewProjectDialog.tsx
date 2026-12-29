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
import { LuFolder } from "react-icons/lu";
import { ForkProjectFoldersDraft } from "renderer/components/ForkProjectComposer/components/ForkProjectFoldersDraft";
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
	const [folders, setFolders] = useState<string[]>([]);
	const [checked, setChecked] = useState<string[]>([]);
	const folder = folders[0] ?? "";
	const paths = mode === "folder" ? folders : extraFolders;
	const setPaths = mode === "folder" ? setFolders : setExtraFolders;
	const [url, setUrl] = useState("");
	const [name, setName] = useState("");
	const [parentDir, setParentDir] = useState<string | null>(null);
	const [picking, setPicking] = useState<"folder" | "parent" | null>(null);
	const resetFolders = () => {
		setChecked([]);
		setFolders([]);
		setExtraFolders([]);
	};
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
			const project =
				mode === "folder" && folders.length > 1
					? await client.project.createGroup.mutate({
							name: folder.split("/").filter(Boolean).at(-1) ?? folder,
							primaryPath: folder,
							folders: folders.slice(1),
							initIfNeeded: true,
						})
					: await client.project.create.mutate(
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
											mode: {
												kind: "clone",
												parentDir: parent,
												url: url.trim(),
											},
										}
									: {
											name: name.trim(),
											mode: { kind: "empty", parentDir: parent },
										},
						);
			if (mode !== "folder" && extraFolders.length) {
				await addProjectFolders(extraFolders, (path) =>
					client.projectFolders.add.mutate({
						projectId: project.projectId,
						path,
					}),
				);
				notifyProjectFoldersChanged();
			}
			const created = await client.workspaces.create.mutate({
				projectId: project.projectId,
				checkout: "local",
			});
			return created.workspace.id;
		},
		onSuccess: (workspaceId) => {
			onOpenChange(false);
			resetFolders();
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
					if (create.isPending) return;
					if (!next) resetFolders();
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
					<ForkProjectFoldersDraft
						fixedMain={
							mode === "folder"
								? undefined
								: mode === "empty"
									? name.trim()
									: repositoryName(url)
						}
						paths={paths}
						onChange={setPaths}
						disabled={create.isPending}
						onBrowse={() => setPicking("folder")}
					/>
					{create.error && (
						<p role="alert" className="text-sm text-destructive">
							{create.error.message}
						</p>
					)}
					<DialogFooter>
						<Button
							variant="outline"
							disabled={create.isPending}
							onClick={() => {
								resetFolders();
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
					if (!next) {
						setChecked([]);
						setPicking(null);
					}
				}}
				hostUrl={host.url}
				hostName={host.name}
				initialPath={parent || undefined}
				description={
					picking === "folder" && mode === "folder" && (folder || checked[0])
						? `${t({ message: "Main folder" })} · ${folder || checked[0]}`
						: undefined
				}
				title={
					picking === "folder"
						? t({ message: "Browse folders" })
						: t({ message: "Choose the parent folder" })
				}
				folderControl={
					picking === "folder"
						? (path) => (
								<input
									className="size-4 shrink-0"
									type="checkbox"
									aria-label={path}
									checked={paths.includes(path) || checked.includes(path)}
									disabled={paths.includes(path)}
									onChange={(event) => {
										const add = event.currentTarget.checked;
										setChecked((current) =>
											add
												? [...current, path]
												: current.filter((item) => item !== path),
										);
									}}
								/>
							)
						: undefined
				}
				confirmLabel={
					checked.length
						? t({ message: "Add folders" })
						: t({ message: "Use this folder" })
				}
				onPick={(path) => {
					if (picking === "folder")
						setPaths((current) => [
							...new Set([...current, ...(checked.length ? checked : [path])]),
						]);
					else setParentDir(path);
				}}
			/>
		</>
	);
}
