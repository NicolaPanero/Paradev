export function selectBrowserAccessToast(
	pendingIds: readonly string[],
	notified: ReadonlySet<string>,
): { show: boolean; dismiss: boolean; notified: Set<string> } {
	const current = new Set(pendingIds);
	const next = new Set([...notified].filter((id) => current.has(id)));
	const show = pendingIds.some((id) => !next.has(id));
	for (const id of pendingIds) next.add(id);
	return { show, dismiss: pendingIds.length === 0, notified: next };
}
