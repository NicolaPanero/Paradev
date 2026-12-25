import { expect, mock, test } from "bun:test";
import { act, flush, renderHook } from "renderer/test-utils/fork-ui";
import { useForkDirectSwitch } from "./useForkDirectSwitch";

type Request = { direct?: boolean };
const refresh = async () => {};

function open(
	request: Request | null,
	overrides: Partial<Parameters<typeof useForkDirectSwitch>[0]> = {},
) {
	const run = mock(async () => true);
	const mustAsk = mock(async () => false);
	const view = renderHook(
		(props: Parameters<typeof useForkDirectSwitch<Request>>[0]) =>
			useForkDirectSwitch(props),
		{
			initialProps: {
				request,
				ready: true,
				possible: true,
				refresh,
				mustAsk,
				run,
				...overrides,
			},
		},
	);
	return { ...view, run, mustAsk };
}

test("a direct switch runs once, as soon as everything it needs is loaded", async () => {
	const request = { direct: true };
	const run = mock(async () => true);
	const mustAsk = async () => false;
	const { result, rerender } = open(request, { ready: false, run, mustAsk });
	await flush();
	expect(run).not.toHaveBeenCalled();
	const loaded = {
		request,
		ready: true,
		possible: true,
		refresh,
		mustAsk,
		run,
	};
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
		{ possible: false, refresh: () => Promise.reject(new Error("offline")) },
		{ mustAsk: async () => true },
		{ run: async () => false },
	]) {
		const { result, run } = open({ direct: true }, reason);
		await flush();
		expect(result.current).toBe(false);
		expect(run).not.toHaveBeenCalled();
	}
});

test("a refusal is checked again once: the user can have added an account since", async () => {
	for (const added of [true, false]) {
		const request = { direct: true };
		let account = false;
		const refresh = mock(async () => {
			account = added;
		});
		const mustAsk = async () => false;
		const run = mock(async () => true);
		const { result } = renderHook(() =>
			useForkDirectSwitch({
				request,
				ready: true,
				possible: account,
				refresh,
				mustAsk,
				run,
			}),
		);
		await flush();
		expect(refresh).toHaveBeenCalledTimes(1);
		expect(run).toHaveBeenCalledTimes(added ? 1 : 0);
		expect(result.current).toBe(added);
	}
});

test("a switch cancelled during the check does not run", async () => {
	let answer!: (busy: boolean) => void;
	const mustAsk = () =>
		new Promise<boolean>((resolve) => {
			answer = resolve;
		});
	const run = mock(async () => true);
	const { rerender } = open({ direct: true }, { mustAsk, run });
	await flush();
	rerender({
		request: null,
		ready: true,
		possible: true,
		refresh,
		mustAsk,
		run,
	});
	await act(async () => answer(false));
	expect(run).not.toHaveBeenCalled();
});

test("a request with options always asks", async () => {
	const { result, run } = open({});
	await flush();
	expect(result.current).toBe(false);
	expect(run).not.toHaveBeenCalled();
});
