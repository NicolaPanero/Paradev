import { Trans } from "@lingui/react/macro";
import type { ForkFlowRunView } from "@superset/shared/fork-integrations";
import { ForkFlowText } from "../ForkFlowText";
import { ForkFlowCheckResult } from "./components/ForkFlowCheckResult";
import { ForkFlowFiles } from "./components/ForkFlowFiles";
import { ForkFlowFindings } from "./components/ForkFlowFindings";
import { ForkRecapPart } from "./components/ForkRecapPart";
import { ForkSentryFacts } from "./components/ForkSentryFacts";

/** What the user reads before they decide, from the problem to the open doubts. */
export function ForkFlowRecap({ run }: { run: ForkFlowRunView }) {
	const { analyze, implement, review } = run.reports;
	const latest = implement ?? analyze;
	const loose = [analyze, implement, review].find(
		(report) => report && !report.summary && report.message,
	);
	return (
		<div className="space-y-4">
			{run.sentry && (
				<ForkRecapPart title={<Trans>Problem</Trans>}>
					<ForkSentryFacts issue={run.sentry} />
				</ForkRecapPart>
			)}
			<ForkRecapPart title={<Trans>Cause</Trans>} text={analyze?.cause} />
			{implement ? (
				<ForkRecapPart
					title={<Trans>What changed</Trans>}
					text={implement.summary}
					points={implement.points}
				/>
			) : (
				<ForkRecapPart
					title={<Trans>Proposed change</Trans>}
					text={analyze?.summary}
					points={analyze?.points}
				/>
			)}
			{loose && (
				<ForkRecapPart
					title={<Trans>The agent wrote</Trans>}
					text={loose.message}
				/>
			)}
			{run.changes && <ForkFlowFiles changes={run.changes} />}
			<ForkRecapPart title={<Trans>Checks</Trans>} points={implement?.tests}>
				{run.checks && <ForkFlowCheckResult checks={run.checks} />}
			</ForkRecapPart>
			<ForkRecapPart title={<Trans>Review</Trans>} text={review?.summary}>
				{!!review?.findings.length && (
					<ForkFlowFindings findings={review.findings} />
				)}
			</ForkRecapPart>
			<ForkRecapPart title={<Trans>Risks</Trans>} points={latest?.risks} />
			<ForkRecapPart
				title={<Trans>Open questions</Trans>}
				points={latest?.questions}
			/>
			{run.texts.map((kind) => (
				<ForkFlowText
					key={kind}
					runId={run.id}
					updatedAt={run.updatedAt}
					kind={kind}
				/>
			))}
		</div>
	);
}
