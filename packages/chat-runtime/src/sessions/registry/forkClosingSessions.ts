import type { HarnessAdapter } from "../../harness";
import type { LiveSession } from "../liveSession";

type Closing = {
	done: Promise<void>;
	blocksReopen: boolean;
	relaunched: boolean;
};

/**
 * Sessions that left the registry but whose agent has not confirmed its exit.
 * A second agent on the same conversation would write to it at the same time.
 */
export class ForkClosingSessions {
	private readonly closing = new Map<LiveSession, Closing>();

	async track(
		session: LiveSession,
		dispose: () => Promise<void>,
		relaunched = false,
	): Promise<void> {
		const blocksReopen = session.state.status !== "dead";
		const done = dispose();
		const closing = { done, blocksReopen, relaunched };
		this.closing.set(session, closing);
		try {
			await done;
		} catch (error) {
			closing.relaunched = false;
			throw error;
		}
		this.closing.delete(session);
	}

	/**
	 * A relaunched chat can open its next agent at once. That agent gets no
	 * prompt before the previous one has exited, and stops if it does not exit.
	 */
	holdPrompts(
		sessionId: string,
		next: HarnessAdapter,
		stop: () => Promise<void>,
	): HarnessAdapter {
		const previous = [...this.closing].find(
			([session, { relaunched }]) =>
				relaunched && session.sessionId === sessionId,
		)?.[1];
		if (!previous) return next;
		const prompt = next.prompt.bind(next);
		let held: Parameters<HarnessAdapter["prompt"]>[0][] | null = [];
		next.prompt = (content) => {
			if (held) held.push(content);
			else prompt(content);
		};
		previous.done
			.then(() => {
				const waiting = held ?? [];
				held = null;
				for (const content of waiting) prompt(content);
			})
			.catch(() => stop().catch(() => undefined));
		return next;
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
		return this.writers().some(
			(session) =>
				session.sessionId === sessionId &&
				!this.closing.get(session)?.relaunched,
		);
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
