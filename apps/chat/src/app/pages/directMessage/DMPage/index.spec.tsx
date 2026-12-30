import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type * as ReactType from 'react';
import type { ReactElement } from 'react';
import DirectMessage from './index';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	children: unknown[];
};
type TestRenderer = {
	root: {
		findByProps: (props: Record<string, unknown>) => TestInstance;
	};
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement, options?: { createNodeMock?: (el: ReactElement) => unknown }) => TestRenderer;
}>('react-test-renderer');

let mockSetSubPanelActive: ((next: string) => void) | undefined;
let mockIsManuallyUnread = false;
let mockLastMessageViewport: { id: string; isSending?: boolean } | undefined;
let mockLastMessageChannel: { id: string } | undefined;
const mockDispatch = jest.fn();
const mockNavigate = jest.fn();
const mockMarkAsReadSeen = jest.fn();
const mockSetChannelManuallyUnread = jest.fn((payload: unknown) => ({ type: 'channelmeta/setChannelManuallyUnread', payload }));

jest.mock(
	'@mezon/components',
	() => ({
		ContactLinkReminderBar: () => null,
		DirectMessageBox: () => null,
		DirectMessageContextMenuProvider: ({ children }: { children: unknown }) => children,
		DMCT_GROUP_CHAT_ID: 'dmct-group',
		FileUploadByDnD: () => null,
		GifStickerEmojiPopup: () => null,
		MemberListGroupChat: () => null,
		ModalInputMessageBuzz: () => null,
		ModalUserProfile: () => null,
		SearchMessageChannelRender: () => null
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/core',
	() => ({
		EmojiSuggestionProvider: ({ children }: { children: unknown }) => children,
		useApp: () => ({ isShowMemberList: false, setIsShowMemberList: jest.fn() }),
		useAppParams: () => ({ directId: 'dm-1', type: '3' }),
		useAuth: () => ({ userId: 'user-1' }),
		useDragAndDrop: () => ({ draggingState: false, setDraggingState: jest.fn() }),
		useGifsStickersEmoji: () => {
			const { useState } = jest.requireActual<typeof ReactType>('react');
			const [subPanelActive, setSubPanelActive] = useState('none');
			mockSetSubPanelActive = setSubPanelActive;
			return { subPanelActive };
		},
		useSearchMessages: () => ({ totalResult: 0, currentPage: 1, messageSearchByChannelId: [] }),
		useSeenMessagePool: () => ({ markAsReadSeen: mockMarkAsReadSeen })
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => {
		const dmGroup = { id: 'dm-1', channel_id: 'dm-1', type: 3, user_ids: ['user-1', 'user-2'], usernames: ['bob'], avatars: ['a.png'] };
		const smilePos = { top: 200, bottom: 240, left: 400, right: 430 };
		return {
			channelMetaActions: { setChannelManuallyUnread: (payload: unknown) => mockSetChannelManuallyUnread(payload) },
			directActions: { setActiveDirect: jest.fn(), fetchDirectDetail: jest.fn() },
			directMetaActions: { updateLastSeenTime: jest.fn() },
			e2eeActions: { setOpenModalE2ee: jest.fn() },
			EStateFriend: { BLOCK: 3 },
			getStore: () => ({ getState: () => ({}) }),
			gifsStickerEmojiActions: { setSubPanelActive: (payload: unknown) => ({ type: 'gifs/setSubPanelActive', payload }) },
			selectAudioDialTone: () => false,
			selectCloseMenu: () => false,
			selectCurrentChannelId: () => 'dm-1',
			selectCurrentDM: () => dmGroup,
			selectDirectById: () => dmGroup,
			selectDirectLoadingStatus: () => 'loaded',
			selectDmGroupById: () => dmGroup,
			selectDmGroupCurrentId: () => 'dm-1',
			selectFriendById: () => undefined,
			selectHasKeyE2ee: () => true,
			selectIsChannelManuallyUnread: () => mockIsManuallyUnread,
			selectIsSearchMessage: () => false,
			selectIsShowCreateThread: () => false,
			selectIsShowMemberListDM: () => false,
			selectIsUseProfileDM: () => false,
			selectLastMessageViewportByChannelId: () => mockLastMessageViewport,
			selectLastSeenMessageIdDM: () => undefined,
			selectLastSentMessageStateByChannelId: () => mockLastMessageChannel,
			selectPositionEmojiButtonSmile: () => smilePos,
			selectReactionTopState: () => false,
			selectSearchMessagesLoadingStatus: () => 'loaded',
			selectSignalingDataByUserId: () => [],
			selectStatusMenu: () => true,
			useAppDispatch: () => mockDispatch,
			useAppSelector: (selector: (state: unknown) => unknown) => selector({})
		};
	},
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		EmojiPlaces: { EMOJI_REACTION: 'EMOJI_REACTION' },
		generateE2eId: (id: string) => id,
		isBackgroundModeActive: () => false,
		SubPanelName: { NONE: 'none', EMOJI_REACTION_RIGHT: 'emoji_right', EMOJI_REACTION_BOTTOM: 'emoji_bottom' },
		useBackgroundMode: jest.fn()
	}),
	{ virtual: true }
);

jest.mock('mezon-js', () => ({
	ChannelStreamMode: { STREAM_MODE_DM: 2, STREAM_MODE_GROUP: 3 },
	ChannelType: { CHANNEL_TYPE_DM: 3, CHANNEL_TYPE_GROUP: 4 }
}));

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));

