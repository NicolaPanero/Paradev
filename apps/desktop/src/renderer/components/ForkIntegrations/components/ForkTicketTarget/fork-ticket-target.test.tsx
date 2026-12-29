import { expect, test } from "bun:test";
import type { ForkFlowTicketTarget } from "@superset/shared/fork-integrations";
import { waitFor } from "@testing-library/react";
import { useState } from "react";
import { forkHost } from "renderer/test-utils/fork-host";
import { fireEvent, render } from "renderer/test-utils/fork-ui";
import type { TransitionField } from "../ForkTransitionFields/ForkTransitionFields";
import { ForkTicketTarget } from "./ForkTicketTarget";

const jira = (id: string, isDefault = false) => ({
	id,
	provider: "jira",
	enabled: true,
	isDefault,
	label: id,
	site: `https://${id}.atlassian.net`,
	identity: { id, login: id, name: id, avatarUrl: null },
});
const summary: TransitionField = {
	id: "customfield_1",
	name: "Found in",
	required: true,
	schema: { type: "string" },
};
const customer: TransitionField = {
	id: "customfield_2",
	name: "Customer",
	required: true,
	schema: { type: "option" },
	allowedValues: Array.from({ length: 300 }, (_, index) => ({
		id: String(index),
		value: `Customer ${index}`,
	})),
};
const cascade: TransitionField = {
	id: "customfield_3",
	name: "Area",
	required: true,
	schema: { type: "option-with-child", custom: "x:cascadingselect" },
	allowedValues: [{ id: "1", value: "Web" }],
};

function ticketTarget(
	fields: Record<string, TransitionField[]>,
	{
		accounts = [jira("acme")],
		saved = null as ForkFlowTicketTarget | null,
	} = {},
) {
	const { wrapper } = forkHost({
		queries: {
			"forkConnections.list": () => ({ version: 12, connections: accounts }),
			"forkTasks.projects": () => [{ id: "1", key: "WEB", name: "Website" }],
			"forkTasks.ticketTypes": () => [
				{ id: "10", name: "Bug" },
				{ id: "11", name: "Task" },
			],
			"forkTasks.ticketFields": ({ issueTypeId }) => fields[issueTypeId] ?? [],
		},
	});
	let current = saved;
	function Host() {
		const [value, setValue] = useState(current);
		current = value;
		return <ForkTicketTarget value={value} onChange={setValue} />;
	}
	const view = render(<Host />, { wrapper });
	const chooseType = async (id: string) => {
		const type = (await view.findByLabelText(
			"Ticket type",
		)) as HTMLSelectElement;
		await waitFor(() => expect(type.disabled).toBe(false));
		fireEvent.change(type, { target: { value: id } });
	};
	const chooseProject = async () => {
		fireEvent.click(
			await view.findByRole("combobox", { name: "Jira project" }),
		);
		fireEvent.click(await view.findByRole("option", { name: /Website/ }));
	};
	return { view, value: () => current, chooseProject, chooseType };
}

test("a type without required fields is a full target", async () => {
	const { view, value, chooseProject, chooseType } = ticketTarget({});
	await chooseProject();
	expect(view.queryByLabelText("Jira account")).toBeNull();
	expect(value()).toBeNull();
	await chooseType("11");
	await waitFor(() =>
		expect(value()).toEqual({
			connectionId: "acme",
			projectKey: "WEB",
			issueTypeId: "11",
			issueTypeName: "Task",
			fields: {},
		}),
	);
});

test("the target waits for every required field", async () => {
	const { view, value, chooseProject, chooseType } = ticketTarget({
		10: [summary, customer],
	});
	await chooseProject();
	await chooseType("10");
	fireEvent.change(await view.findByLabelText("Found in *"), {
		target: { value: "Production" },
	});
	expect(value()).toBeNull();
	fireEvent.click(view.getByRole("combobox", { name: "Customer *" }));
	fireEvent.change(await view.findByPlaceholderText("Search..."), {
		target: { value: "customer 299" },
	});
	fireEvent.click(await view.findByRole("option", { name: "Customer 299" }));
	expect(value()?.fields).toEqual({
		customfield_1: "Production",
		customfield_2: { id: "299" },
	});
	fireEvent.change(view.getByLabelText("Found in *"), {
		target: { value: "" },
	});
	expect(value()).toBeNull();
	expect(
		view.getByRole("combobox", { name: "Customer *" }).textContent,
	).toContain("Customer 299");
});

test("a type with a field that only Jira can fill in is refused", async () => {
	const { view, value, chooseProject, chooseType } = ticketTarget({
		10: [cascade],
	});
	await chooseProject();
	await chooseType("10");
	expect((await view.findByRole("alert")).textContent).toContain(
		"This type needs Area, which only Jira can fill in.",
	);
	expect(value()).toBeNull();
});

test("a target of a removed account asks for another account", async () => {
	const saved = {
		connectionId: "gone",
		projectKey: "OLD",
		issueTypeId: "10",
		fields: {},
	};
	const { view, value } = ticketTarget({}, { saved });
	const account = (await view.findByLabelText(
		"Jira account",
	)) as HTMLSelectElement;
	expect(account.value).toBe("");
	expect(value()).toEqual(saved);
	fireEvent.change(account, { target: { value: "acme" } });
	expect(value()).toBeNull();
	expect(await view.findByText("Select a project")).toBeDefined();
});
