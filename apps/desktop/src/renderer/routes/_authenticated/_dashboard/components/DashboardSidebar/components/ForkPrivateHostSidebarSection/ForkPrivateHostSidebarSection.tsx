import { Trans, useLingui } from "@lingui/react/macro";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@superset/ui/dropdown-menu";
import { cn } from "@superset/ui/utils";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { HiChevronRight } from "react-icons/hi2";
import {
	LuFolderPlus,
	LuMessageSquarePlus,
	LuPlus,
	LuServer,
} from "react-icons/lu";
import { useNewWorkspaceDraftStore } from "renderer/stores/new-workspace-draft";
import type { ForkPrivateHostSidebar } from "../../hooks/useForkPrivateHostSidebarSplit";
import { DashboardSidebarWorkspaceItem } from "../DashboardSidebarWorkspaceItem";
import { ForkPrivateHostNewProjectDialog } from "./components/ForkPrivateHostNewProjectDialog";
import { ForkPrivateHostProjectGroup } from "./components/ForkPrivateHostProjectGroup";

interface ForkPrivateHostSidebarSectionProps {
	host: ForkPrivateHostSidebar | null;
	isCollapsed?: boolean;
	workspaceShortcutLabels?: Map<string, string>;
	onWorkspaceHover: (workspaceId: string) => void | Promise<void>;
}

export function ForkPrivateHostSidebarSection({
	host,
	isCollapsed = false,
	workspaceShortcutLabels = new Map(),
	onWorkspaceHover,
}: ForkPrivateHostSidebarSectionProps) {
	const { t } = useLingui();
	const navigate = useNavigate();
	const [isSectionCollapsed, setSectionCollapsed] = useState(false);
	const [newProjectOpen, setNewProjectOpen] = useState(false);
	if (!host) return null;
	const workspaces = [
		...host.sessions,
		...host.projects.flatMap((project) =>
			project.children.flatMap((child) =>
				child.type === "workspace"
					? [child.workspace]
					: child.section.workspaces,
			),
		),
	];

	if (isCollapsed) {
		if (workspaces.length === 0) return null;
		return (
			<div className="flex flex-col gap-0.5 py-1">
				<div className="mx-3 mb-1 border-b border-border" />
				{workspaces.map((workspace) => (
					<DashboardSidebarWorkspaceItem
						key={workspace.id}
						workspace={workspace}
						isCollapsed
						onHoverCardOpen={onWorkspaceHover}
					/>
				))}
			</div>
		);
	}

	const openNewSession = () => {
		useNewWorkspaceDraftStore.getState().selectSession();
		void navigate({
			to: "/new-workspace",
			search: { session: true, host: host.hostId },
		});
	};

	return (
		<div className="mt-3 border-t border-border/60 pt-2 pb-1">
			{/* biome-ignore lint/a11y/useSemanticElements: it nests the add button */}
			<div
				role="button"
				tabIndex={0}
				aria-label={host.name}
				aria-expanded={!isSectionCollapsed}
				onClick={() => setSectionCollapsed((value) => !value)}
				onKeyDown={(event) => {
					if (event.key === "Enter" || event.key === " ") {
						event.preventDefault();
						setSectionCollapsed((value) => !value);
					}
				}}
				className="group flex h-7 w-full items-center gap-1.5 pl-4 pr-2 text-[10px] font-semibold uppercase tracking-[0.075em] text-muted-foreground"
			>
				<LuServer className="size-3 shrink-0" />
				<span className="min-w-0 truncate">{host.name}</span>
				<span
					role="img"
					aria-label={
						host.isOnline ? t({ message: "Online" }) : t({ message: "Offline" })
					}
					className={cn(
						"size-1.5 shrink-0 rounded-full",
						host.isOnline ? "bg-emerald-500" : "bg-muted-foreground/50",
					)}
				/>
				<HiChevronRight
					className={cn(
						"size-3 shrink-0 transition-[opacity,transform] duration-150",
						isSectionCollapsed
							? "opacity-100"
							: "rotate-90 opacity-0 group-hover:opacity-100",
					)}
				/>
				<div className="min-w-0 flex-1" />
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<button
							type="button"
							aria-label={t({ message: `Add on ${host.name}` })}
							disabled={!host.isOnline}
							onClick={(event) => event.stopPropagation()}
							onKeyDown={(event) => event.stopPropagation()}
							className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-fill-hover hover:text-foreground disabled:opacity-40"
						>
							<LuPlus className="size-3.5" />
						</button>
					</DropdownMenuTrigger>
					<DropdownMenuContent
						align="end"
						onClick={(event) => event.stopPropagation()}
					>
						<DropdownMenuItem onSelect={() => setNewProjectOpen(true)}>
							<LuFolderPlus className="size-4" />
							<Trans>New project on this host…</Trans>
						</DropdownMenuItem>
						<DropdownMenuItem onSelect={openNewSession}>
							<LuMessageSquarePlus className="size-4" />
							<Trans>New session on this host</Trans>
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			</div>
			{!isSectionCollapsed && (
				<div className="flex flex-col gap-0.5">
					{host.sessions.map((workspace) => (
						<DashboardSidebarWorkspaceItem
							key={workspace.id}
							workspace={workspace}
							indentation="top-level"
							shortcutLabel={workspaceShortcutLabels.get(workspace.id)}
							onHoverCardOpen={onWorkspaceHover}
						/>
					))}
					{host.projects.map((project) => (
						<ForkPrivateHostProjectGroup
							key={project.id}
							project={project}
							host={host}
							workspaceShortcutLabels={workspaceShortcutLabels}
							onWorkspaceHover={onWorkspaceHover}
						/>
					))}
					{host.sessions.length === 0 && host.projects.length === 0 && (
						<p className="px-4 py-1.5 text-xs text-muted-foreground">
							<Trans>
								Nothing on this host yet. Use + to add a project or a session.
							</Trans>
						</p>
					)}
				</div>
			)}
			<ForkPrivateHostNewProjectDialog
				host={host}
				open={newProjectOpen}
				onOpenChange={setNewProjectOpen}
			/>
		</div>
	);
}
