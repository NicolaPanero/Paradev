import { Trans } from "@lingui/react/macro";
import { Checkbox } from "@superset/ui/checkbox";
import { useId } from "react";

/** The projects where a bot can read and give work to other agents. */
export function ForkBotProjects({
	projects,
	readOnly,
	onReadOnly,
	value,
	onChange,
}: {
	readOnly: string[];
	onReadOnly?: (ids: string[]) => void;
	projects: { id: string; name: string }[];
	value: string[];
	onChange: (projectIds: string[]) => void;
}) {
	const id = useId();
	return (
		<fieldset className="min-w-0 space-y-2">
			<legend className="mb-1.5 text-sm font-medium">
				<Trans>Projects</Trans>
			</legend>

			{projects.length === 0 ? (
				<p className="text-sm text-muted-foreground">
					<Trans>There are no projects on this computer.</Trans>
				</p>
			) : (
				<ul className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-border/60 p-2">
					{projects.map((project) => (
						<li key={project.id} className="flex items-center gap-2 text-sm">
							<Checkbox
								id={`${id}-${project.id}`}
								checked={value.includes(project.id)}
								onCheckedChange={(checked) =>
									onChange(
										checked === true
											? [...value, project.id]
											: value.filter((other) => other !== project.id),
									)
								}
							/>
							<label
								htmlFor={`${id}-${project.id}`}
								className="min-w-0 flex-1 truncate py-1"
							>
								{project.name}
							</label>
							{onReadOnly && value.includes(project.id) && (
								<label className="flex items-center gap-2 text-xs">
									<input
										type="checkbox"
										checked={readOnly.includes(project.id)}
										onChange={(e) =>
											onReadOnly(
												e.target.checked
													? [...readOnly, project.id]
													: readOnly.filter((v) => v !== project.id),
											)
										}
									/>
									<Trans>Read only</Trans>
								</label>
							)}
						</li>
					))}
				</ul>
			)}
		</fieldset>
	);
}
