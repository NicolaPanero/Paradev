import { Trans } from "@lingui/react/macro";
import {
	FORK_SCHEDULE_LIMITS,
	type ForkFlowDraft,
	type ForkScheduleEntry,
} from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { Input } from "@superset/ui/input";
import { Plus } from "lucide-react";
import { useId } from "react";
import { useForkConnections } from "../../../../../../../../hooks/useForkConnections";
import { ForkField } from "../../../ForkField";
import { ForkScheduleBlock } from "./components/ForkScheduleBlock";
import { ForkScheduleOutlook } from "./components/ForkScheduleOutlook";

/** The first version of the host with more than one time. */
const SCHEDULE_VERSION = 16;
const NEW_ENTRY: ForkScheduleEntry = {
	days: [],
	times: ["09:00"],
	repeat: null,
};

type Schedule = Pick<ForkFlowDraft, "schedule" | "catchupMinutes" | "botId">;

/** When a schedule runs: one block for each group of days. */
export function ForkScheduleSource({
	value,
	onChange,
}: {
	value: Schedule;
	onChange: (patch: Partial<Schedule>) => void;
}) {
	const id = useId();
	const { data } = useForkConnections();
	const isSimple = (data?.version ?? 0) < SCHEDULE_VERSION;
	const { schedule, catchupMinutes, botId } = value;
	const { entries, timeZone } = schedule;
	const change = (next: ForkScheduleEntry[]) =>
		onChange({ schedule: { ...schedule, entries: next } });
	return (
		<section className="space-y-3">
			<h3 className="text-sm font-semibold">
				<Trans>When does it run?</Trans>
			</h3>
			{entries.map((entry, index) => (
				<ForkScheduleBlock
					// biome-ignore lint/suspicious/noArrayIndexKey: two blocks can be equal while the user edits
					key={index}
					value={entry}
					isSimple={isSimple}
					onChange={(next) => change(entries.with(index, next))}
					onRemove={
						entries.length > 1
							? () => change(entries.toSpliced(index, 1))
							: undefined
					}
				/>
			))}
			{!isSimple && entries.length < FORK_SCHEDULE_LIMITS.entries && (
				<Button
					type="button"
					size="sm"
					variant="outline"
					onClick={() => change([...entries, NEW_ENTRY])}
				>
					<Plus aria-hidden />
					<Trans>Add other days</Trans>
				</Button>
			)}
			<ForkScheduleOutlook schedule={schedule} botId={botId} />
			<ForkField
				id={`${id}-late`}
				label={<Trans>Run late for up to (minutes)</Trans>}
				hint={
					<Trans>
						If the computer is off or asleep at a scheduled time, the run starts
						when it wakes within this window, otherwise it is skipped. Several
						missed runs become one. Time zone: {timeZone}.
					</Trans>
				}
			>
				<Input
					id={`${id}-late`}
					type="number"
					min={0}
					className="w-32"
					value={catchupMinutes}
					onChange={(event) =>
						onChange({ catchupMinutes: Number(event.target.value) || 0 })
					}
				/>
			</ForkField>
		</section>
	);
}
