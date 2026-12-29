import { afterEach } from "bun:test";
import { httpBatchLink } from "@trpc/client";
import { type AnyProcedure, initTRPC } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import type { ReactNode } from "react";
import { electronTrpc } from "renderer/lib/electron-trpc";
import { LocalHostServiceContext } from "renderer/routes/_authenticated/providers/LocalHostServiceProvider/LocalHostServiceProvider";
import superjson from "superjson";
import { z } from "zod";
import { queryFixture } from "./fork-ui";

// biome-ignore lint/suspicious/noExplicitAny: each test knows the input of the calls it answers
type Answers = Record<string, (input: any) => unknown>;

const servers: ReturnType<typeof Bun.serve>[] = [];
afterEach(() => {
	for (const server of servers.splice(0)) server.stop(true);
});

/** A local host that answers the named calls, for example "forkTasks.projects". */
export function forkHost({
	queries = {},
	mutations = {},
}: {
	queries?: Answers;
	mutations?: Answers;
}) {
	const t = initTRPC.create({ transformer: superjson });
	const routers: Record<string, Record<string, AnyProcedure>> = {};
	const add = (path: string, procedure: AnyProcedure) => {
		const [name = "", key = ""] = path.split(".");
		routers[name] = { ...routers[name], [key]: procedure };
	};
	for (const [path, answer] of Object.entries(queries))
		add(
			path,
			t.procedure.input(z.any()).query(({ input }) => answer(input)),
		);
	for (const [path, answer] of Object.entries(mutations))
		add(
			path,
			t.procedure.input(z.any()).mutation(({ input }) => answer(input)),
		);
	const router = t.router(routers);
	const server = Bun.serve({
		port: 0,
		fetch: (req) =>
			fetchRequestHandler({
				req,
				endpoint: "/trpc",
				router,
				createContext: () => ({}),
				allowMethodOverride: true,
			}),
	});
	servers.push(server);
	const hostUrl = server.url.origin;
	const query = queryFixture();
	const electron = electronTrpc.createClient({
		links: [httpBatchLink({ url: `${hostUrl}/trpc`, transformer: superjson })],
	});
	return {
		client: query.client,
		wrapper: ({ children }: { children: ReactNode }) => (
			<query.wrapper>
				<electronTrpc.Provider client={electron} queryClient={query.client}>
					<LocalHostServiceContext.Provider
						value={{
							machineId: "machine",
							activeHostUrl: hostUrl,
							activeOrganizationId: "org",
							activeOrganizationName: "Test",
							hostServiceStatus: "running",
							waitForHostReady: async () => hostUrl,
						}}
					>
						{children}
					</LocalHostServiceContext.Provider>
				</electronTrpc.Provider>
			</query.wrapper>
		),
	};
}
