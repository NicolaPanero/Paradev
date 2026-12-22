import { expect, test } from "bun:test";
import type { DesktopNotice } from "@superset/shared/desktop-notices";
import { createBrandRenameNotice } from "renderer/hooks/useDesktopNotices/utils/brandRenameNotice";
import { CLOUD_ANNOUNCEMENT_ID } from "renderer/hooks/useDesktopNotices/utils/cloudAnnouncementNotice";
import { isForkHiddenNotice, isForkReplacedBrandNotice } from "./fork-notices";

test("fork highlights replace only the dismissible informational upstream rebrand", () => {
	const notice = createBrandRenameNotice();
	expect(isForkReplacedBrandNotice(notice)).toBe(true);
	expect(isForkReplacedBrandNotice({ ...notice, severity: "blocking" })).toBe(
		false,
	);
	expect(isForkReplacedBrandNotice({ ...notice, dismissible: false })).toBe(
		false,
	);
	expect(isForkReplacedBrandNotice({ ...notice, id: "service-notice" })).toBe(
		false,
	);
	expect(isForkReplacedBrandNotice(null)).toBe(false);
});

test("the cloud announcement is hidden only while paid features are hidden", () => {
	const notice: DesktopNotice = {
		id: CLOUD_ANNOUNCEMENT_ID,
		severity: "info",
		trigger: "immediate",
		body: "### Introducing Paradev Cloud",
		dismissible: true,
	};
	expect(isForkHiddenNotice(notice, false)).toBe(true);
	expect(isForkHiddenNotice(notice, true)).toBe(false);
	expect(isForkHiddenNotice({ ...notice, id: "service-notice" }, false)).toBe(
		false,
	);
	expect(isForkHiddenNotice({ ...notice, severity: "blocking" }, false)).toBe(
		false,
	);
});
