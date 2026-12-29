import { afterEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deviceStore } from "./runtime/devices.mjs";
import { desktopOrigin } from "./runtime/proxy.mjs";

const roots: string[] = [];
function store() {
	const root = mkdtempSync(join(tmpdir(), "fork-private-host-"));
	roots.push(root);
	return { root, devices: deviceStore(root) };
}
afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true });
});

test("a pairing code gives one credential of the requested kind", () => {
	const { devices } = store();
	const code = devices.pair();
	expect(devices.exchange("x".repeat(43), "browser")).toBeNull();
	const token = devices.exchange(code, "desktop");
	expect(token).toMatch(/^[-\w]{43}$/);
	expect(devices.exchange(code, "desktop")).toBeNull();
	expect(devices.valid(token, "desktop")).toBe(true);
	expect(devices.valid(token, "browser")).toBe(false);
	expect(devices.valid(code, "pair")).toBe(false);
});

test("revoked and expired credentials stop working", () => {
	const { root, devices } = store();
	const token = devices.exchange(devices.pair(), "browser");
	const id = createHash("sha256").update(token).digest("hex");
	expect(devices.list()).toEqual([`${id}.browser`]);
	expect(() => devices.revoke("../identity")).toThrow();
	devices.revoke(`${id}.browser`);
	expect(devices.valid(token, "browser")).toBe(false);
	const expired = join(root, "devices", `${"0".repeat(64)}.desktop`);
	writeFileSync(expired, String(Date.now() - 1));
	expect(devices.list()).toEqual([]);
	expect(readdirSync(join(root, "devices"))).toEqual([]);
});

test("desktop credentials are accepted only from the app, not from web pages", () => {
	expect(desktopOrigin(undefined)).toBe(true);
	expect(desktopOrigin("null")).toBe(true);
	expect(desktopOrigin("file://")).toBe(true);
	expect(desktopOrigin("file://evil")).toBe(false);
	expect(desktopOrigin("http://localhost:41005")).toBe(true);
	expect(desktopOrigin("https://dev.example.ts.net")).toBe(false);
	expect(desktopOrigin("https://example.com")).toBe(false);
	expect(desktopOrigin("http://127.0.0.1.example.com:80")).toBe(false);
});
