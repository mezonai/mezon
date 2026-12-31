import { splitCharacters } from './audioMessage';

const MAX_BYTES = 64;
const EDGE_SEPARATORS = /^[_-]+|[_-]+$/g;
const TRAILING_SEPARATORS = /[_-]+$/g;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/gu;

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
	normalized = normalized.replace(EDGE_SEPARATORS, '');
	let trimmed = '';
	for (const character of splitCharacters(normalized)) {
		const next = trimmed + character;
		if (next.length > maxLength || new TextEncoder().encode(next).length > MAX_BYTES) break;
		trimmed = next;
	}
	trimmed = trimmed.replace(EDGE_SEPARATORS, '');
	return (trimmed.match(LETTER_OR_DIGIT)?.length ?? 0) >= 3 ? trimmed : '';
}

export function uniqueEmojiName(name: string, existingNames: Iterable<string | null | undefined>, maxLength = 62): string {
	if (!name) return '';
	const taken = new Set<string>();
	for (const item of existingNames) {
		if (item) {
			taken.add(item.trim().replace(/^:+|:+$/g, ''));
		}
	}
	if (!taken.has(name)) return name;
	for (let n = 2; ; n++) {
		const suffix = `_${n}`;
		const baseLimit = maxLength - suffix.length;
		if (baseLimit <= 0) return '';
		const base = name.slice(0, baseLimit).replace(TRAILING_SEPARATORS, '');
		if (!base) return '';
		const candidate = `${base}${suffix}`;
		if (!taken.has(candidate)) return candidate;
	}
}
