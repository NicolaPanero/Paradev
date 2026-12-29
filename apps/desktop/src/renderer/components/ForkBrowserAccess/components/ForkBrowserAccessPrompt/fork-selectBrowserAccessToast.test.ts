import { expect, test } from "bun:test";
import { selectBrowserAccessToast } from "./selectBrowserAccessToast";

test("shows once per new request and never again after it was shown", () => {
	const first = selectBrowserAccessToast(["a"], new Set());
	expect(first.show).toBe(true);
	const again = selectBrowserAccessToast(["a"], first.notified);
	expect(again.show).toBe(false);
	expect(selectBrowserAccessToast(["a", "b"], again.notified).show).toBe(true);
});

test("forgets resolved requests and dismisses when none are pending", () => {
	const result = selectBrowserAccessToast([], new Set(["a"]));
	expect(result).toEqual({ show: false, dismiss: true, notified: new Set() });
});
