import type { TransitionField } from "../../ForkTransitionFields";

/** The required fields that have no value yet. */
export function forkMissingFields(
	fields: TransitionField[],
	values: Record<string, unknown>,
): TransitionField[] {
	return fields.filter((field) => {
		if (!field.required) return false;
		const value = values[field.id];
		return (
			value === undefined ||
			value === null ||
			(typeof value === "string" && !value.trim()) ||
			(Array.isArray(value) && value.length === 0)
		);
	});
}
