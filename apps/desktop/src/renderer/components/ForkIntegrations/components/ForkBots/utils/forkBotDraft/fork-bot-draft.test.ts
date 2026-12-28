import { expect, test } from "bun:test";
import { freeBot } from "../../fixtures";
import {
	forkBotGap,
	forkBotSettings,
	forkDraftOfBot,
	forkNewBot,
} from "./forkBotDraft";

test("a bot needs a name, a role and an agent, in that order", () => {
	const draft = forkNewBot("4");
	expect(forkBotGap(draft)).toBe("name");
	const named = { ...draft, name: "Ada" };
	expect(forkBotGap({ ...named, role: " " })).toBe("role");
	const ready = { ...named, role: "Read the errors" };
	expect(forkBotGap(ready)).toBe("agent");
	const chosen = { ...ready, agent: { agent: "claude" } };
	expect(forkBotGap(chosen)).toBeNull();
	expect(forkBotGap({ ...chosen, worker: { agent: "" } })).toBe("agent");
});

test("what is saved stays in the limits, without projects that are gone", () => {
	const settings = forkBotSettings(
		{
			...forkDraftOfBot(freeBot),
			name: " Ada ",
			projectIds: ["portal", "gone"],
			maxWakes: Number.NaN,
			maxWork: 99,
		},
		{ language: "Italiano", projects: ["portal", "other"] },
	);
	expect(settings).toMatchObject({
		name: "Ada",
		projectIds: ["portal"],
		maxWakes: 1,
		maxWork: 10,
		language: "Italiano",
	});
	expect(Object.keys(settings).sort()).toEqual([
		"agent",
		"face",
		"language",
		"maxDelegations",
		"maxMinutes",
		"maxRequests",
		"maxWakes",
		"maxWork",
		"name",
		"profile",
		"projectIds",
		"readOnlyProjects",
		"role",
		"worker",
	]);
});
