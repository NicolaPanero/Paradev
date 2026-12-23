import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { ForkFlowRunView } from "@superset/shared/fork-integrations";
import { SpinningIcon } from "@superset/ui/atoms/SpinningIcon";
import { cn } from "@superset/ui/utils";
import {
	Check,
	Circle,
	CircleAlert,
	Hand,
	Loader2,
	type LucideIcon,
	Minus,
} from "lucide-react";
import { FORK_FLOW_STEP_LABELS } from "../../../../constants";
import { type ForkFlowMark, forkFlowMarks } from "../../utils/forkFlowMarks";

const MERGE = msg({ message: "Merge", context: "flow step" });

const MARKS: Record<
	ForkFlowMark,
	{ icon: LucideIcon; tone: string; label: MessageDescriptor }
> = {
	done: { icon: Check, tone: "text-success", label: msg({ message: "Done" }) },
	skipped: {
		icon: Minus,
		tone: "text-muted-foreground",
		label: msg({ message: "Skipped", context: "flow step" }),
	},
	working: {
		icon: Loader2,
		tone: "text-primary",
		label: msg({ message: "In progress" }),
	},
	waiting: {
		icon: Hand,
		tone: "text-warning",
		label: msg({ message: "Waits for you" }),
	},
	stopped: {
		icon: CircleAlert,
		tone: "text-destructive",
		label: msg({ message: "Stopped", context: "flow" }),
	},
	next: {
		icon: Circle,
		tone: "text-muted-foreground/50",
		label: msg({ message: "Not started" }),
	},
};

export function ForkFlowProgress({ run }: { run: ForkFlowRunView }) {
	const { t, i18n } = useLingui();
	return (
		<ol
			aria-label={t({ message: "Steps" })}
			className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs"
		>
			{forkFlowMarks(run).map(({ step, mark }) => {
				const { icon: Icon, tone, label } = MARKS[mark];
				const current = !["done", "skipped", "next"].includes(mark);
				return (
					<li
						key={step}
						aria-current={current ? "step" : undefined}
						title={i18n._(label)}
						className={cn(
							"flex items-center gap-1.5",
							current ? "font-medium text-foreground" : "text-muted-foreground",
						)}
					>
						{mark === "working" ? (
							<SpinningIcon
								icon={Icon}
								aria-hidden
								className={cn("size-3.5 animate-spin", tone)}
							/>
						) : (
							<Icon className={cn("size-3.5 shrink-0", tone)} aria-hidden />
						)}
						{i18n._(step === "merge" ? MERGE : FORK_FLOW_STEP_LABELS[step])}
						<span className="sr-only">{i18n._(label)}</span>
					</li>
				);
			})}
		</ol>
	);
}
