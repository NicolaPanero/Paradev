import { beforeEach, expect, mock, test } from "bun:test";
import { homedir } from "node:os";
import { join } from "node:path";
import { invokeCommand } from "../../lib/fork/test-helpers";
import { withLocalHostService } from "../../lib/host/test-helpers";
import addFolder from "./add-folder/command";
import cleanup from "./cleanup/command";
import createGroup from "./create-group/command";
import updateFolder from "./update-folder/command";

const FOLDER = {
	id: "f-api",
	name: "api",
	path: "/code/api",
	isGitRepo: true,
	isolateInWorktrees: true,
	exists: true,
};
const attachFolders = mock(async (_input: unknown) => ({ added: 1 }));
const createForkGroup = mock(async (_input: unknown) => ({
	projectId: "p-shop",
}));
const setIsolate = mock(async (_input: unknown) => ({ success: true }));
withLocalHostService("org-1", {
	"project.list": () => [
		{ id: "p-shop", name: "Shop", repoPath: "/code/shop" },
	],
	"projectFolders.list": () => [
		FOLDER,
		{ ...FOLDER, id: "f-docs", name: "docs", path: "/docs", isGitRepo: false },
	],
	"project.attachFolders": attachFolders,
	"project.createGroup": createForkGroup,
	"projectFolders.setIsolate": setIsolate,
	"forkWorktreeCleanup.preview": () => ({
		skipped: 2,
		entries: [
			{
				name: "Old",
				project: "Shop",
				branch: "old",
				path: "/trees/old",
				bytes: 3 * 1024 * 1024,
			},
		],
	}),
});
beforeEach(() => setIsolate.mockClear());

test("a folder is added with the path as the user writes it", async () => {
	const { data } = await invokeCommand(
		addFolder,
		{ project: "shop" },
		{ path: ["~/code/api"] },
	);
	expect(attachFolders).toHaveBeenLastCalledWith({
		projectId: "p-shop",
		folders: [join(homedir(), "code/api")],
	});
	expect(data).toMatchObject({
		project: { name: "Shop", mainFolder: "/code/shop" },
		folders: [
			{ name: "api", hasOwnWorktrees: true },
			{ name: "docs", hasOwnWorktrees: false },
		],
	});
});

test("only a repository can have its own worktrees", async () => {
	const update = (folder: string, ownWorktrees?: boolean) =>
		invokeCommand(updateFolder, { project: "Shop", ownWorktrees }, { folder });
	await update("/code/api", false);
	expect(setIsolate).toHaveBeenLastCalledWith({
		id: "f-api",
		isolateInWorktrees: false,
	});
	await expect(update("docs", true)).rejects.toThrow("not a Git repository");
	await expect(update("api")).rejects.toThrow("Nothing to change");
	expect(setIsolate).toHaveBeenCalledTimes(1);
});

test("a project is made of more repositories, and a cleanup only shows what can go", async () => {
	await invokeCommand(
		createGroup,
		{ main: "/code/shop", folder: ["/code/api"] },
		{ name: "Shop" },
	);
	expect(createForkGroup).toHaveBeenLastCalledWith({
		name: "Shop",
		primaryPath: "/code/shop",
		folders: ["/code/api"],
	});
	expect((await invokeCommand(cleanup)).message).toContain(
		"3 MB in all. Nothing was deleted.",
	);
});
