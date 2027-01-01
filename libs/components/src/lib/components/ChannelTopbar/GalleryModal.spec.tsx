/** @jest-environment jsdom */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { AttachmentEntity } from '@mezon/store';
import type { DatePicker } from '@mezon/ui';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { GalleryModal } from './GalleryModal';

type TestInstance = { type: unknown; props: Record<string, unknown> };
type TestRenderer = {
	root: {
		findAllByType: (type: string) => TestInstance[];
		findByProps: (props: Record<string, unknown>) => TestInstance;
	};
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockGalleryAttachments: AttachmentEntity[] = [];
let mockDirectId: string | undefined;
const mockDispatch = jest.fn();

jest.mock(
	'@mezon/core',
	() => ({
		useCdnUrlSigner: () => ({ signCdnUrl: (url?: string) => url ?? '' }),
		useEscapeKeyClose: () => undefined
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/store',
	() => ({
		appActions: { setIsShowCanvas: (isShow: boolean) => ({ type: 'canvas', isShow }) },
		messagesActions: { jumpToMessage: (args: unknown) => ({ type: 'jump', args }) },
		attachmentActions: {
			setCurrentAttachment: jest.fn(),
			setOpenModalAttachment: jest.fn(),
			setAttachment: jest.fn(),
			setChannelAttachments: jest.fn()
		},
		galleryActions: { fetchGalleryAttachments: jest.fn(), setGalleryLoading: jest.fn() },
		getAudioTrackId: (_messageId: string, url: string) => url,
		selectAudioTrackStatus: () => undefined,
		selectLearnedAudioDuration: () => undefined,
		getStore: () => ({ getState: () => ({}) }),
		mapChannelAttachmentsToEntity: (att: unknown) => att,
		selectCurrentChannelId: () => 'c1',
		selectCurrentClanId: () => (mockDirectId ? '0' : 'clan'),
		selectCurrentDM: () => (mockDirectId ? { id: mockDirectId } : undefined),
		selectGalleryAttachmentsByChannel: () => mockGalleryAttachments,
		selectGalleryPaginationByChannel: () => ({ isLoading: false, limit: 50, hasMoreBefore: false, hasMoreAfter: false }),
		selectIsShowCanvas: () => true,
		selectMessageByMessageId: () => undefined,
		selectMessageEntitiesByChannelId: () => ({}),
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/ui',
	() => ({
		DatePicker: jest.requireActual<{ default: typeof DatePicker }>('../../../../../ui/src/lib/DatePicker').default,
		MezonIcon: () => null,
		MzIcons16: { mzClose: {}, mzChevronDown: {} },
		MzIcons20: { mzFileImage: {} },
		MzIcons32: { mzImage: {}, mzWarning: {}, mzPlay: {} },
		MzIcons48: { mzFileImage: {} }
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../utils/src/lib/utils/videoSource'),
		...jest.requireActual<object>('../../../../../utils/src/lib/utils/file'),
		...jest.requireActual<object>('../../../../../utils/src/lib/utils/presignFinish'),
		EMimeTypes: { sticker: 'sticker' },
		ETypeLinkMedia: { IMAGE_PREFIX: 'image', VIDEO_PREFIX: 'video', VIDEO_TS_FILE: 'vnd.dlna.mpeg-tts' },
		LoadMoreDirection: { Backwards: 'Backwards' },
		convertDateStringI18n: () => '27/11/2026',
		createImgproxyUrl: (url: string) => `proxy:${url}`,
		generateAttachmentId: (att: { id?: string }) => att.id ?? 'id',
		generateE2eId: (id: string) => id,
		isRealClanId: (id: string) => id !== '0',
		isSoundStickerFile: () => false,
		isVoiceMessageFile: () => false
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({ safeJSONParse: JSON.parse, NotificationType: {} }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('../MessageWithUser/useVideoSource', () => ({
	useVideoSource: () => ({ failed: false, handleError: jest.fn() })
}));
jest.mock('./InfiniteScroll', () => ({
	__esModule: true,
	default: ({ children }: { children: ReactElement }) => <div>{children}</div>
}));

beforeEach(() => {
	process.env.NX_MEZON_CDN_URL = 'https://cdn-dev.nccsoft.vn';
	mockGalleryAttachments = [];
	mockDirectId = undefined;
	Object.assign(globalThis, {
		IntersectionObserver: class {
			observe() {
				return undefined;
			}
			disconnect() {
				return undefined;
			}
		}
	});
});

describe('GalleryModal date range', () => {
	it('shows the range error and blocks Apply until the typed end date is corrected', async () => {
		render(<GalleryModal onClose={jest.fn()} />);
		fireEvent.click(screen.getByText('gallery.sentDate'));
		const from = await screen.findByLabelText('gallery.fromDate');
		const to = screen.getByLabelText('gallery.toDate');
		const apply = screen.getByRole('button', { name: 'gallery.buttons.apply' }) as HTMLButtonElement;
		fireEvent.change(from, { target: { value: '15/01/2024' } });
		to.focus();
		fireEvent.change(to, { target: { value: '05/01/2024' } });
		expect(screen.getByRole('alert').textContent).toBe('gallery.validation.startDateBeforeEnd');
		expect(to.getAttribute('aria-invalid')).toBe('true');
		expect(apply.disabled).toBe(true);
		expect(fireEvent.pointerDown(apply)).toBe(false);

		fireEvent.change(to, { target: { value: '15/01/2024' } });
		expect(screen.queryByRole('alert')).toBeNull();
		expect(apply.disabled).toBe(false);
	});

	it('reloads the shared feed when clearing dates on the Audio tab and refetches the new tab while a date is set', async () => {
		const { galleryActions } = jest.requireMock<{ galleryActions: { fetchGalleryAttachments: jest.Mock } }>('@mezon/store');
		galleryActions.fetchGalleryAttachments.mockClear();

		render(<GalleryModal onClose={jest.fn()} />);
		fireEvent.click(screen.getByText('gallery.filters.audio'));
		expect(galleryActions.fetchGalleryAttachments).not.toHaveBeenCalled();

		fireEvent.click(screen.getByText('gallery.sentDate'));
		const from = await screen.findByLabelText('gallery.fromDate');
		const to = screen.getByLabelText('gallery.toDate');
		fireEvent.change(from, { target: { value: '01/01/2024' } });
		fireEvent.change(to, { target: { value: '15/01/2024' } });
		fireEvent.click(screen.getByRole('button', { name: 'gallery.buttons.apply' }));

		fireEvent.click(screen.getByText('gallery.filters.images'));
		expect(galleryActions.fetchGalleryAttachments).toHaveBeenLastCalledWith(
			expect.objectContaining({
				channelId: 'c1',
				mediaFilter: 'image',
				direction: 'initial',
				noCache: true,
				after: expect.any(Number),
				before: expect.any(Number)
			})
		);

		fireEvent.click(screen.getByText('gallery.filters.audio'));
		expect(galleryActions.fetchGalleryAttachments).toHaveBeenLastCalledWith(
			expect.objectContaining({
				channelId: 'c1',
				mediaFilter: 'audio',
				direction: 'initial',
				noCache: true,
				after: expect.any(Number),
				before: expect.any(Number)
			})
		);
		fireEvent.click(screen.getByText('gallery.dateRange.range'));
		fireEvent.click(await screen.findByRole('button', { name: 'gallery.buttons.clearAll' }));

		expect(galleryActions.fetchGalleryAttachments).toHaveBeenLastCalledWith(
			expect.objectContaining({
				channelId: 'c1',
				mediaFilter: 'image',
				direction: 'initial',
				noCache: true,
				before: undefined,
				after: undefined
			})
		);
	});
});

describe('GalleryModal video classification', () => {
	it('shows m2ts, mts, and flv transcoded containers in the video tab and excludes TypeScript files with mpeg-tts MIME', () => {
		const createTime = '2026-11-27T09:00:00.000Z';
		mockGalleryAttachments = [
			{ id: '1', url: 'https://cdn.mezon.ai/1/100_clip.m2ts', filetype: 'application', filename: 'clip.m2ts', create_time: createTime },
			{
				id: '2',
				url: 'https://cdn-dev.nccsoft.vn/1/101_clip.mts',
				filetype: 'video/vnd.dlna.mpeg-tts',
				filename: 'clip.mts',
				create_time: createTime
			},
			{ id: '3', url: 'https://cdn.mezon.ai/1/102_clip.flv', filetype: 'doc', filename: 'clip.flv', create_time: createTime },
			{
				id: '4',
				url: 'https://cdn.mezon.ai/1/200_example.ts',
				filetype: 'video/vnd.dlna.mpeg-tts',
				filename: 'example.ts',
				create_time: createTime
			}
		] as AttachmentEntity[];

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<GalleryModal onClose={jest.fn()} />);
		});

		const videoTab = renderer.root.findByProps({ 'data-e2e': 'clan_page.modal.gallery.tab.video' });
		act(() => {
			(videoTab.props.onClick as () => void)();
		});

		expect(renderer.root.findAllByType('img')).toHaveLength(0);
		expect(renderer.root.findAllByType('div').filter((node) => node.props.className === 'relative w-full h-full bg-gray-900')).toHaveLength(3);
		renderer.unmount();
	});

	it('renders pre-August legacy image and video MIME types, URL-extension fallback media, and excludes stickers', () => {
		const createTime = '2026-07-20T08:30:00.000Z';
		mockGalleryAttachments = [
			{ id: '1', url: 'https://cdn.mezon.ai/1/checkin1.jpeg', filetype: 'IMAGE/JPEG', filename: 'checkin1.jpeg', create_time: createTime },
			{ id: '2', url: 'https://cdn.mezon.ai/1/checkin2.jpg', filetype: 'image/jpg', filename: 'checkin2.jpg', create_time: createTime },
			{
				id: '3',
				url: 'https://cdn.mezon.ai/1/checkin3.png',
				filetype: 'application/octet-stream',
				filename: 'checkin3.png',
				create_time: createTime
			},
			{ id: '4', url: 'https://cdn.mezon.ai/stickers/wave.webp', filetype: 'sticker', filename: 'wave.webp', create_time: createTime },
			{ id: '5', url: 'https://cdn.mezon.ai/1/clip.mp4', filetype: 'VIDEO/MP4', filename: 'clip.mp4', create_time: createTime }
		] as AttachmentEntity[];

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<GalleryModal onClose={jest.fn()} />);
		});

		expect(renderer.root.findAllByType('img')).toHaveLength(3);

		const videoTab = renderer.root.findByProps({ 'data-e2e': 'clan_page.modal.gallery.tab.video' });
		act(() => {
			(videoTab.props.onClick as () => void)();
		});

		expect(renderer.root.findAllByType('img')).toHaveLength(0);
		expect(renderer.root.findAllByType('div').filter((node) => node.props.className === 'relative w-full h-full bg-gray-900')).toHaveLength(1);
		renderer.unmount();
	});
});

describe('GalleryModal jump to message', () => {
	it.each([
		{ tab: 'image', filetype: 'image/png', filename: 'photo.png', directId: undefined },
		{ tab: 'video', filetype: 'video/mp4', filename: 'movie.mp4', directId: undefined },
		{ tab: 'audio', filetype: 'audio', filename: 'song.mp3', directId: 'dm1' },
		{ tab: 'audio', filetype: 'audio/ogg;codecs=opus', filename: 'voice.ogg', directId: undefined }
	])('jumps from $filename without opening the attachment and skips items without a source', ({ tab, filetype, filename, directId }) => {
		mockDirectId = directId;
		const attachment = {
			url: `https://cdn.mezon.ai/1/${filename}`,
			filetype,
			filename,
			create_time: '2026-11-27T09:00:00.000Z'
		};
		mockGalleryAttachments = [
			{ ...attachment, id: '1', message_id: 'm1' },
			{ ...attachment, id: '2' },
			{ ...attachment, id: '3', message_id: 'm3' },
			{ ...attachment, id: '4', message_id: '0' }
		];
		const onClose = jest.fn();
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<GalleryModal onClose={onClose} />);
		});
		act(() => {
			const mediaTab = renderer.root.findByProps({ 'data-e2e': `clan_page.modal.gallery.tab.${tab}` });
			(mediaTab.props.onClick as () => void)();
		});
		mockDispatch.mockClear();
		const jumpButtons = renderer.root.findAllByType('button').filter((button) => button.props['aria-label'] === 'common:jumpToMessage');
		expect(jumpButtons).toHaveLength(2);
		const stopPropagation = jest.fn();
		act(() => {
			(jumpButtons[1].props.onClick as (event: unknown) => void)({ stopPropagation });
		});

		expect(stopPropagation).toHaveBeenCalledTimes(1);
		expect(mockDispatch.mock.calls.map(([action]) => action)).toEqual([
			{ type: 'canvas', isShow: false },
			{ type: 'jump', args: { clanId: directId ? '0' : 'clan', messageId: 'm3', channelId: directId || 'c1' } }
		]);
		expect(onClose).toHaveBeenCalledTimes(1);
		act(() => renderer.unmount());
	});
});
