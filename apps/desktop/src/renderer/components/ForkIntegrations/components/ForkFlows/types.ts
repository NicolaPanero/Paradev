import type { HostServiceClient } from "renderer/lib/host-service-client";

type Tasks = HostServiceClient["forkTasks"];

/** An automation as the host lists it: a flow, or an automation of a single run. */
export type ForkListedRule = Awaited<
	ReturnType<Tasks["automationList"]["query"]>
>[number];

export type ForkRuleRequest = Omit<
	Parameters<Tasks["automationCreate"]["mutate"]>[0],
	"options"
> & {
	options: NonNullable<
		Parameters<Tasks["automationCreate"]["mutate"]>[0]["options"]
	>;
};
