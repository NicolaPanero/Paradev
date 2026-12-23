import { Plural, Trans } from "@lingui/react/macro";
import { formatNumber } from "@superset/i18n/format";
import type { ForkFlowChanges } from "@superset/shared/fork-integrations";
import { ChevronRight } from "lucide-react";

export function ForkFlowFiles({ changes }: { changes: ForkFlowChanges }) {
	const { files, more } = changes;
	const total = files.length + more;
	const others = formatNumber(more);
	const sum = (key: "added" | "removed") =>
		files.reduce((count, file) => count + file[key], 0);
	return (
		<details className="group/files text-xs">
			<summary className="flex cursor-pointer items-center gap-1.5 text-muted-foreground hover:text-foreground">
				<ChevronRight
					className="size-3.5 group-open/files:rotate-90"
					aria-hidden
				/>
				<span>
					<Plural value={total} one="# changed file" other="# changed files" />
				</span>
				<span className="font-mono tabular-nums text-success">
					+{formatNumber(sum("added"))}
				</span>
				<span className="font-mono tabular-nums text-destructive">
					−{formatNumber(sum("removed"))}
				</span>
			</summary>
			<ul className="mt-1.5 space-y-0.5 pl-5 font-mono text-[11px]">
				{files.map((file) => (
					<li key={file.path} className="flex gap-2">
						<span className="min-w-0 flex-1 break-all">{file.path}</span>
						<span className="tabular-nums text-success">
							+{formatNumber(file.added)}
						</span>
						<span className="tabular-nums text-destructive">
							−{formatNumber(file.removed)}
						</span>
					</li>
				))}
				{more > 0 && (
					<li className="text-muted-foreground">
						<Trans>and {others} more</Trans>
					</li>
				)}
			</ul>
		</details>
	);
}
