import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { forkCursorLogin } from "./fork-bot-cursor-login";

const folders: string[] = [];
afterEach(() => {
	for (const folder of folders.splice(0))
		rmSync(folder, { recursive: true, force: true });
});
function folder() {
	const path = mkdtempSync(join(tmpdir(), "cursor-"));
	folders.push(path);
	return path;
}

const signInFor = (user: string, seconds: number) => {
	const claims = { sub: user, exp: Math.floor(Date.now() / 1000) + seconds };
	return `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.x`;
};
const unused = async () => {
	throw new Error("not for this account");
};

test("the official client of Cursor renews a sign-in that ends", async () => {
	let token = signInFor("ada", 60);
	const commands: string[][] = [];
	const login = await forkCursorLogin({}, "/bin/cursor-agent", {
		exchange: unused,
		stored: async () => token,
		run: async (binary, args) => {
			commands.push([binary, ...args]);
			token = signInFor("ada", 3600);
		},
	});
	expect(await login.sign()).toEqual({ authorization: `Bearer ${token}` });
	await login.sign();
	expect(commands).toEqual([["/bin/cursor-agent", "models"]]);
});

test("an API key of Cursor becomes a sign-in, and a new one after a refusal", async () => {
	let exchanged = 0;
	const login = await forkCursorLogin(
		{ CURSOR_API_KEY: "fixture-key", CURSOR_AUTH_TOKEN: "fixture-token" },
		"cursor-agent",
		{
			exchange: async (key) => signInFor(`${key}-${++exchanged}`, 3600),
			stored: unused,
			run: unused,
		},
	);
	const first = await login.sign();
	expect(await login.sign()).toEqual(first);
	expect(exchanged).toBe(1);
	expect(await login.sign(first.authorization)).not.toEqual(first);
	expect(exchanged).toBe(2);
});

test("a protected Cursor gets the model of the user and nothing about the account", async () => {
	const user = folder();
	writeFileSync(
		join(user, "cli-config.json"),
		JSON.stringify({
			model: { modelId: "gpt" },
			attribution: { attributeCommitsToAgent: false },
			authInfo: { email: "fixture-mail" },
			permissions: { allow: ["Shell(*)"], deny: [] },
			approvalMode: "unrestricted",
		}),
	);
	const token = signInFor("fixture-user", 3600);
	const login = await forkCursorLogin(
		{ CURSOR_AUTH_TOKEN: token, CURSOR_CONFIG_DIR: user },
		"cursor-agent",
		{ exchange: unused, stored: unused, run: unused },
	);
	const home = folder();
	const relay = { home, url: "http://127.0.0.1:1", token: "temporary" };
	const env = await login.setUp(relay);
	expect(env).toMatchObject({
		CURSOR_API_ENDPOINT: relay.url,
		CURSOR_AUTH_TOKEN: "temporary",
		CURSOR_CONFIG_DIR: home,
	});
	const written = readFileSync(join(home, "cli-config.json"), "utf8");
	expect(JSON.parse(written)).toEqual({
		version: 1,
		model: { modelId: "gpt" },
		attribution: { attributeCommitsToAgent: false },
		editor: { vimMode: false },
		permissions: { allow: [], deny: [] },
		network: { useHttp1ForAgent: true },
	});
	expect(JSON.stringify(env)).not.toContain(token);
	expect(() =>
		login.setUp({ ...relay, home: `${home}${"x".repeat(80)}` }),
	).toThrow("a shorter path");
});

test("a Cursor account that a protected bot cannot use says what to do", async () => {
	const signedOut = { exchange: unused, stored: async () => null, run: unused };
	await expect(forkCursorLogin({}, "cursor-agent", signedOut)).rejects.toThrow(
		"cursor-agent login",
	);
	const proxy = { CURSOR_API_ENDPOINT: "https://proxy.invalid" };
	await expect(forkCursorLogin(proxy, "cursor-agent")).rejects.toThrow(
		"standard address",
	);
});
