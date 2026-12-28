import { existsSync, realpathSync, symlinkSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { parse, stringify, type TomlTable } from "smol-toml";
import type { ForkBotLogin, ForkBotRoute } from "./fork-bot-login";
import {
	type ForkSignIn,
	forkFreshSignIn,
	forkRenewOnce,
	forkRunClient,
} from "./fork-bot-renewal";
import { forkWriteSettings } from "./fork-bot-setup";

const API = "https://api.x.ai/v1";
const SIGN_IN_API = "https://cli-chat-proxy.grok.com/v1";
const ISSUER = "https://auth.x.ai";
/** The names under which Grok keeps a sign-in at xAI itself. */
const SIGN_IN = /^https:\/\/(accounts|auth)\.x\.ai(\/|::|$)/;

/** No field of these holds a secret, an address or a tool that the provider runs. */
const MODELS_FIELDS =
	"allowed_models default default_reasoning_effort disabled_models hidden_models max_completion_tokens max_retries session_summary stream_tool_calls temperature top_p".split(
		" ",
	);
const MODEL_FIELDS =
	"api_backend auto_compact_threshold_percent compaction_at_tokens compactions_remaining context_window description hidden max_completion_tokens max_request_bytes max_retries model model_family name reasoning_effort reasoning_efforts reasoning_summary stream_tool_calls supports_reasoning_effort supports_tool_schema_const supports_tool_schema_root_union supports_tool_schema_untyped_union system_prompt_label temperature top_p use_concise vision".split(
		" ",
	);

const table = (value: unknown): TomlTable =>
	value && typeof value === "object" && !Array.isArray(value)
		? (value as TomlTable)
		: {};

const pick = (from: TomlTable, names: string[]): TomlTable =>
	Object.fromEntries(
		names.flatMap((name) => {
			const value = from[name];
			return value === undefined ? [] : [[name, value]];
		}),
	);

/** About three minutes. Without it, Grok goes on until the time limit stops the bot. */
const RETRIES = 8;

const isKey = (value: unknown): value is string =>
	typeof value === "string" && /^[\x21-\x7e]+$/.test(value);

/** The relay reaches a provider over HTTPS and signs with one key. */
function keyRoute(address: string, key: string): ForkBotRoute | null {
	if (!URL.canParse(address)) return null;
	const url = new URL(address);
	if (url.protocol !== "https:" || url.port || url.search || url.username)
		return null;
	return {
		host: url.hostname,
		root: url.pathname.replace(/\/$/, ""),
		sign: async () => ({ authorization: `Bearer ${key}` }),
	};
}

async function readSettings(home: string): Promise<TomlTable> {
	const text = await readFile(join(home, "config.toml"), "utf8").catch(
		() => "",
	);
	try {
		return parse(text);
	} catch {
		// The error of the parser shows lines of the file, which can hold keys.
		throw new Error(
			"The settings of Grok (config.toml) are not valid. Correct them and try again.",
		);
	}
}

function ownModels(user: TomlTable, env: NodeJS.ProcessEnv) {
	const routes: ForkBotRoute[] = [];
	const models = Object.entries(table(user.model)).flatMap(([id, value]) => {
		const model = table(value);
		const names = [model.env_key].flat();
		const key =
			model.api_key || names.map((name) => env[String(name)]).find(Boolean);
		const address = String(model.base_url ?? model.api_base_url ?? API);
		if (
			model.model_provider ||
			model.auth_provider ||
			model.api_backend === "messages"
		)
			return [];
		const fields = pick(model, MODEL_FIELDS);
		if (!isKey(key))
			return isStandard(address) ? [{ id, fields, number: 0 }] : [];
		const route = keyRoute(address, key);
		return route ? [{ id, fields, number: routes.push(route) }] : [];
	});
	return { routes, models };
}

function isStandard(address: unknown): boolean {
	const base = String(address).replace(/\/(models)?\/?$/, "");
	return base === API || base === SIGN_IN_API;
}

async function readSignIn(home: string): Promise<ForkSignIn | null> {
	const saved = JSON.parse(await readFile(join(home, "auth.json"), "utf8"));
	const [, entry] =
		Object.entries(table(saved)).find(
			([name, value]) => SIGN_IN.test(name) && isKey(table(value).key),
		) ?? [];
	if (!entry) return null;
	const { key, expires_at } = table(entry);
	return {
		authorization: `Bearer ${key}`,
		endsAtMs: Date.parse(String(expires_at)),
	};
}

async function signInRoute(
	home: string,
	renew: () => Promise<void>,
): Promise<ForkBotRoute | null> {
	const read = () => readSignIn(home).catch(() => null);
	if (!(await read())) return null;
	const current = async () => {
		const signIn = await read();
		if (!signIn)
			throw new Error("Grok is signed out. Run `grok login` and try again.");
		return signIn;
	};
	return {
		host: new URL(SIGN_IN_API).hostname,
		root: "/v1",
		async sign(rejected) {
			const { authorization } = await forkFreshSignIn(current, renew, rejected);
			return { authorization };
		},
	};
}

/** A model with a key of its own works without any of these. */
const SIGNED_OUT: ForkBotRoute = {
	host: new URL(API).hostname,
	root: "/v1",
	sign: async () => {
		throw new Error(
			"This model needs the sign-in of Grok. Run `grok login`, or choose a model with a key of its own.",
		);
	},
};

/**
 * The account of a normal chat: a model with a key of its own uses that key, the
 * others use `XAI_API_KEY`, or else the sign-in of `grok login`.
 */
export async function forkGrokLogin(
	env: NodeJS.ProcessEnv,
	binary: string,
	run = forkRunClient,
): Promise<ForkBotLogin> {
	const userHome = env.GROK_HOME?.trim() || join(homedir(), ".grok");
	const user = await readSettings(userHome);
	const endpoints = table(user.endpoints);
	const listed = env.GROK_MODELS_BASE_URL || endpoints.models_base_url;
	const addresses = [
		listed,
		env.GROK_MODELS_LIST_URL || endpoints.models_list_url,
		env.GROK_XAI_API_BASE_URL || endpoints.xai_api_base_url,
		env.GROK_CLI_CHAT_PROXY_BASE_URL || endpoints.cli_chat_proxy_base_url,
	];
	if (addresses.some((address) => address && !isStandard(address)))
		throw new Error("Protected bots need the standard address of the provider");
	const { routes, models } = ownModels(user, env);
	const key = isKey(env.XAI_API_KEY) ? env.XAI_API_KEY : null;
	const signIn = key
		? null
		: await signInRoute(userHome, () =>
				forkRenewOnce(`grok:${userHome}`, () =>
					run(binary, ["--no-auto-update", "models"], { GROK_HOME: userHome }),
				),
			);
	const shared = key ? keyRoute(API, key) : signIn;
	if (!shared && !routes.length)
		throw new Error(
			"Protected Grok bots need the sign-in of Grok or an API key. Run `grok login`, or add a key in the settings of the agent.",
		);
	const vendor = join(userHome, "vendor");
	const tools = existsSync(vendor) ? realpathSync(vendor) : null;

	return {
		...(shared ?? SIGNED_OUT),
		others: routes,
		folders: tools ? [tools] : [],
		async setUp({ home, url, token }) {
			const relay = `${url}/v1`;
			const config = {
				disable_web_search: true,
				auth: { oauth2: { issuer: ISSUER, client_id: "bot" } },
				cli: { auto_update: false },
				endpoints: {
					cli_chat_proxy_base_url: relay,
					xai_api_base_url: relay,
					...(listed ? { models_base_url: relay } : {}),
				},
				features: {
					backend_tools: false,
					feedback: false,
					image_gen: false,
					telemetry: false,
					video_gen: false,
				},
				models: {
					max_retries: RETRIES,
					...pick(table(user.models), MODELS_FIELDS),
				},
				session: pick(table(user.session), ["auto_compact_threshold_percent"]),
				model: Object.fromEntries(
					models.map(({ id, fields, number }) => [
						id,
						number
							? { ...fields, base_url: `${url}/${number}/v1`, api_key: token }
							: fields,
					]),
				),
			};
			forkWriteSettings(home, "config.toml", stringify(config));
			const auth = {
				key: token,
				auth_mode: "oidc",
				user_id: "bot",
				email: "bot@localhost",
				create_time: new Date().toISOString(),
				expires_at: "2100-01-01T00:00:00Z",
			};
			forkWriteSettings(
				home,
				"auth.json",
				JSON.stringify(signIn ? { [`${ISSUER}::bot`]: auth } : {}),
			);
			const link = join(home, "vendor");
			await rm(link, { recursive: true, force: true });
			if (tools) symlinkSync(tools, link);
			const threshold = env.GROK_AUTO_COMPACT_THRESHOLD_PERCENT;
			return {
				GROK_HOME: home,
				...(key ? { XAI_API_KEY: token } : {}),
				...(threshold
					? { GROK_AUTO_COMPACT_THRESHOLD_PERCENT: threshold }
					: {}),
			};
		},
	};
}
