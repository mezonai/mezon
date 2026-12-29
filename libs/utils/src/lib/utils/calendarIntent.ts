import type { ICalendarEventMetadata } from '../types';

export type { ICalendarEventMetadata } from '../types';

export const CALENDAR_EVENT_FIELD = 'cal';

export const MAX_CALENDAR_INTENT_MESSAGE_LENGTH = 1024;
const MAX_TITLE_CHARS = 80;
const MAX_WIRE_TITLE_CHARS = 120;
const MAX_VALID_TIMESTAMP_SECS = 4_102_444_800;
const MAX_EVENT_DURATION_SECS = 366 * 86_400;
const DEFAULT_DURATION_SECS = 3600;
const MIN_FUTURE_LEAD_SECS = 60;
const MAX_COMBINE_GAP_BYTES = 18;
const I32_MIN = -2_147_483_648;
const I32_MAX = 2_147_483_647;

type Period = 'am' | 'noon' | 'pm' | 'evening';

interface Ymd {
	year: number;
	month: number;
	day: number;
}

interface TimeSpec {
	hour: number;
	minute: number;
	minusMinutes?: number;
	period?: Period;
	explicit24h: boolean;
}

interface TimeMatch {
	startB: number;
	endB: number;
	coreStartB: number;
	coreEndB: number;
	start: TimeSpec;
	end?: TimeSpec;
	hasPreposition: boolean;
	isStrongTime: boolean;
	isAmbiguousG: boolean;
}

interface DateMatch {
	startB: number;
	endB: number;
	coreStartB: number;
	coreEndB: number;
	date: Ymd;
	period?: Period;
	explicitFuture: boolean;
	bareNumericSlash: boolean;
}

type RelativeOffset =
	| { kind: 'subday'; startB: number; endB: number; seconds: number }
	| { kind: 'days'; startB: number; endB: number; days: number };

interface CandidateMatch {
	startB: number;
	endB: number;
	removeSpans: Array<[number, number]>;
	startTs: number;
	endTs?: number;
	hasExplicitDate: boolean;
	hasExplicitTime: boolean;
	hasDatePeriod: boolean;
	isStrongTime: boolean;
	isRelativeOffset: boolean;
	isAdjacentPair: boolean;
	sameClausePair: boolean;
	pairGap: number;
	explicitFuture: boolean;
	bareNumericSlash: boolean;
}

export type CalendarExcludedSpan = readonly [number, number] | { s?: number; e?: number };

export interface CalendarDateLabels {
	today: string;
	tomorrow: string;
	yesterday?: string;
}

const DEFAULT_DATE_LABELS: CalendarDateLabels = {
	today: 'Today',
	tomorrow: 'Tomorrow',
	yesterday: 'Yesterday'
};

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

function utf8ByteLength(text: string): number {
	if (utf8Encoder) {
		return utf8Encoder.encode(text).length;
	}
	let bytes = 0;
	for (let i = 0; i < text.length; ) {
		const cp = text.codePointAt(i);
		if (cp === undefined) break;
		bytes += cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
		i += cp > 0xffff ? 2 : 1;
	}
	return bytes;
}

function parseLenientInt(value: unknown): number | undefined {
	if (typeof value === 'number') {
		return Number.isFinite(value) && Number.isInteger(value) ? value : undefined;
	}
	if (typeof value === 'string') {
		const trimmed = value.trim();
		if (!trimmed || !/^-?\d+$/.test(trimmed)) return undefined;
		const parsed = Number(trimmed);
		return Number.isSafeInteger(parsed) ? parsed : undefined;
	}
	return undefined;
}

function parseLenientNonNegativeInt(value: unknown): number | undefined {
	const parsed = parseLenientInt(value);
	return parsed !== undefined && parsed >= 0 ? parsed : undefined;
}

function parseLenientInt32(value: unknown): number | undefined {
	const parsed = parseLenientInt(value);
	return parsed !== undefined && parsed >= I32_MIN && parsed <= I32_MAX ? parsed : undefined;
}

export function normalizeCalendarUnixSeconds(ts: unknown): number {
	const parsed = parseLenientInt(ts);
	if (parsed === undefined || parsed <= 0) {
		return 0;
	}
	if (parsed > 1_000_000_000_000) {
		return Math.trunc(parsed / 1000);
	}
	return parsed;
}

export function isUnsafeControlOrBidi(ch: string): boolean {
	const cp = ch.codePointAt(0);
	if (cp === undefined) return false;
	return (
		(cp >= 0x00 && cp <= 0x1f) ||
		(cp >= 0x7f && cp <= 0x9f) ||
		cp === 0x061c ||
		cp === 0x200e ||
		cp === 0x200f ||
		(cp >= 0x202a && cp <= 0x202e) ||
		(cp >= 0x2066 && cp <= 0x2069)
	);
}

export function stripUnsafeControlAndBidi(raw: string, allowNewlines = false): string {
	let out = '';
	for (const ch of raw) {
		if ((allowNewlines && ch === '\n') || !isUnsafeControlOrBidi(ch)) {
			out += ch;
		}
	}
	return out;
}

function hasUnsafeControlOrBidi(text: string): boolean {
	for (const ch of text) {
		if (isUnsafeControlOrBidi(ch)) return true;
	}
	return false;
}

function countUnicodeChars(text: string): number {
	let count = 0;
	for (const _ch of text) {
		count += 1;
	}
	return count;
}

function isPresentField(value: unknown): boolean {
	if (value === undefined || value === null) return false;
	if (typeof value === 'string' && value.trim() === '') return false;
	if (typeof value === 'string' && parseLenientInt(value) === undefined) return false;
	return true;
}

export function parseCalendarEventMetadata(raw: unknown): ICalendarEventMetadata | null {
	if (!raw || typeof raw !== 'object') return null;
	const candidate = raw as Record<string, unknown>;
	if (typeof candidate.title !== 'string') return null;

	const trimmedTitle = candidate.title.trim();
	if (!trimmedTitle || countUnicodeChars(trimmedTitle) > MAX_WIRE_TITLE_CHARS || hasUnsafeControlOrBidi(trimmedTitle)) {
		return null;
	}

	const start = normalizeCalendarUnixSeconds(candidate.start);
	if (start < 1 || start > MAX_VALID_TIMESTAMP_SECS) {
		return null;
	}

	let end: number | undefined;
	if (isPresentField(candidate.end)) {
		const normalizedEnd = normalizeCalendarUnixSeconds(candidate.end);
		if (normalizedEnd <= start || normalizedEnd > MAX_VALID_TIMESTAMP_SECS || normalizedEnd - start > MAX_EVENT_DURATION_SECS) {
			return null;
		}
		end = normalizedEnd;
	} else if (candidate.end !== undefined && candidate.end !== null && typeof candidate.end !== 'string') {
		return null;
	}

	const repeat = parseLenientInt32(candidate.repeat);
	const s = parseLenientNonNegativeInt(candidate.s);
	const e = parseLenientNonNegativeInt(candidate.e);

	return {
		title: candidate.title,
		start,
		...(end !== undefined ? { end } : {}),
		...(repeat !== undefined ? { repeat } : {}),
		...(s !== undefined ? { s } : {}),
		...(e !== undefined ? { e } : {})
	};
}

export function isValidCalendarEventMetadata(cal: unknown): cal is ICalendarEventMetadata {
	return parseCalendarEventMetadata(cal) !== null;
}

export function getCalendarEventEffectiveEnd(meta: ICalendarEventMetadata): number {
	const start = normalizeCalendarUnixSeconds(meta.start);
	const end = meta.end !== undefined && meta.end !== null ? normalizeCalendarUnixSeconds(meta.end) : 0;
	if (end > start && end <= MAX_VALID_TIMESTAMP_SECS) {
		return end;
	}
	return Math.min(start + DEFAULT_DURATION_SECS, MAX_VALID_TIMESTAMP_SECS);
}

const FOLD_CHAR_MAP: Record<string, string> = {
	à: 'a',
	á: 'a',
	ả: 'a',
	ã: 'a',
	ạ: 'a',
	ă: 'a',
	ằ: 'a',
	ắ: 'a',
	ẳ: 'a',
	ẵ: 'a',
	ặ: 'a',
	â: 'a',
	ầ: 'a',
	ấ: 'a',
	ẩ: 'a',
	ẫ: 'a',
	ậ: 'a',
	À: 'a',
	Á: 'a',
	Ả: 'a',
	Ã: 'a',
	Ạ: 'a',
	Ă: 'a',
	Ằ: 'a',
	Ắ: 'a',
	Ẳ: 'a',
	Ẵ: 'a',
	Ặ: 'a',
	Â: 'a',
	Ầ: 'a',
	Ấ: 'a',
	Ẩ: 'a',
	Ẫ: 'a',
	Ậ: 'a',
	è: 'e',
	é: 'e',
	ẻ: 'e',
	ẽ: 'e',
	ẹ: 'e',
	ê: 'e',
	ề: 'e',
	ế: 'e',
	ể: 'e',
	ễ: 'e',
	ệ: 'e',
	È: 'e',
	É: 'e',
	Ẻ: 'e',
	Ẽ: 'e',
	Ẹ: 'e',
	Ê: 'e',
	Ề: 'e',
	Ế: 'e',
	Ể: 'e',
	Ễ: 'e',
	Ệ: 'e',
	ì: 'i',
	í: 'i',
	ỉ: 'i',
	ĩ: 'i',
	ị: 'i',
	Ì: 'i',
	Í: 'i',
	Ỉ: 'i',
	Ĩ: 'i',
	Ị: 'i',
	ò: 'o',
	ó: 'o',
	ỏ: 'o',
	õ: 'o',
	ọ: 'o',
	ô: 'o',
	ồ: 'o',
	ố: 'o',
	ổ: 'o',
	ỗ: 'o',
	ộ: 'o',
	ơ: 'o',
	ờ: 'o',
	ớ: 'o',
	ở: 'o',
	ỡ: 'o',
	ợ: 'o',
	Ò: 'o',
	Ó: 'o',
	Ỏ: 'o',
	Õ: 'o',
	Ọ: 'o',
	Ô: 'o',
	Ồ: 'o',
	Ố: 'o',
	Ổ: 'o',
	Ỗ: 'o',
	Ộ: 'o',
	Ơ: 'o',
	Ờ: 'o',
	Ớ: 'o',
	Ở: 'o',
	Ỡ: 'o',
	Ợ: 'o',
	ù: 'u',
	ú: 'u',
	ủ: 'u',
	ũ: 'u',
	ụ: 'u',
	ư: 'u',
	ừ: 'u',
	ứ: 'u',
	ử: 'u',
	ữ: 'u',
	ự: 'u',
	Ù: 'u',
	Ú: 'u',
	Ủ: 'u',
	Ũ: 'u',
	Ụ: 'u',
	Ư: 'u',
	Ừ: 'u',
	Ứ: 'u',
	Ử: 'u',
	Ữ: 'u',
	Ự: 'u',
	ỳ: 'y',
	ý: 'y',
	ỷ: 'y',
	ỹ: 'y',
	ỵ: 'y',
	Ỳ: 'y',
	Ý: 'y',
	Ỷ: 'y',
	Ỹ: 'y',
	Ỵ: 'y',
	đ: 'd',
	Đ: 'd'
};

interface FoldedView {
	masked: string;
	folded: string;
	u16Start: number[];
	u16End: number[];
	hasViDiacritics: boolean;
}

function hasVietnameseDiacritics(text: string): boolean {
	for (const ch of text.normalize('NFC')) {
		if (FOLD_CHAR_MAP[ch] !== undefined) {
			return true;
		}
	}
	return false;
}

function buildFoldedView(masked: string): FoldedView {
	let folded = '';
	const u16Start: number[] = [];
	const u16End: number[] = [];
	let lastCharStart = 0;
	let hasLast = false;

	for (let u16Pos = 0; u16Pos < masked.length; ) {
		const cp = masked.codePointAt(u16Pos);
		if (cp === undefined) break;
		const ch = String.fromCodePoint(cp);
		const chU16 = ch.length;

		if (cp >= 0x0300 && cp <= 0x036f) {
			if (hasLast) {
				for (let idx = lastCharStart; idx < u16End.length; idx += 1) {
					u16End[idx] = u16Pos + chU16;
				}
			}
			u16Pos += chU16;
			continue;
		}

		lastCharStart = folded.length;
		hasLast = true;

		let foldedChunk: string;
		if (cp >= 65 && cp <= 90) {
			foldedChunk = String.fromCharCode(cp + 32);
		} else if (cp >= 97 && cp <= 122) {
			foldedChunk = ch;
		} else {
			foldedChunk = FOLD_CHAR_MAP[ch] ?? ch.toLowerCase();
		}

		folded += foldedChunk;
		for (let k = 0; k < foldedChunk.length; k += 1) {
			u16Start.push(u16Pos);
			u16End.push(u16Pos + chU16);
		}

		u16Pos += chU16;
	}

	return { masked, folded, u16Start, u16End, hasViDiacritics: hasVietnameseDiacritics(masked) };
}

function foldedU16Span(view: FoldedView, startB: number, endB: number): [number, number] {
	if (startB >= endB || endB > view.folded.length) {
		return [0, 0];
	}
	return [view.u16Start[startB], view.u16End[endB - 1]];
}

function foldedOrigSlice(view: FoldedView, startB: number, endB: number): string {
	if (startB >= endB || endB > view.folded.length) {
		return '';
	}
	return view.masked.slice(view.u16Start[startB], view.u16End[endB - 1]);
}

function maskExcludedSpans(text: string, excludedSpans: ReadonlyArray<CalendarExcludedSpan>): string {
	const units = new Uint16Array(text.length);
	for (let i = 0; i < text.length; i += 1) {
		units[i] = text.charCodeAt(i);
	}

	let modified = false;
	for (const span of excludedSpans) {
		const rawS = Array.isArray(span) ? span[0] : (span as { s?: number }).s;
		const rawE = Array.isArray(span) ? span[1] : (span as { e?: number }).e;
		if (typeof rawS !== 'number' || typeof rawE !== 'number' || rawS < 0 || rawE <= rawS) {
			continue;
		}
		const start = Math.min(rawS, units.length);
		const end = Math.min(rawE, units.length);
		for (let i = start; i < end; i += 1) {
			if (units[i] !== 0x0a) {
				units[i] = 0x20;
				modified = true;
			}
		}
	}

	let intermediate = text;
	if (modified) {
		const parts: string[] = [];
		const chunkSize = 4096;
		for (let i = 0; i < units.length; i += chunkSize) {
			parts.push(String.fromCharCode(...units.subarray(i, i + chunkSize)));
		}
		intermediate = parts.join('');
	}

	if (!intermediate.includes('http') && !intermediate.includes('HTTP')) {
		return intermediate;
	}

	return intermediate.replace(/https?:\/\/\S+/gi, (match) => ' '.repeat(match.length));
}

const RE_ALPHA = /\p{L}/u;
const RE_ALNUM = /[\p{L}\p{N}]/u;

function charBeforeIndex(text: string, index: number): string {
	if (index <= 0) return '';
	const prevCode = text.charCodeAt(index - 1);
	if (prevCode >= 0xdc00 && prevCode <= 0xdfff && index >= 2) {
		const highCode = text.charCodeAt(index - 2);
		if (highCode >= 0xd800 && highCode <= 0xdbff) {
			return text.slice(index - 2, index);
		}
	}
	return text[index - 1];
}

function charAtIndex(text: string, index: number): string {
	if (index >= text.length) return '';
	const cp = text.codePointAt(index);
	return cp === undefined ? '' : String.fromCodePoint(cp);
}

function isWordBoundary(text: string, start: number, end: number): boolean {
	if (start > 0 && RE_ALNUM.test(charBeforeIndex(text, start))) {
		return false;
	}
	if (end < text.length && RE_ALNUM.test(charAtIndex(text, end))) {
		return false;
	}
	return true;
}

function containsWholePhrase(phrase: string, text: string): boolean {
	let offset = 0;
	for (let pos = text.indexOf(phrase, offset); pos !== -1; pos = text.indexOf(phrase, offset)) {
		const end = pos + phrase.length;
		if (isWordBoundary(text, pos, end)) {
			return true;
		}
		offset = end;
	}
	return false;
}

interface PhraseSpec {
	folded: string;
	accented?: string | readonly string[];
}

function matchesPhraseSpec(view: FoldedView, spec: PhraseSpec, rangeStart = 0, rangeEnd = view.folded.length): boolean {
	const text = view.folded;
	const phrase = spec.folded;
	const allowed = spec.accented === undefined ? [] : Array.isArray(spec.accented) ? spec.accented : [spec.accented];
	let offset = rangeStart;
	for (let pos = text.indexOf(phrase, offset); pos !== -1 && pos + phrase.length <= rangeEnd; pos = text.indexOf(phrase, offset)) {
		const end = pos + phrase.length;
		if (isWordBoundary(text, pos, end)) {
			const origLower = foldedOrigSlice(view, pos, end).normalize('NFC').toLowerCase().replace(/\s+/g, ' ');
			if (spec.accented === undefined) {
				if (origLower === phrase) return true;
			} else if (allowed.includes(origLower) || (!view.hasViDiacritics && origLower === phrase)) {
				return true;
			}
		}
		offset = end;
	}
	return false;
}

const SENSITIVE_PHRASES = ['so tai khoan', 'stk', 'ma otp', 'otp', 'so dien thoai', 'cccd', 'cmnd'];

