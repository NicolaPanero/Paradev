import { Plural, Trans } from "@lingui/react/macro";
import type { ForkFlowChecks } from "@superset/shared/fork-integrations";
import { cn } from "@superset/ui/utils";
import { Check, X } from "lucide-react";

export function ForkFlowCheckResult({ checks }: { checks: ForkFlowChecks }) {
	const Icon = checks.ok ? Check : X;
	return (
		<div className="space-y-1.5">
			<p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
				<Icon
					className={cn(
						"size-4 shrink-0",
						checks.ok ? "text-success" : "text-destructive",
					)}
					aria-hidden
				/>
				<span className="sr-only">
					{checks.ok ? <Trans>Passed</Trans> : <Trans>Failed</Trans>}
				</span>
				<code className="break-all font-mono text-xs">{checks.command}</code>
				{checks.repairs > 0 && (
					<span className="text-xs text-muted-foreground">
						<Plural
							value={checks.repairs}
							one="after # repair"
							other="after # repairs"
						/>
					</span>
				)}
			</p>
			{checks.output && (
				<details className="text-xs" open={!checks.ok || undefined}>
					<summary className="cursor-pointer text-muted-foreground hover:text-foreground">
						<Trans>Check output</Trans>
					</summary>
					<pre className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap rounded bg-muted/40 p-2 font-mono text-[11px]">
						{checks.output}
					</pre>
				</details>
			)}
		</div>
	);
}
