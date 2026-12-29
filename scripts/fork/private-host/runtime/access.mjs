import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";

export const REQUEST_TTL = 300000;
export const MAX_REQUESTS = 16;
export const COOKIE_MAX_AGE = 2592000;

const TICKET = /^[-\w]{43}$/;
const digest = (value) => createHash("sha256").update(value).digest("hex");

export const sessionCookie = (token, maxAge = COOKIE_MAX_AGE) =>
	`__Host-paradev=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;

export const browserToken = (req) =>
	req.headers.cookie?.match(/(?:^|; *)__Host-paradev=([\w-]{43})(?:;|$)/)?.[1];

export function describeBrowser(userAgent) {
	const ua = typeof userAgent === "string" ? userAgent.slice(0, 512) : "";
	const system = /iPhone/.test(ua)
		? "iPhone"
		: /iPad/.test(ua)
			? "iPad"
			: /Android/.test(ua)
				? "Android"
				: /Windows/.test(ua)
					? "Windows"
					: /CrOS/.test(ua)
						? "ChromeOS"
						: /Mac OS X|Macintosh/.test(ua)
							? "Mac"
							: /Linux|X11/.test(ua)
								? "Linux"
								: "";
	const name = /Edg(?:e|A|iOS)?\//.test(ua)
		? "Edge"
		: /OPR\/|Opera/.test(ua)
			? "Opera"
			: /Firefox\/|FxiOS\//.test(ua)
				? "Firefox"
				: /Chrome\/|CriOS\//.test(ua)
					? "Chrome"
					: /Safari\//.test(ua)
						? "Safari"
						: "";
	if (name && system) return `${name} on ${system}`;
	return name || (system ? `Browser on ${system}` : "Browser");
}

export function accessRequests(
	devices,
	{ now = Date.now, ttl = REQUEST_TTL, cap = MAX_REQUESTS } = {},
) {
	const byTicket = new Map();
	function prune() {
		const time = now();
		for (const [key, request] of byTicket)
			if (request.expiresAt <= time) byTicket.delete(key);
	}
	return {
		create(label) {
			prune();
			if (byTicket.size >= cap) return null;
			const live = new Set([...byTicket.values()].map(({ code }) => code));
			let code;
			do code = String(randomInt(10000)).padStart(4, "0");
			while (live.has(code));
			const ticket = randomBytes(32).toString("base64url");
			const expiresAt = now() + ttl;
			byTicket.set(digest(ticket), {
				id: randomUUID(),
				code,
				label,
				expiresAt,
				status: "pending",
			});
			return { ticket, code, expiresAt };
		},
		pending() {
			prune();
			return [...byTicket.values()]
				.filter(({ status }) => status === "pending")
				.map(({ id, code, label, expiresAt }) => ({
					id,
					code,
					label,
					expiresAt,
				}));
		},
		decide(id, approved) {
			prune();
			for (const request of byTicket.values()) {
				if (request.id !== id || request.status !== "pending") continue;
				request.status = approved ? "approved" : "denied";
				return true;
			}
			return false;
		},
		check(ticket) {
			prune();
			const key = typeof ticket === "string" && TICKET.test(ticket);
			const request = key && byTicket.get(digest(ticket));
			if (!request) return { status: "expired" };
			if (request.status === "pending") return { status: "pending" };
			const hash = digest(ticket);
			if (request.status === "denied") {
				byTicket.delete(hash);
				return { status: "denied" };
			}
			const token = devices.issueBrowser(request.label);
			byTicket.delete(hash);
			return { status: "approved", token };
		},
	};
}
