import { configureStore } from '@reduxjs/toolkit';
import { CDN_SIGNATURE_FEATURE_KEY, cdnSignatureReducer } from '../cdnSignature/cdnSignature.slice';
import {
	MAX_TRACKED_TRANSLATIONS,
	MESSAGE_TRANSLATION_FEATURE_KEY,
	TRANSLATE_TARGET_LANGUAGES,
	mapAppLocaleToTranslateLang,
	messageTranslationActions,
	messageTranslationReducer,
	selectMessageTranslationById,
	translateMessage
} from './messageTranslation.slice';
import {
	DEFAULT_TRANSLATE_API_URL,
	MAX_TRANSLATE_TEXT_LENGTH,
	TranslateApiError,
	getTranslateApiUrl,
	hasE2EEContent,
	hasSpoilerMarkup,
	maskRichTextForTranslation,
	normalizeTranslateApiUrl,
	restoreRichTextFromTranslation,
	translateText
} from './translateApi';

const mockGenerateCDNSignature = jest.fn();

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/utils', () => jest.requireActual('../../../../utils/src/lib/utils/cdnSignature'));
jest.mock('../helpers', () => ({
	getMezonCtx: () => ({}),
	ensureSession: async () => ({ client: { generateCDNSignature: mockGenerateCDNSignature }, session: { token: 'session' } })
}));

const createTestStore = (
	directEntities: Record<string, { id?: string; e2ee?: number }> = {},
	options: {
		currentChannelId?: string;
		currentClanId?: string;
		currentDirectMessageId?: string;
		currentTopicId?: string;
	} = { currentChannelId: '42', currentClanId: 'clan-1' }
) =>
	configureStore({
		reducer: {
			[MESSAGE_TRANSLATION_FEATURE_KEY]: messageTranslationReducer,
			[CDN_SIGNATURE_FEATURE_KEY]: cdnSignatureReducer,
			direct: () => ({ currentDirectMessageId: options.currentDirectMessageId, entities: directEntities }),
			clans: () => ({ currentClanId: options.currentClanId }),
			channels: () => ({
				byClans:
					options.currentClanId && options.currentChannelId
						? { [options.currentClanId]: { currentChannelId: options.currentChannelId } }
						: {}
			}),
			topicdiscussions: () => ({ currentTopicId: options.currentTopicId })
		}
	});

const createMockResponse = (status: number, body: unknown): Response =>
	({
		ok: status >= 200 && status < 300,
		status,
		json: jest.fn().mockResolvedValue(body)
	}) as unknown as Response;

const createDeferred = <T>() => {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
};

