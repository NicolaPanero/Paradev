import type { ForkProviderId } from "@superset/shared/fork-integrations";
import type { IconType } from "react-icons";
import { FaBitbucket, FaGithub, FaJira } from "react-icons/fa";
import { SiSentry } from "react-icons/si";

export const FORK_PROVIDER_CARDS: Record<
	ForkProviderId,
	{ icon: IconType; tokenHelp: string }
> = {
	github: { icon: FaGithub, tokenHelp: "https://github.com/settings/tokens" },
	bitbucket: {
		icon: FaBitbucket,
		tokenHelp: "https://support.atlassian.com/bitbucket-cloud/docs/api-tokens/",
	},
	jira: {
		icon: FaJira,
		tokenHelp:
			"https://support.atlassian.com/atlassian-account/docs/manage-api-tokens-for-your-atlassian-account/",
	},
	sentry: {
		icon: SiSentry,
		tokenHelp: "https://docs.sentry.io/account/auth-tokens/",
	},
};
