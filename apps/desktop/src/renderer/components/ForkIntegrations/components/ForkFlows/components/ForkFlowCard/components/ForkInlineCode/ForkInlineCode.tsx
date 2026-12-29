/** Text of an agent on one or more lines, with the `code` parts set apart. */
export function ForkInlineCode({ text }: { text: string }) {
	let offset = 0;
	return text.split(/(`[^`\n]+`)/).map((part) => {
		const key = offset;
		offset += part.length;
		return /^`[^`\n]+`$/.test(part) ? (
			<code
				key={key}
				className="rounded bg-muted px-1 py-px font-mono text-[0.85em]"
			>
				{part.slice(1, -1)}
			</code>
		) : (
			part
		);
	});
}
