import { Trans, useLingui } from "@lingui/react/macro";
import {
	FORK_BOT_LIMITS,
	type ForkBot,
} from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { Input } from "@superset/ui/input";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useId, useState } from "react";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { required } from "../../../../utils/required";
import { ForkField } from "../../../ForkFlows/components/ForkFlowEditor/components/ForkField";
import { ForkFlowAgentRow } from "../../../ForkFlows/components/ForkFlowEditor/components/ForkFlowCustomize/components/ForkFlowAgents/components/ForkFlowAgentRow";
import { ForkJiraAutomationAgent } from "../../../ForkFlows/components/ForkJiraAutomationAgent";
import { useForkFlowAgents } from "../../../ForkFlows/hooks/useForkFlowAgents";
import { useForkFlowLanguage } from "../../../ForkFlows/hooks/useForkFlowLanguage";
import { forkFlowErrorText } from "../../../ForkFlows/utils/forkFlowErrorText";
import { useForkBotAction } from "../../hooks/useForkBotAction";
import {
	type ForkBotDraft,
	forkBotGap,
	forkBotSettings,
	forkDraftOfBot,
	forkNewBot,
} from "../../utils/forkBotDraft";
import { forkRandomBotFace } from "../../utils/forkBotFaces";
import { ForkBotFacePicker } from "./components/ForkBotFacePicker";
import { ForkBotProjects } from "./components/ForkBotProjects";
import { ForkBotRole } from "./components/ForkBotRole";
import { FORK_BOT_GAPS } from "./constants";

/** Creates or changes a bot: who it is, what it does, and with which agent. */
export function ForkBotEditor({
	bot,
	onClose,
	onSaved,
}: {
	bot?: ForkBot;
	onClose: () => void;
	onSaved: (id: string) => void;
}) {
	const { i18n } = useLingui();
	const id = useId();
	const { client, hostUrl } = useForkConnections();
	const { preferred } = useForkFlowAgents();
	const language = useForkFlowLanguage();
	const [saved, setSaved] = useState<ForkBotDraft>(() =>
		bot ? forkDraftOfBot(bot) : forkNewBot(forkRandomBotFace()),
	);
	const change = (patch: Partial<ForkBotDraft>) =>
		setSaved((current) => ({ ...current, ...patch }));
	const draft: ForkBotDraft = {
		...saved,
		agent: saved.agent.agent ? saved.agent : { agent: preferred },
	};
	const projects = useQuery({
		queryKey: ["fork-integrations", hostUrl, "automation-projects"],
		queryFn: () => required(client).project.list.query(),
		enabled: !!client,
		retry: false,
	});
	const save = useForkBotAction(
		async (api) => {
			const settings = forkBotSettings(draft, {
				language,
				projects: required(projects.data).map((project) => project.id),
			});
			if (!bot) return (await api.botCreate.mutate(settings)).id;
			await api.botUpdate.mutate({ id: bot.id, ...settings });
			return bot.id;
		},
		(target) => onSaved(target),
	);
	const gap = forkBotGap(draft);
	const error = save.error ?? projects.error;
	return (
		<form
			className="space-y-8"
			onSubmit={(event) => {
				event.preventDefault();
				if (!gap && projects.data) save.mutate();
			}}
		>
			<div className="flex items-center gap-4">
				<ForkBotFacePicker
					value={draft.face}
					onChange={(face) => change({ face })}
				/>
				<ForkField
					id={`${id}-name`}
					label={<Trans>Name</Trans>}
					className="max-w-sm flex-1"
				>
					<Input
						id={`${id}-name`}
						autoFocus={!bot}
						required
						maxLength={60}
						value={draft.name}
						onChange={(event) => change({ name: event.target.value })}
					/>
				</ForkField>
			</div>
			<ForkBotRole value={draft.role} onChange={(role) => change({ role })} />
			<section className="space-y-1.5">
				<h3 className="text-sm font-medium">
					<Trans>Agent</Trans>
				</h3>
				<ForkJiraAutomationAgent
					chatOnly
					value={{ ...draft.agent, surface: "chat" }}
					onChange={({ surface: _surface, ...agent }) => change({ agent })}
				/>
				<p className="text-xs leading-relaxed text-muted-foreground">
					<Trans>
						It works on this computer, with the tools and the accounts of this
						agent and without asking for permissions.
					</Trans>
				</p>
			</section>
			<ForkBotProjects
				projects={projects.data ?? []}
				value={draft.projectIds}
				onChange={(projectIds) => change({ projectIds })}
			/>
			<details className="group/customize rounded-xl border border-border/70">
				<summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-sm font-medium">
					<ChevronRight
						className="size-4 text-muted-foreground group-open/customize:rotate-90"
						aria-hidden
					/>
					<Trans>Customize</Trans>
					<span className="min-w-0 truncate text-xs font-normal text-muted-foreground">
						<Trans>Agent of the work it gives away, limits</Trans>
					</span>
				</summary>
				<div className="space-y-5 border-t border-border/60 p-4">
					<ForkFlowAgentRow
						title={<Trans>Agent of the work it gives away</Trans>}
						same={<Trans>The same as the bot</Trans>}
						value={draft.worker}
						proposal={{ agent: preferred }}
						onChange={(worker) => change({ worker })}
					/>
					<ForkField
						id={`${id}-work`}
						label={<Trans>Agents that work for it at the same time</Trans>}
					>
						<Input
							id={`${id}-work`}
							type="number"
							className="w-28"
							min={FORK_BOT_LIMITS.work.min}
							max={FORK_BOT_LIMITS.work.max}
							value={draft.maxWork || ""}
							onChange={(event) =>
								change({ maxWork: Number(event.target.value) })
							}
						/>
					</ForkField>
					<ForkField
						id={`${id}-wakes`}
						label={<Trans>Wake-ups per day at most</Trans>}
						hint={
							<Trans>
								Events beyond this limit wait until the next day. Your messages
								do not count.
							</Trans>
						}
					>
						<Input
							id={`${id}-wakes`}
							type="number"
							className="w-28"
							min={FORK_BOT_LIMITS.wakes.min}
							max={FORK_BOT_LIMITS.wakes.max}
							value={draft.maxWakes || ""}
							onChange={(event) =>
								change({ maxWakes: Number(event.target.value) })
							}
						/>
					</ForkField>
				</div>
			</details>
			<footer className="sticky bottom-0 -mx-1 space-y-3 border-t bg-background px-1 py-4">
				{error && (
					<p role="alert" className="text-sm text-destructive">
						{forkFlowErrorText(error.message)}
					</p>
				)}
				<div className="flex flex-wrap items-center justify-end gap-2">
					{gap && (
						<p className="mr-auto text-xs text-muted-foreground">
							{i18n._(FORK_BOT_GAPS[gap])}
						</p>
					)}
					<Button
						type="button"
						variant="ghost"
						disabled={save.isPending}
						onClick={onClose}
					>
						<Trans>Cancel</Trans>
					</Button>
					<Button
						type="submit"
						disabled={!!gap || !projects.data || save.isPending}
					>
						{bot ? <Trans>Save</Trans> : <Trans>Create the bot</Trans>}
					</Button>
				</div>
			</footer>
		</form>
	);
}
