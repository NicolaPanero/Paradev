import { Trans } from "@lingui/react/macro";
import type { ForkFlowAgent } from "@superset/shared/fork-integrations";
import { Checkbox } from "@superset/ui/checkbox";
import { type ReactNode, useId } from "react";
import { ForkJiraAutomationAgent } from "../../../../../../../ForkJiraAutomationAgent";

/** A later step: it keeps the agent of the flow, or has its own. */
export function ForkFlowAgentRow({
	title,
	same,
	value,
	proposal,
	projectId,
	sandboxed,
	onChange,
}: {
	title: ReactNode;
	same: ReactNode;
	value: ForkFlowAgent | null;
	proposal: ForkFlowAgent;
	projectId?: string;
	/** For the work of a protected bot. */
	sandboxed?: boolean;
	onChange: (agent: ForkFlowAgent | null) => void;
}) {
	const id = useId();
	return (
		<div className="space-y-1.5">
			<h4 className="text-sm font-medium">{title}</h4>
			<div className="flex items-center gap-2 text-sm">
				<Checkbox
					id={id}
					checked={!value}
					onCheckedChange={(checked) =>
						onChange(checked === true ? null : proposal)
					}
				/>
				<label htmlFor={id} className="text-muted-foreground">
					{same}
				</label>
			</div>
			{value && (
				<>
					<ForkJiraAutomationAgent
						chatOnly
						value={{ ...value, surface: "chat" }}
						onChange={({ surface: _surface, ...agent }) => onChange(agent)}
						projectId={projectId}
						sandboxed={sandboxed}
					/>
					{!value.agent && (
						<p className="text-xs text-muted-foreground">
							<Trans>Choose the agent.</Trans>
						</p>
					)}
				</>
			)}
		</div>
	);
}
