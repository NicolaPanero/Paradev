import { Trans, useLingui } from "@lingui/react/macro";
import type { ForkBotWork } from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { cn } from "@superset/ui/utils";
import { useNavigate } from "@tanstack/react-router";
import { ForkRelativeTime } from "../../../../../ForkRelativeTime";
import { FORK_BOT_WORK_STATES } from "../../../../constants";

/** The work a bot gave to other agents, each in a workspace of its own. */
export function ForkBotWorkList({ work }: { work: ForkBotWork[] }) {
	const { i18n } = useLingui();
	const navigate = useNavigate();
	return (
		<ul className="space-y-2">
			{work.map(({ id, title, state, summary, ...item }) => (
				<li
					key={id}
					className="min-w-0 space-y-1 rounded-lg border border-border/60 px-3 py-2"
				>
					<div className="flex flex-wrap items-center gap-2 text-sm">
						<span
							className={cn(
								"rounded px-1.5 py-0.5 text-[11px] font-medium",
								FORK_BOT_WORK_STATES[state].tone,
							)}
						>
							{i18n._(FORK_BOT_WORK_STATES[state].label)}
						</span>
						<span className="min-w-32 flex-1 font-medium [overflow-wrap:anywhere]">
							{title}
						</span>
						<span className="text-xs text-muted-foreground">
							{item.projectName && `${item.projectName} · `}
							<ForkRelativeTime
								value={new Date(item.updatedAt).toISOString()}
							/>
						</span>
						{item.workspaceId && (
							<Button
								type="button"
								size="xs"
								variant="ghost"
								onClick={() =>
									void navigate({
										to: "/workspace/$workspaceId",
										params: { workspaceId: item.workspaceId ?? "" },
										search: item.terminalId
											? {
													terminalId: item.terminalId,
													focusRequestId: crypto.randomUUID(),
												}
											: {},
									})
								}
							>
								<Trans>Open chat</Trans>
							</Button>
						)}
					</div>
					{summary && (
						<p className="line-clamp-3 whitespace-pre-wrap text-xs text-muted-foreground [overflow-wrap:anywhere]">
							{summary}
						</p>
					)}
				</li>
			))}
		</ul>
	);
}
