import { ID_MENTION_HERE } from '../constant';
import type { IMarkdownOnMessage, IMessageSendPayload, IStartEndIndex } from '../types';
import { EBacktickType } from '../types/messageLine';
import { findMarkdownBlockLines } from './markdownBlocks';

export const MESSAGE_CHAR_LIMIT = 2048;
export const MESSAGE_CHAR_LIMIT_PRO = 4096;
export const MESSAGE_CHAR_LIMIT_BOT = 4096;
export const MESSAGE_FILE_LIMIT_MULTIPLIER = 3;
export const MESSAGE_MAX_PART_BYTES = 3072;

const MIN_RETRY_TEXT_BYTES = 256;
const MAX_RESPLIT_DEPTH = 3;

const LINK_MARKDOWN_TYPES = new Set<EBacktickType>([
	EBacktickType.LINK,
	EBacktickType.VOICE_LINK,
	EBacktickType.LINKYOUTUBE,
	EBacktickType.LINKFACEBOOK,
	EBacktickType.LINKTIKTOK,
	EBacktickType.OGP_PREVIEW
]);

const CODE_MARKDOWN_TYPES = new Set<EBacktickType>([EBacktickType.TRIPLE, EBacktickType.SINGLE, EBacktickType.PRE, EBacktickType.CODE]);

const EMBED_LINK_MARKDOWN_TYPES = new Set<EBacktickType>([EBacktickType.LINKYOUTUBE, EBacktickType.LINKFACEBOOK, EBacktickType.LINKTIKTOK]);

const HANDLED_PAYLOAD_KEYS = new Set(['t', 'hg', 'ej', 'lk', 'vk', 'mk', 'cvtt', 'mentions']);

export interface MessageTableSpan {
	s: number;
	bodyStart: number;
	e: number;
	pipes: number[];
}

export interface MessageSplitRange {
	start: number;
	end: number;
	header?: { s: number; e: number; rowPrefix?: string };
}

export function getMessageCharLimit({ isPro, isBot }: { isPro?: boolean; isBot?: boolean } = {}): number {
	if (isBot) {
		return MESSAGE_CHAR_LIMIT_BOT;
	}
	if (isPro) {
		return MESSAGE_CHAR_LIMIT_PRO;
	}
	return MESSAGE_CHAR_LIMIT;
}

export function countMessageChars(text: string): number {
	return Array.from(text).length;
}

function codePointUtf8Bytes(code: number): number {
	if (code <= 0x7f) {
		return 1;
	}
	if (code <= 0x7ff) {
		return 2;
	}
	if (code <= 0xffff) {
		return 3;
	}
	return 4;
}

function utf8ByteLength(text: string): number {
	let bytes = 0;
	let idx = 0;
	while (idx < text.length) {
		const code = text.codePointAt(idx);
		if (code === undefined) {
			break;
		}
		bytes += codePointUtf8Bytes(code);
		idx += code > 0xffff ? 2 : 1;
	}
	return bytes;
}

function partJsonBytes<M>(content: IMessageSendPayload, mentions: M[]): number {
	return utf8ByteLength(JSON.stringify({ ...content, mentions }));
}

function utf16IndexWithinLimits(text: string, start: number, limit: number, maxBytes?: number): number {
	const byteLimit = maxBytes !== undefined && Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : undefined;
	let idx = start;
	let count = 0;
	let bytes = 0;
	while (idx < text.length && count < limit) {
		const code = text.codePointAt(idx);
		if (code === undefined) {
			break;
		}
		const charBytes = codePointUtf8Bytes(code);
		if (byteLimit !== undefined && bytes + charBytes > byteLimit) {
			break;
		}
		bytes += charBytes;
		idx += code > 0xffff ? 2 : 1;
		count += 1;
	}
	if (idx === start && start < text.length) {
		const code = text.codePointAt(start);
		idx = start + (code !== undefined && code > 0xffff ? 2 : 1);
	}
	return idx;
}

function findParagraphBreak(text: string, start: number, scanLimit: number): { end: number; next: number } | null {
	let paraEnd = -1;
	let paraNext = -1;
	let i = start + 1;
	while (i <= scanLimit) {
		if (text[i] === '\n') {
			let j = i + 1;
			let foundBlank = false;
			while (j < text.length) {
				let k = j;
				while (k < text.length && (text[k] === ' ' || text[k] === '\t' || text[k] === '\r')) {
					k += 1;
				}
				if (k < text.length && text[k] === '\n') {
					foundBlank = true;
					j = k + 1;
				} else {
					break;
				}
			}
			if (foundBlank) {
				paraEnd = i;
				paraNext = j;
				i = j;
				continue;
			}
		}
		i += 1;
	}
	if (paraEnd === -1) {
		return null;
	}
	return { end: paraEnd, next: paraNext };
}

