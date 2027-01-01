import { msg } from "@lingui/core/macro";
import { i18n } from "./index";

export const forkAgentErrors = {
	"serverError.forkAgents.noAccount": (params?: Record<string, unknown>) => {
		const agent = String(params?.agent ?? "");
		return i18n._(
			msg({
				message: `${agent} has no account that works. Sign in, or choose another account or agent.`,
			}),
		);
	},
};
