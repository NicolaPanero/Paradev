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
	mustAsk,
	run,
}: {
	request: Request | null;
	/** Everything `possible` depends on is loaded for this request. */
	ready: boolean;
	possible: boolean;
	mustAsk: () => Promise<boolean>;
	/** Resolves to false when the user has to choose again. */
	run: () => Promise<boolean>;
}): boolean {
	const [asking, setAsking] = useState<Request | null>(null);
	const started = useRef<Request | null>(null);
	const current = useRef(request);
	current.current = request;
	const actions = useRef({ mustAsk, run });
	actions.current = { mustAsk, run };
	const direct = request?.direct === true && asking !== request;
	useEffect(() => {
		if (!direct || !ready || started.current === request) return;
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
	}, [direct, ready, possible, request]);
	return direct;
}