const PRE_FILTER_KEYWORDS = [
	'mai',
	'mot',
	'nay',
	'tuan',
	'thu',
	'chu',
	'cn',
	'tomorrow',
	'today',
	'tonight',
	'tmr',
	'tmrw',
	'next',
	'monday',
	'mon',
	'tuesday',
	'tue',
	'tues',
	'wednesday',
	'wed',
	'thursday',
	'friday',
	'fri',
	'saturday',
	'sat',
	'sunday',
	'sun',
	'sang',
	'trua',
	'chieu',
	'toi',
	'dem',
	'morning',
	'noon',
	'afternoon',
	'evening'
];

const POSITIVE_KEYWORDS: ReadonlyArray<PhraseSpec> = [
	{ folded: 'hop', accented: 'họp' },
	{ folded: 'meeting' },
	{ folded: 'meet' },
	{ folded: 'sync' },
	{ folded: 'standup' },
	{ folded: 'retro' },
	{ folded: 'review' },
	{ folded: 'demo' },
	{ folded: 'call' },
	{ folded: 'hen', accented: 'hẹn' },
	{ folded: 'nhac', accented: 'nhắc' },
	{ folded: 'deadline' },
	{ folded: 'nop', accented: 'nộp' },
	{ folded: 'gui', accented: 'gửi' },
	{ folded: 'lich', accented: 'lịch' },
	{ folded: 'phong van', accented: 'phỏng vấn' },
	{ folded: 'interview' },
	{ folded: 'sinh nhat', accented: 'sinh nhật' },
	{ folded: 'birthday' },
	{ folded: 'di an', accented: 'đi ăn' },
	{ folded: 'an trua', accented: 'ăn trưa' },
	{ folded: 'an toi', accented: 'ăn tối' },
	{ folded: 'cafe', accented: ['cafe', 'café'] },
	{ folded: 'ca phe', accented: 'cà phê' },
	{ folded: 'coffee' },
	{ folded: 'nhau', accented: 'nhậu' },
	{ folded: 'tiec', accented: 'tiệc' },
	{ folded: 'party' },
	{ folded: 'su kien', accented: 'sự kiện' },
	{ folded: 'event' },
	{ folded: 'remind' },
	{ folded: 'reminder' },
	{ folded: 'schedule' },
	{ folded: 'scheduled' },
	{ folded: 'due' },
	{ folded: 'submit' },
	{ folded: 'deploy' },
	{ folded: 'release' },
	{ folded: 'kickoff' },
	{ folded: 'training' },
	{ folded: 'workshop' },
	{ folded: 'checkin' },
	{ folded: 'check in' },
	{ folded: 'appointment' },
	{ folded: 'kham benh', accented: 'khám bệnh' },
	{ folded: 'flight' },
	{ folded: 'bay' },
	{ folded: 'webinar' },
	{ folded: 'seminar' },
	{ folded: 'onboarding' },
	{ folded: 'brainstorm' },
	{ folded: 'planning' },
	{ folded: 'sprint' },
	{ folded: 'livestream' },
	{ folded: 'di choi', accented: 'đi chơi' },
	{ folded: 'du lich', accented: 'du lịch' },
	{ folded: 'da bong', accented: 'đá bóng' },
	{ folded: 'da banh', accented: 'đá banh' },
	{ folded: 'tap gym', accented: 'tập gym' },
	{ folded: 'gap mat', accented: 'gặp mặt' },
	{ folded: 'gap nhau', accented: 'gặp nhau' },
	{ folded: 'di xem', accented: 'đi xem' }
];

const PAST_NEGATIVE_CUES: ReadonlyArray<PhraseSpec> = [
	{ folded: 'hom qua', accented: 'hôm qua' },
	{ folded: 'yesterday' },
	{ folded: 'tuan truoc', accented: 'tuần trước' },
	{ folded: 'tuan roi', accented: 'tuần rồi' },
	{ folded: 'last week' },
	{ folded: 'thang truoc', accented: 'tháng trước' },
	{ folded: 'last month' },
	{ folded: 'nam ngoai', accented: 'năm ngoái' },
	{ folded: 'last year' },
	{ folded: 'hoi nay', accented: 'hồi nãy' },
	{ folded: 'vua moi', accented: 'vừa mới' },
	{ folded: 'moi xong', accented: 'mới xong' },
	{ folded: 'da xong', accented: 'đã xong' },
	{ folded: 'da hop', accented: 'đã họp' },
	{ folded: 'da gui', accented: 'đã gửi' },
	{ folded: 'da nop', accented: 'đã nộp' },
	{ folded: 'xong roi', accented: 'xong rồi' },
	{ folded: 'sinh nam', accented: 'sinh năm' },
	{ folded: 'ago' }
];

const COST_DURATION_CUES: ReadonlyArray<PhraseSpec> = [
	{ folded: 'mat', accented: 'mất' },
	{ folded: 'ton', accented: 'tốn' },
	{ folded: 'het', accented: 'hết' },
	{ folded: 'doi', accented: 'đợi' },
	{ folded: 'cho', accented: 'chờ' },
	{ folded: 'cach day', accented: 'cách đây' },
	{ folded: 'gia', accented: 'giá' },
	{ folded: 'vnd' },
	{ folded: 'usd' },
	{ folded: 'trieu', accented: 'triệu' }
];

const EN_CANCELLATION_CUES: ReadonlyArray<PhraseSpec> = [
	{ folded: 'cancel' },
	{ folded: 'canceled' },
	{ folded: 'cancelled' },
	{ folded: 'canceling' },
	{ folded: 'cancelling' },
	{ folded: 'postpone' },
	{ folded: 'postponed' },
	{ folded: 'postponing' },
	{ folded: 'call off' },
	{ folded: 'called off' },
	{ folded: 'no meeting' },
	{ folded: 'no standup' },
	{ folded: 'no sync' },
	{ folded: 'no call' },
	{ folded: 'no class' },
	{ folded: 'skip meeting' },
	{ folded: 'skip standup' },
	{ folded: 'skip sync' }
];

const HOLIDAY_LEAVE_FOLLOWING_WORDS = new Set([
	'le',
	'phep',
	'he',
	'tet',
	'dong',
	'mat',
	'trua',
	'ngoi',
	'giai',
	'giua',
	'duong',
	'huu',
	'thai',
	'om',
	'bu',
	'viec'
]);
const HOLIDAY_LEAVE_PRECEDING_WORDS = new Set(['ky', 'ngay', 'phong', 'gio', 'luc', 'cho']);
const UNACCENTED_PERSON_BEFORE_WORDS = new Set([
	'voi',
	'cung',
	'cho',
	'cua',
	'va',
	'hay',
	'hoac',
	'with',
	'anh',
	'a',
	'chi',
	'c',
	'em',
	'e',
	'ban',
	'bac',
	'chu',
	'ong',
	'thay',
	'sep',
	'mr',
	'ms',
	'mrs',
	'team',
	'nhom',
	'nha',
	'ben',
	'phong',
	'gap',
	'goi',
	'call',
	'hen',
	'nhac',
	'gui',
	'hoi',
	'bao',
	'don',
	'chuc',
	'nhat',
	'van',
	'interview',
	'meet',
	'ping',
	'nhan',
	'tim',
	'tra',
	'nho',
	'keu'
]);
const UNACCENTED_PERSON_GO_AFTER_WORDS = new Set(['an', 'choi', 'xem', 'cafe', 'nhau', 'uong', 'lam', 'hoc', 'hop']);

const NEGATED_EVENT_PHRASE_ACCENTED: Record<string, string | readonly string[]> = {
	hop: 'họp',
	hen: 'hẹn',
	nhac: 'nhắc',
	nop: 'nộp',
	gui: 'gửi',
	lich: 'lịch',
	'phong van': 'phỏng vấn',
	'an trua': 'ăn trưa',
	'an toi': 'ăn tối',
	cafe: ['cafe', 'café'],
	'ca phe': 'cà phê',
	nhau: 'nhậu',
	tiec: 'tiệc',
	'su kien': 'sự kiện',
	lam: 'làm',
	hoc: 'học',
	gap: 'gặp',
	choi: 'chơi',
	xem: 'xem',
	'da bong': 'đá bóng',
	'da banh': 'đá banh',
	'tap gym': 'tập gym',
	'kham benh': 'khám bệnh',
	'di an': 'đi ăn',
	'di choi': 'đi chơi',
	'di xem': 'đi xem',
	'du lich': 'du lịch',
	'to chuc': 'tổ chức',
	'dien ra': 'diễn ra'
};

const RE_VI_NEGATED_EVENT =
	/\b(khong|ko)\s+(?:(?:co|can|phai|duoc|di|to\s+chuc|dien\s+ra)\s+)?(hop|meeting|meet|sync|standup|retro|review|demo|call|hen|nhac|nop|gui|lich|phong\s+van|interview|an\s+trua|an\s+toi|cafe|ca\s+phe|coffee|nhau|tiec|party|su\s+kien|event|lam|hoc|gap|choi|xem|da\s+bong|da\s+banh|tap\s+gym|bay|kham\s+benh|deploy|release|training|workshop|livestream|di\s+an|di\s+choi|di\s+xem|du\s+lich|to\s+chuc|dien\s+ra)\b/g;

function prevWordInSpan(folded: string, spanStart: number, pos: number): string {
	const raw = folded.slice(spanStart, pos).trimEnd().split(/\s+/).at(-1) ?? '';
	return raw.replace(/[^a-z0-9]/g, '');
}

function nextWordInSpan(folded: string, pos: number, spanEnd: number): string {
	const raw = folded.slice(pos, spanEnd).trimStart().split(/\s+/)[0] ?? '';
	return raw.replace(/[^a-z0-9]/g, '');
}

function splitClauses(view: FoldedView, protectedStartB: number, protectedEndB: number, includeDiscourseSplits = true): Array<[number, number]> {
	const folded = view.folded;
	const splits: Array<[number, number]> = [];
	const outsideProtected = (s: number, e: number) => e <= protectedStartB || s >= protectedEndB;

	for (let i = 0; i < folded.length; i += 1) {
		const ch = folded[i];
		if (ch === ',' || ch === ';' || ch === '!' || ch === '?' || ch === '\n') {
			if (outsideProtected(i, i + 1)) {
				splits.push([i, i + 1]);
			}
		} else if (ch === '.') {
			const prevDigit = i > 0 && /[0-9]/.test(folded[i - 1]);
			const nextDigit = i + 1 < folded.length && /[0-9]/.test(folded[i + 1]);
			if (!(prevDigit && nextDigit) && outsideProtected(i, i + 1)) {
				splits.push([i, i + 1]);
			}
		}
	}

	for (const m of folded.matchAll(/\s+[-–—]\s+/g)) {
		const s = m.index ?? 0;
		const e = s + m[0].length;
		if (outsideProtected(s, e)) {
			splits.push([s, e]);
		}
	}

	if (includeDiscourseSplits) {
		for (const m of folded.matchAll(/\bxong\b/g)) {
			const s = m.index ?? 0;
			const e = s + m[0].length;
			if (!isWordBoundary(folded, s, e)) continue;
			if (foldedOrigSlice(view, s, e).normalize('NFC').toLowerCase() !== 'xong') continue;
			if ((s >= protectedEndB || s <= protectedStartB) && /\S/.test(folded.slice(e))) {
				splits.push([s, s]);
			}
		}

		for (const m of folded.matchAll(/\bneu\b/g)) {
			const s = m.index ?? 0;
			const e = s + m[0].length;
			if (!isWordBoundary(folded, s, e)) continue;
			const orig = foldedOrigSlice(view, s, e).normalize('NFC').toLowerCase();
			if (orig !== 'nếu' && (view.hasViDiacritics || orig !== 'neu')) continue;
			if ((s >= protectedEndB || s <= protectedStartB) && /\S/.test(folded.slice(e))) {
				splits.push([s, s]);
			}
		}

		for (const m of folded.matchAll(/\b(nhe|nha)\b/g)) {
			const s = m.index ?? 0;
			const e = s + m[0].length;
			if (!isWordBoundary(folded, s, e)) continue;
			const orig = foldedOrigSlice(view, s, e).normalize('NFC').toLowerCase();
			if (orig !== 'nhé' && orig !== 'nhá' && orig !== 'nha' && (view.hasViDiacritics || orig !== 'nhe')) continue;
			if ((e >= protectedEndB || e <= protectedStartB) && /\S/.test(folded.slice(e))) {
				splits.push([e, e]);
			}
		}
	}

	splits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

	const clauses: Array<[number, number]> = [];
	const pushTrimmed = (rawStart: number, rawEnd: number) => {
		let s = rawStart;
		let e = rawEnd;
		while (s < e && /\s/.test(folded[s])) s += 1;
		while (e > s && /\s/.test(folded[e - 1])) e -= 1;
		if (s < e) {
			clauses.push([s, e]);
		}
	};

	let cursor = 0;
	for (const [sepStart, sepEnd] of splits) {
		if (sepStart < cursor) continue;
		pushTrimmed(cursor, sepStart);
		cursor = Math.max(cursor, sepEnd);
	}
	if (cursor < folded.length) {
		pushTrimmed(cursor, folded.length);
	}

	return clauses.length > 0 ? clauses : [[0, folded.length]];
}

function clauseHasEventText(view: FoldedView, clauseStartB: number, clauseEndB: number, candidate: CandidateMatch): boolean {
	const [clauseStartU16, clauseEndU16] = foldedU16Span(view, clauseStartB, clauseEndB);
	if (clauseEndU16 <= clauseStartU16) return false;
	const clauseMasked = view.masked.slice(clauseStartU16, clauseEndU16);
	const localRemoveU16Spans: Array<[number, number]> = [];
	for (const [rsB, reB] of candidate.removeSpans) {
		if (reB <= clauseStartB || rsB >= clauseEndB) continue;
		const [rsU16, reU16] = foldedU16Span(view, Math.max(rsB, clauseStartB), Math.min(reB, clauseEndB));
		const localS = rsU16 - clauseStartU16;
		const localE = reU16 - clauseStartU16;
		if (localE > localS) {
			localRemoveU16Spans.push([localS, localE]);
		}
	}
	return extractCleanTitleOrEmpty(clauseMasked, localRemoveU16Spans).length > 0;
}

function selectEventClauses(view: FoldedView, candidate: CandidateMatch): Array<[number, number]> {
	const clauses = splitClauses(view, candidate.startB, candidate.endB);
	const candidateClauseIdx = clauses.findIndex(([s, e]) => s <= candidate.startB && candidate.endB <= e);
	if (candidateClauseIdx === -1) {
		return [[0, view.folded.length]];
	}

	const candidateClause = clauses[candidateClauseIdx];
	const [cStart, cEnd] = candidateClause;
	if (POSITIVE_KEYWORDS.some((kw) => matchesPhraseSpec(view, kw, cStart, cEnd)) || clauseHasEventText(view, cStart, cEnd, candidate)) {
		return [candidateClause];
	}

	for (let i = candidateClauseIdx + 1; i < clauses.length; i += 1) {
		const [s, e] = clauses[i];
		if (POSITIVE_KEYWORDS.some((kw) => matchesPhraseSpec(view, kw, s, e))) {
			return [candidateClause, clauses[i]];
		}
	}
	for (let i = candidateClauseIdx - 1; i >= 0; i -= 1) {
		const [s, e] = clauses[i];
		if (POSITIVE_KEYWORDS.some((kw) => matchesPhraseSpec(view, kw, s, e))) {
			return [candidateClause, clauses[i]];
		}
	}

	if (candidateClauseIdx + 1 < clauses.length) {
		return [candidateClause, clauses[candidateClauseIdx + 1]];
	}
	if (candidateClauseIdx - 1 >= 0) {
		return [candidateClause, clauses[candidateClauseIdx - 1]];
	}
	return [candidateClause];
}

function hasExplicitCancellationCueInSpan(view: FoldedView, startB: number, endB: number): boolean {
	if (EN_CANCELLATION_CUES.some((cue) => matchesPhraseSpec(view, cue, startB, endB))) {
		return true;
	}

	const folded = view.folded;
	const slice = folded.slice(startB, endB);

	for (const m of slice.matchAll(/\bhuy\b/g)) {
		const absS = startB + (m.index ?? 0);
		const absE = absS + m[0].length;
		const origLower = foldedOrigSlice(view, absS, absE).normalize('NFC').toLowerCase();
		if (origLower === 'hủy' || origLower === 'huỷ') {
			return true;
		}
	}

	for (const m of slice.matchAll(/\bhoan\b/g)) {
		const absS = startB + (m.index ?? 0);
		const absE = absS + m[0].length;
		const origLower = foldedOrigSlice(view, absS, absE).normalize('NFC').toLowerCase();
		if (origLower === 'hoãn') {
			return true;
		}
	}

	for (const m of slice.matchAll(/\bnghi\b/g)) {
		const absS = startB + (m.index ?? 0);
		const absE = absS + m[0].length;
		const origLower = foldedOrigSlice(view, absS, absE).normalize('NFC').toLowerCase();
		if (origLower === 'nghỉ') {
			const prevWord = prevWordInSpan(folded, startB, absS);
			const nextWord = nextWordInSpan(folded, absE, endB);
			if (!HOLIDAY_LEAVE_PRECEDING_WORDS.has(prevWord) && !HOLIDAY_LEAVE_FOLLOWING_WORDS.has(nextWord)) {
				return true;
			}
		}
	}

	if (!view.hasViDiacritics) {
		if (/\b(?:bi|da)\s+(?:huy|hoan)\b/.test(slice)) {
			return true;
		}
		for (const m of slice.matchAll(/\bhuy\s+(?:hop|lich|buoi|cuoc|hen|keo|su\s+kien|call|meeting|sync|demo|review|standup|tiec|nhau|bo)\b/g)) {
			const absS = startB + (m.index ?? 0);
			if (!UNACCENTED_PERSON_BEFORE_WORDS.has(prevWordInSpan(folded, startB, absS))) {
				return true;
			}
		}
		for (const m of slice.matchAll(/\bhuy\s+(di|nhe|nha|roi)\b/g)) {
			const absS = startB + (m.index ?? 0);
			const absE = absS + m[0].length;
			if (UNACCENTED_PERSON_BEFORE_WORDS.has(prevWordInSpan(folded, startB, absS))) {
				continue;
			}
			if (absS > startB && foldedOrigSlice(view, absS, absS + 3)[0] === 'H') {
				continue;
			}
			if (m[1] === 'di' && UNACCENTED_PERSON_GO_AFTER_WORDS.has(nextWordInSpan(folded, absE, endB))) {
				continue;
			}
			return true;
		}
		for (const m of slice.matchAll(/\bnghi\s+(?:hop|lam|hoc|buoi|ca|tap|da|nhe|nha|roi)\b/g)) {
			const absS = startB + (m.index ?? 0);
			if (!UNACCENTED_PERSON_BEFORE_WORDS.has(prevWordInSpan(folded, startB, absS))) {
				return true;
			}
		}
		for (const m of slice.matchAll(/\bhoan\s+(?:hop|lich|buoi|cuoc|su\s+kien|nhe|nha|roi)\b/g)) {
			const absS = startB + (m.index ?? 0);
			if (!UNACCENTED_PERSON_BEFORE_WORDS.has(prevWordInSpan(folded, startB, absS))) {
				return true;
			}
		}
	}

	return false;
}

