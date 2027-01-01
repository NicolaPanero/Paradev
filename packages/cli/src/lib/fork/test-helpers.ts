/** Runs a command as the CLI does, against `withLocalHostService("org-1", …)`. */
export function invokeCommand<Data>(
	command: { run: (input: never) => unknown },
	options: Record<string, unknown> = {},
	args: Record<string, unknown> = {},
) {
	return command.run({
		ctx: { config: { organizationId: "org-1" }, bearer: "" },
		args,
		options,
		signal: new AbortController().signal,
	} as never) as Promise<{ data: Data; message: string }>;
}
