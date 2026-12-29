import { buildCdnSignedServiceUrl } from '@mezon/utils';

export const DEFAULT_TRANSLATE_API_URL = 'https://talk.mezon.vn/api/translate';
export const MAX_TRANSLATE_TEXT_LENGTH = 12000;
export const DEFAULT_TRANSLATE_TIMEOUT_MS = 30000;

export class TranslateApiError extends Error {
	readonly status?: number;

	constructor(message: string, status?: number) {
		super(message);
		this.name = 'TranslateApiError';
		this.status = status;
	}
}

export interface TranslateTextParams {
	text: string;
	targetLang: string;
	sourceLang?: string;
	tone?: string;
	preserveFormatting?: boolean;
	apiUrl?: string;
	channelId?: string;
	hmacSignature?: string;
	getHmacSignature?: (failedSignature?: string) => Promise<string | undefined>;
	timeoutMs?: number;
	signal?: AbortSignal;
}

export interface TranslateTextResponse {
	translated_text: string;
	source_lang: string;
	target_lang: string;
	model: string;
	latency_ms: number;
	usage: Record<string, unknown>;
}

export interface TranslateTokenSpan {
	s?: number;
	e?: number;
	type?: string;
	index?: number;
	user_id?: string;
	role_id?: string;
	username?: string;
	display?: string;
	channelId?: string;
	clanId?: string;
	parentId?: string;
	channelIabel?: string;
	channelLabel?: string;
	channelType?: number;
	channelPrivate?: number;
	emojiid?: string;
	url?: string;
	title?: string;
	description?: string;
	image?: string;
	language?: string;
	member_count?: number;
	banner?: string;
	is_community?: boolean;
}

export interface TranslateRichContent {
	t?: string;
	e2ee?: number;
	fwd?: boolean;
	mentions?: TranslateTokenSpan[];
	hg?: TranslateTokenSpan[];
	ej?: TranslateTokenSpan[];
	mk?: TranslateTokenSpan[];
	lk?: TranslateTokenSpan[];
	vk?: TranslateTokenSpan[];
	lky?: TranslateTokenSpan[];
}

export interface MaskedTranslationEntry {
	placeholder: string;
	rawText: string;
	arrayKey: 'mentions' | 'hg' | 'ej' | 'mk' | 'lk' | 'vk' | 'lky';
	item: TranslateTokenSpan;
}

export interface MaskedTranslationText {
	maskedText: string;
	entries: MaskedTranslationEntry[];
	trailingOgpTokens: TranslateTokenSpan[];
	hasTranslatableText: boolean;
}

export interface RestoredTranslationRichText {
	text: string;
	content?: TranslateRichContent;
}

const NON_STYLE_MARKDOWN_TYPES = new Set(['t', 's', 'pre', 'c', 'lk', 'vk', 'lk_yt', 'lk_fb', 'lk_tt', 'lk_ogp']);

export const hasE2EEContent = (content?: { e2ee?: number } | null): boolean => Boolean(content?.e2ee);

export const hasSpoilerMarkup = (content?: { mk?: Array<{ type?: string }> } | null): boolean =>
	Boolean(Array.isArray(content?.mk) && content.mk.some((item) => item?.type === 'sp'));

export const maskRichTextForTranslation = (text: string, content?: TranslateRichContent | null): MaskedTranslationText => {
	if (!text) {
		return { maskedText: '', entries: [], trailingOgpTokens: [], hasTranslatableText: false };
	}

	type Candidate = {
		s: number;
		e: number;
		arrayKey: MaskedTranslationEntry['arrayKey'];
		item: TranslateTokenSpan;
	};

	const candidates: Candidate[] = [];
	const trailingOgpTokens: TranslateTokenSpan[] = [];

	const collect = (arrayKey: MaskedTranslationEntry['arrayKey'], items?: TranslateTokenSpan[], filter?: (item: TranslateTokenSpan) => boolean) => {
		if (!Array.isArray(items)) return;
		for (const item of items) {
			if (!item) continue;
			if (filter && !filter(item)) continue;
			const s = item.s;
			const e = item.e;
			if (arrayKey === 'mk' && item.type === 'lk_ogp' && typeof s === 'number' && s >= text.length) {
				trailingOgpTokens.push(item);
				continue;
			}
			if (typeof s === 'number' && typeof e === 'number' && s >= 0 && e <= text.length && s < e) {
				candidates.push({ s, e, arrayKey, item });
			}
		}
	};

	if (content) {
		if (!content.fwd) {
			collect('mentions', content.mentions);
		}
		collect('hg', content.hg);
		collect('ej', content.ej);
		collect('mk', content.mk, (item) => typeof item.type === 'string' && NON_STYLE_MARKDOWN_TYPES.has(item.type));
		collect('lk', content.lk);
		collect('lky', content.lky);
		collect('vk', content.vk);
	}

	if (candidates.length === 0) {
		return {
			maskedText: text,
			entries: [],
			trailingOgpTokens,
			hasTranslatableText: text.trim().length > 0
		};
	}

	candidates.sort((a, b) => a.s - b.s);
	const accepted: Candidate[] = [];
	let acceptedEnd = 0;
	for (const candidate of candidates) {
		if (candidate.s < acceptedEnd) continue;
		accepted.push(candidate);
		acceptedEnd = candidate.e;
	}

	let prefix = 'MZT';
	while (text.includes(`{${prefix}`)) {
		prefix += 'X';
	}

	let maskedText = '';
	const entries: MaskedTranslationEntry[] = [];
	let cursor = 0;
	let hasTranslatableText = false;

	accepted.forEach((token, idx) => {
		if (cursor < token.s) {
			const gap = text.slice(cursor, token.s);
			maskedText += gap;
			if (!hasTranslatableText && gap.trim().length > 0) {
				hasTranslatableText = true;
			}
		}
		const rawText = text.slice(token.s, token.e);
		const placeholder = `{${prefix}${idx}}`;
		maskedText += placeholder;
		entries.push({ placeholder, rawText, arrayKey: token.arrayKey, item: token.item });
		cursor = token.e;
	});

	if (cursor < text.length) {
		const tail = text.slice(cursor);
		maskedText += tail;
		if (!hasTranslatableText && tail.trim().length > 0) {
			hasTranslatableText = true;
		}
	}

	return { maskedText, entries, trailingOgpTokens, hasTranslatableText };
};

