import { afterEach, expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readlinkSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "smol-toml";
import { forkGrokLogin } from "./fork-bot-grok";
import type { ForkBotLogin } from "./fork-bot-login";

const folders: string[] = [];
afterEach(() => {
	for (const folder of folders.splice(0))
		rmSync(folder, { recursive: true, force: true });
});
function folder(files: Record<string, string> = {}) {
	const path = realpathSync(mkdtempSync(join(tmpdir(), "grok-")));
	folders.push(path);
	for (const [name, content] of Object.entries(files))
		writeFileSync(join(path, name), content);
	return path;
}

const url = "http://127.0.0.1:1";
async function setUp(login: ForkBotLogin) {
	const home = folder();
	const env = await login.setUp({ home, url, token: "temporary" });
	const read = (name: string) => readFileSync(join(home, name), "utf8");
	const settings = read("config.toml");
	const auth = read("auth.json");
	return {
		home,
		env,
		config: parse(settings),
		auth: JSON.parse(auth),
		everything: JSON.stringify(env) + settings + auth,
	};
}

test("a model of Grok with a key of its own keeps it, the others use the shared key", async () => {
	const user = folder({
		"config.toml": `
[models]
default = "own"
max_retries = 2
[model.own]
model = "grok-x"
api_key = "fixture-own"
base_url = "https://models.invalid/api/v2"
extra_headers = { x-key = "fixture-header" }
[model.shared]
model = "grok-y"
[model.unsafe]
api_key = "fixture-unsafe"
base_url = "http://models.invalid/v1"
[mcp_servers.mail]
command = "mail"
`,
	});
	mkdirSync(join(user, "vendor"));
	const login = await forkGrokLogin(
		{ GROK_HOME: user, XAI_API_KEY: "fixture-shared" },
		"grok",
	);
	expect([login.host, login.root]).toEqual(["api.x.ai", "/v1"]);
	expect(await login.sign()).toEqual({
		authorization: "Bearer fixture-shared",
	});
	expect(login.others).toMatchObject([
		{ host: "models.invalid", root: "/api/v2" },
	]);
	expect(await login.others?.[0]?.sign()).toEqual({
		authorization: "Bearer fixture-own",
	});
	const { home, env, config, everything } = await setUp(login);
	expect(env).toMatchObject({ GROK_HOME: home, XAI_API_KEY: "temporary" });
	expect(config).toMatchObject({
		disable_web_search: true,
		features: { backend_tools: false },
		models: { default: "own", max_retries: 2 },
	});
	expect(config.model).toEqual({
		own: { model: "grok-x", base_url: `${url}/1/v1`, api_key: "temporary" },
		shared: { model: "grok-y" },
	});
	expect(config.mcp_servers).toBeUndefined();
	expect(everything).not.toContain("fixture-");
	expect(login.folders).toEqual([join(user, "vendor")]);
	expect(readlinkSync(join(home, "vendor"))).toBe(join(user, "vendor"));
});

test("the official client of Grok renews its sign-in, and the bot never sees it", async () => {
	const signIn = (key: string, endsInMs: number) =>
		JSON.stringify({
			"https://auth.x.ai::client": {
				key,
				refresh_token: "fixture-refresh",
				email: "fixture-mail",
				expires_at: new Date(Date.now() + endsInMs).toISOString(),
			},
		});
	const user = folder({ "auth.json": signIn("fixture-old", 60_000) });
	const commands: unknown[] = [];
	const login = await forkGrokLogin(
		{ GROK_HOME: user },
		"/bin/grok",
		async (binary, args, env) => {
			commands.push([binary, args.at(-1), env]);
			writeFileSync(join(user, "auth.json"), signIn("fixture-new", 3_600_000));
		},
	);
	expect(await login.sign()).toEqual({ authorization: "Bearer fixture-new" });
	expect(commands).toEqual([["/bin/grok", "models", { GROK_HOME: user }]]);
	const { env, auth, config, everything } = await setUp(login);
	expect(config.models).toEqual({ max_retries: 8 });
	expect(env.XAI_API_KEY).toBeUndefined();
	expect(Object.values(auth)).toMatchObject([{ key: "temporary" }]);
	expect(everything).not.toContain("fixture-");
});

test("a Grok account that a protected bot cannot use says what to do", async () => {
	const open = (
		files: Record<string, string>,
		env: Record<string, string> = {},
	) => forkGrokLogin({ GROK_HOME: folder(files), ...env }, "grok");
	await expect(open({})).rejects.toThrow("grok login");
	await expect(
		open(
			{},
			{ XAI_API_KEY: "key", GROK_MODELS_BASE_URL: "https://proxy.invalid" },
		),
	).rejects.toThrow("standard address");
	const broken = open({ "config.toml": '[model.own]\napi_key = "fixture-key' });
	const message = await broken.then(
		() => "",
		(error: Error) => error.message,
	);
	expect(message).toContain("not valid");
	expect(message).not.toContain("fixture-key");
	const own = await open({ "config.toml": '[model.own]\napi_key = "own"' });
	await expect(own.sign()).rejects.toThrow("needs the sign-in of Grok");
});
