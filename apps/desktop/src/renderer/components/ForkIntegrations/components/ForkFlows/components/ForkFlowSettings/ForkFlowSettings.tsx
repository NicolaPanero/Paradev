import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { ForkJiraStatusMapping } from "../../../ForkConnectionCard/components/ForkJiraStatusMapping";
import { ForkAutomationLimits } from "../ForkAutomationLimits";
import { FORK_SELECT } from "../ForkFlowEditor/constants";

/** What all the flows share: how many agents work, and the Jira statuses. */
export function ForkFlowSettings({
	connection,
	project,
}: {
	connection?: string;
	project?: string;
}) {
	const { t } = useLingui();
	const { connections } = useForkConnections();
	const accounts = connections.filter(
		(item) => item.provider === "jira" && item.enabled,
	);
	const [chosen, setChosen] = useState(connection);
	const account =
		accounts.find((item) => item.id === chosen) ??
		accounts.find((item) => item.isDefault) ??
		accounts[0];
	return (
		<div className="space-y-8">
			<section className="space-y-3">
				<h2 className="text-sm font-semibold">
					<Trans>Concurrency limits</Trans>
				</h2>
				<p className="text-xs leading-relaxed text-muted-foreground">
					<Trans>
						A flow that waits for you uses no agent. The flows run on this
						computer and check for news every minute.
					</Trans>
				</p>
				<ForkAutomationLimits />
			</section>
			{account && (
				<section className="space-y-3">
					<h2 className="text-sm font-semibold">
						<Trans>Jira statuses</Trans>
					</h2>
					{accounts.length > 1 && (
						<select
							aria-label={t({ message: "Jira account" })}
							className={FORK_SELECT}
							value={account.id}
							onChange={(event) => setChosen(event.target.value)}
						>
							{accounts.map((item) => (
								<option key={item.id} value={item.id}>
									{item.identity?.name ?? item.label}
									{item.site && ` · ${new URL(item.site).host}`}
								</option>
							))}
						</select>
					)}
					<div className="overflow-hidden rounded-xl border border-border/70">
						<ForkJiraStatusMapping
							key={account.id}
							embedded
							connectionId={account.id}
							initialProject={project}
						/>
					</div>
				</section>
			)}
		</div>
	);
}
