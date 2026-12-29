import { expect, test } from "bun:test";
import type { SessionConfigOption } from "@superset/chat/protocol";
import type { AdapterEvent, HarnessStartOptions } from "../types";
import { AcpAdapter, type AcpAdapterOptions } from "./acpAdapter";
import { forkApplyUltracode } from "./forkUltracode";
import type { AcpTransportHandlers } from "./rpcClient";

type Frame = {
	id?: number;
	method?: string;
	params?: Record<string, unknown>;
};

function start(
	options: Pick<AcpAdapterOptions, "forkBooleanConfigIds">,
	selections: Partial<HarnessStartOptions> = {},
	offered = true,
) {
	const sent: Frame[] = [];
	const values: Record<string, unknown> = { model: "opus", ultracode: false };
	const configOptions = () => [
		{
			id: "model",
			name: "Model",
			category: "model",
			type: "select",
			currentValue: values.model,
			options: [
				{ value: "opus", name: "Opus" },
				{ value: "sonnet", name: "Sonnet" },
			],
		},
		...(offered
			? [
					{
						id: "ultracode",
						name: "Ultracode",
						category: "model_config",
						type: "boolean",
						currentValue: values.ultracode,
					},
				]
			: []),
	];
	const answer = ({ method, params }: Frame): unknown => {
		if (method === "initialize") return { protocolVersion: 1 };
		if (method === "session/new")
			return { sessionId: "sess-1", configOptions: configOptions() };
		if (method === "session/set_config_option") {
			values[String(params?.configId)] = params?.value;
			return { configOptions: configOptions() };
		}
		if (method === "session/prompt") return { stopReason: "end_turn" };
		return null;
	};
	const adapter = new AcpAdapter({
		command: "fake",
		startOptionsGraceMs: 0,
		...options,
		createTransport: (_options, handlers: AcpTransportHandlers) => ({
			send: (line) => {
				const frame = JSON.parse(line) as Frame;
				sent.push(frame);
				if (frame.id === undefined || !frame.method) return;
				queueMicrotask(() =>
					handlers.onLine(
						JSON.stringify({
							jsonrpc: "2.0",
							id: frame.id,
							result: answer(frame),
						}),
					),
				);
			},
			close: async () => undefined,
		}),
	});
	const events: AdapterEvent[] = [];
	void (async () => {
		for await (const event of adapter.start({ cwd: "/work", ...selections }))
			events.push(event);
	})();
	const offeredOptions = (): SessionConfigOption[] =>
		events
			.flatMap((event) =>
				event.kind === "session" && event.session.configOptions
					? [event.session.configOptions]
					: [],
			)
			.at(-1) ?? [];
	return { adapter, sent, offeredOptions };
}

async function settle(): Promise<void> {
	for (let turn = 0; turn < 4; turn++)
		await new Promise((resolve) => setTimeout(resolve, 0));
}

const requests = (sent: Frame[]) =>
	sent
		.filter(({ method }) =>
			["session/set_config_option", "session/prompt"].includes(method ?? ""),
		)
		.map(({ method, params }) =>
			method === "session/prompt"
				? "prompt"
				: `${params?.configId}=${params?.value}`,
		);

test("the ultracode option shows only where the host asks for it, and changes as a boolean", async () => {
	const plain = start({});
	await settle();
	expect(plain.offeredOptions().map(({ id }) => id)).toEqual(["model"]);
	await plain.adapter.dispose();

	const { adapter, sent, offeredOptions } = start({
		forkBooleanConfigIds: ["ultracode"],
	});
	await settle();
	expect(offeredOptions().at(-1)).toMatchObject({
		id: "ultracode",
		label: "Ultracode",
		currentValue: "off",
	});
	expect(await adapter.setConfigOption("ultracode", "on")).toBe(true);
	expect(sent.at(-1)?.params).toEqual({
		sessionId: "sess-1",
		configId: "ultracode",
		type: "boolean",
		value: true,
	});
	expect(offeredOptions().at(-1)?.currentValue).toBe("on");
	await adapter.dispose();
});

test("a chat that starts with ultracode turns it on after its model and before its first prompt", async () => {
	const { adapter, sent } = start(
		{ forkBooleanConfigIds: ["ultracode"] },
		{ modelId: "sonnet", ultracode: "on" },
	);
	adapter.prompt([{ type: "text", text: "Go" }]);
	await settle();
	expect(requests(sent)).toEqual(["model=sonnet", "ultracode=true", "prompt"]);
	await adapter.dispose();
});

test("a model without ultracode starts without it and still takes the prompt", async () => {
	const { adapter, sent } = start(
		{ forkBooleanConfigIds: ["ultracode"] },
		{ ultracode: "on" },
		false,
	);
	adapter.prompt([{ type: "text", text: "Go" }]);
	await settle();
	expect(requests(sent)).toEqual(["prompt"]);
	await adapter.dispose();
});

test("a choice the agent already has is not sent again", async () => {
	const changes: string[] = [];
	const option = {
		id: "ultracode",
		label: "Ultracode",
		currentValue: "on",
		options: [
			{ id: "on", label: "On" },
			{ id: "off", label: "Off" },
		],
	};
	const apply = (wanted: string | undefined) =>
		forkApplyUltracode(wanted, [Promise.reject(new Error("model refused"))], {
			options: () => [option],
			change: async (_id, value) => {
				changes.push(value);
			},
		});
	await apply("on");
	expect(changes).toEqual([]);
	await apply("off");
	expect(changes).toEqual(["off"]);
});
