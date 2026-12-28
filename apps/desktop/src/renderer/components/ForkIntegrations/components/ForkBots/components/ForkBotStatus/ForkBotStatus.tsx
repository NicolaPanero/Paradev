import { Trans, useLingui } from "@lingui/react/macro";
import { formatDateTime } from "@superset/i18n/format";
import type { ForkBot } from "@superset/shared/fork-integrations";
import { cn } from "@superset/ui/utils";
import { FORK_BOT_STATES } from "../../constants";

/** What a bot does now and, when it waits for a time, until when. */
export function ForkBotStatus({
	bot,
}: {
	bot: Pick<ForkBot, "state" | "limitResetsAt" | "retryAt">;
}) {
	const { i18n } = useLingui();
	const { label, dot } = FORK_BOT_STATES[bot.state];
	const until =
		(bot.state === "limited" || bot.state === "request_limit") &&
		bot.limitResetsAt
			? formatDateTime(bot.limitResetsAt)
			: null;
	const retry =
		bot.state === "idle" && bot.retryAt
			? formatDateTime(bot.retryAt, { timeStyle: "short" })
			: null;
	return (
		<span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
			<span className={cn("size-2 shrink-0 rounded-full", dot)} aria-hidden />
			{i18n._(label)}
			{until && (
				<span>
					· <Trans>goes on at {until}</Trans>
				</span>
			)}
			{retry && (
				<span>
					· <Trans>tries again at {retry}</Trans>
				</span>
			)}
		</span>
	);
}
