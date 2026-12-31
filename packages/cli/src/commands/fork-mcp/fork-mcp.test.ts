import { expect, mock, test } from "bun:test";
import { invokeCommand } from "../../lib/fork/test-helpers";
import { withLocalHostService } from "../../lib/host/test-helpers";
import add from "./add/command";
import disable from "./disable/command";
import list from "./list/command";

const save = mock(async (_input: unknown) => ({ success: true }));
const setEnabled = mock(async (_input: unknown) => ({ success: true }));
withLocalHostService("org-1", {
	"forkMcp.list": () => ({
		servers: [
			{
				name: "docs",
				transport: "http",
				enabled: true,
				url: "https://docs.test/mcp?key=hidden",
				secretNames: ["Authorization"],
			},
			{
				name: "files",
				transport: "stdio",
				enabled: false,
				command: "files-mcp",
				args: ["--token", "hidden"],
				secretNames: [],
			},
		],
	}),
	"forkMcp.status": () => ({
		state: "online",
		tools: [{ name: "search" }],
		checkedAt: 1,
	}),
	"forkMcp.save": save,
	"forkMcp.setEnabled": setEnabled,
});

test("the list never shows a value that can be a secret", async () => {
	const result = await invokeCommand(list, { check: true });
	expect(JSON.stringify(result)).not.toContain("hidden");
	expect(result.data).toEqual([
		{
			name: "docs",
			on: true,
			runs: "https://docs.test/mcp",
			secretNames: ["Authorization"],
			state: "online",
			tools: ["search"],
		},
		{ name: "files", on: false, runs: "files-mcp", secretNames: [] },
	]);
});

test("a server is added without secrets and turned off by its name", async () => {
	await invokeCommand(
		add,
		{ command: "npx", arg: ["-y", "web-mcp"] },
		{ name: "web" },
	);
	expect(save).toHaveBeenLastCalledWith({
		server: {
			name: "web",
			enabled: true,
			transport: "stdio",
			command: "npx",
			args: ["-y", "web-mcp"],
			env: [],
		},
	});
	await expect(
		invokeCommand(add, { url: "https://a.test", command: "a" }, { name: "a" }),
	).rejects.toThrow("No server");
	await invokeCommand(disable, {}, { server: "Docs" });
	expect(setEnabled).toHaveBeenLastCalledWith({ name: "docs", enabled: false });
});
