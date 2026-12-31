import { splitCharacters } from './audioMessage';

const MAX_BYTES = 64;

export function fileNameToItemName(fileName: string, disallowedPattern?: RegExp, maxLength = 62, options?: { replaceDots?: boolean }): string {
	const lastDot = fileName.lastIndexOf('.');
	const base = lastDot >= 0 ? fileName.slice(0, lastDot) : fileName;
	let normalized = base
		.normalize('NFD')
		.replace(/(\p{Script=Latin})[\u0300-\u036f]+/gu, '$1')
		.normalize('NFC')
		.replace(/đ/g, 'd')
		.replace(/Đ/g, 'D')
		.trim()
		.replace(/\s+/g, '_');
	if (options?.replaceDots) {
		normalized = normalized.replace(/\./g, '_');
	}
	if (disallowedPattern) {
		normalized = normalized.replace(disallowedPattern, '');
	}
	let trimmed = '';
	for (const character of splitCharacters(normalized)) {
		const next = trimmed + character;
		if (next.length > maxLength || new TextEncoder().encode(next).length > MAX_BYTES) break;
		trimmed = next;
	}
	return trimmed.length >= 3 ? trimmed : '';
}
