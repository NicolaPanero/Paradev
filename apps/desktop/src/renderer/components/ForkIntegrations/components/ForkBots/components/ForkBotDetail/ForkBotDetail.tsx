import { Trans } from "@lingui/react/macro";
import { ChatMarkdown } from "@superset/chat-ui/ChatMarkdown";
import { plainText } from "@superset/chats-core";
import { formatCompactNumber, formatNumber } from "@superset/i18n/format";
import type { ForkBotDetail as Bot } from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { Link, useNavigate } from "@tanstack/react-router";
import { MessageSquare, Plus } from "lucide-react";
import { useState } from "react";
import { FaceAvatar } from "renderer/routes/_authenticated/_dashboard/components/FaceAvatar";
import { ForkConfirmButton } from "../../../ForkFlows/components/ForkConfirmButton";
import { ForkRelativeTime } from "../../../ForkRelativeTime";
import { useForkBotAction } from "../../hooks/useForkBotAction";
import { ForkBotStatus } from "../ForkBotStatus";
import { ForkBotAutomations } from "./components/ForkBotAutomations";
import { ForkBotComposer } from "./components/ForkBotComposer";
import { ForkBotEvents } from "./components/ForkBotEvents";
import { ForkBotMemory } from "./components/ForkBotMemory";
import { ForkBotNotice } from "./components/ForkBotNotice";
import { ForkBotQuestion } from "./components/ForkBotQuestion";
import { ForkBotSection } from "./components/ForkBotSection";
import { ForkBotWorkList } from "./components/ForkBotWorkList";

