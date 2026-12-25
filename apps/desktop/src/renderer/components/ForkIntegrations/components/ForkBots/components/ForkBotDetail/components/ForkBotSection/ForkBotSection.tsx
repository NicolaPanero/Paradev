import type { ReactNode } from "react";

/** A titled part of the page of a bot. */
export function ForkBotSection({
	title,
	action,
	children,
}: {
	title: ReactNode;
	action?: ReactNode;
	children: ReactNode;
}) {
	return (
		<section className="min-w-0 space-y-3">
			<div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
				<h2 className="text-sm font-semibold">{title}</h2>
				{action}
			</div>
			{children}
		</section>
	);
}
