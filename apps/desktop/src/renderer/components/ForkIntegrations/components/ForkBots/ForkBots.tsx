import { Trans } from "@lingui/react/macro";
import { SpinningIcon } from "@superset/ui/atoms/SpinningIcon";
import { Button } from "@superset/ui/button";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Bot, Loader2, Plus } from "lucide-react";
import { useForkBots } from "../../hooks/useForkBots";
import { useForkConnections } from "../../hooks/useForkConnections";
import { ForkBotEditor } from "./components/ForkBotEditor";
import { ForkBotList } from "./components/ForkBotList";
import { ForkBotPage } from "./components/ForkBotPage";
import { useForkBotAction } from "./hooks/useForkBotAction";
import type { ForkBotsSearch } from "./utils/forkBotsSearch";

/** The page of the bots: all of them, one of them, or the form of one. */
export function ForkBots({ search }: { search: ForkBotsSearch }) {
	const navigate = useNavigate();
	const connections = useForkConnections();
	const bots = useForkBots();
	const go = (next: ForkBotsSearch) =>
		void navigate({ to: "/bots", search: next });
	const editing =
		search.edit === "new"
			? "new"
			: bots.data?.find((bot) => bot.id === search.edit);
	const inside = !!editing || !!search.bot;
	const stop = useForkBotAction((api) => api.botStopAll.mutate());
	const error = stop.error ?? connections.error ?? bots.error;
	const content = () => {
		if (connections.data && !bots.supported)
			return (
				<p className="text-sm text-muted-foreground">
					<Trans>Update the host on this computer to use bots.</Trans>
				</p>
			);
		if (editing)
			return (
				<ForkBotEditor
					key={editing === "new" ? "new" : editing.id}
					bot={editing === "new" ? undefined : editing}
					onClose={() => go(editing === "new" ? {} : { bot: editing.id })}
					onSaved={(id) => go({ bot: id })}
				/>
			);
		if (search.bot && bots.supported) {
			const id = search.bot;
			return (
				<ForkBotPage
					key={id}
					id={id}
					onEdit={() => go({ bot: id, edit: id })}
					onDeleted={() => go({})}
				/>
			);
		}
		if (bots.data)
			return (
				<ForkBotList
					bots={bots.data}
					onOpen={(id) => go({ bot: id })}
					onNew={() => go({ edit: "new" })}
				/>
			);
		return (
			!error && (
				<p className="flex items-center gap-2 text-sm text-muted-foreground">
					<SpinningIcon icon={Loader2} className="size-4 animate-spin" />
					<Trans>Loading...</Trans>
				</p>
			)
		);
	};
	return (
		<div className="@container/bots relative h-full w-full min-w-0 flex-1 overflow-y-auto">
			<div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-5 @min-[720px]/bots:px-7 @min-[720px]/bots:py-7">
				{inside ? (
					<div className="space-y-3">
						<Button
							type="button"
							size="xs"
							variant="ghost"
							className="-ml-2 text-muted-foreground"
							onClick={() => go({})}
						>
							<ArrowLeft className="size-3.5" aria-hidden />
							<Trans>Bots</Trans>
						</Button>
						{editing && (
							<h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
								{editing === "new" ? <Trans>New bot</Trans> : editing.name}
							</h1>
						)}
					</div>
				) : (
					<header className="flex flex-wrap items-center gap-3">
						<span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-primary/15 bg-primary/5 text-primary">
							<Bot className="size-5" aria-hidden />
						</span>
						<div className="min-w-0 flex-1">
							<h1 className="text-2xl font-semibold tracking-tight">
								<Trans>Bots</Trans>
							</h1>
							<p className="mt-1 text-sm text-muted-foreground">
								<Trans>
									Agents with a name and a job, that remember and wake up by
									themselves.
								</Trans>
							</p>
						</div>
						{!!bots.data?.length && (
							<>
								<Button
									size="sm"
									variant="outline"
									disabled={stop.isPending}
									onClick={() => stop.mutate()}
								>
									<Trans>Stop all bots</Trans>
								</Button>
								<Button size="sm" onClick={() => go({ edit: "new" })}>
									<Plus className="size-4" aria-hidden />
									<Trans>New bot</Trans>
								</Button>
							</>
						)}
					</header>
				)}
				{error && (
					<p role="alert" className="break-words text-sm text-destructive">
						{error.message}
					</p>
				)}
				{content()}
			</div>
		</div>
	);
}