function hasNegatedEventCueInSpan(view: FoldedView, startB: number, endB: number): boolean {
	const slice = view.folded.slice(startB, endB);

	for (const m of slice.matchAll(RE_VI_NEGATED_EVENT)) {
		const negFolded = m[1];
		const verbFolded = m[2];
		const absS = startB + (m.index ?? 0);
		const negOrig = foldedOrigSlice(view, absS, absS + negFolded.length)
			.normalize('NFC')
			.toLowerCase();
		const negValid = negFolded === 'ko' ? negOrig === 'ko' : negOrig === 'không' || (!view.hasViDiacritics && negOrig === 'khong');
		if (!negValid) continue;

		const verbRel = m[0].lastIndexOf(verbFolded);
		const verbStart = absS + verbRel;
		const verbEnd = verbStart + verbFolded.length;
		const verbOrig = foldedOrigSlice(view, verbStart, verbEnd).normalize('NFC').toLowerCase().replace(/\s+/g, ' ');
		const normalizedKey = verbFolded.replace(/\s+/g, ' ');
		const expectedAccented = NEGATED_EVENT_PHRASE_ACCENTED[normalizedKey];
		let verbMatches = false;
		if (expectedAccented === undefined) {
			verbMatches = verbOrig === normalizedKey;
		} else {
			const allowed = Array.isArray(expectedAccented) ? expectedAccented : [expectedAccented];
			verbMatches = allowed.includes(verbOrig) || (!view.hasViDiacritics && verbOrig === normalizedKey);
		}
		if (!verbMatches) continue;

		if (
			POSITIVE_KEYWORDS.some((kw) => matchesPhraseSpec(view, kw, startB, absS)) &&
			matchesPhraseSpec(view, { folded: 'thi', accented: 'thì' }, verbEnd, endB)
		) {
			continue;
		}
		return true;
	}

	return false;
}

function hasCancellationCue(view: FoldedView, candidate: CandidateMatch): boolean {
	const punctuationClauses = splitClauses(view, candidate.startB, candidate.endB, false);
	if (punctuationClauses.some(([s, e]) => hasExplicitCancellationCueInSpan(view, s, e))) {
		return true;
	}
	return selectEventClauses(view, candidate).some(([s, e]) => hasNegatedEventCueInSpan(view, s, e));
}

const RE_EN_AMPM = /(?:\d\s*|\b)(?:am|pm)\b/;
const RE_URL = /https?:\/\/\S+/gi;
const RE_REL_SUBDAY =
	/(?:(sau|trong)\s+(\d{1,3})\s*(phut|ph|p|gio|tieng|h)(?:\s+nua)?|\b(\d{1,3})\s*(phut|ph|p|gio|tieng|h)\s+nua|\bin\s+(\d{1,3})\s*(minutes?|mins?|hours?|hrs?))\b/g;
const RE_REL_DAYS = /(?:(sau|trong)\s+(\d{1,2})\s*ngay(?:\s+nua)?|\b(\d{1,2})\s*ngay\s+nua|\bin\s+(\d{1,2})\s*days?)\b/g;

const TIME_TOK_PATTERN =
	'(?:\\d{1,2}\\s*:\\s*\\d{2}(?:\\s*(?:am|pm))?|\\d{1,2}\\s*(?:h|g|gio)\\s*kem\\s*\\d{1,2}(?:\\s*(?:phut|ph|p)\\b)?|\\d{1,2}\\s*(?:h|g|gio)(?:\\s*(?:\\d{2}|ruoi))?|\\d{1,2}\\s+ruoi|\\d{1,2}\\s*(?:am|pm))';
const RE_TIME_RANGE = new RegExp(
	`(?:(?<pre_period>sang|trua|chieu|toi|dem|morning|noon|afternoon|evening)\\s+)?\\b(?<t1>(?:${TIME_TOK_PATTERN}|\\d{1,2}))\\s*(?<sep>->|-|–|—|den|toi|to)\\s*(?<t2>${TIME_TOK_PATTERN})(?:\\s+(?<post_period>sang|trua|chieu|toi|dem|am|pm|morning|noon|afternoon|evening))?\\b`,
	'g'
);
const RE_TIME_SINGLE =
	/(?:(?<pre_period>sang|trua|chieu|toi|dem|morning|noon|afternoon|evening)\s+)?(?<core>\d{1,2}\s*:\s*\d{2}(?:\s*(?:am|pm))?|\d{1,2}\s*(?:h|g|gio)\s*kem\s*\d{1,2}(?:\s*(?:phut|ph|p)\b)?|\d{1,2}\s*(?:h|g|gio)\s*(?:\d{2}|ruoi)|\d{1,2}\s*(?:h|g|gio)|\d{1,2}\s+ruoi|\d{1,2}r|\d{1,2}\s*(?:am|pm))(?:\s+(?<post_period>sang|trua|chieu|toi|dem|am|pm|morning|noon|afternoon|evening))?\b/g;

