import { Trans } from "@lingui/react/macro";
import type { ForkBot } from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { Link } from "@tanstack/react-router";
import { ForkSourceIcon } from "../../../../../ForkFlows/components/ForkSourceIcon";
import {
	FORK_AUTOMATION_SOURCES,
	type ForkAutomationSourceKind,
} from "../../../../../ForkFlows/utils/forkAutomationTemplates";

const kindOf = (kind: string): ForkAutomationSourceKind =>
	FORK_AUTOMATION_SOURCES.find((source) => source.kind === kind)?.kind ??
	"manual";

/** The automations that wake a bot. */
export function ForkBotAutomations({
	automations,
}: {
	automations: ForkBot["automations"];
}) {
	if (automations.length === 0)
		return (
			<p className="text-sm leading-relaxed text-muted-foreground">
				<Trans>
					Now it works only when you write to it. An automation can wake it up
					for Jira issues, Sentry errors, pull requests and failed checks, or at
					fixed times.
				</Trans>
			</p>
		);
	return (
		<ul className="space-y-2">
			{automations.map(({ id, name, sourceKind, enabled }) => (
				<li
					key={id}
					className="flex min-w-0 items-center gap-2 rounded-lg border border-border/60 px-3 py-2 text-sm"
				>
					<ForkSourceIcon kind={kindOf(sourceKind)} />
					<span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
						{name}
					</span>
					{!enabled && sourceKind !== "manual" && (
						<span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
							<Trans>Off</Trans>
						</span>
					)}
					<Button asChild size="xs" variant="ghost">
						<Link to="/flows" search={{ edit: id }}>
							<Trans>Edit</Trans>
						</Link>
					</Button>
				</li>
			))}
		</ul>
	);
}
