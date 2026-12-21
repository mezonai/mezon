import type { ICalendarEventMetadata } from '../types';

export type { ICalendarEventMetadata } from '../types';

export const CALENDAR_EVENT_FIELD = 'cal';

const MAX_INSPECTABLE_UTF8_BYTES = 1200;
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
	period?: Period;
	explicit24h: boolean;
}

interface TimeMatch {
	startB: number;
	endB: number;
	start: TimeSpec;
	end?: TimeSpec;
	hasPreposition: boolean;
}

interface DateMatch {
	startB: number;
	endB: number;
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
	startTs: number;
	endTs?: number;
	hasExplicitDate: boolean;
	hasExplicitTime: boolean;
	hasPrepositionOrOffset: boolean;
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

	return { masked, folded, u16Start, u16End };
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

const POSITIVE_KEYWORDS = [
	'hop',
	'meeting',
	'meet',
	'sync',
	'standup',
	'retro',
	'review',
	'demo',
	'call',
	'hen',
	'nhac',
	'deadline',
	'nop',
	'gui',
	'lich',
	'phong van',
	'interview',
	'sinh nhat',
	'birthday',
	'di an',
	'an trua',
	'an toi',
	'cafe',
	'ca phe',
	'coffee',
	'nhau',
	'tiec',
	'party',
	'su kien',
	'event',
	'remind',
	'reminder',
	'schedule',
	'scheduled',
	'due',
	'submit',
	'deploy',
	'release',
	'kickoff',
	'training',
	'workshop',
	'checkin',
	'check in',
	'appointment',
	'kham benh',
	'flight',
	'bay',
	'webinar',
	'seminar',
	'onboarding',
	'brainstorm',
	'planning',
	'sprint',
	'livestream',
	'di choi',
	'du lich',
	'da bong',
	'da banh',
	'tap gym',
	'gap mat',
	'gap nhau',
	'di xem'
];

const PAST_NEGATIVE_CUES = [
	'hom qua',
	'yesterday',
	'tuan truoc',
	'last week',
	'thang truoc',
	'last month',
	'nam ngoai',
	'last year',
	'hoi nay',
	'vua moi',
	'moi xong',
	'da xong',
	'da hop',
	'da gui',
	'da nop',
	'xong roi',
	'sinh nam',
	'ago'
];

const COST_DURATION_CUES = ['mat', 'ton', 'het', 'doi', 'cho', 'cach day', 'gia', 'vnd', 'usd', 'trieu'];

const RE_EN_AMPM = /(?:\d\s*|\b)(?:am|pm)\b/;
const RE_URL = /https?:\/\/\S+/gi;
const RE_REL_SUBDAY =
	/(?:(sau|trong)\s+(\d{1,3})\s*(phut|ph|p|gio|tieng|h)(?:\s+nua)?|\b(\d{1,3})\s*(phut|ph|p|gio|tieng|h)\s+nua|\bin\s+(\d{1,3})\s*(minutes?|mins?|hours?|hrs?))\b/g;
const RE_REL_DAYS = /(?:(sau|trong)\s+(\d{1,2})\s*ngay(?:\s+nua)?|\b(\d{1,2})\s*ngay\s+nua|\bin\s+(\d{1,2})\s*days?)\b/g;

const TIME_TOK_PATTERN = '(?:\\d{1,2}\\s*:\\s*\\d{2}(?:\\s*(?:am|pm))?|\\d{1,2}\\s*(?:h|g|gio)\\s*(?:\\d{2}|ruoi)?|\\d{1,2}\\s*(?:am|pm))';
const RE_TIME_RANGE = new RegExp(
	`(?:(?<pre_period>sang|trua|chieu|toi|dem|morning|noon|afternoon|evening)\\s+)?(?<t1>(?:${TIME_TOK_PATTERN}|\\d{1,2}))\\s*(?:->|-|–|—|den|toi|to)\\s*(?<t2>${TIME_TOK_PATTERN})(?:\\s+(?<post_period>sang|trua|chieu|toi|dem|am|pm|morning|noon|afternoon|evening))?\\b`,
	'g'
);
const RE_TIME_SINGLE =
	/(?:(?<pre_period>sang|trua|chieu|toi|dem|morning|noon|afternoon|evening)\s+)?(?<core>\d{1,2}\s*:\s*\d{2}(?:\s*(?:am|pm))?|\d{1,2}\s*(?:h|g|gio)\s*(?:\d{2}|ruoi)|\d{1,2}\s*(?:h|g|gio)|\d{1,2}r|\d{1,2}\s*(?:am|pm))(?:\s+(?<post_period>sang|trua|chieu|toi|dem|am|pm|morning|noon|afternoon|evening))?\b/g;

const RE_ISO_DATE = /\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/g;
const RE_SLASH_DATE = /(?:(ngay)\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g;
const RE_DASH_DATE = /(?:(ngay)\s+)?(\d{1,2})-(\d{1,2})(?:-(\d{2,4}))?\b/g;
const RE_VI_LONG_DATE = /\bngay\s+(\d{1,2})(?:\s+thang\s+(\d{1,2})(?:\s+nam\s+(\d{4}))?)?\b/g;

const EN_MONTHS_PATTERN =
	'january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sep|sept|october|oct|november|nov|december|dec';
const RE_EN_MONTH_FIRST = new RegExp(`\\b(?<month>${EN_MONTHS_PATTERN})\\s+(?<day>\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(?<year>\\d{4}))?\\b`, 'g');
const RE_EN_DAY_FIRST = new RegExp(`\\b(?<day>\\d{1,2})(?:st|nd|rd|th)?\\s+(?<month>${EN_MONTHS_PATTERN})(?:,?\\s*(?<year>\\d{4}))?\\b`, 'g');

const RE_VI_WEEKDAY =
	/(?:(?<pre_mod>tuan\s+(?:nay|sau|toi|ke))\s+)?(?:(?<pre_period>sang|trua|chieu|toi|dem)\s+)?(?<wd>thu\s*[2-7]|\bt[2-7]\b|chu\s*nhat|\bcn\b)(?:\s+(?<post_mod>tuan\s+(?:nay|sau|toi|ke)))?\b/g;
const RE_EN_WEEKDAY =
	/(?:(?<pre_mod>this|next)\s+)?\b(?<wd>monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat|sunday|sun)\b(?:\s+(?<post_period>morning|noon|afternoon|evening))?(?:\s+(?<post_mod>(?:this|next)\s+week))?/g;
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
	/(?:\s+(?:hàng\s+(?:tuần|tháng|năm|ngày)|hang\s+(?:tuan|thang|nam|ngay)|mỗi\s+(?:tuần|tháng|năm|ngày)|moi\s+(?:tuan|thang|nam|ngay)|every\s+(?:week|month|year|weekday|day)|weekly|monthly|annually|yearly))+$/iu;

function hasTemporalHint(folded: string): boolean {
	if (/[0-9]/.test(folded)) {
		return true;
	}
	return PRE_FILTER_KEYWORDS.some((kw) => containsWholePhrase(kw, folded));
}

function parsePeriodToken(tok?: string): Period | undefined {
	switch (tok) {
		case 'sang':
		case 'morning':
		case 'am':
			return 'am';
		case 'trua':
		case 'noon':
			return 'noon';
		case 'chieu':
		case 'afternoon':
		case 'pm':
			return 'pm';
		case 'toi':
		case 'dem':
		case 'evening':
		case 'tonight':
		case 'night':
			return 'evening';
		default:
			return undefined;
	}
}

function isDigitsOnly(str: string): boolean {
	return str.length > 0 && /^\d+$/.test(str);
}

function parseTimeToken(tok: string): TimeSpec | null {
	const s = tok.trim();
	const colonIdx = s.indexOf(':');
	if (colonIdx !== -1) {
		const hStr = s.slice(0, colonIdx).trim();
		const rest = s.slice(colonIdx + 1).trim();
		if (!isDigitsOnly(hStr)) return null;
		const h = Number(hStr);
		let mStr = rest;
		let ampm: Period | undefined;
		if (rest.endsWith('am')) {
			mStr = rest.slice(0, -2).trim();
			ampm = 'am';
		} else if (rest.endsWith('pm')) {
			mStr = rest.slice(0, -2).trim();
			ampm = 'pm';
		}
		if (mStr.length !== 2 || !isDigitsOnly(mStr)) return null;
		const m = Number(mStr);
		if (h > 23 || m > 59) return null;
		if (ampm !== undefined && (h < 1 || h > 12)) return null;
		return {
			hour: h,
			minute: m,
			period: ampm,
			explicit24h: ampm === undefined && (h === 0 || h >= 13)
		};
	}

	if (s.endsWith('am')) {
		const hStr = s.slice(0, -2).trim();
		if (!isDigitsOnly(hStr)) return null;
		const h = Number(hStr);
		if (h < 1 || h > 12) return null;
		return { hour: h, minute: 0, period: 'am', explicit24h: false };
	}

	if (s.endsWith('pm')) {
		const hStr = s.slice(0, -2).trim();
		if (!isDigitsOnly(hStr)) return null;
		const h = Number(hStr);
		if (h < 1 || h > 12) return null;
		return { hour: h, minute: 0, period: 'pm', explicit24h: false };
	}

	if (s.endsWith('r')) {
		const hStr = s.slice(0, -1).trim();
		if (!isDigitsOnly(hStr)) return null;
		const h = Number(hStr);
		if (h > 23) return null;
		return { hour: h, minute: 30, explicit24h: h === 0 || h >= 13 };
	}

	for (const sep of ['gio', 'h', 'g']) {
		const sepIdx = s.indexOf(sep);
		if (sepIdx === -1) continue;
		const hTrimmed = s.slice(0, sepIdx).trim();
		if (!isDigitsOnly(hTrimmed)) continue;
		const h = Number(hTrimmed);
		if (h > 23) return null;
		const mTrimmed = s.slice(sepIdx + sep.length).trim();
		let m: number;
		if (!mTrimmed) {
			m = 0;
		} else if (mTrimmed === 'ruoi') {
			m = 30;
		} else if (mTrimmed.length === 2 && isDigitsOnly(mTrimmed)) {
			m = Number(mTrimmed);
			if (m > 59) return null;
		} else {
			return null;
		}
		return { hour: h, minute: m, explicit24h: h === 0 || h >= 13 };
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

function findRelativeOffsets(folded: string): RelativeOffset[] {
	const out: RelativeOffset[] = [];

	for (const m of folded.matchAll(RE_REL_SUBDAY)) {
		const s = m.index ?? 0;
		const e = s + m[0].length;
		if (!isWordBoundary(folded, s, e) || hasAdjacentDurationContext(folded, s, e)) {
			continue;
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

function findTimeMatches(folded: string): TimeMatch[] {
	const matches: TimeMatch[] = [];
	const occupied: Array<[number, number]> = [];

	for (const m of folded.matchAll(RE_TIME_RANGE)) {
		const s = m.index ?? 0;
		const e = s + m[0].length;
		if (hasBadNumericNeighbor(folded, s, e)) continue;
		const t1Raw = m.groups?.t1;
		const t2Raw = m.groups?.t2;
		if (!t1Raw || !t2Raw) continue;
		const t2 = parseTimeToken(t2Raw);
		if (!t2) continue;

		let t1 = parseTimeToken(t1Raw);
		if (!t1) {
			const t1Trimmed = t1Raw.trim();
			if (!isDigitsOnly(t1Trimmed)) continue;
			const h = Number(t1Trimmed);
			if (h > 23) continue;
			t1 = { hour: h, minute: 0, explicit24h: h === 0 || h >= 13 };
		}

		const prePeriod = parsePeriodToken(m.groups?.pre_period);
		const postPeriod = parsePeriodToken(m.groups?.post_period);
		if (!t1.period) t1.period = prePeriod;
		if (!t2.period) t2.period = postPeriod ?? prePeriod;
		if ((t2.period === 'pm' || t2.period === 'evening') && !t1.period && !t1.explicit24h && t1.hour <= 11 && t1.hour < t2.hour) {
			t1.period = t2.period;
		}

		occupied.push([s, e]);
		matches.push({
			startB: s,
			endB: e,
			start: t1,
			end: t2,
			hasPreposition: hasSchedulePrepositionBefore(folded, s)
		});
	}

	for (const m of folded.matchAll(RE_TIME_SINGLE)) {
		const full = m[0];
		const s = m.index ?? 0;
		const e = s + full.length;
		if (rangesOverlap(occupied, s, e)) continue;
		const coreStr = m.groups?.core;
		if (!coreStr) continue;
		if (hasBadNumericNeighbor(folded, s, e)) continue;

		const prePeriodStr = m.groups?.pre_period;
		const searchFrom = prePeriodStr ? prePeriodStr.length : 0;
		const coreRelStart = full.indexOf(coreStr, searchFrom);
		if (coreRelStart < 0) continue;
		const coreStart = s + coreRelStart;
		const coreEnd = coreStart + coreStr.length;

		if (coreStr.endsWith('r') && !hasRTimeContext(folded, coreStart)) continue;
		if (hasAdjacentDurationContext(folded, coreStart, coreEnd)) continue;

		const spec = parseTimeToken(coreStr);
		if (!spec) continue;

		const prePeriod = parsePeriodToken(prePeriodStr);
		const postPeriod = parsePeriodToken(m.groups?.post_period);
		if (!spec.period) {
			spec.period = postPeriod ?? prePeriod;
		}

		let effectiveEnd = e;
		if (m.groups?.post_period) {
			const afterPost = folded.slice(e).trimStart();
			if (postPeriod && (afterPost.startsWith('nay') || afterPost.startsWith('mai') || afterPost.startsWith('mot')) && prePeriod) {
				effectiveEnd = coreEnd;
			}
		}

		occupied.push([s, effectiveEnd]);
		matches.push({
			startB: s,
			endB: effectiveEnd,
			start: spec,
			hasPreposition: hasSchedulePrepositionBefore(folded, s)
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
		case 't2':
			return 1;
		case 'thu3':
		case 't3':
			return 2;
		case 'thu4':
		case 't4':
			return 3;
		case 'thu5':
		case 't5':
			return 4;
		case 'thu6':
		case 't6':
			return 5;
		case 'thu7':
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
			const s = m.index ?? 0;
			const e = s + m[0].length;
			if (rangesOverlap(occupied, s, e)) continue;
			if (hasBadNumericNeighbor(folded, s, e)) continue;
			const hasNgay = Boolean(m[1]);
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
			occupied.push([s, e]);
			matches.push({
				startB: s,
				endB: e,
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
		if (rangesOverlap(occupied, s, e)) continue;
		const wdStr = m.groups?.wd;
		if (!wdStr) continue;
		let searchFrom = 0;
		if (m.groups?.pre_mod) searchFrom = full.indexOf(m.groups.pre_mod, searchFrom) + m.groups.pre_mod.length;
		if (m.groups?.pre_period) searchFrom = full.indexOf(m.groups.pre_period, searchFrom) + m.groups.pre_period.length;
		const wdRelStart = full.indexOf(wdStr, searchFrom);
		if (wdRelStart < 0) continue;
		const wdStart = s + wdRelStart;
		const wdEnd = wdStart + wdStr.length;
		if ((wdStr.startsWith('t') && wdStr.length === 2) || wdStr === 'cn') {
			if (!isAsciiOnlyToken(foldedOrigSlice(view, wdStart, wdEnd))) {
				continue;
			}
		}
		const targetWd = parseViWeekdayNum(wdStr);
		if (!targetWd) continue;
		const modText = m.groups?.post_mod ?? m.groups?.pre_mod;
		const nextWeek = modText !== undefined && !modText.endsWith('nay');
		const date = resolveWeekday(anchorDate, targetWd, nextWeek);
		const period = parsePeriodToken(m.groups?.pre_period);
		occupied.push([s, e]);
		matches.push({
			startB: s,
			endB: e,
			date,
			period,
			explicitFuture: nextWeek || compareYmd(date, anchorDate) > 0,
			bareNumericSlash: false
		});
	}

	for (const m of folded.matchAll(RE_EN_WEEKDAY)) {
		const full = m[0];
		const s = m.index ?? 0;
		const e = s + full.length;
		if (rangesOverlap(occupied, s, e)) continue;
		const wdStr = m.groups?.wd;
		if (!wdStr) continue;
		const searchFrom = m.groups?.pre_mod ? m.groups.pre_mod.length : 0;
		const wdRelStart = full.indexOf(wdStr, searchFrom);
		if (wdRelStart < 0) continue;
		const wdStart = s + wdRelStart;
		const wdEnd = wdStart + wdStr.length;
		const modText = m.groups?.pre_mod ?? m.groups?.post_mod;
		const origWd = foldedOrigSlice(view, wdStart, wdEnd);
		if (!enShortWeekdaySafe(origWd, wdStr, modText !== undefined, folded, s, e)) {
			continue;
		}
		const targetWd = parseEnWeekdayNum(wdStr);
		if (!targetWd) continue;
		const nextWeek = modText !== undefined && modText.startsWith('next');
		const date = resolveWeekday(anchorDate, targetWd, nextWeek);
		const period = parsePeriodToken(m.groups?.post_period);
		occupied.push([s, e]);
		matches.push({
			startB: s,
			endB: e,
			date,
			period,
			explicitFuture: nextWeek || compareYmd(date, anchorDate) > 0,
			bareNumericSlash: false
		});
	}

	for (const m of folded.matchAll(RE_VI_REL_DAY)) {
		const full = m[0];
		const s = m.index ?? 0;
		const e = s + full.length;
		if (rangesOverlap(occupied, s, e)) continue;
		const dayKey = m.groups?.day;
		if (!dayKey) continue;
		const searchFrom = m.groups?.pre_period ? m.groups.pre_period.length : 0;
		const dayRelStart = full.indexOf(dayKey, searchFrom);
		if (dayRelStart < 0) continue;
		const dayStart = s + dayRelStart;
		const dayEnd = dayStart + dayKey.length;
		const prePeriod = parsePeriodToken(m.groups?.pre_period);
		const postPeriod = parsePeriodToken(m.groups?.post_period);
		const origDay = foldedOrigSlice(view, dayStart, dayEnd);

		let offsetDays: number;
		if (dayKey === 'hom nay') {
			offsetDays = 0;
		} else if (dayKey === 'nay') {
			if (!prePeriod || origDay.toLowerCase() !== 'nay') continue;
			offsetDays = 0;
		} else if (dayKey === 'ngay mai') {
			offsetDays = 1;
		} else if (dayKey === 'mai') {
			if (origDay.toLowerCase() !== 'mai') continue;
			const before = folded.slice(0, dayStart).trimEnd();
			const after = folded.slice(dayEnd).trimStart();
			if (before.endsWith('tuong') || after.startsWith('moi') || after.startsWith('mai')) {
				continue;
			}
			offsetDays = 1;
		} else if (dayKey === 'ngay mot' || dayKey === 'ngay kia') {
			offsetDays = 2;
		} else if (dayKey === 'mot') {
			if (!prePeriod && origDay !== 'mốt' && origDay !== 'Mốt') continue;
			offsetDays = 2;
		} else {
			continue;
		}

		occupied.push([s, e]);
		matches.push({
			startB: s,
			endB: e,
			date: addDaysYmd(anchorDate, offsetDays),
			period: prePeriod ?? postPeriod,
			explicitFuture: offsetDays > 0,
			bareNumericSlash: false
		});
	}

	for (const m of folded.matchAll(RE_EN_REL_DAY)) {
		const s = m.index ?? 0;
		const e = s + m[0].length;
		if (rangesOverlap(occupied, s, e)) continue;
		const dayKey = m.groups?.day;
		if (!dayKey) continue;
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
		const postPeriod = parsePeriodToken(m.groups?.post_period);
		occupied.push([s, e]);
		matches.push({
			startB: s,
			endB: e,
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
				date: addDaysYmd(anchorDate, off.days),
				explicitFuture: true,
				bareNumericSlash: false
			});
		}
	}

	return matches;
}

function disambiguateHour(spec: TimeSpec, date: Ymd, anchor: Date, anchorYmd: Ymd, fallbackPeriod?: Period): { hour: number; minute: number } | null {
	if (spec.explicit24h) {
		return { hour: spec.hour, minute: spec.minute };
	}
	const period = spec.period ?? fallbackPeriod;
	let hour: number;
	if (period === 'am') {
		hour = spec.hour === 12 ? 0 : spec.hour;
	} else if (period === 'noon') {
		hour = spec.hour >= 1 && spec.hour <= 3 ? spec.hour + 12 : spec.hour;
	} else if (period === 'pm' || period === 'evening') {
		hour = spec.hour >= 1 && spec.hour <= 11 ? spec.hour + 12 : spec.hour;
	} else {
		if (spec.hour >= 1 && spec.hour <= 6) {
			hour = spec.hour + 12;
		} else if (spec.hour >= 7 && spec.hour <= 11 && compareYmd(date, anchorYmd) === 0) {
			const anchorSecOfDay = anchor.getHours() * 3600 + anchor.getMinutes() * 60 + anchor.getSeconds();
			const amSec = spec.hour * 3600 + spec.minute * 60;
			const pmHour = spec.hour + 12;
			const pmSec = pmHour * 3600 + spec.minute * 60;
			hour = amSec <= anchorSecOfDay && pmHour >= 18 && pmSec > anchorSecOfDay ? pmHour : spec.hour;
		} else {
			hour = spec.hour;
		}
	}
	if (hour < 0 || hour > 23 || spec.minute < 0 || spec.minute > 59) {
		return null;
	}
	return { hour, minute: spec.minute };
}

function localTimestampSeconds(ymd: Ymd, hour: number, minute: number): number {
	return Math.floor(new Date(ymd.year, ymd.month - 1, ymd.day, hour, minute, 0, 0).getTime() / 1000);
}

function resolveTimeRange(tm: TimeMatch, date: Ymd, anchor: Date, anchorYmd: Ymd, datePeriod?: Period): { startTs: number; endTs?: number } | null {
	const startSpec: TimeSpec = { ...tm.start };
	const endSpec: TimeSpec | undefined = tm.end ? { ...tm.end } : undefined;

	if (endSpec) {
		const resolvedEndPeriod = endSpec.period ?? datePeriod;
		if (!startSpec.period && !startSpec.explicit24h && (resolvedEndPeriod === 'pm' || resolvedEndPeriod === 'evening')) {
			const endTimePreview = disambiguateHour(endSpec, date, anchor, anchorYmd, datePeriod);
			if (!endTimePreview) return null;
			const pmStart = startSpec.hour >= 1 && startSpec.hour <= 11 ? startSpec.hour + 12 : startSpec.hour;
			if (pmStart <= 23 && pmStart * 60 + startSpec.minute < endTimePreview.hour * 60 + endTimePreview.minute) {
				startSpec.period = resolvedEndPeriod;
			}
		}
	}

	const startHm = disambiguateHour(startSpec, date, anchor, anchorYmd, datePeriod);
	if (!startHm) return null;
	const startTs = localTimestampSeconds(date, startHm.hour, startHm.minute);

	let endTs: number | undefined;
	if (endSpec) {
		if (
			!endSpec.period &&
			!endSpec.explicit24h &&
			startHm.hour >= 12 &&
			endSpec.hour >= 1 &&
			endSpec.hour <= 11 &&
			endSpec.hour + 12 > startHm.hour
		) {
			endSpec.period = 'pm';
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

function detectRepeatType(folded: string): number | undefined {
	if (
		containsWholePhrase('hang tuan', folded) ||
		containsWholePhrase('moi tuan', folded) ||
		containsWholePhrase('weekly', folded) ||
		containsWholePhrase('every week', folded) ||
		containsWholePhrase('hang thu', folded) ||
		containsWholePhrase('moi thu', folded) ||
		containsWholePhrase('hang cn', folded) ||
		containsWholePhrase('moi cn', folded) ||
		containsWholePhrase('hang chu nhat', folded) ||
		containsWholePhrase('moi chu nhat', folded) ||
		containsWholePhrase('every monday', folded) ||
		containsWholePhrase('every tuesday', folded) ||
		containsWholePhrase('every wednesday', folded) ||
		containsWholePhrase('every thursday', folded) ||
		containsWholePhrase('every friday', folded) ||
		containsWholePhrase('every saturday', folded) ||
		containsWholePhrase('every sunday', folded)
	) {
		return 2;
	}
	if (
		containsWholePhrase('hang thang', folded) ||
		containsWholePhrase('moi thang', folded) ||
		containsWholePhrase('monthly', folded) ||
		containsWholePhrase('every month', folded)
	) {
		return 4;
	}
	if (
		containsWholePhrase('hang nam', folded) ||
		containsWholePhrase('moi nam', folded) ||
		containsWholePhrase('annually', folded) ||
		containsWholePhrase('yearly', folded) ||
		containsWholePhrase('every year', folded)
	) {
		return 5;
	}
	if (
		containsWholePhrase('every weekday', folded) ||
		containsWholePhrase('weekdays', folded) ||
		containsWholePhrase('cac ngay trong tuan', folded) ||
		containsWholePhrase('ngay trong tuan', folded) ||
		containsWholePhrase('thu 2 den thu 6', folded) ||
		containsWholePhrase('t2-t6', folded) ||
		containsWholePhrase('t2 - t6', folded)
	) {
		return 6;
	}
	return undefined;
}

function compareCandidateOrder(a: CandidateMatch, b: CandidateMatch): number {
	const aBoth = a.hasExplicitDate && a.hasExplicitTime ? 1 : 0;
	const bBoth = b.hasExplicitDate && b.hasExplicitTime ? 1 : 0;
	if (aBoth !== bBoth) return aBoth - bBoth;

	const aEnd = a.endTs !== undefined ? 1 : 0;
	const bEnd = b.endTs !== undefined ? 1 : 0;
	if (aEnd !== bEnd) return aEnd - bEnd;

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

	for (const d of dates) {
		for (const t of times) {
			let firstEnd: number;
			let secondStart: number;
			if (d.endB <= t.startB) {
				firstEnd = d.endB;
				secondStart = t.startB;
			} else if (t.endB <= d.startB) {
				firstEnd = t.endB;
				secondStart = d.startB;
			} else {
				continue;
			}
			if (!gapIsCombinable(view.folded, firstEnd, secondStart)) continue;
			const resolved = resolveTimeRange(t, d.date, anchor, anchorYmd, d.period);
			if (resolved && resolved.startTs > anchorTs + MIN_FUTURE_LEAD_SECS) {
				candidates.push({
					startB: Math.min(d.startB, t.startB),
					endB: Math.max(d.endB, t.endB),
					startTs: resolved.startTs,
					endTs: resolved.endTs,
					hasExplicitDate: true,
					hasExplicitTime: true,
					hasPrepositionOrOffset: t.hasPreposition,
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
					startTs,
					hasExplicitDate: false,
					hasExplicitTime: false,
					hasPrepositionOrOffset: true,
					explicitFuture: true,
					bareNumericSlash: false
				});
			}
		}
	}

	for (const t of times) {
		const resolved = resolveTimeRange(t, anchorYmd, anchor, anchorYmd, undefined);
		if (resolved && resolved.startTs > anchorTs + MIN_FUTURE_LEAD_SECS) {
			candidates.push({
				startB: t.startB,
				endB: t.endB,
				startTs: resolved.startTs,
				endTs: resolved.endTs,
				hasExplicitDate: false,
				hasExplicitTime: true,
				hasPrepositionOrOffset: t.hasPreposition,
				explicitFuture: false,
				bareNumericSlash: false
			});
		} else if (!t.start.period) {
			const prefixSlice = view.folded.slice(0, t.startB);
			const periodMatches = Array.from(prefixSlice.matchAll(RE_PERIOD_ONLY));
			const lastPeriod = periodMatches[periodMatches.length - 1];
			if (lastPeriod && lastPeriod.index !== undefined) {
				const periodEnd = lastPeriod.index + lastPeriod[0].length;
				const parsedPeriod = parsePeriodToken(lastPeriod[1]);
				if (parsedPeriod && gapIsCombinable(view.folded, periodEnd, t.startB)) {
					const periodResolved = resolveTimeRange(t, anchorYmd, anchor, anchorYmd, parsedPeriod);
					if (periodResolved && periodResolved.startTs > anchorTs + MIN_FUTURE_LEAD_SECS) {
						candidates.push({
							startB: t.startB,
							endB: t.endB,
							startTs: periodResolved.startTs,
							endTs: periodResolved.endTs,
							hasExplicitDate: false,
							hasExplicitTime: true,
							hasPrepositionOrOffset: t.hasPreposition,
							explicitFuture: false,
							bareNumericSlash: false
						});
					}
				}
			}
		}
	}

	for (const d of dates) {
		const hm = defaultTimeForPeriod(d.period);
		const startTs = localTimestampSeconds(d.date, hm.hour, hm.minute);
		if (startTs > anchorTs + MIN_FUTURE_LEAD_SECS) {
			candidates.push({
				startB: d.startB,
				endB: d.endB,
				startTs,
				hasExplicitDate: true,
				hasExplicitTime: false,
				hasPrepositionOrOffset: false,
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

function scoreCandidate(folded: string, candidate: CandidateMatch): number {
	const hasPositiveKw = POSITIVE_KEYWORDS.some((kw) => containsWholePhrase(kw, folded));

	if (candidate.bareNumericSlash && !candidate.hasExplicitTime && !hasPositiveKw) {
		return 0;
	}

	let score = 0;
	if (candidate.hasExplicitDate && candidate.hasExplicitTime) {
		score += 2;
	}
	if (hasPositiveKw) {
		score += 2;
	}
	if (candidate.hasPrepositionOrOffset && (!candidate.hasExplicitDate || candidate.hasExplicitTime)) {
		score += 1;
	}

	const hasPastCue = PAST_NEGATIVE_CUES.some((cue) => containsWholePhrase(cue, folded));
	if (hasPastCue && !candidate.explicitFuture) {
		score -= 3;
	}

	const hasCostCue = COST_DURATION_CUES.some((cue) => containsWholePhrase(cue, folded));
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

function buildEventTitle(maskedText: string, sU16: number, eU16: number): string {
	const withoutSpan =
		sU16 >= 0 && eU16 > sU16 && eU16 <= maskedText.length
			? `${maskedText.slice(0, sU16)} ${maskedText.slice(eU16)}`.replace(RE_URL, ' ')
			: maskedText.replace(RE_URL, ' ');

	const strippedClean = sanitizeCalendarEventTitle(cleanConversationalFillers(withoutSpan));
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

	return hasMeaningfulWord ? strippedClean : 'Event';
}

export function detectCalendarIntentInText(
	text: string,
	excludedUtf16Spans: ReadonlyArray<CalendarExcludedSpan> = [],
	anchorDate: Date = new Date()
): ICalendarEventMetadata | null {
	if (!text || !text.trim() || utf8ByteLength(text) > MAX_INSPECTABLE_UTF8_BYTES) {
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

	const relOffsets = findRelativeOffsets(folded);
	const times = findTimeMatches(folded);
	const dates = findDateMatches(view, anchorYmd, relOffsets);

	const candidate = pickBestCandidate(view, anchorDate, anchorYmd, dates, times, relOffsets);
	if (!candidate || scoreCandidate(folded, candidate) < 2) {
		return null;
	}

	const [sU16, eU16] = foldedU16Span(view, candidate.startB, candidate.endB);
	const title = buildEventTitle(masked, sU16, eU16);
	if (!title) {
		return null;
	}

	let repeat = detectRepeatType(folded);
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
