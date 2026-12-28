import { useLingui } from "@lingui/react/macro";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { useMatchRoute } from "renderer/hooks/useMatchRoute";
import { electronTrpc } from "renderer/lib/electron-trpc";
import { NOTIFICATION_EVENTS } from "shared/constants";
import { useForkBots } from "../../hooks/useForkBots";
import { forkNotify } from "../../utils/forkNotify";
import { forkBotAlerts } from "../ForkBots/utils/forkBotAlerts";

/** Tells the user when a bot asks something or cannot go on. */
export function ForkBotAlerts() {
	const { t } = useLingui();
	const navigate = useNavigate();
	const isOpen = !!useMatchRoute()({ to: "/bots", fuzzy: true });
	const { data } = useForkBots({ every: 30_000, inBackground: true });
	const seen = useRef<ReadonlySet<string> | null>(null);

	electronTrpc.notifications.subscribe.useSubscription(undefined, {
		onData: (event) => {
			if (
				event.type === NOTIFICATION_EVENTS.OPEN_ROUTE &&
				event.data?.path.startsWith("/bots")
			)
				void navigate({ href: event.data.path });
		},
	});

	useEffect(() => {
		if (!data) return;
		const next = forkBotAlerts(seen.current, data);
		seen.current = next.seen;
		if (isOpen && document.hasFocus()) return;
		for (const bot of new Set(next.fresh.map((alert) => alert.bot))) {
			const [first, ...others] = next.fresh.filter(
				(alert) => alert.bot === bot,
			);
			if (!first) continue;
			const count = others.length + 1;
			const reason = first.text ?? "";
			void forkNotify({
				title: bot.name,
				body:
					others.length > 0
						? t({ message: `Things that need you: ${count}` })
						: first.kind === "approval"
							? t({ message: "Approve workspace" })
							: first.kind === "question"
								? reason
								: first.kind === "paused"
									? t({ message: `It paused itself: ${reason}` })
									: t({ message: "It could not handle an event." }),
				clickPath: `/bots?bot=${encodeURIComponent(bot.id)}`,
				id: `fork-bot-${bot.id}`,
			}).catch((error) =>
				console.warn("[fork-bots] notification failed:", error),
			);
		}
	}, [data, isOpen, t]);
	return null;
}
