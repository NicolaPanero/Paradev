import { afterEach, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { forkMoveChatSession } from "./forkMoveChatSession";

let home = "";
afterEach(() => rmSync(home, { recursive: true, force: true }));

test("a Codex chat moves from the login it runs on, and one without a transcript starts fresh", async () => {
	home = realpathSync(mkdtempSync(join(tmpdir(), "fork-move-chat-")));
	const [system, source, target] = ["system", "source", "target"].map(
		(name) => {
			const directory = join(home, name);
			mkdirSync(join(directory, "sessions", "2026"), { recursive: true });
			return directory;
		},
	) as [string, string, string];
	const sessionId = randomUUID();
	const file = join("sessions", "2026", `rollout-1-${sessionId}.jsonl`);
	writeFileSync(
		join(source, file),
		`${JSON.stringify({ type: "session_meta", payload: { id: sessionId } })}\n`,
	);
	const deps = {
		home: () => home,
		codexHome: () => system,
		claudeDirs: async () => [],
		codexDirs: async () => [system, source, target],
	};
	const move = (id: string) =>
		forkMoveChatSession(
			{ agent: "codex", sessionId: id, current: [source], target },
			deps,
		);
	expect(await move(sessionId)).toEqual({ moved: true });
	expect(existsSync(join(target, file))).toBe(true);
	expect(await move(randomUUID())).toEqual({ moved: false, empty: true });
});
