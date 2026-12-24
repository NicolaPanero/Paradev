import { formatDateTime, formatRelativeTime } from "@superset/i18n/format";
import { useNow } from "renderer/hooks/useNow";

export function ForkRelativeTime({ value }: { value: string | undefined }) {
	const now = useNow(60_000).getTime();
	const date = value ? new Date(value) : null;
	if (!date || Number.isNaN(date.getTime())) return null;
	return (
		<time dateTime={value} title={formatDateTime(date)} className="shrink-0">
			{formatRelativeTime(date, Math.max(now, date.getTime()))}
		</time>
	);
}
