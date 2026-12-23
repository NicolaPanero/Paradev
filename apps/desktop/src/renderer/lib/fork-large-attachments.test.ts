import { expect, test } from "bun:test";
import { MAX_INLINE_ATTACHMENT_BYTES } from "@superset/shared/attachment-limits";
import { TRPCClientError } from "@trpc/client";
import {
	AttachmentLimitError,
	type SendAttachmentsDeps,
	sendAttachments,
	sendAttachmentsToWorkspace,
} from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/utils/sendAttachmentsToWorkspace";
import { forkRefuseLarge } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/utils/sendAttachmentsToWorkspace/forkRefuseLarge";
import { forkUploadLargeFile } from "renderer/routes/_authenticated/components/DashboardNewWorkspaceModal/components/DashboardNewWorkspaceForm/PromptGroup/hooks/useUploadAttachments/forkUploadLargeFile";
import {
	type ForkUploadClient,
	forkLargeAttachments,
} from "./fork-large-attachments";

const LOCAL = "http://127.0.0.1:4000";
const REMOTE = "https://dev.example.ts.net";
const CHUNK = 4;

/** Ten real bytes that say they are over the limit until the first piece is read. */
function largeFile(name = "dump.csv", size = MAX_INLINE_ATTACHMENT_BYTES + 1) {
	const file = new File(["0123456789"], name, { type: "text/csv" });
	Object.defineProperty(file, "size", { value: size, configurable: true });
	return file;
}

function fakeHost(options: { old?: boolean; dropAt?: number } = {}) {
	const calls: string[] = [];
	const pieces = new Map<number, string>();
	let dropAt = options.dropAt;
	let current: File | undefined;
	const mutate =
		<Input, Output>(name: string, run: (input: Input) => Output) =>
		async (input: Input) => {
			calls.push(name);
			if (options.old)
				throw new TRPCClientError(
					`No procedure found on path "forkAttachments.${name}"`,
				);
			return run(input);
		};
	const forkAttachments = {
		beginUpload: {
			mutate: mutate("beginUpload", () => {
				if (current) Object.defineProperty(current, "size", { value: 10 });
				return { uploadId: "u", chunkBytes: CHUNK };
			}),
		},
		appendUpload: {
			mutate: mutate(
				"appendUpload",
				(input: { offset: number; data: string }) => {
					if (input.offset === dropAt) {
						dropAt = undefined;
						throw new TRPCClientError("Failed to fetch");
					}
					pieces.set(
						input.offset,
						Buffer.from(input.data, "base64").toString(),
					);
				},
			),
		},
		finishUpload: {
			mutate: mutate("finishUpload", () => ({
				attachmentId: "stored",
				mediaType: "text/csv",
				sizeBytes: 10,
			})),
		},
		finishUploadInWorkspace: {
			mutate: mutate("finishUploadInWorkspace", () => ({ path: "a/dump.csv" })),
		},
		cancelUpload: { mutate: mutate("cancelUpload", () => undefined) },
		importLocalFile: {
			mutate: mutate("importLocalFile", (input: { sourcePath: string }) =>
				input.sourcePath === "/readable" ? { attachmentId: "copied" } : null,
			),
		},
	};
	return {
		client: { forkAttachments } as unknown as ForkUploadClient,
		calls,
		content: () => [...pieces.values()].join(""),
		sending(file: File) {
			current = file;
			return file;
		},
	};
}

const depsOf = (client: ForkUploadClient) =>
	({
		forkLarge: forkLargeAttachments(client, forkRefuseLarge, () => 0),
		worktreePath: async () => "/repo",
		createDirectory: async () => {},
		writeFile: async () => ({ ok: true }),
	}) as unknown as SendAttachmentsDeps;

test("a chat on another host takes a large file in pieces and repeats a dropped one", async () => {
	const host = fakeHost({ dropAt: 4 });
	const parts = await sendAttachments({
		deps: depsOf(host.client),
		route: "remote",
		workspaceId: "ws",
		files: [host.sending(largeFile())],
	});
	expect(parts).toEqual([
		{
			type: "attachment",
			attachmentId: "stored",
			name: "dump.csv",
			mimeType: "text/csv",
			sizeBytes: 10,
		},
	]);
	expect(host.content()).toBe("0123456789");
	expect(host.calls).toEqual([
		"beginUpload",
		"appendUpload",
		"appendUpload",
		"appendUpload",
		"appendUpload",
		"finishUpload",
	]);
});

test("a terminal on another host gets the path of a large file", async () => {
	const host = fakeHost();
	expect(
		await sendAttachmentsToWorkspace({
			deps: depsOf(host.client),
			route: "remote",
			workspaceId: "ws",
			files: [host.sending(largeFile())],
		}),
	).toEqual(["a/dump.csv"]);
});

test("a host that is not updated keeps the old limit and says it", async () => {
	const host = fakeHost({ old: true });
	const sent = sendAttachments({
		deps: depsOf(host.client),
		route: "remote",
		workspaceId: "ws",
		files: [largeFile()],
	});
	await expect(sent).rejects.toBeInstanceOf(AttachmentLimitError);
	await expect(sent).rejects.toThrow("25MB");
	expect(host.calls).toEqual(["beginUpload"]);
});

test("a new workspace on this computer copies a file of any size from the disk", async () => {
	const host = fakeHost();
	const huge = largeFile("backup.zip", 5 * 1024 ** 3);
	expect(
		await forkUploadLargeFile(
			LOCAL,
			huge,
			() => host.client as never,
			() => "/readable",
		),
	).toEqual({ kind: "ready", attachmentId: "copied" });
	expect(host.calls).toEqual(["importLocalFile"]);
});

test("a new workspace sends the bytes when the host cannot read the file", async () => {
	const unreadable = fakeHost();
	expect(
		await forkUploadLargeFile(
			LOCAL,
			unreadable.sending(largeFile()),
			() => unreadable.client as never,
			() => "/private",
		),
	).toEqual({ kind: "ready", attachmentId: "stored" });

	const remote = fakeHost();
	await forkUploadLargeFile(
		REMOTE,
		remote.sending(largeFile()),
		() => remote.client as never,
		() => "/readable",
	);
	expect(remote.calls).not.toContain("importLocalFile");

	const small = new File(["x"], "x.txt");
	expect(await forkUploadLargeFile(LOCAL, small)).toBeNull();
	expect(await forkUploadLargeFile("cloud", largeFile())).toBeNull();
});
