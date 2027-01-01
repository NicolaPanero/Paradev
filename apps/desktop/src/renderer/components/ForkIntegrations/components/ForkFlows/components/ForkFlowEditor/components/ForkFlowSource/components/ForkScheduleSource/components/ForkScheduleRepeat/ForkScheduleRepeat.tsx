import { Trans, useLingui } from "@lingui/react/macro";
import type { ForkScheduleRepeat as Repeat } from "@superset/shared/fork-integrations";
import { Checkbox } from "@superset/ui/checkbox";
import { Input } from "@superset/ui/input";
import { useId } from "react";
import { FORK_SELECT } from "../../../../../../constants";
import { ForkField } from "../../../../../ForkField";
import { ForkTimeInput } from "../ForkTimeInput";

const ALL_DAY = { from: "00:00", to: "23:59" };
const WORK_HOURS = { from: "09:00", to: "18:00" };

/** Runs again and again between two times of the day. */
export function ForkScheduleRepeat({
	value,
	onChange,
}: {
	value: Repeat;
	onChange: (patch: Partial<Repeat>) => void;
}) {
	const { t } = useLingui();
	const id = useId();
	const isAllDay = value.from === ALL_DAY.from && value.to === ALL_DAY.to;
	return (
		<div className="space-y-3">
			<div className="flex flex-wrap gap-3">
				<ForkField id={`${id}-every`} label={<Trans>Every</Trans>}>
					<div className="flex gap-2">
						<Input
							id={`${id}-every`}
							type="number"
							min={1}
							className="w-24"
							value={value.every || ""}
							onChange={(event) =>
								onChange({ every: Number(event.target.value) })
							}
						/>
						<select
							aria-label={t({ message: "Unit" })}
							className={FORK_SELECT}
							value={value.unit}
							onChange={(event) =>
								onChange({
									unit: event.target.value === "hours" ? "hours" : "minutes",
								})
							}
						>
							<option value="minutes">{t({ message: "minutes" })}</option>
							<option value="hours">{t({ message: "hours" })}</option>
						</select>
					</div>
				</ForkField>
				{!isAllDay && (
					<>
						<ForkField
							id={`${id}-from`}
							label={<Trans context="clock time">From</Trans>}
						>
							<ForkTimeInput
								id={`${id}-from`}
								value={value.from}
								onChange={(from) => onChange({ from })}
							/>
						</ForkField>
						<ForkField
							id={`${id}-to`}
							label={<Trans context="clock time">Until</Trans>}
						>
							<ForkTimeInput
								id={`${id}-to`}
								value={value.to}
								onChange={(to) => onChange({ to })}
							/>
						</ForkField>
					</>
				)}
			</div>
			<div className="flex items-center gap-2 text-sm">
				<Checkbox
					id={`${id}-day`}
					checked={isAllDay}
					onCheckedChange={(checked) =>
						onChange(checked === true ? ALL_DAY : WORK_HOURS)
					}
				/>
				<label htmlFor={`${id}-day`}>
					<Trans>All day and night</Trans>
				</label>
			</div>
		</div>
	);
}