function findLastMatchBreak(
	text: string,
	start: number,
	scanLimit: number,
	predicate: (ch: string) => boolean
): { end: number; next: number } | null {
	for (let i = scanLimit; i > start; i -= 1) {
		if (predicate(text[i])) {
			return { end: i, next: i + 1 };
		}
	}
	return null;
}

type GraphemeSegmenterCtor = new (
	locales?: string | string[],
	options?: { granularity: 'grapheme' }
) => { segment(input: string): Iterable<{ index: number }> };

function snapToGraphemeBoundary(text: string, start: number, maxEnd: number): number {
	const Segmenter = (Intl as typeof Intl & { Segmenter?: GraphemeSegmenterCtor }).Segmenter;
	if (!Segmenter) {
		return maxEnd;
	}
	const segmenter = new Segmenter(undefined, { granularity: 'grapheme' });
	const slice = text.slice(start, maxEnd + 16);
	let lastBoundary = start;
	for (const segment of segmenter.segment(slice)) {
		const pos = start + segment.index;
		if (pos > maxEnd) {
			break;
		}
		if (pos > start) {
			lastBoundary = pos;
		}
	}
	return lastBoundary > start ? lastBoundary : maxEnd;
}

function findCellPipes(text: string, start: number, end: number, occupied: ReadonlyArray<{ s?: number; e?: number }>): number[] {
	const pipes: number[] = [];
	for (let i = start; i < end; i += 1) {
		if (text[i] === '\\') {
			i += 1;
		} else if (text[i] === '|' && !occupied.some((item) => (item.s ?? 0) <= i && i < (item.e ?? 0))) {
			pipes.push(i);
		}
	}
	return pipes;
}

function findTableSpans(text: string, occupied: ReadonlyArray<{ s?: number; e?: number }>): MessageTableSpan[] {
	if (!text.includes('|')) {
		return [];
	}
	return findMarkdownBlockLines(text, occupied).flatMap((block) => {
		if (block.kind !== 'table') {
			return [];
		}
		const headerEnd = text.indexOf('\n', block.lineStart);
		const delimiterEnd = headerEnd === -1 ? -1 : text.indexOf('\n', headerEnd + 1);
		if (delimiterEnd === -1 || delimiterEnd >= block.lineEnd) {
			return [];
		}
		const bodyStart = delimiterEnd + 1;
		return [{ s: block.lineStart, bodyStart, e: block.lineEnd, pipes: findCellPipes(text, bodyStart, block.lineEnd, occupied) }];
	});
}

function fitsWithinLimits(text: string, start: number, end: number, limit: number, maxBytes?: number): boolean {
	const slice = text.slice(start, end);
	const byteLimit = maxBytes !== undefined && Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : undefined;
	return countMessageChars(slice) <= limit && (byteLimit === undefined || utf8ByteLength(slice) <= byteLimit);
}

function tableRowEnd(text: string, table: MessageTableSpan, rowStart: number): number {
	const newline = text.indexOf('\n', rowStart);
	return newline === -1 || newline > table.e ? table.e : newline;
}

function continuationRowPrefix(text: string, table: MessageTableSpan, start: number): string | undefined {
	const rowStart = text.lastIndexOf('\n', start - 1) + 1;
	const openedCells = table.pipes.filter((pipe) => pipe >= rowStart && pipe < start).length;
	return openedCells > 0 ? `|${' |'.repeat(openedCells - 1)} ` : undefined;
}

function findRepeatableTableHeader(
	text: string,
	tables: ReadonlyArray<MessageTableSpan>,
	start: number,
	limit: number,
	maxBytes?: number
): { span: NonNullable<MessageSplitRange['header']>; chars: number; bytes: number } | undefined {
	if (start === 0) {
		return undefined;
	}
	const table = tables.find((span) => span.bodyStart <= start && start < span.e);
	if (!table) {
		return undefined;
	}
	const atRowStart = text[start - 1] === '\n';
	const rowPrefix = atRowStart ? '' : continuationRowPrefix(text, table, start);
	if (rowPrefix === undefined) {
		return undefined;
	}
	const headerText = text.slice(table.s, table.bodyStart) + rowPrefix;
	const chars = countMessageChars(headerText);
	const bytes = utf8ByteLength(headerText);
	const byteLimit = maxBytes !== undefined && Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : undefined;
	if (chars * 2 > limit || (byteLimit !== undefined && bytes * 2 > byteLimit)) {
		return undefined;
	}
	if (
		atRowStart &&
		!fitsWithinLimits(text, start, tableRowEnd(text, table, start), limit - chars, byteLimit === undefined ? undefined : byteLimit - bytes)
	) {
		return undefined;
	}
	return { span: { s: table.s, e: table.bodyStart, ...(rowPrefix ? { rowPrefix } : {}) }, chars, bytes };
}

