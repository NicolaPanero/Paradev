import type {
	CreateNewAgentSession,
	CreateNewAgentSessionInput,
} from "../../../../hooks/useAgentSessionLauncher/useAgentSessionLauncher";
import { setPendingEffort } from "../../../../hooks/usePaneRegistry/components/ForkChatExtras/utils/pendingEffort";
import { setPendingUltracode } from "../../../../hooks/usePaneRegistry/components/ForkChatExtras/utils/pendingUltracode";

export async function launchForkChat(
	create: CreateNewAgentSession,
	input: CreateNewAgentSessionInput,
	effort: string | null,
	ultracode = false,
) {
	const result = await create(input);
	if (result && effort) setPendingEffort(result.terminalId, effort);
	if (result && ultracode) setPendingUltracode(result.terminalId);
	return result;
}
