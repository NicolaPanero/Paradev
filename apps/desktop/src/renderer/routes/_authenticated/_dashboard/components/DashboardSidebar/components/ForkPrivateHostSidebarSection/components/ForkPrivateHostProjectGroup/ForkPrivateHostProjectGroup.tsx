import { Trans, useLingui } from "@lingui/react/macro";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@superset/ui/dropdown-menu";
import { cn } from "@superset/ui/utils";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { HiChevronRight } from "react-icons/hi2";
import { LuEllipsis, LuPlus, LuSettings, LuTrash2 } from "react-icons/lu";
import { useOpenNewWorkspace } from "renderer/hooks/useOpenNewWorkspace";
import type { ForkPrivateHostSidebar } from "../../../../hooks/useForkPrivateHostSidebarSplit";
import type { DashboardSidebarProject } from "../../../../types";
import { DashboardSidebarWorkspaceItem } from "../../../DashboardSidebarWorkspaceItem";
import { ForkPrivateHostDeleteProjectDialog } from "../ForkPrivateHostDeleteProjectDialog";

interface ForkPrivateHostProjectGroupProps {
	project: DashboardSidebarProject;
	host: ForkPrivateHostSidebar;
	workspaceShortcutLabels: Map<string, string>;
	onWorkspaceHover: (workspaceId: string) => void | Promise<void>;
}

export function ForkPrivateHostProjectGroup({
	project,
	host,
	workspaceShortcutLabels,
	onWorkspaceHover,
}: ForkPrivateHostProjectGroupProps) {
	const { t } = useLingui();
	const navigate = useNavigate();
	const openNewWorkspace = useOpenNewWorkspace();
	const [isCollapsed, setCollapsed] = useState(false);
	const [deleteOpen, setDeleteOpen] = useState(false);
	const stop = (event: { stopPropagation: () => void }) =>
		event.stopPropagation();

	return (
		<div className="flex flex-col gap-0.5">
			{/* biome-ignore lint/a11y/useSemanticElements: it nests action buttons */}
			<div
				role="button"
				tabIndex={0}
				aria-expanded={!isCollapsed}
				onClick={() => setCollapsed((value) => !value)}
				onKeyDown={(event) => {
					if (event.key === "Enter" || event.key === " ") {
						event.preventDefault();
						setCollapsed((value) => !value);
					}
				}}
				className="group flex h-8 items-center gap-1.5 rounded-md pl-4 pr-2 text-sm hover:bg-fill-hover"
			>
				{project.iconUrl ? (
					<img
						src={project.iconUrl}
						alt=""
						className="size-4 shrink-0 rounded-sm"
					/>
				) : (
					<span
						className="size-4 shrink-0 rounded-sm bg-muted text-center text-[10px] leading-4 font-semibold text-muted-foreground"
						style={
							project.color
								? { backgroundColor: project.color, color: "white" }
								: undefined
						}
					>
						{project.name.slice(0, 1).toUpperCase()}
					</span>
				)}
				<span className="min-w-0 flex-1 truncate font-medium">
					{project.name}
				</span>
				<HiChevronRight
					className={cn(
						"size-3 shrink-0 text-muted-foreground transition-transform",
						!isCollapsed && "rotate-90",
					)}
				/>
				<button
					type="button"
					aria-label={t({ message: `New workspace in ${project.name}` })}
					disabled={!host.isOnline}
					onClick={(event) => {
						stop(event);
						openNewWorkspace(project.id, host.hostId);
					}}
					onKeyDown={stop}
					className="flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 disabled:hidden"
				>
					<LuPlus className="size-3.5" />
				</button>
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<button
							type="button"
							aria-label={t({ message: `${project.name} actions` })}
							onClick={stop}
							onKeyDown={stop}
							className="flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 data-[state=open]:opacity-100"
						>
							<LuEllipsis className="size-3.5" />
						</button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end" onClick={stop}>
						<DropdownMenuItem
							onSelect={() =>
								void navigate({
									to: "/settings/projects/$projectId",
									params: { projectId: project.id },
									search: { hostId: host.hostId },
								})
							}
						>
							<LuSettings className="size-4" />
							<Trans>Project Settings</Trans>
						</DropdownMenuItem>
						<DropdownMenuSeparator />
						<DropdownMenuItem
							variant="destructive"
							disabled={!host.isOnline}
							onSelect={() => setDeleteOpen(true)}
						>
							<LuTrash2 className="size-4" />
							<Trans>Delete Project…</Trans>
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			</div>
			{!isCollapsed &&
				project.children.map((child) =>
					child.type === "workspace" ? (
						<DashboardSidebarWorkspaceItem
							key={child.workspace.id}
							workspace={child.workspace}
							indentation="workspace"
							shortcutLabel={workspaceShortcutLabels.get(child.workspace.id)}
							onHoverCardOpen={onWorkspaceHover}
						/>
					) : (
						<div key={child.section.id} className="flex flex-col gap-0.5">
							<span className="truncate pt-1 pl-9 text-[11px] text-muted-foreground">
								{child.section.name}
							</span>
							{child.section.workspaces.map((workspace) => (
								<DashboardSidebarWorkspaceItem
									key={workspace.id}
									workspace={workspace}
									isInSection
									indentation="grouped"
									shortcutLabel={workspaceShortcutLabels.get(workspace.id)}
									onHoverCardOpen={onWorkspaceHover}
								/>
							))}
						</div>
					),
				)}
			<ForkPrivateHostDeleteProjectDialog
				open={deleteOpen}
				onOpenChange={setDeleteOpen}
				hostUrl={host.url}
				projectId={project.id}
				projectName={project.name}
				workspaceIds={project.children.flatMap((child) =>
					child.type === "workspace"
						? [child.workspace.id]
						: child.section.workspaces.map((workspace) => workspace.id),
				)}
			/>
		</div>
	);
}