jest.mock('react-modal-hook', () => ({
	useModal: () => [jest.fn(), jest.fn()]
}));

jest.mock('react-redux', () => ({
	useSelector: (selector: (state: unknown) => unknown) => selector({})
}));

jest.mock('react-router-dom', () => ({
	useNavigate: () => mockNavigate
}));

jest.mock('../../channel/ChannelMessages', () => ({
	__esModule: true,
	default: () => null
}));

jest.mock('../../channel/ChannelTyping', () => ({
	ChannelTyping: () => null
}));

describe('DMPage emoji picker layout read', () => {
	const originalWindow = globalThis.window;

	beforeEach(() => {
		mockDispatch.mockClear();
		mockNavigate.mockClear();
		mockMarkAsReadSeen.mockClear();
		mockSetChannelManuallyUnread.mockClear();
		mockIsManuallyUnread = false;
		mockLastMessageViewport = undefined;
		mockLastMessageChannel = undefined;
		Object.defineProperty(globalThis, 'window', {
			value: {
				innerWidth: 1200,
				innerHeight: 800,
				addEventListener: jest.fn(),
				removeEventListener: jest.fn()
			},
			configurable: true,
			writable: true
		});
	});

	afterEach(() => {
		Object.defineProperty(globalThis, 'window', {
			value: originalWindow,
			configurable: true,
			writable: true
		});
	});

	it('does not read getBoundingClientRect when emoji right panel is closed, and reads it once when open', () => {
		const rectSpy = jest.fn(() => ({ right: 900 }));

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<DirectMessage />, {
				createNodeMock: (el: ReactElement<{ className?: string }>) => {
					if (typeof el.props?.className === 'string' && el.props.className.includes('h-heightMessageViewChatDM')) {
						return { getBoundingClientRect: rectSpy };
					}
					return {};
				}
			});
		});

		expect(rectSpy).toHaveBeenCalledTimes(0);

		act(() => {
			mockSetSubPanelActive?.('emoji_bottom');
		});

		expect(rectSpy).toHaveBeenCalledTimes(0);

		act(() => {
			mockSetSubPanelActive?.('emoji_right');
		});

		expect(rectSpy).toHaveBeenCalledTimes(1);
		const emojiPicker = renderer.root.findByProps({ id: 'emojiPicker' });
		expect((emojiPicker.props.style as { right: number }).right).toBe(455);

		act(() => {
			mockSetSubPanelActive?.('none');
		});

		expect(rectSpy).toHaveBeenCalledTimes(1);

		act(() => {
			renderer.unmount();
		});
	});

	it('suppresses markAsReadSeen while DM is manually unread and clears manual unread on unmount', () => {
		mockIsManuallyUnread = true;
		mockLastMessageViewport = { id: '200' };
		mockLastMessageChannel = { id: '200' };

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<DirectMessage />);
		});

		expect(mockMarkAsReadSeen).not.toHaveBeenCalled();

		act(() => {
			renderer.unmount();
		});

		expect(mockSetChannelManuallyUnread).toHaveBeenCalledWith({ channelId: 'dm-1', messageId: null, keepMarker: true });
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'channelmeta/setChannelManuallyUnread',
			payload: { channelId: 'dm-1', messageId: null, keepMarker: true }
		});

		mockIsManuallyUnread = false;
		act(() => {
			renderer = create(<DirectMessage />);
		});

		expect(mockMarkAsReadSeen).toHaveBeenCalledTimes(1);

		act(() => {
			renderer.unmount();
		});
	});
});
