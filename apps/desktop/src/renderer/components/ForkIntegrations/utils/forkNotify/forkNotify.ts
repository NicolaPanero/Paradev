import { playRingtone } from "renderer/lib/ringtones/play";
import { electronTrpcClient } from "renderer/lib/trpc-client";
import { useRingtoneStore } from "renderer/stores/ringtone";

/** Shows a notification that opens a page of the fork, with the user's sound. */
export async function forkNotify(input: {
	title: string;
	body: string;
	clickPath: string;
	id: string;
}): Promise<void> {
	const { appChimes } =
		await electronTrpcClient.notifications.showNative.mutate({
			...input,
			chime: true,
		});
	if (!appChimes) return;
	const [muted, volume] = await Promise.all([
		electronTrpcClient.settings.getNotificationSoundsMuted.query(),
		electronTrpcClient.settings.getNotificationVolume.query(),
	]);
	await playRingtone({
		ringtoneId: useRingtoneStore.getState().selectedRingtoneId,
		volume,
		muted,
	});
}
