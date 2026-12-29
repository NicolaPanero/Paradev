import { sha256, tag } from "./txcript-version.json";

export function checkPinnedArchive(
	version: string,
	name: string,
	digest: string,
) {
	if (version !== tag) return;
	if (
		!Object.hasOwn(sha256, name) ||
		sha256[name as keyof typeof sha256] !== digest
	)
		throw new Error(`Unverified transfer archive: ${name}`);
}

export function txcriptAssets(platform: string, arch: string) {
	if (platform === "darwin" && arch === "arm64")
		return {
			target: "aarch64-apple-darwin",
			extension: "tar.gz",
			executable: "",
		};
	if (platform === "win32" && arch === "x64")
		return {
			target: "x86_64-pc-windows-msvc",
			extension: "zip",
			executable: ".exe",
		};
	throw new Error(`Unsupported transfer helper platform: ${platform}/${arch}`);
}
