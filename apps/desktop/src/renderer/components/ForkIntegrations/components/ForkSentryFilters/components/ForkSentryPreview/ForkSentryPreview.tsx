import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useFormat } from "@superset/i18n/react";
import { FORK_SENTRY_MAX_ERRORS } from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { cn } from "@superset/ui/utils";
import type { HostServiceClient } from "renderer/lib/host-service-client";

export type ForkSentryPreviewData = Awaited<
	ReturnType<HostServiceClient["forkTasks"]["sentryPreview"]["query"]>
>;

const MANY_A_WEEK = 30;

export function ForkSentryPreview({
	preview,
	error,
	isStale = false,
	onRetry,
}: {
	preview?: ForkSentryPreviewData;
	error?: string;
	isStale?: boolean;
	onRetry?: () => void;
}) {
	const { t } = useLingui();
	const { formatDate } = useFormat();
	if (error)
		return (
			<div className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs">
				<p role="alert" className="break-words text-destructive">
					{error}
				</p>
				{onRetry && (
					<Button type="button" size="xs" variant="outline" onClick={onRetry}>
						<Trans>Try again</Trans>
					</Button>
				)}
			</div>
		);
	if (!preview)
		return (
			<p className="rounded-lg border p-3 text-xs text-muted-foreground">
				<Trans>Loading...</Trans>
			</p>
		);
	const { items, total, more, week } = preview;
	return (
		<section
			aria-label={t({ message: "Matching errors" })}
			aria-busy={isStale}
			className={cn(
				"space-y-2 rounded-lg border p-3 text-xs transition-opacity",
				isStale && "opacity-60",
			)}
		>
			<output className="block">
				<span className="font-medium">
					{more ? (
						<Trans>More than {total} errors match now</Trans>
					) : total ? (
						<Plural
							value={total}
							one="# error matches now"
							other="# errors match now"
						/>
					) : (
						<Trans>No error matches now</Trans>
					)}
				</span>
				{total > 0 && (
					<span className="text-muted-foreground">
						{" · "}
						{more && week === total ? (
							<Trans>More than {week} are new in the last 7 days</Trans>
						) : (
							<Plural
								value={week}
								one="# is new in the last 7 days"
								other="# are new in the last 7 days"
							/>
						)}
					</span>
				)}
			</output>
			{(more || week > MANY_A_WEEK) && (
				<p className="text-amber-700 dark:text-amber-400">
					{more ? (
						<Trans>
							This works only with {FORK_SENTRY_MAX_ERRORS} errors or fewer.
							Choose projects or use stricter filters.
						</Trans>
					) : (
						<Trans>
							That is a lot of work for agents. Choose projects or use stricter
							filters.
						</Trans>
					)}
				</p>
			)}
			{items.length > 0 && (
				<ul className="max-h-60 divide-y overflow-y-auto">
					{items.map((issue) => {
						const firstSeen = formatDate(new Date(issue.firstSeen), {
							dateStyle: "medium",
						});
						return (
							<li key={issue.id} className="min-w-0 py-1.5">
								<a
									href={issue.url}
									target="_blank"
									rel="noreferrer"
									title={issue.title}
									className="block truncate font-medium hover:underline"
								>
									{issue.title}
								</a>
								<p className="truncate text-muted-foreground">
									{issue.shortId}
									{" · "}
									<Plural value={issue.count} one="# event" other="# events" />
									{" · "}
									<Trans>first seen {firstSeen}</Trans>
								</p>
							</li>
						);
					})}
				</ul>
			)}
		</section>
	);
}
