import { expect, test } from "bun:test";
import { privateHostAgents } from "./privateHostAgents";

test("adds the available version only when the host check found a newer one", () => {
	const reported = { claude: "2.1.226", codex: "0.159.0" };
	const check = (id: string, installed: string, latest: string) => ({
		id,
		installed,
		latest,
		newer: installed !== latest,
		command: `${id} update`,
	});
	expect(
		privateHostAgents(reported, [
			check("claude", "2.1.226", "2.1.300"),
			check("codex", "0.159.0", "0.159.0"),
		]).map(({ installed, latest, command }) => [installed, latest, command]),
	).toEqual([
		["2.1.226", "2.1.300", "claude update"],
		["0.159.0", null, null],
	]);
	expect(privateHostAgents(reported).map((agent) => agent.installed)).toEqual([
		"2.1.226",
		"0.159.0",
	]);
});
