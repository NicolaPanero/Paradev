import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ForkBotEvent } from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { cn } from "@superset/ui/utils";
import { GitBranch, MessageSquare, Reply } from "lucide-react";
import { useState } from "react";
import { ForkSourceIcon } from "../../../../../ForkFlows/components/ForkSourceIcon";
import { ForkRelativeTime } from "../../../../../ForkRelativeTime";
import { FORK_BOT_EVENT_STATES } from "../../../../constants";
import { useForkBotAction } from "../../../../hooks/useForkBotAction";

const SHOWN = 8;
const OWN = { message: MessageSquare, answer: Reply, work: GitBranch };
const ACTIONS = {
	retry: msg({ message: "Try again" }),
	cancel: msg({ message: "Cancel" }),
	dismiss: msg({ message: "Dismiss" }),
};

/** What woke the bot and what waits, first what went wrong. */
export function ForkBotEvents({ events }: { events: ForkBotEvent[] }) {
	const { i18n } = useLingui();
	const [all, setAll] = useState(false);
	const act = useForkBotAction(
		(api, input: { eventId: string; action: keyof typeof ACTIONS }) =>
			api.botEventAction.mutate(input),
	);
	const rows = [
		...events.filter((event) => event.state === "failed"),
		...events.filter((event) => event.state !== "failed"),
	];
	return (
		<div className="space-y-2">
			{act.error && (
				<p role="alert" className="text-xs text-destructive">
					{act.error.message}
				</p>
			)}
			<ul className="space-y-2">
				{(all ? rows : rows.slice(0, SHOWN)).map((event) => {
					const { id, source, state, url } = event;
					const Icon =
						source === "message" || source === "answer" || source === "work"
							? OWN[source]
							: null;
					const actions: (keyof typeof ACTIONS)[] =
						state === "failed"
							? ["retry", "dismiss"]
							: state === "queued"
								? ["cancel"]
								: [];
					return (
						<li
							key={id}
							className="min-w-0 space-y-1 rounded-lg border border-border/60 px-3 py-2"
						>
							<div className="flex flex-wrap items-center gap-2 text-sm">
								{Icon ? (
									<Icon
										className="size-3.5 shrink-0 text-muted-foreground"
										aria-hidden
									/>
								) : (
									source !== "message" &&
									source !== "answer" &&
									source !== "work" && <ForkSourceIcon kind={source} />
								)}
								<span className="min-w-32 flex-1 [overflow-wrap:anywhere]">
									{url ? (
										<a
											href={url}
											target="_blank"
											rel="noreferrer"
											className="hover:underline"
										>
											{event.title}
										</a>
									) : (
										event.title
									)}
								</span>
								<span className="text-xs text-muted-foreground">
									{event.ruleName && `${event.ruleName} · `}
									<ForkRelativeTime
										value={new Date(event.createdAt).toISOString()}
									/>
								</span>
								<span
									className={cn(
										"rounded px-1.5 py-0.5 text-[11px] font-medium",
										FORK_BOT_EVENT_STATES[state].tone,
									)}
								>
									{i18n._(FORK_BOT_EVENT_STATES[state].label)}
								</span>
								{actions.map((action) => (
									<Button
										key={action}
										type="button"
										size="xs"
										variant="ghost"
										disabled={act.isPending}
										onClick={() => act.mutate({ eventId: id, action })}
									>
										{i18n._(ACTIONS[action])}
									</Button>
								))}
							</div>
							{event.error && (state === "failed" || state === "queued") && (
								<p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
									{event.error}
								</p>
							)}
						</li>
					);
				})}
			</ul>
			{!all && rows.length > SHOWN && (
				<Button
					type="button"
					size="xs"
					variant="ghost"
					onClick={() => setAll(true)}
				>
					<Trans>Show all</Trans>
				</Button>
			)}
		</div>
	);
}
