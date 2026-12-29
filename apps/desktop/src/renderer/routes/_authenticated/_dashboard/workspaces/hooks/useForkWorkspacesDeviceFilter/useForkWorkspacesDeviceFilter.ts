import {
	forkPrivateHostUrl,
	hasForkPrivateHost,
} from "renderer/lib/fork-private-host-route";
import { useForkProFeatures } from "renderer/stores/fork-cli-options";
import {
	useWorkspacesFilterStore,
	type V2WorkspacesWhereFilter,
	WHERE_FILTER_THIS_DEVICE,
} from "../../stores/workspacesFilterStore";

export function useForkWorkspacesDeviceFilter(
	requested?: V2WorkspacesWhereFilter,
) {
	const showProFeatures = useForkProFeatures();
	const chosen = useWorkspacesFilterStore((state) => state.whereFilter);
	const whereFilter = requested ?? chosen;
	return showProFeatures ||
		forkPrivateHostUrl(whereFilter) ||
		(whereFilter === "anywhere" && hasForkPrivateHost())
		? whereFilter
		: WHERE_FILTER_THIS_DEVICE;
}
