import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ApiPhoto, IAlbum, IAlbumLayout, ObserveFn } from '@mezon/utils';
import React from 'react';
import Album from './Album';
import Photo from './Photo';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	findAllByType: (type: string) => TestInstance[];
};
type TestRenderer = {
	root: TestInstance;
	update: (element: React.ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: React.ReactElement) => TestRenderer;
}>('react-test-renderer');

jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons32: { mzImage: {} } }), { virtual: true });
jest.mock('../ContextMenu', () => ({
	useMessageContextMenu: () => ({
		setImageURL: jest.fn(),
		setPositionShow: jest.fn()
	})
}));
jest.mock('./AttachmentSendingIndicator', () => ({
	AttachmentSendingIndicator: () => null
}));
jest.mock(
	'@mezon/utils',
	() => {
		const react = jest.requireActual<typeof import('react')>('react');
		return {
			useIsIntersecting: (targetRef: React.RefObject<HTMLDivElement>, observe?: ObserveFn) => {
				const [isIntersecting, setIsIntersecting] = react.useState(!observe);
				react.useEffect(() => {
					return observe ? observe(targetRef.current as HTMLDivElement, (entry) => setIsIntersecting(entry.isIntersecting)) : undefined;
				}, [observe, targetRef]);
				return isIntersecting;
			},
			AlbumRectPart: { Left: 1, Right: 2, Top: 4, Bottom: 8 },
			EMimeTypes: { sticker: 'sticker' },
			MIN_MEDIA_HEIGHT: 40,
			SHOW_POSITION: { NONE: 0 },
			buildClassName: (...parts: unknown[]) => parts.filter(Boolean).join(' '),
			calculateMediaDimensions: ({ media }: { media: { width?: number; height?: number } }) => ({
				width: media.width || 200,
				height: media.height || 150,
				isSmall: false
			}),
			createImgproxyUrl: (url: string) => url,
			generateAttachmentId: (att: { url?: string }, msgId: string) => `${msgId}:${att.url ?? 'id'}`
		};
	},
	{ virtual: true }
);

function createMockObserver() {
	const callbacks = new Set<(entry: { isIntersecting: boolean }) => void>();
	const observe: ObserveFn = (_el, cb) => {
		callbacks.add(cb as unknown as (entry: { isIntersecting: boolean }) => void);
		return () => {
			callbacks.delete(cb as unknown as (entry: { isIntersecting: boolean }) => void);
		};
	};
	const emit = (isIntersecting: boolean) => {
		for (const cb of callbacks) {
			cb({ isIntersecting });
		}
	};
	return { observe, emit };
}

describe('Photo and Album visibility gating (ASTRA-F2-27)', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('does not mount img for an offscreen completed single photo until it intersects, and keeps it mounted once loaded', () => {
		const { observe, emit } = createMockObserver();
		const photo: ApiPhoto = {
			mediaType: 'photo',
			id: 'att-1',
			date: 0,
			url: 'https://cdn.example/completed.png',
			width: 400,
			height: 300
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<Photo id="msg-1:att-1" photo={photo} observeIntersection={observe} isPresignPending={false} loadWhenUnpending={true} />
			);
		});

		expect(renderer.root.findAllByType('img')).toHaveLength(0);

		act(() => {
			emit(true);
		});
		const loadedImgs = renderer.root.findAllByType('img');
		expect(loadedImgs).toHaveLength(1);
		expect(loadedImgs[0].props.loading).toBe('lazy');

		// Scrolling out of view must not blank an already-shown photo.
		act(() => {
			emit(false);
		});
		expect(renderer.root.findAllByType('img')).toHaveLength(1);

		renderer.unmount();
	});

	it('does not mount img elements for offscreen completed album photos', () => {
		const { observe, emit } = createMockObserver();
		const album = [
			{ url: 'https://cdn.example/1.png', width: 300, height: 200 },
			{ url: 'https://cdn.example/2.png', width: 300, height: 200 },
			{ url: 'https://cdn.example/3.png', width: 300, height: 200 }
		] as unknown as IAlbum;
		const albumLayout: IAlbumLayout = {
			containerStyle: { width: 400, height: 300 },
			layout: [
				{ dimensions: { width: 200, height: 150, x: 0, y: 0 }, sides: 0 },
				{ dimensions: { width: 200, height: 150, x: 200, y: 0 }, sides: 0 },
				{ dimensions: { width: 400, height: 150, x: 0, y: 150 }, sides: 0 }
			]
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<Album
					album={album}
					albumLayout={albumLayout}
					observeIntersection={observe}
					isPresignPendingForUrl={() => false}
					isAwaitingSignatureForUrl={() => false}
					messageId="msg-album-1"
					images={album as never}
				/>
			);
		});

		expect(renderer.root.findAllByType('img')).toHaveLength(0);

		act(() => {
			emit(true);
		});
		expect(renderer.root.findAllByType('img')).toHaveLength(3);

		renderer.unmount();
	});

	it('loads immediately when a photo transitions from presign-pending to ready even without a new intersection event', () => {
		const { observe } = createMockObserver();
		const pendingPhoto: ApiPhoto = {
			mediaType: 'photo',
			id: 'att-pending',
			date: 0,
			url: 'https://cdn.example/upload.png',
			width: 400,
			height: 300
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<Photo id="msg-2:att-pending" photo={pendingPhoto} observeIntersection={observe} isPresignPending={true} loadWhenUnpending={true} />
			);
		});
		expect(renderer.root.findAllByType('img')).toHaveLength(0);

		act(() => {
			renderer.update(
				<Photo
					id="msg-2:att-pending"
					photo={{ ...pendingPhoto, url: 'https://cdn.example/upload.png?sig=abc' }}
					observeIntersection={observe}
					isPresignPending={false}
					loadWhenUnpending={true}
				/>
			);
		});
		expect(renderer.root.findAllByType('img')).toHaveLength(1);

		renderer.unmount();
	});

	it('sets loading="lazy" when no intersection observer is supplied (search results fallback)', () => {
		const photo: ApiPhoto = {
			mediaType: 'photo',
			id: 'att-search',
			date: 0,
			url: 'https://cdn.example/search.png',
			width: 400,
			height: 300
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<Photo id="msg-3:att-search" photo={photo} isPresignPending={false} loadWhenUnpending={true} />);
		});

		const imgs = renderer.root.findAllByType('img');
		expect(imgs).toHaveLength(1);
		expect(imgs[0].props.loading).toBe('lazy');

		renderer.unmount();
	});
});
