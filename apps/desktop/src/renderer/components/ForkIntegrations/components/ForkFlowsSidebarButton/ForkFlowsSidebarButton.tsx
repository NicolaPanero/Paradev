import { useLingui } from "@lingui/react/macro";
import { useMatchRoute, useNavigate } from "@tanstack/react-router";
import { Workflow } from "lucide-react";
import { useForkFlowRuns } from "../../hooks/useForkFlowRuns";
import { forkFlowNeedsUser } from "../ForkFlows/utils/forkFlowAlert";
import { ForkSidebarPageButton } from "../ForkSidebarPageButton";

/** Opens the flows, with how many of them need the user. */
export function ForkFlowsSidebarButton({
	variant,
}: {
	variant: "icon" | "row";
}) {
	const { t } = useLingui();
	const navigate = useNavigate();
	const open = !!useMatchRoute()({ to: "/flows", fuzzy: true });
	const { data, supported } = useForkFlowRuns({ every: 30_000 });
	if (!supported) return null;
	return (
		<ForkSidebarPageButton
			variant={variant}
			icon={Workflow}
			label={t({ message: "Flows" })}
			open={open}
			waiting={data?.filter(forkFlowNeedsUser).length ?? 0}
			onClick={() => void navigate({ to: "/flows" })}
		/>
	);
}
