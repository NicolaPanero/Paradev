import { Trans, useLingui } from "@lingui/react/macro";
import type { ForkBot } from "@superset/shared/fork-integrations";
import { useId } from "react";
import { FaceAvatar } from "renderer/routes/_authenticated/_dashboard/components/FaceAvatar";
import { FORK_SELECT } from "../../constants";
import { ForkChoiceCard } from "../ForkChoiceCard";

/** Who gets the events: a new agent for each one, or a bot that is already there. */
export function ForkFlowHandler({
	bots,
	value,
	onChange,
}: {
	bots: ForkBot[];
	/** The chosen bot, "" until the user chooses one, null for a new agent. */
	value: string | null;
	onChange: (botId: string | null) => void;
}) {
	const { t } = useLingui();
	const id = useId();
	const chosen = bots.find((bot) => bot.id === value);
	return (
		<fieldset className="min-w-0 space-y-3">
			<legend className="mb-3 text-sm font-semibold">
				<Trans>Who takes care of it?</Trans>
			</legend>
			<div className="grid gap-3 @min-[640px]/flows:grid-cols-2">
				<ForkChoiceCard
					group={id}
					checked={value === null}
					onChoose={() => onChange(null)}
					label={<Trans>A new agent each time</Trans>}
				>
					<Trans>Each event gets an agent that knows only that event.</Trans>
				</ForkChoiceCard>
				<ForkChoiceCard
					group={id}
					checked={value !== null}
					onChoose={() =>
						onChange(bots.length === 1 ? (bots[0]?.id ?? "") : "")
					}
					label={<Trans>One of your bots</Trans>}
				>
					<Trans>
						The bot wakes up and handles it in its chat, with what it already
						knows.
					</Trans>
				</ForkChoiceCard>
			</div>
			{value !== null && (
				<div className="flex items-center gap-3">
					{chosen && <FaceAvatar seed={chosen.face} size={36} />}
					<select
						className={FORK_SELECT}
						aria-label={t({ message: "Bot" })}
						required
						value={chosen?.id ?? ""}
						onChange={(event) => onChange(event.target.value)}
					>
						<option value="">{t({ message: "Choose a bot" })}</option>
						{bots.map((bot) => (
							<option key={bot.id} value={bot.id}>
								{bot.name}
							</option>
						))}
					</select>
				</div>
			)}
		</fieldset>
	);
}
