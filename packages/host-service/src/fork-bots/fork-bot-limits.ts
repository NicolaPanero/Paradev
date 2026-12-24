const MINUTE = 60_000;

/** A chat with more tokens than this goes on in a new one, also in a big window. */
export const ROLLOVER_TOKENS = 120_000;
export const ROLLOVER_SHARE = 0.7;
export const HANDOVER_CHARS = 6000;
/** How long a bot can take to write the note for its next chat. */
export const HANDOVER_MS = 10 * MINUTE;

/** Events that one message to a bot brings. */
export const EVENTS_PER_WAKE = 10;
export const EVENT_CHARS = 20_000;
export const WAKE_CHARS = 60_000;
/** What a bot reads of the last message of an agent that worked for it. */
export const REPORT_CHARS = 6000;

/** Times an event goes to the bot again after its turn was cut off. */
export const MAX_TRIES = 3;
export const RETRY_DELAYS_MS = [MINUTE, 5 * MINUTE, 15 * MINUTE];
export const PAUSE_AFTER_FAILURES = 3;
/** Time a chat has to report the turn it was just asked for. */
export const NEW_TURN_MS = MINUTE;
/** Time the app has to start stopped chats again after it opens. */
export const AFTER_START_MS = 2 * MINUTE;
/** How long a command in the background keeps a turn open: it can be a server. */
export const BACKGROUND_MS = 10 * MINUTE;
