import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GALLERY_FEATURE_KEY, galleryActions, galleryReducer } from '@mezon/store';
import { configureStore } from '@reduxjs/toolkit';
import React from 'react';
import { Provider } from 'react-redux';
import { GalleryButton } from './GalleryModal';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	findAllByProps: (props: Record<string, unknown>) => TestInstance[];
	findByType: (type: string) => TestInstance;
};

type TestRenderer = {
	root: TestInstance;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => Promise<void> | void) => Promise<void> | void;
	create: (element: React.ReactElement) => TestRenderer;
}>('react-test-renderer');

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }), { virtual: true });
jest.mock(
	'../../../../../store/src/lib/cache-metadata',
	() => ({
		createApiKey: (...args: unknown[]) => args.join(':'),
		createCacheMetadata: () => ({ lastFetched: Date.now(), expiresAt: Date.now() + 60_000 }),
		isCacheValid: () => true,
		markApiFirstCalled: jest.fn(),
		shouldForceApiCall: () => true
	}),
	{ virtual: false }
);
jest.mock(
	'../../../../../store/src/lib/helpers',
	() => ({
		ensureSession: jest.fn(async (ctx: unknown) => ctx),
		getMezonCtx: ({ extra }: { extra: { mezon: unknown } }) => extra.mezon
	}),
	{ virtual: false }
);

jest.mock(
	'@floating-ui/react',
	() => ({
		FloatingFocusManager: ({ children }: { children: React.ReactElement }) => children,
		FloatingPortal: ({ children }: { children: React.ReactElement }) => children,
		autoUpdate: jest.fn(),
		flip: jest.fn(),
		offset: jest.fn(),
		shift: jest.fn(),
		useClick: (ctx: { open?: boolean; onOpenChange?: (next: boolean) => void }) => ({
			onClick: () => ctx?.onOpenChange?.(!ctx.open)
		}),
		useDismiss: () => ({}),
		useFloating: ({ open, onOpenChange }: { open?: boolean; onOpenChange?: (next: boolean) => void } = {}) => ({
			refs: { setReference: jest.fn(), setFloating: jest.fn(), reference: { current: null }, floating: { current: null } },
			floatingStyles: {},
			context: { open, onOpenChange }
		}),
		useInteractions: (list: Array<{ onClick?: () => void }>) => ({
			getReferenceProps: () => ({ onClick: list.find((i) => i?.onClick)?.onClick }),
			getFloatingProps: () => ({})
		}),
		useRole: () => ({})
	}),
	{ virtual: true }
);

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
	() => {
		const reactRedux = jest.requireActual<typeof import('react-redux')>('react-redux');
		const gallerySlice = jest.requireActual<typeof import('../../../../../store/src/lib/gallery/gallery.slice')>(
			'../../../../../store/src/lib/gallery/gallery.slice'
		);
		const emptyEntities = {};
		return {
			...gallerySlice,
			attachmentActions: {
				setCurrentAttachment: jest.fn(),
				setOpenModalAttachment: jest.fn(),
				setAttachment: jest.fn(),
				setChannelAttachments: jest.fn()
			},
			getStore: () => ({ getState: () => ({}) }),
			mapChannelAttachmentsToEntity: (att: unknown) => att,
			selectCurrentChannelId: (state: { nav: { channelId: string } }) => state.nav.channelId,
			selectCurrentClanId: (state: { nav: { clanId: string } }) => state.nav.clanId,
			selectCurrentDM: () => undefined,
			selectIsShowCanvas: () => false,
			selectMessageByMessageId: () => undefined,
			selectMessageEntitiesByChannelId: () => emptyEntities,
			useAppDispatch: () => reactRedux.useDispatch(),
			useAppSelector: reactRedux.useSelector
		};
	},
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		DatePicker: ({ label, onChange }: { label?: string; onChange?: (date: Date | null) => void }) =>
			React.createElement('input', { 'data-label': label, onChange }),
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
		EMimeTypes: { sticker: 'sticker' },
		ETypeLinkMedia: { IMAGE_PREFIX: 'image', VIDEO_PREFIX: 'video', VIDEO_TS_FILE: 'vnd.dlna.mpeg-tts' },
		LoadMoreDirection: { Backwards: 'Backwards' },
		convertDateStringI18n: () => '13/12/2026',
		createImgproxyUrl: (url: string) => url,
		generateAttachmentId: (att: { id?: string }) => att.id ?? 'id',
		generateE2eId: (id: string) => id,
		isAttachmentPresignPendingForMessage: () => false,
		isMediaTypeNotSupported: () => false,
		isRealClanId: (id?: string) => Boolean(id && id !== '0'),
		isTranscodedVideoContainer: () => false,
		shouldHidePresignAttachment: () => false
	}),
	{ virtual: true }
);

