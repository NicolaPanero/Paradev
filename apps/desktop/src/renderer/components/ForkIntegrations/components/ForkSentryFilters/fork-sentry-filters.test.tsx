import { expect, test } from "bun:test";
import {
	FORK_SENTRY_DEFAULT_SEARCH,
	type ForkSentrySearch,
} from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import { useState } from "react";
import { forkHost } from "renderer/test-utils/fork-host";
import { fireEvent, render } from "renderer/test-utils/fork-ui";
import { ForkSentryFilters } from "./ForkSentryFilters";

function filters(
	initial: Partial<ForkSentrySearch> = {},
	preview: () => unknown = () => ({
		items: [],
		total: 0,
		more: false,
		week: 0,
	}),
) {
	const project = (slug: string, environments: string[]) => ({
		id: slug,
		slug,
		name: `Shop ${slug}`,
		platform: null,
		environments,
	});
	const { wrapper } = forkHost({
		queries: {
			"forkConnections.list": () => ({ version: 12, connections: [] }),
			"forkTasks.sentryProjects": () => [
				project("web", ["production", "web-test"]),
				project("api", ["production", "api-test"]),
			],
			"forkTasks.sentryViews": () => [
				{
					id: "9",
					name: "Checkout",
					query: "is:unresolved checkout",
					projects: ["web"],
					environments: ["production"],
					mine: true,
				},
			],
			"forkTasks.sentryPreview": preview,
		},
	});
	let current: ForkSentrySearch = { ...FORK_SENTRY_DEFAULT_SEARCH, ...initial };
	function Host() {
		const [value, setValue] = useState(current);
		current = value;
		return (
			<ForkSentryFilters
				connectionId="sentry"
				value={value}
				onChange={setValue}
			/>
		);
	}
	return { view: render(<Host />, { wrapper }), value: () => current };
}

test("the filters write the search, which can then be changed by hand", () => {
	const { view, value } = filters();
	fireEvent.click(view.getByRole("checkbox", { name: "Growing fast" }));
	fireEvent.click(view.getByRole("checkbox", { name: "fatal" }));
	fireEvent.change(view.getByLabelText("Minimum events"), {
		target: { value: "5" },
	});
	const query =
		"is:unresolved !is:ongoing !is:escalating level:error timesSeen:>=5";
	expect(value()).toMatchObject({
		query,
		filters: { kinds: ["new", "regressed"], levels: ["error"], minEvents: 5 },
	});
	fireEvent.click(view.getByRole("button", { name: "Sentry search" }));
	const text = view.getByRole("textbox", { name: "Sentry search" });
	expect((text as HTMLTextAreaElement).value).toBe(query);
	fireEvent.change(text, { target: { value: "is:unresolved checkout" } });
	expect(value()).toMatchObject({
		query: "is:unresolved checkout",
		filters: null,
	});
	fireEvent.click(view.getByRole("button", { name: "Filters" }));
	expect(value()).toMatchObject({ query, filters: { minEvents: 5 } });
});

test("a number that is being typed does not change to another one", () => {
	const { view, value } = filters();
	const events = view.getByLabelText("Minimum events") as HTMLInputElement;
	fireEvent.change(events, { target: { value: "" } });
	expect(events.value).toBe("");
	expect(value().filters?.minEvents).toBe(1);
	fireEvent.blur(events);
	expect(events.value).toBe("1");
});

test("a saved view fills in the whole search", async () => {
	const { view, value } = filters();
	fireEvent.change(
		await view.findByLabelText("Start from a saved Sentry view"),
		{
			target: { value: "9" },
		},
	);
	expect(value()).toEqual({
		projects: ["web"],
		environments: ["production"],
		query: "is:unresolved checkout",
		filters: null,
	});
});

test("an environment goes away with the last project that has it", async () => {
	const { view, value } = filters({
		projects: ["web", "api"],
		environments: ["production", "api-test"],
	});
	fireEvent.click(view.getByRole("combobox", { name: "Sentry projects" }));
	fireEvent.click(await view.findByRole("option", { name: /Shop api/ }));
	expect(value()).toMatchObject({
		projects: ["web"],
		environments: ["production"],
	});
});

test("a wrong search shows what Sentry says about it", async () => {
	const { view } = filters({ query: "is:broken", filters: null }, () => {
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: "Invalid status value of 'broken'",
		});
	});
	expect((await view.findByRole("alert")).textContent).toBe(
		"Invalid status value of 'broken'",
	);
});
