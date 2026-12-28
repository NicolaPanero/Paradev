import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { pipeline } from "node:stream";
import { forkCursorAppend } from "./fork-bot-cursor-message";
import type { ForkBotLogin } from "./fork-bot-login";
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

const APPEND = "/aiserver.v1.BidiService/BidiAppend";
/** What Cursor needs for a run, and what its account and its team permit. */
const PASSED = new Set([
	APPEND,
	"/agent.v1.AgentService/RunSSE",
	"/aiserver.v1.AiService/AvailableModels",
	"/aiserver.v1.AiService/GetDefaultModelForCli",
	"/aiserver.v1.AiService/GetUsableModels",
	"/aiserver.v1.AnalyticsService/BootstrapStatsig",
	"/aiserver.v1.DashboardService/GetTeamAdminSettingsOrEmptyIfNotInTeam",
	"/aiserver.v1.DashboardService/GetTeamReposOrEmptyIfNotInTeam",
	"/aiserver.v1.DashboardService/GetUserPrivacyMode",
]);
/** An empty answer is a valid one. A server configuration would name other addresses. */
const EMPTY = new Set([
	"/aiserver.v1.AiService/NameAgent",
	"/aiserver.v1.DashboardService/GetGlobalCommands",
	"/aiserver.v1.DashboardService/GetManagedSkills",
	"/aiserver.v1.DashboardService/GetMe",
	"/aiserver.v1.ServerConfigService/GetServerConfig",
]);
const FORWARDED =
	/^(?!(authorization|connection|content-length|cookie|host|keep-alive|proxy-.+|set-cookie|te|trailer|transfer-encoding|upgrade)$)/;
const REFUSALS = {
	400: "invalid_argument",
	401: "unauthenticated",
	403: "permission_denied",
	404: "unimplemented",
	429: "resource_exhausted",
	502: "unavailable",
};

function refuse(
	res: ServerResponse,
	status: keyof typeof REFUSALS,
	message: string,
) {
	res
		.writeHead(status, { "content-type": "application/json" })
		.end(JSON.stringify({ code: REFUSALS[status], message }));
}

/** Cursor reads the user and the end of its token before it sends it. */
function temporaryToken() {
	const part = (value: object) =>
		Buffer.from(JSON.stringify(value)).toString("base64url");
	const inTheYear2100 = 4_102_444_800;
	return `${part({ alg: "none" })}.${part({ sub: "bot", exp: inTheYear2100 })}.${randomUUID()}`;
}

/** The only address that a protected Cursor reaches: it passes model requests on. */
export function forkCursorEndpoint(
	login: ForkBotLogin,
	count: ForkCount,
	send?: ForkSend,
): ForkBotEndpoint {
	const token = temporaryToken();
	let resetsAtMs: number | undefined;

	async function answer(req: IncomingMessage, res: ServerResponse) {
		const [path = ""] = (req.url ?? "").split("?");
		if (req.headers.authorization !== `Bearer ${token}`)
			return refuse(res, 403, "Unknown caller");
		if (req.method === "POST" && EMPTY.has(path)) {
			const type = req.headers["content-type"] ?? "application/proto";
			req.resume();
			res
				.writeHead(200, { "content-type": type })
				.end(type.includes("json") ? "{}" : "");
			return;
		}
		if (req.method !== "POST" || !PASSED.has(path))
			return refuse(res, 404, "This bot can only call its model");
		const headers = forkPickHeaders(req.headers, FORWARDED);
		let body: Buffer;
		let requests = 0;
		try {
			body = await forkReadBody(req);
			if (path === APPEND) {
				const checked = forkCursorAppend(body, req.headers["content-encoding"]);
				({ body, requests } = checked);
				delete headers["content-encoding"];
			}
		} catch (error) {
			return refuse(res, 400, (error as Error).message);
		}
		let signature: Record<string, string>;
		try {
			signature = await login.sign();
		} catch (error) {
			return refuse(res, 401, (error as Error).message);
		}
		if (res.destroyed) return;
		try {
			if (requests > 0 && !count(requests)) {
				resetsAtMs = forkTomorrow();
				return refuse(res, 429, FORK_DAILY_LIMIT);
			}
		} catch (error) {
			return refuse(res, 403, (error as Error).message);
		}
		try {
			const response = await forkSendSigned(
				login,
				signature,
				{ method: "POST", path, headers, body },
				res,
				send,
			);
			const status = response.statusCode ?? 502;
			if (requests > 0 && status >= 500) count(-requests);
			res.writeHead(status, forkPickHeaders(response.headers, FORWARDED));
			res.flushHeaders();
			pipeline(response, res, () => {});
		} catch {
			if (res.destroyed || res.headersSent) return;
			if (requests > 0) count(-requests);
			refuse(res, 502, "The provider cannot be reached");
		}
	}

	return {
		...forkLocalServer(token, answer),
		resetsAtMs: () => resetsAtMs,
	};
}
