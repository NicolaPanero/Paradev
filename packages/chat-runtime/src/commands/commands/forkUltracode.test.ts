import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { FakeHarness } from "../../harness/fake";
import type { HarnessStartOptions } from "../../harness/types";
import { createTestRuntime } from "../../testing/testRuntime";
import { waitFor } from "../../testing/testUtils";

const toggle = (currentValue: string) => ({
	id: "ultracode",
	label: "Ultracode",
	currentValue,
	options: [
		{ id: "on", label: "On" },
		{ id: "off", label: "Off" },
	],
});

test("a chat keeps its ultracode choice when its agent starts again, and a new chat starts without it", async () => {
	const starts: HarnessStartOptions[] = [];
	const runtime = createTestRuntime({
		harnesses: new Map([
			[
				"fake",
				() => {
					const harness = new FakeHarness({
						start: [
							{
								kind: "session",
								session: {
									status: "idle",
									harnessSessionId: "native",
									configOptions: [toggle("on")],
								},
							},
						],
						turns: [],
					});
					const start = harness.start.bind(harness);
					harness.start = (options) => {
						starts.push(options);
						return start(options);
					};
					return harness;
				},
			],
		]),
	});
	const input = {
		scopeId: "ws",
		harness: "fake",
		cwd: "/project",
	};
	try {
		const first = runtime.commands.createSession({
			...input,
			commandId: randomUUID(),
			ultracode: "on",
			rememberSelections: true,
		});
		expect(starts.at(-1)?.ultracode).toBe("on");
		await waitFor(
			() => runtime.live.require(first.sessionId).state.status === "idle",
		);
		await runtime.commands.closeSession({ sessionId: first.sessionId });

		runtime.commands.createSession({
			...input,
			commandId: randomUUID(),
			resume: {
				harnessSessionId: "native",
				replacesSessionId: first.sessionId,
			},
		});
		expect(starts).toHaveLength(2);
		expect(starts.at(-1)?.ultracode).toBe("on");

		runtime.commands.createSession({ ...input, commandId: randomUUID() });
		expect(starts).toHaveLength(3);
		expect(starts.at(-1)?.ultracode).toBeUndefined();
	} finally {
		await runtime.dispose();
	}
});
