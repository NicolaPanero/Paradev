import { useLingui } from "@lingui/react/macro";
import { LOCALE_LABELS, type SupportedLocale } from "@superset/i18n/locales";

/** The language for the agents' reports, or null when the app is in English. */
export function useForkFlowLanguage(): string | null {
	const { i18n } = useLingui();
	const { locale } = i18n;
	return locale === "en"
		? null
		: (LOCALE_LABELS[locale as SupportedLocale] ?? null);
}
