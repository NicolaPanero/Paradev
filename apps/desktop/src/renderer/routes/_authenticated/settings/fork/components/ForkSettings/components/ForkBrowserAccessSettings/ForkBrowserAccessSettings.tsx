import { Trans, useLingui } from "@lingui/react/macro";
import { formatRelativeTime } from "@superset/i18n/format";
import { Button } from "@superset/ui/button";
import { useState } from "react";
import {
	ForkBrowserAccessReviewDialog,
	useDecideBrowserAccess,
	useForkBrowserAccess,
} from "renderer/components/ForkBrowserAccess";

export function ForkBrowserAccessSettings() {
	const { t } = useLingui();
	const { host, supported, isLoading, error, pending, browsers } =
		useForkBrowserAccess();
	const decide = useDecideBrowserAccess();
	const [reviewId, setReviewId] = useState<string | null>(null);

	if (!host?.online) return null;
	const failure =
		error || decide.error
			? t({ message: "Could not update browser access. Try again." })
			: null;

	return (
		<section className="space-y-3 rounded-lg border px-5 py-4">
			<div className="space-y-1">
				<h3 className="text-sm font-medium">
					<Trans>Browser access</Trans>
				</h3>
				<p className="text-xs text-muted-foreground">
					<Trans>
						Approve or revoke the browsers that can open this host. Compare the
						code before you approve.
					</Trans>
				</p>
			</div>
			{!supported ? (
				<p className="text-xs text-muted-foreground">
					<Trans>
						This host cannot approve browsers yet. Update the host, then
						reconnect.
					</Trans>
				</p>
			) : (
				<>
					<div className="space-y-2">
						<h4 className="text-xs font-medium text-muted-foreground">
							<Trans>Pending requests</Trans>
						</h4>
						{pending.length === 0 ? (
							<p className="text-xs text-muted-foreground">
								{isLoading ? (
									<Trans>Loading…</Trans>
								) : (
									<Trans>No pending requests.</Trans>
								)}
							</p>
						) : (
							<ul className="space-y-2">
								{pending.map((item) => (
									<li
										key={item.id}
										className="flex items-center justify-between gap-4"
									>
										<div className="min-w-0 text-sm">
											<p className="truncate">
												<span className="font-mono" translate="no">
													{item.code}
												</span>{" "}
												{item.label}
											</p>
											<p className="text-xs text-muted-foreground">
												<Trans>
													Expires {formatRelativeTime(item.expiresAt)}
												</Trans>
											</p>
										</div>
										<div className="flex items-center gap-2">
											<Button
												variant="outline"
												size="sm"
												onClick={() => setReviewId(item.id)}
											>
												<Trans>Compare code</Trans>
											</Button>
											<Button
												variant="outline"
												size="sm"
												disabled={decide.isPending}
												onClick={() =>
													decide.mutate({ action: "deny", id: item.id })
												}
											>
												<Trans>Deny</Trans>
											</Button>
										</div>
									</li>
								))}
							</ul>
						)}
					</div>
					<div className="space-y-2">
						<h4 className="text-xs font-medium text-muted-foreground">
							<Trans>Authorized browsers</Trans>
						</h4>
						{browsers.length === 0 ? (
							<p className="text-xs text-muted-foreground">
								<Trans>No authorized browsers.</Trans>
							</p>
						) : (
							<ul className="space-y-2">
								{browsers.map((item) => (
									<li
										key={item.id}
										className="flex items-center justify-between gap-4"
									>
										<div className="min-w-0 text-sm">
											<p className="truncate">{item.label}</p>
											<p className="text-xs text-muted-foreground">
												<Trans>
													Last active {formatRelativeTime(item.lastActive)}
												</Trans>
											</p>
										</div>
										<Button
											variant="outline"
											size="sm"
											disabled={decide.isPending}
											onClick={() =>
												decide.mutate({ action: "revoke", id: item.id })
											}
										>
											<Trans>Revoke</Trans>
										</Button>
									</li>
								))}
							</ul>
						)}
					</div>
				</>
			)}
			{failure && (
				<p role="alert" className="text-xs text-destructive">
					{failure}
				</p>
			)}
			<ForkBrowserAccessReviewDialog
				request={pending.find((item) => item.id === reviewId) ?? null}
				onClose={() => setReviewId(null)}
			/>
		</section>
	);
}
