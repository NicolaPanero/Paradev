import type { HostServiceContext } from "../types";
import { ForkApi } from "./fork-api";
import { ForkGitCredentialProvider } from "./fork-credentials";
import { ForkJiraProvider } from "./fork-jira";
import { ForkScmProvider } from "./fork-scm";
import { ForkSentryProvider } from "./fork-sentry";
import { ForkConnectionStore } from "./fork-store";

export function forkServices(ctx: HostServiceContext) {
	const store = new ForkConnectionStore(ctx.db, ctx.organizationId);
	const credentials =
		ctx.credentials instanceof ForkGitCredentialProvider
			? ctx.credentials.fallback
			: ctx.credentials;
	const api = new ForkApi(store, credentials, ctx.forkTransport);
	return {
		store,
		api,
		scm: new ForkScmProvider(api),
		jira: new ForkJiraProvider(api),
		sentry: new ForkSentryProvider(api),
	};
}
