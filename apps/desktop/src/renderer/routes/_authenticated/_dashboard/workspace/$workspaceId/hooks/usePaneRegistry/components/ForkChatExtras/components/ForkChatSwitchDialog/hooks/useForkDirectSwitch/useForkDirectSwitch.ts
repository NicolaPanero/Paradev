import { useEffect, useRef, useState } from "react";

/**
 * Runs a switch that needs no answer from the user. It returns false when the
 * dialog has to ask: the switch is not possible as requested, the agent is
 * working, or the switch failed.
 */
export function useForkDirectSwitch<Request extends { direct?: boolean }>({
	request,
	ready,
	possible,
	isBusy,
	run,
}: {
	request: Request | null;
	/** Everything `possible` depends on is loaded for this request. */
	ready: boolean;
	possible: boolean;
	isBusy: () => Promise<boolean>;
	/** Resolves to false when the user has to choose again. */
	run: () => Promise<boolean>;
}): boolean {
	const [asking, setAsking] = useState<Request | null>(null);
	const started = useRef<Request | null>(null);
	const current = useRef(request);
	current.current = request;
	const actions = useRef({ isBusy, run });
	actions.current = { isBusy, run };
	const direct = request?.direct === true && asking !== request;
	useEffect(() => {
		if (!direct || !ready || started.current === request) return;
		started.current = request;
		if (!possible) {
			setAsking(request);
			return;
		}
		void (async () => {
			const busy = await actions.current.isBusy();
			if (current.current !== request) return;
			const switched = !busy && (await actions.current.run());
			if (!switched && current.current === request) setAsking(request);
		})();
	}, [direct, ready, possible, request]);
	return direct;
}
