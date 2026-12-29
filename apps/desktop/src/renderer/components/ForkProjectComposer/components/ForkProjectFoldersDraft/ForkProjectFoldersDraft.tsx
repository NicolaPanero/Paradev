import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import { LuFolder, LuFolderPlus, LuX } from "react-icons/lu";
import { getBaseName } from "renderer/lib/pathBasename/pathBasename";

export function ForkProjectFoldersDraft({
	paths,
	onChange,
	onBrowse,
	disabled,
	fixedMain,
}: {
	paths: string[];
	onChange: (paths: string[]) => void;
	onBrowse?: () => void;
	disabled: boolean;
	fixedMain?: string;
}) {
	const { t } = useLingui();
	const editable = fixedMain === undefined;
	const rows = editable ? paths : [fixedMain, ...paths];
	return (
		<div className="min-w-0 space-y-2">
			{editable && (
				<p className="text-xs text-muted-foreground">
					<Trans>
						The first folder is primary. Paradev initializes Git there if
						needed.
					</Trans>
				</p>
			)}
			{rows.length > 0 && (
				<ul className="max-h-44 overflow-y-auto rounded-md border divide-y">
					{rows.map((path, index) => {
						const rest = () => paths.filter((p) => p !== path);
						return (
							<li
								key={editable || index ? path : "fixed"}
								className="flex items-center gap-2 px-2 py-1.5"
							>
								<LuFolder className="size-4 shrink-0 text-muted-foreground" />
								<div className="min-w-0 flex-1" title={path}>
									<div className="truncate text-sm font-medium">
										{path ? getBaseName(path) : t({ message: "Project name" })}
									</div>
									{path && getBaseName(path) !== path && (
										<div className="truncate text-xs text-muted-foreground">
											{path}
										</div>
									)}
								</div>
								{index === 0 ? (
									<span className="shrink-0 rounded bg-primary/10 px-2 py-1 text-xs font-medium text-primary">
										<Trans>Main folder</Trans>
									</span>
								) : (
									editable && (
										<Button
											type="button"
											size="sm"
											variant="ghost"
											disabled={disabled}
											onClick={() => onChange([path, ...rest()])}
										>
											<Trans>Make primary</Trans>
										</Button>
									)
								)}
								{(editable || index > 0) && (
									<Button
										type="button"
										variant="ghost"
										size="icon"
										className="size-8 shrink-0"
										disabled={disabled}
										aria-label={t({ message: "Remove folder" })}
										title={path}
										onClick={() => onChange(rest())}
									>
										<LuX className="size-4" />
									</Button>
								)}
							</li>
						);
					})}
				</ul>
			)}
			{onBrowse && (
				<Button
					type="button"
					variant="outline"
					className="w-full"
					disabled={disabled}
					onClick={onBrowse}
				>
					<LuFolderPlus className="size-4" />
					{editable && !paths.length ? (
						<Trans>Browse folders</Trans>
					) : (
						<Trans>Add folder</Trans>
					)}
				</Button>
			)}
		</div>
	);
}
