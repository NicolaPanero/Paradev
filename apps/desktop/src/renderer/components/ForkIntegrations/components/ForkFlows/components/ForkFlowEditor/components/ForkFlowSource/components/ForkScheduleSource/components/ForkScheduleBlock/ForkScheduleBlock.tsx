import { Trans, useLingui } from "@lingui/react/macro";
import type {
	ForkScheduleEntry,
	ForkScheduleRepeat as Repeat,
} from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@superset/ui/toggle-group";
import { Trash2 } from "lucide-react";
import { ForkScheduleDays } from "../ForkScheduleDays";
import { ForkScheduleRepeat } from "../ForkScheduleRepeat";
import { ForkScheduleTimes } from "../ForkScheduleTimes";

const EVERY_HOUR: Repeat = {
	every: 1,
	unit: "hours",
	from: "09:00",
	to: "18:00",
};

/** Some days of the week, with their times or how often it repeats. */
export function ForkScheduleBlock({
	value,
	isSimple,
	onChange,
	onRemove,
}: {
	value: ForkScheduleEntry;
	/** The host knows a single time. */
	isSimple: boolean;
	onChange: (entry: ForkScheduleEntry) => void;
	/** Left out for the only one. */
	onRemove?: () => void;
}) {
	const { t } = useLingui();
	const { days, times, repeat } = value;
	return (
		<fieldset className="min-w-0 space-y-3 rounded-xl border border-border/70 p-4">
			<legend className="sr-only">
				<Trans>Days and times</Trans>
			</legend>
			<div className="flex items-start gap-2">
				<div className="min-w-0 flex-1">
					<ForkScheduleDays
						value={days}
						onChange={(next) => onChange({ ...value, days: next })}
					/>
				</div>
				{onRemove && (
					<Button
						type="button"
						size="icon-xs"
						variant="ghost"
						aria-label={t({ message: "Remove these days" })}
						onClick={onRemove}
					>
						<Trash2 aria-hidden />
					</Button>
				)}
			</div>
			{!isSimple && (
				<ToggleGroup
					type="single"
					size="sm"
					variant="outline"
					aria-label={t({ message: "How it runs" })}
					value={repeat ? "repeat" : "times"}
					onValueChange={(next) =>
						next &&
						onChange({
							...value,
							times: times.length > 0 ? times : ["09:00"],
							repeat: next === "repeat" ? (repeat ?? EVERY_HOUR) : null,
						})
					}
				>
					<ToggleGroupItem value="times" className="px-3">
						<Trans>At set times</Trans>
					</ToggleGroupItem>
					<ToggleGroupItem value="repeat" className="px-3">
						<Trans>At intervals</Trans>
					</ToggleGroupItem>
				</ToggleGroup>
			)}
			{repeat ? (
				<ForkScheduleRepeat
					value={repeat}
					onChange={(patch) =>
						onChange({ ...value, repeat: { ...repeat, ...patch } })
					}
				/>
			) : (
				<ForkScheduleTimes
					value={times}
					canAdd={!isSimple}
					onChange={(next) => onChange({ ...value, times: next })}
				/>
			)}
		</fieldset>
	);
}
