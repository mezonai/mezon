import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type * as ReactTypes from 'react';
import type { ReactElement } from 'react';
import ModalSticker, { EGraphicType } from './ModalEditSticker';

type Node = {
	props: Record<string, unknown>;
};

type RenderResult = {
	root: { findByType: (type: unknown) => Node; findAllByType: (type: string) => Node[] };
	unmount: () => void;
};

const { CLAN_UPLOAD_LIMITS_FREE } = jest.requireActual<{ CLAN_UPLOAD_LIMITS_FREE: { stickers: number } }>(
	'../../../../../../utils/src/lib/utils/planLimits'
);

const { act, create } = jest.requireActual<{
	act: (fn: () => Promise<void> | void) => Promise<void>;
	create: (element: ReactElement, options?: { createNodeMock?: (el: ReactElement) => unknown }) => RenderResult;
}>('react-test-renderer');

const mockDispatch = jest.fn();
const mockUploadEmoticon = jest.fn<() => Promise<{ url: string }>>();
const mockCreateEmojiRejected = jest.fn();

let mockEmojis: Array<{ id: string; is_for_sale?: boolean; shortname?: string; clan_id?: string }> = [];
let mockStickers: Array<{ id: string; is_for_sale?: boolean; shortname?: string; clan_id?: string }> = [];
const mockSelectEmojiByClanId = jest.fn((_state: unknown, clanId: string) => mockEmojis.filter((item) => !item.clan_id || item.clan_id === clanId));
let mockIsClanPro = false;
let mockIsForSale = false;

jest.mock('@mezon/core', () => ({ useEscapeKeyClose: jest.fn() }), { virtual: true });

