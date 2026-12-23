import { formatNumber } from "@superset/i18n/format";
import { cn } from "@superset/ui/utils";
import type { ReactNode } from "react";

/** A titled group of the page, with how many things it has. */
export function ForkRunSection({
	title,
	tone,
	count,
	children,
}: {
	title: ReactNode;
	/** Colour of the dot before the title. */
	tone: string;
	count: number;
	children: ReactNode;
}) {
	return (
		<section className="min-w-0 space-y-3">
			<h2 className="flex items-center gap-2 text-xs font-medium">
				<span
					className={cn("size-1.5 shrink-0 rounded-full", tone)}
					aria-hidden
				/>
				{title}
				<span className="tabular-nums text-muted-foreground">
					{formatNumber(count)}
				</span>
			</h2>
			{children}
		</section>
	);
}
