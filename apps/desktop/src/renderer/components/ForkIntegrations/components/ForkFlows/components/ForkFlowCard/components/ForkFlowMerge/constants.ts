import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import type { ForkRepositoryRef } from "@superset/shared/fork-integrations";

export const FORK_MERGE_METHODS: Record<
	ForkRepositoryRef["provider"],
	{ id: string; label: MessageDescriptor }[]
> = {
	github: [
		{ id: "merge", label: msg({ message: "Merge commit" }) },
		{ id: "squash", label: msg({ message: "Squash and merge" }) },
		{ id: "rebase", label: msg({ message: "Rebase and merge" }) },
	],
	bitbucket: [
		{ id: "merge_commit", label: msg({ message: "Merge commit" }) },
		{ id: "squash", label: msg({ message: "Squash" }) },
		{ id: "fast_forward", label: msg({ message: "Fast-forward" }) },
		{
			id: "squash_fast_forward",
			label: msg({ message: "Squash, fast-forward only" }),
		},
		{
			id: "rebase_fast_forward",
			label: msg({ message: "Rebase, fast-forward" }),
		},
		{ id: "rebase_merge", label: msg({ message: "Rebase, merge commit" }) },
	],
};
