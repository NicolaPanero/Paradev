import { Trans } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import {
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@superset/ui/dialog";
import { Spinner } from "@superset/ui/spinner";

export function ForkDirectSwitchProgress({
	summary,
	onCancel,
}: {
	summary: string;
	onCancel: () => void;
}) {
	return (
		<>
			<DialogHeader>
				<DialogTitle className="flex items-center gap-2">
					<Spinner className="shrink-0 text-muted-foreground" />
					<span className="min-w-0 truncate">
						<Trans>Switching to {summary}</Trans>
					</span>
				</DialogTitle>
				<DialogDescription>
					<Trans>
						The new agent resumes the whole conversation, tools included.
					</Trans>
				</DialogDescription>
			</DialogHeader>
			<DialogFooter>
				<Button variant="ghost" onClick={onCancel}>
					<Trans>Cancel</Trans>
				</Button>
			</DialogFooter>
		</>
	);
}