describe('translateApi', () => {
	const originalFetch = global.fetch;
	const originalEnvUrl = process.env.NX_CHAT_APP_TRANSLATE_API_URL;
	let fetchMock: jest.Mock;

	beforeEach(() => {
		fetchMock = jest.fn();
		global.fetch = fetchMock as unknown as typeof fetch;
		delete process.env.NX_CHAT_APP_TRANSLATE_API_URL;
	});

	afterEach(() => {
		jest.useRealTimers();
		global.fetch = originalFetch;
		if (originalEnvUrl === undefined) {
			delete process.env.NX_CHAT_APP_TRANSLATE_API_URL;
		} else {
			process.env.NX_CHAT_APP_TRANSLATE_API_URL = originalEnvUrl;
		}
	});

	describe('URL normalization', () => {
		it('falls back to default URL when unset or blank', () => {
			expect(normalizeTranslateApiUrl()).toBe(DEFAULT_TRANSLATE_API_URL);
			expect(normalizeTranslateApiUrl('')).toBe(DEFAULT_TRANSLATE_API_URL);
			expect(normalizeTranslateApiUrl('   ')).toBe(DEFAULT_TRANSLATE_API_URL);
			expect(getTranslateApiUrl()).toBe('https://talk.mezon.vn/api/translate');
		});

		it('normalizes base host URLs by trimming trailing slashes and appending /api/translate', () => {
			expect(normalizeTranslateApiUrl('https://talk.mezon.vn')).toBe('https://talk.mezon.vn/api/translate');
			expect(normalizeTranslateApiUrl('https://talk.mezon.vn///')).toBe('https://talk.mezon.vn/api/translate');
			expect(normalizeTranslateApiUrl('https://talk.mezon.vn/api/')).toBe('https://talk.mezon.vn/api/translate');
			expect(normalizeTranslateApiUrl('https://talk.mezon.vn/api/translate/')).toBe('https://talk.mezon.vn/api/translate');
			expect(normalizeTranslateApiUrl('https://talk.mezon.vn/v1/translate')).toBe('https://talk.mezon.vn/v1/translate');
			expect(normalizeTranslateApiUrl('https://talk.mezon.vn/translate')).toBe('https://talk.mezon.vn/translate');
		});

		it('reads NX_CHAT_APP_TRANSLATE_API_URL from process.env', () => {
			process.env.NX_CHAT_APP_TRANSLATE_API_URL = 'https://translate.example.com/';
			expect(getTranslateApiUrl()).toBe('https://translate.example.com/api/translate');
		});
	});

	describe('translateText', () => {
		it('sends expected POST payload to HMAC-signed URL without Authorization header and returns parsed response', async () => {
			const apiResp = {
				translated_text: 'Xin chào thế giới',
				source_lang: 'auto',
				target_lang: 'Vietnamese',
				model: 'qwen4',
				latency_ms: 142.5,
				usage: { total_tokens: 20 }
			};
			fetchMock.mockResolvedValueOnce(createMockResponse(200, apiResp));

			const result = await translateText({
				text: 'Hello world',
				targetLang: 'vi',
				channelId: '42',
				hmacSignature: '1791271179-9a%2BRIdL%2FTX8x1c%3D'
			});

			expect(result).toEqual(apiResp);
			expect(fetchMock).toHaveBeenCalledTimes(1);
			const [url, init] = fetchMock.mock.calls[0];
			expect(url).toBe('https://talk.mezon.vn/000000000000002a/api/translate?1791271179-9a%2BRIdL%2FTX8x1c%3D');
			expect(init.method).toBe('POST');
			expect(init.headers).toEqual({
				'Content-Type': 'application/json',
				Accept: 'application/json'
			});
			expect(init.headers.Authorization).toBeUndefined();
			expect(JSON.parse(init.body)).toEqual({
				text: 'Hello world',
				target_lang: 'vi',
				source_lang: 'auto',
				tone: 'natural',
				preserve_formatting: true
			});
		});

		it('rejects empty text, text over max length, or missing signing context without calling fetch', async () => {
			await expect(translateText({ text: '   ', targetLang: 'en', channelId: '42', hmacSignature: '179-sig' })).rejects.toThrow(
				'cannot be empty'
			);
			await expect(
				translateText({
					text: 'a'.repeat(MAX_TRANSLATE_TEXT_LENGTH + 1),
					targetLang: 'en',
					channelId: '42',
					hmacSignature: '179-sig'
				})
			).rejects.toThrow(String(MAX_TRANSLATE_TEXT_LENGTH));
			await expect(translateText({ text: 'Hello', targetLang: '  ', channelId: '42', hmacSignature: '179-sig' })).rejects.toThrow(
				'Target language is required'
			);
			await expect(translateText({ text: 'Hello', targetLang: 'vi' })).rejects.toThrow('Unable to sign translation request.');
			await expect(translateText({ text: 'Hello', targetLang: 'vi', channelId: '0', hmacSignature: '179-sig' })).rejects.toThrow(
				'Unable to sign translation request.'
			);
			expect(fetchMock).not.toHaveBeenCalled();
		});

		it('surfaces FastAPI JSON detail on HTTP error responses', async () => {
			fetchMock.mockResolvedValueOnce(createMockResponse(502, { detail: 'Translation backend unreachable' }));

			try {
				await translateText({ text: 'Hello', targetLang: 'vi', channelId: '42', hmacSignature: '179-sig' });
				fail('Expected translateText to reject');
			} catch (error) {
				expect(error).toBeInstanceOf(TranslateApiError);
				expect((error as TranslateApiError).status).toBe(502);
				expect((error as Error).message).toBe('Translation backend unreachable');
			}
		});

		it.each([403, 401])('refreshes HMAC signature and retries once on HTTP %i', async (status) => {
			const getHmacSignature = jest.fn().mockResolvedValueOnce('1791271179-old%3D').mockResolvedValueOnce('1791271209-new%3D');
			fetchMock.mockResolvedValueOnce(createMockResponse(status, { detail: 'Signature expired' })).mockResolvedValueOnce(
				createMockResponse(200, {
					translated_text: 'Xin chào',
					source_lang: 'auto',
					target_lang: 'Vietnamese',
					model: 'qwen4',
					latency_ms: 42,
					usage: {}
				})
			);

			const result = await translateText({
				text: 'Hello',
				targetLang: 'vi',
				channelId: '42',
				getHmacSignature
			});

			expect(result.translated_text).toBe('Xin chào');
			expect(getHmacSignature).toHaveBeenNthCalledWith(1);
			expect(getHmacSignature).toHaveBeenNthCalledWith(2, '1791271179-old%3D');
			expect(fetchMock).toHaveBeenCalledTimes(2);
			expect(fetchMock.mock.calls[0][0]).toBe('https://talk.mezon.vn/000000000000002a/api/translate?1791271179-old%3D');
			expect(fetchMock.mock.calls[1][0]).toBe('https://talk.mezon.vn/000000000000002a/api/translate?1791271209-new%3D');
			expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
			expect(fetchMock.mock.calls[1][1].headers.Authorization).toBeUndefined();
		});

		it('handles request timeout via AbortController', async () => {
			jest.useFakeTimers();
			fetchMock.mockImplementationOnce((_url: string, init: RequestInit) => {
				return new Promise((_resolve, reject) => {
					init.signal?.addEventListener('abort', () => {
						const abortErr = new Error('Aborted');
						abortErr.name = 'AbortError';
						reject(abortErr);
					});
				});
			});

			const promise = translateText({
				text: 'Hello',
				targetLang: 'vi',
				channelId: '42',
				hmacSignature: '179-sig',
				timeoutMs: 500
			});
			jest.advanceTimersByTime(500);

			await expect(promise).rejects.toThrow('Translation request timed out.');
		});
	});

	describe('rich text masking and gating', () => {
		it('detects E2EE and spoiler content accurately', () => {
			expect(hasE2EEContent({ e2ee: 1 })).toBe(true);
			expect(hasE2EEContent({ e2ee: 0 })).toBe(false);
			expect(hasE2EEContent({})).toBe(false);

			expect(hasSpoilerMarkup({ mk: [{ type: 'sp', s: 0, e: 6 }] })).toBe(true);
			expect(hasSpoilerMarkup({ mk: [{ type: 'lk', s: 0, e: 16 }] })).toBe(false);
			expect(hasSpoilerMarkup({})).toBe(false);
		});

		it('masks and restores mentions, links, emojis, and code spans across reordered translations', () => {
			const text = 'Hey @alice check https://mezon.ai :wave: `run()`';
			const rich = {
				t: text,
				mentions: [{ s: 4, e: 10, user_id: 'u1' }],
				mk: [
					{ s: 17, e: 33, type: 'lk' },
					{ s: 41, e: 48, type: 'c' }
				],
				ej: [{ s: 34, e: 40, emojiid: 'e99' }]
			};
			const masked = maskRichTextForTranslation(text, rich);
			expect(masked.hasTranslatableText).toBe(true);
			expect(masked.maskedText).toBe('Hey {MZT0} check {MZT1} {MZT2} {MZT3}');

			const restored = restoreRichTextFromTranslation('Này {MZT0}, chạy {MZT3} rồi xem {MZT1} {MZT2}', masked);
			expect(restored.text).toBe('Này @alice, chạy `run()` rồi xem https://mezon.ai :wave:');
			expect(restored.content?.t).toBe(restored.text);

			const m = restored.content?.mentions?.[0];
			expect(restored.text.slice(m?.s, m?.e)).toBe('@alice');
			expect(m?.user_id).toBe('u1');

			const ej = restored.content?.ej?.[0];
			expect(restored.text.slice(ej?.s, ej?.e)).toBe(':wave:');
			expect(ej?.emojiid).toBe('e99');

			const mks = restored.content?.mk ?? [];
			expect(mks).toHaveLength(2);
			expect(restored.text.slice(mks[0].s, mks[0].e)).toBe('`run()`');
			expect(restored.text.slice(mks[1].s, mks[1].e)).toBe('https://mezon.ai');
		});

		it('marks token-only messages as not translatable', () => {
			const text = ':wave: https://mezon.ai';
			const masked = maskRichTextForTranslation(text, {
				t: text,
				ej: [{ s: 0, e: 6, emojiid: 'e99' }],
				mk: [{ s: 7, e: 23, type: 'lk' }]
			});
			expect(masked.hasTranslatableText).toBe(false);
		});

		it('preserves trailing OGP preview and invite tokens with e = s + 1 after translation', () => {
			const text = 'Check out https://mezon.ai/invite/abc';
			const masked = maskRichTextForTranslation(text, {
				t: text,
				mk: [
					{ s: 10, e: 37, type: 'lk' },
					{ s: 37, e: 38, type: 'lk_ogp', url: 'https://mezon.ai/invite/abc', title: 'Invite' },
					{ s: 38, e: 39, type: 'lk_ogp', url: 'https://example.com', title: 'Example' }
				]
			});
			expect(masked.hasTranslatableText).toBe(true);
			expect(masked.maskedText).toBe('Check out {MZT0}');

			const restored = restoreRichTextFromTranslation('Xem thử {MZT0}', masked);
			expect(restored.text).toBe('Xem thử https://mezon.ai/invite/abc');
			const mks = restored.content?.mk ?? [];
			expect(mks).toHaveLength(3);
			expect(mks[0]).toMatchObject({ type: 'lk', s: 8, e: 35 });
			expect(mks[1]).toMatchObject({
				type: 'lk_ogp',
				url: 'https://mezon.ai/invite/abc',
				title: 'Invite',
				s: restored.text.length,
				e: restored.text.length + 1
			});
			expect(mks[2]).toMatchObject({
				type: 'lk_ogp',
				url: 'https://example.com',
				title: 'Example',
				s: restored.text.length + 1,
				e: restored.text.length + 2
			});
		});
	});
});

