import { router } from "../../index";
import { forkAgentChatProcedures } from "./fork-agent-chats";
import { sessionTransferRouter as transfers } from "./session-transfer";

export const sessionTransferRouter = router({
	...transfers._def.record,
	...forkAgentChatProcedures,
});
