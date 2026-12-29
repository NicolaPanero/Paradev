import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import { Textarea } from "@superset/ui/textarea";
import { useId } from "react";
import { ForkField } from "../../../../../ForkFlows/components/ForkFlowEditor/components/ForkField";
import { FORK_BOT_ROLES } from "../../constants";

/** What the bot does, in the words of the user, with some texts to start from. */
export function ForkBotRole({
	value,
	onChange,
}: {
	value: string;
	onChange: (role: string) => void;
}) {
	const { t, i18n } = useLingui();
	const id = useId();
	const isOwn =
		value.trim() !== "" && !FORK_BOT_ROLES.some(({ role }) => role === value);
	return (
		<ForkField
			id={id}
			label={<Trans>What does it do?</Trans>}
			hint={
				<Trans>
					Say what it looks after, what it can do by itself and when it must ask
					you. Paradev adds how to ask you, how to give work to other agents and
					how to remember.
				</Trans>
			}
		>
			{!isOwn && (
				<div className="flex flex-wrap items-center gap-2 pb-1">
					<span className="text-xs text-muted-foreground">
						<Trans>Start from an example:</Trans>
					</span>
					{FORK_BOT_ROLES.map(({ id: example, label, role }) => (
						<Button
							key={example}
							type="button"
							size="xs"
							variant={role === value ? "secondary" : "outline"}
							aria-pressed={role === value}
							onClick={() => onChange(role)}
						>
							{i18n._(label)}
						</Button>
					))}
				</div>
			)}
			<Textarea
				id={id}
				required
				maxLength={20_000}
				className="max-h-[28rem] min-h-40 resize-y"
				placeholder={t({
					message:
						"Read each new issue of the project, sort it, and ask me about those that are not clear.",
				})}
				value={value}
				onChange={(event) => onChange(event.target.value)}
			/>
		</ForkField>
	);
}
