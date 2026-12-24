import { expect, test } from "bun:test";
import { Glob } from "bun";

const RENDERER = `${import.meta.dir}/../..`;
const ROUTER_HOOK =
	/import\s*\{[^}]*\buseMatchRoute\b[^}]*\}\s*from "@tanstack\/react-router"/;

test("fork files use the app's useMatchRoute: React Compiler freezes the router's one", async () => {
	const frozen: string[] = [];
	const files = new Glob("**/{Fork,fork,useFork}*.{ts,tsx}").scan(RENDERER);
	for await (const file of files)
		if (ROUTER_HOOK.test(await Bun.file(`${RENDERER}/${file}`).text()))
			frozen.push(file);
	expect(frozen).toEqual([]);
});
