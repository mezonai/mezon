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
		useClick: () => ({}),
		useDismiss: () => ({}),
		useFloating: () => ({
			refs: { setReference: jest.fn(), setFloating: jest.fn(), reference: { current: null }, floating: { current: null } },
			floatingStyles: {},
			context: {}
		}),
		useInteractions: () => ({ getReferenceProps: () => ({}), getFloatingProps: () => ({}) }),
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
	default: ({ children }: { children: React.ReactElement }) => <div>{children}</div>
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
});
