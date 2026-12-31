import { boolean } from "@superset/cli-framework";

export const localOption = {
	local: boolean().desc("The settings are on this machine (always the case)"),
};
