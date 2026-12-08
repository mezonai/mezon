import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockSanitizeMessageHtml = jest.fn((html: string) => html);

jest.mock('@floating-ui/react', () => ({
	autoUpdate: jest.fn(),
	flip: jest.fn(),
	offset: jest.fn(),
	shift: jest.fn(),
	useFloating: () => ({ refs: { setReference: jest.fn(), setFloating: jest.fn() }, floatingStyles: {} })
}));

jest.mock(
	'@mezon/utils',
	() => ({
		ID_MENTION_HERE: 'here-id',
		IS_MAC_OS: false,
		IS_SAFARI: false,
		escapeMatchedInlineStyles: (text: string) => text,
		generateE2eId: (id: string) => id,
		getPastedFiles: () => [],
		sanitizeMessageHtml: (html: string) => mockSanitizeMessageHtml(html)
	}),
	{ virtual: true }
);

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));

jest.mock('./Mention', () => ({
	__esModule: true,
	default: () => null
}));

jest.mock('./parseHtmlAsFormattedText', () => ({
	__esModule: true,
	default: jest.fn(() => ({ text: '', entities: [] }))
}));

jest.mock('./utils/cleanHtml', () => ({
	clearMentionReplacer: (text: string) => text,
	convertPastedHtmlToMarkdown: (html: string) => html,
	forgetComposerCopy: jest.fn(),
	isComposerCopy: () => false,
	preparePastedHtml: (html: string) => html,
	rememberComposerCopy: jest.fn(),
	renderPastedMarkdown: (text: string) => text,
	shouldKeepPastedText: () => false
}));

describe('MentionsInput prepareForRegExp', () => {
	const originalDocument = globalThis.document;
	let createElementSpy: jest.Mock;

	beforeEach(() => {
		jest.resetModules();
		mockSanitizeMessageHtml.mockClear();

		createElementSpy = jest.fn(() => {
			let rawHtml = '';
			const entityReplacements: Array<{ original: string; replaced: string }> = [];
			return {
				set innerHTML(value: string) {
					rawHtml = value;
					entityReplacements.length = 0;
				},
				get innerHTML() {
					return rawHtml;
				},
				querySelectorAll(selector: string) {
					if (selector !== '[data-entity-type]') return [];
					const matches = rawHtml.match(/<[^>]*data-entity-type="[^"]*"[^>]*>.*?<\/[^>]+>/g) || [];
					return matches.map((match) => ({
						set textContent(next: string) {
							entityReplacements.push({ original: match, replaced: next });
						}
					}));
				},
				get textContent() {
					let output = rawHtml;
					for (const item of entityReplacements) {
						output = output.replace(item.original, item.replaced);
					}
					return output.replace(/<[^>]+>/g, '');
				}
			};
		});

		Object.defineProperty(globalThis, 'document', {
			value: {
				createElement: createElementSpy
			},
			configurable: true,
			writable: true
		});
	});

	afterEach(() => {
		Object.defineProperty(globalThis, 'document', {
			value: originalDocument,
			configurable: true,
			writable: true
		});
	});

	it('caches the last html-to-text conversion and calls sanitizeMessageHtml once for repeated identical inputs', async () => {
		const { prepareForRegExp } = await import('./MentionsInput');

		const results = Array.from({ length: 5 }, () => prepareForRegExp('hello&nbsp;@alice\n'));

		expect(results).toEqual(['hello @alice ', 'hello @alice ', 'hello @alice ', 'hello @alice ', 'hello @alice ']);
		expect(mockSanitizeMessageHtml).toHaveBeenCalledTimes(1);
		expect(createElementSpy).toHaveBeenCalledTimes(1);

		const nextResult = prepareForRegExp('hello @bob');

		expect(nextResult).toBe('hello @bob');
		expect(mockSanitizeMessageHtml).toHaveBeenCalledTimes(2);
		expect(createElementSpy).toHaveBeenCalledTimes(2);
	});

	it('replaces entity elements with zero-width space and handles initial empty string correctly', async () => {
		const { prepareForRegExp } = await import('./MentionsInput');

		expect(prepareForRegExp('')).toBe('');
		expect(prepareForRegExp('')).toBe('');
		expect(mockSanitizeMessageHtml).toHaveBeenCalledTimes(1);

		const withEntity = prepareForRegExp('hi <span data-entity-type="MessageEntityMentionName">@alice</span> @bo');

		expect(withEntity).toBe('hi \u200B @bo');
		expect(mockSanitizeMessageHtml).toHaveBeenCalledTimes(2);
	});
});