const RE_ISO_DATE = /\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/g;
const RE_SLASH_DATE = /(?:(ngay)\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g;
const RE_DASH_DATE = /(?:(ngay)\s+)?(\d{1,2})-(\d{1,2})(?:-(\d{2,4}))?\b/g;
const RE_VI_LONG_DATE = /\bngay\s+(\d{1,2})(?:\s+thang\s+(\d{1,2})(?:\s+nam\s+(\d{4}))?)?\b/g;

const EN_MONTHS_PATTERN =
	'january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sep|sept|october|oct|november|nov|december|dec';
const RE_EN_MONTH_FIRST = new RegExp(`\\b(?<month>${EN_MONTHS_PATTERN})\\s+(?<day>\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(?<year>\\d{4}))?\\b`, 'g');
const RE_EN_DAY_FIRST = new RegExp(`\\b(?<day>\\d{1,2})(?:st|nd|rd|th)?\\s+(?<month>${EN_MONTHS_PATTERN})(?:,?\\s*(?<year>\\d{4}))?\\b`, 'g');

const RE_VI_WEEKDAY =
	/(?:(?<pre_mod>tuan\s+(?:nay|sau|toi|ke|truoc|roi))\s+)?(?:(?<pre_period>sang|trua|chieu|toi|dem)\s+)?(?<wd>\bthu\s*[2-7]|\bthu\s+(?:hai|ba|tu|nam|sau|bay)\b|\bt[2-7]\b|\bchu\s*nhat|\bcn\b)(?:\s+(?<post_mod>tuan\s+(?:nay|sau|toi|ke|truoc|roi)|vua\s+roi|nay))?\b/g;
const RE_EN_WEEKDAY =
	/(?:(?<pre_mod>this|next|last)\s+)?\b(?<wd>monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat|sunday|sun)\b(?:\s+(?<post_period>morning|noon|afternoon|evening))?(?:\s+(?<post_mod>(?:this|next|last)\s+week))?/g;
const RE_VI_REL_DAY =
	/(?:(?<pre_period>sang|trua|chieu|toi|dem)\s+)?\b(?<day>hom\s+nay|ngay\s+mai|ngay\s+mot|ngay\s+kia|mai|mot|nay)\b(?:\s+(?<post_period>sang|trua|chieu|toi|dem))?/g;
const RE_EN_REL_DAY = /\b(?<day>tomorrow|tmrw|tmr|today|tonight)(?:\s+(?<post_period>morning|noon|afternoon|evening|night))?\b/g;
const RE_PERIOD_ONLY = /\b(sang|trua|chieu|toi|dem|morning|afternoon|evening)\b/g;

const RE_LEADING_GREETING =
	/^(?:(?:mọi\s+người|moi\s+nguoi|cả\s+nhà|ca\s+nha|anh\s+em)(?:\s*(?:ơi|oi))?(?:[\s,!.:-]+|$)|(?:mn|ae|team|everyone|all)\s*(?:ơi|oi|[,!.:-])[\s,!.:-]*|(?:hey|hi|hello)\s+(?:everyone|all|team)[\s,!.:-]*)+/iu;
const RE_TRAILING_PARTICLE =
	/(?:[\s,!.:;-]+(?:nhé|nhe|nha|nhá|nhỉ|nhi|ạ|a|ơi|oi|mọi\s+người|moi\s+nguoi|cả\s+nhà|ca\s+nha|ae|team|please|pls|thanks|thank\s+you)|[\s,!.:;-]+)$/iu;
const RE_TRAILING_PREP =
	/(?:\s+(?:vào\s+lúc|vao\s+luc|vào|vao|lúc|luc|ngày|ngay|từ|tu|đến|den|tới|toi|trước|truoc|at|on|by|before|from|until|till|to))+$/iu;
const RE_LEADING_PREP = /^(?:(?:vào\s+lúc|vao\s+luc|vào|vao|lúc|luc|từ|tu|at|on|by|from)\s+)+/iu;
const RE_RECURRING_IN_TITLE =
	/(?:\s+(?:(?:hàng|hằng)\s+(?:tuần|tháng|năm|ngày)|hang\s+(?:tuan|thang|nam|ngay)|mỗi\s+(?:tuần|tháng|năm|ngày)|moi\s+(?:tuan|thang|nam|ngay)|every\s+(?:week|month|year|weekday|day)|weekly|monthly|annually|yearly))+$/iu;

function hasTemporalHint(folded: string): boolean {
	if (/[0-9]/.test(folded)) {
		return true;
	}
	return PRE_FILTER_KEYWORDS.some((kw) => containsWholePhrase(kw, folded));
}

const ACCENTED_VI_PERIOD_MAP: Record<string, Period> = {
	sáng: 'am',
	trưa: 'noon',
	chiều: 'pm',
	tối: 'evening',
	đêm: 'evening'
};

function parsePeriodToken(foldedTok?: string, origTok?: string, hasViDiacritics = false): Period | undefined {
	if (!foldedTok) return undefined;
	const origLower = (origTok ?? foldedTok).normalize('NFC').toLowerCase();

	switch (foldedTok) {
		case 'morning':
		case 'am':
			return isAsciiOnlyToken(origLower) ? 'am' : undefined;
		case 'noon':
			return isAsciiOnlyToken(origLower) ? 'noon' : undefined;
		case 'afternoon':
		case 'pm':
			return isAsciiOnlyToken(origLower) ? 'pm' : undefined;
		case 'evening':
		case 'tonight':
		case 'night':
			return isAsciiOnlyToken(origLower) ? 'evening' : undefined;
		case 'sang':
		case 'trua':
		case 'chieu':
		case 'toi':
		case 'dem': {
			const exactAccented = ACCENTED_VI_PERIOD_MAP[origLower];
			if (exactAccented) {
				return exactAccented;
			}
			if (hasViDiacritics || origLower !== foldedTok) {
				return undefined;
			}
			if (foldedTok === 'sang') return 'am';
			if (foldedTok === 'trua') return 'noon';
			if (foldedTok === 'chieu') return 'pm';
			return 'evening';
		}
		default:
			return undefined;
	}
}

function isDigitsOnly(str: string): boolean {
	return str.length > 0 && /^\d+$/.test(str);
}

interface ParsedTimeToken {
	spec: TimeSpec;
	isStrongFormat: boolean;
	isAmbiguousG: boolean;
}

function isValidKemWord(view: FoldedView, kemStartB: number): boolean {
	const origKem = foldedOrigSlice(view, kemStartB, kemStartB + 3)
		.normalize('NFC')
		.toLowerCase();
	return origKem === 'kém' || (!view.hasViDiacritics && origKem === 'kem');
}

function kemFallbackPrefixEnd(view: FoldedView, startB: number, endB: number): number | null {
	const raw = view.folded.slice(startB, endB);
	const kemRel = raw.indexOf('kem');
	if (kemRel < 0) return null;
	if (isValidKemWord(view, startB + kemRel)) return null;
	return startB + raw.slice(0, kemRel).trimEnd().length;
}

function parseTimeTokenInView(view: FoldedView, startB: number, endB: number): ParsedTimeToken | null {
	const raw = view.folded.slice(startB, endB);
	const trimLead = raw.length - raw.trimStart().length;
	const trimStartB = startB + trimLead;
	const tok = raw.trim();
	const origTok = foldedOrigSlice(view, startB, endB);
	const hasViDiacritics = view.hasViDiacritics;

	const kemRelInS = tok.indexOf('kem');
	if (kemRelInS !== -1) {
		const beforeKem = tok.slice(0, kemRelInS);
		const afterKem = tok.slice(kemRelInS + 3);
		const beforeTrimmed = beforeKem.trimEnd();
		let hPart: string | undefined;
		let isG = false;
		if (beforeTrimmed.endsWith('gio')) {
			const sepB = trimStartB + beforeTrimmed.length - 3;
			const origSep = foldedOrigSlice(view, sepB, sepB + 3)
				.normalize('NFC')
				.toLowerCase();
			if (origSep !== 'giờ' && (hasViDiacritics || origSep !== 'gio')) return null;
			hPart = beforeTrimmed.slice(0, -3).trim();
		} else if (beforeTrimmed.endsWith('h')) {
			hPart = beforeTrimmed.slice(0, -1).trim();
		} else if (beforeTrimmed.endsWith('g')) {
			const sepB = trimStartB + beforeTrimmed.length - 1;
			if (foldedOrigSlice(view, sepB, sepB + 1) === 'G') return null;
			hPart = beforeTrimmed.slice(0, -1).trim();
			isG = true;
		}
		if (!hPart || !isDigitsOnly(hPart)) return null;
		const h = Number(hPart);
		if (h < 1 || h > 23) return null;

		const kemB = trimStartB + kemRelInS;
		if (!isValidKemWord(view, kemB)) return null;

		const afterLeadWs = afterKem.length - afterKem.trimStart().length;
		const afterTrimB = kemB + 3 + afterLeadWs;
		const afterTrimmed = afterKem.trim();
		const mMatch = afterTrimmed.match(/^(\d{1,2})(.*)$/);
		if (!mMatch) return null;
		const minusMinutes = Number(mMatch[1]);
		if (minusMinutes < 1 || minusMinutes > 59) return null;

		const unitRaw = mMatch[2];
		const unitTrimmed = unitRaw.trim();
		if (unitTrimmed) {
			const unitLeadWs = unitRaw.length - unitRaw.trimStart().length;
			const unitB = afterTrimB + mMatch[1].length + unitLeadWs;
			const origUnit = foldedOrigSlice(view, unitB, unitB + unitTrimmed.length);
			if (unitTrimmed === 'phut') {
				const origLower = origUnit.normalize('NFC').toLowerCase();
				if (origLower !== 'phút' && (hasViDiacritics || origLower !== 'phut')) return null;
			} else if (unitTrimmed === 'ph' || unitTrimmed === 'p') {
				if (!isAsciiOnlyToken(origUnit)) return null;
			} else {
				return null;
			}
		}

		return {
			spec: { hour: h, minute: 0, minusMinutes, explicit24h: h >= 13 },
			isStrongFormat: !isG || h >= 13,
			isAmbiguousG: false
		};
	}

	return parseTimeToken(tok, origTok, hasViDiacritics);
}

function parseTimeToken(tok: string, origTok?: string, hasViDiacritics = false): ParsedTimeToken | null {
	const s = tok.trim();
	const origTrimmed = (origTok ?? s).trim();
	const colonIdx = s.indexOf(':');
	if (colonIdx !== -1) {
		const hStr = s.slice(0, colonIdx).trim();
		const rest = s.slice(colonIdx + 1).trim();
		if (!isDigitsOnly(hStr)) return null;
		const h = Number(hStr);
		let mStr = rest;
		let ampm: Period | undefined;
		if (rest.endsWith('am')) {
			if (!isAsciiOnlyToken(origTrimmed.slice(-2))) return null;
			mStr = rest.slice(0, -2).trim();
			ampm = 'am';
		} else if (rest.endsWith('pm')) {
			if (!isAsciiOnlyToken(origTrimmed.slice(-2))) return null;
			mStr = rest.slice(0, -2).trim();
			ampm = 'pm';
		}
		if (mStr.length !== 2 || !isDigitsOnly(mStr)) return null;
		const m = Number(mStr);
		if (h > 23 || m > 59) return null;
		if (ampm !== undefined && (h < 1 || h > 12)) return null;
		return {
			spec: {
				hour: h,
				minute: m,
				period: ampm,
				explicit24h: ampm === undefined && (h === 0 || h >= 13)
			},
			isStrongFormat: true,
			isAmbiguousG: false
		};
	}

	if (s.endsWith('am')) {
		if (!isAsciiOnlyToken(origTrimmed.slice(-2))) return null;
		const hStr = s.slice(0, -2).trim();
		if (!isDigitsOnly(hStr)) return null;
		const h = Number(hStr);
		if (h < 1 || h > 12) return null;
		return {
			spec: { hour: h, minute: 0, period: 'am', explicit24h: false },
			isStrongFormat: true,
			isAmbiguousG: false
		};
	}

	if (s.endsWith('pm')) {
		if (!isAsciiOnlyToken(origTrimmed.slice(-2))) return null;
		const hStr = s.slice(0, -2).trim();
		if (!isDigitsOnly(hStr)) return null;
		const h = Number(hStr);
		if (h < 1 || h > 12) return null;
		return {
			spec: { hour: h, minute: 0, period: 'pm', explicit24h: false },
			isStrongFormat: true,
			isAmbiguousG: false
		};
	}

	const ruoiMatch = s.match(/^(\d{1,2})\s+ruoi$/);
	if (ruoiMatch) {
		const h = Number(ruoiMatch[1]);
		if (h > 23) return null;
		const origRuoi = origTrimmed.slice(ruoiMatch[1].length).trim().normalize('NFC').toLowerCase();
		if (origRuoi !== 'rưỡi' && (hasViDiacritics || origRuoi !== 'ruoi')) {
			return null;
		}
		return {
			spec: { hour: h, minute: 30, explicit24h: h === 0 || h >= 13 },
			isStrongFormat: true,
			isAmbiguousG: false
		};
	}

	if (s.endsWith('r')) {
		if (!origTrimmed.endsWith('r') && !origTrimmed.endsWith('R')) return null;
		const hStr = s.slice(0, -1).trim();
		if (!isDigitsOnly(hStr)) return null;
		const h = Number(hStr);
		if (h > 23) return null;
		return {
			spec: { hour: h, minute: 30, explicit24h: h === 0 || h >= 13 },
			isStrongFormat: true,
			isAmbiguousG: false
		};
	}

	for (const sep of ['gio', 'h', 'g']) {
		const sepIdx = s.indexOf(sep);
		if (sepIdx === -1) continue;
		const hTrimmed = s.slice(0, sepIdx).trim();
		if (!isDigitsOnly(hTrimmed)) continue;
		const h = Number(hTrimmed);
		if (h > 23) return null;
		const mTrimmed = s.slice(sepIdx + sep.length).trim();

		const origAfterDigits = origTrimmed.slice(hTrimmed.length).trimStart().normalize('NFC').toLowerCase();
		if (sep === 'gio') {
			const origSep = origAfterDigits.slice(0, mTrimmed ? origAfterDigits.length - mTrimmed.length : undefined).trim();
			if (origSep !== 'giờ' && (hasViDiacritics || origSep !== 'gio')) {
				return null;
			}
		} else if (sep === 'g' && !mTrimmed) {
			// Reject uppercase tech abbreviations like "5G", "4G", "3G"
			if (origTrimmed.slice(hTrimmed.length).trimStart()[0] === 'G') {
				return null;
			}
		}

		let m: number;
		if (!mTrimmed) {
			m = 0;
		} else if (mTrimmed === 'ruoi') {
			const sepLen = sep === 'gio' ? 3 : 1;
			const origMinutes = origAfterDigits.slice(sepLen).trim();
			if (origMinutes !== 'rưỡi' && (hasViDiacritics || origMinutes !== 'ruoi')) {
				return null;
			}
			m = 30;
		} else if (mTrimmed.length === 2 && isDigitsOnly(mTrimmed)) {
			m = Number(mTrimmed);
			if (m > 59) return null;
		} else {
			return null;
		}

		const isAmbiguousG = sep === 'g' && !mTrimmed;
		return {
			spec: { hour: h, minute: m, explicit24h: h === 0 || h >= 13 },
			isStrongFormat: !isAmbiguousG && (Boolean(mTrimmed) || h === 0 || h >= 13),
			isAmbiguousG
		};
	}

	return null;
}

function endsWithWordPrefix(prefix: string, token: string): boolean {
	if (!prefix.endsWith(token)) return false;
	const rest = prefix.slice(0, prefix.length - token.length);
	return rest.length === 0 || !RE_ALNUM.test(charBeforeIndex(rest, rest.length));
}

function startsWithWordSuffix(after: string, token: string): boolean {
	if (!after.startsWith(token)) return false;
	const rest = after.slice(token.length);
	return rest.length === 0 || !RE_ALNUM.test(charAtIndex(rest, 0));
}

function hasSchedulePrepositionBefore(folded: string, startB: number): boolean {
	const prefix = folded.slice(0, startB).trimEnd();
	for (const prep of ['vao luc', 'luc', 'vao', 'truoc', 'tu', 'at', 'before', 'by', 'from']) {
		if (endsWithWordPrefix(prefix, prep)) {
			return true;
		}
	}
	return false;
}

function hasAdjacentDurationContext(folded: string, startB: number, endB: number): boolean {
	const before = folded.slice(0, startB).trimEnd();
	for (const cue of ['mat', 'ton', 'het', 'doi', 'cho', 'cach day', 'da', 'vua']) {
		if (endsWithWordPrefix(before, cue)) {
			return true;
		}
	}
	const after = folded.slice(endB).trimStart();
	for (const cue of ['roi', 'truoc', 'ago']) {
		if (startsWithWordSuffix(after, cue)) {
			return true;
		}
	}
	return false;
}

function hasBadNumericNeighbor(folded: string, startB: number, endB: number): boolean {
	if (startB > 0) {
		const prev = charBeforeIndex(folded, startB);
		if (prev === '.' || prev === ':' || prev === '/' || prev === '-' || RE_ALNUM.test(prev)) {
			return true;
		}
	}
	if (endB < folded.length) {
		const next = charAtIndex(folded, endB);
		if (next === '.' || next === ':' || next === '/' || next === '%' || RE_ALNUM.test(next)) {
			return true;
		}
	}
	return false;
}

function hasRTimeContext(folded: string, startB: number): boolean {
	const prefix = folded.slice(0, startB).trimEnd();
	for (const kw of ['luc', 'vao', 'mai', 'nay', 'mot', 'sang', 'trua', 'chieu', 'toi', 'dem', 'cn']) {
		if (endsWithWordPrefix(prefix, kw)) {
			return true;
		}
	}
	const parts = prefix.split(/\s+/);
	const last = parts[parts.length - 1] ?? '';
	if ((last.startsWith('t') && last.length === 2 && /[0-9]/.test(last[1])) || ['2', '3', '4', '5', '6', '7'].includes(last)) {
		return true;
	}
	return false;
}

function prevWordSpanImmediate(text: string, startB: number): [number, number] | null {
	let end = startB;
	while (end > 0 && (text[end - 1] === ' ' || text[end - 1] === '\t')) {
		end -= 1;
	}
	if (end <= 0) return null;
	let start = end;
	while (start > 0 && RE_ALNUM.test(charBeforeIndex(text, start))) {
		const prev = charBeforeIndex(text, start);
		start -= prev.length;
	}
	return start < end ? [start, end] : null;
}

function nextWordSpanImmediate(text: string, endB: number): [number, number] | null {
	let start = endB;
	while (start < text.length && (text[start] === ' ' || text[start] === '\t')) {
		start += 1;
	}
	if (start >= text.length) return null;
	let end = start;
	while (end < text.length && RE_ALNUM.test(charAtIndex(text, end))) {
		const ch = charAtIndex(text, end);
		end += ch.length;
	}
	return end > start ? [start, end] : null;
}

function isSauModifyingPrecedingWord(view: FoldedView, sauStartB: number): boolean {
	const folded = view.folded;
	const prevSpan = prevWordSpanImmediate(folded, sauStartB);
	if (!prevSpan) return false;
	const [ps, pe] = prevSpan;
	const prevFolded = folded.slice(ps, pe);
	const prevOrig = foldedOrigSlice(view, ps, pe).normalize('NFC');
	const prevOrigLower = prevOrig.toLowerCase();
	const hasAccents = view.hasViDiacritics;
	const prevPrevSpan = prevWordSpanImmediate(folded, ps);
	const prevPrevFolded = prevPrevSpan ? folded.slice(prevPrevSpan[0], prevPrevSpan[1]) : '';
	const prevPrevOrigLower = prevPrevSpan ? foldedOrigSlice(view, prevPrevSpan[0], prevPrevSpan[1]).normalize('NFC').toLowerCase() : '';
	const prevPrevIsThu = prevPrevFolded === 'thu' && (prevPrevOrigLower === 'thứ' || (!hasAccents && prevPrevOrigLower === 'thu'));
	const prevPrevIsChu = prevPrevFolded === 'chu' && (prevPrevOrigLower === 'chủ' || (!hasAccents && prevPrevOrigLower === 'chu'));

	switch (prevFolded) {
		case 'tuan':
			return prevOrigLower === 'tuần' || (!hasAccents && prevOrigLower === 'tuan');
		case 'thang':
			return prevOrigLower === 'tháng' || (!hasAccents && prevOrigLower === 'thang');
		case 'nam':
			return prevOrigLower === 'năm' || (!hasAccents && prevOrigLower === 'nam');
		case 'hom':
			return prevOrigLower === 'hôm' || (!hasAccents && prevOrigLower === 'hom');
		case 'ngay':
			return prevOrigLower === 'ngày' || prevOrigLower === 'ngay';
		case 'bua':
			return prevOrigLower === 'bữa' || (!hasAccents && prevOrigLower === 'bua');
		case 'lan':
			return prevOrigLower === 'lần' || (!hasAccents && prevOrigLower === 'lan');
		case 'buoi':
			return prevOrigLower === 'buổi' || (!hasAccents && prevOrigLower === 'buoi');
		case 'dot':
			return prevOrigLower === 'đợt' || (!hasAccents && prevOrigLower === 'dot');
		case 'ky':
			return prevOrigLower === 'kỳ' || prevOrigLower === 'kì' || (!hasAccents && prevOrigLower === 'ky');
		case 'phien':
			return prevOrigLower === 'phiên' || (!hasAccents && prevOrigLower === 'phien');
		case 'ca':
			return prevOrigLower === 'ca';
		case 'sang':
			return prevOrigLower === 'sáng' || (!hasAccents && prevOrigLower === 'sang');
		case 'trua':
			return prevOrigLower === 'trưa' || (!hasAccents && prevOrigLower === 'trua');
		case 'chieu':
			return prevOrigLower === 'chiều' || (!hasAccents && prevOrigLower === 'chieu');
		case 'toi':
			return prevOrigLower === 'tối' || (!hasAccents && prevOrigLower === 'toi');
		case 'dem':
			return prevOrigLower === 'đêm' || (!hasAccents && prevOrigLower === 'dem');
		case 'tu':
			return prevOrigLower === 'từ' || (!hasAccents && prevOrigLower === 'tu') || (prevPrevIsThu && prevOrigLower === 'tư');
		case 't2':
		case 't3':
		case 't4':
		case 't5':
		case 't6':
		case 't7':
		case 'cn':
			return isAsciiOnlyToken(prevOrig);
		case '2':
		case '3':
		case '4':
		case '5':
		case '6':
		case '7':
			return prevPrevIsThu;
		case 'hai':
		case 'ba':
			return prevPrevIsThu && prevOrigLower === prevFolded;
		case 'sau':
			return prevPrevIsThu && (prevOrigLower === 'sáu' || (!hasAccents && prevOrigLower === 'sau'));
		case 'bay':
			return prevPrevIsThu && (prevOrigLower === 'bảy' || prevOrigLower === 'bẩy' || (!hasAccents && prevOrigLower === 'bay'));
		case 'nhat':
			return prevPrevIsChu && (prevOrigLower === 'nhật' || (!hasAccents && prevOrigLower === 'nhat'));
		default:
			return false;
	}
}

function isFollowingClockQualifier(view: FoldedView, endB: number): boolean {
	const nextSpan = nextWordSpanImmediate(view.folded, endB);
	if (!nextSpan) return false;
	const [ns, ne] = nextSpan;
	const nextFolded = view.folded.slice(ns, ne);
	const nextOrig = foldedOrigSlice(view, ns, ne).normalize('NFC');
	const nextOrigLower = nextOrig.toLowerCase();
	const hasAccents = view.hasViDiacritics;
	switch (nextFolded) {
		case 'sang':
			return nextOrigLower === 'sáng' || (!hasAccents && nextOrigLower === 'sang');
		case 'trua':
			return nextOrigLower === 'trưa' || (!hasAccents && nextOrigLower === 'trua');
		case 'chieu':
			return nextOrigLower === 'chiều' || (!hasAccents && nextOrigLower === 'chieu');
		case 'toi':
			return nextOrigLower === 'tối' || (!hasAccents && nextOrigLower === 'toi');
		case 'dem':
			return nextOrigLower === 'đêm' || (!hasAccents && nextOrigLower === 'dem');
		case 'am':
		case 'pm':
			return isAsciiOnlyToken(nextOrig);
		case 'ruoi':
			return nextOrigLower === 'rưỡi' || (!hasAccents && nextOrigLower === 'ruoi');
		case 'kem':
			return nextOrigLower === 'kém' || (!hasAccents && nextOrigLower === 'kem');
		default:
			return false;
	}
}

function isValidRelPrep(view: FoldedView, startB: number, foldedPrep: string): boolean {
	const orig = foldedOrigSlice(view, startB, startB + foldedPrep.length)
		.normalize('NFC')
		.toLowerCase();
	return orig === foldedPrep;
}

function findRelativeOffsets(view: FoldedView): RelativeOffset[] {
	const folded = view.folded;
	const out: RelativeOffset[] = [];

	for (const m of folded.matchAll(RE_REL_SUBDAY)) {
		const s = m.index ?? 0;
		const e = s + m[0].length;
		if (!isWordBoundary(folded, s, e) || hasAdjacentDurationContext(folded, s, e)) {
			continue;
		}
		if (m[1]) {
			if (!isValidRelPrep(view, s, m[1])) continue;
			if (m[1] === 'sau') {
				const unitIsHour = m[3] === 'h' || m[3] === 'gio';
				const endsWithNua = m[0].endsWith('nua');
				if (unitIsHour && !endsWithNua) {
					if (isSauModifyingPrecedingWord(view, s)) continue;
					if (!view.hasViDiacritics) {
						const prevSpan = prevWordSpanImmediate(folded, s);
						if (prevSpan && folded.slice(prevSpan[0], prevSpan[1]) === 'thu') {
							continue;
						}
					}
					if (isFollowingClockQualifier(view, e)) continue;
				}
			}
		}
		const numStr = m[2] ?? m[4] ?? m[6];
		const unit = m[3] ?? m[5] ?? m[7];
		if (!numStr || !unit) continue;
		const n = Number(numStr);
		if (!Number.isInteger(n)) continue;
		const isMinutes = unit.startsWith('p') || unit.startsWith('min');
		if (isMinutes) {
			if (n < 1 || n > 720) continue;
			out.push({ kind: 'subday', startB: s, endB: e, seconds: n * 60 });
		} else {
			if (n < 1 || n > 168) continue;
			out.push({ kind: 'subday', startB: s, endB: e, seconds: n * 3600 });
		}
	}

	for (const m of folded.matchAll(RE_REL_DAYS)) {
		const s = m.index ?? 0;
		const e = s + m[0].length;
		if (!isWordBoundary(folded, s, e) || hasAdjacentDurationContext(folded, s, e)) {
			continue;
		}
		if (m[1] && !isValidRelPrep(view, s, m[1])) {
			continue;
		}
		const numStr = m[2] ?? m[3] ?? m[4];
		if (!numStr) continue;
		const days = Number(numStr);
		if (!Number.isInteger(days) || days < 1 || days > 90) continue;
		out.push({ kind: 'days', startB: s, endB: e, days });
	}

	return out;
}

function rangesOverlap(occupied: ReadonlyArray<[number, number]>, s: number, e: number): boolean {
	return occupied.some(([os, oe]) => os < e && oe > s);
}

function isValidRangeSeparator(foldedSep: string, origSep: string, hasViDiacritics: boolean): boolean {
	const lower = origSep.normalize('NFC').toLowerCase();
	if (foldedSep === 'toi') {
		return lower === 'tới' || (!hasViDiacritics && lower === 'toi');
	}
	if (foldedSep === 'den') {
		return lower === 'đến' || (!hasViDiacritics && lower === 'den');
	}
	if (foldedSep === 'to') {
		return isAsciiOnlyToken(lower);
	}
	return true;
}

const NON_TIME_RUOI_FOLLOWING_WORDS = new Set([
	'tieng',
	'gio',
	'phut',
	'ngay',
	'tuan',
	'thang',
	'nam',
	'trieu',
	'nghin',
	'ngan',
	'tram',
	'kg',
	'km',
	'lit',
	'phan',
	'cai',
	'ly',
	'chen',
	'k'
]);

function hasBareRuoiUnitSuffix(folded: string, coreRaw: string, coreEnd: number): boolean {
	if (!/^\d{1,2}\s+ruoi$/.test(coreRaw.trim())) return false;
	const nextWord =
		folded
			.slice(coreEnd)
			.trimStart()
			.split(/\s+/)[0]
			?.replace(/[^a-z0-9]/g, '') ?? '';
	return NON_TIME_RUOI_FOLLOWING_WORDS.has(nextWord);
}

function applyPeriodToHour(hour: number, period: Period): number {
	if (period === 'am') {
		return hour === 12 ? 0 : hour;
	}
	if (period === 'noon') {
		return hour >= 1 && hour <= 3 ? hour + 12 : hour;
	}
	return hour >= 1 && hour <= 11 ? hour + 12 : hour;
}

function findTimeMatches(view: FoldedView): TimeMatch[] {
	const folded = view.folded;
	const matches: TimeMatch[] = [];
	const occupied: Array<[number, number]> = [];

	for (const m of folded.matchAll(RE_TIME_RANGE)) {
		const full = m[0];
		const s = m.index ?? 0;
		const e = s + full.length;
		const t1Raw = m.groups?.t1;
		const sepRaw = m.groups?.sep;
		const t2Raw = m.groups?.t2;
		if (!t1Raw || !sepRaw || !t2Raw) continue;

		let searchPos = 0;
		let prePeriod: Period | undefined;
		if (m.groups?.pre_period) {
			const preEnd = s + m.groups.pre_period.length;
			prePeriod = parsePeriodToken(m.groups.pre_period, foldedOrigSlice(view, s, preEnd), view.hasViDiacritics);
			searchPos = m.groups.pre_period.length;
		}

		const t1RelStart = full.indexOf(t1Raw, searchPos);
		if (t1RelStart < 0) continue;
		const t1Start = s + t1RelStart;
		const t1End = t1Start + t1Raw.length;
		searchPos = t1RelStart + t1Raw.length;

		const sepRelStart = full.indexOf(sepRaw, searchPos);
		if (sepRelStart < 0) continue;
		const sepStart = s + sepRelStart;
		const sepEnd = sepStart + sepRaw.length;
		if (!isValidRangeSeparator(sepRaw, foldedOrigSlice(view, sepStart, sepEnd), view.hasViDiacritics)) {
			continue;
		}
		searchPos = sepRelStart + sepRaw.length;

		const t2RelStart = full.indexOf(t2Raw, searchPos);
		if (t2RelStart < 0) continue;
		const t2Start = s + t2RelStart;
		let t2End = t2Start + t2Raw.length;
		searchPos = t2RelStart + t2Raw.length;

		let postPeriod: Period | undefined;
		if (m.groups?.post_period) {
			const postRelStart = full.indexOf(m.groups.post_period, searchPos);
			if (postRelStart >= 0) {
				const postStart = s + postRelStart;
				const postEnd = postStart + m.groups.post_period.length;
				postPeriod = parsePeriodToken(m.groups.post_period, foldedOrigSlice(view, postStart, postEnd), view.hasViDiacritics);
			}
		}

		let t2EffectiveRaw = t2Raw;
		const t2FallbackEnd = kemFallbackPrefixEnd(view, t2Start, t2End);
		if (t2FallbackEnd !== null) {
			t2End = t2FallbackEnd;
			t2EffectiveRaw = folded.slice(t2Start, t2End);
			postPeriod = undefined;
		}

		const effectiveStart = prePeriod ? s : t1Start;
		const effectiveEnd = postPeriod ? e : t2End;
		if (hasBadNumericNeighbor(folded, t1Start, t2End) || !isWordBoundary(folded, effectiveStart, effectiveEnd)) {
			continue;
		}
		if (hasBareRuoiUnitSuffix(folded, t2EffectiveRaw, t2End) || hasBareRuoiUnitSuffix(folded, t1Raw, t1End)) {
			continue;
		}

		const t2Parsed = parseTimeTokenInView(view, t2Start, t2End);
		if (!t2Parsed) continue;
		const t2 = t2Parsed.spec;

		let t1 = parseTimeTokenInView(view, t1Start, t1End)?.spec ?? null;
		if (!t1) {
			const t1Trimmed = t1Raw.trim();
			if (!isDigitsOnly(t1Trimmed)) continue;
			const h = Number(t1Trimmed);
			if (h > 23) continue;
			t1 = { hour: h, minute: 0, explicit24h: h === 0 || h >= 13 };
		}

		if (!t1.period) t1.period = prePeriod;
		if (!t2.period) t2.period = postPeriod ?? prePeriod;
		if (t2.period && !t1.period && !t1.explicit24h) {
			const t1M = applyPeriodToHour(t1.hour, t2.period) * 60 + t1.minute - (t1.minusMinutes ?? 0);
			const t2M = applyPeriodToHour(t2.hour, t2.period) * 60 + t2.minute - (t2.minusMinutes ?? 0);
			if (t1M < t2M) {
				t1.period = t2.period;
			}
		}

		occupied.push([effectiveStart, effectiveEnd]);
		matches.push({
			startB: effectiveStart,
			endB: effectiveEnd,
			coreStartB: t1Start,
			coreEndB: t2End,
			start: t1,
			end: t2,
			hasPreposition: hasSchedulePrepositionBefore(folded, effectiveStart),
			isStrongTime: true,
			isAmbiguousG: false
		});
	}

	for (const m of folded.matchAll(RE_TIME_SINGLE)) {
		const full = m[0];
		const s = m.index ?? 0;
		const e = s + full.length;
		let coreStr = m.groups?.core;
		if (!coreStr) continue;

		const prePeriodStr = m.groups?.pre_period;
		const searchFrom = prePeriodStr ? prePeriodStr.length : 0;
		const coreRelStart = full.indexOf(coreStr, searchFrom);
		if (coreRelStart < 0) continue;
		const coreStart = s + coreRelStart;
		let coreEnd = coreStart + coreStr.length;

		let prePeriod: Period | undefined;
		if (prePeriodStr) {
			prePeriod = parsePeriodToken(prePeriodStr, foldedOrigSlice(view, s, s + prePeriodStr.length), view.hasViDiacritics);
		}

		const postPeriodStr = m.groups?.post_period;
		let postPeriod: Period | undefined;
		if (postPeriodStr) {
			const postRelStart = full.indexOf(postPeriodStr, coreRelStart + coreStr.length);
			if (postRelStart >= 0) {
				const postStart = s + postRelStart;
				postPeriod = parsePeriodToken(
					postPeriodStr,
					foldedOrigSlice(view, postStart, postStart + postPeriodStr.length),
					view.hasViDiacritics
				);
			}
		}

		const fallbackEnd = kemFallbackPrefixEnd(view, coreStart, coreEnd);
		if (fallbackEnd !== null) {
			coreEnd = fallbackEnd;
			coreStr = folded.slice(coreStart, coreEnd);
			postPeriod = undefined;
		}

		const effectiveStart = prePeriod ? s : coreStart;
		let effectiveEnd = postPeriod ? e : coreEnd;
		if (postPeriod && prePeriod) {
			const afterPost = folded.slice(e).trimStart();
			if (afterPost.startsWith('nay') || afterPost.startsWith('mai') || afterPost.startsWith('mot')) {
				effectiveEnd = coreEnd;
				postPeriod = undefined;
			}
		}

		if (rangesOverlap(occupied, effectiveStart, effectiveEnd)) continue;
		if (hasBadNumericNeighbor(folded, coreStart, coreEnd) || !isWordBoundary(folded, effectiveStart, effectiveEnd)) continue;
		if (coreStr.endsWith('r') && !hasRTimeContext(folded, coreStart)) continue;
		if (hasBareRuoiUnitSuffix(folded, coreStr, coreEnd)) continue;
		if (hasAdjacentDurationContext(folded, coreStart, coreEnd)) continue;

		const parsed = parseTimeTokenInView(view, coreStart, coreEnd);
		if (!parsed) continue;
		const spec = parsed.spec;

		if (!spec.period) {
			spec.period = postPeriod ?? prePeriod;
		}

		const hasPreposition = hasSchedulePrepositionBefore(folded, effectiveStart);
		const isAmbiguousG = parsed.isAmbiguousG && !spec.period && !hasPreposition;
		const isStrongTime = !isAmbiguousG && (parsed.isStrongFormat || Boolean(spec.period) || hasPreposition);

		occupied.push([effectiveStart, effectiveEnd]);
		matches.push({
			startB: effectiveStart,
			endB: effectiveEnd,
			coreStartB: coreStart,
			coreEndB: coreEnd,
			start: spec,
			hasPreposition,
			isStrongTime,
			isAmbiguousG
		});
	}

	return matches;
}

function makeValidYmd(year: number, month: number, day: number): Ymd | null {
	if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
	if (month < 1 || month > 12 || day < 1 || day > 31) return null;
	const d = new Date(year, month - 1, day, 12, 0, 0, 0);
	if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
		return null;
	}
	return { year, month, day };
}