jest.mock('mezon-js', () => ({ safeJSONParse: JSON.parse, NotificationType: {} }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
jest.mock('../MessageWithUser/useVideoSource', () => ({
	useVideoSource: () => ({ failed: false, handleError: jest.fn() })
}));
jest.mock('./InfiniteScroll', () => ({
	__esModule: true,
	default: ({ children, onLoadMore }: { children: React.ReactElement; onLoadMore?: (arg: { direction: string }) => void }) => (
		<div
			data-e2e="mock-infinite-scroll"
			onScroll={() => onLoadMore?.({ direction: 'Backwards' })}
			onWheel={() => onLoadMore?.({ direction: 'Forwards' })}
		>
			{children}
		</div>
	)
}));

function setupStore(listChannelAttachments = jest.fn<(...args: unknown[]) => Promise<unknown>>()) {
	const navReducer = (state = { clanId: 'clan-1', channelId: 'channel-a' }, action: { type: string; channelId?: string }) => {
		if (action.type === 'nav/setChannel' && action.channelId) {
			return { ...state, channelId: action.channelId };
		}
		return state;
	};
	const mezon = { client: { listChannelAttachments }, session: {} };
	return configureStore({
		reducer: {
			nav: navReducer,
			[GALLERY_FEATURE_KEY]: galleryReducer
		},
		middleware: (defaults) => defaults({ thunk: { extraArgument: { mezon } }, serializableCheck: false })
	});
}

beforeEach(() => {
	Object.assign(globalThis, {
		document: { addEventListener: () => undefined, removeEventListener: () => undefined },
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

describe('GalleryButton channel switching and stale open fetches (ASTRA-F1-01)', () => {
	it('discards stale channel A fetch resolution after switching to channel B, keeps unopened B skipped, and accepts live B media once B is opened', async () => {
		let resolveA!: (value: unknown) => void;
		const fetchA = new Promise((resolve) => {
			resolveA = resolve;
		});
		const listChannelAttachments = jest
			.fn<(...args: unknown[]) => Promise<unknown>>()
			.mockReturnValueOnce(fetchA)
			.mockResolvedValueOnce({ attachments: [] });

		const store = setupStore(listChannelAttachments);

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<Provider store={store}>
					<GalleryButton />
				</Provider>
			);
		});

		const clickGallery = async () => {
			const button = renderer.root.findByType('button');
			await act(async () => {
				await (button.props.onClick as () => Promise<void>)();
			});
		};

		let pendingClick!: Promise<void>;
		await act(async () => {
			const button = renderer.root.findByType('button');
			pendingClick = (button.props.onClick as () => Promise<void>)();
		});
		expect(listChannelAttachments).toHaveBeenCalledTimes(1);
		expect(listChannelAttachments.mock.calls[0][2]).toBe('channel-a');
		expect(listChannelAttachments.mock.calls[0][3]).toBe('');

		// User switches to unopened channel B while A's open request is still in flight.
		await act(async () => {
			store.dispatch({ type: 'nav/setChannel', channelId: 'channel-b' });
		});

		await act(async () => {
			resolveA({
				attachments: [
					{
						id: 'att-a1',
						url: 'https://cdn.example/a1.png',
						filetype: 'image/png',
						message_id: 'msg-a1',
						create_time_seconds: 100
					}
				]
			});
			await pendingClick;
		});

		// Stale A completion must NOT open the modal on channel B, and unopened B remains skipped.
		expect(renderer.root.findAllByProps({ 'data-e2e': 'clan_page.modal.gallery' })).toHaveLength(0);
		expect(store.getState().gallery.galleryByChannel['channel-b']).toBeUndefined();

		const dispatchLivePhotoToB = (seq: number) => {
			const createTimeSeconds = 200 + seq;
			const photo = {
				id: `att-b${seq}`,
				url: `https://cdn.example/b${seq}.png`,
				filetype: 'image/png',
				message_id: `msg-b${seq}`,
				create_time_seconds: createTimeSeconds,
				create_time: new Date(createTimeSeconds * 1000).toISOString()
			};
			if (store.getState().gallery?.galleryByChannel?.['channel-b']) {
				store.dispatch(galleryActions.addGalleryAttachments({ channelId: 'channel-b', attachments: [photo as never] }));
			}
			return photo;
		};

		// Unopened gallery B still skips live socket media.
		await act(async () => {
			dispatchLivePhotoToB(1);
		});
		expect(store.getState().gallery.galleryByChannel['channel-b']).toBeUndefined();

		// Opening the gallery in B initializes B's entry and shows live B media while visible.
		await clickGallery();
		expect(listChannelAttachments).toHaveBeenCalledTimes(2);
		expect(listChannelAttachments.mock.calls[1][2]).toBe('channel-b');
		expect(listChannelAttachments.mock.calls[1][3]).toBe('');
		expect(renderer.root.findAllByProps({ 'data-e2e': 'clan_page.modal.gallery' })).toHaveLength(1);

		let liveB2!: ReturnType<typeof dispatchLivePhotoToB>;
		await act(async () => {
			liveB2 = dispatchLivePhotoToB(2);
		});
		expect(store.getState().gallery.galleryByChannel['channel-b'].attachments.map((att) => att.id)).toEqual([liveB2.id]);
		const modalImgs = renderer.root.findAllByProps({ 'data-e2e': 'clan_page.modal.gallery.image' });
		expect(modalImgs).toHaveLength(1);
		expect(modalImgs[0].props.src).toBe(liveB2.url);

		await act(async () => {
			renderer.unmount();
		});
	});

	it('closes an already-open gallery modal when switching target to another channel without initializing the new channel', async () => {
		const listChannelAttachments = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValueOnce({ attachments: [] });
		const store = setupStore(listChannelAttachments);

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<Provider store={store}>
					<GalleryButton />
				</Provider>
			);
		});

		await act(async () => {
			const button = renderer.root.findByType('button');
			await (button.props.onClick as () => Promise<void>)();
		});
		expect(renderer.root.findAllByProps({ 'data-e2e': 'clan_page.modal.gallery' })).toHaveLength(1);

		await act(async () => {
			store.dispatch({ type: 'nav/setChannel', channelId: 'channel-c' });
		});

		expect(renderer.root.findAllByProps({ 'data-e2e': 'clan_page.modal.gallery' })).toHaveLength(0);
		expect(store.getState().gallery.galleryByChannel['channel-c']).toBeUndefined();

		await act(async () => {
			renderer.unmount();
		});
	});

	it('sends 1 filetype=video request when opening Videos in a 1-video-per-300-photos channel and caps autofill', async () => {
		const dataset = Array.from({ length: 1200 }, (_, i) => ({
			id: `att-${1200 - i}`,
			url: `https://cdn.example/${1200 - i}.${i > 0 && i % 300 === 0 ? 'mp4' : 'png'}`,
			filetype: i > 0 && i % 300 === 0 ? 'video' : 'image/png',
			message_id: `msg-${1200 - i}`,
			create_time_seconds: 1200 - i
		}));
		const listChannelAttachments = jest.fn<(...args: unknown[]) => Promise<unknown>>(async (...args: unknown[]) => {
			const ft = (args[3] as string) ?? '';
			const limit = (args[5] as number | undefined) ?? 50;
			const before = args[6] as number | undefined;
			return {
				attachments: (ft ? dataset.filter((a) => a.filetype === ft) : dataset)
					.filter((a) => before === undefined || a.create_time_seconds < before)
					.slice(0, limit)
			};
		});
		const store = setupStore(listChannelAttachments);

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<Provider store={store}>
					<GalleryButton />
				</Provider>
			);
		});
		await act(async () => {
			await (renderer.root.findByType('button').props.onClick as () => Promise<void>)();
		});
		listChannelAttachments.mockClear();

		const clickTab = async (tab: string) => {
			const btn = renderer.root.findAllByProps({ 'data-e2e': `clan_page.modal.gallery.tab.${tab}` })[0];
			await act(async () => {
				(btn.props.onClick as () => void)();
			});
		};
		await clickTab('video');
		expect(listChannelAttachments).toHaveBeenCalledTimes(1);
		expect(listChannelAttachments.mock.calls[0][3]).toBe('video');

		await clickTab('image');
		await clickTab('video');
		expect(listChannelAttachments).toHaveBeenCalledTimes(1);

		await act(async () => {
			renderer.unmount();
		});
	});

	it('loads all photos on Images after setting a date range on Videos and scrolling to the end', async () => {
		const baseTs = Math.floor(new Date(2024, 5, 10, 12, 0, 0).getTime() / 1000);
		const dataset = [
			...Array.from({ length: 120 }, (_, i) => ({
				id: `img-${229 - i}`,
				url: `https://cdn.example/${229 - i}.png`,
				filetype: 'image/png',
				message_id: `msg-${229 - i}`,
				create_time_seconds: baseTs + 229 - i
			})),
			{ id: 'vid-2', url: 'https://cdn.example/v2.mp4', filetype: 'video', message_id: 'mv-2', create_time_seconds: baseTs + 105 },
			{ id: 'vid-1', url: 'https://cdn.example/v1.mp4', filetype: 'video', message_id: 'mv-1', create_time_seconds: baseTs + 100 },
			{ id: 'img-99', url: 'https://cdn.example/99.png', filetype: 'image/png', message_id: 'msg-99', create_time_seconds: baseTs + 99 },
			{ id: 'img-98', url: 'https://cdn.example/98.png', filetype: 'image/png', message_id: 'msg-98', create_time_seconds: baseTs + 98 }
		];
		const listChannelAttachments = jest.fn<(...args: unknown[]) => Promise<unknown>>(async (...args: unknown[]) => {
			const ft = (args[3] as string) ?? '';
			const limit = (args[5] as number | undefined) ?? 50;
			const before = args[6] as number | undefined;
			const after = args[7] as number | undefined;
			return {
				attachments: (ft ? dataset.filter((a) => a.filetype === ft) : dataset)
					.filter((a) => (before === undefined || a.create_time_seconds < before) && (after === undefined || a.create_time_seconds > after))
					.slice(0, limit)
			};
		});
		const store = setupStore(listChannelAttachments);

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(
				<Provider store={store}>
					<GalleryButton />
				</Provider>
			);
		});
		await act(async () => {
			await (renderer.root.findByType('button').props.onClick as () => Promise<void>)();
		});

		const clickTab = async (tab: string) => {
			const btn = renderer.root.findAllByProps({ 'data-e2e': `clan_page.modal.gallery.tab.${tab}` })[0];
			await act(async () => {
				(btn.props.onClick as () => void)();
			});
		};
		await clickTab('video');

		const triggerBtn = renderer.root
			.findAllByProps({})
			.find((b) => b.type === 'button' && b.findAllByProps({ children: 'gallery.sentDate' }).length > 0);
		expect(triggerBtn).toBeDefined();
		await act(async () => {
			(triggerBtn?.props.onClick as () => void)();
		});

		const fromInput = renderer.root.findAllByProps({ 'data-label': 'gallery.fromDate' })[0];
		const toInput = renderer.root.findAllByProps({ 'data-label': 'gallery.toDate' })[0];
		await act(async () => {
			(fromInput.props.onChange as (d: Date) => void)(new Date(2024, 5, 1));
			(toInput.props.onChange as (d: Date) => void)(new Date(2024, 5, 20));
		});
		const applyBtn = renderer.root.findAllByProps({}).find((b) => b.type === 'button' && b.props.children === 'gallery.buttons.apply');
		expect(applyBtn).toBeDefined();
		await act(async () => {
			(applyBtn?.props.onClick as () => void)();
		});

		// Scroll to the end while on Videos
		while (store.getState().gallery.galleryByChannel['channel-a']?.pagination.hasMoreBefore) {
			const scroller = renderer.root.findAllByProps({ 'data-e2e': 'mock-infinite-scroll' })[0];
			await act(async () => {
				(scroller.props.onScroll as () => void)();
			});
		}

		// Switch to Images while date range is active -> must reload and scroll through all 122 photos (not just 2)
		await clickTab('image');
		while (store.getState().gallery.galleryByChannel['channel-a']?.pagination.hasMoreBefore) {
			const scroller = renderer.root.findAllByProps({ 'data-e2e': 'mock-infinite-scroll' })[0];
			await act(async () => {
				(scroller.props.onScroll as () => void)();
			});
		}
		const loadedImages = store.getState().gallery.galleryByChannel['channel-a'].attachments.filter((a) => a.filetype === 'image/png');
		expect(loadedImages).toHaveLength(122);

		// From-only date followed by 60 PDFs then 190 photos skips the PDFs and loads all 190 photos forward
		const pdfBase = Math.floor(new Date(2025, 0, 2, 12, 0, 0).getTime() / 1000);
		dataset.push(
			...Array.from({ length: 60 }, (_, i) => ({
				id: `pdf-${i + 1}`,
				url: `https://cdn.example/doc-${i + 1}.pdf`,
				filetype: 'application/pdf',
				message_id: `mpdf-${i + 1}`,
				create_time_seconds: pdfBase + i + 1
			})),
			...Array.from({ length: 190 }, (_, i) => ({
				id: `fimg-${i + 1}`,
				url: `https://cdn.example/f-${i + 1}.png`,
				filetype: 'image/png',
				message_id: `mf-${i + 1}`,
				create_time_seconds: pdfBase + 61 + i
			}))
		);
		dataset.sort((a, b) => b.create_time_seconds - a.create_time_seconds);
		listChannelAttachments.mockImplementation(async (...args: unknown[]) => {
			const ft = (args[3] as string) ?? '';
			const limit = (args[5] as number | undefined) ?? 50;
			const before = args[6] as number | undefined;
			const after = args[7] as number | undefined;
			const pool = (ft ? dataset.filter((a) => a.filetype === ft) : dataset).filter(
				(a) => (before === undefined || a.create_time_seconds < before) && (after === undefined || a.create_time_seconds > after)
			);
			const ordered =
				after !== undefined && before === undefined ? [...pool].sort((a, b) => a.create_time_seconds - b.create_time_seconds) : pool;
			return { attachments: ordered.slice(0, limit) };
		});

		const rangeTrigger = renderer.root
			.findAllByProps({})
			.find((b) => b.type === 'button' && b.findAllByProps({ children: 'gallery.dateRange.range' }).length > 0);
		await act(async () => {
			(rangeTrigger?.props.onClick as () => void)();
		});
		const fromInput2 = renderer.root.findAllByProps({ 'data-label': 'gallery.fromDate' })[0];
		const toInput2 = renderer.root.findAllByProps({ 'data-label': 'gallery.toDate' })[0];
		await act(async () => {
			(fromInput2.props.onChange as (d: Date | null) => void)(new Date(2025, 0, 2));
			(toInput2.props.onChange as (d: Date | null) => void)(null);
		});
		const applyBtn2 = renderer.root.findAllByProps({}).find((b) => b.type === 'button' && b.props.children === 'gallery.buttons.apply');
		await act(async () => {
			(applyBtn2?.props.onClick as () => void)();
		});
		while (store.getState().gallery.galleryByChannel['channel-a']?.pagination.hasMoreAfter) {
			const scroller = renderer.root.findAllByProps({ 'data-e2e': 'mock-infinite-scroll' })[0];
			await act(async () => {
				(scroller.props.onWheel as () => void)();
			});
		}
		const forwardPhotos = store.getState().gallery.galleryByChannel['channel-a'].attachments.filter((a) => a.id.startsWith('fimg-'));
		expect(forwardPhotos).toHaveLength(190);

		await act(async () => {
			renderer.unmount();
		});
	});
});
