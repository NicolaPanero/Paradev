import { TRPCError } from "@trpc/server";
import type { forkFetch } from "../../src/fork-integrations/fork-http";

export interface ForkFixturePull {
	id: number;
	branch: string;
	state?: "OPEN" | "MERGED" | "DECLINED";
	into?: string;
}

/**
 * Answers a pull request search like the real service: a filter replaces the
 * `state` parameter, and a request line over 4,094 characters is refused.
 */
export function forkBitbucketFixture(pulls: ForkFixturePull[]) {
	const requests: URL[] = [];
	const service = { refuses: false, missing: "" };
	const transport = (async (raw: string | URL) => {
		const url = new URL(raw);
		requests.push(url);
		if (service.refuses)
			throw new TRPCError({
				code: "UNAUTHORIZED",
				message: "The service returned HTTP 401",
			});
		if (service.missing && url.pathname.includes(service.missing))
			throw new TRPCError({
				code: "NOT_FOUND",
				message: "The service returned HTTP 404",
			});
		if (url.pathname === "/2.0/user")
			return {
				uuid: "{ada}",
				nickname: "ada",
				display_name: "Ada",
				links: {},
			};
		if (`GET ${url.pathname}${url.search} HTTP/1.1`.length > 4_094)
			throw new TRPCError({
				code: "BAD_REQUEST",
				message: "Request Line is too large",
			});
		const filter = url.searchParams.get("q");
		const values = (field: string) =>
			[
				...(filter ?? "").matchAll(
					new RegExp(`(?<![\\w.])${field}=("(?:[^"\\\\]|\\\\.)*")`, "g"),
				),
			].map((match) => JSON.parse(match[1] ?? '""') as string);
		const states = filter ? values("state") : url.searchParams.getAll("state");
		const branches = values("source\\.branch\\.name");
		const targets = values("destination\\.branch\\.name");
		const found = pulls
			.map((pull) => ({ state: "OPEN" as const, into: "main", ...pull }))
			.filter(
				(pull) =>
					(states.length === 0 || states.includes(pull.state)) &&
					(branches.length === 0 || branches.includes(pull.branch)) &&
					(targets.length === 0 || targets.includes(pull.into)),
			)
			.sort((a, b) => b.id - a.id);
		return {
			size: found.length,
			values: found
				.slice(0, Number(url.searchParams.get("pagelen") ?? 10))
				.map((pull) => ({
					id: pull.id,
					title: `Pull request ${pull.id}`,
					description: "",
					state: pull.state,
					author: { display_name: "Ada" },
					source: {
						branch: { name: pull.branch },
						commit: { hash: "a".repeat(40) },
					},
					destination: { branch: { name: pull.into } },
					updated_on: new Date(pull.id * 1_000).toISOString(),
					links: {
						html: {
							href: `https://bitbucket.org/team/app/pull-requests/${pull.id}`,
						},
					},
				})),
		};
	}) as typeof forkFetch;
	return { transport, requests, service };
}
