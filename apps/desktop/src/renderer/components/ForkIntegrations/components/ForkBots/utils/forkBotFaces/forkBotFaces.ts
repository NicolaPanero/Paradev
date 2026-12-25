import { faceFor } from "renderer/routes/_authenticated/_dashboard/components/FaceAvatar/FaceAvatar";

const TEXTS = 500;

/** One text for each face there is. A bot keeps the text, not the face. */
export const FORK_BOT_FACES: readonly string[] = [
	...new Map(
		Array.from({ length: TEXTS }, (_, index) => String(index))
			.reverse()
			.map((text) => [faceFor(text), text] as const),
	).values(),
];

export function forkRandomBotFace(): string {
	return (
		FORK_BOT_FACES[Math.floor(Math.random() * FORK_BOT_FACES.length)] ?? "0"
	);
}
