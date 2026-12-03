import { createHash, randomBytes } from "node:crypto";
import {
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";

export function deviceStore(state) {
	const dir = join(state, "devices");
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const id = (token) => createHash("sha256").update(token).digest("hex");
	function issue(kind, lifetime) {
		const token = randomBytes(32).toString("base64url");
		writeFileSync(
			join(dir, `${id(token)}.${kind}`),
			String(Date.now() + lifetime),
			{ flag: "wx", mode: 0o600 },
		);
		return token;
	}
	function valid(token, kind) {
		if (typeof token !== "string" || !/^[-\w]{43}$/.test(token)) return false;
		try {
			return (
				Number(readFileSync(join(dir, `${id(token)}.${kind}`), "utf8")) >
				Date.now()
			);
		} catch {
			return false;
		}
	}
	function list() {
		const active = [];
		for (const file of readdirSync(dir)) {
			if (!/^[a-f0-9]{64}\.(pair|browser|desktop)$/.test(file)) continue;
			const path = join(dir, file);
			try {
				if (Number(readFileSync(path, "utf8")) <= Date.now())
					rmSync(path, { force: true });
				else if (!file.endsWith(".pair")) active.push(file);
			} catch (error) {
				if (error.code !== "ENOENT") throw error;
			}
		}
		return active;
	}
	return {
		list,
		valid,
		pair() {
			list();
			return issue("pair", 300000);
		},
		exchange(code, kind) {
			if (!valid(code, "pair")) return null;
			try {
				unlinkSync(join(dir, `${id(code)}.pair`));
			} catch (error) {
				if (error.code === "ENOENT") return null;
				throw error;
			}
			return issue(kind, 30 * 86400000);
		},
		revoke(device) {
			if (!/^[a-f0-9]{64}\.(browser|desktop)$/.test(device))
				throw Error("Invalid device ID");
			unlinkSync(join(dir, device));
		},
	};
}