export const restoreRichTextFromTranslation = (translatedText: string, masked: MaskedTranslationText): RestoredTranslationRichText => {
	if (masked.entries.length === 0 && masked.trailingOgpTokens.length === 0) {
		return { text: translatedText };
	}

	const matches: Array<{ start: number; end: number; entry: MaskedTranslationEntry }> = [];
	for (const entry of masked.entries) {
		let searchFrom = 0;
		while (searchFrom < translatedText.length) {
			const found = translatedText.indexOf(entry.placeholder, searchFrom);
			if (found < 0) break;
			matches.push({ start: found, end: found + entry.placeholder.length, entry });
			searchFrom = found + entry.placeholder.length;
		}
	}
	matches.sort((a, b) => a.start - b.start);

	const buckets: Record<MaskedTranslationEntry['arrayKey'], TranslateTokenSpan[]> = {
		mentions: [],
		hg: [],
		ej: [],
		mk: [],
		lk: [],
		vk: [],
		lky: []
	};

	let resultText = '';
	let cursor = 0;

	for (const match of matches) {
		if (match.start < cursor) continue;
		if (match.start > cursor) {
			resultText += translatedText.slice(cursor, match.start);
		}
		const tokenStart = resultText.length;
		resultText += match.entry.rawText;
		const tokenEnd = resultText.length;
		if (tokenEnd > tokenStart) {
			const cloned: TranslateTokenSpan = {
				...match.entry.item,
				s: tokenStart,
				e: tokenEnd
			};
			if (typeof match.entry.item.index === 'number') {
				cloned.index = tokenStart;
			}
			buckets[match.entry.arrayKey].push(cloned);
		}
		cursor = match.end;
	}

	if (cursor < translatedText.length) {
		resultText += translatedText.slice(cursor);
	}

	let trailingOgpStart = resultText.length;
	for (const ogp of masked.trailingOgpTokens) {
		buckets.mk.push({
			...ogp,
			s: trailingOgpStart,
			e: trailingOgpStart + 1
		});
		trailingOgpStart += 1;
	}

	const content: TranslateRichContent = { t: resultText };
	let hasAnyTokens = false;
	for (const key of ['mentions', 'hg', 'ej', 'mk', 'lk', 'vk', 'lky'] as const) {
		if (buckets[key].length > 0) {
			content[key] = buckets[key];
			hasAnyTokens = true;
		}
	}

	return {
		text: resultText,
		content: hasAnyTokens ? content : undefined
	};
};

export const normalizeTranslateApiUrl = (rawUrl?: string): string => {
	const cleaned = rawUrl?.trim();
	if (!cleaned) {
		return DEFAULT_TRANSLATE_API_URL;
	}

	const trimmed = cleaned.replace(/\/+$/, '');
	if (trimmed.endsWith('/translate')) {
		return trimmed;
	}
	if (trimmed.endsWith('/api') || trimmed.endsWith('/v1')) {
		return `${trimmed}/translate`;
	}
	return `${trimmed}/api/translate`;
};

export const getTranslateApiUrl = (): string => {
	const configured = typeof process !== 'undefined' ? process.env.NX_CHAT_APP_TRANSLATE_API_URL : undefined;
	return normalizeTranslateApiUrl(configured);
};

