import { createHash, randomBytes } from "node:crypto";
import {
	closeSync,
	existsSync,
	ftruncateSync,
	mkdirSync,
	openSync,
	readdirSync,
	readFileSync,
	rmSync,
	unlinkSync,
	writeFileSync,
	writeSync,
} from "node:fs";
import { join } from "node:path";

export const BROWSER_LIFETIME = 30 * 86400000;
const DESKTOP_LIFETIME = 30 * 86400000;
const PAIR_LIFETIME = 300000;
const DEVICE_FILE = /^[a-f0-9]{64}\.(pair|browser|desktop)$/;
const REVOCABLE = /^[a-f0-9]{64}\.(browser|desktop)$/;
const BROWSER_LABEL_FILE = /^[a-f0-9]{64}\.browser\.label$/;
const TOKEN = /^[-\w]{43}$/;
const DEFAULT_LABEL = "Browser";

function readExpiry(path) {
	try {
		const text = readFileSync(path, "utf8").trim();
		return text ? Number(text) : Number.NaN;
	} catch (error) {
		if (error.code === "ENOENT") return Number.NaN;
		throw error;
	}
}

function cleanLabel(label) {
	return String(label ?? "")
		.replace(/[^ -~]/g, "")
		.trim()
		.slice(0, 64);
}

export function deviceStore(state, { now = Date.now } = {}) {
	const dir = join(state, "devices");
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const id = (token) => createHash("sha256").update(token).digest("hex");
	const labelPath = (file) => join(dir, `${file}.label`);
	function issue(kind, lifetime, label) {
		const token = randomBytes(32).toString("base64url");
		const file = `${id(token)}.${kind}`;
		writeFileSync(join(dir, file), String(now() + lifetime), {
			flag: "wx",
			mode: 0o600,
		});
		const text = kind === "browser" ? cleanLabel(label) : "";
		if (text) writeFileSync(labelPath(file), text, { mode: 0o600 });
		return token;
	}
	function valid(token, kind) {
		if (typeof token !== "string" || !TOKEN.test(token)) return false;
		return readExpiry(join(dir, `${id(token)}.${kind}`)) > now();
	}
	function scan() {
		const found = [];
		const names = readdirSync(dir);
		for (const file of names) {
			if (!DEVICE_FILE.test(file)) continue;
			const path = join(dir, file);
			const expiry = readExpiry(path);
			if (expiry <= now()) {
				rmSync(path, { force: true });
				rmSync(labelPath(file), { force: true });
			} else if (!Number.isNaN(expiry)) found.push({ file, expiry });
		}
		for (const file of names) {
			if (
				BROWSER_LABEL_FILE.test(file) &&
				!existsSync(join(dir, file.slice(0, -".label".length)))
			)
				rmSync(join(dir, file), { force: true });
		}
		return found;
	}
	function list() {
		return scan()
			.filter(({ file }) => !file.endsWith(".pair"))
			.map(({ file }) => file);
	}
	function readLabel(file) {
		try {
			return cleanLabel(readFileSync(labelPath(file), "utf8")) || DEFAULT_LABEL;
		} catch {
			return DEFAULT_LABEL;
		}
	}
	return {
		list,
		valid,
		browsers() {
			return scan()
				.filter(({ file }) => file.endsWith(".browser"))
				.map(({ file, expiry }) => ({
					id: file,
					label: readLabel(file),
					lastActive: expiry - BROWSER_LIFETIME,
				}))
				.sort((a, b) => b.lastActive - a.lastActive);
		},
		issueBrowser(label) {
			return issue("browser", BROWSER_LIFETIME, label);
		},
		touch(token, kind = "browser") {
			if (typeof token !== "string" || !TOKEN.test(token)) return false;
			const lifetime = kind === "desktop" ? DESKTOP_LIFETIME : BROWSER_LIFETIME;
			let fd;
			try {
				fd = openSync(join(dir, `${id(token)}.${kind}`), "r+");
			} catch {
				return false;
			}
			try {
				const current = Number(readFileSync(fd, "utf8").trim());
				const time = now();
				if (!(current > time)) return false;
				const next = String(time + lifetime);
				if (Number(next) > current) {
					writeSync(fd, next, 0);
					if (next.length < String(current).length)
						ftruncateSync(fd, next.length);
				}
				return true;
			} finally {
				closeSync(fd);
			}
		},
		forget(token) {
			if (typeof token !== "string" || !TOKEN.test(token)) return;
			const file = `${id(token)}.browser`;
			rmSync(join(dir, file), { force: true });
			rmSync(labelPath(file), { force: true });
		},
		pair() {
			list();
			return issue("pair", PAIR_LIFETIME);
		},
		exchange(code, kind, label) {
			if (!valid(code, "pair")) return null;
			try {
				unlinkSync(join(dir, `${id(code)}.pair`));
			} catch (error) {
				if (error.code === "ENOENT") return null;
				throw error;
			}
			return issue(
				kind,
				kind === "browser" ? BROWSER_LIFETIME : DESKTOP_LIFETIME,
				label,
			);
		},
		revoke(device) {
			if (!REVOCABLE.test(device)) throw Error("Invalid device ID");
			unlinkSync(join(dir, device));
			rmSync(labelPath(device), { force: true });
		},
	};
}
