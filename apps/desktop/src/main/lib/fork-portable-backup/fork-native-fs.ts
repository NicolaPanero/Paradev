import fs from "node:fs";
import { createRequire } from "node:module";

// Electron presents ASAR files as virtual directories through node:fs.
export const backupFs: typeof fs = process.versions.electron
	? createRequire(import.meta.url)("original-fs")
	: fs;
