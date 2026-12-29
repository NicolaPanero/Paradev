import { formatNumber } from "@superset/i18n/format";
import { Tooltip, TooltipContent, TooltipTrigger } from "@superset/ui/tooltip";
import { cn } from "@superset/ui/utils";
import type { LucideIcon } from "lucide-react";

/** Opens a page of the fork from the sidebar, with how many things wait there. */
export function ForkSidebarPageButton({
	variant,
	icon: Icon,
	label,
	open,
	waiting,
	onClick,
}: {
	variant: "icon" | "row";
	icon: LucideIcon;
	label: string;
	/** Whether the page is the one on the screen. */
	open: boolean;
	waiting: number;
	onClick: () => void;
}) {
	const button = (
		<button
			type="button"
			onClick={onClick}
			aria-label={variant === "icon" ? label : undefined}
			aria-current={open ? "page" : undefined}
			className={cn(
				"relative flex items-center rounded-md transition-colors",
				variant === "icon"
					? "size-7 justify-center text-muted-foreground"
					: "h-7 w-full gap-2 px-2 text-[13px] font-medium",
				open ? "bg-fill-selected" : "text-muted-foreground hover:bg-fill-hover",
				variant === "row" &&
					(open ? "text-foreground" : "hover:text-foreground"),
			)}
		>
			<Icon
				className={cn(
					"shrink-0 text-muted-foreground",
					variant === "icon" ? "size-3.5" : "size-4",
				)}
				strokeWidth={1.5}
				aria-hidden
			/>
			{variant === "row" && <span className="flex-1 text-left">{label}</span>}
			{waiting > 0 &&
				(variant === "row" ? (
					<span className="rounded-full bg-primary/15 px-1.5 text-[11px] tabular-nums text-primary">
						{formatNumber(waiting)}
					</span>
				) : (
					<span
						className="absolute top-1 right-1 size-1.5 rounded-full bg-primary"
						aria-hidden
					/>
				))}
		</button>
	);
	if (variant === "row") return button;
	return (
		<Tooltip delayDuration={300}>
			<TooltipTrigger asChild>{button}</TooltipTrigger>
			<TooltipContent side="right">{label}</TooltipContent>
		</Tooltip>
	);
}
