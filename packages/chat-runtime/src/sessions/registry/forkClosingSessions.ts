import type { LiveSession } from "../liveSession";

type Closing = { done: Promise<void>; blocksReopen: boolean };

/**
 * Sessions that left the registry but whose agent has not confirmed its exit.
 * A second agent on the same conversation would write to it at the same time.
 */
export class ForkClosingSessions {
	private readonly closing = new Map<LiveSession, Closing>();

	async track(
		session: LiveSession,
		dispose: () => Promise<void>,
	): Promise<void> {
		const blocksReopen = session.state.status !== "dead";
		const done = dispose();
		this.closing.set(session, { done, blocksReopen });
		await done;
		this.closing.delete(session);
	}

	/** Settles when every close of this session does; a failed one rejects again. */
	async settled(sessionId: string): Promise<void> {
		await Promise.all(
			[...this.closing]
				.filter(([session]) => session.sessionId === sessionId)
				.map(([, { done }]) => done),
		);
	}

	blocks(sessionId: string): boolean {
		return this.writers().some((session) => session.sessionId === sessionId);
	}

	/** The ones whose agent can still write. */
	writers(): LiveSession[] {
		return [...this.closing]
			.filter(([, { blocksReopen }]) => blocksReopen)
			.map(([session]) => session);
	}

	all(): LiveSession[] {
		return [...this.closing.keys()];
	}
}
