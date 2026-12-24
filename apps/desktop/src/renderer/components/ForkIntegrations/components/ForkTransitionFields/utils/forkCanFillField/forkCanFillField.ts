import type { TransitionField } from "../../ForkTransitionFields";

const TYPED = ["string", "number", "integer", "date", "any"];

/** False for a field that only Jira's own form can fill in for a new ticket. */
export function forkCanFillField({
	schema,
	allowedValues,
}: TransitionField): boolean {
	if (schema?.custom?.endsWith(":cascadingselect")) return false;
	if (allowedValues?.length) return true;
	return (
		!schema ||
		TYPED.includes(schema.type) ||
		(schema.type === "array" && schema.items === "string")
	);
}
