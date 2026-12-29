import { AIR_CLIENT_META } from "./air";

const { air } = AIR_CLIENT_META.jetbrains;

/** What only some of the chats tell their agent. */
export function forkClientMeta({
	forkCursorModelSelection,
	forkTypedFailures,
}: {
	forkCursorModelSelection?: boolean;
	forkTypedFailures?: boolean;
}) {
	return {
		...(forkCursorModelSelection
			? { parameterizedModelPicker: true, subagents: {} }
			: {}),
		...(forkTypedFailures
			? {
					jetbrains: {
						air: {
							...air,
							capabilities: [...air.capabilities, "sessionFailure"],
						},
					},
				}
			: {}),
	};
}
