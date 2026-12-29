import { createFileRoute } from "@tanstack/react-router";
import { ForkBots } from "renderer/components/ForkIntegrations/components/ForkBots";
import { forkBotsSearch } from "renderer/components/ForkIntegrations/components/ForkBots/utils/forkBotsSearch";

export const Route = createFileRoute("/_authenticated/_dashboard/bots/")({
	component: ForkBotsPage,
	validateSearch: forkBotsSearch,
});

function ForkBotsPage() {
	return <ForkBots search={Route.useSearch()} />;
}
