import { Trans, useLingui } from "@lingui/react/macro";
import { formatDate, formatPercent } from "@superset/i18n/format";
import { AGENT_IDENTITY_LABELS } from "@superset/shared/agent-catalog";
import { SpinningIcon } from "@superset/ui/atoms/SpinningIcon";
import { Popover, PopoverContent, PopoverTrigger } from "@superset/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@superset/ui/tooltip";
import { cn } from "@superset/ui/utils";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, CircleHelp, Loader2, Zap } from "lucide-react";
import { useState } from "react";
import { useForkAccountResetControls } from "renderer/components/ForkAccountResets";
import { ForkUsageSummary } from "renderer/components/ForkUsageSummary";
import { UsageWindowRow } from "renderer/components/ForkUsageSummary/components/UsageWindowRow";
import { useForkMenuDialog } from "renderer/hooks/useForkMenuDialog";
import { useAccountUsage } from "../../hooks/useAccountUsage";
import { UsageProgressRing } from "./components/UsageProgressRing/UsageProgressRing";

interface AccountUsageProps {
	workspaceId: string;
	terminalId: string;
}

export function AccountUsage({ workspaceId, terminalId }: AccountUsageProps) {
	const { t } = useLingui();
	const [openSession, setOpenSession] = useState<string | null>(null);
	const { account, binding, hostUrl, state, status, tightest } =
		useAccountUsage(workspaceId, terminalId);
	const sessionKey = `${hostUrl}:${terminalId}:${binding?.startedAt}:${binding?.agentSessionId}`;
	const open = openSession === sessionKey;
	const setOpen = (value: boolean) => setOpenSession(value ? sessionKey : null);
	const login = account && "credentialKind" in account ? account : undefined;
	const resetMenu = useForkMenuDialog();
	const resets = useForkAccountResetControls({
		hostUrl,
		account: login,
		active: open,
	});
	if (!binding) return null;
	const percent = tightest ? formatPercent(tightest.usedPercent / 100) : "";
	const usedLabel = t({ message: `${percent} used` });
	const summary =
		state === "stale" && tightest
			? `${status} · ${usedLabel}`
			: (status ?? usedLabel);
	const title = t({ message: "Account usage" });
	const Icon =
		state === "loading" ? Loader2 : state === "api" ? Zap : CircleHelp;
	const hasReading = (state === "ready" || state === "stale") && !!tightest;
	const severity = hasReading && tightest ? tightest.usedPercent : 0;
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<Tooltip open={open ? false : undefined}>
				<TooltipTrigger asChild>
					<PopoverTrigger asChild>
						<button
							type="button"
							data-testid="pane-account-usage"
							aria-label={`${title}: ${summary}`}
							className={cn(
								"flex size-7 shrink-0 items-center justify-center rounded transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
								open && "bg-secondary",
								severity >= 90
									? "text-red-500 hover:text-red-500"
									: severity >= 70
										? "text-amber-500 hover:text-amber-500"
										: "text-muted-foreground/60 hover:text-muted-foreground",
							)}
						>
							{hasReading && tightest ? (
								<UsageProgressRing
									usedPercent={tightest.usedPercent}
									lastKnown={state === "stale"}
								/>
							) : state === "stale" || state === "unavailable" ? (
								<UsageProgressRing unavailable />
							) : (
								<SpinningIcon
									icon={Icon}
									aria-hidden
									className={cn(
										"size-4",
										state === "loading" && "animate-spin",
									)}
								/>
							)}
						</button>
					</PopoverTrigger>
				</TooltipTrigger>
				<TooltipContent side="bottom">
					<p>{title}</p>
					<p>
						{tightest && !status ? `${tightest.label} · ${summary}` : summary}
					</p>
				</TooltipContent>
			</Tooltip>
			{open && (
				<PopoverContent
					side="bottom"
					align="end"
					className="w-80 max-w-[calc(100vw-24px)]"
					aria-label={title}
					onCloseAutoFocus={resetMenu.onCloseAutoFocus}
				>
					<h2 className="text-sm font-medium">{title}</h2>
					<p className="mt-2 truncate text-xs">
						{account?.email ?? AGENT_IDENTITY_LABELS[binding.agentId]}
					</p>
					{account?.plan && (
						<p className="text-[11px] text-muted-foreground">{account.plan}</p>
					)}
					{status && (
						<p className="mt-3 text-xs text-muted-foreground">{status}</p>
					)}
					{account && !login && (
						<div className="mt-3 space-y-2 text-xs">
							{account.windows.map((window) => (
								<UsageWindowRow key={window.id} window={window} />
							))}
						</div>
					)}
					{login && (
						<div className="mt-3">
							<ForkUsageSummary account={login} />
							{resets.renderControls({
								afterClose: (action) => {
									resetMenu.afterClose(action);
									setOpen(false);
								},
							})}
						</div>
					)}
					{login?.credentialKind === "subscription" && (
						<p className="mt-4 border-t pt-3 text-[11px] text-muted-foreground">
							<Trans>Shared across sessions using this login.</Trans>
						</p>
					)}
					<div className="mt-3 flex items-center justify-between gap-3">
						<span className="text-[10px] text-muted-foreground">
							{login &&
								(() => {
									const date = formatDate(new Date(login.fetchedAt), {
										hour: "numeric",
										minute: "2-digit",
									});
									return t({ message: `Updated ${date}` });
								})()}
						</span>
						<Link
							to="/settings/local-agent-accounts"
							search={{
								workspaceId,
								accountKey: account?.accountKey,
								agent: binding.agentId,
							}}
							onClick={() => setOpen(false)}
							className="inline-flex items-center gap-1 text-xs hover:underline"
						>
							<Trans>View usage</Trans>
							<ArrowUpRight className="size-3" />
						</Link>
					</div>
				</PopoverContent>
			)}
			{resets.confirmationDialog}
		</Popover>
	);
}
