import { Trans } from "@lingui/react/macro";
import { Switch } from "@superset/ui/switch";
import { useId, useMemo } from "react";
import { useOptimisticSelections } from "renderer/routes/_authenticated/components/AgentComposer/hooks/useOptimisticSelections";

const KEY = "ultracode";

export function ForkUltracodeToggle({
	label,
	on,
	onChange,
}: {
	/** The option's name, as the agent reports it. */
	label: string;
	on: boolean;
	/** Left out while the agent cannot take a change. */
	onChange?: (on: boolean) => void;
}) {
	const id = useId();
	const settled = useMemo(() => ({ [KEY]: on ? "on" : "off" }), [on]);
	const { shown, select } = useOptimisticSelections(settled);
	return (
		<div className="flex items-start gap-3 rounded-[0.625rem] px-2 py-1.5">
			<label className="min-w-0 flex-1 cursor-pointer" htmlFor={id}>
				<span className="block text-[13px]">{label}</span>
				<span
					className="block text-[12px] text-muted-foreground leading-snug"
					id={`${id}-note`}
				>
					<Trans>
						Several agents work on each task and check the result. Uses many
						more tokens.
					</Trans>
				</span>
			</label>
			<Switch
				aria-describedby={`${id}-note`}
				checked={shown(KEY) === "on"}
				className="mt-0.5"
				disabled={!onChange}
				id={id}
				onCheckedChange={(next) =>
					select(KEY, next ? "on" : "off", () => onChange?.(next))
				}
			/>
		</div>
	);
}
