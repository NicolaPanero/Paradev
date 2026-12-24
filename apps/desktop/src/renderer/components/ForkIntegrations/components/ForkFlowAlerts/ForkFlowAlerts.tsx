import { useLingui } from "@lingui/react/macro";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { useMatchRoute } from "renderer/hooks/useMatchRoute";
import { electronTrpc } from "renderer/lib/electron-trpc";
import { playRingtone } from "renderer/lib/ringtones/play";
import { electronTrpcClient } from "renderer/lib/trpc-client";
import { useRingtoneStore } from "renderer/stores/ringtone";
import { NOTIFICATION_EVENTS } from "shared/constants";
import { useForkFlowRuns } from "../../hooks/useForkFlowRuns";
import {
	FORK_FLOW_QUESTIONS,
	FORK_FLOW_REASONS,
	FORK_FLOW_STATE_LABELS,
} from "../ForkFlows/constants";
import { forkFlowAlerts } from "../ForkFlows/utils/forkFlowAlert";

async function notify(input: {
	title: string;
	body: string;
	clickPath: string;
	id: string;
}) {
	const { appChimes } =
		await electronTrpcClient.notifications.showNative.mutate({
			...input,
			chime: true,
		});
	if (!appChimes) return;
	const [muted, volume] = await Promise.all([
		electronTrpcClient.settings.getNotificationSoundsMuted.query(),
		electronTrpcClient.settings.getNotificationVolume.query(),
	]);
	await playRingtone({
		ringtoneId: useRingtoneStore.getState().selectedRingtoneId,
		volume,
		muted,
	});
}

/** Tells the user when a flow starts to need them. */
export function ForkFlowAlerts() {
	const { t, i18n } = useLingui();
	const navigate = useNavigate();
	const isOpen = !!useMatchRoute()({ to: "/flows", fuzzy: true });
	const { data } = useForkFlowRuns({ every: 30_000, inBackground: true });
	const seen = useRef<ReadonlyMap<string, string> | null>(null);

	electronTrpc.notifications.subscribe.useSubscription(undefined, {
		onData: (event) => {
			if (
				event.type === NOTIFICATION_EVENTS.OPEN_ROUTE &&
				event.data?.path.startsWith("/flows")
			)
				void navigate({ href: event.data.path });
		},
	});

	useEffect(() => {
		if (!data) return;
		const next = forkFlowAlerts(seen.current, data);
		seen.current = next.seen;
		const [run, ...others] = next.fresh;
		if (!run || (isOpen && document.hasFocus())) return;
		const text =
			run.state === "waiting"
				? FORK_FLOW_QUESTIONS[run.step]
				: run.state === "stopped" && run.reason
					? FORK_FLOW_REASONS[run.reason]
					: run.state === "ready"
						? FORK_FLOW_STATE_LABELS.ready
						: FORK_FLOW_STATE_LABELS.waiting;
		const count = next.fresh.length;
		void notify(
			others.length > 0
				? {
						title: t({ message: "Flows" }),
						body: t({ message: `Flows that need you: ${count}` }),
						clickPath: "/flows",
						id: "fork-flows",
					}
				: {
						title: run.title,
						body: i18n._(text),
						clickPath: `/flows?run=${encodeURIComponent(run.id)}`,
						id: `fork-flow-${run.id}`,
					},
		).catch((error) =>
			console.warn("[fork-flows] notification failed:", error),
		);
	}, [data, isOpen, t, i18n]);
	return null;
}
