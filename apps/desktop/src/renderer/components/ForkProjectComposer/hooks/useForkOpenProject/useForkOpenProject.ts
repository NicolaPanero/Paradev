import { useLingui } from "@lingui/react/macro";
import { errorMessage } from "@superset/i18n/errors";
import { toast } from "@superset/ui/sonner";
import { electronTrpc } from "renderer/lib/electron-trpc";
import { useForkProjectComposer } from "renderer/stores/fork-project-composer";

export function useForkOpenProject() {
	const { t } = useLingui();
	const open = useForkProjectComposer((state) => state.open);
	const pick = electronTrpc.window.selectDirectory.useMutation();
	return async () => {
		try {
			const { paths, canceled } = await pick.mutateAsync({
				multiple: true,
				title: t({ message: "Browse folders" }),
			});
			if (canceled) return;
			if (paths.length === 1) return paths[0];
			if (paths.length > 1) open({ kind: "create", paths });
		} catch (error) {
			toast.error(errorMessage(error));
		}
	};
}