jest.mock(
	'@mezon/store',
	() => ({
		createSticker: Object.assign(jest.fn(), { rejected: { match: () => false } }),
		emojiSuggestionActions: {
			createEmojiSetting: Object.assign(
				jest.fn((payload: unknown) => ({ type: 'settingClanEmoji/createEmoji', payload })),
				{ rejected: { match: (res: unknown) => mockCreateEmojiRejected(res) } }
			),
			fetchEmoji: jest.fn((payload: unknown) => ({ type: 'emoji/fetchEmoji', payload })),
			updateEmojiSetting: jest.fn()
		},
		planLimitActions: { show: (payload: unknown) => ({ type: 'planLimit/show', payload }) },
		selectCurrentClanId: () => 'clan-1',
		selectCurrentClanProPlan: () => mockIsClanPro,
		selectEmojiByClanId: (...args: unknown[]) => mockSelectEmojiByClanId(...(args as [unknown, string])),
		selectStickersByClanIdSelector: () => mockStickers,
		settingClanStickerActions: { fetchStickerByUserId: jest.fn() },
		updateSticker: jest.fn(),
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/transport',
	() => ({
		handleUploadEmoticon: (...args: unknown[]) => mockUploadEmoticon(...(args as [])),
		useMezon: () => ({ sessionRef: { current: { token: 's' } }, clientRef: { current: {} } })
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => {
		const React = jest.requireActual<typeof ReactTypes>('react');
		return {
			Button: (props: Record<string, unknown>) => React.createElement('button', props),
			ButtonLoading: (props: Record<string, unknown>) => React.createElement('button', { ...props, 'data-testid': 'upload-btn' }),
			Checkbox: React.forwardRef((props: Record<string, unknown>, ref: unknown) => React.createElement('input', { ...props, ref })),
			InputField: (props: Record<string, unknown>) => React.createElement('input', { ...props, 'data-testid': 'name-input' }),
			MezonIcon: () => null,
			MzIcons20: { mzClose: 'close' },
			MzIcons48: { mzCamera: 'camera' }
		};
	},
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<Record<string, unknown>>('../../../../../../utils/src/lib/utils/planLimits'),
		...jest.requireActual<Record<string, unknown>>('../../../../../../utils/src/lib/utils/fileNameToItemName'),
		LIMIT_SIZE_UPLOAD_IMG: 1024 * 1024,
		US_CDN_DOMAINS: [],
		createImgproxyUrl: (url: string) => url,
		fileTypeImage: ['image/png', 'image/jpeg', 'image/gif'],
		generateE2eId: (id: string) => id,
		getIdSaleItemFromSource: () => 'emoji-new',
		getSrcEmoji: (id: string) => id,
		getSrcSticker: (id: string) => id,
		resizeFileImage: async (file: unknown) => file,
		sanitizeUrlSecure: (url: string) => url
	}),
	{ virtual: true }
);

jest.mock('@theinternetfolks/snowflake', () => ({ Snowflake: { generate: () => 'sf-1' } }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-redux', () => ({ useSelector: (selector: () => unknown) => selector() }));
jest.mock('../../ModalValidateFile', () => ({ ELimitSize: { KB_512: '512 KB', KB_256: '256 KB' } }));
jest.mock('../../ModalValidateFile/ModalOverData', () => ({ ModalErrorTypeUpload: () => null, ModalOverData: () => null }));

const fillAndSubmit = async (handleCloseModal: jest.Mock, type: EGraphicType = EGraphicType.EMOJI) => {
	let renderer!: RenderResult;
	await act(async () => {
		renderer = create(<ModalSticker graphic={null} handleCloseModal={handleCloseModal} type={type} />, {
			createNodeMock: (el) => ((el.props as { id?: string }).id === 'sale_item' ? { checked: mockIsForSale } : { value: '' })
		});
	});
	const fileInput = renderer.root.findAllByType('input').find((n) => n.props.type === 'file');
	const nameInput = renderer.root.findAllByType('input').find((n) => n.props['data-testid'] === 'name-input');
	const uploadBtn = renderer.root.findAllByType('button').find((n) => n.props['data-testid'] === 'upload-btn');
	await act(async () => {
		(fileInput?.props.onChange as (e: unknown) => void)({ target: { files: [{ type: 'image/png', size: 128, name: 'cat.png' }] } });
	});
	await act(async () => {
		(nameInput?.props.onChange as (e: unknown) => void)({ target: { value: 'cat_hug' } });
	});
	await act(async () => {
		await (uploadBtn?.props.onClick as () => Promise<void>)();
	});
	return renderer;
};

let createObjectUrlSpy: jest.SpiedFunction<typeof URL.createObjectURL>;

beforeEach(() => {
	jest.clearAllMocks();
	mockDispatch.mockReset();
	mockEmojis = [];
	mockStickers = [];
	mockIsClanPro = false;
	mockIsForSale = false;
	mockCreateEmojiRejected.mockReturnValue(false);
	mockUploadEmoticon.mockResolvedValue({ url: 'https://cdn.mezon.ai/emojis/1.webp' });
	createObjectUrlSpy = jest.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
});

afterEach(() => createObjectUrlSpy.mockRestore());

describe('ModalEditSticker emoji plan limit', () => {
	it('blocks upload when clan is full and shows popup', async () => {
		mockEmojis = Array.from({ length: 100 }, (_, i) => ({ id: `e-${i}`, is_for_sale: false }));
		const handleCloseModal = jest.fn();
		const r = await fillAndSubmit(handleCloseModal);
		expect(mockDispatch).toHaveBeenCalledWith({ type: 'planLimit/show', payload: 'emoji' });
		expect(mockUploadEmoticon).not.toHaveBeenCalled();
		expect(handleCloseModal).not.toHaveBeenCalled();
		r.unmount();
	});

	it('allows for-sale emoji even when clan is full', async () => {
		mockEmojis = Array.from({ length: 100 }, (_, i) => ({ id: `e-${i}`, is_for_sale: false }));
		mockIsForSale = true;
		const origImage = (globalThis as { Image?: unknown }).Image;
		const origDocument = (globalThis as { document?: unknown }).document;
		(globalThis as { Image?: unknown }).Image = class {
			width = 10;
			height = 10;
			onload: (() => void) | null = null;
			set src(_: string) {
				queueMicrotask(() => this.onload?.());
			}
		};
		(globalThis as { document?: unknown }).document = {
			createElement: () => ({
				width: 0,
				height: 0,
				getContext: () => ({
					drawImage: jest.fn(),
					save: jest.fn(),
					translate: jest.fn(),
					rotate: jest.fn(),
					fillText: jest.fn(),
					restore: jest.fn()
				}),
				toBlob: (cb: (b: Blob) => void) => cb(new Blob(['x'], { type: 'image/png' }))
			})
		};
		const handleCloseModal = jest.fn();
		const r = await fillAndSubmit(handleCloseModal);
		expect(mockUploadEmoticon).toHaveBeenCalled();
		expect(
			jest.requireMock<{ emojiSuggestionActions: { createEmojiSetting: jest.Mock } }>('@mezon/store').emojiSuggestionActions.createEmojiSetting
		).toHaveBeenCalled();
		expect(handleCloseModal).toHaveBeenCalled();
		(globalThis as { Image?: unknown }).Image = origImage;
		(globalThis as { document?: unknown }).document = origDocument;
		r.unmount();
	});

	it('keeps the form when the server says the clan is full', async () => {
		mockCreateEmojiRejected.mockReturnValue(true);
		mockDispatch.mockImplementation((action: unknown) => {
			if ((action as { type?: string }).type === 'settingClanEmoji/createEmoji') return { payload: { code: 11 } };
			return action;
		});
		const handleCloseModal = jest.fn();
		const r = await fillAndSubmit(handleCloseModal);
		expect(mockUploadEmoticon).toHaveBeenCalled();
		expect(
			jest.requireMock<{ emojiSuggestionActions: { fetchEmoji: jest.Mock } }>('@mezon/store').emojiSuggestionActions.fetchEmoji
		).not.toHaveBeenCalled();
		expect(handleCloseModal).not.toHaveBeenCalled();
		r.unmount();
	});
});

describe('ModalEditSticker sticker plan limit', () => {
	it.each([
		['blocks upload when Free clan is at the sticker limit', false],
		['uploads when Pro clan has the Free sticker limit count', true]
	])('%s', async (_, clanPro) => {
		mockIsClanPro = clanPro;
		mockStickers = Array.from({ length: CLAN_UPLOAD_LIMITS_FREE.stickers }, (_, i) => ({ id: `s-${i}`, is_for_sale: false }));
		const handleCloseModal = jest.fn();
		const r = await fillAndSubmit(handleCloseModal, EGraphicType.STICKER);
		if (clanPro) {
			expect(mockDispatch).not.toHaveBeenCalledWith({ type: 'planLimit/show', payload: 'sticker' });
			expect(mockUploadEmoticon).toHaveBeenCalled();
			expect(jest.requireMock<{ createSticker: jest.Mock }>('@mezon/store').createSticker).toHaveBeenCalled();
			expect(handleCloseModal).toHaveBeenCalled();
		} else {
			expect(mockDispatch).toHaveBeenCalledWith({ type: 'planLimit/show', payload: 'sticker' });
			expect(mockUploadEmoticon).not.toHaveBeenCalled();
			expect(jest.requireMock<{ createSticker: jest.Mock }>('@mezon/store').createSticker).not.toHaveBeenCalled();
			expect(handleCloseModal).not.toHaveBeenCalled();
		}
		r.unmount();
	});
});

describe('ModalEditSticker file name auto-fill', () => {
	const renderModal = async (type: EGraphicType, graphic: Record<string, unknown> | null = null) => {
		let renderer!: RenderResult;
		await act(async () => {
			renderer = create(<ModalSticker graphic={graphic as never} handleCloseModal={jest.fn()} type={type} />, {
				createNodeMock: (el) => ((el.props as { id?: string }).id === 'sale_item' ? { checked: false } : { value: '' })
			});
		});
		return renderer;
	};

	const pickFile = async (r: RenderResult, file: { type: string; size: number; name: string }) => {
		const fileInput = r.root.findAllByType('input').find((n) => n.props.type === 'file');
		await act(async () => {
			(fileInput?.props.onChange as (e: unknown) => void)({ target: { files: [file] } });
		});
	};

	const getNameInput = (r: RenderResult) => r.root.findAllByType('input').find((n) => n.props['data-testid'] === 'name-input');
	const getUploadBtn = (r: RenderResult) => r.root.findAllByType('button').find((n) => n.props['data-testid'] === 'upload-btn');

	it.each([
		[EGraphicType.EMOJI, ':Meo_Vui_Ve:'],
		[EGraphicType.STICKER, 'Meo_Vui_Ve']
	])('%s fills name, enables save, and submits auto-filled shortname', async (type, expectedShortname) => {
		const r = await renderModal(type);
		await pickFile(r, { type: 'image/png', size: 128, name: 'M\u00e8o Vui V\u1ebb.png' });
		expect(getNameInput(r)?.props.value).toBe('Meo_Vui_Ve');
		expect(getUploadBtn(r)?.props.disabled).toBe(false);
		await act(async () => {
			await (getUploadBtn(r)?.props.onClick as () => Promise<void>)();
		});
		if (type === EGraphicType.EMOJI) {
			const createEmoji = jest.requireMock<{ emojiSuggestionActions: { createEmojiSetting: jest.Mock } }>('@mezon/store').emojiSuggestionActions
				.createEmojiSetting;
			expect(createEmoji).toHaveBeenCalledWith(expect.objectContaining({ request: expect.objectContaining({ shortname: expectedShortname }) }));
		} else {
			const createSticker = jest.requireMock<{ createSticker: jest.Mock }>('@mezon/store').createSticker;
			expect(createSticker).toHaveBeenCalledWith(
				expect.objectContaining({ request: expect.objectContaining({ shortname: expectedShortname }) })
			);
		}
		r.unmount();
	});

	it.each([EGraphicType.EMOJI, EGraphicType.STICKER])('%s replaces auto name with second valid file and clears on short name', async (type) => {
		const r = await renderModal(type);
		await pickFile(r, { type: 'image/png', size: 128, name: 'happy_cat.png' });
		expect(getNameInput(r)?.props.value).toBe('happy_cat');
		await pickFile(r, { type: 'image/gif', size: 128, name: '\u0110\u00e1 b\u00f3ng.gif' });
		expect(getNameInput(r)?.props.value).toBe('Da_bong');
		await pickFile(r, { type: 'image/png', size: 128, name: 'ab.png' });
		expect(getNameInput(r)?.props.value).toBe('');
		expect(getUploadBtn(r)?.props.disabled).toBe(true);
		await pickFile(r, { type: 'image/png', size: 128, name: '!!!.png' });
		expect(getNameInput(r)?.props.value).toBe('');
		r.unmount();
	});

	it.each([EGraphicType.EMOJI, EGraphicType.STICKER])('%s keeps typed name and ignores refused files', async (type) => {
		const r = await renderModal(type);
		await pickFile(r, { type: 'image/png', size: 128, name: 'happy_cat.png' });
		await act(async () => {
			(getNameInput(r)?.props.onChange as (e: unknown) => void)({ target: { value: 'custom_name' } });
		});
		await pickFile(r, { type: 'image/png', size: 128, name: 'other_cat.png' });
		expect(getNameInput(r)?.props.value).toBe('custom_name');
		await pickFile(r, { type: 'image/png', size: 128, name: 'ab.png' });
		expect(getNameInput(r)?.props.value).toBe('custom_name');
		await pickFile(r, { type: 'application/pdf', size: 128, name: 'bad_type.pdf' });
		expect(getNameInput(r)?.props.value).toBe('custom_name');
		await pickFile(r, { type: 'image/png', size: 1024 * 1024, name: 'too_big.png' });
		expect(getNameInput(r)?.props.value).toBe('custom_name');
		r.unmount();
	});

	it.each([EGraphicType.EMOJI, EGraphicType.STICKER])('%s clears nothing on refused file when holding auto name', async (type) => {
		const r = await renderModal(type);
		await pickFile(r, { type: 'image/png', size: 128, name: 'happy_cat.png' });
		await pickFile(r, { type: 'application/pdf', size: 128, name: 'bad_type.pdf' });
		expect(getNameInput(r)?.props.value).toBe('happy_cat');
		await pickFile(r, { type: 'image/png', size: 1024 * 1024, name: 'too_big.png' });
		expect(getNameInput(r)?.props.value).toBe('happy_cat');
		r.unmount();
	});

	it.each([
		[EGraphicType.EMOJI, { id: 'e-1', shortname: ':orig_name:', src: 'https://cdn.mezon.ai/e.png' }, 'orig_name'],
		[EGraphicType.STICKER, { id: 's-1', shortname: 'orig_name', source: 'https://cdn.mezon.ai/s.png' }, 'orig_name']
	])('%s edit mode never changes existing name', async (type, graphic, expectedName) => {
		const r = await renderModal(type, graphic);
		expect(getNameInput(r)?.props.value).toBe(expectedName);
		expect(r.root.findAllByType('input').find((n) => n.props.type === 'file')).toBeUndefined();
		expect(getNameInput(r)?.props.value).toBe(expectedName);
		r.unmount();
	});

	it('uses plain name for emoji when clan list is empty and dispatches nothing on pick', async () => {
		const r = await renderModal(EGraphicType.EMOJI);
		await pickFile(r, { type: 'image/png', size: 128, name: 'cat.png' });
		expect(getNameInput(r)?.props.value).toBe('cat');
		expect(mockDispatch).not.toHaveBeenCalled();
		r.unmount();
	});

	it('appends the first free suffix for taken emoji names in the same clan and submits it', async () => {
		mockEmojis = [{ id: 'e-1', shortname: ':cat:', clan_id: 'clan-1' }];
		const r = await renderModal(EGraphicType.EMOJI);
		await pickFile(r, { type: 'image/png', size: 128, name: 'cat.png' });
		expect(getNameInput(r)?.props.value).toBe('cat_2');
		expect(mockDispatch).not.toHaveBeenCalled();
		await act(async () => {
			await (getUploadBtn(r)?.props.onClick as () => Promise<void>)();
		});
		const createEmoji = jest.requireMock<{ emojiSuggestionActions: { createEmojiSetting: jest.Mock } }>('@mezon/store').emojiSuggestionActions
			.createEmojiSetting;
		expect(createEmoji).toHaveBeenCalledWith(expect.objectContaining({ request: expect.objectContaining({ shortname: ':cat_2:' }) }));
		r.unmount();
	});

	it('skips taken suffixed names, ignores only-_2, respects case, and ignores other clans', async () => {
		mockEmojis = [
			{ id: 'e-1', shortname: ':cat:', clan_id: 'clan-1' },
			{ id: 'e-2', shortname: ':cat_2:', clan_id: 'clan-1' }
		];
		const r1 = await renderModal(EGraphicType.EMOJI);
		await pickFile(r1, { type: 'image/png', size: 128, name: 'cat.png' });
		expect(getNameInput(r1)?.props.value).toBe('cat_3');
		r1.unmount();

		mockEmojis = [{ id: 'e-3', shortname: ':cat_2:', clan_id: 'clan-1' }];
		const r2 = await renderModal(EGraphicType.EMOJI);
		await pickFile(r2, { type: 'image/png', size: 128, name: 'cat.png' });
		expect(getNameInput(r2)?.props.value).toBe('cat');
		r2.unmount();

		mockEmojis = [{ id: 'e-4', shortname: ':Cat:', clan_id: 'clan-1' }];
		const r3 = await renderModal(EGraphicType.EMOJI);
		await pickFile(r3, { type: 'image/png', size: 128, name: 'cat.png' });
		expect(getNameInput(r3)?.props.value).toBe('cat');
		r3.unmount();

		mockSelectEmojiByClanId.mockClear();
		mockEmojis = [{ id: 'e-5', shortname: ':cat:', clan_id: 'clan-2' }];
		const r4 = await renderModal(EGraphicType.EMOJI);
		await pickFile(r4, { type: 'image/png', size: 128, name: 'cat.png' });
		expect(mockSelectEmojiByClanId).toHaveBeenCalledWith(expect.anything(), 'clan-1');
		expect(getNameInput(r4)?.props.value).toBe('cat');
		r4.unmount();
	});

	it('trims emoji characters and keeps empty suggestions empty even when clan has emojis', async () => {
		const r1 = await renderModal(EGraphicType.EMOJI);
		await pickFile(r1, { type: 'image/png', size: 128, name: 'cat \u{1F600}.png' });
		expect(getNameInput(r1)?.props.value).toBe('cat');
		r1.unmount();

		mockEmojis = [{ id: 'e-1', shortname: ':cat:', clan_id: 'clan-1' }];
		const r2 = await renderModal(EGraphicType.EMOJI);
		await pickFile(r2, { type: 'image/png', size: 128, name: 'cat \u{1F600}.png' });
		expect(getNameInput(r2)?.props.value).toBe('cat_2');
		await pickFile(r2, { type: 'image/png', size: 128, name: 'ab.png' });
		expect(getNameInput(r2)?.props.value).toBe('');
		await pickFile(r2, { type: 'image/png', size: 128, name: '!@#$.png' });
		expect(getNameInput(r2)?.props.value).toBe('');
		r2.unmount();
	});

	it('replaces a suffixed emoji auto name on second file and preserves user edits', async () => {
		mockEmojis = [{ id: 'e-1', shortname: ':cat:', clan_id: 'clan-1' }];
		const r = await renderModal(EGraphicType.EMOJI);
		await pickFile(r, { type: 'image/png', size: 128, name: 'cat.png' });
		expect(getNameInput(r)?.props.value).toBe('cat_2');
		await pickFile(r, { type: 'image/png', size: 128, name: 'dog.png' });
		expect(getNameInput(r)?.props.value).toBe('dog');
		await pickFile(r, { type: 'image/png', size: 128, name: 'cat.png' });
		expect(getNameInput(r)?.props.value).toBe('cat_2');
		await pickFile(r, { type: 'image/png', size: 128, name: 'ab.png' });
		expect(getNameInput(r)?.props.value).toBe('');
		await pickFile(r, { type: 'image/png', size: 128, name: 'cat.png' });
		expect(getNameInput(r)?.props.value).toBe('cat_2');
		await act(async () => {
			(getNameInput(r)?.props.onChange as (e: unknown) => void)({ target: { value: 'my_cat' } });
		});
		await pickFile(r, { type: 'image/png', size: 128, name: 'dog.png' });
		expect(getNameInput(r)?.props.value).toBe('my_cat');
		r.unmount();
	});

	it('never appends a suffix for stickers even when the name is taken', async () => {
		mockStickers = [{ id: 's-1', shortname: 'cat', clan_id: 'clan-1' }];
		mockEmojis = [{ id: 'e-1', shortname: ':cat:', clan_id: 'clan-1' }];
		const r = await renderModal(EGraphicType.STICKER);
		await pickFile(r, { type: 'image/png', size: 128, name: 'cat.png' });
		expect(getNameInput(r)?.props.value).toBe('cat');
		r.unmount();
	});
});
