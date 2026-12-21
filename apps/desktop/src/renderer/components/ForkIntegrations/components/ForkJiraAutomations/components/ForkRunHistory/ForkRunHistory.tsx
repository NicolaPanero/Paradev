import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import {
	FORK_AUTOMATION_STATE_LABELS,
	ForkAutomationRuns,
} from "../../../ForkAutomationRuns";

export function ForkRunHistory({
	rules,
	connectionId,
	initialRule,
	onNavigate,
}: {
	rules: { id: string; name: string }[];
	connectionId: string;
	initialRule: string;
	onNavigate: () => void;
}) {
	const { i18n, t } = useLingui();
	const [id, setId] = useState(initialRule);
	const [state, setState] = useState("");
	const select =
		"min-w-0 truncate rounded-md border bg-background px-2 py-1.5 text-sm";
	return (
		<div className="space-y-4">
			<div className="grid gap-2 sm:grid-cols-2">
				<select
					className={select}
					aria-label={t({ message: "Rules" })}
					value={id}
					onChange={(e) => setId(e.target.value)}
				>
					<option value="">{t({ message: "All rules" })}</option>
					{rules.map((r) => (
						<option key={r.id} value={r.id}>
							{r.name}
						</option>
					))}
				</select>
				<select
					className={select}
					aria-label={t({ message: "Status" })}
					value={state}
					onChange={(e) => setState(e.target.value)}
				>
					<option value="">{t({ message: "All statuses" })}</option>
					{Object.entries(FORK_AUTOMATION_STATE_LABELS).map(([key, label]) => (
						<option key={key} value={key}>
							{i18n._(label)}
						</option>
					))}
				</select>
			</div>
			<ForkAutomationRuns
				connectionId={connectionId}
				ruleId={id || undefined}
				filterState={state || undefined}
				onNavigate={onNavigate}
				emptyText={<Trans>No runs yet.</Trans>}
			/>
		</div>
	);
}
