import { expect, mock, test } from "bun:test";
import { act, flush, renderHook } from "renderer/test-utils/fork-ui";
import { useForkDirectSwitch } from "./useForkDirectSwitch";

type Request = { direct?: boolean };

function open(
	request: Request | null,
	overrides: Partial<Parameters<typeof useForkDirectSwitch>[0]> = {},
) {
	const run = mock(async () => true);
	const isBusy = mock(async () => false);
	const view = renderHook(
		(props: Parameters<typeof useForkDirectSwitch<Request>>[0]) =>
			useForkDirectSwitch(props),
		{
			initialProps: {
				request,
				ready: true,
				possible: true,
				isBusy,
				run,
				...overrides,
			},
		},
	);
	return { ...view, run, isBusy };
}

test("a direct switch runs once, as soon as everything it needs is loaded", async () => {
	const request = { direct: true };
	const run = mock(async () => true);
	const isBusy = async () => false;
	const { result, rerender } = open(request, { ready: false, run, isBusy });
	await flush();
	expect(run).not.toHaveBeenCalled();
	const loaded = { request, ready: true, possible: true, isBusy, run };
	rerender(loaded);
	await flush();
	rerender({ ...loaded });
	await flush();
	expect(run).toHaveBeenCalledTimes(1);
	expect(result.current).toBe(true);
});

test("the dialog asks when the switch is not possible, the agent works or the switch fails", async () => {
	for (const reason of [
		{ possible: false },
		{ isBusy: async () => true },
		{ run: async () => false },
	]) {
		const { result, run } = open({ direct: true }, reason);
		await flush();
		expect(result.current).toBe(false);
		expect(run).not.toHaveBeenCalled();
	}
});

test("a switch cancelled during the check does not run", async () => {
	let answer!: (busy: boolean) => void;
	const isBusy = () =>
		new Promise<boolean>((resolve) => {
			answer = resolve;
		});
	const run = mock(async () => true);
	const { rerender } = open({ direct: true }, { isBusy, run });
	await flush();
	rerender({ request: null, ready: true, possible: true, isBusy, run });
	await act(async () => answer(false));
	expect(run).not.toHaveBeenCalled();
});

test("a request with options always asks", async () => {
	const { result, run } = open({});
	await flush();
	expect(result.current).toBe(false);
	expect(run).not.toHaveBeenCalled();
});
