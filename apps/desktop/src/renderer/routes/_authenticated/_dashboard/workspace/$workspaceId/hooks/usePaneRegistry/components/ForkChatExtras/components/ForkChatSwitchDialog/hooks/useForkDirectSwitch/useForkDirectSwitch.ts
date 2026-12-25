import { useEffect, useRef, useState } from "react";

/**
 * Runs a switch that needs no answer from the user. It returns false when the
 * dialog has to ask: the switch is not possible as requested, the chat has work
 * that it changes, or the switch failed.
 */
export function useForkDirectSwitch<Request extends { direct?: boolean }>({
	request,
	ready,
	possible,
	refresh,
	mustAsk,
	run,
}: {
	request: Request | null;
	/** Everything `possible` depends on is loaded for this request. */
	ready: boolean;
	possible: boolean;
	/** Loads it again: a cached refusal can be older than the user's new account. */
	refresh: () => Promise<unknown>;
	mustAsk: () => Promise<boolean>;
	/** Resolves to false when the user has to choose again. */
	run: () => Promise<boolean>;
}): boolean {
	const [asking, setAsking] = useState<Request | null>(null);
	const [refreshed, setRefreshed] = useState<Request | null>(null);
	const refreshing = useRef<Request | null>(null);
	const started = useRef<Request | null>(null);
	const current = useRef(request);
	current.current = request;
	const actions = useRef({ refresh, mustAsk, run });
	actions.current = { refresh, mustAsk, run };
	const direct = request?.direct === true && asking !== request;
	useEffect(() => {
		if (!direct || !ready || started.current === request) return;
		if (!possible && refreshed !== request) {
			if (refreshing.current === request) return;
			refreshing.current = request;
			const settle = () => {
				if (current.current === request) setRefreshed(request);
			};
			void actions.current.refresh().then(settle, settle);
			return;
		}
		started.current = request;
		if (!possible) {
			setAsking(request);
			return;
		}
		void (async () => {
			const asks = await actions.current.mustAsk();
			if (current.current !== request) return;
			const switched = !asks && (await actions.current.run());
			if (!switched && current.current === request) setAsking(request);
		})();
	}, [direct, ready, possible, refreshed, request]);
	return direct;
}
