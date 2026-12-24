import { useForkProFeatures } from "renderer/stores/fork-cli-options";
import { forkPrivateHostUrl } from "./fork-private-host-route";

export function useForkHostId(hostId: string | null): string | null {
	return useForkProFeatures() || forkPrivateHostUrl(hostId) ? hostId : null;
}
