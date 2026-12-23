import { Trans } from "@lingui/react/macro";
import {
	FORK_SENTRY_SITE,
	type ForkConnection,
} from "@superset/shared/fork-integrations";
import { Input } from "@superset/ui/input";
import { Label } from "@superset/ui/label";
import { useId } from "react";
import { forkSentryTokenPage } from "./utils/forkSentryTokenPage";

export interface ForkSentryTokenValue {
	token: string;
	site: string;
	organization: string;
}

export function ForkSentryTokenFields({
	value,
	onChange,
	saved,
}: {
	value: ForkSentryTokenValue;
	onChange: (value: ForkSentryTokenValue) => void;
	/** The account to change. An empty field keeps its address or organization. */
	saved?: Pick<ForkConnection, "site" | "identity">;
}) {
	const id = useId();
	const update = (patch: Partial<ForkSentryTokenValue>) =>
		onChange({ ...value, ...patch });
	return (
		<div className="grid gap-3 sm:grid-cols-2">
			<div className="space-y-1 sm:col-span-2">
				<div className="flex items-baseline justify-between gap-3">
					<Label htmlFor={`${id}-token`}>
						<Trans>API token</Trans>
					</Label>
					<a
						className="text-xs underline underline-offset-2"
						href={forkSentryTokenPage(value.site || saved?.site || "")}
						target="_blank"
						rel="noreferrer"
					>
						<Trans>Create a token</Trans>
					</a>
				</div>
				<Input
					id={`${id}-token`}
					type="password"
					required
					value={value.token}
					onChange={(e) => update({ token: e.target.value })}
					autoComplete="off"
					aria-describedby={`${id}-token-help`}
				/>
				<p id={`${id}-token-help`} className="text-xs text-muted-foreground">
					<Trans>
						A token that can only read is enough: set "Organization" and "Issue
						& Event" to Read.
					</Trans>
				</p>
			</div>
			<div className="space-y-1">
				<Label htmlFor={`${id}-site`}>
					<Trans>Address (optional)</Trans>
				</Label>
				<Input
					id={`${id}-site`}
					type="url"
					value={value.site}
					onChange={(e) => update({ site: e.target.value })}
					placeholder={saved?.site ?? FORK_SENTRY_SITE}
					aria-describedby={`${id}-site-help`}
				/>
				<p id={`${id}-site-help`} className="text-xs text-muted-foreground">
					<Trans>Only if you use your own Sentry server.</Trans>
				</p>
			</div>
			<div className="space-y-1">
				<Label htmlFor={`${id}-organization`}>
					<Trans>Organization (optional)</Trans>
				</Label>
				<Input
					id={`${id}-organization`}
					value={value.organization}
					onChange={(e) => update({ organization: e.target.value })}
					placeholder={saved?.identity?.login ?? "acme"}
					autoComplete="off"
					aria-describedby={`${id}-organization-help`}
				/>
				<p
					id={`${id}-organization-help`}
					className="text-xs text-muted-foreground"
				>
					<Trans>Only if the token can read more than one.</Trans>
				</p>
			</div>
		</div>
	);
}
