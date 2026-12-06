import { request } from "node:http";

const backend = { hostname: "127.0.0.1", port: 48271 };
export function desktopOrigin(origin) {
	return (
		origin === undefined ||
		origin === "null" ||
		origin === "file://" ||
		/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)
	);
}
export function desktopHeaders(origin) {
	return {
		"Access-Control-Allow-Origin": origin ?? "null",
		Vary: "Origin",
		"Access-Control-Allow-Methods": "GET, POST, OPTIONS",
		"Access-Control-Allow-Headers":
			"authorization, content-type, trpc-accept, x-superset-client-machine-id, x-superset-user-id, x-superset-telemetry, last-event-id",
		"Cache-Control": "no-store",
	};
}
export function proxyHttp(req, res, secret) {
	const headers = { authorization: `Bearer ${secret}` };
	for (const key of [
		"content-type",
		"accept",
		"trpc-accept",
		"x-superset-client-machine-id",
		"x-superset-user-id",
		"last-event-id",
	])
		if (req.headers[key]) headers[key] = req.headers[key];
	const upstream = request(
		{ ...backend, path: req.url, method: req.method, headers },
		(result) => {
			res.writeHead(result.statusCode, {
				...result.headers,
				...desktopHeaders(req.headers.origin),
			});
			result.pipe(res);
		},
	);
	res.on("close", () => upstream.destroy());
	upstream.on("error", () => {
		if (!res.headersSent) res.writeHead(502);
		res.end();
	});
	req.pipe(upstream);
}
export function proxySocket(req, socket, head, path, secret, valid) {
	const headers = {
		Host: "127.0.0.1:48271",
		Upgrade: "websocket",
		Connection: "Upgrade",
		Authorization: `Bearer ${secret}`,
	};
	for (const key of [
		"sec-websocket-key",
		"sec-websocket-version",
		"sec-websocket-protocol",
		"sec-websocket-extensions",
	])
		if (req.headers[key]) headers[key] = req.headers[key];
	const upstream = request({ ...backend, path, headers });
	const validity = setInterval(() => {
		if (!valid()) socket.destroy();
	}, 3000);
	socket.on("close", () => {
		clearInterval(validity);
		upstream.destroy();
	});
	socket.on("error", () => socket.destroy());
	upstream.on("error", () => socket.destroy());
	upstream.on("response", (response) => {
		response.resume();
		socket.destroy();
	});
	upstream.on("upgrade", (response, remote, first) => {
		if (socket.destroyed) {
			remote.destroy();
			return;
		}
		const lines = ["HTTP/1.1 101 Switching Protocols"];
		for (let i = 0; i < response.rawHeaders.length; i += 2)
			lines.push(`${response.rawHeaders[i]}: ${response.rawHeaders[i + 1]}`);
		socket.write(`${lines.join("\r\n")}\r\n\r\n`);
		if (first.length) socket.write(first);
		if (head.length) remote.write(head);
		socket.on("close", () => remote.destroy());
		remote.on("error", () => socket.destroy());
		remote.on("close", () => socket.destroy());
		remote.pipe(socket).pipe(remote);
	});
	upstream.end();
}
