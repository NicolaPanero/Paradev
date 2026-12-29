import { Trans } from "@lingui/react/macro";
import { plainText } from "@superset/chats-core";
import { formatNumber } from "@superset/i18n/format";
import type { ForkBot } from "@superset/shared/fork-integrations";
import { cn } from "@superset/ui/utils";
import { FaceAvatar } from "renderer/routes/_authenticated/_dashboard/components/FaceAvatar";
import { ForkBotStatus } from "../ForkBotStatus";

/** A bot in the list: who it is, what it does now and what it needs. */
export function ForkBotCard({
	bot,
	onOpen,
}: {
	bot: ForkBot;
	onOpen: () => void;
}) {
	const questions = formatNumber(bot.questions.length);
	const failed = formatNumber(bot.failed);
	const queued = formatNumber(bot.queued);
	const agents = formatNumber(bot.work.length);
	const stopped = bot.workingOn ? null : bot.pausedReason;
	return (
		<button
			type="button"
			onClick={onOpen}
			className="flex w-full min-w-0 items-start gap-3 rounded-xl border border-border/70 bg-card p-4 text-left text-card-foreground transition-colors hover:bg-accent/40"
		>
			<FaceAvatar seed={bot.face} size={40} />
			<span className="min-w-0 flex-1 space-y-1.5">
				<span className="flex flex-wrap items-center gap-x-3 gap-y-1">
					<span className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">
						{bot.name}
					</span>
					<ForkBotStatus bot={bot} />
				</span>
				<span
					className={cn(
						"line-clamp-2 text-xs leading-relaxed [overflow-wrap:anywhere]",
						stopped ? "text-warning" : "text-muted-foreground",
					)}
				>
					{stopped ?? bot.workingOn ?? plainText(bot.lastReply ?? bot.role)}
				</span>
				<span className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground empty:hidden">
					{!!bot.approvals?.length && (
						<span className="font-medium text-primary">
							<Trans>Approve workspace</Trans> ·{" "}
							{formatNumber(bot.approvals.length)}
						</span>
					)}
					{bot.questions.length > 0 && (
						<span className="font-medium text-primary">
							<Trans>Questions for you: {questions}</Trans>
						</span>
					)}
					{bot.failed > 0 && (
						<span className="font-medium text-destructive">
							<Trans>Failed events: {failed}</Trans>
						</span>
					)}
					{bot.queued > 0 && (
						<span>
							<Trans>Waiting events: {queued}</Trans>
						</span>
					)}
					{bot.work.length > 0 && (
						<span>
							<Trans>Agents at work: {agents}</Trans>
						</span>
					)}
				</span>
			</span>
		</button>
	);
}