function compareYmd(a: Ymd, b: Ymd): number {
	if (a.year !== b.year) return a.year - b.year;
	if (a.month !== b.month) return a.month - b.month;
	return a.day - b.day;
}

function addDaysYmd(ymd: Ymd, days: number): Ymd {
	const d = new Date(ymd.year, ymd.month - 1, ymd.day + days, 12, 0, 0, 0);
	return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
}

function isoWeekdayOfYmd(ymd: Ymd): number {
	const jsDay = new Date(ymd.year, ymd.month - 1, ymd.day, 12, 0, 0, 0).getDay();
	return jsDay === 0 ? 7 : jsDay;
}

function resolveOmittedYearDate(month: number, day: number, anchorDate: Ymd, folded: string): Ymd | null {
	const candidate = makeValidYmd(anchorDate.year, month, day);
	if (!candidate) return null;
	if (compareYmd(candidate, anchorDate) < 0) {
		const yearEndCross = anchorDate.month >= 10 && month <= 3;
		const explicitNextYear = containsWholePhrase('nam sau', folded) || containsWholePhrase('next year', folded);
		if (yearEndCross || explicitNextYear) {
			return makeValidYmd(anchorDate.year + 1, month, day);
		}
	}
	return candidate;
}

const EN_MONTH_MAP: Record<string, number> = {
	jan: 1,
	january: 1,
	feb: 2,
	february: 2,
	mar: 3,
	march: 3,
	apr: 4,
	april: 4,
	may: 5,
	jun: 6,
	june: 6,
	jul: 7,
	july: 7,
	aug: 8,
	august: 8,
	sep: 9,
	sept: 9,
	september: 9,
	oct: 10,
	october: 10,
	nov: 11,
	november: 11,
	dec: 12,
	december: 12
};

function parseViWeekdayNum(wd: string): number | undefined {
	const compact = wd.replace(/\s+/g, '');
	switch (compact) {
		case 'thu2':
		case 'thuhai':
		case 't2':
			return 1;
		case 'thu3':
		case 'thuba':
		case 't3':
			return 2;
		case 'thu4':
		case 'thutu':
		case 't4':
			return 3;
		case 'thu5':
		case 'thunam':
		case 't5':
			return 4;
		case 'thu6':
		case 'thusau':
		case 't6':
			return 5;
		case 'thu7':
		case 'thubay':
		case 't7':
			return 6;
		case 'chunhat':
		case 'cn':
			return 7;
		default:
			return undefined;
	}
}

function parseEnWeekdayNum(wd: string): number | undefined {
	switch (wd) {
		case 'mon':
		case 'monday':
			return 1;
		case 'tue':
		case 'tues':
		case 'tuesday':
			return 2;
		case 'wed':
		case 'wednesday':
			return 3;
		case 'thu':
		case 'thur':
		case 'thurs':
		case 'thursday':
			return 4;
		case 'fri':
		case 'friday':
			return 5;
		case 'sat':
		case 'saturday':
			return 6;
		case 'sun':
		case 'sunday':
			return 7;
		default:
			return undefined;
	}
}

function resolveWeekday(anchorDate: Ymd, targetIsoWd: number, nextWeek: boolean): Ymd {
	const anchorWd = isoWeekdayOfYmd(anchorDate);
	if (nextWeek) {
		const daysToNextMonday = 8 - anchorWd;
		return addDaysYmd(anchorDate, daysToNextMonday + (targetIsoWd - 1));
	}
	const delta = targetIsoWd >= anchorWd ? targetIsoWd - anchorWd : 7 - anchorWd + targetIsoWd;
	return addDaysYmd(anchorDate, delta);
}

function resolvePastWeekday(anchorDate: Ymd, targetIsoWd: number, previousWeek: boolean): Ymd {
	const anchorWd = isoWeekdayOfYmd(anchorDate);
	if (previousWeek) {
		const daysToPrevMonday = -(anchorWd + 6);
		return addDaysYmd(anchorDate, daysToPrevMonday + (targetIsoWd - 1));
	}
	const delta = targetIsoWd < anchorWd ? targetIsoWd - anchorWd : targetIsoWd - anchorWd - 7;
	return addDaysYmd(anchorDate, delta);
}

function isAsciiOnlyToken(orig: string): boolean {
	// eslint-disable-next-line no-control-regex
	return /^[\x00-\x7f]*$/.test(orig);
}

function hasEnWeekdayPrepBefore(folded: string, startB: number): boolean {
	const prefix = folded.slice(0, startB).trimEnd();
	return endsWithWordPrefix(prefix, 'on') || endsWithWordPrefix(prefix, 'every');
}

