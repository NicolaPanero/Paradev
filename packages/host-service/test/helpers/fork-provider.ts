import {
	createServer,
	type IncomingHttpHeaders,
	type IncomingMessage,
	type RequestOptions,
	request,
} from "node:http";
import type { AddressInfo } from "node:net";
import { buffer } from "node:stream/consumers";
import type { ForkSend } from "../../src/fork-bots/fork-bot-server";

export interface ForkAnswer {
	/** 0 closes the connection without an answer. */
	status: number;
	headers?: Record<string, string>;
	body?: string;
}

/** A stand-in for the provider of a model, which a relay reaches with `send`. */
export async function forkProvider(answers: ForkAnswer[] = []) {
	const received: { to: string; headers: IncomingHttpHeaders }[] = [];
	const bodies: Buffer[] = [];
	const server = createServer(async (req, res) => {
		bodies.push(await buffer(req));
		const { status, headers, body } = answers.shift() ?? { status: 200 };
		if (status === 0) return void req.socket.destroy();
		res.writeHead(status, headers).end(body ?? "{}");
	});
	await new Promise<void>((resolve) => {
		server.listen(0, "127.0.0.1", () => resolve());
	});
	const { port } = server.address() as AddressInfo;
	const send = (
		options: RequestOptions,
		done: (answer: IncomingMessage) => void,
	) => {
		received.push({
			to: `${options.hostname}${options.path}`,
			headers: options.headers as IncomingHttpHeaders,
		});
		return request({ ...options, hostname: "127.0.0.1", port }, done);
	};
	return {
		received,
		bodies,
		send: send as ForkSend,
		close: () => server.close(),
	};
}
