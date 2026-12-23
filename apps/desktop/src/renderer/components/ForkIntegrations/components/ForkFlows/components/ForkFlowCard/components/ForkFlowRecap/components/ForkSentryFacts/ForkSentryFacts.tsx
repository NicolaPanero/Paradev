import { Plural, Trans } from "@lingui/react/macro";
import type { ForkSentryIssue } from "@superset/shared/fork-integrations";
import { ForkRelativeTime } from "../../../../../../../ForkRelativeTime";

export function ForkSentryFacts({ issue }: { issue: ForkSentryIssue }) {
	return (
		<div className="space-y-0.5 text-sm">
			{issue.culprit && (
				<p className="break-all font-mono text-xs">{issue.culprit}</p>
			)}
			<p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
				<span>{issue.project.name}</span>
				<span>
					<Plural value={issue.count} one="# event" other="# events" />
				</span>
				{issue.userCount > 0 && (
					<span>
						<Plural value={issue.userCount} one="# user" other="# users" />
					</span>
				)}
				<span>
					<Trans>First seen</Trans> <ForkRelativeTime value={issue.firstSeen} />
				</span>
				<span>
					<Trans>Last seen</Trans> <ForkRelativeTime value={issue.lastSeen} />
				</span>
			</p>
		</div>
	);
}
