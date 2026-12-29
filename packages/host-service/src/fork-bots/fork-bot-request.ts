const HOSTED = [
	"mcp_servers",
	"container",
	"previous_response_id",
	"conversation",
	"prompt",
	"background",
	"deferred",
	"search_parameters",
	"web_search_options",
];

type Fields = Record<string, unknown>;

const fields = (value: unknown): Fields =>
	value && typeof value === "object" ? (value as Fields) : {};
const list = (value: unknown): unknown[] =>
	Array.isArray(value) ? value : value === undefined ? [] : [value];

/** The provider runs any other tool itself, out of reach of the sandbox. */
function hostedTool(value: unknown): string | null {
	const tool = fields(value);
	if (tool.type === undefined && "input_schema" in tool) return null;
	if (tool.type === "function" || tool.type === "custom") return null;
	if (tool.type === "tool_search" && tool.execution === "client") return null;
	if (tool.type === "namespace")
		return list(tool.tools).map(hostedTool).find(Boolean) ?? null;
	return String(tool.type);
}

const isRemoteImage = (value: unknown) => {
	const address = fields(value).url ?? value;
	return !!address && !String(address).startsWith("data:");
};

/** The provider would open these addresses, which can carry data out. */
function remoteContent(value: unknown): boolean {
	const block = fields(value);
	const source = fields(block.source);
	return (
		source.type === "url" ||
		source.type === "file" ||
		isRemoteImage(block.image_url) ||
		!!block.file_url ||
		!!block.file_id ||
		!!fields(block.file).file_id ||
		[source.content, block.content, block.output]
			.flatMap(list)
			.some(remoteContent)
	);
}

/** Checks a model request, and refuses one that could act outside of the sandbox. */
export function forkModelBody(content: Buffer, call: string): string {
	const body = JSON.parse(content.toString("utf8"));
	if (!body || typeof body !== "object" || Array.isArray(body))
		throw new Error("The request is not valid");
	const field = HOSTED.find((name) => body[name]);
	if (field) throw new Error(`${field}: Extra inputs are not permitted`);
	const input = list(body.input);
	const tools = [body.tools, ...input.map((item) => fields(item).tools)];
	const tool = tools.flatMap(list).map(hostedTool).find(Boolean);
	if (tool)
		throw new Error(`tools: Input tag '${tool}' is not permitted in this bot`);
	if ([body.system, body.messages, input].flatMap(list).some(remoteContent))
		throw new Error("Content from a remote address is not permitted");
	if (call === "/responses" || body.store) body.store = false;
	return JSON.stringify(body);
}
