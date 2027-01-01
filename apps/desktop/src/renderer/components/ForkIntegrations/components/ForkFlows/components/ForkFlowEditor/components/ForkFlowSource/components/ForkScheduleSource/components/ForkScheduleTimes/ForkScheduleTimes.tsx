import { Trans, useLingui } from "@lingui/react/macro";
import { formatNumber } from "@superset/i18n/format";
import { FORK_SCHEDULE_LIMITS } from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { Plus, X } from "lucide-react";
import { ForkTimeInput } from "../ForkTimeInput";

/** One hour after the last one, or noon when that is another day. */
function followingTime(times: string[]): string {
	const [hour = "", minute = ""] = (times.at(-1) || "11:00").split(":");
	return Number(hour) < 23
		? `${String(Number(hour) + 1).padStart(2, "0")}:${minute}`
		: "12:00";
}

/** The clock times of one part of a schedule. */
export function ForkScheduleTimes({
	value,
	canAdd,
	onChange,
}: {
	value: string[];
	canAdd: boolean;
	onChange: (times: string[]) => void;
}) {
	const { t } = useLingui();
	return (
		<div className="flex flex-wrap items-center gap-2">
			{value.map((time, index) => {
				const position = formatNumber(index + 1);
				return (
					<div
						// biome-ignore lint/suspicious/noArrayIndexKey: two times can be equal while the user types
						key={index}
						className="flex items-center gap-0.5"
					>
						<ForkTimeInput
							aria-label={
								value.length > 1
									? t({ message: `Time ${position}` })
									: t({ message: "Time", context: "clock time" })
							}
							value={time}
							onChange={(next) => onChange(value.with(index, next))}
						/>
						{value.length > 1 && (
							<Button
								type="button"
								size="icon-xs"
								variant="ghost"
								aria-label={t({ message: `Remove time ${position}` })}
								onClick={() => onChange(value.toSpliced(index, 1))}
							>
								<X aria-hidden />
							</Button>
						)}
					</div>
				);
			})}
			{canAdd && value.length < FORK_SCHEDULE_LIMITS.times && (
				<Button
					type="button"
					size="sm"
					variant="ghost"
					onClick={() => onChange([...value, followingTime(value)])}
				>
					<Plus aria-hidden />
					<Trans>Add a time</Trans>
				</Button>
			)}
		</div>
	);
}
