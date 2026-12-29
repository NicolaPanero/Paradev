import type { Turn, TurnFailureKind } from "@superset/chat/protocol";
import { classifyTurnFailure } from "../turnFailure";
import { ForkPassingError } from "./forkPromptFailure";
import { AcpRpcError } from "./rpcClient";

type TurnError = NonNullable<Turn["error"]>;

/** The words of Grok that the shared rules do not know. */
const GROK_RULES: readonly [TurnFailureKind, RegExp][] = [
	["auth", /incorrect api key/i],
	["network", /transport error/i],
];

function kindOf(error: unknown, message: string): TurnFailureKind {
	if (error instanceof ForkPassingError) return "network";
	return (
		GROK_RULES.find(([, pattern]) => pattern.test(message))?.[0] ??
		classifyTurnFailure({ message })
	);
}

function detailsOf(error: unknown): {
	message?: unknown;
	codexErrorInfo?: unknown;
} {
	if (!(error instanceof AcpRpcError) || error.method !== "session/prompt")
		return {};
	const { data } = error;
	if (typeof data === "string") return { message: data };
	return data && typeof data === "object" && !Array.isArray(data) ? data : {};
}

export function forkPromptError(error: unknown, base?: TurnError): TurnError {
	const words =
		base?.message ?? (error instanceof Error ? error.message : String(error));
	const details = detailsOf(error);
	const message =
		typeof details.message === "string" &&
		details.message.length <= 4096 &&
		!words.includes(details.message)
			? `${words}: ${details.message}`
			: words;
	return {
		...base,
		message,
		...(base?.kind === "unknown" ? { kind: kindOf(error, message) } : {}),
		...(typeof details.codexErrorInfo === "string"
			? { providerCode: details.codexErrorInfo }
			: {}),
	};
}
