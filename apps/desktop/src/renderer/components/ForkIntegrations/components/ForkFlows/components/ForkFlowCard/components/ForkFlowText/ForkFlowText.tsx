import { Trans } from "@lingui/react/macro";
import type { ForkFlowReportKind } from "@superset/shared/fork-integrations";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { MarkdownRenderer } from "renderer/components/MarkdownRenderer";
import { useForkConnections } from "../../../../../../hooks/useForkConnections";
import { required } from "../../../../../../utils/required";

/** The whole message of the agent, read only when the user opens it. */
export function ForkFlowText({
	runId,
	updatedAt,
	kind,
}: {
	runId: string;
	updatedAt: number;
	kind: ForkFlowReportKind;
}) {
	const { client, hostUrl } = useForkConnections();
	const [open, setOpen] = useState(false);
	const text = useQuery({
		queryKey: [
			"fork-integrations",
			hostUrl,
			"flow-text",
			runId,
			kind,
			updatedAt,
		],
		queryFn: () => required(client).forkTasks.flowText.query({ runId, kind }),
		enabled: open && !!client,
		staleTime: Number.POSITIVE_INFINITY,
		retry: false,
	});
	return (
		<details
			className="group/text rounded-lg border border-border/60"
			onToggle={(event) => setOpen(event.currentTarget.open)}
		>
			<summary className="flex cursor-pointer items-center gap-1.5 px-3 py-2 text-xs text-muted-foreground hover:text-foreground">
				<ChevronRight
					className="size-3.5 group-open/text:rotate-90"
					aria-hidden
				/>
				{kind === "analyze" ? (
					<Trans>Read the whole analysis</Trans>
				) : kind === "implement" ? (
					<Trans>Read the whole report of the change</Trans>
				) : (
					<Trans>Read the whole review</Trans>
				)}
			</summary>
			<div className="max-h-[32rem] overflow-auto border-t border-border/60 px-4 py-3 text-sm">
				{text.error ? (
					<p role="alert" className="text-xs text-destructive">
						{text.error.message}
					</p>
				) : text.data ? (
					<MarkdownRenderer content={text.data} allowHtml={false} />
				) : (
					<p className="text-xs text-muted-foreground">
						{text.isSuccess ? (
							<Trans>There is no text.</Trans>
						) : (
							<Trans>Loading...</Trans>
						)}
					</p>
				)}
			</div>
		</details>
	);
}
