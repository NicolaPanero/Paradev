import { Label } from "@superset/ui/label";
import { cn } from "@superset/ui/utils";
import type { ReactNode } from "react";

/** One control of the form, with its label and an explanation when it needs one. */
export function ForkField({
	id,
	label,
	hint,
	className,
	children,
}: {
	id: string;
	label: ReactNode;
	hint?: ReactNode;
	className?: string;
	children: ReactNode;
}) {
	return (
		<div className={cn("min-w-0 space-y-1.5", className)}>
			<Label htmlFor={id}>{label}</Label>
			{children}
			{hint && (
				<p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>
			)}
		</div>
	);
}
