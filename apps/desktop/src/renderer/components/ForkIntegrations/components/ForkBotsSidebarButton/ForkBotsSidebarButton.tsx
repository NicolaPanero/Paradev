import { useLingui } from "@lingui/react/macro";
import { forkBotNeedsUser } from "@superset/shared/fork-integrations";
import { useNavigate } from "@tanstack/react-router";
import { Bot } from "lucide-react";
import { useMatchRoute } from "renderer/hooks/useMatchRoute";
import { useForkBots } from "../../hooks/useForkBots";
import {
	type ForkSidebarButtonVariant,
	ForkSidebarPageButton,
} from "../ForkSidebarPageButton";

/** Opens the bots, with how many of them need the user. */
export function ForkBotsSidebarButton({
	variant,
}: {
	variant: ForkSidebarButtonVariant;
}) {
	const { t } = useLingui();
	const navigate = useNavigate();
	const open = !!useMatchRoute()({ to: "/bots", fuzzy: true });
	const { data, supported } = useForkBots({ every: 30_000 });
	if (!supported) return null;
	return (
		<ForkSidebarPageButton
			variant={variant}
			icon={Bot}
			label={t({ message: "Bots" })}
			open={open}
			waiting={data?.filter(forkBotNeedsUser).length ?? 0}
			onClick={() => void navigate({ to: "/bots" })}
		/>
	);
}
