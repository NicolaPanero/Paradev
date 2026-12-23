import { Trans } from "@lingui/react/macro";
import type { ForkFlowFinding } from "@superset/shared/fork-integrations";
import { ForkInlineCode } from "../../../ForkInlineCode";

export function ForkFlowFindings({
	findings,
}: {
	findings: ForkFlowFinding[];
}) {
	return (
		<ul className="space-y-1.5 text-sm leading-relaxed">
			{[...findings]
				.sort((a, b) => Number(b.blocking) - Number(a.blocking))
				.map((finding) => (
					<li
						key={`${finding.file}:${finding.line}:${finding.text}`}
						className="[overflow-wrap:anywhere]"
					>
						{finding.blocking && (
							<span className="mr-1.5 rounded bg-destructive/15 px-1.5 py-0.5 text-[11px] font-medium text-destructive">
								<Trans>To fix first</Trans>
							</span>
						)}
						<ForkInlineCode text={finding.text} />
						{finding.file && (
							<span className="ml-1.5 inline-block max-w-full break-all font-mono text-[11px] text-muted-foreground">
								{finding.file}
								{finding.line ? `:${finding.line}` : ""}
							</span>
						)}
					</li>
				))}
		</ul>
	);
}
