import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { toast } from "@superset/ui/sonner";
import { useEffect, useRef, useState } from "react";
import { useForkBrowserAccess } from "../../hooks/useForkBrowserAccess";
import { ForkBrowserAccessReviewDialog } from "../ForkBrowserAccessReviewDialog";
import { selectBrowserAccessToast } from "./selectBrowserAccessToast";

const TOAST_ID = "fork-browser-access";

export function ForkBrowserAccessPrompt() {
	const { t } = useLingui();
	const { pending } = useForkBrowserAccess();
	const [reviewId, setReviewId] = useState<string | null>(null);
	const notified = useRef<Set<string>>(new Set());
	const pendingKey = pending.map((item) => item.id).join(",");
	const latest = useRef({ pending, t });
	latest.current = { pending, t };

	// biome-ignore lint/correctness/useExhaustiveDependencies: runs only when the set of pending ids changes
	useEffect(() => {
		const { pending, t } = latest.current;
		const result = selectBrowserAccessToast(
			pending.map((item) => item.id),
			notified.current,
		);
		notified.current = result.notified;
		if (result.dismiss) toast.dismiss(TOAST_ID);
		if (!result.show) return;
		toast.info(
			t({
				message: plural(pending.length, {
					one: "A browser is asking to open your private host.",
					other: "# browsers are asking to open your private host.",
				}),
			}),
			{
				id: TOAST_ID,
				duration: Number.POSITIVE_INFINITY,
				action: {
					label: t({ message: "Compare code" }),
					onClick: () => setReviewId(latest.current.pending[0]?.id ?? null),
				},
			},
		);
	}, [pendingKey]);

	return (
		<ForkBrowserAccessReviewDialog
			request={pending.find((item) => item.id === reviewId) ?? null}
			onClose={() => setReviewId(null)}
		/>
	);
}
