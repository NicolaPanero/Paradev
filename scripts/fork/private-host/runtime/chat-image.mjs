import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { join } from "node:path";

const mime = {
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	webp: "image/webp",
	gif: "image/gif",
	avif: "image/avif",
};

export const attachmentImageRoute =
	/^\/attachment-image\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;

export async function attachmentImage(attachmentId, backend, secret) {
	const url = new URL("/trpc/attachments.read", backend);
	url.searchParams.set("input", JSON.stringify({ json: { attachmentId } }));
	const res = await fetch(url, {
		headers: { authorization: `Bearer ${secret}` },
		redirect: "error",
	});
	if (!res.ok) return;
	const file = (await res.json()).result?.data?.json;
	if (
		!Object.values(mime).includes(file?.mediaType) ||
		typeof file.data !== "string"
	)
		return;
	const bytes = Buffer.from(file.data, "base64");
	if (bytes.length) return { bytes, type: file.mediaType };
}

export const imageRoute =
	/^\/chat-image\/([\w-]+)\/(\.paradev|\.superset)\/attachments\/([\w.-]+-([a-f0-9]{12})\.(png|jpe?g|webp|gif|avif))$/i;

export async function chatImage(match, backend, secret) {
	const [, workspaceId, folder, filename, hash, extension] = match;
	const url = new URL("/trpc/workspace.get", backend);
	url.searchParams.set("input", JSON.stringify({ json: { id: workspaceId } }));
	const res = await fetch(url, {
		headers: { authorization: `Bearer ${secret}` },
		redirect: "error",
	});
	if (!res.ok) return;
	const workspace = (await res.json()).result.data.json;
	if (!workspace?.worktreePath) return;
	const path = join(
		await realpath(workspace.worktreePath),
		folder,
		"attachments",
		filename,
	);
	let file;
	try {
		file = await open(
			path,
			constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW,
		);
		if ((await realpath(`/proc/self/fd/${file.fd}`)) !== path) return;
		const stat = await file.stat();
		if (!stat.isFile() || !stat.size || stat.size > 50 * 1024 * 1024) return;
		const bytes = Buffer.alloc(stat.size);
		let offset = 0;
		while (offset < bytes.length) {
			const { bytesRead } = await file.read(
				bytes,
				offset,
				bytes.length - offset,
				offset,
			);
			if (!bytesRead) return;
			offset += bytesRead;
		}
		if (!createHash("sha256").update(bytes).digest("hex").startsWith(hash))
			return;
		return { bytes, type: mime[extension.toLowerCase()] };
	} catch (error) {
		if (!["ENOENT", "ELOOP", "ENOTDIR", "EACCES"].includes(error.code))
			throw error;
	} finally {
		await file?.close();
	}
}
