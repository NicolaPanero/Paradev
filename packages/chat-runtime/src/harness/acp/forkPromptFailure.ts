import { z } from "zod";
import { AcpRpcError } from "./rpcClient";

const AUTH_REQUIRED = -32000;
const QUOTA_EXCEEDED = -32003;

/** What Cursor says when only the user can make the next prompt work. */
const ACTIONS: Record<string, number> = {
	"Please sign in to continue": AUTH_REQUIRED,
	"Check your settings to continue": AUTH_REQUIRED,
	"Upgrade your plan to continue": QUOTA_EXCEEDED,
	"Add a payment method to continue": QUOTA_EXCEEDED,
};
const ERROR =
	/^Error: (?:\[unauthenticated\]|(?:Connect|Retriable|NonRetriable|ActionRequired|IncompatibleModel|MaxStepsReached|Cancelled)?Error:) [^\r\n]+$/;
const PASSING = /^Error: (?:Retriable|Cancelled)Error:/;

const failedResponseSchema = z.looseObject({
	_meta: z.looseObject({
		jetbrains: z.looseObject({
			air: z.looseObject({
				sessionFailure: z.looseObject({
					severity: z.literal("error"),
					title: z.string(),
					actions: z.array(z.string()),
				}),
			}),
		}),
	}),
});

/** The same prompt can work later. */
export class ForkPassingError extends Error {}

const failureOf = (text: string, passes: boolean) =>
	passes ? new ForkPassingError(text) : new Error(text);

function cursorFailure(text: string): Error | undefined {
	const code = Object.hasOwn(ACTIONS, text) ? ACTIONS[text] : undefined;
	if (code !== undefined) return new AcpRpcError("session/prompt", code, text);
	return ERROR.test(text) ? failureOf(text, PASSING.test(text)) : undefined;
}

/** Finds the failure of a prompt that its agent ends with success. */
export class ForkPromptFailure {
	private failure?: { turnId: string; error: Error };

	capture(turnId: string, chunk: string): void {
		// Cursor catches the errors of a prompt and sends each one as a whole last
		// chunk of its answer.
		const error =
			chunk.length <= 4096 && chunk.startsWith("\n\n")
				? cursorFailure(chunk.slice(2))
				: undefined;
		this.failure = error && { turnId, error };
	}

	assertSucceeded(turnId: string, response: unknown): void {
		const failure = this.failure;
		this.failure = undefined;
		if (failure?.turnId === turnId) throw failure.error;
		const reported = failedResponseSchema.safeParse(response).data;
		if (!reported) return;
		const { title, actions } = reported._meta.jetbrains.air.sessionFailure;
		throw failureOf(title, actions.includes("retry"));
	}
}
