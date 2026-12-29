// The journal carries complete items. Live text only fills the gaps between them.
export class Timeline {
	items = new Map();
	turnOf = new Map();
	limitedTurns = new Set();
	dirty = new Set();
	tools = new Map();
	approvals = new Set();
	cursor = null;
	turn = null;
	writing = null;
	session = null;
	waiting = false;
	apply({ cursor, event, delta }) {
		if (cursor) {
			if (this.cursor?.epoch === cursor.epoch && this.cursor.seq >= cursor.seq)
				return;
			this.cursor = cursor;
		}
		if (event?.session) this.session = event.session;
		const turn = event?.turn;
		if (turn?.error?.kind === "usage_limit") this.limitedTurns.add(turn.id);
		if (turn && (!this.turn || turn.startedAtMs >= this.turn.startedAtMs)) {
			if (this.turn?.id !== turn.id || turn.status !== "running") {
				if (this.writing) this.dirty.add(this.writing);
				this.tools.clear();
				this.approvals.clear();
				this.writing = null;
			}
			this.turn = turn;
			this.waiting = false;
		}
		const item = event?.item;
		if (item) {
			this.items.set(item.id, item);
			this.turnOf.set(item.id, event.turnId);
			this.dirty.add(item.id);
			if (item.id === this.writing) this.writing = null;
			if (item.kind === "tool_call") {
				if (item.status === "running") this.tools.set(item.id, item.title);
				else this.tools.delete(item.id);
			}
			if (item.kind === "approval_request") {
				if (item.status === "pending") this.approvals.add(item.id);
				else this.approvals.delete(item.id);
			}
			if (item.kind === "agent_message") this.waiting = false;
		}
		if (delta?.type === "text") {
			const id = delta.itemId;
			const prev = this.items.get(id) ?? {
				id,
				kind: "agent_message",
				text: "",
			};
			this.items.set(id, { ...prev, text: (prev.text ?? "") + delta.append });
			this.dirty.add(id);
			if (prev.kind === "agent_message") {
				this.writing = id;
				this.waiting = false;
			}
		}
	}
	/** The agent repeats the limit as an error; the official app shows one sentence. */
	stoppedByLimit({ id, kind, noticeKind }) {
		return (
			kind === "notice" &&
			noticeKind === "error" &&
			this.limitedTurns.has(this.turnOf.get(id))
		);
	}
	get running() {
		return this.turn?.status === "running" && this.session?.status !== "dead";
	}
	get label() {
		if (this.session?.status === "dead") return "Session ended";
		if (this.approvals.size) return "Approval needed";
		if (this.writing) return "Writing…";
		if (this.tools.size) return this.tools.values().next().value;
		if (this.running) return "Working…";
		if (this.waiting) return "Waiting for agent…";
		if (this.session?.usageLimit) return "Usage limit reached";
		return (
			{ completed: "Completed", failed: "Turn failed", interrupted: "Stopped" }[
				this.turn?.status
			] ?? "Connected"
		);
	}
}

export const fileLimit = 200 * 1024 * 1024;
export const singleRequestLimit = 8 * 1024 * 1024;
export const maxFiles = 10;
export function validateFiles(selected, added) {
	if (selected.length + added.length > maxFiles)
		throw Error("Choose up to 10 files per message.");
	for (const file of added) {
		if (!file.size) throw Error(`${file.name} is empty.`);
		if (file.size > fileLimit) throw Error(`${file.name} exceeds 200 MiB.`);
	}
}

export async function uploadFiles(files, upload, progress) {
	const content = [];
	for (const [index, entry] of files.entries()) {
		if (!entry.uploaded) {
			progress(index);
			entry.prepared ??= await prepareFile(entry.file);
			entry.partial ??= {};
			entry.uploaded = await upload(entry.prepared, entry.partial, (sent) =>
				progress(index, sent),
			);
		}
		content.push({
			type: "attachment",
			attachmentId: entry.uploaded.attachmentId,
			name: entry.uploaded.originalFilename ?? entry.file.name,
			mimeType: entry.uploaded.mediaType,
			sizeBytes: entry.uploaded.sizeBytes ?? entry.file.size,
		});
	}
	return content;
}

const pieceAttempts = 3;
async function sendPiece(send, pause) {
	for (let attempt = 1; ; attempt++) {
		try {
			return await send();
		} catch (error) {
			if (!(error instanceof TypeError) || attempt === pieceAttempts)
				throw error;
			await new Promise((resolve) => setTimeout(resolve, pause * attempt));
		}
	}
}
/** `partial` keeps what the host already has, so a new send continues from there. */
export async function uploadInPieces(
	file,
	partial,
	{ api, encode, progress, pause = 1000 },
) {
	if (!partial.uploadId)
		Object.assign(
			partial,
			await api("beginUpload", {
				mediaType: uploadType(file),
				originalFilename: file.name,
				sizeBytes: file.size,
			}),
			{ offset: 0 },
		);
	const { uploadId, chunkBytes } = partial;
	try {
		while (partial.offset < file.size) {
			const { offset } = partial;
			progress(offset / file.size);
			const data = await encode(file.slice(offset, offset + chunkBytes));
			await sendPiece(
				() => api("appendUpload", { uploadId, offset, data }),
				pause,
			);
			partial.offset = offset + chunkBytes;
		}
		return await api("finishUpload", { uploadId });
	} catch (error) {
		if (error.message === "Upload not found") partial.uploadId = null;
		throw error;
	}
}

const inlineImage = /^image\/(png|jpeg|webp|gif)$/i;
export function uploadType(file) {
	if (
		!file.type ||
		(/^image\//i.test(file.type) && !inlineImage.test(file.type))
	)
		return "application/octet-stream";
	return file.type;
}

export async function prepareFile(file) {
	if (!/^image\/hei[cf]$/i.test(file.type) && !/\.hei[cf]$/i.test(file.name))
		return file;
	const src = URL.createObjectURL(file);
	try {
		const image = new Image();
		image.src = src;
		await image.decode();
		const scale = Math.min(
			1,
			2560 / Math.max(image.naturalWidth, image.naturalHeight),
		);
		const canvas = document.createElement("canvas");
		canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
		canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
		canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
		const jpg = await new Promise((resolve) =>
			canvas.toBlob(resolve, "image/jpeg", 0.9),
		);
		if (!jpg?.size || jpg.size > fileLimit) return file;
		return new File([jpg], `${file.name.replace(/\.hei[cf]$/i, "")}.jpg`, {
			type: "image/jpeg",
			lastModified: file.lastModified,
		});
	} catch {
		return file;
	} finally {
		URL.revokeObjectURL(src);
	}
}
