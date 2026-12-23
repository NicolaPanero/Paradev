import {
	FORK_PROVIDER_DEFINITIONS,
	type ForkProviderId,
} from "@superset/shared/fork-integrations";
import { cn } from "@superset/ui/utils";
import { SiBitbucket, SiJira, SiSentry } from "react-icons/si";
import { VscGithub } from "react-icons/vsc";

const ICONS = {
	github: VscGithub,
	bitbucket: SiBitbucket,
	jira: SiJira,
	sentry: SiSentry,
} satisfies Record<ForkProviderId, unknown>;
const COLORS: Partial<Record<ForkProviderId, string>> = {
	bitbucket: "text-blue-500",
	jira: "text-blue-500",
	sentry: "text-violet-500",
};

export function ForkProviderIcon({
	provider,
	className,
}: {
	provider: ForkProviderId;
	className?: string;
}) {
	const Icon = ICONS[provider];
	const label = FORK_PROVIDER_DEFINITIONS[provider].name;
	return (
		<span
			title={label}
			className="inline-flex shrink-0"
			role="img"
			aria-label={label}
		>
			<Icon
				aria-hidden="true"
				className={cn("size-3.5", COLORS[provider], className)}
			/>
		</span>
	);
}
