import { useLingui } from "@lingui/react/macro";
import { useNavigate } from "@tanstack/react-router";
import { Sun } from "lucide-react";
import { useMatchRoute } from "renderer/hooks/useMatchRoute";
import { useForkCliOptionsStore } from "renderer/stores/fork-cli-options";
import { ForkBotsSidebarButton } from "../ForkBotsSidebarButton";
import { ForkFlowsSidebarButton } from "../ForkFlowsSidebarButton";
import {
	type ForkSidebarButtonVariant,
	ForkSidebarPageButton,
} from "../ForkSidebarPageButton";

/** The pages of the fork: Today, which the user can hide, the flows and the bots. */
export function ForkTodaySidebarButton({
	variant,
}: {
	variant: ForkSidebarButtonVariant;
}) {
	const { t } = useLingui();
	const navigate = useNavigate();
	const open = !!useMatchRoute()({ to: "/today", fuzzy: true });
	const show = useForkCliOptionsStore((s) => s.showToday);
	return (
		<>
			{show && (
				<ForkSidebarPageButton
					variant={variant}
					icon={Sun}
					label={t({ message: "Today" })}
					open={open}
					waiting={0}
					onClick={() => void navigate({ to: "/today" })}
				/>
			)}
			<ForkFlowsSidebarButton variant={variant} />
			<ForkBotsSidebarButton variant={variant} />
		</>
	);
}
