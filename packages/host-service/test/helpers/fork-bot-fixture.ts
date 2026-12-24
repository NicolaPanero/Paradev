import type { TurnError, UserContent } from "@superset/chat/protocol";
import {
	FakeHarness,
	type HarnessFactoryOptions,
} from "@superset/chat-runtime";
import { createTestRuntime, waitFor } from "@superset/chat-runtime/testing";
import type { ForkBotEventSource } from "@superset/shared/fork-integrations";
import { asc, eq } from "drizzle-orm";
import { forkBotEvents, forkBots, forkBotWork } from "../../src/db/fork-schema";
import { workspaces } from "../../src/db/schema";
import type { ForkBotDeps } from "../../src/fork-bots/fork-bot-deps";
import { createForkBots } from "../../src/fork-bots/fork-bot-engine";
import {
	forkBotRow,
	forkQueueBotEvent,
	forkSaveBot,
} from "../../src/fork-bots/fork-bot-store";
import { TerminalAgentStore } from "../../src/terminal-agents";
import { forkAutomationFixture } from "./fork-automation-fixture";

const MINUTE = 60_000;

/** An agent whose turns the test ends. */
class BotAgent extends FakeHarness {
	private turnId = "";
	private startedAt = 0;
	private count = 0;

	constructor(
		readonly sessionId: string,
		private readonly now: () => number,
	) {
		super({
			start: [
				{
					kind: "session",
					session: { status: "idle", harnessSessionId: `native-${sessionId}` },
				},
			],
			turns: [],
		});
	}

	override prompt(content: UserContent[]): void {
		this.prompted.push(content);
		this.turnId = `turn-${this.sessionId}-${++this.count}`;
		this.startedAt = this.now();
		this.turn("running");
	}

	get lastPrompt(): string {
		return (this.prompted.at(-1) ?? [])
			.map((part) => (part.type === "text" ? part.text : ""))
			.join("");
	}

	session(state: Record<string, unknown>): void {
		this.emit({ kind: "session", session: state });
	}

	end(
		text: string | null,
		status: "completed" | "failed" | "interrupted" = "completed",
		error?: TurnError,
	): void {
		if (text)
			this.emit({
				kind: "item",
				turnId: this.turnId,
				item: {
					id: `reply-${this.turnId}`,
					kind: "agent_message",
					text,
					startedAtMs: this.now(),
					completedAtMs: this.now(),
				},
			});
		this.turn(status, error);
	}

	private turn(
		status: "running" | "completed" | "failed" | "interrupted",
		error?: TurnError,
	): void {
		this.emit({
			kind: "turn",
			turn: {
				id: this.turnId,
				startedAtMs: this.startedAt,
				status,
				...(error ? { error } : {}),
				...(status === "running" ? {} : { completedAtMs: this.now() }),
			},
		});
	}
}

