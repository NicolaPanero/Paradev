import { switchSignInCommand } from "renderer/routes/_authenticated/components/AgentAccounts/utils/switchSignInCommand";
import { windowsLoginCommand } from "../forkWindowsLogin/forkWindowsLogin";

export function forkSwitchSignInCommand(
	login: Parameters<typeof switchSignInCommand>[0],
	platform?: string,
	keyPrompt?: string,
): string {
	return platform === "win32"
		? windowsLoginCommand({ ...login, keyPrompt })
		: switchSignInCommand(login);
}
