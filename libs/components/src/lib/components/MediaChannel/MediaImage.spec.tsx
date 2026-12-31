import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ChannelTimelineAttachment } from '@mezon/store';
import type { ReactElement } from 'react';
import { MediaImage } from './MediaImage';
import { MediaImageModal } from './MediaImageModal';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	parent: TestInstance | null;
	find: (predicate: (node: TestInstance) => boolean) => TestInstance;
};
type TestRenderer = {
	root: {
		find: (predicate: (node: TestInstance) => boolean) => TestInstance;
		findAllByType: (type: unknown) => TestInstance[];
	};
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockSignature = '';

jest.mock('@mezon/transport', () => ({ WINDOW_EVENTS: { keyDown: 'keydown' } }), { virtual: true });
jest.mock(
	'@mezon/core',
	() => ({
		useCdnUrlSigner: () => ({
			signCdnUrl: (url?: string) => (url ?? '') + mockSignature,
			isAwaitingSignature: () => false
		})
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/ui',
	() => ({
		Icons: { StraightLineIcon: () => null },
		MezonIcon: () => null,
		MzIcons16: { mzClose: {} },
		MzIcons20: {
			mzFileImage: {},
			mzPlay: {},
			mzChevronDown: {},
			mzDownload: {},
			mzRotateLeft: {},
			mzRotateRight: {},
			mzZoomIn: {},
			mzAspectRatio: {},
			mzSidebar: {}
		},
		MzIcons48: { mzImage: {} }
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../utils/src/lib/utils/videoSource'),
		ETypeLinkMedia: { VIDEO_PREFIX: 'video', VIDEO_TS_FILE: 'vnd.dlna.mpeg-tts' },
		createImgproxyUrl: jest.fn((url: string, options?: Record<string, unknown>) => `proxy:${url}:${JSON.stringify(options ?? {})}`),
		handleSaveImage: jest.fn()
	}),
	{ virtual: true }
);
jest.mock('../MessageWithUser/useVideoSource', () => ({
	useVideoSource: () => ({ failed: false, handleError: jest.fn() })
}));

beforeEach(() => {
	mockSignature = '';
	Object.assign(globalThis, { window: { addEventListener: () => undefined, removeEventListener: () => undefined } });
});

describe('MediaImage and MediaImageModal video extension handling', () => {
	it('renders flv, m2ts, and mts as video elements and keeps avif, ts, and non-video filenames as images', () => {
		for (const src of [
			'https://cdn.mezon.ai/1/clip.flv?sig=1',
			'https://cdn.mezon.ai/1/clip.m2ts?sig=1',
			'https://cdn.mezon.ai/1/clip.mts#t=2'
		]) {
			let renderer!: TestRenderer;
			act(() => {
				renderer = create(<MediaImage src={src} />);
			});
			expect(renderer.root.findAllByType('video')).toHaveLength(1);
			expect(renderer.root.findAllByType('img')).toHaveLength(0);
			renderer.unmount();
		}

		for (const src of [
			'https://cdn.mezon.ai/1/example.ts',
			'https://cdn.mezon.ai/1/photo.avif',
			'https://cdn.mezon.ai/1/remove.png',
			'https://cdn.mezon.ai/1/movie.avi.png'
		]) {
			let renderer!: TestRenderer;
			act(() => {
				renderer = create(<MediaImage src={src} />);
			});
			expect(renderer.root.findAllByType('video')).toHaveLength(0);
			expect(renderer.root.findAllByType('img')).toHaveLength(1);
			renderer.unmount();
		}
	});

	it('keeps a tile clickable when its small picture fails, so the viewer can still open the original', () => {
		const onClick = jest.fn();
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<MediaImage
					src="https://cdn.mezon.ai/1/huge.png"
					imgProxyOptions={{ width: 300, height: 300, resizeType: 'fill' }}
					onClick={onClick}
				/>
			);
		});
		act(() => {
			(renderer.root.findAllByType('img')[0].props.onError as () => void)();
		});
		expect(renderer.root.findAllByType('img')).toHaveLength(0);
		(renderer.root.find((node) => node.type === 'div' && typeof node.props.onClick === 'function').props.onClick as () => void)();
		expect(onClick).toHaveBeenCalledTimes(1);
		renderer.unmount();
	});

	it('classifies modal main media and thumbnails accurately for m2ts/mts/flv vs ts/avif', () => {
		const attachments = [
			{ id: '1', file_url: 'https://cdn.mezon.ai/1/clip.m2ts?sig=1', file_type: 'application', file_name: 'clip.m2ts' },
			{ id: '2', file_url: 'https://cdn.mezon.ai/1/clip.flv', file_type: 'application', file_name: 'clip.flv' },
			{ id: '3', file_url: 'https://cdn.mezon.ai/1/example.ts', file_type: 'video/vnd.dlna.mpeg-tts', file_name: 'example.ts' },
			{ id: '4', file_url: 'https://cdn.mezon.ai/1/photo.avif', file_type: 'image/avif', file_name: 'photo.avif' }
		] as ChannelTimelineAttachment[];

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MediaImageModal attachments={attachments} initialIndex={0} onClose={jest.fn()} />);
		});
		expect(renderer.root.findAllByType('video')).toHaveLength(3);
		expect(renderer.root.findAllByType('img')).toHaveLength(2);
		renderer.unmount();

		act(() => {
			renderer = create(<MediaImageModal attachments={attachments} initialIndex={2} onClose={jest.fn()} />);
		});
		expect(renderer.root.findAllByType('video')).toHaveLength(2);
		expect(renderer.root.findAllByType('img')).toHaveLength(3);
		renderer.unmount();
	});

	it('loads bounded 1600x1600 fit initially, switches to original size on zoom, and resets when switching attachments', () => {
		const { createImgproxyUrl } = jest.requireMock('@mezon/utils') as { createImgproxyUrl: jest.Mock };
		const { MzIcons20 } = jest.requireMock('@mezon/ui') as { MzIcons20: { mzZoomIn: unknown; mzAspectRatio: unknown } };
		const boundedOptions = { width: 1600, height: 1600, resizeType: 'fit', enlarge: false };
		const originalOptions = { width: 0, height: 0, resizeType: 'force' };
		const url1 = 'https://cdn.mezon.ai/1/large.png';
		const url2 = 'https://cdn.mezon.ai/1/large-2.png';
		const attachments = [
			{ id: '10', file_url: url1, file_type: 'image/png', file_name: 'large.png' },
			{ id: '11', file_url: url2, file_type: 'image/png', file_name: 'large-2.png' }
		] as ChannelTimelineAttachment[];

		createImgproxyUrl.mockClear();
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MediaImageModal attachments={attachments} initialIndex={0} onClose={jest.fn()} />);
		});

		const getMainImg = () => renderer.root.find((node) => node.type === 'img' && typeof node.props.onWheel === 'function');
		expect(createImgproxyUrl).toHaveBeenCalledWith(url1, boundedOptions);
		expect(createImgproxyUrl).not.toHaveBeenCalledWith(url1, originalOptions);
		expect(getMainImg().props.src).toBe(`proxy:${url1}:${JSON.stringify(boundedOptions)}`);

		// Scrolling down at 1x scale must keep the bounded image.
		createImgproxyUrl.mockClear();
		act(() => {
			(getMainImg().props.onWheel as (event: { deltaY: number }) => void)({ deltaY: 100 });
		});
		expect(createImgproxyUrl).not.toHaveBeenCalledWith(url1, originalOptions);
		expect(getMainImg().props.src).toBe(`proxy:${url1}:${JSON.stringify(boundedOptions)}`);

		// Zooming in via wheel switches the main modal image to original size.
		createImgproxyUrl.mockClear();
		act(() => {
			(getMainImg().props.onWheel as (event: { deltaY: number }) => void)({ deltaY: -100 });
		});
		expect(createImgproxyUrl).toHaveBeenCalledWith(url1, originalOptions);
		expect(getMainImg().props.src).toBe(`proxy:${url1}:${JSON.stringify(originalOptions)}`);

		// Navigating to the second attachment resets back to bounded size without requesting original size for url2.
		createImgproxyUrl.mockClear();
		const secondThumbWrapper = renderer.root.find((node) => node.props['data-index'] === 1);
		const secondThumbButton = secondThumbWrapper.find((node) => typeof node.props.onClick === 'function');
		act(() => {
			(secondThumbButton.props.onClick as () => void)();
		});
		expect(createImgproxyUrl).toHaveBeenCalledWith(url2, boundedOptions);
		expect(createImgproxyUrl).not.toHaveBeenCalledWith(url2, originalOptions);
		expect(getMainImg().props.src).toBe(`proxy:${url2}:${JSON.stringify(boundedOptions)}`);

		// Zooming in via the toolbar button switches to original size, and resetting scale keeps original size for the same image.
		createImgproxyUrl.mockClear();
		const zoomInButton = renderer.root.find((node) => node.props.icon === MzIcons20.mzZoomIn).parent;
		act(() => {
			(zoomInButton?.props.onClick as () => void)();
		});
		expect(createImgproxyUrl).toHaveBeenCalledWith(url2, originalOptions);
		expect(getMainImg().props.src).toBe(`proxy:${url2}:${JSON.stringify(originalOptions)}`);

		createImgproxyUrl.mockClear();
		const resetZoomButton = renderer.root.find((node) => node.props.icon === MzIcons20.mzAspectRatio).parent;
		act(() => {
			(resetZoomButton?.props.onClick as () => void)();
		});
		expect(getMainImg().props.src).toBe(`proxy:${url2}:${JSON.stringify(originalOptions)}`);

		renderer.unmount();
	});

	it('keeps the original on screen when its signature is renewed, and stops for a picture that is never resized', () => {
		const url = 'https://cdn.mezon.ai/1/large-108mp.png';
		const attachments = [{ id: '21', file_url: url, file_type: 'image/png', file_name: 'large.png' }] as ChannelTimelineAttachment[];
		const modal = () => <MediaImageModal attachments={attachments} initialIndex={0} onClose={jest.fn()} />;
		mockSignature = '?sig=1';
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(modal());
		});
		const mainImg = () => renderer.root.find((node) => node.type === 'img' && typeof node.props.onWheel === 'function').props;
		const fail = () => act(() => (mainImg().onError as () => void)());
		const renew = (signature: string) => {
			mockSignature = signature;
			act(() => renderer.update(modal()));
		};

		fail();
		renew('?sig=2');
		expect(mainImg().src).toBe(`${url}?sig=1`);
		fail();
		expect(mainImg().src).toContain(`proxy:${url}?sig=2`);

		const { createImgproxyUrl } = jest.requireMock('@mezon/utils') as { createImgproxyUrl: jest.Mock };
		createImgproxyUrl.mockImplementation((source) => source);
		renew('?sig=3');
		expect(mainImg().src).toBe(`${url}?sig=3`);
		expect(mainImg().className).toContain('opacity-100');
		renderer.unmount();
		act(() => {
			renderer = create(modal());
		});
		expect(mainImg().className).toContain('opacity-0');
		fail();
		expect(mainImg().className).toContain('opacity-100');
		renderer.unmount();
		createImgproxyUrl.mockImplementation((source, options) => `proxy:${source}:${JSON.stringify(options ?? {})}`);
	});

	it.each([1, 2])('opens the signed picture when the signature arrives after %s refused unsigned tries', (tries) => {
		const url = 'https://cdn.mezon.ai/1/late-signature.png';
		const attachments = [{ id: '22', file_url: url, file_type: 'image/png', file_name: 'late.png' }] as ChannelTimelineAttachment[];
		const modal = () => <MediaImageModal attachments={attachments} initialIndex={0} onClose={jest.fn()} />;
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(modal());
		});
		const mainImg = () => renderer.root.find((node) => node.type === 'img' && typeof node.props.onWheel === 'function').props;
		const fail = () => act(() => (mainImg().onError as () => void)());

		for (let count = 0; count < tries; count++) fail();
		mockSignature = '?sig=1';
		act(() => renderer.update(modal()));
		if (mainImg().src === url) fail();
		expect(mainImg().src).toContain(`proxy:${url}?sig=1`);
		renderer.unmount();
	});

	it('opens the original when the resized image is refused and stops when the original fails too', () => {
		const url = 'https://cdn.mezon.ai/1/large-108mp.png';
		const attachments = [{ id: '20', file_url: url, file_type: 'image/png', file_name: 'large.png' }] as ChannelTimelineAttachment[];
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MediaImageModal attachments={attachments} initialIndex={0} onClose={jest.fn()} />);
		});
		const mainImg = () => renderer.root.find((node) => node.type === 'img' && typeof node.props.onWheel === 'function').props;
		const fail = () => act(() => (mainImg().onError as () => void)());

		expect(mainImg().src).toContain('proxy:');
		fail();
		expect(mainImg().src).toBe(url);
		expect(mainImg().className).toContain('opacity-0');
		fail();
		expect(mainImg().src).toBe(url);
		expect(mainImg().className).toContain('opacity-100');
		renderer.unmount();
	});
});
