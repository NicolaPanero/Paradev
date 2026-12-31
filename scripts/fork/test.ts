import {
	existsSync,
	mkdtempSync,
	readdirSync,
	rmSync,
	statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

import { isolateForkTestHome } from "./test-home";

const root = resolve(import.meta.dir, "../..");
const suiteRoots = [
	"scripts/fork",
	"packages/agent-setup/src",
	"apps/desktop/src",
	"packages/shared/src",
	"packages/cli/src",
	"packages/host-service/src",
	"packages/host-service/test/integration",
	"packages/chat-runtime/src",
	"packages/workspace-fs/src",
];
const extra = [
	// Official rules for the renderer that fork files can break.
	"apps/desktop/src/renderer/lib/animation-guard",
	"apps/desktop/src/renderer/components/RendererLayout/renderer-safety.test.ts",
	"apps/desktop/src/renderer/lib/editor-typography.test.ts",
	"packages/shared/src/themes/editor.test.ts",
	"apps/desktop/src/renderer/lib/terminal/appearance/appearance.test.ts",
	"apps/desktop/src/renderer/lib/terminal/font-settle.test.ts",
	"packages/chat-runtime/src/harness/acp/rpcClient/rpcClient.test.ts",
	"packages/chat-runtime/src/harness/acp/imageBlocks/imageBlocks.test.ts",
	"packages/chat-runtime/src/harness/acp/imageDimensions/imageDimensions.test.ts",
	"apps/desktop/src/renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/utils/closedPaneBatches/closedPaneBatches.test.ts",
	"apps/desktop/src/renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/components/ChatSession/components/Transcript/utils/transcriptFind",
	"apps/desktop/src/renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/components/ChatSession/components/Transcript/hooks/useTranscriptFind/useTranscriptFind.test.tsx",
	"packages/chat/src/core/questionPages/questionPages.test.ts",

	"apps/desktop/src/renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/components/ChatSession/utils/chatHandoffTranscript/chatHandoffTranscript.test.ts",
	"packages/chat/src/core/harness/harness.test.ts",
	"packages/chat/src/core/reducer/fork-stable-session.test.ts",
	"packages/chat/src/core/config/forkUltracode.test.ts",
	"packages/chat-runtime/src/harness/acp/acpAdapter.test.ts",
	"packages/agent-setup/src/shell-wrappers.test.ts",
	"apps/desktop/fork-identity.test.ts",
	"apps/desktop/src/renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/hooks/useAccountUsage/utils/getAccountUsageState/getAccountUsageState.test.ts",
	"apps/desktop/src/renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/components/ForkChatExtras/utils",
	"packages/host-service/src/session-transfer",
	"packages/host-service/src/chat-v3/backgroundChats.test.ts",
	"packages/host-service/src/chat-v3/cursorSessionBridge/cursorSessionBridge.test.ts",
	"packages/host-service/src/trpc/router/agents/account-selection.test.ts",
	"packages/host-service/src/trpc/router/agents/agents.test.ts",
	"packages/host-service/src/trpc/router/settings/agent-configs.test.ts",
	"packages/host-service/src/trpc/router/usage/default-account.test.ts",
	"packages/host-service/src/trpc/router/workspace-creation/utils/workspace-naming-job.test.ts",
	"packages/chat-runtime/src/harness/acp/cursorExtensions.test.ts",
	"apps/desktop/src/renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/utils/sendAttachmentsToWorkspace/sendAttachmentsToWorkspace.test.ts",
];
const skipped = [
	"skips injection when the selected profile dir no longer exists",
	// A macOS login shell adds Homebrew's gh to the PATH this test isolates.
	...(process.platform === "darwin"
		? ["puts the app's tools after the user's PATH, so a user's gh wins"]
		: []),
];
const files = suiteRoots.flatMap((directory) =>
	readdirSync(resolve(root, directory), {
		recursive: true,
		withFileTypes: true,
	})
		.filter((entry) => entry.isFile() && /\.test\.tsx?$/.test(entry.name))
		.map((entry) => relative(root, resolve(entry.parentPath, entry.name))),
);
for (const path of extra) {
	if (!existsSync(resolve(root, path)))
		throw new Error(`Missing fork regression target: ${path}`);
	if (statSync(resolve(root, path)).isFile() && !files.includes(path))
		files.push(path);
}
const selected = files.filter(
	(file) =>
		/fork/i.test(file) ||
		extra.some((path) => file === path || file.startsWith(`${path}/`)),
);
const groups = [
	{
		name: "desktop",
		cwd: "apps/desktop",
		files: selected.filter((file) => file.startsWith("apps/desktop/")),
	},
	{
		name: "unit and runtime",
		cwd: ".",
		files: selected.filter(
			(file) =>
				!file.startsWith("apps/desktop/") &&
				!file.includes("/test/integration/"),
		),
	},
	{
		name: "host integration",
		cwd: ".",
		files: selected.filter((file) => file.includes("/test/integration/")),
	},
];
if (process.argv.includes("--list")) {
	for (const group of groups)
		console.log(
			`${group.name}: ${group.files.length} files\n${group.files.sort().join("\n")}`,
		);
} else {
	if (process.argv.includes("--catalogs-ready")) {
		if (!existsSync(resolve(root, "packages/i18n/locales/en/messages.ts")))
			throw new Error(
				"Compile catalogs before running tests with --catalogs-ready",
			);
	} else {
		const catalogBuild = Bun.spawn([process.execPath, "run", "compile"], {
			cwd: resolve(root, "packages/i18n"),
			stdout: "inherit",
			stderr: "inherit",
		});
		const catalogCode = await catalogBuild.exited;
		if (catalogCode !== 0) process.exit(catalogCode);
	}
	// Code under test moves the sessions of the agent accounts that it finds.
	const home = mkdtempSync(join(tmpdir(), "fork-test-home-"));
	process.on("exit", () => rmSync(home, { recursive: true, force: true }));
	for (const group of groups) {
		if (!group.files.length)
			throw new Error(`Empty fork test group: ${group.name}`);
		console.log(`\nFork tests: ${group.name} (${group.files.length} files)`);
		const cwd = resolve(root, group.cwd);
		const command = [
			process.execPath,
			"test",
			"--test-name-pattern",
			`^(?!.*(?:${skipped.join("|")}))`,
			"--preload",
			resolve(root, "packages/host-service/test/setup-env.ts"),
			...(group.name === "desktop"
				? [
						"--preload",
						resolve(root, "apps/desktop/src/renderer/test-utils/fork-ui.tsx"),
					]
				: []),
			...group.files.sort().map((file) => relative(cwd, resolve(root, file))),
		];
		const child = Bun.spawn(command, {
			cwd,
			stdout: "inherit",
			stderr: "inherit",
			env: isolateForkTestHome(join(home, String(groups.indexOf(group))), {
				...process.env,
				NODE_ENV: "test",
				SKIP_ENV_VALIDATION: "1",
			}),
		});
		const code = await child.exited;
		if (code !== 0) process.exit(code);
	}
}
