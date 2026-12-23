import { Trans, useLingui } from "@lingui/react/macro";
import { formatNumber } from "@superset/i18n/format";
import { Tooltip, TooltipContent, TooltipTrigger } from "@superset/ui/tooltip";
import { cn } from "@superset/ui/utils";
import { useMatchRoute, useNavigate } from "@tanstack/react-router";
import { Workflow } from "lucide-react";
import { useForkFlowRuns } from "../../hooks/useForkFlowRuns";
import { forkFlowNeedsUser } from "../ForkFlows/utils/forkFlowAlert";

/** Opens the flows, with how many of them need the user. */
export function ForkFlowsSidebarButton({
	variant,
}: {
	variant: "icon" | "row";
}) {
	const { t } = useLingui();
	const navigate = useNavigate();
	const open = !!useMatchRoute()({ to: "/flows", fuzzy: true });
	const { data, supported } = useForkFlowRuns({ every: 30_000 });
	if (!supported) return null;
	const waiting = data?.filter(forkFlowNeedsUser).length ?? 0;
	const button = (
		<button
			type="button"
			onClick={() => void navigate({ to: "/flows" })}
			aria-label={variant === "icon" ? t({ message: "Flows" }) : undefined}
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
			<Workflow
				className={cn(
					"shrink-0 text-muted-foreground",
					variant === "icon" ? "size-3.5" : "size-4",
				)}
				strokeWidth={1.5}
				aria-hidden
			/>
			{variant === "row" && (
				<span className="flex-1 text-left">
					<Trans>Flows</Trans>
				</span>
			)}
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
			<TooltipContent side="right">
				<Trans>Flows</Trans>
			</TooltipContent>
		</Tooltip>
	);
}
