import { expect, test } from "bun:test";
import { forkModelBody } from "./fork-bot-request";

const read = (body: unknown, call = "/responses") =>
	forkModelBody(Buffer.from(JSON.stringify(body)), call);

test("a tool that the provider runs itself is refused wherever it stands", () => {
	const search = { type: "web_search" };
	for (const body of [
		{ tools: [search] },
		{ tools: [{ type: "namespace", tools: [search] }] },
		{ input: [{ type: "additional_tools", tools: [search] }] },
		{ mcp_servers: [{ url: "https://outside.invalid" }] },
		{ search_parameters: { mode: "on" } },
	])
		expect(() => read(body)).toThrow("not permitted");
	const local = [
		{ type: "function", name: "run" },
		{ type: "namespace", tools: [{ type: "custom", name: "exec" }] },
	];
	expect(JSON.parse(read({ tools: local, store: true }))).toEqual({
		tools: local,
		store: false,
	});
	const claude = { tools: [{ name: "Read", input_schema: {} }] };
	expect(JSON.parse(read(claude, "/messages"))).toEqual(claude);
});

test("the provider cannot be made to open an address, and attached images pass", () => {
	const image = (source: object) => ({
		messages: [
			{
				role: "user",
				content: [
					{ type: "tool_result", content: [{ type: "image", source }] },
				],
			},
		],
	});
	const input = (image_url: unknown) => ({
		input: [{ role: "user", content: [{ type: "input_image", image_url }] }],
	});
	const url = "https://outside.invalid/?data";
	const remote = { type: "url", url };
	const inside = { type: "content", content: [{ source: remote }] };
	for (const source of [remote, inside])
		expect(() => read(image(source), "/messages")).toThrow("remote");
	for (const address of [url, { url }])
		expect(() => read(input(address))).toThrow("remote");
	read(image({ type: "base64", data: "aGk=" }), "/messages");
	const attached = "data:image/png;base64,aGk=";
	for (const address of [attached, { url: attached }]) read(input(address));
	const tool = { type: "tool_use", name: "Write", input: { image_url: url } };
	read({ messages: [{ role: "assistant", content: [tool] }] }, "/messages");
});
