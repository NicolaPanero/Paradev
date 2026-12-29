import { plainText } from "@superset/chats-core";
import type { ForkBot } from "@superset/shared/fork-integrations";

export interface ForkBotAlert {
	key: string;
	bot: ForkBot;
	kind: "approval" | "question" | "paused" | "failed";
	/** The question, or why the bot paused itself. */
	text: string | null;
}

/** What needs the user. A chat that waits for an answer notifies by itself. */
function alertsOf(bot: ForkBot): ForkBotAlert[] {
	const alert = (
		kind: ForkBotAlert["kind"],
		detail: string,
		text: string | null,
	): ForkBotAlert => ({ key: `${bot.id}:${kind}:${detail}`, bot, kind, text });
	return [
		...(bot.approvals ?? []).map(({ id }) => alert("approval", id, null)),
		...bot.questions.map(({ id, question }) =>
			alert("question", id, plainText(question)),
		),
		...(bot.pausedReason
			? [alert("paused", bot.pausedReason, bot.pausedReason)]
			: []),
		...Array.from({ length: bot.failed }, (_, index) =>
			alert("failed", String(index), null),
		),
	];
}

/**
 * What the bots started to need since the last look, and what to compare with
 * the next time. The first look only records.
 */
export function forkBotAlerts(
	seen: ReadonlySet<string> | null,
	bots: ForkBot[],
) {
	const alerts = bots.flatMap(alertsOf);
	return {
		seen: new Set(alerts.map(({ key }) => key)),
		fresh: seen ? alerts.filter(({ key }) => !seen.has(key)) : [],
	};
}