/** One bot: what it asks, what it does, what wakes it up and what it knows. */
export function ForkBotDetail({
	bot,
	onEdit,
	onDeleted,
}: {
	bot: Bot;
	onEdit: () => void;
	onDeleted: () => void;
}) {
	const { id, name, context, paused } = bot;
	const navigate = useNavigate();
	const [resuming, setResuming] = useState(false);
	const openChat = useForkBotAction(
		(api) => api.botOpenChat.mutate({ id }),
		({ workspaceId, terminalId }) =>
			void navigate({
				to: "/workspace/$workspaceId",
				params: { workspaceId },
				search: { terminalId, focusRequestId: crypto.randomUUID() },
			}),
	);
	const pause = useForkBotAction(
		(api, input: { paused: boolean; backlog?: "run" | "skip" }) =>
			api.botPause.mutate({ id, ...input }),
		() => setResuming(false),
	);
	const stop = useForkBotAction((api) => api.botStop.mutate({ id }));
	const decide = useForkBotAction(
		(api, choice: { requestId: string; approve: boolean }) =>
			api.botDecision.mutate({ id, ...choice }),
	);
	const newChat = useForkBotAction((api) => api.botNewChat.mutate({ id }));
	const remove = useForkBotAction(
		(api) => api.botDelete.mutate({ id }),
		onDeleted,
	);
	const error =
		decide.error ??
		stop.error ??
		openChat.error ??
		pause.error ??
		newChat.error ??
		remove.error ??
		null;
	const used = context && formatCompactNumber(context.used);
	const size = context && formatCompactNumber(context.size);
	return (
		<div className="space-y-8">
			<header className="flex flex-wrap items-start gap-4">
				<FaceAvatar seed={bot.face} size={52} />
				<div className="min-w-48 flex-1 space-y-1">
					<h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
						{name}
					</h1>
					<ForkBotStatus bot={bot} />
					{bot.profile && bot.profile !== "full" && (
						<p className="text-xs text-muted-foreground">
							<Trans>Model requests per day</Trans> ·{" "}
							{formatNumber(bot.requestsToday ?? 0)} /{" "}
							{formatNumber(bot.maxRequests ?? 200)}
						</p>
					)}
					{bot.profile === "full" && (
						<span className="text-xs font-medium text-destructive">
							<Trans>Full access</Trans>
						</span>
					)}
					{bot.workingOn ? (
						<p className="text-sm [overflow-wrap:anywhere]">{bot.workingOn}</p>
					) : (
						<p className="line-clamp-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">
							{plainText(bot.role)}
						</p>
					)}
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Button
						type="button"
						size="sm"
						variant="outline"
						disabled={bot.stopped || openChat.isPending}
						onClick={() => openChat.mutate()}
					>
						<MessageSquare className="size-3.5" aria-hidden />
						<Trans>Open chat</Trans>
					</Button>
					<Button
						type="button"
						size="sm"
						variant="outline"
						disabled={pause.isPending}
						onClick={() =>
							paused && bot.queued > 0
								? setResuming(!resuming)
								: pause.mutate({ paused: !paused })
						}
					>
						{paused ? <Trans>Resume</Trans> : <Trans>Pause</Trans>}
					</Button>
					{!bot.stopped && (
						<Button
							type="button"
							size="sm"
							variant="outline"
							disabled={stop.isPending}
							onClick={() => stop.mutate()}
						>
							<Trans>Stop</Trans>
						</Button>
					)}
					<Button type="button" size="sm" variant="ghost" onClick={onEdit}>
						<Trans>Edit</Trans>
					</Button>
					<ForkConfirmButton
						size="sm"
						variant="ghost"
						disabled={remove.isPending}
						question={
							<Trans>
								Delete {name}? Its folder goes to the archive with its memory.
							</Trans>
						}
						confirm={<Trans>Delete</Trans>}
						onConfirm={() => remove.mutate()}
					>
						<Trans>Delete</Trans>
					</ForkConfirmButton>
				</div>
			</header>
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{error.message}
				</p>
			)}
			{resuming && paused ? (
				<div className="space-y-2 rounded-xl border border-border/70 p-4">
					<p className="text-sm">
						<Trans>
							What should happen to the events that arrived during the pause?
						</Trans>
					</p>
					<div className="flex flex-wrap gap-2">
						<Button
							type="button"
							size="sm"
							disabled={pause.isPending}
							onClick={() => pause.mutate({ paused: false, backlog: "run" })}
						>
							<Trans>Give them to {name}</Trans>
						</Button>
						<Button
							type="button"
							size="sm"
							variant="outline"
							disabled={pause.isPending}
							onClick={() => pause.mutate({ paused: false, backlog: "skip" })}
						>
							<Trans>Skip them and start from now</Trans>
						</Button>
					</div>
				</div>
			) : (
				<ForkBotNotice bot={bot} />
			)}
			{bot.approvals?.map((request) => (
				<section key={request.id} className="space-y-3 rounded-xl border p-4">
					<h3 className="text-sm font-semibold">
						<Trans>Approve workspace</Trans>
					</h3>
					<p className="break-words text-sm">{request.title}</p>
					<p className="text-xs text-muted-foreground">
						<Trans>Project</Trans> · {request.projectName ?? request.projectId}
					</p>
					<pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-3 text-sm">
						{request.prompt}
					</pre>
					<div className="flex gap-2">
						<Button
							size="sm"
							disabled={paused || decide.isPending}
							onClick={() =>
								decide.mutate({ requestId: request.id, approve: true })
							}
						>
							<Trans>Approve</Trans>
						</Button>
						<Button
							size="sm"
							variant="outline"
							disabled={decide.isPending}
							onClick={() =>
								decide.mutate({ requestId: request.id, approve: false })
							}
						>
							<Trans>Decline</Trans>
						</Button>
					</div>
				</section>
			))}
			{!!bot.decisions?.length && (
				<details className="rounded-xl border p-4 text-sm">
					<summary className="cursor-pointer font-medium">
						<Trans>History</Trans> · <Trans>Permissions</Trans>
					</summary>
					<ul className="mt-2 divide-y">
						{bot.decisions.map((item) => (
							<li key={item.id} className="flex flex-wrap gap-3 py-2">
								<span className="flex-1 break-words">{item.title}</span>
								<span>
									{item.state === "approved" ? (
										<Trans>Approved</Trans>
									) : item.state === "denied" ? (
										<Trans>Denied</Trans>
									) : (
										<Trans>Cancelled</Trans>
									)}
								</span>
								<ForkRelativeTime
									value={new Date(item.updatedAt).toISOString()}
								/>
							</li>
						))}
					</ul>
				</details>
			)}
			{bot.questions.map((question) => (
				<ForkBotQuestion key={question.id} question={question} />
			))}
			{!bot.stopped && <ForkBotComposer id={id} name={name} />}
			{bot.lastReply && (
				<ForkBotSection
					title={<Trans>Last message</Trans>}
					action={
						bot.lastActiveAt && (
							<span className="text-xs text-muted-foreground">
								<ForkRelativeTime
									value={new Date(bot.lastActiveAt).toISOString()}
								/>
							</span>
						)
					}
				>
					<div className="max-h-96 overflow-auto rounded-xl border border-border/70 bg-card px-4 py-3 text-sm">
						<ChatMarkdown complete>{bot.lastReply}</ChatMarkdown>
					</div>
				</ForkBotSection>
			)}
			{bot.work.length + bot.pastWork.length > 0 && (
				<ForkBotSection title={<Trans>Delegated work</Trans>}>
					{bot.work.length > 0 && <ForkBotWorkList work={bot.work} />}
					{bot.pastWork.length > 0 && (
						<details open={bot.work.length === 0 || undefined}>
							<summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
								<Trans>Earlier work</Trans>
							</summary>
							<div className="pt-3">
								<ForkBotWorkList work={bot.pastWork} />
							</div>
						</details>
					)}
				</ForkBotSection>
			)}
			<ForkBotSection
				title={<Trans>What wakes it up</Trans>}
				action={
					<Button asChild size="xs" variant="outline">
						<Link to="/flows" search={{ edit: "new", bot: id }}>
							<Plus className="size-3.5" aria-hidden />
							<Trans>Add an automation</Trans>
						</Link>
					</Button>
				}
			>
				<ForkBotAutomations automations={bot.automations} />
			</ForkBotSection>
			{bot.events.length > 0 && (
				<ForkBotSection title={<Trans>Activity</Trans>}>
					<ForkBotEvents events={bot.events} />
				</ForkBotSection>
			)}
			<ForkBotSection
				title={<Trans context="What a bot remembers">Memory</Trans>}
			>
				<ForkBotMemory key={id} id={id} />
				<div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
					<p className="min-w-48 flex-1 leading-relaxed">
						{bot.freshChat && !bot.terminalId ? (
							<Trans>The next event starts a new chat, without a note.</Trans>
						) : bot.freshChat ? (
							<Trans>The next event starts a new chat, with a note.</Trans>
						) : context ? (
							<Trans>
								Its chat holds {used} of {size} tokens. When it gets long, the
								bot goes on in a new chat with a note.
							</Trans>
						) : (
							<Trans>
								When its chat gets long, the bot goes on in a new chat with a
								note.
							</Trans>
						)}
					</p>
					{!bot.freshChat && bot.terminalId && (
						<Button
							type="button"
							size="xs"
							variant="ghost"
							disabled={newChat.isPending}
							onClick={() => newChat.mutate()}
						>
							<Trans>Start a new chat</Trans>
						</Button>
					)}
				</div>
			</ForkBotSection>
		</div>
	);
}
