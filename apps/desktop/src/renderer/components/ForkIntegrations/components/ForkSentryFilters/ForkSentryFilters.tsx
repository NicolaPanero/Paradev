import { Trans, useLingui } from "@lingui/react/macro";
import {
	FORK_SENTRY_DEFAULT_FILTERS,
	type ForkSentrySearch,
	type ForkSentryView,
	forkSentryQuery,
} from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { Label } from "@superset/ui/label";
import { Textarea } from "@superset/ui/textarea";
import { useId, useState } from "react";
import { ForkOptionPicker } from "../ForkOptionPicker";
import { ForkSentryFilterFields } from "./components/ForkSentryFilterFields";
import { ForkSentryPreview } from "./components/ForkSentryPreview";
import { useForkSentryData } from "./hooks/useForkSentryData";
import { forkSentryEnvironments } from "./utils/forkSentryEnvironments";

/** Chooses which errors of a Sentry account to read, and shows what matches. */
export function ForkSentryFilters({
	connectionId,
	value,
	onChange,
}: {
	connectionId: string;
	value: ForkSentrySearch;
	onChange: (value: ForkSentrySearch) => void;
}) {
	const { t } = useLingui();
	const id = useId();
	const { projects, views, preview, isPreviewStale } = useForkSentryData(
		connectionId,
		value,
	);
	const [lastFilters, setLastFilters] = useState(
		value.filters ?? FORK_SENTRY_DEFAULT_FILTERS,
	);
	const { filters } = value;
	const update = (patch: Partial<ForkSentrySearch>) =>
		onChange({ ...value, ...patch });
	const filterWith = (next: typeof lastFilters) => {
		setLastFilters(next);
		update({ filters: next, query: forkSentryQuery(next) });
	};
	const chooseProjects = (slugs: string[]) => {
		const available = projects.data
			? new Set(forkSentryEnvironments(projects.data, slugs))
			: null;
		update({
			projects: slugs,
			environments: value.environments.filter(
				(name) => available?.has(name) ?? true,
			),
		});
	};
	const viewGroup = (label: string, group: ForkSentryView[]) =>
		group.length > 0 && (
			<optgroup label={label}>
				{group.map((view) => (
					<option key={view.id} value={view.id}>
						{view.name}
					</option>
				))}
			</optgroup>
		);
	const list = {
		multiple: true,
		isPending: projects.isPending,
		error: projects.error?.message,
		onRetry: () => void projects.refetch(),
	};
	return (
		<div className="space-y-3">
			{views.length > 0 && (
				<div className="space-y-2">
					<Label htmlFor={`${id}-view`}>
						<Trans>Start from a saved Sentry view</Trans>
					</Label>
					<select
						id={`${id}-view`}
						className="h-9 w-full rounded-md border bg-background px-2 text-sm"
						value=""
						onChange={(e) => {
							const view = views.find((entry) => entry.id === e.target.value);
							if (view)
								onChange({
									projects: view.projects,
									environments: view.environments,
									query: view.query,
									filters: null,
								});
						}}
					>
						<option value="">{t({ message: "Choose a view" })}</option>
						{viewGroup(
							t({ message: "Your views" }),
							views.filter((view) => view.mine),
						)}
						{viewGroup(
							t({ message: "Views of your team" }),
							views.filter((view) => !view.mine),
						)}
					</select>
				</div>
			)}
			<div className="grid gap-3 sm:grid-cols-2">
				<div className="min-w-0 space-y-2">
					<Label htmlFor={`${id}-projects`}>
						<Trans>Sentry projects</Trans>
					</Label>
					<ForkOptionPicker
						{...list}
						id={`${id}-projects`}
						options={(projects.data ?? []).map(({ slug, name }) => ({
							value: slug,
							label: name,
							detail: slug === name ? undefined : slug,
						}))}
						value={value.projects}
						onChange={chooseProjects}
						placeholder={<Trans>All projects</Trans>}
					/>
				</div>
				<div className="min-w-0 space-y-2">
					<Label htmlFor={`${id}-environments`}>
						<Trans>Environments</Trans>
					</Label>
					<ForkOptionPicker
						{...list}
						id={`${id}-environments`}
						options={forkSentryEnvironments(
							projects.data ?? [],
							value.projects,
						).map((name) => ({ value: name, label: name }))}
						value={value.environments}
						onChange={(environments) => update({ environments })}
						placeholder={<Trans>All environments</Trans>}
					/>
				</div>
			</div>
			<div className="flex gap-2">
				<Button
					type="button"
					size="sm"
					variant={filters ? "secondary" : "ghost"}
					aria-pressed={!!filters}
					onClick={() => !filters && filterWith(lastFilters)}
				>
					<Trans>Filters</Trans>
				</Button>
				<Button
					type="button"
					size="sm"
					variant={filters ? "ghost" : "secondary"}
					aria-pressed={!filters}
					onClick={() => update({ filters: null })}
				>
					<Trans>Sentry search</Trans>
				</Button>
			</div>
			{filters ? (
				<>
					<ForkSentryFilterFields value={filters} onChange={filterWith} />
					<p className="break-words font-mono text-xs text-muted-foreground">
						{value.query}
					</p>
				</>
			) : (
				<div className="space-y-2">
					<div className="flex items-baseline justify-between gap-3">
						<Label htmlFor={`${id}-query`}>
							<Trans>Sentry search</Trans>
						</Label>
						<a
							className="text-xs underline underline-offset-2"
							href="https://docs.sentry.io/concepts/search/"
							target="_blank"
							rel="noreferrer"
						>
							<Trans>How to write a search</Trans>
						</a>
					</div>
					<Textarea
						id={`${id}-query`}
						required
						className="font-mono text-xs"
						value={value.query}
						onChange={(e) => update({ query: e.target.value })}
					/>
				</div>
			)}
			{value.query.trim() && (
				<ForkSentryPreview
					preview={preview.data}
					error={preview.error?.message}
					isStale={isPreviewStale}
					onRetry={() => void preview.refetch()}
				/>
			)}
		</div>
	);
}
