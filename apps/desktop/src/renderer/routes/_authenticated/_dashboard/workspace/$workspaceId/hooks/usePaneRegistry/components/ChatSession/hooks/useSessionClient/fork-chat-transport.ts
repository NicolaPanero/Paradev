import {
	type ChatTransport,
	chatTransportFromTrpc,
} from "@superset/chat/client";

/** With the rest of the address, well under the 16 KB that the host reads. */
const MAX_IDS_LENGTH = 6_000;
const SEPARATOR = encodeURIComponent(",").length;

function inShortGroups(itemIds: string[]): string[][] {
	const groups: string[][] = [];
	let room = 0;
	for (const id of itemIds) {
		const length = encodeURIComponent(JSON.stringify(id)).length + SEPARATOR;
		if (length > room) {
			groups.push([]);
			room = MAX_IDS_LENGTH;
		}
		groups.at(-1)?.push(id);
		room -= length;
	}
	return groups;
}

/** The official transport, but many long ids go in more requests: one address cannot hold them. */
export function forkChatTransport(
	client: Parameters<typeof chatTransportFromTrpc>[0],
): ChatTransport {
	const transport = chatTransportFromTrpc(client);
	return {
		...transport,
		getItemBodies: async ({ itemIds, ...input }) => {
			const answers = await Promise.all(
				inShortGroups(itemIds).map((group) =>
					transport.getItemBodies({ ...input, itemIds: group }),
				),
			);
			const refused = answers.find((answer) => !answer.ok);
			return (
				refused ?? {
					ok: true,
					items: answers.flatMap((answer) => (answer.ok ? answer.items : [])),
				}
			);
		},
	};
}
