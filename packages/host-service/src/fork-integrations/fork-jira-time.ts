export {
	forkLocalDate,
	forkResolveLocalTime,
} from "@superset/shared/fork-integrations";

const pad = (value: number) => String(value).padStart(2, "0");

/** Jira's worklog `started` format, e.g. 2026-10-30T09:00:00.000+0100. */
export function forkJiraStarted({
	instant,
	offsetMinutes,
}: {
	instant: number;
	offsetMinutes: number;
}): string {
	const local = new Date(instant + offsetMinutes * 60_000);
	const sign = offsetMinutes < 0 ? "-" : "+";
	const abs = Math.abs(offsetMinutes);
	return `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}T${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}:00.000${sign}${pad(Math.floor(abs / 60))}${pad(abs % 60)}`;
}
