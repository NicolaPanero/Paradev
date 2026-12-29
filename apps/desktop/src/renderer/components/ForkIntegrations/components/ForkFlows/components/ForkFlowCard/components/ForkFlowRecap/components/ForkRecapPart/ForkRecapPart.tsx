import type { ReactNode } from "react";
import { ForkInlineCode } from "../../../ForkInlineCode";

/** One part of the recap. It shows nothing when the agent had nothing to say. */
export function ForkRecapPart({
	title,
	text,
	points = [],
	children,
}: {
	title: ReactNode;
	text?: string;
	points?: string[];
	children?: ReactNode;
}) {
	if (!text && !points.length && !children) return null;
	return (
		<section className="min-w-0 space-y-1">
			<h4 className="text-xs font-medium text-muted-foreground">{title}</h4>
			{text && (
				<p className="whitespace-pre-line text-sm leading-relaxed [overflow-wrap:anywhere]">
					<ForkInlineCode text={text} />
				</p>
			)}
			{points.length > 0 && (
				<ul className="list-disc space-y-0.5 pl-5 text-sm leading-relaxed marker:text-muted-foreground">
					{points.map((point) => (
						<li key={point} className="[overflow-wrap:anywhere]">
							<ForkInlineCode text={point} />
						</li>
					))}
				</ul>
			)}
			{children}
		</section>
	);
}
