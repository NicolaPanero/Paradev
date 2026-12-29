import { expect, test } from "bun:test";
import { privateHostVersions } from "./fork-private-host-versions";

test("reads what the host reports and nothing from an older host", () => {
	expect(
		privateHostVersions({
			protocol: 1,
			release: "desktop-v2.0.16-fork.abc1234-tx5",
			agents: { claude: "2.1.226", codex: 7 },
		}),
	).toEqual({
		release: "desktop-v2.0.16-fork.abc1234-tx5",
		agents: { claude: "2.1.226", codex: null },
	});
	const unknown = { release: null, agents: { claude: null, codex: null } };
	expect(privateHostVersions({ protocol: 1 })).toEqual(unknown);
	expect(privateHostVersions(null)).toEqual(unknown);
});
