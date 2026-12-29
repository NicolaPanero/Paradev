import { afterEach, expect, setSystemTime, spyOn, test } from "bun:test";
import { act, cleanup, render } from "renderer/test-utils/fork-ui";
import { ForkRelativeTime } from "./ForkRelativeTime";

const START = Date.parse("2026-12-24T08:00:00.000Z");
const at = (ms: number) => new Date(START + ms).toISOString();

afterEach(() => {
	cleanup();
	setSystemTime();
});

test("the label follows the clock and never points to the future", () => {
	const ticks: (() => void)[] = [];
	const timer = spyOn(globalThis, "setInterval").mockImplementation(((
		tick: () => void,
	) => ticks.push(tick)) as unknown as typeof setInterval);
	try {
		setSystemTime(START);
		const view = render(<ForkRelativeTime value={at(-4_000)} />);
		expect(view.container.textContent).toBe("4 seconds ago");

		setSystemTime(START + 60_000);
		act(() => {
			for (const tick of ticks) tick();
		});
		expect(view.container.textContent).toBe("1 minute ago");

		view.rerender(<ForkRelativeTime value={at(90_000)} />);
		expect(view.container.textContent).toBe("now");
	} finally {
		timer.mockRestore();
	}
});
