import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { readCursorAccessToken } from "../trpc/router/usage/history/cursor";
import type { ForkBotLogin, ForkBotRelay } from "./fork-bot-login";
import {
	type ForkSignIn,
	forkFreshSignIn,
	forkRenewOnce,
	forkRunClient,
	forkTokenClaims,
} from "./fork-bot-renewal";
import { forkWriteSettings } from "./fork-bot-setup";

const HOST = "api2.cursor.sh";
const KEEP_MS = 60_000;
/** With a longer path, the client shares a folder in `/tmp` with all its other chats. */
const LONGEST_HOME = 83;
/** The choice of the model in a normal chat, and how the user wants commits. */
const KEPT = [
	"attribution",
	"exploreSubagentModel",
	"hasChangedDefaultModel",
	"maxMode",
	"maxModeAutoEnabled",
	"model",
	"modelParameters",
	"selectedModel",
];

const signInOf = (token: string): ForkSignIn => ({
	authorization: `Bearer ${token}`,
	endsAtMs: Number(forkTokenClaims(token)?.exp) * 1000,
});

/** The official client changes an API key into a sign-in in this way. */
async function exchangeKey(key: string): Promise<string> {
	const answer = await fetch(`https://${HOST}/auth/exchange_user_api_key`, {
		method: "POST",
		headers: {
			authorization: `Bearer ${key}`,
			"content-type": "application/json",
		},
		body: "{}",
		signal: AbortSignal.timeout(20_000),
	}).catch(() => null);
	if (!answer || answer.status >= 500)
		throw new Error("Cursor cannot be reached. Try again later.");
	const { accessToken } = (answer.ok ? await answer.json() : {}) as {
		accessToken?: unknown;
	};
	if (typeof accessToken !== "string")
		throw new Error(
			"Cursor did not accept the API key of this agent. Check it in the settings of the agent.",
		);
	return accessToken;
}

async function userSettings(env: NodeJS.ProcessEnv) {
	const folder = env.CURSOR_CONFIG_DIR?.trim() || join(homedir(), ".cursor");
	try {
		const saved = JSON.parse(
			await readFile(join(folder, "cli-config.json"), "utf8"),
		);
		return Object.fromEntries(
			KEPT.flatMap((name) => (name in saved ? [[name, saved[name]]] : [])),
		);
	} catch {
		return {};
	}
}

function setUp(
	{ home, url, token }: ForkBotRelay,
	settings: Record<string, unknown>,
): NodeJS.ProcessEnv {
	if (home.length > LONGEST_HOME)
		throw new Error(
			"Protected Cursor bots need a shorter path for the folder of Paradev.",
		);
	forkWriteSettings(
		home,
		"cli-config.json",
		JSON.stringify({
			...settings,
			version: 1,
			editor: { vimMode: false },
			permissions: { allow: [], deny: [] },
			network: { useHttp1ForAgent: true },
		}),
	);
	return {
		AGENT_CLI_CREDENTIAL_STORE: "memory",
		CURSOR_AGENT_DISABLE_DEBUG_LOG: "1",
		CURSOR_API_ENDPOINT: url,
		CURSOR_AUTH_TOKEN: token,
		CURSOR_CONFIG_DIR: home,
		CURSOR_DATA_DIR: home,
	};
}

/** The account of a normal chat: the API key of the agent, or the sign-in of Cursor. */
export async function forkCursorLogin(
	env: NodeJS.ProcessEnv,
	binary: string,
	{
		exchange = exchangeKey,
		stored = readCursorAccessToken,
		run = forkRunClient,
	} = {},
): Promise<ForkBotLogin> {
	const custom = env.CURSOR_API_ENDPOINT?.replace(/\/$/, "");
	if (custom && custom !== `https://${HOST}`)
		throw new Error("Protected bots need the standard address of the provider");
	const key = env.CURSOR_API_KEY?.trim();
	const given = env.CURSOR_AUTH_TOKEN?.trim();
	const fixed = key || given;
	let last: { at: number; signIn: ForkSignIn } | undefined;
	const read = async () => {
		if (last && (fixed || Date.now() - last.at < KEEP_MS)) return last.signIn;
		const token = key ? await exchange(key) : given || (await stored());
		if (!token)
			throw new Error(
				"Cursor is signed out. Run `cursor-agent login` and try again.",
			);
		last = { at: Date.now(), signIn: signInOf(token) };
		return last.signIn;
	};
	const renew = async () => {
		last = undefined;
		if (!fixed) await forkRenewOnce("cursor", () => run(binary, ["models"]));
	};
	await read();
	const settings = await userSettings(env);
	return {
		host: HOST,
		root: "",
		setUp: (relay) => setUp(relay, settings),
		async sign(rejected) {
			const { authorization } = await forkFreshSignIn(read, renew, rejected);
			return { authorization };
		},
	};
}
