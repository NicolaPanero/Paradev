import { Trans } from "@lingui/react/macro";
import { formatNumber } from "@superset/i18n/format";
import type { ForkBot } from "@superset/shared/fork-integrations";

/** Why a bot does not go on, and what the user can do about it. */
export function ForkBotNotice({ bot }: { bot: ForkBot }) {
	const limit = formatNumber(bot.maxWakes);
	const text =
		bot.state === "needs_input" ? (
			<Trans>Its chat waits for your answer. Open the chat to go on.</Trans>
		) : bot.state === "limited" ? (
			<Trans>
				It goes on by itself when the limit ends. To go on now, give it another
				account or another agent.
			</Trans>
		) : bot.state === "request_limit" ? (
			<Trans>
				It goes on by itself tomorrow. To go on now, raise the number of model
				requests in its settings.
			</Trans>
		) : bot.state === "daily_limit" ? (
			<Trans>
				Events already woke it up {limit} times today. The next ones wait until
				tomorrow. You can still write to it, or raise the limit.
			</Trans>
		) : bot.stopped ? (
			<Trans>
				Events wait until you resume it. Then it starts a new chat and knows
				only what is in its memory.
			</Trans>
		) : bot.paused ? (
			<Trans>Events wait until you resume it. You can still write to it.</Trans>
		) : null;
	if (!text && !bot.pausedReason) return null;
	return (
		<div
			role={bot.pausedReason ? "alert" : undefined}
			className="space-y-1 rounded-xl border border-warning/40 bg-warning/5 p-4 text-sm"
		>
			{bot.pausedReason ? (
				<>
					<p>
						<Trans>
							It paused itself because it cannot work now. Solve the problem,
							then resume it.
						</Trans>
					</p>
					<p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
						{bot.pausedReason}
					</p>
				</>
			) : (
				<p>{text}</p>
			)}
		</div>
	);
}
