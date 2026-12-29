import { cn } from "@superset/ui/utils";
import type { ReactNode } from "react";

/** One option of a radio group, with room to say what it does. */
export function ForkChoiceCard({
	group,
	checked,
	onChoose,
	icon,
	label,
	note,
	children,
}: {
	group: string;
	checked: boolean;
	onChoose: () => void;
	icon?: ReactNode;
	label: ReactNode;
	note?: ReactNode;
	children: ReactNode;
}) {
	return (
		<label
			className={cn(
				"flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
				checked
					? "border-primary bg-primary/5"
					: "border-border/70 hover:bg-accent/40",
			)}
		>
			<input
				type="radio"
				name={group}
				className="sr-only"
				checked={checked}
				onChange={onChoose}
			/>
			{icon && <span className="mt-0.5 shrink-0">{icon}</span>}
			<span className="min-w-0 flex-1 space-y-1">
				<span className="flex flex-wrap items-center gap-2 text-sm font-medium">
					{label}
					{note && (
						<span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] text-primary">
							{note}
						</span>
					)}
				</span>
				<span className="block text-xs leading-relaxed text-muted-foreground">
					{children}
				</span>
			</span>
		</label>
	);
}
