import type { LiveSession } from "../liveSession";
import type { HarnessFactoryOptions } from "./registry";

export function forkActiveNativeSession(
	sessions: Iterable<LiveSession>,
	input: Pick<HarnessFactoryOptions, "harness" | "resume">,
): boolean {
	const id = input.resume?.harnessSessionId;
	return (
		!!id &&
		[...sessions].some(
			(session) =>
				session.harness === input.harness &&
				session.state.status !== "dead" &&
				(session.state.harnessSessionId ??
					session.launchOptions?.resume?.harnessSessionId) === id,
		)
	);
}
