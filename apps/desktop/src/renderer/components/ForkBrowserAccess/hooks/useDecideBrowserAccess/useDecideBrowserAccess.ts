import { electronTrpc } from "renderer/lib/electron-trpc";

export function useDecideBrowserAccess() {
	const utils = electronTrpc.useUtils();
	return electronTrpc.forkPrivateHost.decideBrowserAccess.useMutation({
		onSettled: () => utils.forkPrivateHost.browserAccess.invalidate(),
	});
}
