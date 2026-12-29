import { Trans, useLingui } from "@lingui/react/macro";
import { formatRelativeTime } from "@superset/i18n/format";
import { Button } from "@superset/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@superset/ui/dialog";
import { useDecideBrowserAccess } from "../../hooks/useDecideBrowserAccess";

export interface BrowserAccessRequest {
	id: string;
	code: string;
	label: string;
	expiresAt: number;
}

interface ForkBrowserAccessReviewDialogProps {
	request: BrowserAccessRequest | null;
	onClose: () => void;
}

export function ForkBrowserAccessReviewDialog({
	request,
	onClose,
}: ForkBrowserAccessReviewDialogProps) {
	const { t } = useLingui();
	const decide = useDecideBrowserAccess();
	const close = () => {
		decide.reset();
		onClose();
	};
	const submit = (action: "approve" | "deny") => {
		if (!request) return;
		decide.mutate({ action, id: request.id }, { onSuccess: close });
	};

	return (
		<Dialog open={!!request} onOpenChange={(open) => !open && close()}>
			<DialogContent className="max-w-md">
				<DialogHeader>
					<DialogTitle>
						<Trans>Approve this browser?</Trans>
					</DialogTitle>
					<DialogDescription>
						<Trans>
							A browser is asking to open your private development host.
						</Trans>
					</DialogDescription>
				</DialogHeader>
				{request && (
					<div className="space-y-3">
						<div className="rounded-lg border px-4 py-3 text-center">
							<p className="text-xs text-muted-foreground">
								<Trans>Code to compare</Trans>
							</p>
							<p
								className="font-mono text-3xl font-semibold tracking-[0.4em]"
								translate="no"
							>
								{request.code}
							</p>
						</div>
						<dl className="space-y-1 text-sm">
							<div className="flex justify-between gap-4">
								<dt className="text-muted-foreground">
									<Trans>Browser</Trans>
								</dt>
								<dd className="truncate">{request.label}</dd>
							</div>
							<div className="flex justify-between gap-4">
								<dt className="text-muted-foreground">
									<Trans>Request expires</Trans>
								</dt>
								<dd>{formatRelativeTime(request.expiresAt)}</dd>
							</div>
						</dl>
						<p className="text-sm">
							<Trans>
								The browser shows the same four digits. Approve only if they
								match.
							</Trans>
						</p>
						<p className="text-xs text-muted-foreground">
							<Trans>
								If the digits differ or you did not open the host in a browser,
								choose Deny.
							</Trans>
						</p>
					</div>
				)}
				{decide.error && (
					<p role="alert" className="text-xs text-destructive">
						{t({
							message:
								"Could not update this request. It may have expired. Try again.",
						})}
					</p>
				)}
				<DialogFooter>
					<Button
						variant="outline"
						disabled={decide.isPending}
						onClick={() => submit("deny")}
					>
						<Trans>Deny</Trans>
					</Button>
					<Button disabled={decide.isPending} onClick={() => submit("approve")}>
						<Trans>Approve</Trans>
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
