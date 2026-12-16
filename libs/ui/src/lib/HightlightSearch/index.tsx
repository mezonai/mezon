const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const HighlightMatch = (content: string, valueSearch: string[]) => {
	if (!content || valueSearch.length === 0) return content;

	const pattern = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(${valueSearch.map(escapeRegExp).join('|')})(?![\\p{L}\\p{M}\\p{N}])`, 'iu');
	const parts = content.split(pattern);
	if (parts.length === 1) return content;

	return (
		<>
			{parts.map((part, index) =>
				index % 2 ? (
					<span className="bg-[#FAE7C1] dark:bg-[#6A5936] rounded-sm" key={index}>
						{part}
					</span>
				) : (
					part
				)
			)}
		</>
	);
};

export default HighlightMatch;