/** A host with one bot, whose agents, folders and clock are played by the test. */
export function forkBotFixture(
	values: Partial<typeof forkBots.$inferInsert> = {},
) {
	const world = {
		// Noon, so that a test never passes midnight.
		now: new Date(2026, 0, 15, 12).getTime(),
		agents: [] as BotAgent[],
		launched: [] as Parameters<ForkBotDeps["launch"]>[0][],
		details: "",
		fail: null as string | null,
	};
	const chat = createTestRuntime({
		observer: { started() {}, published() {}, stopped() {} },
		harnesses: new Map([
			[
				"claude-acp",
				({ sessionId }: HarnessFactoryOptions) => {
					const agent = new BotAgent(sessionId, () => world.now);
					world.agents.push(agent);
					return agent;
				},
			],
		]),
	});
	const base = forkAutomationFixture({
		runtime: { chat: () => chat },
		terminalAgentStore: new TerminalAgentStore(),
	});
	const { ctx, db, sqlite, workspace } = base;
	workspace("home", { projectId: null });
	db.insert(forkBots)
		.values({
			id: "bot",
			scope: "org",
			name: "Ada",
			face: "ada",
			role: "Look after the bookings",
			agent: { agent: "claude" },
			projectIds: ["p"],
			maxWakes: 5,
			maxWork: 1,
			createdAt: 1,
			updatedAt: 1,
			...values,
		})
		.run();

	const engine = (startedAt: number) =>
		createForkBots(ctx, {
			now: () => world.now,
			stopped: () => false,
			startedAt,
			home: async (bot) => {
				if (world.fail) throw new Error(world.fail);
				if (!bot.workspaceId) forkSaveBot(ctx, bot.id, { workspaceId: "home" });
				return { workspaceId: "home" };
			},
			keepMemory: () => {},
			project: (id) => (id === "p" ? { id, name: "app", path: "/repo" } : null),
			details: async () => world.details,
			launch: async (input) => {
				world.launched.push(input);
				const { sessionId } = chat.commands.createSession({
					commandId: crypto.randomUUID(),
					scopeId: input.workspaceId,
					cwd: "/tmp",
					harness: "claude-acp",
					terminalId: `terminal-${world.launched.length}`,
				});
				if (input.prompt)
					chat.commands.prompt({
						commandId: crypto.randomUUID(),
						sessionId,
						clientId: "test",
						content: [{ type: "text", text: input.prompt }],
					});
				return {
					sessionId,
					terminalId: `terminal-${world.launched.length}`,
				};
			},
			workspace: async ({ id, projectId, name, branch }) => {
				workspace(id, { projectId, name, branch });
				return { id, branch };
			},
		});
	let bots = engine(0);

	const look = async (minutes = 0) => {
		world.now += minutes * MINUTE;
		bots.advance();
		await bots.idle();
	};
	const agent = () => {
		const last = world.agents.at(-1);
		if (!last) throw new Error("no agent runs");
		return last;
	};
	const settled = (sessionId: string) =>
		waitFor(() => chat.live.get(sessionId)?.busy !== true);
	return {
		...base,
		chat,
		world,
		look,
		agent,
		get bots() {
			return bots;
		},
		/** Waits until the agent has the prompt of its newest turn. */
		prompted: async (count: number, which = agent()) => {
			await waitFor(
				() =>
					which.prompted.length === count &&
					chat.live.get(which.sessionId)?.turn?.status === "running",
			);
			return which.lastPrompt;
		},
		/** Ends the turn of an agent, then lets the bots look. */
		end: async (
			text: string | null,
			options: {
				status?: "failed" | "interrupted";
				error?: TurnError;
				agent?: BotAgent;
			} = {},
		) => {
			const which = options.agent ?? agent();
			world.now += 1000;
			which.end(text, options.status ?? "completed", options.error);
			await settled(which.sessionId);
			await look();
		},
		say: async (state: Record<string, unknown>) => {
			const { sessionId } = agent();
			agent().session(state);
			await waitFor(() =>
				Object.entries(state).every(
					([key, value]) =>
						JSON.stringify(
							(chat.live.get(sessionId)?.state as Record<string, unknown>)[key],
						) === JSON.stringify(value),
				),
			);
		},
		queue: (
			text: string,
			event: {
				source?: ForkBotEventSource;
				manual?: boolean;
				ruleId?: string;
				target?: string;
			} = {},
		) => {
			world.now += 1;
			return forkQueueBotEvent(
				ctx,
				"bot",
				{ source: "message", title: text, text, ...event },
				world.now,
			);
		},
		bot: () => {
			const row = forkBotRow(ctx, "bot");
			if (!row) throw new Error("no bot");
			return row;
		},
		events: () =>
			db
				.select()
				.from(forkBotEvents)
				.orderBy(asc(forkBotEvents.createdAt))
				.all(),
		work: () => db.select().from(forkBotWork).all(),
		archive: (id: string) =>
			db
				.update(workspaces)
				.set({ archivedAt: 1, archiveReason: "user" })
				.where(eq(workspaces.id, id))
				.run(),
		/** Closes the app and opens it again: no agent runs until something asks. */
		restart: async () => {
			await chat.live.disposeAll();
			bots = engine(world.now);
		},
		dispose: async () => {
			await bots.idle();
			await chat.dispose();
			sqlite.close();
		},
	};
}