function findTableCutBeforeBody(tables: ReadonlyArray<MessageTableSpan>, start: number, end: number): MessageTableSpan | undefined {
	return tables.find((span) => span.s > start && span.s < end && end <= span.bodyStart);
}

function findOversizedFirstRowTable(
	text: string,
	tables: ReadonlyArray<MessageTableSpan>,
	start: number,
	end: number,
	maxEnd: number,
	limit: number,
	maxBytes?: number
): MessageTableSpan | undefined {
	const table = tables.find((span) => span.s === start);
	if (!table || end > table.bodyStart || maxEnd <= table.bodyStart) {
		return undefined;
	}
	return fitsWithinLimits(text, table.bodyStart, tableRowEnd(text, table, table.bodyStart), limit, maxBytes) ? undefined : table;
}

export function splitMessageRanges(
	text: string,
	limit: number,
	atomicRanges: Array<{ s: number; e: number }> = [],
	maxBytes?: number,
	tables: ReadonlyArray<MessageTableSpan> = []
): MessageSplitRange[] {
	if (limit <= 0 || utf16IndexWithinLimits(text, 0, limit, maxBytes) >= text.length) {
		return [{ start: 0, end: text.length }];
	}

	const validAtomic = atomicRanges.filter((range) => range.s >= 0 && range.e > range.s && range.e <= text.length);
	const ranges: MessageSplitRange[] = [];
	let start = 0;

	while (start < text.length) {
		const header = findRepeatableTableHeader(text, tables, start, limit, maxBytes);
		const partHeader = header ? { header: header.span } : {};
		const maxEnd = header
			? utf16IndexWithinLimits(text, start, limit - header.chars, maxBytes === undefined ? undefined : maxBytes - header.bytes)
			: utf16IndexWithinLimits(text, start, limit, maxBytes);
		if (maxEnd >= text.length) {
			if (text.slice(start).trim().length > 0) {
				ranges.push({ start, end: text.length, ...partHeader });
			}
			break;
		}

		const scanLimit = Math.min(maxEnd, text.length - 1);

		const newlineBreak = findParagraphBreak(text, start, scanLimit) ?? findLastMatchBreak(text, start, scanLimit, (ch) => ch === '\n');
		let { end, next } = newlineBreak ??
			findLastMatchBreak(text, start, scanLimit, (ch) => ch === ' ' || ch === '\t') ?? {
				end: -1,
				next: -1
			};

		if (end === -1) {
			end = snapToGraphemeBoundary(text, start, maxEnd);
			next = end;
		}

		if (newlineBreak) {
			while (end > start && text[end - 1] === '\r') {
				end -= 1;
			}
		}

		const oversizedFirstRowTable = findOversizedFirstRowTable(text, tables, start, end, maxEnd, limit, maxBytes);
		if (oversizedFirstRowTable) {
			const rowBreak = findLastMatchBreak(text, oversizedFirstRowTable.bodyStart, scanLimit, (ch) => ch === ' ' || ch === '\t');
			end = rowBreak ? rowBreak.end : snapToGraphemeBoundary(text, start, maxEnd);
			next = rowBreak ? rowBreak.next : end;
		}

		let adjusted = true;
		while (adjusted) {
			adjusted = false;
			let minStart = -1;
			let maxAtomicEnd = -1;

			for (const range of validAtomic) {
				if (range.s < end && end < range.e) {
					if (range.s <= start) {
						if (range.e > maxAtomicEnd) {
							maxAtomicEnd = range.e;
						}
					} else if (minStart === -1 || range.s < minStart) {
						minStart = range.s;
					}
				}
			}

			if (maxAtomicEnd !== -1) {
				end = maxAtomicEnd;
				next = maxAtomicEnd;
				break;
			}

			if (minStart !== -1) {
				end = minStart;
				next = minStart;
				adjusted = true;
			}
		}

		const cutTable = findTableCutBeforeBody(tables, start, end);
		if (cutTable) {
			end = cutTable.s;
			next = cutTable.s;
			while (end > start && (text[end - 1] === '\n' || text[end - 1] === '\r')) {
				end -= 1;
			}
		}

		if (text.slice(start, end).trim().length > 0) {
			ranges.push({ start, end, ...partHeader });
		}
		start = next;
	}

	return ranges;
}

