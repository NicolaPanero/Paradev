import { readFileSync } from "node:fs";
import { CLIError } from "@superset/cli-framework";

/** Text from an option, from a file, or from stdin when the file is `-`. */
export function readText(
	text: string | null | undefined,
	file: string | null | undefined,
): string | undefined {
	if (text != null) return text;
	if (file == null) return undefined;
	return readFileSync(file === "-" ? 0 : file, "utf-8");
}

/** Repeated `Name=Value` options. */
export function readFields(
	entries: string[] | null | undefined,
	option = "--field",
): Record<string, string> | undefined {
	if (!entries?.length) return undefined;
	return Object.fromEntries(
		entries.map((entry) => {
			const split = entry.indexOf("=");
			if (split < 1)
				throw new CLIError(
					`"${entry}" is not a field`,
					`Pass ${option} "Name=Value"`,
				);
			return [entry.slice(0, split).trim(), entry.slice(split + 1)];
		}),
	);
}
