import { createFileRoute } from "@tanstack/react-router";
import { ForkFlows } from "renderer/components/ForkIntegrations/components/ForkFlows";
import { forkFlowsSearch } from "renderer/components/ForkIntegrations/components/ForkFlows/utils/forkFlowsSearch";

export const Route = createFileRoute("/_authenticated/_dashboard/flows/")({
	component: ForkFlowsPage,
	validateSearch: forkFlowsSearch,
});

function ForkFlowsPage() {
	return <ForkFlows search={Route.useSearch()} />;
}
