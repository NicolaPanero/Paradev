import type { ForkFlowRunView } from "@superset/shared/fork-integrations";
import { Link } from "@tanstack/react-router";
import { ForkProviderIcon } from "../../../../../ForkProviderIcon";

const LINK =
	"inline-flex items-center gap-1 rounded text-xs text-muted-foreground hover:text-foreground hover:underline";

/** Where the problem, its ticket and its pull request are. */
export function ForkFlowLinks({
	run,
	onOpenPullRequest,
}: {
	run: Pick<ForkFlowRunView, "sentry" | "ticket" | "pullRequest">;
	/** Opens it in the app. Returns false when only the browser can. */
	onOpenPullRequest: (url: string) => boolean;
}) {
	const { sentry, ticket, pullRequest } = run;
	return (
		<>
			{sentry && (
				<a href={sentry.url} target="_blank" rel="noreferrer" className={LINK}>
					<ForkProviderIcon provider="sentry" className="size-3" />
					{sentry.shortId}
				</a>
			)}
			{ticket && (
				<Link
					to="/tasks"
					search={{
						forkSource: "jira",
						forkConnection: ticket.connectionId,
						forkTask: ticket.key,
					}}
					className={LINK}
				>
					<ForkProviderIcon provider="jira" className="size-3" />
					{ticket.key}
				</Link>
			)}
			{pullRequest && (
				<a
					href={pullRequest.url}
					target="_blank"
					rel="noreferrer"
					className={LINK}
					onClick={(event) => {
						if (onOpenPullRequest(pullRequest.url)) event.preventDefault();
					}}
				>
					<ForkProviderIcon
						provider={pullRequest.repository.provider}
						className="size-3"
					/>
					#{pullRequest.number}
				</a>
			)}
		</>
	);
}
