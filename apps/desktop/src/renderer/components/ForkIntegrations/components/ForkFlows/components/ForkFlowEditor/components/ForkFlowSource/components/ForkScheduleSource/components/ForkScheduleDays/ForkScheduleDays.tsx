import { useLingui } from "@lingui/react/macro";
import { cn } from "@superset/ui/utils";
import { FORK_WEEK } from "../../../../../../../../utils/forkScheduleText";

export function ForkScheduleDays({
	value,
	onChange,
}: {
	value: number[];
	onChange: (days: number[]) => void;
}) {
	const { t, i18n } = useLingui();
	return (
		// biome-ignore lint/a11y/useSemanticElements: the block around it is the fieldset
		<div
			role="group"
			aria-label={t({ message: "Days" })}
			className="flex flex-wrap gap-1"
		>
			{FORK_WEEK.map(({ day, label }) => {
				const on = value.includes(day);
				return (
					<button
						key={day}
						type="button"
						aria-pressed={on}
						onClick={() =>
							onChange(
								on
									? value.filter((other) => other !== day)
									: [...value, day].sort(),
							)
						}
						className={cn(
							"rounded-md border px-2 py-1 text-xs",
							on
								? "bg-primary text-primary-foreground"
								: "text-muted-foreground",
						)}
					>
						{i18n._(label)}
					</button>
				);
			})}
		</div>
	);
}
