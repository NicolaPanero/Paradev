import type { DesktopNotice } from "@superset/shared/desktop-notices";
import { useEffect } from "react";
import { BRAND_RENAME_NOTICE_ID } from "renderer/hooks/useDesktopNotices/utils/brandRenameNotice";
import { isCloudAnnouncement } from "renderer/hooks/useDesktopNotices/utils/cloudAnnouncementNotice";
import { useForkProFeatures } from "renderer/stores/fork-cli-options";

export function isForkReplacedBrandNotice(
	notice: DesktopNotice | null,
): boolean {
	return (
		notice?.id === BRAND_RENAME_NOTICE_ID &&
		notice.severity === "info" &&
		notice.dismissible
	);
}

export function isForkHiddenNotice(
	notice: DesktopNotice | null,
	showProFeatures: boolean,
): boolean {
	return (
		isForkReplacedBrandNotice(notice) ||
		(!showProFeatures && notice !== null && isCloudAnnouncement(notice))
	);
}

export function useForkDesktopNotices<
	T extends {
		current: DesktopNotice | null;
		dismiss: (id: string) => void;
	},
>(notices: T): T {
	const { current, dismiss } = notices;
	const showProFeatures = useForkProFeatures();
	const hiddenId = isForkHiddenNotice(current, showProFeatures)
		? current?.id
		: undefined;
	useEffect(() => {
		if (hiddenId) dismiss(hiddenId);
	}, [hiddenId, dismiss]);
	return hiddenId ? { ...notices, current: null } : notices;
}
