import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { terminalAgentBindings, terminalSessions } from "../../src/db/schema";
import { createBasicScenario } from "../helpers/scenarios";
import { seedTerminalSession } from "../helpers/seed";

test("switching to chat leaves the terminal intact if another turn started", async () => {
	const scenario = await createBasicScenario();
	try {
		const { host, workspaceId } = scenario;
		const { id: terminalId } = seedTerminalSession(host, {
			originWorkspaceId: workspaceId,
		});
		const forkChatSource = {
			agentId: "claude",
			agentSessionId: "original",
			startedAt: 1,
		};
		host.db
			.insert(terminalAgentBindings)
			.values({
				...forkChatSource,
				terminalId,
				workspaceId,
				lastEventType: "Start",
				lastEventAt: 2,
			})
			.run();
		const input = { workspaceId, terminalId, forkChatSource };
		await expect(host.trpc.terminal.killSession.mutate(input)).rejects.toThrow(
			"source_session_unavailable",
		);
		const session = host.db.query.terminalSessions
			.findFirst({ where: eq(terminalSessions.id, terminalId) })
			.sync();
		expect(session?.status).toBe("active");
		expect(session?.disposeRequestedAt).toBeNull();

		host.db
			.update(terminalAgentBindings)
			.set({ lastEventType: "Stop", lastEventAt: 3 })
			.where(eq(terminalAgentBindings.terminalId, terminalId))
			.run();
		expect(await host.trpc.terminal.killSession.mutate(input)).toEqual({
			terminalId,
			status: "disposed",
		});
	} finally {
		await scenario.dispose();
	}
});