describe('mapAppLocaleToTranslateLang', () => {
	it('maps all 16 Mezon app locales accurately', () => {
		expect(mapAppLocaleToTranslateLang('en')).toBe('en');
		expect(mapAppLocaleToTranslateLang('vi')).toBe('vi');
		expect(mapAppLocaleToTranslateLang('ru')).toBe('ru');
		expect(mapAppLocaleToTranslateLang('es')).toBe('es');
		expect(mapAppLocaleToTranslateLang('de')).toBe('de');
		expect(mapAppLocaleToTranslateLang('it')).toBe('it');
		expect(mapAppLocaleToTranslateLang('pt')).toBe('pt');
		expect(mapAppLocaleToTranslateLang('fr')).toBe('fr');
		expect(mapAppLocaleToTranslateLang('jpn')).toBe('ja');
		expect(mapAppLocaleToTranslateLang('kr')).toBe('ko');
		expect(mapAppLocaleToTranslateLang('ukr')).toBe('Ukrainian');
		expect(mapAppLocaleToTranslateLang('swe')).toBe('Swedish');
		expect(mapAppLocaleToTranslateLang('blr')).toBe('Belarusian');
		expect(mapAppLocaleToTranslateLang('pl')).toBe('Polish');
		expect(mapAppLocaleToTranslateLang('nl')).toBe('Dutch');
		expect(mapAppLocaleToTranslateLang('tt')).toBe('Tatar');
	});

	it('handles regional tags, casing, and unknown fallbacks', () => {
		expect(mapAppLocaleToTranslateLang('EN-US')).toBe('en');
		expect(mapAppLocaleToTranslateLang('zh-TW')).toBe('zh-tw');
		expect(mapAppLocaleToTranslateLang('zh_CN')).toBe('zh');
		expect(mapAppLocaleToTranslateLang(undefined)).toBe('en');
		expect(mapAppLocaleToTranslateLang('')).toBe('en');
		expect(mapAppLocaleToTranslateLang('xx-unknown')).toBe('en');
	});

	it('exposes the supported target languages list covering every mapped app locale', () => {
		const codes = TRANSLATE_TARGET_LANGUAGES.map((l) => l.code);
		expect(codes).toEqual([
			'en',
			'vi',
			'ja',
			'ko',
			'zh',
			'zh-tw',
			'fr',
			'de',
			'es',
			'pt',
			'it',
			'ru',
			'Ukrainian',
			'Polish',
			'Dutch',
			'Swedish',
			'Belarusian',
			'Tatar',
			'th',
			'id',
			'ms',
			'hi',
			'ar'
		]);

		for (const locale of ['en', 'vi', 'ru', 'es', 'de', 'it', 'pt', 'fr', 'jpn', 'kr', 'ukr', 'swe', 'blr', 'pl', 'nl', 'tt']) {
			expect(codes).toContain(mapAppLocaleToTranslateLang(locale));
		}
	});
});