function collectAtomicRanges(items: ReadonlyArray<IStartEndIndex> | undefined, target: Array<{ s: number; e: number }>): void {
	if (!items) {
		return;
	}
	for (const item of items) {
		if (typeof item.s === 'number' && typeof item.e === 'number') {
			target.push({ s: item.s, e: item.e });
		}
	}
}

function shiftAtomicEntities<T extends IStartEndIndex>(items: ReadonlyArray<T> | undefined, start: number, end: number, delta = 0): T[] {
	if (!items || items.length === 0) {
		return [];
	}
	const result: T[] = [];
	for (const item of items) {
		if (typeof item.s === 'number' && typeof item.e === 'number' && item.s >= start && item.e <= end) {
			result.push({
				...item,
				s: item.s - start + delta,
				e: item.e - start + delta
			});
		}
	}
	return result;
}

function sliceMarkdownEntities(items: ReadonlyArray<IMarkdownOnMessage> | undefined, start: number, end: number, delta = 0): IMarkdownOnMessage[] {
	if (!items || items.length === 0) {
		return [];
	}
	const result: IMarkdownOnMessage[] = [];
	for (const item of items) {
		if (typeof item.s !== 'number' || typeof item.e !== 'number') {
			continue;
		}
		if (item.type !== undefined && LINK_MARKDOWN_TYPES.has(item.type)) {
			if (item.s >= start && item.e <= end) {
				result.push({
					...item,
					s: item.s - start + delta,
					e: item.e - start + delta
				});
			}
		} else {
			const clippedStart = Math.max(item.s, start);
			const clippedEnd = Math.min(item.e, end);
			if (clippedEnd > clippedStart) {
				const clipped: IMarkdownOnMessage = {
					...item,
					s: clippedStart - start + delta,
					e: clippedEnd - start + delta
				};
				if (item.type === EBacktickType.PRE && clippedStart > item.s && 'language' in clipped) {
					delete clipped.language;
				}
				result.push(clipped);
			}
		}
	}
	return result;
}

function withoutHereMentions<M>(items: M[]): M[] {
	return items.filter((item) => (item as { user_id?: string }).user_id !== ID_MENTION_HERE);
}

