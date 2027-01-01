import { expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	forgetPreviousForkApp,
	previousForkAppPath,
} from "./fork-previous-app";

test("the replaced app and its files go only after a healthy check", async () => {
	const root = mkdtempSync(join(tmpdir(), "fork-previous-app-"));
	try {
		const appPath = join(root, "Paradev++.app");
		const previous = previousForkAppPath(appPath);
		expect(previous).toBe(join(root, ".Paradev++.previous"));
		mkdirSync(join(previous, "Contents"), { recursive: true });
		mkdirSync(appPath);
		const login = join(root, "private-host.enc");
		writeFileSync(login, "");
		const answers = [false, false, true];
		const keptWhileUnhealthy: boolean[] = [];
		await new Promise<void>((resolve) => {
			forgetPreviousForkApp({
				appPath: () => appPath,
				leftovers: () => [login],
				delayMs: 1,
				healthy: () => {
					const answer = answers.shift() ?? true;
					if (answer) resolve();
					else
						keptWhileUnhealthy.push(existsSync(previous) && existsSync(login));
					return answer;
				},
			});
		});
		expect(keptWhileUnhealthy).toEqual([true, true]);
		while (existsSync(previous) || existsSync(login))
			await new Promise((resolve) => setTimeout(resolve, 1));
		expect(existsSync(appPath)).toBe(true);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
