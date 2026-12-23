import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import {
	FORK_SENTRY_KINDS,
	FORK_SENTRY_LEVELS,
	type ForkSentryFilters,
	type ForkSentryKind,
} from "@superset/shared/fork-integrations";
import { Checkbox } from "@superset/ui/checkbox";
import { Input } from "@superset/ui/input";
import { Label } from "@superset/ui/label";
import { useId, useState } from "react";

const KINDS: Record<ForkSentryKind, MessageDescriptor> = {
	new: msg({ message: "New", context: "errors seen for the first time" }),
	regressed: msg({ message: "Back after a fix" }),
	escalating: msg({ message: "Growing fast" }),
};
const MAX_EVENTS = 1_000_000;

export function ForkSentryFilterFields({
	value,
	onChange,
}: {
	value: ForkSentryFilters;
	onChange: (value: ForkSentryFilters) => void;
}) {
	const { i18n } = useLingui();
	const id = useId();
	const [typed, setTyped] = useState<string | null>(null);
	const toggle = <T,>(chosen: T[], entry: T) =>
		chosen.includes(entry)
			? chosen.filter((other) => other !== entry)
			: [...chosen, entry];
	return (
		<div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto]">
			<fieldset className="min-w-0 space-y-2">
				<legend className="text-sm leading-none font-medium">
					<Trans>Which errors</Trans>
				</legend>
				{FORK_SENTRY_KINDS.map((kind) => (
					<Label
						key={kind}
						htmlFor={`${id}-${kind}`}
						className="cursor-pointer font-normal"
					>
						<Checkbox
							id={`${id}-${kind}`}
							checked={value.kinds.includes(kind)}
							onCheckedChange={() =>
								onChange({ ...value, kinds: toggle(value.kinds, kind) })
							}
						/>
						{i18n._(KINDS[kind])}
					</Label>
				))}
				{value.kinds.length === 0 && (
					<p className="text-xs text-muted-foreground">
						<Trans>Every unresolved error, also old ones.</Trans>
					</p>
				)}
			</fieldset>
			<fieldset className="min-w-0 space-y-2">
				<legend className="text-sm leading-none font-medium">
					<Trans>Levels</Trans>
				</legend>
				{FORK_SENTRY_LEVELS.map((level) => (
					<Label
						key={level}
						htmlFor={`${id}-${level}`}
						className="cursor-pointer font-normal capitalize"
					>
						<Checkbox
							id={`${id}-${level}`}
							checked={value.levels.includes(level)}
							onCheckedChange={() =>
								onChange({ ...value, levels: toggle(value.levels, level) })
							}
						/>
						{level}
					</Label>
				))}
				{value.levels.length === 0 && (
					<p className="text-xs text-muted-foreground">
						<Trans>Every level.</Trans>
					</p>
				)}
			</fieldset>
			<div className="space-y-2">
				<Label htmlFor={`${id}-events`}>
					<Trans>Minimum events</Trans>
				</Label>
				<Input
					id={`${id}-events`}
					type="number"
					min={1}
					max={MAX_EVENTS}
					step={1}
					className="w-28"
					value={typed ?? value.minEvents}
					onChange={(e) => {
						setTyped(e.target.value);
						const minEvents = Number(e.target.value);
						if (
							Number.isInteger(minEvents) &&
							minEvents >= 1 &&
							minEvents <= MAX_EVENTS
						)
							onChange({ ...value, minEvents });
					}}
					onBlur={() => setTyped(null)}
				/>
			</div>
		</div>
	);
}
