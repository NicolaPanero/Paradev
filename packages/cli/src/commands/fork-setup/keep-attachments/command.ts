import { CLIError, positional } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { localOption } from "../shared";

export default command({
	description:
		"Choose for how many days the files attached to chats are kept. Older ones are deleted at once",
	args: [positional("days").required().desc("Days, or 0 to keep them forever")],
	options: localOption,
	run: async ({ ctx, args }) => {
		const days = Number(args.days);
		if (!Number.isInteger(days) || days < 0)
			throw new CLIError(`"${args.days}" is not a number of days`);
		const client = await resolveHostClient(ctx, {});
		const result = await client.forkAttachments.setRetention.mutate({ days });
		return {
			data: result,
			message: days
				? `Attachments are kept for ${days} days.`
				: "Attachments are never deleted.",
		};
	},
});
