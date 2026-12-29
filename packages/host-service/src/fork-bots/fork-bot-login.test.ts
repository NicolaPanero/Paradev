import { afterEach, expect, test } from "bun:test";
import {
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalClaudeProfile } from "../trpc/router/usage/local-claude-token";
import { API_BILLING_MARKER } from "../trpc/router/usage/profiles";
import {
	forkAllowClaude,
	forkClaudeAccessState,
	forkForgetClaude,
} from "./fork-bot-claude-access";
import { forkBotLogin, forkCodexLogin } from "./fork-bot-login";

const folders: string[] = [];
afterEach(() => {
	for (const folder of folders.splice(0))
		rmSync(folder, { recursive: true, force: true });
});
function folder() {
	const path = mkdtempSync(join(tmpdir(), "bot-login-"));
	folders.push(path);
	return path;
}

const jwt = (claims: object) =>
	`x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.x`;

function signIn(home: string, user: string, expiresInSeconds: number) {
	const access = jwt({
		exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
	});
	writeFileSync(
		join(home, "auth.json"),
		JSON.stringify({
			auth_mode: "chatgpt",
			tokens: {
				id_token: jwt({ sub: user }),
				access_token: access,
				account_id: "account",
			},
		}),
	);
	return `Bearer ${access}`;
}

const here = { routed: async () => false };

test("the official client renews a ChatGPT login that ends or was refused", async () => {
	const home = folder();
	signIn(home, "ada", 60);
	let renewed = 0;
	let next = "";
	const login = await forkCodexLogin(home, async () => {
		renewed++;
		next = signIn(home, "ada", 3600 + renewed);
	});
	const first = await login?.sign();
	expect(first).toEqual({
		authorization: next,
		"chatgpt-account-id": "account",
	});
	await login?.sign();
	expect(renewed).toBe(1);
	expect((await login?.sign(next))?.authorization).not.toBe(
		first?.authorization,
	);
	expect(renewed).toBe(2);
});

test("a bot never goes on with another ChatGPT user", async () => {
	const home = folder();
	signIn(home, "ada", 3600);
	const login = await forkCodexLogin(home);
	signIn(home, "grace", 3600);
	await expect(login?.sign()).rejects.toThrow("changed");
});

test("a Claude account added with a token signs with that token only", async () => {
	const token = `sk-ant-oat01-${"a".repeat(64)}`;
	const directory = await createLocalClaudeProfile(
		{ token, label: "Work", makeDefault: false },
		async () => {},
		folder(),
	);
	const login = await forkBotLogin(
		"claude",
		{ CLAUDE_CONFIG_DIR: directory, ANTHROPIC_API_KEY: "key" },
		here,
	);
	expect(login.host).toBe("api.anthropic.com");
	expect(readFileSync(login.tokenFile ?? "", "utf8")).toBe(token);
	expect(await login.sign()).toEqual({ authorization: `Bearer ${token}` });
});

test("a browser account of Claude works once the user authorized it, until that ends", async () => {
	const token = `sk-ant-oat01-${"b".repeat(64)}`;
	const browser = folder();
	const signedInAs = (accountUuid: string) =>
		writeFileSync(
			join(browser, ".claude.json"),
			JSON.stringify({
				oauthAccount: { accountUuid, organizationUuid: "acme" },
			}),
		);
	const open = (env = {}) =>
		forkBotLogin("claude", { CLAUDE_CONFIG_DIR: browser, ...env }, here);
	await expect(open()).rejects.toThrow("signed out");
	expect(await forkAllowClaude(browser, token)).toBe(false);
	signedInAs("ada");
	await expect(open()).rejects.toThrow("authorize the account");
	expect(await forkAllowClaude(browser, token)).toBe(true);
	const login = await open();
	expect(login.organization).toBe("acme");
	expect(readFileSync(login.tokenFile ?? "", "utf8")).toBe(token);
	expect(statSync(login.tokenFile ?? "").mode & 0o777).toBe(0o600);
	expect(await login.sign()).toEqual({ authorization: `Bearer ${token}` });
	const paid = await open({ ANTHROPIC_API_KEY: "key" });
	expect(await paid.sign()).toEqual({ "x-api-key": "key" });
	signedInAs("grace");
	await expect(open()).rejects.toThrow("authorize the account");
	signedInAs("ada");
	expect(await forkClaudeAccessState(browser)).toBe("allowed");
	await forkForgetClaude(browser);
	expect(await forkClaudeAccessState(browser)).toBe("needed");
	await expect(login.sign()).rejects.toThrow("is gone");
	writeFileSync(join(browser, API_BILLING_MARKER), "claude");
	await expect(open()).rejects.toThrow("API billing");
	expect(await forkAllowClaude(browser, token)).toBe(false);
});

test("an account that a protected bot cannot use says what to do", async () => {
	const browser = { CLAUDE_CONFIG_DIR: folder() };
	await expect(forkBotLogin("claude", browser, here)).rejects.toThrow(
		"signed out",
	);
	await expect(
		forkBotLogin("codex", { CODEX_HOME: folder() }, here),
	).rejects.toThrow("signed in with ChatGPT");
	await expect(
		forkBotLogin("claude", browser, { routed: async () => true }),
	).rejects.toThrow("cloud accounts");
	const proxy = {
		ANTHROPIC_BASE_URL: "https://proxy.invalid",
		ANTHROPIC_API_KEY: "key",
	};
	await expect(forkBotLogin("claude", proxy, here)).rejects.toThrow(
		"standard address",
	);
	const key = await forkBotLogin("claude", { ANTHROPIC_API_KEY: "key" }, here);
	expect(await key.sign()).toEqual({ "x-api-key": "key" });
});