function splitPayloadAtBudget<M extends { s?: number; e?: number }>(
	content: IMessageSendPayload,
	mentions: M[],
	limit: number,
	maxBytes: number,
	textBudget: number | undefined,
	depth: number
): Array<{ content: IMessageSendPayload; mentions: M[] }> {
	const text = content.t ?? '';
	const hasByteLimit = Number.isFinite(maxBytes) && maxBytes > 0;

	const contentWithMentions = content as IMessageSendPayload & { mentions?: M[] };
	const contentMentions = Array.isArray(contentWithMentions.mentions) ? contentWithMentions.mentions : undefined;

	const atomicRanges: Array<{ s: number; e: number }> = [];
	collectAtomicRanges(mentions, atomicRanges);
	collectAtomicRanges(contentMentions, atomicRanges);
	collectAtomicRanges(content.hg, atomicRanges);
	collectAtomicRanges(content.ej, atomicRanges);
	collectAtomicRanges(content.lk, atomicRanges);
	collectAtomicRanges(content.vk, atomicRanges);
	if (content.mk) {
		for (const item of content.mk) {
			if (item.type !== undefined && LINK_MARKDOWN_TYPES.has(item.type) && typeof item.s === 'number' && typeof item.e === 'number') {
				atomicRanges.push({ s: item.s, e: item.e });
			}
		}
	}

	const codeRanges = (content.mk ?? []).filter((item) => item.type !== undefined && CODE_MARKDOWN_TYPES.has(item.type));
	const tables = findTableSpans(text, [...atomicRanges, ...codeRanges]);

	const ranges = splitMessageRanges(text, limit, atomicRanges, textBudget, tables);
	if (ranges.length === 1 && ranges[0].start === 0 && ranges[0].end === text.length) {
		if (!hasByteLimit || depth >= MAX_RESPLIT_DEPTH) {
			return [{ content, mentions }];
		}
		const jsonBytes = partJsonBytes(content, mentions);
		if (jsonBytes <= maxBytes) {
			return [{ content, mentions }];
		}
		const nextBudget = Math.max(MIN_RETRY_TEXT_BYTES, maxBytes - (jsonBytes - utf8ByteLength(text)));
		if (textBudget !== undefined && nextBudget >= textBudget) {
			return [{ content, mentions }];
		}
		return splitPayloadAtBudget(content, mentions, limit, maxBytes, nextBudget, depth + 1);
	}

	const extraFields: Record<string, unknown> = {};
	for (const key of Object.keys(content)) {
		if (!HANDLED_PAYLOAD_KEYS.has(key)) {
			extraFields[key] = (content as Record<string, unknown>)[key];
		}
	}

	const builtParts = ranges.map((range, index) => {
		const headerText = range.header ? text.slice(range.header.s, range.header.e) + (range.header.rowPrefix ?? '') : '';
		const delta = headerText.length;
		const withHeader = <T>(
			pick: (start: number, end: number, offset: number) => T[],
			adaptHeader: (items: T[]) => T[] = (items) => items
		): T[] =>
			range.header
				? [...adaptHeader(pick(range.header.s, range.header.e, 0)), ...pick(range.start, range.end, delta)]
				: pick(range.start, range.end, 0);
		const partText = headerText + text.slice(range.start, range.end);
		const partContent: IMessageSendPayload =
			index === 0
				? {
						...(extraFields as Partial<IMessageSendPayload>),
						t: partText
					}
				: {
						t: partText
					};

		const hg = withHeader((start, end, offset) => shiftAtomicEntities(content.hg, start, end, offset));
		if (hg.length > 0) {
			partContent.hg = hg;
		}

		const ej = withHeader((start, end, offset) => shiftAtomicEntities(content.ej, start, end, offset));
		if (ej.length > 0) {
			partContent.ej = ej;
		}

		const lk = withHeader((start, end, offset) => shiftAtomicEntities(content.lk, start, end, offset));
		if (lk.length > 0) {
			partContent.lk = lk;
		}

		const vk = withHeader((start, end, offset) => shiftAtomicEntities(content.vk, start, end, offset));
		if (vk.length > 0) {
			partContent.vk = vk;
		}

		const mk = withHeader(
			(start, end, offset) => sliceMarkdownEntities(content.mk, start, end, offset),
			(items) =>
				items.map((item) =>
					item.type !== undefined && EMBED_LINK_MARKDOWN_TYPES.has(item.type) ? { ...item, type: EBacktickType.LINK } : item
				)
		);
		if (mk.length > 0) {
			partContent.mk = mk;
		}

		if (content.cvtt !== undefined) {
			partContent.cvtt = content.cvtt;
		}

		if (contentMentions) {
			const shiftedContentMentions = withHeader(
				(start, end, offset) => shiftAtomicEntities(contentMentions, start, end, offset),
				withoutHereMentions
			);
			if (shiftedContentMentions.length > 0) {
				(partContent as IMessageSendPayload & { mentions?: M[] }).mentions = shiftedContentMentions;
			}
		}

		return {
			content: partContent,
			mentions: withHeader((start, end, offset) => shiftAtomicEntities(mentions, start, end, offset), withoutHereMentions)
		};
	});

	if (!hasByteLimit || depth >= MAX_RESPLIT_DEPTH) {
		return builtParts;
	}

	let nextBudget: number | undefined;
	for (const part of builtParts) {
		const jsonBytes = partJsonBytes(part.content, part.mentions);
		if (jsonBytes <= maxBytes) {
			continue;
		}
		const partBudget = Math.max(MIN_RETRY_TEXT_BYTES, maxBytes - (jsonBytes - utf8ByteLength(part.content.t ?? '')));
		nextBudget = nextBudget === undefined ? partBudget : Math.min(nextBudget, partBudget);
	}
	if (nextBudget === undefined || (textBudget !== undefined && nextBudget >= textBudget)) {
		return builtParts;
	}
	return splitPayloadAtBudget(content, mentions, limit, maxBytes, nextBudget, depth + 1);
}

export function splitMessagePayload<M extends { s?: number; e?: number }>(
	content: IMessageSendPayload,
	mentions: M[] | undefined,
	limit: number,
	maxBytes = MESSAGE_MAX_PART_BYTES
): Array<{ content: IMessageSendPayload; mentions: M[] }> {
	const text = content.t ?? '';
	const safeMentions = mentions ?? [];
	const hasByteLimit = Number.isFinite(maxBytes) && maxBytes > 0;

	if (limit <= 0) {
		return [{ content, mentions: safeMentions }];
	}

	if (countMessageChars(text) <= limit && (!hasByteLimit || partJsonBytes(content, safeMentions) <= maxBytes)) {
		return [{ content, mentions: safeMentions }];
	}

	return splitPayloadAtBudget(content, safeMentions, limit, maxBytes, hasByteLimit ? maxBytes : undefined, 0);
}
