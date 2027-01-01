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
	return showProFeatures ? (requested ?? chosen) : WHERE_FILTER_THIS_DEVICE;
}