function enShortWeekdaySafe(orig: string, foldedToken: string, hasModifier: boolean, folded: string, startB: number, endB: number): boolean {
	if (!isAsciiOnlyToken(orig)) {
		return false;
	}
	if (['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].includes(foldedToken)) {
		return true;
	}
	const precededByEnPrep = hasEnWeekdayPrepBefore(folded, startB);
	const after = folded.slice(endB).trimStart();
	if (['thu', 'sat', 'mon', 'sun'].includes(foldedToken)) {
		return hasModifier || precededByEnPrep || after.startsWith('at ') || RE_EN_AMPM.test(after);
	}
	const capitalized = orig.length > 0 && orig[0] >= 'A' && orig[0] <= 'Z';
	return hasModifier || capitalized || precededByEnPrep || after.startsWith('at ') || RE_EN_AMPM.test(folded);
}

function isValidNgayWord(origNgay: string, hasViDiacritics: boolean): boolean {
	const lower = origNgay.normalize('NFC').toLowerCase();
	return lower === 'ngày' || (!hasViDiacritics && lower === 'ngay');
}

function isValidViWeekModifier(foldedMod: string, origMod: string, hasViDiacritics: boolean): boolean {
	const lower = origMod.normalize('NFC').toLowerCase();
	switch (foldedMod) {
		case 'nay':
			return lower === 'này' || lower === 'nay';
		case 'tuan nay':
			return lower === 'tuần này' || (!hasViDiacritics && lower === 'tuan nay');
		case 'tuan sau':
			return lower === 'tuần sau' || (!hasViDiacritics && lower === 'tuan sau');
		case 'tuan toi':
			return lower === 'tuần tới' || (!hasViDiacritics && lower === 'tuan toi');
		case 'tuan ke':
			return lower === 'tuần kế' || (!hasViDiacritics && lower === 'tuan ke');
		case 'tuan truoc':
			return lower === 'tuần trước' || (!hasViDiacritics && lower === 'tuan truoc');
		case 'tuan roi':
			return lower === 'tuần rồi' || (!hasViDiacritics && lower === 'tuan roi');
		case 'vua roi':
			return lower === 'vừa rồi' || (!hasViDiacritics && lower === 'vua roi');
		default:
			return false;
	}
}

function isViSpelledWeekdayOrdinal(view: FoldedView, startB: number, endB: number): boolean {
	const folded = view.folded;
	const hasAccents = view.hasViDiacritics;
	const prevSpan = prevWordSpanImmediate(folded, startB);
	if (prevSpan) {
		const [ps, pe] = prevSpan;
		const prevFolded = folded.slice(ps, pe);
		const prevOrigLower = foldedOrigSlice(view, ps, pe).normalize('NFC').toLowerCase();
		let prevIsOrdinalCue = false;
		switch (prevFolded) {
			case 'lan':
				prevIsOrdinalCue = prevOrigLower === 'lần' || (!hasAccents && prevOrigLower === 'lan');
				break;
			case 'buoi':
				prevIsOrdinalCue = prevOrigLower === 'buổi' || (!hasAccents && prevOrigLower === 'buoi');
				break;
			case 'buoc':
				prevIsOrdinalCue = prevOrigLower === 'bước' || (!hasAccents && prevOrigLower === 'buoc');
				break;
			case 'de':
				if (prevOrigLower === 'đề' || (!hasAccents && prevOrigLower === 'de')) {
					const prevPrevSpan = prevWordSpanImmediate(folded, ps);
					if (prevPrevSpan && folded.slice(prevPrevSpan[0], prevPrevSpan[1]) === 'van') {
						const ppOrigLower = foldedOrigSlice(view, prevPrevSpan[0], prevPrevSpan[1]).normalize('NFC').toLowerCase();
						prevIsOrdinalCue = ppOrigLower === 'vấn' || (!hasAccents && ppOrigLower === 'van');
					}
				}
				break;
			default:
				break;
		}
		if (prevIsOrdinalCue) return true;
	}
	const nextSpan = nextWordSpanImmediate(folded, endB);
	if (nextSpan && folded.slice(nextSpan[0], nextSpan[1]) === 'la') {
		const nextOrigLower = foldedOrigSlice(view, nextSpan[0], nextSpan[1]).normalize('NFC').toLowerCase();
		if (nextOrigLower === 'là' || (!hasAccents && nextOrigLower === 'la')) {
			return true;
		}
	}
	return false;
}

function isValidViWeekdayOrig(view: FoldedView, wdStart: number, wdEnd: number, wdStr: string): boolean {
	const prevSpan = prevWordSpanImmediate(view.folded, wdStart);
	if (prevSpan && view.folded.slice(prevSpan[0], prevSpan[1]) === 'doanh') {
		return false;
	}
	const origWd = foldedOrigSlice(view, wdStart, wdEnd);
	if ((wdStr.startsWith('t') && wdStr.length === 2) || wdStr === 'cn') {
		return isAsciiOnlyToken(origWd);
	}
	if (wdStr.startsWith('chu')) {
		return true;
	}
	if (wdStr.startsWith('thu')) {
		const compact = wdStr.replace(/\s+/g, '');
		if (/^thu[2-7]$/.test(compact)) {
			return true;
		}
		if (isViSpelledWeekdayOrdinal(view, wdStart, wdEnd)) {
			return false;
		}
		const origLower = origWd.normalize('NFC').toLowerCase();
		const origParts = origLower.split(/\s+/);
		const foldedParts = wdStr.split(/\s+/);
		if (origParts.length !== 2 || foldedParts.length !== 2) return false;
		const [origThu, origDay] = origParts;
		if (origThu !== 'thứ' && (view.hasViDiacritics || origThu !== 'thu')) {
			return false;
		}
		switch (foldedParts[1]) {
			case 'hai':
				return origDay === 'hai';
			case 'ba':
				return origDay === 'ba';
			case 'tu':
				return origDay === 'tư' || (!view.hasViDiacritics && origDay === 'tu');
			case 'nam':
				return origDay === 'năm' || (!view.hasViDiacritics && origDay === 'nam');
			case 'sau':
				return origDay === 'sáu' || (!view.hasViDiacritics && origDay === 'sau');
			case 'bay':
				return origDay === 'bảy' || origDay === 'bẩy' || (!view.hasViDiacritics && origDay === 'bay');
			default:
				return false;
		}
	}
	return false;
}

function findDateMatches(view: FoldedView, anchorDate: Ymd, relOffsets: ReadonlyArray<RelativeOffset>): DateMatch[] {
	const folded = view.folded;
	const matches: DateMatch[] = [];
	const occupied: Array<[number, number]> = [];

	for (const m of folded.matchAll(RE_ISO_DATE)) {
		const s = m.index ?? 0;
		const e = s + m[0].length;
		if (hasBadNumericNeighbor(folded, s, e)) continue;
		const y = Number(m[1]);
		const mo = Number(m[2]);
		const d = Number(m[3]);
		if (y < 2020 || y > 2100) continue;
		const date = makeValidYmd(y, mo, d);
		if (!date) continue;
		occupied.push([s, e]);
		matches.push({
			startB: s,
			endB: e,
			coreStartB: s,
			coreEndB: e,
			date,
			explicitFuture: compareYmd(date, anchorDate) > 0,
			bareNumericSlash: false
		});
	}

	for (const [re, isSlash] of [
		[RE_SLASH_DATE, true],
		[RE_DASH_DATE, false]
	] as const) {
		for (const m of folded.matchAll(re)) {
			const full = m[0];
			const s = m.index ?? 0;
			const e = s + full.length;
			let effectiveS = s;
			let hasNgay = Boolean(m[1]);
			if (hasNgay && m[1]) {
				const origNgay = foldedOrigSlice(view, s, s + m[1].length);
				if (!isValidNgayWord(origNgay, view.hasViDiacritics)) {
					hasNgay = false;
					const dayRel = full.indexOf(m[2], m[1].length);
					if (dayRel >= 0) {
						effectiveS = s + dayRel;
					}
				}
			}
			if (rangesOverlap(occupied, effectiveS, e)) continue;
			if (hasBadNumericNeighbor(folded, effectiveS, e)) continue;
			const day = Number(m[2]);
			const month = Number(m[3]);
			const yearOpt = m[4] ? Number(m[4]) : undefined;
			if (!isSlash && yearOpt === undefined && !hasNgay) continue;
			let date: Ymd | null;
			if (yearOpt !== undefined) {
				const y = yearOpt < 100 ? 2000 + yearOpt : yearOpt;
				if (y < 2020 || y > 2100) continue;
				date = makeValidYmd(y, month, day);
			} else {
				date = resolveOmittedYearDate(month, day, anchorDate, folded);
			}
			if (!date) continue;
			occupied.push([effectiveS, e]);
			matches.push({
				startB: effectiveS,
				endB: e,
				coreStartB: effectiveS,
				coreEndB: e,
				date,
				explicitFuture: compareYmd(date, anchorDate) > 0,
				bareNumericSlash: isSlash && yearOpt === undefined && !hasNgay
			});
		}
	}

	for (const m of folded.matchAll(RE_VI_LONG_DATE)) {
		const s = m.index ?? 0;
		const e = s + m[0].length;
		if (rangesOverlap(occupied, s, e)) continue;
		if (hasBadNumericNeighbor(folded, s, e)) continue;
		if (!isValidNgayWord(foldedOrigSlice(view, s, s + 4), view.hasViDiacritics)) continue;
		const day = Number(m[1]);
		const month = m[2] ? Number(m[2]) : undefined;
		const year = m[3] ? Number(m[3]) : undefined;
		let date: Ymd | null = null;
		if (year !== undefined && month !== undefined) {
			date = makeValidYmd(year, month, day);
		} else if (year === undefined && month !== undefined) {
			date = resolveOmittedYearDate(month, day, anchorDate, folded);
		} else if (year === undefined && month === undefined) {
			let cand = makeValidYmd(anchorDate.year, anchorDate.month, day);
			if (cand && compareYmd(cand, anchorDate) < 0) {
				const [ny, nm] = anchorDate.month === 12 ? [anchorDate.year + 1, 1] : [anchorDate.year, anchorDate.month + 1];
				cand = makeValidYmd(ny, nm, day);
			}
			date = cand;
		}
		if (!date) continue;
		occupied.push([s, e]);
		matches.push({
			startB: s,
			endB: e,
			coreStartB: s,
			coreEndB: e,
			date,
			explicitFuture: compareYmd(date, anchorDate) > 0,
			bareNumericSlash: false
		});
	}

	for (const re of [RE_EN_MONTH_FIRST, RE_EN_DAY_FIRST]) {
		for (const m of folded.matchAll(re)) {
			const full = m[0];
			const s = m.index ?? 0;
			const e = s + full.length;
			if (rangesOverlap(occupied, s, e)) continue;
			const monthStr = m.groups?.month;
			const dayStr = m.groups?.day;
			if (!monthStr || !dayStr) continue;
			const monthRelStart = full.indexOf(monthStr);
			if (monthRelStart < 0) continue;
			const monthStart = s + monthRelStart;
			const monthEnd = monthStart + monthStr.length;
			if (!m.groups?.year && re === RE_EN_MONTH_FIRST && folded[e] === ':') {
				continue;
			}
			if (monthStr === 'may' && !isAsciiOnlyToken(foldedOrigSlice(view, monthStart, monthEnd))) {
				continue;
			}
			const month = EN_MONTH_MAP[monthStr];
			const day = Number(dayStr);
			if (!month) continue;
			const yearOpt = m.groups?.year ? Number(m.groups.year) : undefined;
			const date = yearOpt !== undefined ? makeValidYmd(yearOpt, month, day) : resolveOmittedYearDate(month, day, anchorDate, folded);
			if (!date) continue;
			occupied.push([s, e]);
			matches.push({
				startB: s,
				endB: e,
				coreStartB: s,
				coreEndB: e,
				date,
				explicitFuture: compareYmd(date, anchorDate) > 0,
				bareNumericSlash: false
			});
		}
	}

	for (const m of folded.matchAll(RE_VI_WEEKDAY)) {
		const full = m[0];
		const s = m.index ?? 0;
		const e = s + full.length;
		const wdStr = m.groups?.wd;
		if (!wdStr) continue;

		let searchFrom = 0;
		let preModStart: number | undefined;
		let preMod: string | undefined;
		if (m.groups?.pre_mod) {
			const rel = full.indexOf(m.groups.pre_mod, searchFrom);
			if (rel >= 0) {
				preModStart = s + rel;
				const preModEnd = preModStart + m.groups.pre_mod.length;
				if (isValidViWeekModifier(m.groups.pre_mod, foldedOrigSlice(view, preModStart, preModEnd), view.hasViDiacritics)) {
					preMod = m.groups.pre_mod;
				}
				searchFrom = rel + m.groups.pre_mod.length;
			}
		}

		let prePeriodStart: number | undefined;
		let period: Period | undefined;
		if (m.groups?.pre_period) {
			const rel = full.indexOf(m.groups.pre_period, searchFrom);
			if (rel >= 0) {
				prePeriodStart = s + rel;
				const prePeriodEnd = prePeriodStart + m.groups.pre_period.length;
				period = parsePeriodToken(m.groups.pre_period, foldedOrigSlice(view, prePeriodStart, prePeriodEnd), view.hasViDiacritics);
				searchFrom = rel + m.groups.pre_period.length;
			}
		}

		const wdRelStart = full.indexOf(wdStr, searchFrom);
		if (wdRelStart < 0) continue;
		const wdStart = s + wdRelStart;
		const wdEnd = wdStart + wdStr.length;

		let postMod: string | undefined;
		if (m.groups?.post_mod) {
			const postRel = full.indexOf(m.groups.post_mod, wdRelStart + wdStr.length);
			if (postRel >= 0) {
				const postStart = s + postRel;
				const postEnd = postStart + m.groups.post_mod.length;
				if (isValidViWeekModifier(m.groups.post_mod, foldedOrigSlice(view, postStart, postEnd), view.hasViDiacritics)) {
					postMod = m.groups.post_mod;
				}
			}
		}

		// If pre_period was rejected (e.g. "tôi thứ 6"), drop any pre_mod before it as well
		if (m.groups?.pre_period && !period) {
			preMod = undefined;
		}
		const effectiveStart = preMod && preModStart !== undefined ? preModStart : period && prePeriodStart !== undefined ? prePeriodStart : wdStart;
		const effectiveEnd = postMod ? e : wdEnd;

		if (rangesOverlap(occupied, effectiveStart, effectiveEnd)) continue;
		if (!isWordBoundary(folded, effectiveStart, effectiveEnd)) continue;

		if (!isValidViWeekdayOrig(view, wdStart, wdEnd, wdStr)) {
			continue;
		}

		const targetWd = parseViWeekdayNum(wdStr);
		if (!targetWd) continue;
		const modText = postMod ?? preMod;
		const isPastMod = modText === 'tuan truoc' || modText === 'tuan roi' || modText === 'vua roi';
		const nextWeek = modText !== undefined && !isPastMod && !modText.endsWith('nay');
		const date = isPastMod ? resolvePastWeekday(anchorDate, targetWd, modText !== 'vua roi') : resolveWeekday(anchorDate, targetWd, nextWeek);
		occupied.push([effectiveStart, effectiveEnd]);
		matches.push({
			startB: effectiveStart,
			endB: effectiveEnd,
			coreStartB: period ? wdStart : effectiveStart,
			coreEndB: effectiveEnd,
			date,
			period,
			explicitFuture: nextWeek,
			bareNumericSlash: false
		});
	}

	for (const m of folded.matchAll(RE_EN_WEEKDAY)) {
		const full = m[0];
		const s = m.index ?? 0;
		const e = s + full.length;
		const wdStr = m.groups?.wd;
		if (!wdStr) continue;
		const searchFrom = m.groups?.pre_mod ? m.groups.pre_mod.length : 0;
		const wdRelStart = full.indexOf(wdStr, searchFrom);
		if (wdRelStart < 0) continue;
		const wdStart = s + wdRelStart;
		const wdEnd = wdStart + wdStr.length;

		let period: Period | undefined;
		if (m.groups?.post_period) {
			const postRel = full.indexOf(m.groups.post_period, wdRelStart + wdStr.length);
			if (postRel >= 0) {
				const postStart = s + postRel;
				period = parsePeriodToken(
					m.groups.post_period,
					foldedOrigSlice(view, postStart, postStart + m.groups.post_period.length),
					view.hasViDiacritics
				);
			}
		}

		const rejectedPostPeriod = Boolean(m.groups?.post_period && !period);
		const effectiveEnd = rejectedPostPeriod ? wdEnd : e;
		if (rangesOverlap(occupied, s, effectiveEnd)) continue;

		const modText = m.groups?.pre_mod ?? (rejectedPostPeriod ? undefined : m.groups?.post_mod);
		const origWd = foldedOrigSlice(view, wdStart, wdEnd);
		if (!enShortWeekdaySafe(origWd, wdStr, modText !== undefined, folded, s, effectiveEnd)) {
			continue;
		}
		const targetWd = parseEnWeekdayNum(wdStr);
		if (!targetWd) continue;
		const isLastMod = modText !== undefined && modText.startsWith('last');
		const nextWeek = modText !== undefined && modText.startsWith('next');
		const date = isLastMod ? resolvePastWeekday(anchorDate, targetWd, modText === 'last week') : resolveWeekday(anchorDate, targetWd, nextWeek);
		occupied.push([s, effectiveEnd]);
		matches.push({
			startB: s,
			endB: effectiveEnd,
			coreStartB: s,
			coreEndB: period && !m.groups?.post_mod ? wdEnd : effectiveEnd,
			date,
			period,
			explicitFuture: nextWeek,
			bareNumericSlash: false
		});
	}

	for (const m of folded.matchAll(RE_VI_REL_DAY)) {
		const full = m[0];
		const s = m.index ?? 0;
		const e = s + full.length;
		const dayKey = m.groups?.day;
		if (!dayKey) continue;
		const searchFrom = m.groups?.pre_period ? m.groups.pre_period.length : 0;
		const dayRelStart = full.indexOf(dayKey, searchFrom);
		if (dayRelStart < 0) continue;
		const dayStart = s + dayRelStart;
		const dayEnd = dayStart + dayKey.length;

		let prePeriod: Period | undefined;
		if (m.groups?.pre_period) {
			prePeriod = parsePeriodToken(m.groups.pre_period, foldedOrigSlice(view, s, s + m.groups.pre_period.length), view.hasViDiacritics);
		}

		let postPeriod: Period | undefined;
		if (m.groups?.post_period) {
			const postRel = full.indexOf(m.groups.post_period, dayRelStart + dayKey.length);
			if (postRel >= 0) {
				const postStart = s + postRel;
				postPeriod = parsePeriodToken(
					m.groups.post_period,
					foldedOrigSlice(view, postStart, postStart + m.groups.post_period.length),
					view.hasViDiacritics
				);
			}
		}

		const effectiveStart = prePeriod ? s : dayStart;
		const effectiveEnd = postPeriod ? e : dayEnd;
		if (rangesOverlap(occupied, effectiveStart, effectiveEnd)) continue;
		if (!isWordBoundary(folded, effectiveStart, effectiveEnd)) continue;

		const origDay = foldedOrigSlice(view, dayStart, dayEnd);
		const origLower = origDay.normalize('NFC').toLowerCase();

		let offsetDays: number;
		if (dayKey === 'hom nay') {
			if (origLower !== 'hôm nay' && (view.hasViDiacritics || origLower !== 'hom nay')) continue;
			offsetDays = 0;
		} else if (dayKey === 'nay') {
			if (!prePeriod || origLower !== 'nay') continue;
			offsetDays = 0;
		} else if (dayKey === 'ngay mai') {
			if (origLower !== 'ngày mai' && (view.hasViDiacritics || origLower !== 'ngay mai')) continue;
			offsetDays = 1;
		} else if (dayKey === 'mai') {
			if (origLower !== 'mai') continue;
			const before = folded.slice(0, dayStart).trimEnd();
			const after = folded.slice(dayEnd).trimStart();
			if (before.endsWith('tuong') || after.startsWith('moi') || after.startsWith('mai')) {
				continue;
			}
			offsetDays = 1;
		} else if (dayKey === 'ngay mot') {
			if (origLower !== 'ngày mốt' && (view.hasViDiacritics || origLower !== 'ngay mot')) continue;
			offsetDays = 2;
		} else if (dayKey === 'ngay kia') {
			if (origLower !== 'ngày kia' && (view.hasViDiacritics || origLower !== 'ngay kia')) continue;
			offsetDays = 2;
		} else if (dayKey === 'mot') {
			if (origLower !== 'mốt' && (view.hasViDiacritics || origLower !== 'mot' || !prePeriod)) continue;
			offsetDays = 2;
		} else {
			continue;
		}

		occupied.push([effectiveStart, effectiveEnd]);
		matches.push({
			startB: effectiveStart,
			endB: effectiveEnd,
			coreStartB: dayStart,
			coreEndB: dayEnd,
			date: addDaysYmd(anchorDate, offsetDays),
			period: prePeriod ?? postPeriod,
			explicitFuture: offsetDays > 0,
			bareNumericSlash: false
		});
	}

	for (const m of folded.matchAll(RE_EN_REL_DAY)) {
		const full = m[0];
		const s = m.index ?? 0;
		const e = s + full.length;
		const dayKey = m.groups?.day;
		if (!dayKey) continue;
		const coreEnd = s + dayKey.length;

		let postPeriod: Period | undefined;
		if (m.groups?.post_period) {
			const postRel = full.indexOf(m.groups.post_period, dayKey.length);
			if (postRel >= 0) {
				const postStart = s + postRel;
				postPeriod = parsePeriodToken(
					m.groups.post_period,
					foldedOrigSlice(view, postStart, postStart + m.groups.post_period.length),
					view.hasViDiacritics
				);
			}
		}

		const effectiveEnd = m.groups?.post_period && !postPeriod ? coreEnd : e;
		if (rangesOverlap(occupied, s, effectiveEnd)) continue;

		let offsetDays: number;
		let impliedPeriod: Period | undefined;
		if (dayKey === 'tomorrow' || dayKey === 'tmr' || dayKey === 'tmrw') {
			offsetDays = 1;
		} else if (dayKey === 'today') {
			offsetDays = 0;
		} else if (dayKey === 'tonight') {
			offsetDays = 0;
			impliedPeriod = 'evening';
		} else {
			continue;
		}

		occupied.push([s, effectiveEnd]);
		matches.push({
			startB: s,
			endB: effectiveEnd,
			coreStartB: s,
			coreEndB: coreEnd,
			date: addDaysYmd(anchorDate, offsetDays),
			period: postPeriod ?? impliedPeriod,
			explicitFuture: offsetDays > 0,
			bareNumericSlash: false
		});
	}

	for (const off of relOffsets) {
		if (off.kind === 'days' && !rangesOverlap(occupied, off.startB, off.endB)) {
			occupied.push([off.startB, off.endB]);
			matches.push({
				startB: off.startB,
				endB: off.endB,
				coreStartB: off.startB,
				coreEndB: off.endB,
				date: addDaysYmd(anchorDate, off.days),
				explicitFuture: true,
				bareNumericSlash: false
			});
		}
	}

	return matches;
}

function applyMinusMinutes(hour: number, minute: number, minusMinutes = 0): { hour: number; minute: number } {
	if (!minusMinutes) {
		return { hour, minute };
	}
	const total = hour * 60 + minute - minusMinutes;
	const wrapped = ((total % 1440) + 1440) % 1440;
	return { hour: Math.floor(wrapped / 60), minute: wrapped % 60 };
}

function disambiguateHour(spec: TimeSpec, date: Ymd, anchor: Date, anchorYmd: Ymd, fallbackPeriod?: Period): { hour: number; minute: number } | null {
	const minusMinutes = spec.minusMinutes ?? 0;
	if (spec.explicit24h) {
		return applyMinusMinutes(spec.hour, spec.minute, minusMinutes);
	}
	const period = spec.period ?? fallbackPeriod;
	let hour: number;
	if (period === 'am') {
		hour = spec.hour === 12 ? 0 : spec.hour;
	} else if (period === 'noon') {
		hour = spec.hour >= 1 && spec.hour <= 3 ? spec.hour + 12 : spec.hour;
	} else if (period === 'evening') {
		hour = spec.hour === 12 && minusMinutes > 0 ? 0 : spec.hour >= 1 && spec.hour <= 11 ? spec.hour + 12 : spec.hour;
	} else if (period === 'pm') {
		hour = spec.hour >= 1 && spec.hour <= 11 ? spec.hour + 12 : spec.hour;
	} else {
		if (spec.hour >= 1 && spec.hour <= 6) {
			hour = spec.hour + 12;
		} else if (spec.hour >= 7 && spec.hour <= 11 && compareYmd(date, anchorYmd) === 0) {
			const anchorSecOfDay = anchor.getHours() * 3600 + anchor.getMinutes() * 60 + anchor.getSeconds();
			const amHm = applyMinusMinutes(spec.hour, spec.minute, minusMinutes);
			const amSec = amHm.hour * 3600 + amHm.minute * 60;
			const pmHour = spec.hour + 12;
			const pmHm = applyMinusMinutes(pmHour, spec.minute, minusMinutes);
			const pmSec = pmHm.hour * 3600 + pmHm.minute * 60;
			hour = amSec <= anchorSecOfDay && pmHour >= 18 && pmSec > anchorSecOfDay ? pmHour : spec.hour;
		} else {
			hour = spec.hour;
		}
	}
	if (hour < 0 || hour > 23 || spec.minute < 0 || spec.minute > 59) {
		return null;
	}
	return applyMinusMinutes(hour, spec.minute, minusMinutes);
}

function localTimestampSeconds(ymd: Ymd, hour: number, minute: number): number {
	return Math.floor(new Date(ymd.year, ymd.month - 1, ymd.day, hour, minute, 0, 0).getTime() / 1000);
}

function resolveTimeRange(tm: TimeMatch, date: Ymd, anchor: Date, anchorYmd: Ymd, datePeriod?: Period): { startTs: number; endTs?: number } | null {
	const startSpec: TimeSpec = { ...tm.start };
	const endSpec: TimeSpec | undefined = tm.end ? { ...tm.end } : undefined;

	if (endSpec) {
		const resolvedEndPeriod = endSpec.period ?? datePeriod;
		if (!startSpec.period && !startSpec.explicit24h && resolvedEndPeriod) {
			const endTimePreview = disambiguateHour(endSpec, date, anchor, anchorYmd, datePeriod);
			if (!endTimePreview) return null;
			const candStartHm = disambiguateHour({ ...startSpec, period: resolvedEndPeriod }, date, anchor, anchorYmd, datePeriod);
			if (candStartHm && candStartHm.hour * 60 + candStartHm.minute < endTimePreview.hour * 60 + endTimePreview.minute) {
				startSpec.period = resolvedEndPeriod;
			}
		}
	}

	const startHm = disambiguateHour(startSpec, date, anchor, anchorYmd, datePeriod);
	if (!startHm) return null;
	const startTs = localTimestampSeconds(date, startHm.hour, startHm.minute);

	let endTs: number | undefined;
	if (endSpec) {
		if (!endSpec.period && !endSpec.explicit24h && startHm.hour >= 12 && endSpec.hour >= 1 && endSpec.hour <= 11) {
			const pmEnd = applyMinusMinutes(endSpec.hour + 12, endSpec.minute, endSpec.minusMinutes);
			if (pmEnd.hour * 60 + pmEnd.minute > startHm.hour * 60 + startHm.minute) {
				endSpec.period = 'pm';
			}
		}
		const endHm = disambiguateHour(endSpec, date, anchor, anchorYmd, datePeriod);
		if (!endHm) return null;
		const endIsSameOrBefore = endHm.hour * 60 + endHm.minute <= startHm.hour * 60 + startHm.minute;
		const endDate = endIsSameOrBefore ? addDaysYmd(date, 1) : date;
		const rawEndTs = localTimestampSeconds(endDate, endHm.hour, endHm.minute);
		if (rawEndTs > startTs) {
			endTs = rawEndTs;
		}
	}

	return { startTs, endTs };
}

function defaultTimeForPeriod(period?: Period): { hour: number; minute: number } {
	switch (period) {
		case 'am':
			return { hour: 9, minute: 0 };
		case 'noon':
			return { hour: 12, minute: 0 };
		case 'pm':
			return { hour: 14, minute: 0 };
		case 'evening':
			return { hour: 19, minute: 0 };
		default:
			return { hour: 9, minute: 0 };
	}
}

const COMBINABLE_GAP_WORDS = new Set(['luc', 'vao', 'ngay', 'hom', 'at', 'on', 'in', 'the', 'sang', 'trua', 'chieu', 'toi', 'dem']);

function gapIsCombinable(folded: string, aEnd: number, bStart: number): boolean {
	if (bStart < aEnd) return false;
	const gap = folded.slice(aEnd, bStart);
	if (utf8ByteLength(gap) > MAX_COMBINE_GAP_BYTES) return false;
	const words = gap.split(/[\s,]+/).filter(Boolean);
	return words.every((w) => COMBINABLE_GAP_WORDS.has(w));
}

const WEEKLY_REPEAT_CUES: ReadonlyArray<PhraseSpec> = [
	{ folded: 'hang tuan', accented: ['hàng tuần', 'hằng tuần'] },
	{ folded: 'moi tuan', accented: 'mỗi tuần' },
	{ folded: 'weekly' },
	{ folded: 'every week' },
	{ folded: 'hang cn', accented: ['hàng cn', 'hằng cn'] },
	{ folded: 'moi cn', accented: 'mỗi cn' },
	{ folded: 'hang chu nhat', accented: ['hàng chủ nhật', 'hằng chủ nhật'] },
	{ folded: 'moi chu nhat', accented: 'mỗi chủ nhật' },
	{ folded: 'every monday' },
	{ folded: 'every tuesday' },
	{ folded: 'every wednesday' },
	{ folded: 'every thursday' },
	{ folded: 'every friday' },
	{ folded: 'every saturday' },
	{ folded: 'every sunday' }
];

const MONTHLY_REPEAT_CUES: ReadonlyArray<PhraseSpec> = [
	{ folded: 'hang thang', accented: ['hàng tháng', 'hằng tháng'] },
	{ folded: 'moi thang', accented: 'mỗi tháng' },
	{ folded: 'monthly' },
	{ folded: 'every month' }
];

const ANNUALLY_REPEAT_CUES: ReadonlyArray<PhraseSpec> = [
	{ folded: 'hang nam', accented: ['hàng năm', 'hằng năm'] },
	{ folded: 'moi nam', accented: 'mỗi năm' },
	{ folded: 'annually' },
	{ folded: 'yearly' },
	{ folded: 'every year' }
];

const WEEKDAY_REPEAT_CUES: ReadonlyArray<PhraseSpec> = [
	{ folded: 'every weekday' },
	{ folded: 'weekdays' },
	{ folded: 'cac ngay trong tuan', accented: 'các ngày trong tuần' },
	{ folded: 'ngay trong tuan', accented: 'ngày trong tuần' },
	{ folded: 'thu 2 den thu 6', accented: 'thứ 2 đến thứ 6' },
	{ folded: 't2-t6' },
	{ folded: 't2 - t6' }
];

const DAILY_REPEAT_CUES: ReadonlyArray<PhraseSpec> = [
	{ folded: 'moi ngay', accented: 'mỗi ngày' },
	{ folded: 'hang ngay', accented: ['hàng ngày', 'hằng ngày'] },
	{ folded: 'every day' },
	{ folded: 'everyday' },
	{ folded: 'daily' }
];

const RE_WEEKLY_WEEKDAY_REPEAT = /\b(hang|moi)\s+(?:(thu)\s*(?:[2-7]|(hai|ba|tu|nam|sau|bay)\b)|(t)[2-7])\b/g;

function hasWeeklyWeekdayRepeat(view: FoldedView): boolean {
	for (const m of view.folded.matchAll(RE_WEEKLY_WEEKDAY_REPEAT)) {
		const s = m.index ?? 0;
		const e = s + m[0].length;
		if (!isWordBoundary(view.folded, s, e)) continue;
		const prefixFolded = m[1];
		const prefixOrig = foldedOrigSlice(view, s, s + prefixFolded.length)
			.normalize('NFC')
			.toLowerCase();
		const prefixOk =
			prefixFolded === 'hang'
				? prefixOrig === 'hàng' || prefixOrig === 'hằng' || (!view.hasViDiacritics && prefixOrig === 'hang')
				: prefixOrig === 'mỗi' || (!view.hasViDiacritics && prefixOrig === 'moi');
		if (!prefixOk) continue;

		if (m[2]) {
			const thuRel = m[0].indexOf('thu', prefixFolded.length);
			const thuOrig = foldedOrigSlice(view, s + thuRel, s + thuRel + 3)
				.normalize('NFC')
				.toLowerCase();
			if (thuOrig !== 'thứ' && (view.hasViDiacritics || thuOrig !== 'thu')) continue;
			if (m[3]) {
				const dayRel = m[0].indexOf(m[3], thuRel + 3);
				const dayOrig = foldedOrigSlice(view, s + dayRel, s + dayRel + m[3].length)
					.normalize('NFC')
					.toLowerCase();
				const dayOk =
					m[3] === 'hai'
						? dayOrig === 'hai'
						: m[3] === 'ba'
							? dayOrig === 'ba'
							: m[3] === 'tu'
								? dayOrig === 'tư' || (!view.hasViDiacritics && dayOrig === 'tu')
								: m[3] === 'nam'
									? dayOrig === 'năm' || (!view.hasViDiacritics && dayOrig === 'nam')
									: m[3] === 'sau'
										? dayOrig === 'sáu' || (!view.hasViDiacritics && dayOrig === 'sau')
										: dayOrig === 'bảy' || dayOrig === 'bẩy' || (!view.hasViDiacritics && dayOrig === 'bay');
				if (!dayOk) continue;
			}
		} else if (m[4]) {
			const tRel = m[0].indexOf('t', prefixFolded.length);
			if (!isAsciiOnlyToken(foldedOrigSlice(view, s + tRel, s + tRel + 1))) continue;
		}

		return true;
	}
	return false;
}

function detectRepeatType(view: FoldedView): number | undefined {
	if (hasWeeklyWeekdayRepeat(view) || WEEKLY_REPEAT_CUES.some((cue) => matchesPhraseSpec(view, cue))) {
		return 2;
	}
	if (MONTHLY_REPEAT_CUES.some((cue) => matchesPhraseSpec(view, cue))) {
		return 4;
	}
	if (ANNUALLY_REPEAT_CUES.some((cue) => matchesPhraseSpec(view, cue))) {
		return 5;
	}
	if (WEEKDAY_REPEAT_CUES.some((cue) => matchesPhraseSpec(view, cue))) {
		return 6;
	}
	return undefined;
}

function matchesTwoWordAccentedPhraseBefore(view: FoldedView, timeStartB: number, phrase: string, w1Acc: string, w2Acc: string): boolean {
	const prefix = view.folded.slice(0, timeStartB);
	const hasAccents = view.hasViDiacritics;
	const [f1, f2] = phrase.split(' ');
	let offset = 0;
	for (let pos = prefix.indexOf(phrase, offset); pos !== -1; pos = prefix.indexOf(phrase, offset)) {
		const end = pos + phrase.length;
		offset = end;
		if (!isWordBoundary(view.folded, pos, end)) continue;
		const origParts = foldedOrigSlice(view, pos, end).normalize('NFC').toLowerCase().split(/\s+/);
		if (origParts.length !== 2) continue;
		const [o1, o2] = origParts;
		const w1Ok = o1 === w1Acc || (!hasAccents && o1 === f1);
		const w2Ok = o2 === w2Acc || (!hasAccents && o2 === f2);
		if (w1Ok && w2Ok && gapIsCombinable(view.folded, end, timeStartB)) return true;
	}
	return false;
}

const UNRESOLVED_FUTURE_FRAMES: ReadonlyArray<readonly [string, string, string]> = [
	['tuan sau', 'tuần', 'sau'],
	['tuan toi', 'tuần', 'tới'],
	['tuan ke', 'tuần', 'kế'],
	['thang sau', 'tháng', 'sau'],
	['thang toi', 'tháng', 'tới'],
	['thang ke', 'tháng', 'kế'],
	['nam sau', 'năm', 'sau'],
	['nam toi', 'năm', 'tới'],
	['nam ke', 'năm', 'kế'],
	['hom sau', 'hôm', 'sau'],
	['ngay sau', 'ngày', 'sau'],
	['bua sau', 'bữa', 'sau'],
	['lan sau', 'lần', 'sau']
];

function hasUnresolvedFutureDateFrameBefore(view: FoldedView, timeStartB: number): boolean {
	const prefix = view.folded.slice(0, timeStartB);
	for (const [phrase, w1Acc, w2Acc] of UNRESOLVED_FUTURE_FRAMES) {
		if (matchesTwoWordAccentedPhraseBefore(view, timeStartB, phrase, w1Acc, w2Acc)) {
			return true;
		}
	}
	for (const enPhrase of ['next week', 'next month', 'next year']) {
		let offset = 0;
		for (let pos = prefix.indexOf(enPhrase, offset); pos !== -1; pos = prefix.indexOf(enPhrase, offset)) {
			const end = pos + enPhrase.length;
			offset = end;
			if (
				isWordBoundary(view.folded, pos, end) &&
				isAsciiOnlyToken(foldedOrigSlice(view, pos, end)) &&
				gapIsCombinable(view.folded, end, timeStartB)
			) {
				return true;
			}
		}
	}
	return false;
}

function compareCandidateOrder(a: CandidateMatch, b: CandidateMatch): number {
	const aBoth = a.hasExplicitDate && a.hasExplicitTime ? 1 : 0;
	const bBoth = b.hasExplicitDate && b.hasExplicitTime ? 1 : 0;
	if (aBoth !== bBoth) return aBoth - bBoth;

	if (aBoth === 1) {
		const aAdj = a.isAdjacentPair ? 1 : 0;
		const bAdj = b.isAdjacentPair ? 1 : 0;
		if (aAdj !== bAdj) return aAdj - bAdj;

		const aSame = a.sameClausePair ? 1 : 0;
		const bSame = b.sameClausePair ? 1 : 0;
		if (aSame !== bSame) return aSame - bSame;
	}

	const aEnd = a.endTs !== undefined ? 1 : 0;
	const bEnd = b.endTs !== undefined ? 1 : 0;
	if (aEnd !== bEnd) return aEnd - bEnd;

	if (aBoth === 1 && a.pairGap !== b.pairGap) {
		return b.pairGap - a.pairGap;
	}

	const aTime = a.hasExplicitTime ? 1 : 0;
	const bTime = b.hasExplicitTime ? 1 : 0;
	if (aTime !== bTime) return aTime - bTime;

	return a.endB - a.startB - (b.endB - b.startB);
}

function pickBestCandidate(
	view: FoldedView,
	anchor: Date,
	anchorYmd: Ymd,
	dates: ReadonlyArray<DateMatch>,
	times: ReadonlyArray<TimeMatch>,
	relOffsets: ReadonlyArray<RelativeOffset>
): CandidateMatch | null {
	const anchorTs = Math.floor(anchor.getTime() / 1000);
	const candidates: CandidateMatch[] = [];
	const datesPairedWithTime = new Set<number>();
	let combinedBareSlashWithTime = false;

	for (let dIdx = 0; dIdx < dates.length; dIdx += 1) {
		const d = dates[dIdx];
		for (const t of times) {
			const fullOverlaps = d.startB < t.endB && t.startB < d.endB;
			const coresDisjoint = t.coreEndB <= d.coreStartB || d.coreEndB <= t.coreStartB;

			let isAdjacentPair = false;
			let sameClausePair = true;
			let pairGap = 0;
			let removeSpans: Array<[number, number]>;

			if (fullOverlaps) {
				if (!coresDisjoint || d.bareNumericSlash) {
					continue;
				}
				isAdjacentPair = true;
				removeSpans = [[Math.min(d.startB, t.startB), Math.max(d.endB, t.endB)]];
			} else {
				const firstEnd = d.endB <= t.startB ? d.endB : t.endB;
				const secondStart = d.endB <= t.startB ? t.startB : d.startB;
				pairGap = secondStart - firstEnd;

				if (gapIsCombinable(view.folded, firstEnd, secondStart)) {
					isAdjacentPair = true;
					removeSpans = [[Math.min(d.startB, t.startB), Math.max(d.endB, t.endB)]];
				} else if (!d.bareNumericSlash && !t.isAmbiguousG) {
					isAdjacentPair = false;
					sameClausePair = !/[.!?\n;]/.test(view.folded.slice(firstEnd, secondStart));
					removeSpans =
						d.startB < t.startB
							? [
									[d.startB, d.endB],
									[t.startB, t.endB]
								]
							: [
									[t.startB, t.endB],
									[d.startB, d.endB]
								];
				} else {
					continue;
				}
			}

			datesPairedWithTime.add(dIdx);
			if (d.bareNumericSlash) {
				combinedBareSlashWithTime = true;
			}

			const resolved = resolveTimeRange(t, d.date, anchor, anchorYmd, d.period);
			if (resolved && resolved.startTs > anchorTs + MIN_FUTURE_LEAD_SECS) {
				candidates.push({
					startB: Math.min(d.startB, t.startB),
					endB: Math.max(d.endB, t.endB),
					removeSpans,
					startTs: resolved.startTs,
					endTs: resolved.endTs,
					hasExplicitDate: true,
					hasExplicitTime: true,
					hasDatePeriod: Boolean(d.period),
					isStrongTime: true,
					isRelativeOffset: false,
					isAdjacentPair,
					sameClausePair,
					pairGap,
					explicitFuture: d.explicitFuture,
					bareNumericSlash: d.bareNumericSlash
				});
			}
		}
	}

	for (const off of relOffsets) {
		if (off.kind === 'subday') {
			const startTs = anchorTs + off.seconds;
			if (startTs > anchorTs + MIN_FUTURE_LEAD_SECS) {
				candidates.push({
					startB: off.startB,
					endB: off.endB,
					removeSpans: [[off.startB, off.endB]],
					startTs,
					hasExplicitDate: false,
					hasExplicitTime: false,
					hasDatePeriod: false,
					isStrongTime: false,
					isRelativeOffset: true,
					isAdjacentPair: false,
					sameClausePair: true,
					pairGap: 0,
					explicitFuture: true,
					bareNumericSlash: false
				});
			}
		}
	}

	const hasDateContext = dates.some((d) => !d.bareNumericSlash) || combinedBareSlashWithTime;
	if (!hasDateContext) {
		for (const t of times) {
			if (t.isAmbiguousG || hasUnresolvedFutureDateFrameBefore(view, t.startB)) continue;
			const resolved = resolveTimeRange(t, anchorYmd, anchor, anchorYmd, undefined);
			if (resolved && resolved.startTs > anchorTs + MIN_FUTURE_LEAD_SECS) {
				candidates.push({
					startB: t.startB,
					endB: t.endB,
					removeSpans: [[t.startB, t.endB]],
					startTs: resolved.startTs,
					endTs: resolved.endTs,
					hasExplicitDate: false,
					hasExplicitTime: true,
					hasDatePeriod: false,
					isStrongTime: t.isStrongTime,
					isRelativeOffset: false,
					isAdjacentPair: false,
					sameClausePair: true,
					pairGap: 0,
					explicitFuture: false,
					bareNumericSlash: false
				});
			} else if (!t.start.period) {
				const prefixSlice = view.folded.slice(0, t.startB);
				const periodMatches = Array.from(prefixSlice.matchAll(RE_PERIOD_ONLY));
				const lastPeriod = periodMatches[periodMatches.length - 1];
				if (lastPeriod && lastPeriod.index !== undefined) {
					const periodEnd = lastPeriod.index + lastPeriod[0].length;
					const parsedPeriod = parsePeriodToken(lastPeriod[1], foldedOrigSlice(view, lastPeriod.index, periodEnd), view.hasViDiacritics);
					if (parsedPeriod && gapIsCombinable(view.folded, periodEnd, t.startB)) {
						const periodResolved = resolveTimeRange(t, anchorYmd, anchor, anchorYmd, parsedPeriod);
						if (periodResolved && periodResolved.startTs > anchorTs + MIN_FUTURE_LEAD_SECS) {
							candidates.push({
								startB: t.startB,
								endB: t.endB,
								removeSpans: [[t.startB, t.endB]],
								startTs: periodResolved.startTs,
								endTs: periodResolved.endTs,
								hasExplicitDate: false,
								hasExplicitTime: true,
								hasDatePeriod: false,
								isStrongTime: true,
								isRelativeOffset: false,
								isAdjacentPair: false,
								sameClausePair: true,
								pairGap: 0,
								explicitFuture: false,
								bareNumericSlash: false
							});
						}
					}
				}
			}
		}
	}

	for (let dIdx = 0; dIdx < dates.length; dIdx += 1) {
		if (datesPairedWithTime.has(dIdx)) continue;
		const d = dates[dIdx];
		const hm = defaultTimeForPeriod(d.period);
		const startTs = localTimestampSeconds(d.date, hm.hour, hm.minute);
		if (startTs > anchorTs + MIN_FUTURE_LEAD_SECS) {
			candidates.push({
				startB: d.startB,
				endB: d.endB,
				removeSpans: [[d.startB, d.endB]],
				startTs,
				hasExplicitDate: true,
				hasExplicitTime: false,
				hasDatePeriod: Boolean(d.period),
				isStrongTime: false,
				isRelativeOffset: false,
				isAdjacentPair: false,
				sameClausePair: true,
				pairGap: 0,
				explicitFuture: d.explicitFuture,
				bareNumericSlash: d.bareNumericSlash
			});
		}
	}

	let best: CandidateMatch | null = null;
	for (const cand of candidates) {
		if (!best || compareCandidateOrder(cand, best) > 0) {
			best = cand;
		}
	}
	return best;
}

function hasRecurrenceCue(view: FoldedView): boolean {
	return detectRepeatType(view) !== undefined || DAILY_REPEAT_CUES.some((cue) => matchesPhraseSpec(view, cue));
}

function scoreCandidate(view: FoldedView, candidate: CandidateMatch): number {
	if (candidate.bareNumericSlash && !candidate.hasExplicitTime) {
		return 0;
	}

	const hasPositiveKw = POSITIVE_KEYWORDS.some((kw) => matchesPhraseSpec(view, kw));

	let score = 0;
	if (candidate.hasExplicitDate && candidate.hasExplicitTime) {
		score += 2;
	} else if (candidate.isRelativeOffset) {
		score += 1;
	} else if (candidate.hasExplicitTime && (candidate.isStrongTime || hasRecurrenceCue(view))) {
		score += 1;
	} else if (candidate.hasExplicitDate && candidate.hasDatePeriod) {
		score += 1;
	}

	if (hasPositiveKw) {
		score += 1;
	}

	const hasPastCue = PAST_NEGATIVE_CUES.some((cue) => matchesPhraseSpec(view, cue));
	if (hasPastCue && !candidate.explicitFuture) {
		score -= 3;
	}

	const hasCostCue = COST_DURATION_CUES.some((cue) => matchesPhraseSpec(view, cue));
	if (hasCostCue && !hasPositiveKw) {
		score -= 3;
	}

	return score;
}

function stripTrailingParticles(input: string): string {
	let s = input;
	let next = s.replace(RE_TRAILING_PARTICLE, '').trim();
	while (next !== s) {
		s = next;
		next = s.replace(RE_TRAILING_PARTICLE, '').trim();
	}
	return s;
}

function cleanConversationalFillers(raw: string): string {
	let s = raw.trim();
	s = s.replace(RE_LEADING_GREETING, '').trim();
	s = s.replace(RE_LEADING_PREP, '').trim();
	s = s.replace(RE_TRAILING_PREP, '').trim();
	s = s.replace(RE_RECURRING_IN_TITLE, '').trim();
	s = stripTrailingParticles(s);
	s = s.replace(RE_TRAILING_PREP, '').trim();
	s = s.replace(RE_RECURRING_IN_TITLE, '').trim();
	s = stripTrailingParticles(s);
	return s;
}

const FORBIDDEN_TOPIC_CHARS = new Set(['`', '<', '>', ',', '/', '"', '\\', "'"]);

export function sanitizeCalendarEventTitle(raw: string): string {
	let replaced = '';
	for (const ch of raw) {
		if (ch === ',' || ch === '/') {
			replaced += ' ';
		} else if (!FORBIDDEN_TOPIC_CHARS.has(ch) && !isUnsafeControlOrBidi(ch)) {
			replaced += ch;
		}
	}

	const trimmed = replaced.trim().replace(/\s+/g, ' ');
	if (!trimmed) return '';

	let capitalized = '';
	let capitalizedFirst = false;
	for (const ch of trimmed) {
		if (!capitalizedFirst && RE_ALPHA.test(ch)) {
			capitalized += ch.toUpperCase();
			capitalizedFirst = true;
		} else {
			capitalized += ch;
		}
	}

	const chars = Array.from(capitalized);
	if (chars.length <= MAX_TITLE_CHARS) {
		return capitalized;
	}

	const slice = chars.slice(0, MAX_TITLE_CHARS).join('');
	const lastSpace = slice.lastIndexOf(' ');
	if (lastSpace > 0 && countUnicodeChars(slice.slice(0, lastSpace)) >= 20) {
		return slice.slice(0, lastSpace).trim();
	}
	return slice.trim();
}

function extractCleanTitleOrEmpty(maskedText: string, removeU16Spans: ReadonlyArray<readonly [number, number]>): string {
	const validSpans = removeU16Spans.filter(([s, e]) => s >= 0 && e > s && e <= maskedText.length).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

	const merged: Array<[number, number]> = [];
	for (const [s, e] of validSpans) {
		const prev = merged[merged.length - 1];
		if (prev && s <= prev[1]) {
			prev[1] = Math.max(prev[1], e);
		} else {
			merged.push([s, e]);
		}
	}

	let withoutSpans = maskedText;
	if (merged.length > 0) {
		const parts: string[] = [];
		let cursor = 0;
		for (const [s, e] of merged) {
			if (s > cursor) {
				parts.push(maskedText.slice(cursor, s));
			}
			cursor = e;
		}
		if (cursor < maskedText.length) {
			parts.push(maskedText.slice(cursor));
		}
		withoutSpans = parts.join(' ');
	}

	const withoutUrl = withoutSpans.replace(RE_URL, ' ');

	const strippedClean = sanitizeCalendarEventTitle(cleanConversationalFillers(withoutUrl));
	const hasMeaningfulWord = strippedClean.split(/\s+/).some((word) => {
		let alnumCount = 0;
		for (const ch of word) {
			if (RE_ALNUM.test(ch)) {
				alnumCount += 1;
				if (alnumCount >= 2) return true;
			}
		}
		return false;
	});

	return hasMeaningfulWord ? strippedClean : '';
}

function buildEventTitle(maskedText: string, removeU16Spans: ReadonlyArray<readonly [number, number]>): string {
	return extractCleanTitleOrEmpty(maskedText, removeU16Spans) || 'Event';
}

export function detectCalendarIntentInText(
	text: string,
	excludedUtf16Spans: ReadonlyArray<CalendarExcludedSpan> = [],
	anchorDate: Date = new Date()
): ICalendarEventMetadata | null {
	if (!text || text.length >= MAX_CALENDAR_INTENT_MESSAGE_LENGTH || !text.trim()) {
		return null;
	}
	if (Number.isNaN(anchorDate.getTime())) {
		return null;
	}

	const masked = maskExcludedSpans(text, excludedUtf16Spans);
	const view = buildFoldedView(masked);
	const folded = view.folded;

	if (SENSITIVE_PHRASES.some((phrase) => containsWholePhrase(phrase, folded))) {
		return null;
	}
	if (!hasTemporalHint(folded)) {
		return null;
	}

	const anchorYmd: Ymd = {
		year: anchorDate.getFullYear(),
		month: anchorDate.getMonth() + 1,
		day: anchorDate.getDate()
	};

	const relOffsets = findRelativeOffsets(view);
	const times = findTimeMatches(view);
	const dates = findDateMatches(view, anchorYmd, relOffsets);

	const candidate = pickBestCandidate(view, anchorDate, anchorYmd, dates, times, relOffsets);
	if (!candidate || scoreCandidate(view, candidate) < 2) {
		return null;
	}
	if (hasCancellationCue(view, candidate)) {
		return null;
	}

	const [sU16, eU16] = foldedU16Span(view, candidate.startB, candidate.endB);
	const removeU16Spans = candidate.removeSpans.map(([sB, eB]) => foldedU16Span(view, sB, eB));
	const title = buildEventTitle(masked, removeU16Spans);
	if (!title) {
		return null;
	}

	let repeat = detectRepeatType(view);
	if (repeat === 6) {
		const dayOfWeek = new Date(candidate.startTs * 1000).getDay();
		if (dayOfWeek === 0 || dayOfWeek === 6) {
			repeat = undefined;
		}
	}

	const meta: ICalendarEventMetadata = {
		title,
		start: candidate.startTs,
		...(candidate.endTs !== undefined ? { end: candidate.endTs } : {}),
		...(repeat !== undefined ? { repeat } : {}),
		s: sU16,
		e: eU16
	};

	return isValidCalendarEventMetadata(meta) ? meta : null;
}

export function displayCalendarTitle(title: string | undefined | null, defaultTitle = 'Event'): string {
	const cleaned = stripUnsafeControlAndBidi(title ?? '', false)
		.replace(/\s+/g, ' ')
		.trim();
	if (!cleaned || cleaned === 'Event') {
		return defaultTitle;
	}
	return cleaned;
}

function formatHm(date: Date): string {
	return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function dayDiffFromNow(target: Date, now: Date): number {
	const targetDay = new Date(target.getFullYear(), target.getMonth(), target.getDate(), 12, 0, 0, 0);
	const todayDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
	return Math.round((targetDay.getTime() - todayDay.getTime()) / 86_400_000);
}

function formatShortDate(date: Date, now: Date, locale: string, alwaysIncludeYear: boolean): string {
	const sameYear = date.getFullYear() === now.getFullYear();
	const includeYear = alwaysIncludeYear || !sameYear;
	if (locale.toLowerCase().startsWith('vi')) {
		const dd = String(date.getDate()).padStart(2, '0');
		const mo = String(date.getMonth() + 1).padStart(2, '0');
		return includeYear ? `${dd}/${mo}/${date.getFullYear()}` : `${dd}/${mo}`;
	}
	return new Intl.DateTimeFormat(locale || 'en-US', {
		month: 'short',
		day: 'numeric',
		...(includeYear ? { year: 'numeric' } : {})
	}).format(date);
}

function formatDayPrefix(date: Date, now: Date, labels: CalendarDateLabels, locale: string, alwaysIncludeYear: boolean): string {
	const diff = dayDiffFromNow(date, now);
	if (diff === 0) return labels.today;
	if (diff === 1) return labels.tomorrow;
	if (diff === -1 && labels.yesterday) return labels.yesterday;
	return formatShortDate(date, now, locale, alwaysIncludeYear);
}

export function formatCalendarButtonTime(
	startUnixSeconds: number,
	labels: CalendarDateLabels = DEFAULT_DATE_LABELS,
	locale = 'en',
	nowMs: number = Date.now()
): string {
	const startSec = normalizeCalendarUnixSeconds(startUnixSeconds);
	if (startSec <= 0) return '';
	const startDate = new Date(startSec * 1000);
	const now = new Date(nowMs);
	const dayLabel = formatDayPrefix(startDate, now, labels, locale, false);
	return `${formatHm(startDate)} ${dayLabel}`;
}

export function formatReminderDateTime(
	startUnixSeconds: number,
	endUnixSeconds?: number | null,
	labels: CalendarDateLabels = DEFAULT_DATE_LABELS,
	locale = 'en',
	nowMs: number = Date.now()
): string {
	const startSec = normalizeCalendarUnixSeconds(startUnixSeconds);
	if (startSec <= 0) return '';
	const startDate = new Date(startSec * 1000);
	const now = new Date(nowMs);
	const startDayLabel = formatDayPrefix(startDate, now, labels, locale, true);
	const startTimeStr = formatHm(startDate);

	const endSec = endUnixSeconds !== undefined && endUnixSeconds !== null ? normalizeCalendarUnixSeconds(endUnixSeconds) : 0;
	if (endSec > startSec && endSec <= MAX_VALID_TIMESTAMP_SECS) {
		const endDate = new Date(endSec * 1000);
		const sameDay =
			startDate.getFullYear() === endDate.getFullYear() &&
			startDate.getMonth() === endDate.getMonth() &&
			startDate.getDate() === endDate.getDate();
		if (sameDay) {
			return `${startDayLabel}, ${startTimeStr} – ${formatHm(endDate)}`;
		}
		const endDayLabel = formatDayPrefix(endDate, now, labels, locale, true);
		return `${startDayLabel}, ${startTimeStr} – ${endDayLabel}, ${formatHm(endDate)}`;
	}

	return `${startDayLabel}, ${startTimeStr}`;
}

export function getReminderRepeatKey(repeatType?: number | null): string | null {
	switch (repeatType) {
		case 2:
			return 'calendarEvent.repeat.weekly';
		case 3:
			return 'calendarEvent.repeat.biweekly';
		case 4:
			return 'calendarEvent.repeat.monthly';
		case 5:
			return 'calendarEvent.repeat.annually';
		case 6:
			return 'calendarEvent.repeat.everyWeekday';
		default:
			return null;
	}
}
