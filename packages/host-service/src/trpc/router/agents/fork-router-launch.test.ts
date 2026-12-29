import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { buildChatAgentEnv } from "../../../chat-v3/agentEnv";
import type { HostDb } from "../../../db";
import * as schema from "../../../db/schema";
import {
	initTerminalBaseEnv,
	resetTerminalBaseEnvForTests,
} from "../../../terminal/env";
import { resolveHostAgentConfig } from "../../../terminal-agents/agent-config";
import {
	forkDefaultIsRouted,
	forkLaunchIsRouted,
} from "../agent-router/fork-default-route";
import { selectedAccountEnv } from "./account-selection";
import { applyForkLaunchChoices } from "./fork-launch";

const ORG = "00000000-0000-0000-0000-0000000000aa";
const PROFILE_KEY = { claude: "CLAUDE_CONFIG_DIR", codex: "CODEX_HOME" };
const saved = {
	home: process.env.SUPERSET_HOME_DIR,
	org: process.env.ORGANIZATION_ID,
	mode: process.env.SUPERSET_HOST_RUN_MODE,
};
let home = "";
let sqlite: Database;
let db: HostDb;

function restore(key: string, value: string | undefined) {
	if (value === undefined) delete process.env[key];
	else process.env[key] = value;
}

beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "fork-router-launch-"));
	mkdirSync(join(home, "state"));
	for (const agent of ["claude", "codex"])
		writeFileSync(
			join(home, "state", `agent-router-${agent}-${ORG}`),
			"https://router.test",
		);
	process.env.SUPERSET_HOME_DIR = home;
	process.env.ORGANIZATION_ID = ORG;
	process.env.SUPERSET_HOST_RUN_MODE = "local";
	initTerminalBaseEnv({ PATH: "/usr/bin" });
	sqlite = new Database(":memory:");
	const drizzled = drizzle(sqlite, { schema });
	migrate(drizzled, {
		migrationsFolder: resolve(import.meta.dir, "../../../../drizzle"),
	});
	db = drizzled as unknown as HostDb;
});

afterEach(() => {
	sqlite.close();
	restore("SUPERSET_HOME_DIR", saved.home);
	restore("ORGANIZATION_ID", saved.org);
	restore("SUPERSET_HOST_RUN_MODE", saved.mode);
	resetTerminalBaseEnvForTests();
	rmSync(home, { recursive: true, force: true });
});

function seed(agent: "claude" | "codex", env: Record<string, string> = {}) {
	const id = "00000000-0000-0000-0000-00000000000a";
	db.insert(schema.hostAgentConfigs)
		.values({
			id,
			presetId: agent,
			label: agent,
			command: agent,
			argsJson: "[]",
			promptTransport: "argv",
			promptArgsJson: "[]",
			resumeArgsJson: "[]",
			forkArgsJson: "[]",
			envJson: JSON.stringify(env),
			displayOrder: 0,
		})
		.run();
	return id;
}

describe.each([
	"claude",
	"codex",
] as const)("%s with a router account", (agent) => {
	const run = (id: string) =>
		applyForkLaunchChoices(db, { agent: id, workspaceId: "w", prompt: "" });
	const chat = (id: string) =>
		buildChatAgentEnv({
			db,
			cwd: home,
			workspaceId: "w",
			presetId: agent,
			agentConfigId: id,
		});

	it("leaves a launch that names no account to the router", async () => {
		const id = seed(agent);
		expect((await run(id)).launchSnapshot).toBeUndefined();
		expect((await chat(id)).SUPERSET_PINNED_ACCOUNT_ENV).toBeUndefined();
	});

	it("uses the local login again once the person makes it the default", async () => {
		writeFileSync(join(home, "state", `agent-local-default-${agent}`), "");
		expect(await forkDefaultIsRouted(agent)).toBe(false);
	});

	it("knows which launches spend the router's account", async () => {
		expect(await forkLaunchIsRouted(agent, {})).toBe(true);
		expect(
			await forkLaunchIsRouted(agent, {
				SUPERSET_PINNED_ACCOUNT_ENV: PROFILE_KEY[agent],
			}),
		).toBe(false);
	});

	it("pins a config that names its own login, also when it resumes", async () => {
		const id = seed(agent, { [PROFILE_KEY[agent]]: "/profiles/work" });
		const resumed = await applyForkLaunchChoices(db, {
			agent: id,
			workspaceId: "w",
			prompt: "",
			resumeSessionId: "native",
		});
		expect(resumed.launchSnapshot?.env).toMatchObject({
			[PROFILE_KEY[agent]]: "/profiles/work",
			SUPERSET_PINNED_ACCOUNT_ENV: PROFILE_KEY[agent],
		});
	});

	it("pins an explicit selection", async () => {
		const config = resolveHostAgentConfig(db, seed(agent));
		if (!config) throw new Error("config missing");
		const env = await selectedAccountEnv(config, {}, "/profiles/work", {
			options: async () => [{ selection: "/profiles/work", label: "Work" }],
			codexHomes: async () => [],
			canonical: async (path) => path,
			ambientEnv: {},
			validate: async () => {},
		});
		expect(env).toMatchObject({
			[PROFILE_KEY[agent]]: "/profiles/work",
			SUPERSET_PINNED_ACCOUNT_ENV: PROFILE_KEY[agent],
		});
	});
});
