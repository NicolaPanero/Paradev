import { useLingui } from "@lingui/react/macro";
import { errorMessage } from "@superset/i18n/errors";
import { toast } from "@superset/ui/sonner";
import { useEffect, useState } from "react";
import { addProjectFolders } from "renderer/lib/addProjectFolders";
import { electronTrpc } from "renderer/lib/electron-trpc";
import type { HostServiceClient } from "renderer/lib/host-service-client";
import { notifyProjectFoldersChanged } from "renderer/lib/projectFoldersChanged";
import { ForkProjectFoldersDraft } from "../../components/ForkProjectFoldersDraft";

export function useForkProjectFolders(
	open: boolean,
	working: boolean,
	name: string,
) {
	const { t } = useLingui();
	const [paths, setPaths] = useState<string[]>([]);
	useEffect(() => {
		if (!open) setPaths([]);
	}, [open]);
	const picker = electronTrpc.window.selectDirectory.useMutation({
		onSuccess: (result) => {
			if (!result.canceled)
				setPaths((current) => [...new Set([...current, ...result.paths])]);
		},
		onError: (error) => toast.error(errorMessage(error)),
	});
	return {
		field: (
			<ForkProjectFoldersDraft
				fixedMain={name.trim()}
				paths={paths}
				onChange={setPaths}
				disabled={working || picker.isPending}
				onBrowse={() =>
					picker.mutate({
						multiple: true,
						title: t({ message: "Add folders" }),
					})
				}
			/>
		),
		async attach(client: HostServiceClient, projectId: string) {
			if (!paths.length) return;
			await addProjectFolders(paths, (path) =>
				client.projectFolders.add.mutate({ projectId, path }),
			);
			notifyProjectFoldersChanged();
		},
	};
}
