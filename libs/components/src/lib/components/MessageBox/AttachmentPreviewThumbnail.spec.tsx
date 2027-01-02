/** @jest-environment jsdom */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import AttachmentPreviewThumbnail from './AttachmentPreviewThumbnail';

const mockDispatch = jest.fn();
const mockToggleAttachmentOriginal = jest.fn((payload: unknown) => ({ type: 'references/toggleAttachmentOriginal', payload }));
const enMessage = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../../translations/src/languages/en/message.json'), 'utf8')) as Record<
	string,
	unknown
>;

jest.mock(
	'@mezon/store',
	() => ({
		referencesActions: { toggleAttachmentOriginal: (payload: unknown) => mockToggleAttachmentOriginal(payload) },
		useAppDispatch: () => mockDispatch
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons20: { mzTrash: 'trash' } }), { virtual: true });
jest.mock('../ThumbnailAttachmentRender', () => ({ RenderAttachmentThumbnail: () => null }));
jest.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, vars?: Record<string, string>) => {
			const raw = key.split('.').reduce<unknown>((acc, part) => {
				if (acc && typeof acc === 'object' && part in (acc as Record<string, unknown>)) {
					return (acc as Record<string, unknown>)[part];
				}
				return undefined;
			}, enMessage);
			if (typeof raw !== 'string') return key;
			if (!vars) return raw;
			return Object.entries(vars).reduce((s, [k, v]) => s.split(`{{${k}}}`).join(v), raw);
		}
	})
}));

describe('AttachmentPreviewThumbnail', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	const makeAttachment = (sendOriginal: boolean) => ({
		filename: 'photo.png',
		filetype: 'image/png',
		_originalFile: new File([new Uint8Array(2 * 1024 * 1024)], 'photo.png', { type: 'image/png' }),
		_compressedFile: new File([new Uint8Array(512 * 1024)], 'photo.webp', { type: 'image/webp' }),
		_sendOriginal: sendOriginal
	});

	it('renders translated badge and tooltip and dispatches toggleAttachmentOriginal', () => {
		const { getByRole, rerender } = render(
			<AttachmentPreviewThumbnail attachment={makeAttachment(false) as never} indexOfItem={2} channelId="12345" />
		);
		const optBtn = getByRole('button', { name: 'OPT' });
		expect(optBtn.getAttribute('title')).toBe('Optimized (512 KB) — click for original (2.0 MB)');
		fireEvent.click(optBtn);
		expect(mockToggleAttachmentOriginal).toHaveBeenCalledWith({ channelId: '12345', index: 2 });

		rerender(<AttachmentPreviewThumbnail attachment={makeAttachment(true) as never} indexOfItem={2} channelId="12345" />);
		const origBtn = getByRole('button', { name: 'Orig' });
		expect(origBtn.getAttribute('title')).toBe('Original (2.0 MB) — click to compress (512 KB)');
	});

	it('defines localized attachmentPreview strings and size placeholders across all 16 locales', () => {
		const langRoot = path.resolve(__dirname, '../../../../../translations/src/languages');
		const langs = fs.readdirSync(langRoot).filter((name) => fs.statSync(path.join(langRoot, name)).isDirectory());
		expect(langs).toHaveLength(16);
		for (const lang of langs) {
			const json = JSON.parse(fs.readFileSync(path.join(langRoot, lang, 'message.json'), 'utf8')) as {
				attachmentPreview?: Record<string, string>;
			};
			expect(json.attachmentPreview).toBeDefined();
			expect(json.attachmentPreview?.originalBadge?.trim().length).toBeGreaterThan(0);
			expect(json.attachmentPreview?.optimizedBadge?.trim().length).toBeGreaterThan(0);
			expect(json.attachmentPreview?.originalTooltip).toContain('{{originalSize}}');
			expect(json.attachmentPreview?.originalTooltip).toContain('{{compressedSize}}');
			expect(json.attachmentPreview?.optimizedTooltip).toContain('{{compressedSize}}');
			expect(json.attachmentPreview?.optimizedTooltip).toContain('{{originalSize}}');
		}
	});
});
