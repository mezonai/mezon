export function fileNameToItemName(fileName: string, disallowedPattern?: RegExp, maxLength = 62): string {
	const lastDot = fileName.lastIndexOf('.');
	const base = lastDot >= 0 ? fileName.slice(0, lastDot) : fileName;
	let normalized = base
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.normalize('NFC')
		.replace(/đ/g, 'd')
		.replace(/Đ/g, 'D')
		.trim()
		.replace(/\s+/g, '_');
	if (disallowedPattern) {
		normalized = normalized.replace(disallowedPattern, '');
	}
	const trimmed = normalized.slice(0, maxLength);
	return trimmed.length >= 3 ? trimmed : '';
}
