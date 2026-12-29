import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const roots: string[] = [];
afterEach(() => {
	for (const root of roots.splice(0))
		rmSync(root, { recursive: true, force: true });
});
const quote = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
function fixture(
	mode = "ok",
	systemVersion = "13.0",
	minimumVersion = "13.0",
	archiveApp = "Superset++.app",
) {
	const root = mkdtempSync(join(tmpdir(), "fork-installer-"));
	roots.push(root);
	const bin = join(root, "bin"),
		destination = join(root, "Applications with spaces"),
		app = join(destination, "Superset++.app"),
		status = join(root, "status"),
		opened = join(root, "opened"),
		payload = join(root, "archive.zip"),
		home = join(root, "home"),
		trash = join(home, ".Trash"),
		archiveExecutable = archiveApp.replace(/\.app$/, "");
	mkdirSync(bin);
	mkdirSync(trash, { recursive: true });
	mkdirSync(join(app, "Contents/MacOS"), { recursive: true });
	writeFileSync(
		join(app, "Contents/Info.plist"),
		mode === "official" ? "com.superset.desktop" : "com.superset.desktop.fork",
	);
	writeFileSync(join(app, "Contents/MacOS/Superset++"), "old app");
	writeFileSync(payload, "synthetic archive");
	const digest = createHash("sha256")
		.update(readFileSync(payload))
		.digest("hex");
	const command = (name: string, text: string) =>
		writeFileSync(join(bin, name), `#!/bin/sh\nset -eu\n${text}\n`, {
			mode: 0o755,
		});
	command("uname", 'if [ "$1" = -s ]; then echo Darwin; else echo arm64; fi');
	const downloads = quote(join(root, "downloads"));
	const downloadScenarios: Record<string, string> = {
		download: "printf 404; exit 22",
		unavailable: "exit 56",
		interrupted: `if [ ! -f "$output" ]; then printf syntheti > "$output"; exit 56; fi
			[ "$resume" = true ]; [ "$(cat "$output")" = syntheti ]
			printf 'c archive' >> "$output"`,
		"resume-next-install": `if [ ! -f "$output" ]; then printf syntheti > "$output"; fi
			if [ "$(wc -l < ${downloads})" -le 4 ]; then exit 56; fi
			[ "$resume" = true ]; [ "$(cat "$output")" = syntheti ]
			printf 'c archive' >> "$output"`,
		"temporary-http": `if [ "$(wc -l < ${downloads})" -eq 1 ]; then printf 503; exit 22; fi
			/bin/cp ${quote(payload)} "$output"`,
	};
	command(
		"curl",
		`printf 'attempt\\n' >> ${downloads}
		resume=false
		while [ $# -gt 0 ]; do
			case "$1" in
				-o) output="$2"; shift 2 ;;
				--continue-at) [ "$2" = - ]; resume=true; shift 2 ;;
				*) shift ;;
			esac
		done
		${downloadScenarios[mode] ?? `/bin/cp ${quote(payload)} "$output"`}`,
	);
	command("sleep", "exit 0");
	command(
		"ditto",
		`mkdir -p "$4/${archiveApp}/Contents/MacOS"; printf '%s' ${quote(mode === "bundle" ? "com.superset.desktop" : "com.superset.desktop.fork")} > "$4/${archiveApp}/Contents/Info.plist"; printf 'new app' > "$4/${archiveApp}/Contents/MacOS/${archiveExecutable}"; chmod +x "$4/${archiveApp}/Contents/MacOS/${archiveExecutable}"`,
	);
	command(
		"plutil",
		`if [ "$2" = LSMinimumSystemVersion ]; then printf '%s' ${quote(minimumVersion)}; else for last; do :; done; cat "$last"; fi`,
	);
	command("sw_vers", `printf '%s' ${quote(systemVersion)}`);
	command("xattr", "exit 0");
	command(
		"shasum",
		`[ "$*" = "-a 256 -c -" ]; exec ${quote(process.execPath)} -e ${quote("const fs = require('node:fs'); const crypto = require('node:crypto'); const line = fs.readFileSync(0, 'utf8').trimEnd(); const match = /^([a-f0-9]{64})  (.+)$/.exec(line); process.exit(match && crypto.createHash('sha256').update(fs.readFileSync(match[2])).digest('hex') === match[1] ? 0 : 1);")}`,
	);
	command("pgrep", mode === "active" ? "exit 0" : "exit 1");
	command("open", `printf '%s' "$1" > ${quote(opened)}`);
	if (mode === "swap")
		command(
			"mv",
			'case "$1" in */.superset-update.*/*++.app) exit 1 ;; esac; /bin/mv "$@"',
		);
	const args = [
		"--app-path",
		app,
		"--download-url",
		"https://github.com/NicolaPanero/Paradev/releases/download/desktop-v1.37.0-fork.fixture/Superset-fork-arm64.zip",
		"--sha256",
		mode === "checksum" ? "0".repeat(64) : digest,
		"--status-file",
		status,
		"--relaunch",
	];
	const script = resolve(import.meta.dir, "install.sh");
	const stuck = mode === "quit";
	const env = {
		...process.env,
		HOME: home,
		PATH: `${bin}:${process.env.PATH ?? ""}`,
	};
	const restore = () =>
		spawnSync("/bin/sh", [script, "--app-path", app, "--restore"], { env });
	const run = () =>
		spawnSync(
			"/bin/sh",
			stuck
				? [
						"-c",
						'script=$1; shift; kill() { return 0; }; sleep() { :; }; . "$script"',
						"fixture",
						script,
						...args,
						"--wait-pid",
						"999999",
					]
				: [script, ...args],
			{ env, encoding: "utf8" },
		);
	return {
		root,
		app,
		status,
		opened,
		destination,
		trash,
		result: run(),
		run,
		restore,
	};
}
test("successful installation replaces only the chosen fork bundle and relaunches its exact path", () => {
	const f = fixture();
	expect(f.result.status).toBe(0);
	expect(readFileSync(f.status, "utf8").trim()).toBe("installed");
	expect(readFileSync(join(f.app, "Contents/MacOS/Superset++"), "utf8")).toBe(
		"new app",
	);
	expect(readFileSync(f.opened, "utf8")).toBe(f.app);
	expect(readdirSync(f.destination).sort()).toEqual([
		".Superset++.previous",
		"Superset++.app",
	]);
});
test("a restore puts the kept version back and trashes the new one", () => {
	const f = fixture();
	expect(f.restore().status).toBe(0);
	expect(readFileSync(join(f.app, "Contents/MacOS/Superset++"), "utf8")).toBe(
		"old app",
	);
	expect(readdirSync(f.destination)).toEqual(["Superset++.app"]);
	expect(readdirSync(f.trash)).toHaveLength(1);
	expect(f.restore().status).not.toBe(0);
	expect(readdirSync(f.destination)).toEqual(["Superset++.app"]);
});
test("a reset connection resumes the partial archive before checking its checksum", () => {
	const f = fixture("interrupted");
	expect(f.result.status).toBe(0);
	expect(
		readFileSync(join(f.root, "downloads"), "utf8").trim().split("\n"),
	).toHaveLength(2);
	expect(readFileSync(f.status, "utf8").trim()).toBe("installed");
	expect(readFileSync(f.opened, "utf8")).toBe(f.app);
});
test("persistent connection failures stop after four attempts and preserve the app", () => {
	const f = fixture("unavailable");
	expect(f.result.status).toBe(56);
	expect(
		readFileSync(join(f.root, "downloads"), "utf8").trim().split("\n"),
	).toHaveLength(4);
	expect(readFileSync(f.status, "utf8").trim()).toBe("failed");
	expect(readFileSync(join(f.app, "Contents/MacOS/Superset++"), "utf8")).toBe(
		"old app",
	);
	expect(readdirSync(f.root)).not.toContain("opened");
});
test("a temporary HTTP failure retries the release download", () => {
	const f = fixture("temporary-http");
	expect(f.result.status).toBe(0);
	expect(
		readFileSync(join(f.root, "downloads"), "utf8").trim().split("\n"),
	).toHaveLength(2);
});
test("a missing release is not retried", () => {
	const f = fixture("download");
	expect(f.result.status).toBe(22);
	expect(
		readFileSync(join(f.root, "downloads"), "utf8").trim().split("\n"),
	).toHaveLength(1);
});
test("a later install resumes the pinned partial archive instead of downloading it again", () => {
	const f = fixture("resume-next-install");
	expect(f.result.status).toBe(56);
	expect(readFileSync(join(f.root, "download/archive.zip"), "utf8")).toBe(
		"syntheti",
	);
	expect(f.run().status).toBe(0);
	expect(
		readFileSync(join(f.root, "downloads"), "utf8").trim().split("\n"),
	).toHaveLength(5);
	expect(readFileSync(f.status, "utf8").trim()).toBe("installed");
	expect(readdirSync(join(f.root, "download"))).not.toContain("archive.zip");
});
test("a verified archive survives a cancelled restart and is reused without another transfer", () => {
	const f = fixture("quit");
	expect(f.result.status).not.toBe(0);
	expect(f.run().status).not.toBe(0);
	expect(
		readFileSync(join(f.root, "downloads"), "utf8").trim().split("\n"),
	).toHaveLength(1);
	expect(readFileSync(join(f.root, "download/archive.zip"), "utf8")).toBe(
		"synthetic archive",
	);
});
test("an invalid cached archive is removed after checksum verification fails", () => {
	const f = fixture("checksum");
	expect(f.result.status).not.toBe(0);
	expect(readdirSync(join(f.root, "download"))).not.toContain("archive.zip");
});
test("a cache pinned to another release is replaced before downloading", () => {
	const f = fixture("quit");
	writeFileSync(join(f.root, "download/sha256"), "a".repeat(64));
	writeFileSync(join(f.root, "download/archive.zip"), "another release");
	expect(f.run().status).not.toBe(0);
	expect(
		readFileSync(join(f.root, "downloads"), "utf8").trim().split("\n"),
	).toHaveLength(2);
	expect(readFileSync(join(f.root, "download/archive.zip"), "utf8")).toBe(
		"synthetic archive",
	);
});
test.each([
	"download",
	"checksum",
	"bundle",
	"official",
	"swap",
	"active",
	"quit",
])("%s failure preserves the installed bundle without relaunching", (mode) => {
	const f = fixture(mode);
	expect(f.result.status).not.toBe(0);
	expect(readFileSync(f.status, "utf8").trim()).toBe("failed");
	expect(readFileSync(join(f.app, "Contents/MacOS/Superset++"), "utf8")).toBe(
		"old app",
	);
	expect(readdirSync(f.root)).not.toContain("opened");
	expect(readdirSync(f.destination)).toEqual(["Superset++.app"]);
});

