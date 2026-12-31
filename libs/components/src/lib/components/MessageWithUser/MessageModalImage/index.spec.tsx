/** @jest-environment jsdom */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { AttachmentEntity } from '@mezon/store';
import type { ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import MessageModalImage from './index';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	parent: TestInstance | null;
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

let mockCurrentAttachment: Partial<AttachmentEntity> | undefined;
let mockAttachmentUrl = '';
let mockSignature = '';
let mockDirectId: string | undefined;
let mockTopicId: string | undefined;
let mockListChannelId: string | undefined;
let mockMessages: Record<string, Record<string, unknown>> = {};
const mockNavigate = jest.fn();
const mockJumpToMessage = jest.fn();
const mockJumpToInboxTopic = jest.fn();

jest.mock('@mezon/transport', () => ({ WINDOW_EVENTS: { keyDown: 'keydown' } }), { virtual: true });
jest.mock(
	'@mezon/core',
	() => ({
		useAppParams: () => ({ directId: mockDirectId }),
		useAttachments: () => ({ setOpenModalAttachment: jest.fn() }),
		useCdnUrlSigner: () => ({ signCdnUrl: (url?: string) => (url ?? '') + mockSignature }),
		useEnsureClanMember: () => undefined
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/store',
	() => ({
		attachmentActions: {
			removeCurrentAttachment: jest.fn(),
			setAttachmentLoading: jest.fn(),
			setCurrentAttachment: jest.fn(),
			fetchChannelAttachments: jest.fn()
		},
		messagesActions: { jumpToMessage: (args: unknown) => mockJumpToMessage(args) },
		getStore: () => ({ getState: () => ({}) }),
		selectAllListAttachmentByChannel: () => [],
		selectAttachment: () => mockAttachmentUrl,
		selectAttachmentListChannelId: () => mockListChannelId,
		selectAttachmentPaginationByChannel: () => ({ isLoading: false, limit: 50, hasMoreBefore: false, hasMoreAfter: false }),
		selectCurrentAttachmentShowImage: () => mockCurrentAttachment,
		selectCurrentChannelId: () => 'c1',
		selectCurrentChannelLabel: () => 'general',
		selectCurrentClanId: () => 'clan',
		selectCurrentTopicId: () => mockTopicId,
		selectIsShowCanvas: () => false,
		selectDirectById: (_state: unknown, id: string) => (id === 'dm1' ? { id, type: 3 } : undefined),
		selectDmChannelLabelById: () => '',
		selectChannelById: () => undefined,
		selectMemberClanByUserId: () => undefined,
		selectMemberGroupByUserId: () => undefined,
		selectMessageByMessageId: (_state: unknown, channelId: string, messageId: string) => mockMessages[`${channelId}/${messageId}`],
		selectMessageIdAttachment: () => 'm1',
		selectPinMessageByChannelId: () => [],
		selectModeAttachment: () => 2,
		selectModeResponsive: () => 'CLAN',
		selectOpenModalAttachment: () => true,
		useAppDispatch: () => jest.fn(),
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }));
jest.mock('../../../hooks/useNotificationJump', () => ({
	useNotificationJump: (props: unknown) => ({ handleClickJump: () => mockJumpToInboxTopic(props) })
}));
jest.mock(
	'@mezon/ui',
	() => ({
		Icons: { StraightLineIcon: () => null },
		MezonIcon: () => null,
		MzIcons16: { mzClose: {} },
		MzIcons20: {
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
		...jest.requireActual<object>('../../../../../../utils/src/lib/utils/videoSource'),
		ETypeLinkMedia: { VIDEO_PREFIX: 'video', VIDEO_TS_FILE: 'vnd.dlna.mpeg-tts' },
		ModeResponsive: { MODE_CLAN: 'CLAN' },
		SHOW_POSITION: { NONE: 'NONE', IN_VIEWER: 'IN_VIEWER' },
		createImgproxyUrl: jest.fn((url: string, options?: Record<string, unknown>) => `proxy:${url}:${JSON.stringify(options ?? {})}`),
		formatDateI18n: () => '27/11/2026',
		handleSaveImage: jest.fn(),
		isAttachmentPresignPendingForMessage: () => false,
		normalizeClanId: (id: string) => id
	}),
	{ virtual: true }
);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../../AvatarImage/AvatarImage', () => ({ AvatarImage: () => null }));
jest.mock('../../ProfileBadges', () => ({
	UserAvatarFrame: ({ children }: { children: ReactElement }) => children,
	ProNameBadge: () => null
}));
jest.mock('../../ContextMenu', () => ({
	useMessageContextMenu: () => ({
		showMessageContextMenu: jest.fn(),
		setPositionShow: jest.fn(),
		setImageURL: jest.fn()
	})
}));
jest.mock('../useVideoSource', () => ({
	useVideoSource: () => ({ failed: false, handleError: jest.fn() })
}));
jest.mock('./listAttachment', () => ({ __esModule: true, default: () => null }));

beforeEach(() => {
	mockCurrentAttachment = undefined;
	mockAttachmentUrl = '';
	mockSignature = '';
	mockDirectId = undefined;
	mockTopicId = undefined;
	mockListChannelId = undefined;
	mockMessages = {};
	mockJumpToMessage.mockClear();
	mockJumpToInboxTopic.mockClear();
});

describe('MessageModalImage video detection', () => {
	it('renders video player for m2ts, mts, and flv URLs with query or fragment even when filetype is application or mpeg-tts', () => {
		for (const attachment of [
			{ id: '1', url: 'https://cdn.mezon.ai/1/clip.m2ts?sig=1', filetype: 'video/vnd.dlna.mpeg-tts' },
			{ id: '2', url: 'https://cdn-dev.nccsoft.vn/1/clip.mts#t=1', filetype: 'application' },
			{ id: '3', url: 'https://cdn.mezon.ai/1/clip.flv?download=photo.png', filetype: 'doc' }
		]) {
			mockCurrentAttachment = attachment;
			let renderer!: TestRenderer;
			act(() => {
				renderer = create(<MessageModalImage />);
			});
			expect(renderer.root.findAllByType('video')).toHaveLength(1);
			expect(renderer.root.findAllByType('img')).toHaveLength(0);
			renderer.unmount();
		}
	});

	it('does not treat TypeScript files, avif images, or filenames containing video substrings as videos', () => {
		for (const attachment of [
			{ id: '4', url: 'https://cdn.mezon.ai/1/example.ts', filetype: 'video/vnd.dlna.mpeg-tts' },
			{ id: '5', url: 'https://cdn.mezon.ai/1/photo.avif', filetype: 'image/avif' },
			{ id: '6', url: 'https://cdn.mezon.ai/1/remove.png', filetype: 'image/png' },
			{ id: '7', url: 'https://cdn.mezon.ai/1/movie.avi.png', filetype: 'image/png' }
		]) {
			mockCurrentAttachment = attachment;
			let renderer!: TestRenderer;
			act(() => {
				renderer = create(<MessageModalImage />);
			});
			expect(renderer.root.findAllByType('video')).toHaveLength(0);
			expect(renderer.root.findAllByType('img')).toHaveLength(1);
			renderer.unmount();
		}
	});
});

describe('MessageModalImage jump to message', () => {
	const jump = (attachment: Record<string, unknown>) => {
		mockCurrentAttachment = { id: 'a1', url: 'https://cdn.mezon.ai/1/photo.png', filetype: 'image/png', message_id: 'm1', ...attachment };
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MessageModalImage />);
		});
		const button = renderer.root.findAllByType('button').find((item) => item.props['aria-label'] === 'jumpToMessage');
		act(() => {
			(button?.props.onClick as (event: unknown) => void)({ stopPropagation: () => undefined });
		});
		renderer.unmount();
		return mockJumpToMessage.mock.calls[0]?.[0];
	};

	it('jumps to the message of the currently selected attachment', () => {
		expect(jump({ message_id: 'm2', channelId: 'c1' })).toMatchObject({ channelId: 'c1', messageId: 'm2' });
	});

	it('leaves Space available to activate Jump while viewing a video', () => {
		mockCurrentAttachment = { id: 'a3', url: 'https://cdn.mezon.ai/1/clip.mp4', filetype: 'video/mp4', message_id: 'm3' };
		const container = document.body.appendChild(document.createElement('div'));
		const root = createRoot(container);
		const pause = jest.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
		try {
			flushSync(() => root.render(<MessageModalImage />));
			const button = container.querySelector<HTMLButtonElement>('button[aria-label="jumpToMessage"]');
			if (!button) throw new Error('Missing Jump to Message button');
			button.focus();
			const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
			button.dispatchEvent(space);
			expect(space.defaultPrevented).toBe(false);
			button.click();
			expect(mockJumpToMessage).toHaveBeenCalledWith(expect.objectContaining({ messageId: 'm3', channelId: 'c1' }));
		} finally {
			root.unmount();
			container.remove();
			pause.mockRestore();
		}
	});

	it.each([undefined, '0'])('does not offer a jump when the selected attachment has message id %s', (message_id) => {
		mockCurrentAttachment = { id: 'a2', url: 'https://cdn.mezon.ai/1/photo.png', filetype: 'image/png', message_id };
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MessageModalImage />);
		});
		expect(renderer.root.findAllByType('button').some((item) => item.props['aria-label'] === 'jumpToMessage')).toBe(false);
		act(() => renderer.unmount());
	});

	it('opens the channel of a search hit, not a message with the same id in the open channel', () => {
		mockMessages = { 'c1/m1': { id: 'm1', channel_id: 'c1', clan_id: 'clan' } };
		expect(jump({ channel_id: 'c2' })).toMatchObject({ channelId: 'c2', messageId: 'm1', topicId: undefined, navigate: mockNavigate });
	});

	it('opens the channel of an inbox image, not a message with the same id in the open channel', () => {
		mockMessages = { 'c1/m1': { id: 'm1', channel_id: 'c1', clan_id: 'clan' } };
		expect(jump({ channelId: 'c2' })).toMatchObject({ channelId: 'c2', messageId: 'm1' });
	});

	it('opens the topic for an inbox image of a topic reply', () => {
		expect(jump({ channelId: 'c2', clanId: 'clan2', topicId: 't2' })).toBeUndefined();
		expect(mockJumpToInboxTopic).toHaveBeenCalledWith(
			expect.objectContaining({ channelId: 'c2', clanId: 'clan2', topicId: 't2', messageId: 'm1', isTopic: true })
		);
	});

	it('opens a topic reply without topic_id in its parent channel', () => {
		mockTopicId = 't1';
		mockListChannelId = 't1';
		mockMessages = { 't1/m1': { id: 'm1', channel_id: 't1', clan_id: 'clan' } };
		expect(jump({ channel_id: 't1' })).toMatchObject({ channelId: 'c1', messageId: 'm1', topicId: 't1' });
	});

	it('opens the topic root image in the parent channel, outside the topic', () => {
		mockTopicId = 't1';
		mockListChannelId = 't1';
		mockMessages = { 'c1/m1': { id: 'm1', channel_id: 'c1', clan_id: 'clan' } };
		expect(jump({ channel_id: 'c1' })).toMatchObject({ channelId: 'c1', messageId: 'm1', topicId: undefined });
	});

	it('loads bounded 1600x1600 fit initially and switches to original size only after zooming in', () => {
		const { createImgproxyUrl } = jest.requireMock('@mezon/utils') as { createImgproxyUrl: jest.Mock };
		const { MzIcons20 } = jest.requireMock('@mezon/ui') as { MzIcons20: { mzZoomIn: unknown; mzAspectRatio: unknown } };
		const boundedOptions = { width: 1600, height: 1600, resizeType: 'fit', enlarge: false };
		const originalOptions = { width: 0, height: 0, resizeType: 'force' };
		const url1 = 'https://cdn.mezon.ai/1/photo.png';
		const url2 = 'https://cdn.mezon.ai/1/photo-2.png';

		createImgproxyUrl.mockClear();
		mockCurrentAttachment = { id: 'a-proxy-1', url: url1, filetype: 'image/png', message_id: 'm1' };

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MessageModalImage />);
		});

		const getMainImg = () => renderer.root.findAllByType('img')[0];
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

		// Zooming in via wheel loads the original image.
		createImgproxyUrl.mockClear();
		act(() => {
			(getMainImg().props.onWheel as (event: { deltaY: number }) => void)({ deltaY: -100 });
		});
		expect(createImgproxyUrl).toHaveBeenCalledWith(url1, originalOptions);
		expect(getMainImg().props.src).toBe(`proxy:${url1}:${JSON.stringify(originalOptions)}`);

		// Switching to another attachment resets back to bounded without fetching original size for the new image.
		createImgproxyUrl.mockClear();
		mockCurrentAttachment = { id: 'a-proxy-2', url: url2, filetype: 'image/png', message_id: 'm2' };
		act(() => {
			renderer.update(<MessageModalImage />);
		});
		expect(createImgproxyUrl).toHaveBeenCalledWith(url2, boundedOptions);
		expect(createImgproxyUrl).not.toHaveBeenCalledWith(url2, originalOptions);
		expect(getMainImg().props.src).toBe(`proxy:${url2}:${JSON.stringify(boundedOptions)}`);

		// Zooming in via the toolbar zoom-in button loads original size, and resetting scale keeps original size for the same image.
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

	it('keeps the original on screen when its signature is renewed, and resizes again once an expired one is renewed', () => {
		const url = 'https://cdn.mezon.ai/1/large-108mp.png';
		mockCurrentAttachment = { id: 'a-signed', url, filetype: 'image/png', message_id: 'm1' };
		mockSignature = '?sig=1';
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MessageModalImage />);
		});
		const mainImg = () => renderer.root.findAllByType('img')[0].props;
		const fail = () => act(() => (mainImg().onError as () => void)());
		const renew = (signature: string) => {
			mockSignature = signature;
			act(() => renderer.update(<MessageModalImage />));
		};

		fail();
		renew('?sig=2');
		expect(mainImg().src).toBe(`${url}?sig=1`);
		fail();
		expect(mainImg().src).toContain(`proxy:${url}?sig=2`);
		fail();
		expect(mainImg().src).toBe(`${url}?sig=2`);
		fail();
		expect(mainImg().src).toBe(`${url}?sig=2`);
		renderer.unmount();
	});

	it.each([1, 2])('opens the signed picture when the signature arrives after %s refused unsigned tries', (tries) => {
		const url = 'https://cdn.mezon.ai/1/late-signature.png';
		mockCurrentAttachment = { id: `a-late-${tries}`, url, filetype: 'image/png', message_id: 'm1' };
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MessageModalImage />);
		});
		const mainImg = () => renderer.root.findAllByType('img')[0].props;
		const fail = () => act(() => (mainImg().onError as () => void)());

		for (let count = 0; count < tries; count++) fail();
		mockSignature = '?sig=1';
		act(() => renderer.update(<MessageModalImage />));
		if (mainImg().src === url) fail();
		expect(mainImg().src).toContain(`proxy:${url}?sig=1`);
		renderer.unmount();
	});

	it('opens the original when the resized image is refused and stops when the original fails too', () => {
		const boundedOptions = { width: 1600, height: 1600, resizeType: 'fit', enlarge: false };
		const large = 'https://cdn.mezon.ai/1/large-108mp.png';
		const other = 'https://cdn.mezon.ai/1/photo.png';
		mockCurrentAttachment = { id: 'a-large', url: large, filetype: 'image/png', message_id: 'm1' };

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MessageModalImage />);
		});
		const mainImg = () => renderer.root.findAllByType('img')[0].props;
		const fail = () => act(() => (mainImg().onError as () => void)());

		fail();
		expect(mainImg().src).toBe(large);
		expect(mainImg().className).toContain('opacity-0');
		fail();
		expect(mainImg().src).toBe(large);
		expect(mainImg().className).toContain('opacity-100');

		mockCurrentAttachment = { id: 'a-other', url: other, filetype: 'image/png', message_id: 'm2' };
		act(() => {
			renderer.update(<MessageModalImage />);
		});
		expect(mainImg().src).toBe(`proxy:${other}:${JSON.stringify(boundedOptions)}`);
		renderer.unmount();
	});

	it('stays on the open DM and passes the DM type when it has to open one', () => {
		mockMessages = { 'dm1/m1': { id: 'm1', channel_id: 'dm1', clan_id: '0' } };
		expect(jump({ channel_id: 'dm1' })).toMatchObject({ clanId: '0', channelId: 'dm1', mode: 3, navigate: mockNavigate });

		mockJumpToMessage.mockClear();
		mockDirectId = 'dm1';
		expect(jump({ channel_id: 'dm1' })).toMatchObject({ clanId: '0', channelId: 'dm1', navigate: undefined });
	});
});
