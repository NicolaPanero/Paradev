import { z } from "zod";

const version = z.string().max(100).nullable().catch(null);

const versions = z
	.object({
		release: version,
		agents: z
			.object({ claude: version, codex: version })
			.catch({ claude: null, codex: null }),
	})
	.catch({ release: null, agents: { claude: null, codex: null } });

/** Hosts from older releases do not report versions; every value is then null. */
export function privateHostVersions(info: unknown) {
	return versions.parse(info);
}
