import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Input } from "@superset/ui/input";
import { cn } from "@superset/ui/utils";
import { useId } from "react";
import type { ForkFlowDraft } from "../../../../../../utils/forkFlowDraft";
import { ForkField } from "../../../ForkField";

const DAYS = [
	msg({ message: "Mon" }),
	msg({ message: "Tue" }),
	msg({ message: "Wed" }),
	msg({ message: "Thu" }),
	msg({ message: "Fri" }),
	msg({ message: "Sat" }),
	msg({ message: "Sun" }),
];

type Schedule = Pick<
	ForkFlowDraft,
	"days" | "time" | "timeZone" | "catchupMinutes"
>;

export function ForkScheduleSource({
	value,
	onChange,
}: {
	value: Schedule;
	onChange: (patch: Partial<Schedule>) => void;
}) {
	const { i18n } = useLingui();
	const id = useId();
	const { days, timeZone } = value;
	return (
		<div className="space-y-3">
			<fieldset className="space-y-1.5">
				<legend className="mb-1.5 text-sm font-medium">
					<Trans>Days</Trans>
				</legend>
				<div className="flex flex-wrap gap-1">
					{DAYS.map((label, index) => {
						const day = (index + 1) % 7;
						const on = days.includes(day);
						return (
							<button
								key={label.id}
								type="button"
								aria-pressed={on}
								onClick={() =>
									onChange({
										days: on
											? days.filter((other) => other !== day)
											: [...days, day].sort(),
									})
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
			</fieldset>
			<div className="grid gap-3 sm:grid-cols-2">
				<ForkField id={`${id}-time`} label={<Trans>Time</Trans>}>
					<Input
						id={`${id}-time`}
						type="time"
						value={value.time}
						onChange={(event) => onChange({ time: event.target.value })}
					/>
				</ForkField>
				<ForkField
					id={`${id}-late`}
					label={<Trans>Run late for up to (minutes)</Trans>}
				>
					<Input
						id={`${id}-late`}
						type="number"
						min={0}
						value={value.catchupMinutes}
						onChange={(event) =>
							onChange({ catchupMinutes: Number(event.target.value) || 0 })
						}
					/>
				</ForkField>
			</div>
			<p className="text-xs text-muted-foreground">
				<Trans>
					If the computer is off or asleep at the scheduled time, the run starts
					when it wakes within this window, otherwise it is skipped. Time zone:{" "}
					{timeZone}.
				</Trans>
			</p>
		</div>
	);
}