describe('messageTranslationSlice', () => {
	const originalFetch = global.fetch;
	let fetchMock: jest.Mock;

	beforeEach(() => {
		fetchMock = jest.fn();
		global.fetch = fetchMock as unknown as typeof fetch;
		mockGenerateCDNSignature.mockReset();
		mockGenerateCDNSignature.mockResolvedValue({ signature: '1791271179-testmac%3D' });
	});

	afterEach(() => {
		global.fetch = originalFetch;
	});

	it('translates a message, caches result, and reuses cache on hide + re-show without network call', async () => {
		const store = createTestStore();
		fetchMock.mockResolvedValueOnce(
			createMockResponse(200, {
				translated_text: 'Xin chào',
				source_lang: 'auto',
				target_lang: 'Vietnamese',
				model: 'qwen4',
				latency_ms: 100,
				usage: {}
			})
		);

		await store.dispatch(translateMessage({ messageId: 'm1', text: 'Hello', targetLang: 'vi' }));

		let entry = selectMessageTranslationById(store.getState(), 'm1');
		expect(entry).toMatchObject({
			sourceText: 'Hello',
			targetLang: 'vi',
			status: 'succeeded',
			translatedText: 'Xin chào',
			visible: true,
			cache: { vi: 'Xin chào' }
		});
		expect(fetchMock).toHaveBeenCalledTimes(1);

		// Hide preserves cache
		store.dispatch(messageTranslationActions.hideMessageTranslation('m1'));
		entry = selectMessageTranslationById(store.getState(), 'm1');
		expect(entry?.visible).toBe(false);
		expect(entry?.cache).toEqual({ vi: 'Xin chào' });

		// Re-show hits cache without calling fetch
		await store.dispatch(translateMessage({ messageId: 'm1', text: 'Hello', targetLang: 'vi' }));
		entry = selectMessageTranslationById(store.getState(), 'm1');
		expect(entry?.visible).toBe(true);
		expect(entry?.status).toBe('succeeded');
		expect(entry?.translatedText).toBe('Xin chào');
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('switches languages, caches each language, and invalidates cache when source text changes', async () => {
		const store = createTestStore();
		fetchMock
			.mockResolvedValueOnce(
				createMockResponse(200, {
					translated_text: 'Xin chào',
					source_lang: 'auto',
					target_lang: 'Vietnamese',
					model: 'qwen4',
					latency_ms: 100,
					usage: {}
				})
			)
			.mockResolvedValueOnce(
				createMockResponse(200, {
					translated_text: 'こんにちは',
					source_lang: 'auto',
					target_lang: 'Japanese',
					model: 'qwen4',
					latency_ms: 100,
					usage: {}
				})
			)
			.mockResolvedValueOnce(
				createMockResponse(200, {
					translated_text: 'Tạm biệt',
					source_lang: 'auto',
					target_lang: 'Vietnamese',
					model: 'qwen4',
					latency_ms: 100,
					usage: {}
				})
			);

		await store.dispatch(translateMessage({ messageId: 'm1', text: 'Hello', targetLang: 'vi' }));
		await store.dispatch(translateMessage({ messageId: 'm1', text: 'Hello', targetLang: 'ja' }));
		expect(fetchMock).toHaveBeenCalledTimes(2);

		// Switching back to vi uses cache
		await store.dispatch(translateMessage({ messageId: 'm1', text: 'Hello', targetLang: 'vi' }));
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(selectMessageTranslationById(store.getState(), 'm1')?.translatedText).toBe('Xin chào');
		expect(selectMessageTranslationById(store.getState(), 'm1')?.cache).toEqual({
			vi: 'Xin chào',
			ja: 'こんにちは'
		});

		// Message edited -> sourceText changed -> cache invalidated & refetched
		await store.dispatch(translateMessage({ messageId: 'm1', text: 'Goodbye', targetLang: 'vi' }));
		expect(fetchMock).toHaveBeenCalledTimes(3);
		expect(selectMessageTranslationById(store.getState(), 'm1')).toMatchObject({
			sourceText: 'Goodbye',
			targetLang: 'vi',
			translatedText: 'Tạm biệt',
			cache: { vi: 'Tạm biệt' }
		});
	});

	it('ignores stale async response when user switches language mid-request', async () => {
		const store = createTestStore();
		const slowVi = createDeferred<Response>();
		const fastJa = createDeferred<Response>();

		fetchMock.mockReturnValueOnce(slowVi.promise).mockReturnValueOnce(fastJa.promise);

		const viPromise = store.dispatch(translateMessage({ messageId: 'm1', text: 'Hello', targetLang: 'vi' }));
		const jaPromise = store.dispatch(translateMessage({ messageId: 'm1', text: 'Hello', targetLang: 'ja' }));

		fastJa.resolve(
			createMockResponse(200, {
				translated_text: 'こんにちは',
				source_lang: 'auto',
				target_lang: 'Japanese',
				model: 'qwen4',
				latency_ms: 50,
				usage: {}
			})
		);
		await jaPromise;

		slowVi.resolve(
			createMockResponse(200, {
				translated_text: 'Xin chào',
				source_lang: 'auto',
				target_lang: 'Vietnamese',
				model: 'qwen4',
				latency_ms: 500,
				usage: {}
			})
		);
		await viPromise;

		const entry = selectMessageTranslationById(store.getState(), 'm1');
		expect(entry?.targetLang).toBe('ja');
		expect(entry?.translatedText).toBe('こんにちは');
		expect(entry?.status).toBe('succeeded');
	});

	it('ignores stale async response when user hides translation mid-request', async () => {
		const store = createTestStore();
		const deferred = createDeferred<Response>();
		fetchMock.mockReturnValueOnce(deferred.promise);

		const reqPromise = store.dispatch(translateMessage({ messageId: 'm1', text: 'Hello', targetLang: 'vi' }));
		expect(selectMessageTranslationById(store.getState(), 'm1')?.status).toBe('loading');

		store.dispatch(messageTranslationActions.hideMessageTranslation('m1'));
		expect(selectMessageTranslationById(store.getState(), 'm1')?.visible).toBe(false);

		deferred.resolve(
			createMockResponse(200, {
				translated_text: 'Xin chào',
				source_lang: 'auto',
				target_lang: 'Vietnamese',
				model: 'qwen4',
				latency_ms: 200,
				usage: {}
			})
		);
		await reqPromise;

		const entry = selectMessageTranslationById(store.getState(), 'm1');
		expect(entry?.visible).toBe(false);
		expect(entry?.translatedText).toBeUndefined();
		expect(entry?.status).toBe('idle');
	});

	it('handles API errors and allows force retry to recover', async () => {
		const store = createTestStore();
		fetchMock.mockResolvedValueOnce(createMockResponse(504, { detail: 'Translation backend timed out.' })).mockResolvedValueOnce(
			createMockResponse(200, {
				translated_text: 'Xin chào',
				source_lang: 'auto',
				target_lang: 'Vietnamese',
				model: 'qwen4',
				latency_ms: 90,
				usage: {}
			})
		);

		await store.dispatch(translateMessage({ messageId: 'm1', text: 'Hello', targetLang: 'vi' }));
		let entry = selectMessageTranslationById(store.getState(), 'm1');
		expect(entry?.status).toBe('failed');
		expect(entry?.error).toBe('Translation backend timed out.');
		expect(entry?.visible).toBe(true);

		await store.dispatch(translateMessage({ messageId: 'm1', text: 'Hello', targetLang: 'vi', force: true }));
		entry = selectMessageTranslationById(store.getState(), 'm1');
		expect(entry?.status).toBe('succeeded');
		expect(entry?.translatedText).toBe('Xin chào');
		expect(entry?.error).toBeUndefined();
	});

	it('clears a tracked message entry and enforces max tracked messages cap', async () => {
		const store = createTestStore();
		fetchMock.mockImplementation(async () =>
			createMockResponse(200, {
				translated_text: 'Translated',
				source_lang: 'auto',
				target_lang: 'English',
				model: 'qwen4',
				latency_ms: 10,
				usage: {}
			})
		);

		for (let i = 0; i < MAX_TRACKED_TRANSLATIONS + 5; i++) {
			await store.dispatch(translateMessage({ messageId: `msg-${i}`, text: `Text ${i}`, targetLang: 'en' }));
		}

		const sliceState = store.getState()[MESSAGE_TRANSLATION_FEATURE_KEY];
		expect(Object.keys(sliceState.entities).length).toBe(MAX_TRACKED_TRANSLATIONS);
		expect(sliceState.order.length).toBe(MAX_TRACKED_TRANSLATIONS);
		expect(selectMessageTranslationById(store.getState(), 'msg-0')).toBeUndefined();
		expect(selectMessageTranslationById(store.getState(), `msg-${MAX_TRACKED_TRANSLATIONS + 4}`)).toBeDefined();

		store.dispatch(messageTranslationActions.clearMessageTranslation(`msg-${MAX_TRACKED_TRANSLATIONS + 4}`));
		expect(selectMessageTranslationById(store.getState(), `msg-${MAX_TRACKED_TRANSLATIONS + 4}`)).toBeUndefined();
	});

	it('toggles showingOriginal and resets it when re-translating', async () => {
		const store = createTestStore();
		fetchMock.mockResolvedValueOnce(
			createMockResponse(200, {
				translated_text: 'Xin chào',
				source_lang: 'auto',
				target_lang: 'Vietnamese',
				model: 'qwen4',
				latency_ms: 80,
				usage: {}
			})
		);

		await store.dispatch(translateMessage({ messageId: 'm-toggle', text: 'Hello', targetLang: 'vi' }));
		expect(selectMessageTranslationById(store.getState(), 'm-toggle')).toMatchObject({
			visible: true,
			showingOriginal: false,
			status: 'succeeded',
			translatedText: 'Xin chào'
		});

		store.dispatch(messageTranslationActions.setMessageTranslationShowOriginal({ messageId: 'm-toggle', showingOriginal: true }));
		expect(selectMessageTranslationById(store.getState(), 'm-toggle')).toMatchObject({
			visible: true,
			showingOriginal: true,
			translatedText: 'Xin chào'
		});

		store.dispatch(messageTranslationActions.setMessageTranslationShowOriginal({ messageId: 'm-toggle', showingOriginal: false }));
		expect(selectMessageTranslationById(store.getState(), 'm-toggle')).toMatchObject({
			visible: true,
			showingOriginal: false,
			translatedText: 'Xin chào'
		});

		// Switching language while showing original flips back to translated view
		store.dispatch(messageTranslationActions.setMessageTranslationShowOriginal({ messageId: 'm-toggle', showingOriginal: true }));
		await store.dispatch(translateMessage({ messageId: 'm-toggle', text: 'Hello', targetLang: 'vi' }));
		expect(selectMessageTranslationById(store.getState(), 'm-toggle')).toMatchObject({
			visible: true,
			showingOriginal: false,
			status: 'succeeded',
			translatedText: 'Xin chào'
		});
	});

	it('isolates same messageId across channels and clears only the deleted channel entry', async () => {
		const store = createTestStore();
		fetchMock
			.mockResolvedValueOnce(
				createMockResponse(200, {
					translated_text: 'Channel A translation',
					source_lang: 'auto',
					target_lang: 'Vietnamese',
					model: 'qwen4',
					latency_ms: 40,
					usage: {}
				})
			)
			.mockResolvedValueOnce(
				createMockResponse(200, {
					translated_text: 'Channel B translation',
					source_lang: 'auto',
					target_lang: 'Vietnamese',
					model: 'qwen4',
					latency_ms: 40,
					usage: {}
				})
			);

		await store.dispatch(translateMessage({ channelId: 'chan-a', messageId: '42', text: 'Hello', targetLang: 'vi' }));
		await store.dispatch(translateMessage({ channelId: 'chan-b', messageId: '42', text: 'Hello', targetLang: 'vi' }));

		expect(selectMessageTranslationById(store.getState(), '42', 'chan-a')?.translatedText).toBe('Channel A translation');
		expect(selectMessageTranslationById(store.getState(), '42', 'chan-b')?.translatedText).toBe('Channel B translation');

		// Deleting message 42 in chan-a must not clear chan-b's translation
		store.dispatch({ type: 'messages/remove', payload: { channelId: 'chan-a', messageId: '42' } });
		expect(selectMessageTranslationById(store.getState(), '42', 'chan-a')).toBeUndefined();
		expect(selectMessageTranslationById(store.getState(), '42', 'chan-b')?.translatedText).toBe('Channel B translation');

		// Realtime ChatRemove (code 2) on chan-b clears chan-b
		store.dispatch({
			type: 'messages/newMessage',
			payload: { code: 2, channel_id: 'chan-b', id: '42' }
		});
		expect(selectMessageTranslationById(store.getState(), '42', 'chan-b')).toBeUndefined();
	});

	it('resets all entries on logout and messages/removeAll', async () => {
		const store = createTestStore();
		fetchMock.mockResolvedValue(
			createMockResponse(200, {
				translated_text: 'Secret translation',
				source_lang: 'auto',
				target_lang: 'Vietnamese',
				model: 'qwen4',
				latency_ms: 30,
				usage: {}
			})
		);

		await store.dispatch(translateMessage({ channelId: 'chan-1', messageId: '1', text: 'Secret', targetLang: 'vi' }));
		expect(selectMessageTranslationById(store.getState(), '1', 'chan-1')).toBeDefined();

		store.dispatch({ type: 'auth/setLogout' });
		expect(store.getState()[MESSAGE_TRANSLATION_FEATURE_KEY]).toEqual({ entities: {}, order: [] });

		await store.dispatch(translateMessage({ channelId: 'chan-1', messageId: '2', text: 'Secret 2', targetLang: 'vi' }));
		expect(selectMessageTranslationById(store.getState(), '2', 'chan-1')).toBeDefined();

		store.dispatch({ type: 'messages/removeAll' });
		expect(store.getState()[MESSAGE_TRANSLATION_FEATURE_KEY]).toEqual({ entities: {}, order: [] });
	});

	it('refuses to send E2EE, E2EE-DM, or spoiler messages to the translation API', async () => {
		const store = createTestStore({
			'dm-e2ee': { e2ee: 1 },
			'dm-plain': { e2ee: 0 }
		});

		await store.dispatch(
			translateMessage({
				channelId: 'dm-1',
				messageId: 'm-e2ee',
				text: 'Secret DM',
				targetLang: 'vi',
				richContent: { t: 'Secret DM', e2ee: 1 }
			})
		);
		await store.dispatch(
			translateMessage({
				channelId: 'dm-e2ee',
				messageId: 'm-optimistic-e2ee',
				text: 'Just sent in E2EE DM without content.e2ee',
				targetLang: 'vi',
				richContent: { t: 'Just sent in E2EE DM without content.e2ee' }
			})
		);
		await store.dispatch(
			translateMessage({
				channelId: 'ch-1',
				messageId: 'm-spoiler',
				text: 'Hidden secret',
				targetLang: 'vi',
				richContent: { t: 'Hidden secret', mk: [{ type: 'sp', s: 7, e: 13 }] }
			})
		);

		expect(fetchMock).not.toHaveBeenCalled();
		expect(selectMessageTranslationById(store.getState(), 'm-e2ee', 'dm-1')?.status).toBe('failed');
		expect(selectMessageTranslationById(store.getState(), 'm-optimistic-e2ee', 'dm-e2ee')?.status).toBe('failed');
		expect(selectMessageTranslationById(store.getState(), 'm-spoiler', 'ch-1')?.status).toBe('failed');

		// Non-E2EE DM still translates normally
		fetchMock.mockResolvedValueOnce(
			createMockResponse(200, {
				translated_text: 'Xin chào',
				source_lang: 'auto',
				target_lang: 'Vietnamese',
				model: 'qwen4',
				latency_ms: 20,
				usage: {}
			})
		);
		await store.dispatch(
			translateMessage({
				channelId: 'dm-plain',
				messageId: 'm-plain',
				text: 'Hello',
				targetLang: 'vi',
				richContent: { t: 'Hello' }
			})
		);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(selectMessageTranslationById(store.getState(), 'm-plain', 'dm-plain')?.status).toBe('succeeded');
	});

	it('masks rich tokens when dispatching translateMessage and caches restored translatedContent', async () => {
		const store = createTestStore();
		const text = 'Hi @alice see https://mezon.ai';
		const richContent = {
			t: text,
			mentions: [{ s: 3, e: 9, user_id: 'u1' }],
			mk: [{ s: 14, e: 30, type: 'lk' }]
		};
		fetchMock.mockResolvedValueOnce(
			createMockResponse(200, {
				translated_text: 'Chào {MZT0} xem {MZT1}',
				source_lang: 'auto',
				target_lang: 'Vietnamese',
				model: 'qwen4',
				latency_ms: 40,
				usage: {}
			})
		);

		await store.dispatch(translateMessage({ channelId: 'ch-1', messageId: 'm-rich', text, targetLang: 'vi', richContent }));

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [, init] = fetchMock.mock.calls[0];
		expect(JSON.parse(init.body).text).toBe('Hi {MZT0} see {MZT1}');

		const entry = selectMessageTranslationById(store.getState(), 'm-rich', 'ch-1');
		expect(entry?.translatedText).toBe('Chào @alice xem https://mezon.ai');
		expect(entry?.translatedContent?.mentions?.[0]).toMatchObject({ user_id: 'u1', s: 5, e: 11 });
		expect(entry?.translatedContent?.mk?.[0]).toMatchObject({ type: 'lk', s: 16, e: 32 });

		// Cache hit preserves translatedContent without another network call
		store.dispatch(messageTranslationActions.hideMessageTranslation({ channelId: 'ch-1', messageId: 'm-rich' }));
		await store.dispatch(translateMessage({ channelId: 'ch-1', messageId: 'm-rich', text, targetLang: 'vi', richContent }));
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(selectMessageTranslationById(store.getState(), 'm-rich', 'ch-1')?.translatedContent?.mk?.[0]).toMatchObject({
			type: 'lk',
			s: 16,
			e: 32
		});
	});

	it('signs translate request using CDN HMAC token without Authorization header and retries once on 403/401', async () => {
		const now = jest.spyOn(Date, 'now').mockReturnValue(1_791_271_179_000);
		const store = createTestStore();
		mockGenerateCDNSignature
			.mockResolvedValueOnce({ signature: '1791271179-first%3D' })
			.mockResolvedValueOnce({ signature: '1791271209-second%3D' });
		fetchMock
			.mockImplementationOnce(async () => {
				now.mockReturnValue(1_791_271_179_000 + 30_000);
				return createMockResponse(403, { detail: 'Expired token' });
			})
			.mockResolvedValueOnce(
				createMockResponse(200, {
					translated_text: 'Xin chào',
					source_lang: 'auto',
					target_lang: 'Vietnamese',
					model: 'qwen4',
					latency_ms: 50,
					usage: {}
				})
			);

		await store.dispatch(translateMessage({ channelId: '100', messageId: 'm-hmac-retry', text: 'Hello', targetLang: 'vi' }));

		expect(mockGenerateCDNSignature).toHaveBeenCalledTimes(2);
		expect(mockGenerateCDNSignature).toHaveBeenNthCalledWith(1, { token: 'session' }, { channel_id: '100' });
		expect(mockGenerateCDNSignature).toHaveBeenNthCalledWith(2, { token: 'session' }, { channel_id: '100' });
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(fetchMock.mock.calls[0][0]).toBe('https://talk.mezon.vn/0000000000000064/api/translate?1791271179-first%3D');
		expect(fetchMock.mock.calls[1][0]).toBe('https://talk.mezon.vn/0000000000000064/api/translate?1791271209-second%3D');
		expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
		expect(fetchMock.mock.calls[1][1].headers.Authorization).toBeUndefined();
		expect(selectMessageTranslationById(store.getState(), 'm-hmac-retry', '100')).toMatchObject({
			status: 'succeeded',
			translatedText: 'Xin chào'
		});
		now.mockRestore();
	});

	it('falls back to active channel ID for topic messages and fails cleanly if signing fails', async () => {
		const store = createTestStore({}, { currentChannelId: '42', currentClanId: 'clan-1', currentTopicId: '999' });
		fetchMock.mockResolvedValueOnce(
			createMockResponse(200, {
				translated_text: 'Xin chào',
				source_lang: 'auto',
				target_lang: 'Vietnamese',
				model: 'qwen4',
				latency_ms: 30,
				usage: {}
			})
		);

		await store.dispatch(translateMessage({ channelId: '999', messageId: 'm-topic', text: 'Hello', targetLang: 'vi' }));
		expect(mockGenerateCDNSignature).toHaveBeenCalledWith({ token: 'session' }, { channel_id: '42' });
		expect(fetchMock.mock.calls[0][0]).toBe('https://talk.mezon.vn/000000000000002a/api/translate?1791271179-testmac%3D');

		const unsignedStore = createTestStore({}, {});
		mockGenerateCDNSignature.mockReset();
		await unsignedStore.dispatch(translateMessage({ messageId: 'm-no-sig', text: 'Hello', targetLang: 'vi' }));
		expect(mockGenerateCDNSignature).not.toHaveBeenCalled();
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(selectMessageTranslationById(unsignedStore.getState(), 'm-no-sig')).toMatchObject({
			status: 'failed',
			error: 'Unable to sign translation request.'
		});
	});
});
