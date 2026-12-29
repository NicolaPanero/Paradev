import { randomUUID } from "node:crypto";
import type {
	IncomingHttpHeaders,
	IncomingMessage,
	ServerResponse,
} from "node:http";
import { pipeline } from "node:stream";
import { text } from "node:stream/consumers";
import type { ForkBotAgent } from "@superset/shared/fork-integrations";
import type { ForkBotLogin } from "./fork-bot-login";
import { forkModelBody } from "./fork-bot-request";
import {
	FORK_DAILY_LIMIT,
	type ForkBotEndpoint,
	type ForkCount,
	type ForkSend,
	forkLocalServer,
	forkPickHeaders,
	forkReadBody,
	forkSendSigned,
	forkTomorrow,
} from "./fork-bot-server";

/** What each agent calls to use its model. */
const MODEL_CALLS = {
	claude: ["/messages"],
	codex: ["/responses"],
	grok: ["/responses", "/chat/completions"],
};
type ModelAgent = keyof typeof MODEL_CALLS & ForkBotAgent;

const SENT =
	/^(anthropic-|x-claude-code-|x-stainless-|x-codex-|x-openai-|x-grok-|x-compaction)|^(accept|openai-beta|originator|session[-_]id|thread[-_]id|user-agent|x-app|x-authenticateresponse|x-client-request-id|x-xai-token-auth)$/;
const RETURNED =
	/^(anthropic-ratelimit-|x-codex-|x-ratelimit-)|^(content-type|openai-model|request-id|retry-after|x-reasoning-included|x-request-id|x-should-retry)$/;

function answerJson(
	res: ServerResponse,
	status: number,
	body: object,
	headers: Record<string, string> = {},
) {
	res
		.writeHead(status, { "content-type": "application/json", ...headers })
		.end(JSON.stringify(body));
}

function refuse(
	agent: ModelAgent,
	res: ServerResponse,
	status: number,
	message: string,
) {
	answerJson(
		res,
		status,
		agent === "grok"
			? { code: "refused", error: message }
			: { type: "error", error: { type: "invalid_request_error", message } },
		{ "x-should-retry": "false" },
	);
}

/** In the words that each client reads as a usage limit. */
function refuseForToday(agent: ModelAgent, res: ServerResponse, until: number) {
	const message = FORK_DAILY_LIMIT;
	if (agent !== "codex") return refuse(agent, res, 429, message);
	const resets_at = Math.ceil(until / 1000);
	answerJson(
		res,
		429,
		{ error: { type: "usage_limit_reached", message, resets_at } },
		{ "x-codex-promo-message": message },
	);
}

/** When the account can go on, from the refusal of its provider. */
function resetOf(headers: IncomingHttpHeaders, body: string) {
	let seconds: unknown;
	if (headers["anthropic-ratelimit-unified-status"] === "rejected")
		seconds = headers["anthropic-ratelimit-unified-reset"];
	else
		try {
			seconds = JSON.parse(body).error.resets_at;
		} catch {}
	return Number(seconds) > 0 ? Number(seconds) * 1000 : undefined;
}

function wrongToken(
	{ organization }: ForkBotLogin,
	{ statusCode, headers }: IncomingMessage,
): string | undefined {
	if (statusCode === 401)
		return organization
			? "Claude no longer accepts the authorization of this account. Open the settings of the bot and authorize the account again."
			: "Claude no longer accepts the token of this account. Open the settings of the bot and choose Reconnect account.";
	const answered = headers["anthropic-organization-id"];
	return organization && answered && answered !== organization
		? "The bot was authorized with another Claude account. Open the settings of the bot, authorize the account again, and sign in to the same account in the browser."
		: undefined;
}

/** The only address that a protected agent reaches: it passes model requests on. */
export function forkModelEndpoint(
	agent: ModelAgent,
	login: ForkBotLogin,
	count: ForkCount,
	send?: ForkSend,
): ForkBotEndpoint {
	const token = randomUUID();
	let resetsAtMs: number | undefined;
	let accepted: string | undefined;
	let tokenEnded: string | undefined;

	async function answer(req: IncomingMessage, res: ServerResponse) {
		const no = (status: number, message: string) =>
			refuse(agent, res, status, message);
		const endToken = (message: string) => {
			tokenEnded = message;
			no(403, message);
		};
		const [path = "", query] = (req.url ?? "").split("?");
		const [, number, call = ""] = path.match(/^(?:\/(\d+))?\/v1(\/.+)$/) ?? [];
		const route = number ? login.others?.[Number(number) - 1] : login;
		const models =
			agent === "grok" && req.method === "GET" && call === "/models";
		const asks = req.method === "POST" && MODEL_CALLS[agent].includes(call);
		if (!route || !(models || asks))
			return no(404, "This bot can only call its model");
		const presented =
			agent === "claude" && !login.tokenFile
				? `Bearer ${req.headers["x-api-key"]}`
				: req.headers.authorization;
		if (!login.tokenFile && presented !== `Bearer ${token}`)
			return no(403, "Unknown caller");
		let signature: Record<string, string>;
		try {
			signature = await route.sign();
		} catch (error) {
			const { message } = error as Error;
			return login.tokenFile ? endToken(message) : no(401, message);
		}
		if (login.tokenFile && presented !== signature.authorization)
			return accepted && presented === accepted
				? endToken("This account has a new token. Continue to use it.")
				: no(403, "Unknown caller");
		accepted = signature.authorization;
		let body: string | undefined;
		if (asks) {
			try {
				body = forkModelBody(await forkReadBody(req), call);
			} catch (error) {
				return no(400, (error as Error).message);
			}
			if (res.destroyed) return;
			try {
				if (!count(1)) {
					resetsAtMs = forkTomorrow();
					return refuseForToday(agent, res, resetsAtMs);
				}
			} catch (error) {
				return no(403, (error as Error).message);
			}
		}
		try {
			const response = await forkSendSigned(
				route,
				signature,
				{
					method: asks ? "POST" : "GET",
					path: `${call}${query ? `?${query}` : ""}`,
					headers: {
						...forkPickHeaders(req.headers, SENT),
						...(asks ? { "content-type": "application/json" } : {}),
					},
					body,
				},
				res,
				send,
			);
			const status = response.statusCode ?? 502;
			if (asks && status >= 500) count(-1);
			tokenEnded = login.tokenFile && wrongToken(login, response);
			if (tokenEnded) {
				response.resume();
				return no(403, tokenEnded);
			}
			const returned = forkPickHeaders(response.headers, RETURNED);
			if (status === 429) {
				const refusal = await text(response);
				resetsAtMs = resetOf(response.headers, refusal);
				res.writeHead(status, returned).end(refusal);
				return;
			}
			res.writeHead(status, returned);
			pipeline(response, res, () => {});
		} catch {
			if (res.destroyed || res.headersSent) return;
			if (asks) count(-1);
			no(502, "The provider cannot be reached");
		}
	}

	return {
		...forkLocalServer(token, answer),
		resetsAtMs: () => resetsAtMs,
		tokenEnded: () => tokenEnded,
	};
}
