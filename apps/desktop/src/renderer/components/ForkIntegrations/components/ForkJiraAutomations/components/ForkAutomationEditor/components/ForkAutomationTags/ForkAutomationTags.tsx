import { Trans, useLingui } from "@lingui/react/macro";
import { forkDefaultAutomationTags } from "@superset/shared/fork-integrations";
import {
	normalizeWorkspaceTags,
	WORKSPACE_TAGS_MAX_PER_WORKSPACE,
	workspaceTagInputSchema,
} from "@superset/shared/workspace-tags";
import { Button } from "@superset/ui/button";
import {
	Command,
	CommandEmpty,
	CommandInput,
	CommandItem,
	CommandList,
} from "@superset/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@superset/ui/popover";
import { Plus, X } from "lucide-react";
import { useState } from "react";

export function ForkAutomationTags({
	sourceKind,
	value,
	onChange,
	suggestions,
	names,
}: {
	sourceKind: "jira" | "schedule";
	value: string[] | null;
	onChange: (tags: string[] | null) => void;
	suggestions: string[];
	names: ReadonlyMap<string, string>;
}) {
	const { t } = useLingui();
	const [open, setOpen] = useState(false);
	const [draft, setDraft] = useState("");
	const tags = value ?? forkDefaultAutomationTags(sourceKind);
	const label = (tag: string) => {
		const name = names.get(tag);
		return name && name !== tag ? `${name} (${tag})` : tag;
	};
	const query = draft.trim().toLowerCase();
	const known = normalizeWorkspaceTags([
		...suggestions,
		...names.keys(),
		...forkDefaultAutomationTags(sourceKind),
	]);
	const matches = known.filter(
		(tag) => !tags.includes(tag) && label(tag).toLowerCase().includes(query),
	);
	const create = workspaceTagInputSchema.safeParse(draft);
	const canCreate =
		create.success &&
		!tags.includes(create.data) &&
		!known.some(
			(tag) =>
				tag === create.data ||
				names.get(tag)?.trim().toLowerCase() === create.data,
		);
	const add = (tag: string) => {
		onChange(normalizeWorkspaceTags([...tags, tag]));
		setDraft("");
		setOpen(false);
	};
	return (
		<fieldset className="min-w-0 space-y-2">
			<legend className="text-sm font-medium">
				<Trans>Tags for new workspaces</Trans>
			</legend>
			<div className="flex flex-wrap items-center gap-1.5">
				{tags.map((tag) => (
					<button
						key={tag}
						type="button"
						className="inline-flex max-w-full items-center gap-1 rounded-md bg-secondary px-2 py-1 text-xs text-secondary-foreground hover:bg-accent"
						aria-label={`${t({ message: "Remove" })} ${label(tag)}`}
						onClick={() => onChange(tags.filter((other) => other !== tag))}
					>
						<span className="truncate">{label(tag)}</span>
						<X className="size-3 shrink-0" aria-hidden />
					</button>
				))}
				{!tags.length && (
					<span className="text-xs text-muted-foreground">
						<Trans>no tags</Trans>
					</span>
				)}
				<Popover
					open={open}
					onOpenChange={(next) => {
						setOpen(next);
						if (!next) setDraft("");
					}}
				>
					<PopoverTrigger asChild>
						<Button
							type="button"
							size="xs"
							variant="outline"
							disabled={tags.length >= WORKSPACE_TAGS_MAX_PER_WORKSPACE}
						>
							<Plus className="size-3.5" />
							<Trans>Add tag…</Trans>
						</Button>
					</PopoverTrigger>
					<PopoverContent align="start" className="w-72 max-w-[85vw] p-0">
						<Command shouldFilter={false}>
							<CommandInput
								value={draft}
								onValueChange={setDraft}
								placeholder={t({ message: "Add tag…" })}
							/>
							<CommandList className="max-h-52">
								<CommandEmpty>
									<Trans>No results</Trans>
								</CommandEmpty>
								{matches.map((tag) => (
									<CommandItem
										key={tag}
										value={tag}
										onSelect={() => add(tag)}
										className="break-all"
									>
										{label(tag)}
									</CommandItem>
								))}
								{canCreate && (
									<CommandItem
										value={create.data}
										onSelect={() => add(create.data)}
										className="break-all"
									>
										<Plus />
										<Trans>Add</Trans> {create.data}
									</CommandItem>
								)}
							</CommandList>
						</Command>
					</PopoverContent>
				</Popover>
				{value !== null && (
					<Button
						type="button"
						size="xs"
						variant="ghost"
						className="ml-auto"
						onClick={() => onChange(null)}
					>
						<Trans>Reset to default</Trans>
					</Button>
				)}
			</div>
		</fieldset>
	);
}
