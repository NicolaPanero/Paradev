import { Trans, useLingui } from "@lingui/react/macro";
import {
	FORK_BOT_LIMITS,
	FORK_BOT_PROFILES,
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
			const settings = {
				...forkBotSettings(draft, {
					language,
					projects: required(projects.data).map((project) => project.id),
				}),
				...(draft.profile === "full"
					? { confirmFullAccess: true as const }
					: {}),
			};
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
					sandboxed={draft.profile !== "full"}
					value={{ ...draft.agent, surface: "chat" }}
					onChange={({ surface: _surface, ...agent }) => change({ agent })}
				/>
			</section>
			<fieldset className="space-y-2">
				<legend className="text-sm font-medium">
					<Trans>Permissions</Trans>
				</legend>
				<div className="grid gap-2 sm:grid-cols-2">
					{FORK_BOT_PROFILES.map((profile) => (
						<label
							key={profile}
							className="flex items-center gap-2 cursor-pointer rounded-lg border p-3 text-sm has-checked:border-primary has-checked:bg-primary/5"
						>
							<input
								type="radio"
								name={`${id}-profile`}
								checked={draft.profile === profile}
								onChange={() => change({ profile })}
							/>
							{profile === "developer" ? (
								<Trans>Developer</Trans>
							) : profile === "autonomous" ? (
								<Trans>Autonomous</Trans>
							) : profile === "observer" ? (
								<Trans>Read only</Trans>
							) : (
								<Trans>Full access</Trans>
							)}
						</label>
					))}
				</div>
				{draft.profile === "full" ? (
					<label className="flex items-start gap-2 text-sm text-destructive">
						<input type="checkbox" required className="mt-1" />
						<Trans>
							I allow unrestricted access to this computer without approval.
						</Trans>
					</label>
				) : (
					<>
						<p className="text-xs leading-relaxed text-muted-foreground">
							<Trans>
								Requires macOS. Works with Claude, Codex, Cursor and Grok, with
								the accounts of your normal chats. Only the agents that the bot
								starts can edit code, in separate workspaces. They cannot run
								Git, builds or tests.
							</Trans>
						</p>
						{draft.profile === "developer" && (
							<p className="text-xs">
								<Trans>Approve each workspace before work starts.</Trans>
							</p>
						)}
						{draft.profile === "autonomous" && (
							<p className="text-xs">
								<Trans>Workspaces start automatically.</Trans>
							</p>
						)}
					</>
				)}
			</fieldset>
			<ForkBotProjects
				projects={projects.data ?? []}
				value={draft.projectIds}
				readOnly={draft.readOnlyProjects ?? []}
				onReadOnly={
					draft.profile === "observer" || draft.profile === "full"
						? undefined
						: (readOnlyProjects) => change({ readOnlyProjects })
				}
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
						<Trans>Agent for delegated work, limits</Trans>
					</span>
				</summary>
				<div className="space-y-5 border-t border-border/60 p-4">
					<div className="flex flex-wrap gap-5">
						<label htmlFor={`${id}-workspaces`} className="space-y-2 text-sm">
							<Trans>Workspaces per day</Trans>
							<Input
								id={`${id}-workspaces`}
								type="number"
								className="w-28"
								required
								min={1}
								max={100}
								value={draft.maxDelegations || ""}
								onChange={(event) =>
									change({ maxDelegations: Number(event.target.value) })
								}
							/>
						</label>
						{draft.profile !== "full" && (
							<label htmlFor={`${id}-requests`} className="space-y-2 text-sm">
								<Trans>Model requests per day</Trans>
								<Input
									id={`${id}-requests`}
									type="number"
									min={1}
									max={10000}
									required
									className="w-28"
									value={draft.maxRequests || ""}
									onChange={(event) =>
										change({ maxRequests: Number(event.target.value) })
									}
								/>
							</label>
						)}
						<label htmlFor={`${id}-minutes`} className="space-y-2 text-sm">
							<Trans>Minutes per task</Trans>
							<Input
								id={`${id}-minutes`}
								type="number"
								className="w-28"
								required
								min={1}
								max={1440}
								value={draft.maxMinutes || ""}
								onChange={(event) =>
									change({ maxMinutes: Number(event.target.value) })
								}
							/>
						</label>
					</div>
					<ForkFlowAgentRow
						title={<Trans>Agent for delegated work</Trans>}
						same={<Trans>The same as the bot</Trans>}
						value={draft.worker}
						proposal={{ agent: preferred }}
						sandboxed={draft.profile !== "full"}
						onChange={(worker) => change({ worker })}
					/>
					<ForkField
						id={`${id}-work`}
						label={<Trans>Maximum agents at the same time</Trans>}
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
						label={<Trans>Maximum wake-ups per day</Trans>}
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
