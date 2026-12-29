import { cn } from "@superset/ui/utils";
import {
	CalendarClock,
	CircleX,
	type LucideIcon,
	MessageSquareText,
	PenLine,
} from "lucide-react";
import { ForkProviderIcon } from "../../../ForkProviderIcon";
import type { ForkAutomationSourceKind } from "../../utils/forkAutomationTemplates";

const ICONS: Record<
	Exclude<ForkAutomationSourceKind, "sentry" | "jira">,
	LucideIcon
> = {
	manual: PenLine,
	pr_comments: MessageSquareText,
	ci_failure: CircleX,
	schedule: CalendarClock,
};

export function ForkSourceIcon({
	kind,
	className,
}: {
	kind: ForkAutomationSourceKind;
	className?: string;
}) {
	if (kind === "sentry" || kind === "jira")
		return <ForkProviderIcon provider={kind} className={className} />;
	const Icon = ICONS[kind];
	return (
		<Icon
			className={cn("size-3.5 shrink-0 text-muted-foreground", className)}
			aria-hidden
		/>
	);
}
