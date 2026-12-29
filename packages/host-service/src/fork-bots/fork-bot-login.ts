import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { resolveAmbientCodexHome } from "@superset/agent-setup";
import type { ForkBotAgent } from "@superset/shared/fork-integrations";
import { forkLaunchIsRouted } from "../trpc/router/agent-router/fork-default-route";
import { withCodexResetRpc } from "../trpc/router/usage/fork-account-resets";
import { localClaudeToken } from "../trpc/router/usage/local-claude-token";
import { readApiBillingFingerprint } from "../trpc/router/usage/profiles";
import {
	forkClaudeAccess,
	forkClaudeAccessState,
} from "./fork-bot-claude-access";
import { forkCursorLogin } from "./fork-bot-cursor-login";
import { forkGrokLogin } from "./fork-bot-grok";
import {
	forkFreshSignIn,
	forkRenewOnce,
	forkTokenClaims,
} from "./fork-bot-renewal";
import { forkSetUpClaude, forkSetUpCodex } from "./fork-bot-setup";

const ANTHROPIC = "api.anthropic.com";
const OPENAI = "api.openai.com";
const CLAUDE_TOKEN_FILE = ".paradev-setup-token";

/** What a protected client reaches instead of its provider. */
export interface ForkBotRelay {
	/** The private home of the client. */
	home: string;
	url: string;
	/** Signs the requests to the relay, and is worth nothing elsewhere. */
	token: string;
}

/** Where the relay sends the requests of a protected bot, and how it signs them. */
export interface ForkBotRoute {
	host: string;
	/** Stands for `/v1` in the address of the provider. */
	root: string;
	/** `rejected` is an authorization that the provider did not accept. */
	sign(rejected?: string): Promise<Record<string, string>>;
}

/** How a protected bot uses the account of a normal chat. */
export interface ForkBotLogin extends ForkBotRoute {
	/** The official client reads its own token here and signs its requests itself. */
	tokenFile?: string;
	/** Another one in the answers means that the token is of another account. */
	organization?: string;
	/** For the models with an account of their own: `/1/v1` is the first one. */
	others?: ForkBotRoute[];
	/** More folders that the client needs, with programs of its own. */
	folders?: string[];
	/** Writes the settings of the client, and gives its environment. */
	setUp(relay: ForkBotRelay): NodeJS.ProcessEnv | Promise<NodeJS.ProcessEnv>;
}

async function readCodexLogin(home: string) {
	const { tokens } = JSON.parse(
		await readFile(join(home, "auth.json"), "utf8"),
	);
	const user = forkTokenClaims(tokens?.id_token)?.sub;
	if (!tokens?.access_token || !tokens.account_id || !user) return null;
	return {
		authorization: `Bearer ${tokens.access_token}`,
		account: String(tokens.account_id),
		user: String(user),
		endsAtMs: Number(forkTokenClaims(tokens.access_token)?.exp) * 1000,
	};
}

const renewCodexLogin = (home: string) =>
	forkRenewOnce(`codex:${home}`, () =>
		withCodexResetRpc(home, (rpc) =>
			rpc.request("account/read", { refreshToken: true }),
		),
	);

export async function forkCodexLogin(
	home: string,
	renew = renewCodexLogin,
): Promise<ForkBotLogin | null> {
	if (await readApiBillingFingerprint(home, "codex")) return null;
	const first = await readCodexLogin(home).catch(() => null);
	if (!first) return null;
	const read = async () => {
		const login = await readCodexLogin(home).catch(() => null);
		if (login?.account !== first.account || login.user !== first.user)
			throw new Error("The ChatGPT account of this bot changed. Start again.");
		return login;
	};
	return {
		host: "chatgpt.com",
		root: "/backend-api/codex",
		setUp: forkSetUpCodex,
		async sign(rejected) {
			const login = await forkFreshSignIn(read, () => renew(home), rejected);
			return {
				authorization: login.authorization,
				"chatgpt-account-id": login.account,
			};
		},
	};
}

function tokenLogin(tokenFile: string, organization?: string): ForkBotLogin {
	return {
		host: ANTHROPIC,
		root: "/v1",
		tokenFile,
		organization,
		setUp: ({ home, url }) => forkSetUpClaude({ home, url }),
		async sign() {
			const token = await readFile(tokenFile, "utf8").catch(() => null);
			if (!token)
				throw new Error(
					"The Claude account of this bot is gone. Choose or authorize an account in the settings of the bot.",
				);
			return { authorization: `Bearer ${token}` };
		},
	};
}

function keyLogin(claude: boolean, key: string): ForkBotLogin {
	const signature: Record<string, string> = claude
		? { "x-api-key": key }
		: { authorization: `Bearer ${key}` };
	return {
		host: claude ? ANTHROPIC : OPENAI,
		root: "/v1",
		setUp: claude ? forkSetUpClaude : forkSetUpCodex,
		sign: async () => signature,
	};
}

/** The account of the launch, as in a normal chat: its own login, then an API key. */
export async function forkBotLogin(
	agent: ForkBotAgent,
	env: NodeJS.ProcessEnv,
	{
		binary = agent as string,
		routed = forkLaunchIsRouted,
		codex = forkCodexLogin,
	} = {},
): Promise<ForkBotLogin> {
	if (agent === "cursor-agent") return forkCursorLogin(env, binary);
	if (agent === "grok") return forkGrokLogin(env, binary);
	const claude = agent === "claude";
	if (await routed(agent, env))
		throw new Error(
			"Protected bots cannot use cloud accounts. Choose an account of this computer for the bot.",
		);
	if (!claude) {
		const login = await codex(
			env.CODEX_HOME?.trim() || resolveAmbientCodexHome(homedir()),
		);
		if (login) return login;
	}
	const base = claude ? env.ANTHROPIC_BASE_URL : env.OPENAI_BASE_URL;
	const standard = `https://${claude ? ANTHROPIC : OPENAI}`;
	if (base && ![standard, `${standard}/v1`].includes(base.replace(/\/$/, "")))
		throw new Error("Protected bots need the standard address of the provider");
	const selection = env.CLAUDE_CONFIG_DIR?.trim() || null;
	if (claude && selection && (await localClaudeToken(selection)))
		return tokenLogin(join(selection, CLAUDE_TOKEN_FILE));
	const key = claude
		? env.ANTHROPIC_API_KEY
		: env.CODEX_API_KEY || env.OPENAI_API_KEY;
	if (key && /^[\x21-\x7e]+$/.test(key)) return keyLogin(claude, key);
	if (!claude)
		throw new Error(
			"Protected Codex bots need an account signed in with ChatGPT, or an API key. Sign in, then choose the account in the settings of the bot.",
		);
	const access = await forkClaudeAccess(selection);
	if (access) return tokenLogin(access.file, access.organization);
	const state = await forkClaudeAccessState(selection);
	throw new Error(
		state === "api_key"
			? "Protected bots cannot use a Claude account with API billing. Choose another account in the settings of the bot, or set ANTHROPIC_API_KEY for the agent."
			: state === "signed_out"
				? "This Claude account is signed out. Sign in, or choose another account in the settings of the bot."
				: "Protected bots need your permission to use this Claude account, only once. Open the settings of the bot and authorize the account.",
	);
}
