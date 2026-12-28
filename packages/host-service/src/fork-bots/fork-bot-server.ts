import {
	createServer,
	type IncomingHttpHeaders,
	type IncomingMessage,
	type OutgoingHttpHeaders,
	type ServerResponse,
} from "node:http";
import { request } from "node:https";
import type { ForkBotRoute } from "./fork-bot-login";

const IDLE_MS = 10 * 60_000;
const MAX_REQUEST_BYTES = 16 * 1024 * 1024;

/** The text starts with words that a chat reads as a usage limit. */
export const FORK_DAILY_LIMIT =
	"Daily limit reached. This bot used its model requests for today. Raise its daily limit to go on";

export type ForkSend = typeof request;

/**
 * Counts model requests, and says if the bot can still make them. A negative number
 * gives back the requests that the provider could not answer.
 */
export type ForkCount = (change: number) => boolean;

export function forkPickHeaders(headers: IncomingHttpHeaders, names: RegExp) {
	return Object.fromEntries(
		Object.entries(headers).filter(
			([name, value]) => value !== undefined && names.test(name),
		),
	);
}

export async function forkReadBody(req: IncomingMessage): Promise<Buffer> {
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of req) {
		size += chunk.length;
		if (size > MAX_REQUEST_BYTES) throw new Error("The request is too large");
		chunks.push(chunk);
	}
	return Buffer.concat(chunks);
}

export function forkTomorrow(): number {
	const now = new Date();
	return new Date(
		now.getFullYear(),
		now.getMonth(),
		now.getDate() + 1,
	).getTime();
}

/** Sends a request with the account of a bot. A refused sign-in is renewed once. */
export async function forkSendSigned(
	route: ForkBotRoute,
	signature: Record<string, string>,
	message: {
		method: string;
		path: string;
		headers: OutgoingHttpHeaders;
		body?: string | Buffer;
	},
	res: ServerResponse,
	send: ForkSend = request,
): Promise<IncomingMessage> {
	const once = (signed: Record<string, string>) =>
		new Promise<IncomingMessage>((resolve, reject) => {
			const upstream = send(
				{
					hostname: route.host,
					path: `${route.root}${message.path}`,
					method: message.method,
					headers: { ...message.headers, ...signed },
					timeout: IDLE_MS,
				},
				resolve,
			);
			upstream.on("timeout", () => upstream.destroy(new Error("Timeout")));
			upstream.on("error", reject);
			res.on("close", () => upstream.destroy());
			upstream.end(message.body);
		});
	const response = await once(signature);
	if (response.statusCode !== 401) return response;
	const renewed = await route
		.sign(signature.authorization)
		.catch(() => signature);
	if (renewed.authorization === signature.authorization) return response;
	response.resume();
	return once(renewed);
}

/** The relay of one protected chat, which only this computer can reach. */
export interface ForkBotEndpoint {
	listen(): Promise<{ port: number; url: string; token: string }>;
	/** When the usage limit of the last refusal ends. */
	resetsAtMs(): number | undefined;
	/** Why the client needs another token. It reads one only when it starts. */
	tokenEnded?(): string | undefined;
	close(): void;
}

export function forkLocalServer(
	token: string,
	answer: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
): Pick<ForkBotEndpoint, "listen" | "close"> {
	const server = createServer((req, res) => {
		void answer(req, res).catch(() => res.destroy());
	});
	server.maxConnections = 256;
	return {
		async listen() {
			await new Promise<void>((resolve, reject) =>
				server.once("error", reject).listen(0, "127.0.0.1", () => resolve()),
			);
			const address = server.address();
			if (!address || typeof address === "string")
				throw new Error("No local model endpoint");
			const { port } = address;
			return { port, url: `http://127.0.0.1:${port}`, token };
		},
		close() {
			server.close();
			server.closeAllConnections();
		},
	};
}
