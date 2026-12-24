import { Trans, useLingui } from "@lingui/react/macro";
import type { ForkConnection } from "@superset/shared/fork-integrations";
import { useCallback, useId } from "react";
import type { ForkJiraTaskFilters } from "../../../../../ForkJiraTasks/fork-jira-query";
import { ForkSentryFilters } from "../../../../../ForkSentryFilters";
import type { ForkFlowDraft } from "../../../../utils/forkFlowDraft";
import { FORK_SELECT } from "../../constants";
import { ForkField } from "../ForkField";
import { ForkConnectFirst } from "./components/ForkConnectFirst";
import { ForkJiraSource } from "./components/ForkJiraSource";
import { ForkScheduleSource } from "./components/ForkScheduleSource";

/** Which events of the chosen kind start the flow. */
export function ForkFlowSource({
	draft,
	accounts,
	filters,
	onChange,
}: {
	draft: ForkFlowDraft;
	/** The accounts of the service that the flow reads, if it reads one. */
	accounts: ForkConnection[];
	filters?: ForkJiraTaskFilters;
	/** Must keep its identity: the filters report the query they make. */
	onChange: (patch: Partial<ForkFlowDraft>) => void;
}) {
	const { t } = useLingui();
	const id = useId();
	const { kind, connectionId } = draft;
	const changeJql = useCallback((jql: string) => onChange({ jql }), [onChange]);
	if (kind === "schedule")
		return <ForkScheduleSource value={draft} onChange={onChange} />;
	if (kind !== "sentry" && kind !== "jira") return null;
	if (accounts.length === 0) return <ForkConnectFirst provider={kind} />;
	return (
		<div className="space-y-3">
			{(accounts.length > 1 || !connectionId) && (
				<ForkField id={`${id}-account`} label={<Trans>Account</Trans>}>
					<select
						id={`${id}-account`}
						required
						className={FORK_SELECT}
						value={connectionId}
						onChange={(event) =>
							onChange({
								connectionId: event.target.value,
								...(connectionId ? { jql: "" } : {}),
							})
						}
					>
						{!connectionId && (
							<option value="">{t({ message: "Select an account" })}</option>
						)}
						{accounts.map((account) => (
							<option key={account.id} value={account.id}>
								{account.identity?.name ?? account.label}
								{account.site && ` · ${new URL(account.site).host}`}
							</option>
						))}
					</select>
				</ForkField>
			)}
			{connectionId &&
				(kind === "sentry" ? (
					<ForkSentryFilters
						key={connectionId}
						connectionId={connectionId}
						value={draft.sentry}
						onChange={(sentry) => onChange({ sentry })}
					/>
				) : (
					<ForkJiraSource
						key={connectionId}
						connectionId={connectionId}
						jql={draft.jql}
						initialFilters={filters}
						onChange={changeJql}
					/>
				))}
		</div>
	);
}
