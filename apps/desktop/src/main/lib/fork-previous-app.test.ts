import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	forgetPreviousForkApp,
	previousForkAppPath,
} from "./fork-previous-app";

test("the replaced app goes only after a healthy check", async () => {
	const root = mkdtempSync(join(tmpdir(), "fork-previous-app-"));
	try {
		const appPath = join(root, "Paradev++.app");
		const previous = previousForkAppPath(appPath);
		expect(previous).toBe(join(root, ".Paradev++.previous"));
		mkdirSync(join(previous, "Contents"), { recursive: true });
		mkdirSync(appPath);
		const answers = [false, false, true];
		const keptWhileUnhealthy: boolean[] = [];
		await new Promise<void>((resolve) => {
			forgetPreviousForkApp({
				appPath: () => appPath,
				delayMs: 1,
				healthy: () => {
					const answer = answers.shift() ?? true;
					if (answer) resolve();
					else keptWhileUnhealthy.push(existsSync(previous));
					return answer;
				},
			});
		});
		expect(keptWhileUnhealthy).toEqual([true, true]);
		while (existsSync(previous))
			await new Promise((resolve) => setTimeout(resolve, 1));
		expect(existsSync(appPath)).toBe(true);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
