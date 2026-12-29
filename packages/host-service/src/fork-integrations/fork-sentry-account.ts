import {
	FORK_SENTRY_SITE,
	type ForkConnection,
	type ForkIdentity,
} from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import { type forkFetch, validateBrokerUrl } from "./fork-http";

interface SentryOrganization {
	id: string;
	slug: string;
	name: string;
	avatar?: { avatarUrl?: string | null } | null;
	links?: { regionUrl?: string | null } | null;
}

const SHORT_NAME = "for example acme for acme.sentry.io";
export const FORK_SENTRY_REFUSALS = {
	UNAUTHORIZED: "Sentry does not accept this token",
	FORBIDDEN:
		"This token cannot read Sentry errors. Create one with read access to Organization and to Issue & Event.",
};

/** Sentry often refuses without a reason, so the message says what to check. */
export function forkSentryError(
	error: unknown,
	messages: Partial<Record<TRPCError["code"], string>>,
): unknown {
	const message = error instanceof TRPCError ? messages[error.code] : undefined;
	return message && error instanceof TRPCError
		? new TRPCError({ code: error.code, message, cause: error.cause })
		: error;
}

export function forkSentryOrganizationPath(connection: ForkConnection): string {
	const slug = connection.identity?.login;
	if (!slug)
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "Connect this Sentry account again in Fork Settings",
		});
	return `/organizations/${encodeURIComponent(slug)}`;
}

function toIdentity(organization: SentryOrganization): ForkIdentity {
	return {
		id: organization.id,
		login: organization.slug,
		name: organization.name,
		avatarUrl: organization.avatar?.avatarUrl ?? null,
	};
}

/** Only sentry.io has regions. A self-hosted server can name an internal address. */
function organizationSite(organization: SentryOrganization, site: string) {
	const region = organization.links?.regionUrl;
	return region &&
		URL.canParse(region) &&
		new URL(region).hostname.endsWith(".sentry.io")
		? validateBrokerUrl(new URL(region).origin)
		: site;
}

function onlyOrganization(organizations: SentryOrganization[]) {
	const [only, ...others] = organizations;
	if (!only)
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: `Write the short name of your Sentry organization, ${SHORT_NAME}`,
		});
	if (others.length)
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: `This token sees more than one Sentry organization. Choose one: ${organizations
				.slice(0, 20)
				.map((organization) => organization.slug)
				.join(", ")}`,
		});
	return only;
}

/** Finds the organization and the address of a token before it is saved. */
export async function forkSentryAccount(
	transport: typeof forkFetch,
	input: { token: string; site?: string; organization?: string },
): Promise<{ site: string; identity: ForkIdentity }> {
	const site = validateBrokerUrl(
		new URL(input.site ?? FORK_SENTRY_SITE).origin,
	);
	const read = <T>(path: string) =>
		transport<T>(`${site}/api/0${path}`, {
			headers: {
				authorization: `Bearer ${input.token}`,
				accept: "application/json",
			},
		});
	try {
		const organization = input.organization
			? await read<SentryOrganization>(
					`/organizations/${encodeURIComponent(input.organization)}/?detailed=0`,
				)
			: onlyOrganization(await read<SentryOrganization[]>("/organizations/"));
		return {
			site: organizationSite(organization, site),
			identity: toIdentity(organization),
		};
	} catch (error) {
		throw forkSentryError(error, {
			...FORK_SENTRY_REFUSALS,
			NOT_FOUND: input.organization
				? `This token sees no Sentry organization with that name. Write its short name, ${SHORT_NAME}`
				: "There is no Sentry at this address",
		});
	}
}

/** Reads the organization again and checks that the token can read errors. */
export async function forkSentryIdentity(
	connection: ForkConnection,
	read: <T>(path: string) => Promise<T>,
): Promise<ForkIdentity> {
	const path = forkSentryOrganizationPath(connection);
	try {
		const organization = await read<SentryOrganization>(`${path}/?detailed=0`);
		await read(`${path}/issues/?limit=1&statsPeriod=24h&project=-1`);
		return toIdentity(organization);
	} catch (error) {
		throw forkSentryError(error, FORK_SENTRY_REFUSALS);
	}
}