test.each([
	"13",
	"13.0",
	"13.0.1",
	"14.0",
])("macOS %s can install a bundle requiring 13.0", (version) => {
	expect(fixture("ok", version).result.status).toBe(0);
});

test.each([
	["12.9.9", "13.0"],
	["13.0", "13.0.1"],
	["13.0", ""],
	["unknown", "13.0"],
])("macOS %s cannot install a bundle requiring %s", (current, minimum) => {
	const f = fixture("ok", current, minimum);
	expect(f.result.status).not.toBe(0);
	expect(readFileSync(f.status, "utf8").trim()).toBe("failed");
	expect(readFileSync(join(f.app, "Contents/MacOS/Superset++"), "utf8")).toBe(
		"old app",
	);
	expect(readdirSync(f.destination)).toEqual(["Superset++.app"]);
	expect(readdirSync(f.root)).not.toContain("opened");
});

test("a Paradev++ archive replaces the Superset++ bundle under the new name and trashes the old one", () => {
	const f = fixture("ok", "13.0", "13.0", "Paradev++.app");
	const installed = join(f.destination, "Paradev++.app");
	expect(f.result.status).toBe(0);
	expect(readFileSync(f.status, "utf8").trim()).toBe("installed");
	expect(
		readFileSync(join(installed, "Contents/MacOS/Paradev++"), "utf8"),
	).toBe("new app");
	expect(readFileSync(f.opened, "utf8")).toBe(installed);
	expect(readdirSync(f.destination)).toEqual(["Paradev++.app"]);
	expect(readdirSync(f.trash)).toHaveLength(1);
});
test.each([
	"checksum",
	"swap",
	"bundle",
	"active",
])("%s failure of a rename keeps the Superset++ bundle and installs nothing new", (mode) => {
	const f = fixture(mode, "13.0", "13.0", "Paradev++.app");
	expect(f.result.status).not.toBe(0);
	expect(readFileSync(join(f.app, "Contents/MacOS/Superset++"), "utf8")).toBe(
		"old app",
	);
	expect(readdirSync(f.destination).filter((n) => n.endsWith(".app"))).toEqual([
		"Superset++.app",
	]);
	expect(readdirSync(f.trash)).toHaveLength(0);
	expect(readdirSync(f.root)).not.toContain("opened");
});
test("an unrecognized app name inside the archive is refused", () => {
	const f = fixture("ok", "13.0", "13.0", "Other.app");
	expect(f.result.status).not.toBe(0);
	expect(readdirSync(f.destination)).toEqual(["Superset++.app"]);
});
