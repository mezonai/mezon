export const DEFAULT_TRANSLATE_API_URL = 'https://talk.mezon.vn/api/translate';
export const MAX_TRANSLATE_TEXT_LENGTH = 12000;
export const MAX_TRANSLATE_BATCH_ITEMS = 32;
export const MAX_TRANSLATE_BATCH_TOTAL_CHARS = 24000;
export const DEFAULT_TRANSLATE_TIMEOUT_MS = 30000;

export interface TranslateTextParams {
	text: string;
	targetLang: string;
	sourceLang?: string;
	tone?: string;
	preserveFormatting?: boolean;
	apiUrl?: string;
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

export interface TranslateTextBatchParams {
	texts: string[];
	targetLang: string;
	sourceLang?: string;
	tone?: string;
	preserveFormatting?: boolean;
	apiUrl?: string;
	timeoutMs?: number;
	signal?: AbortSignal;
}

export interface TranslateTextBatchResponse {
	translations: string[];
	source_lang: string;
	target_lang: string;
	model: string;
	latency_ms: number;
}

export const normalizeTranslateApiUrl = (rawUrl?: string): string => {
	const cleaned = rawUrl?.trim();
	if (!cleaned) {
		return DEFAULT_TRANSLATE_API_URL;
	}

	const trimmed = cleaned.replace(/\/+$/, '');
	if (trimmed.endsWith('/translate/batch')) {
		return trimmed.slice(0, -'/batch'.length);
	}
	if (trimmed.endsWith('/translate')) {
		return trimmed;
	}
	if (trimmed.endsWith('/api') || trimmed.endsWith('/v1')) {
		return `${trimmed}/translate`;
	}
	return `${trimmed}/api/translate`;
};

export const normalizeTranslateBatchApiUrl = (rawUrl?: string): string => {
	const cleaned = rawUrl?.trim();
	if (cleaned) {
		const trimmed = cleaned.replace(/\/+$/, '');
		if (trimmed.endsWith('/translate/batch')) {
			return trimmed;
		}
	}

	const singleUrl = normalizeTranslateApiUrl(rawUrl);
	if (singleUrl.endsWith('/api/translate') || singleUrl.endsWith('/v1/translate')) {
		return `${singleUrl}/batch`;
	}
	if (singleUrl.endsWith('/translate')) {
		return `${singleUrl.slice(0, -'/translate'.length)}/api/translate/batch`;
	}
	return `${singleUrl}/batch`;
};

export const getTranslateApiUrl = (): string => {
	const configured = typeof process !== 'undefined' ? process.env.NX_CHAT_APP_TRANSLATE_API_URL : undefined;
	return normalizeTranslateApiUrl(configured);
};

export const getTranslateBatchApiUrl = (): string => {
	const configured = typeof process !== 'undefined' ? process.env.NX_CHAT_APP_TRANSLATE_API_URL : undefined;
	return normalizeTranslateBatchApiUrl(configured);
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

	try {
		const response = await fetch(url, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json'
			},
			body: JSON.stringify(payload),
			signal: controller.signal
		});

		if (!response.ok) {
			throw new Error(await extractApiErrorMessage(response));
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
	const data = await postTranslateJson<TranslateTextResponse>(
		endpoint,
		{
			text,
			target_lang: trimmedTarget,
			source_lang: sourceLang?.trim() || 'auto',
			tone: tone?.trim() || 'natural',
			preserve_formatting: preserveFormatting
		},
		timeoutMs,
		signal
	);

	if (!data || typeof data.translated_text !== 'string') {
		throw new Error('Invalid translation response.');
	}

	return data;
};

export const translateTextBatch = async ({
	texts,
	targetLang,
	sourceLang = 'auto',
	tone = 'natural',
	preserveFormatting = true,
	apiUrl,
	timeoutMs = DEFAULT_TRANSLATE_TIMEOUT_MS,
	signal
}: TranslateTextBatchParams): Promise<TranslateTextBatchResponse> => {
	if (!Array.isArray(texts) || texts.length === 0) {
		throw new Error('Batch texts must be a non-empty list.');
	}
	if (texts.length > MAX_TRANSLATE_BATCH_ITEMS) {
		throw new Error(`Batch exceeds maximum of ${MAX_TRANSLATE_BATCH_ITEMS} items.`);
	}

	let totalChars = 0;
	let hasNonEmpty = false;
	for (let i = 0; i < texts.length; i++) {
		const item = texts[i];
		if (typeof item !== 'string') {
			throw new Error(`texts[${i}] must be a string.`);
		}
		if (item.length > MAX_TRANSLATE_TEXT_LENGTH) {
			throw new Error(`texts[${i}] exceeds maximum limit of ${MAX_TRANSLATE_TEXT_LENGTH} characters.`);
		}
		if (item.trim()) {
			hasNonEmpty = true;
		}
		totalChars += item.length;
	}
	if (!hasNonEmpty) {
		throw new Error('At least one non-empty text is required for batch translation.');
	}
	if (totalChars > MAX_TRANSLATE_BATCH_TOTAL_CHARS) {
		throw new Error(`Total batch size exceeds maximum limit of ${MAX_TRANSLATE_BATCH_TOTAL_CHARS} characters.`);
	}

	const trimmedTarget = targetLang?.trim();
	if (!trimmedTarget) {
		throw new Error('Target language is required.');
	}

	const endpoint = apiUrl !== undefined ? normalizeTranslateBatchApiUrl(apiUrl) : getTranslateBatchApiUrl();
	const data = await postTranslateJson<TranslateTextBatchResponse>(
		endpoint,
		{
			texts,
			target_lang: trimmedTarget,
			source_lang: sourceLang?.trim() || 'auto',
			tone: tone?.trim() || 'natural',
			preserve_formatting: preserveFormatting
		},
		timeoutMs,
		signal
	);

	if (!data || !Array.isArray(data.translations)) {
		throw new Error('Invalid batch translation response.');
	}

	return data;
};
