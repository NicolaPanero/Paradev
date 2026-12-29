import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
	ChatRuntime,
	ResumeSessionInput,
	UnfinishedSession,
} from "@superset/chat-runtime";
import {
	closedChatsOf,
	recordUnfinishedChats,
	restoreClosedChats,
	resumeUnfinishedChats,
	writeClosedChats,
} from "./resumeAfterUpdate";

test("a chat stopped by an update or by closing the app keeps ultracode", () => {
	const directory = mkdtempSync(join(tmpdir(), "fork-ultracode-resume-"));
	const session: UnfinishedSession = {
		sessionId: "chat",
		scopeId: "workspace",
		harness: "claude-acp",
		harnessSessionId: "native",
		terminalId: "terminal",
		ultracode: "on",
		interrupted: true,
		prompts: [],
		pausedPrompts: [],
	};
	const resumed: ResumeSessionInput[] = [];
	const runtime = {
		live: { unfinished: () => [session], supports: () => true },
		commands: {
			resumeSession: (input: ResumeSessionInput) => resumed.push(input),
		},
	} as unknown as ChatRuntime;
	try {
		const markerPath = join(directory, "update.json");
		writeFileSync(markerPath, JSON.stringify({ requestedAt: 1_000 }));
		recordUnfinishedChats(runtime, markerPath);
		resumeUnfinishedChats({
			markerPath,
			runtime: () => runtime,
			resolveCwd: () => directory,
			now: 2_000,
		});
		expect(resumed[0]?.ultracode).toBe("on");

		const closedPath = join(directory, "closed.json");
		writeClosedChats(closedPath, closedChatsOf(runtime));
		expect(restoreClosedChats(closedPath)[0]?.ultracode).toBe("on");
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});