const extractApiErrorMessage = async (response: Response): Promise<string> => {
	try {
		const body = (await response.json()) as { detail?: unknown; message?: unknown };
		if (typeof body?.detail === 'string' && body.detail.trim()) {
			return body.detail.trim();
		}
		if (Array.isArray(body?.detail)) {
			const messages = body.detail
				.map((item) => {
					if (typeof item === 'string') return item;
					if (item && typeof item === 'object' && 'msg' in item && typeof (item as { msg?: unknown }).msg === 'string') {
						return (item as { msg: string }).msg;
					}
					return '';
				})
				.filter(Boolean);
			if (messages.length > 0) {
				return messages.join('; ');
			}
		}
		if (typeof body?.message === 'string' && body.message.trim()) {
			return body.message.trim();
		}
	} catch {
		// Fall through to status-based error
	}
	return `Translation request failed (${response.status})`;
};

const createAbortError = (): Error => {
	const error = new Error('Translation request aborted.');
	error.name = 'AbortError';
	return error;
};

const postTranslateJson = async <TResponse>(
	url: string,
	payload: unknown,
	timeoutMs = DEFAULT_TRANSLATE_TIMEOUT_MS,
	externalSignal?: AbortSignal
): Promise<TResponse> => {
	if (externalSignal?.aborted) {
		throw createAbortError();
	}

	const controller = new AbortController();
	let timedOut = false;

	const onExternalAbort = () => {
		controller.abort();
	};
	externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

	const timeoutId =
		timeoutMs > 0
			? setTimeout(() => {
					timedOut = true;
					controller.abort();
				}, timeoutMs)
			: undefined;

	const headers: Record<string, string> = {
		'Content-Type': 'application/json',
		Accept: 'application/json'
	};

	try {
		const response = await fetch(url, {
			method: 'POST',
			headers,
			body: JSON.stringify(payload),
			signal: controller.signal
		});

		if (!response.ok) {
			throw new TranslateApiError(await extractApiErrorMessage(response), response.status);
		}

		try {
			return (await response.json()) as TResponse;
		} catch {
			throw new Error('Invalid JSON response from translation service.');
		}
	} catch (error) {
		if (timedOut) {
			throw new Error('Translation request timed out.');
		}
		if (externalSignal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
			throw error instanceof Error ? error : createAbortError();
		}
		throw error instanceof Error ? error : new Error('Failed to reach translation service.');
	} finally {
		if (timeoutId !== undefined) {
			clearTimeout(timeoutId);
		}
		externalSignal?.removeEventListener('abort', onExternalAbort);
	}
};

export const translateText = async ({
	text,
	targetLang,
	sourceLang = 'auto',
	tone = 'natural',
	preserveFormatting = true,
	apiUrl,
	channelId,
	hmacSignature,
	getHmacSignature,
	timeoutMs = DEFAULT_TRANSLATE_TIMEOUT_MS,
	signal
}: TranslateTextParams): Promise<TranslateTextResponse> => {
	if (typeof text !== 'string' || !text.trim()) {
		throw new Error('Text to translate cannot be empty.');
	}
	if (text.length > MAX_TRANSLATE_TEXT_LENGTH) {
		throw new Error(`Input text exceeds maximum limit of ${MAX_TRANSLATE_TEXT_LENGTH} characters.`);
	}
	const trimmedTarget = targetLang?.trim();
	if (!trimmedTarget) {
		throw new Error('Target language is required.');
	}

	const endpoint = apiUrl !== undefined ? normalizeTranslateApiUrl(apiUrl) : getTranslateApiUrl();
	const initialSignature = hmacSignature?.trim() || (await getHmacSignature?.());
	const signedUrl = buildCdnSignedServiceUrl(endpoint, channelId, initialSignature);
	if (!signedUrl) {
		throw new TranslateApiError('Unable to sign translation request.');
	}

	const requestBody = {
		text,
		target_lang: trimmedTarget,
		source_lang: sourceLang?.trim() || 'auto',
		tone: tone?.trim() || 'natural',
		preserve_formatting: preserveFormatting
	};

	let data: TranslateTextResponse;
	try {
		data = await postTranslateJson<TranslateTextResponse>(signedUrl, requestBody, timeoutMs, signal);
	} catch (error) {
		const isAuthFailure = error instanceof TranslateApiError && (error.status === 403 || error.status === 401);
		if (!isAuthFailure || !getHmacSignature || signal?.aborted) {
			throw error;
		}
		const refreshedSignature = await getHmacSignature(initialSignature);
		if (!refreshedSignature || refreshedSignature === initialSignature) {
			throw error;
		}
		const retryUrl = buildCdnSignedServiceUrl(endpoint, channelId, refreshedSignature);
		if (!retryUrl) {
			throw error;
		}
		data = await postTranslateJson<TranslateTextResponse>(retryUrl, requestBody, timeoutMs, signal);
	}

	if (!data || typeof data.translated_text !== 'string') {
		throw new Error('Invalid translation response.');
	}

	return data;
};
