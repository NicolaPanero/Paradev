import { ForkProFeature } from "renderer/components/ForkProFeature";
import { CloudOnboardingLauncher } from "./components/CloudOnboardingLauncher";
import { CloudOnboardingRequirementsSync } from "./components/CloudOnboardingRequirementsSync";

/** Onboarding the app opens on its own, over whatever page is on screen. */
export function Onboarding() {
	return (
		<ForkProFeature>
			<CloudOnboardingRequirementsSync />
			<CloudOnboardingLauncher />
		</ForkProFeature>
	);
}
