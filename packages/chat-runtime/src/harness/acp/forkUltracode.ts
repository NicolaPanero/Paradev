import { ultracodeOption } from "@superset/chat/core";
import type { SessionConfigOption } from "@superset/chat/protocol";

export function forkListsBoolean(
	id: string,
	always: string,
	{ forkBooleanConfigIds }: { forkBooleanConfigIds?: readonly string[] },
): boolean {
	return id === always || forkBooleanConfigIds?.includes(id) === true;
}

/** Waits for the choices already sent: the model decides whether ultracode exists. */
export async function forkApplyUltracode(
	wanted: string | undefined,
	inFlight: Iterable<Promise<unknown>>,
	session: {
		options: () => SessionConfigOption[];
		change: (id: string, value: string) => Promise<unknown>;
	},
): Promise<void> {
	if (!wanted) return;
	await Promise.allSettled([...inFlight]);
	const option = ultracodeOption(session.options());
	if (!option || option.currentValue === wanted) return;
	try {
		await session.change(option.id, wanted);
	} catch (error) {
		console.warn("[acp] the agent did not take the ultracode choice", error);
	}
}
