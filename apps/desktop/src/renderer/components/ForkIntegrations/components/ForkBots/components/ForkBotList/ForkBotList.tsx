import { Trans } from "@lingui/react/macro";
import type { ForkBot } from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { Plus } from "lucide-react";
import { FaceAvatar } from "renderer/routes/_authenticated/_dashboard/components/FaceAvatar";
import { FORK_BOT_FACES } from "../../utils/forkBotFaces";
import { ForkBotCard } from "../ForkBotCard";

/** The bots of this computer or, when there are none, what a bot is good for. */
export function ForkBotList({
	bots,
	onOpen,
	onNew,
}: {
	bots: ForkBot[];
	onOpen: (id: string) => void;
	onNew: () => void;
}) {
	if (bots.length === 0)
		return (
			<div className="flex flex-col items-center gap-5 rounded-xl border border-dashed px-6 py-12 text-center">
				<div className="flex -space-x-2" aria-hidden>
					{FORK_BOT_FACES.slice(0, 3).map((face) => (
						<FaceAvatar
							key={face}
							seed={face}
							size={44}
							className="ring-2 ring-background"
						/>
					))}
				</div>
				<div className="max-w-lg space-y-3 text-sm leading-relaxed text-muted-foreground">
					<p>
						<Trans>
							A bot is an agent that you keep: it has a name, a role and a
							memory, and it always works in the same place.
						</Trans>
					</p>
					<p>
						<Trans>
							Write to it, or let it wake up for Jira issues, Sentry errors,
							pull requests, failed checks and fixed times. It gives the code
							changes to other agents, and asks you when it needs a decision.
						</Trans>
					</p>
				</div>
				<Button type="button" onClick={onNew}>
					<Plus className="size-4" aria-hidden />
					<Trans>Create your first bot</Trans>
				</Button>
			</div>
		);
	return (
		<div className="space-y-4">
			<div className="grid gap-3 @min-[760px]/bots:grid-cols-2">
				{bots.map((bot) => (
					<ForkBotCard key={bot.id} bot={bot} onOpen={() => onOpen(bot.id)} />
				))}
			</div>
			<p className="text-xs text-muted-foreground">
				<Trans>
					Bots work while Paradev is open on this computer and the computer is
					awake.
				</Trans>
			</p>
		</div>
	);
}
