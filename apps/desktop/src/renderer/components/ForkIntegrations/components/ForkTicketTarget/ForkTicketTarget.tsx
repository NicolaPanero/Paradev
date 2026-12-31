import { Trans, useLingui } from "@lingui/react/macro";
import { useFormat } from "@superset/i18n/react";
import type { ForkFlowTicketTarget } from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { Label } from "@superset/ui/label";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";
import { FORK_CONNECTIONS_SETTINGS } from "../../constants";
import { useForkConnections } from "../../hooks/useForkConnections";
import { required } from "../../utils/required";
import { ForkJiraProjectPicker } from "../ForkConnectionCard/components/ForkJiraProjectPicker";
import { ForkTransitionFields } from "../ForkTransitionFields/ForkTransitionFields";
import { forkCanFillField } from "../ForkTransitionFields/utils/forkCanFillField";
import { forkMissingFields } from "../ForkTransitionFields/utils/forkMissingFields";

const EMPTY: ForkFlowTicketTarget = {
	connectionId: "",
	projectKey: "",
	issueTypeId: "",
	fields: {},
};
const SELECT =
	"h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm";

/** Where to file new tickets. Gives `null` until Jira has all that it requires. */
export function ForkTicketTarget({
	value,
	onChange,
}: {
	value: ForkFlowTicketTarget | null;
	onChange: (value: ForkFlowTicketTarget | null) => void;
}) {
	const { t } = useLingui();
	const { formatList } = useFormat();
	const id = useId();
	const { client, hostUrl, connections, isPending } = useForkConnections();
	const [draft, setDraft] = useState(value ?? EMPTY);
	const target = value ?? draft;
	const accounts = connections.filter(
		(c) => c.provider === "jira" && c.enabled,
	);
	const isKnown = accounts.some((c) => c.id === target.connectionId);
	const connectionId = isKnown
		? target.connectionId
		: target.connectionId
			? ""
			: ((accounts.find((c) => c.isDefault) ?? accounts[0])?.id ?? "");
	const { projectKey, issueTypeId } = target;
	const metadata = { staleTime: 300_000, retry: false };
	const types = useQuery({
		...metadata,
		queryKey: [
			"fork-integrations",
			hostUrl,
			"ticket-types",
			connectionId,
			projectKey,
		],
		queryFn: () =>
			required(client).forkTasks.ticketTypes.query({
				connectionId,
				projectKey,
			}),
		enabled: !!client && !!connectionId && !!projectKey,
	});
	const fields = useQuery({
		...metadata,
		queryKey: [
			"fork-integrations",
			hostUrl,
			"ticket-fields",
			connectionId,
			projectKey,
			issueTypeId,
		],
		queryFn: () =>
			required(client).forkTasks.ticketFields.query({
				connectionId,
				projectKey,
				issueTypeId,
			}),
		enabled: !!client && !!connectionId && !!projectKey && !!issueTypeId,
	});
	const closed = fields.data?.filter((field) => !forkCanFillField(field)) ?? [];
	const isComplete = (values: Record<string, unknown>) =>
		!!connectionId &&
		!!issueTypeId &&
		!!fields.data &&
		closed.length === 0 &&
		forkMissingFields(fields.data, values).length === 0;
	const restart = (next: Partial<ForkFlowTicketTarget>) => {
		setDraft({ ...EMPTY, connectionId, ...next });
		onChange(null);
	};
	const isDraftComplete = !value && isComplete(draft.fields);
	useEffect(() => {
		if (isDraftComplete) onChange(draft);
	}, [isDraftComplete, draft, onChange]);
	if (isPending)
		return (
			<p className="text-sm text-muted-foreground">
				<Trans>Loading...</Trans>
			</p>
		);
	if (accounts.length === 0)
		return (
			<p className="text-sm text-muted-foreground">
				<Trans>
					Connect a Jira account in{" "}
					<Link
						{...FORK_CONNECTIONS_SETTINGS}
						className="underline underline-offset-2"
					>
						Fork Settings
					</Link>{" "}
					to create tickets.
				</Trans>
			</p>
		);
	const failed = types.error ? types : fields.error ? fields : null;
	const names = formatList(closed.map((field) => field.name));
	return (
		<div className="space-y-3">
			{(accounts.length > 1 || !connectionId) && (
				<div className="space-y-2">
					<Label htmlFor={`${id}-account`}>
						<Trans>Jira account</Trans>
					</Label>
					<select
						id={`${id}-account`}
						required
						className={SELECT}
						value={connectionId}
						onChange={(e) => restart({ connectionId: e.target.value })}
					>
						{!connectionId && (
							<option value="">{t({ message: "Select an account" })}</option>
						)}
						{accounts.map((account) => (
							<option key={account.id} value={account.id}>
								{account.identity?.name ?? account.label}
								{account.site && ` · ${new URL(account.site).host}`}
							</option>
						))}
					</select>
				</div>
			)}
			{connectionId && (
				<div className="space-y-2">
					<Label htmlFor={`${id}-project`}>
						<Trans>Jira project</Trans>
					</Label>
					<ForkJiraProjectPicker
						id={`${id}-project`}
						connectionId={connectionId}
						value={projectKey}
						onChange={(key) => {
							if (key !== projectKey) restart({ projectKey: key });
						}}
					/>
				</div>
			)}
			{connectionId && projectKey && (
				<div className="space-y-2">
					<Label htmlFor={`${id}-type`}>
						<Trans>Ticket type</Trans>
					</Label>
					<select
						id={`${id}-type`}
						required
						className={SELECT}
						disabled={!types.data}
						value={issueTypeId}
						onChange={(e) => {
							const type = types.data?.find((x) => x.id === e.target.value);
							restart({
								projectKey,
								issueTypeId: type?.id ?? "",
								issueTypeName: type?.name,
							});
						}}
					>
						<option value="">
							{types.isLoading
								? t({ message: "Loading..." })
								: t({ message: "Select a type" })}
						</option>
						{issueTypeId && !types.data?.some((x) => x.id === issueTypeId) && (
							<option value={issueTypeId}>
								{target.issueTypeName ?? issueTypeId}
							</option>
						)}
						{types.data?.map((type) => (
							<option key={type.id} value={type.id}>
								{type.name}
							</option>
						))}
					</select>
				</div>
			)}
			{failed && (
				<div className="flex items-start justify-between gap-3">
					<p role="alert" className="text-xs text-destructive">
						{failed.error?.message}
					</p>
					<Button
						type="button"
						size="xs"
						variant="outline"
						onClick={() => void failed.refetch()}
					>
						<Trans>Try again</Trans>
					</Button>
				</div>
			)}
			{fields.isLoading && (
				<p className="text-xs text-muted-foreground">
					<Trans>Loading...</Trans>
				</p>
			)}
			{closed.length > 0 ? (
				<p role="alert" className="text-xs text-destructive">
					<Trans>
						This type needs <strong className="font-medium">{names}</strong>,
						which only Jira can fill in. Choose another type.
					</Trans>
				</p>
			) : (
				!!fields.data?.length && (
					<ForkTransitionFields
						fields={fields.data}
						values={target.fields}
						onChange={(values) => {
							const next = { ...target, connectionId, fields: values };
							setDraft(next);
							onChange(isComplete(values) ? next : null);
						}}
					/>
				)
			)}
		</div>
	);
}
