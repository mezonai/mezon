/** @jest-environment jsdom */
import { act, render } from '@testing-library/react';
import type * as ReactType from 'react';
import ThreadBox from './ThreadBox';

const mockEvents: string[] = [];
const mockDispatch = jest.fn((action: { type?: string; payload?: unknown }) => {
	mockEvents.push(`dispatch:${action.type}:${JSON.stringify(action.payload)}`);
});

let mockThreadCurrentChannel:
	| {
			channel_id: string;
			channel_label?: string;
			channel_private?: number;
			parent_id?: string;
	  }
	| undefined;

jest.mock('@mezon/components', () => ({
	AttachmentPreviewThumbnail: () => null,
	ChannelMessageThread: () => null,
	FileSelectionButton: () => null,
	MentionReactInput: () => null,
	PreviewOgp: () => null,
	PrivateThread: () => null,
	ThreadNameTextField: () => null,
	UserMentionList: () => []
}));

jest.mock('@mezon/core', () => ({
	useChannelMembers: () => ({ addMemberToThread: jest.fn() }),
	useDragAndDrop: () => ({ setOverUploadingState: jest.fn() }),
	useReference: () => ({ removeAttachmentByIndex: jest.fn(), checkAttachment: false, attachmentFilteredByChannelId: null }),
	useThreadMessage: () => ({ sendMessageThread: jest.fn(), sendMessageTyping: jest.fn() }),
	useThreads: () => ({
		messageThreadError: '',
		isPrivate: 0,
		nameValueThread: '',
		valueThread: null,
		setNameValueThread: jest.fn()
	})
}));

jest.mock('@mezon/store', () => ({
	channelMetaActions: {
		setChannelManuallyUnread: (payload: unknown) => ({ type: 'channelmeta/setChannelManuallyUnread', payload })
	},
	channelsActions: {},
	checkDuplicateThread: jest.fn(),
	composeActions: {},
	createNewChannel: jest.fn(),
	referencesActions: {},
	selectAllChannelMembers: () => null,
	selectCurrentChannelCategoryId: () => 'cat-1',
	selectCurrentChannelId: () => 'parent-1',
	selectCurrentChannelParentId: () => '0',
	selectCurrentClanId: () => 'clan-1',
	selectMemberClanByUserId: () => undefined,
	selectOpenThreadMessageState: () => false,
	selectSession: () => ({ user_id: 'user-1', username: 'alice' }),
	selectThreadCurrentChannel: () => mockThreadCurrentChannel,
	threadsActions: {
		setMessageThreadError: (payload: unknown) => ({ type: 'threads/setMessageThreadError', payload }),
		setNameThreadError: (payload: unknown) => ({ type: 'threads/setNameThreadError', payload })
	},
	useAppDispatch: () => mockDispatch,
	useAppSelector: (selector: (state: unknown) => unknown) => selector({})
}));

jest.mock('@mezon/ui', () => ({
	MezonIcon: () => null,
	MzIcons20: { mzError: 'mzError' },
	MzIcons32: { mzThread: 'mzThread', mzThreadPrivate: 'mzThreadPrivate' }
}));

jest.mock('@mezon/utils', () => ({
	CHANNEL_INPUT_ID: 'channel-input',
	CREATING_THREAD: 'creating-thread',
	IMAGE_MAX_FILE_SIZE: 1024,
	MAX_FILE_ATTACHMENTS: 10,
	MAX_FILE_SIZE: 1024,
	UploadLimitReason: { COUNT: 'count', SIZE: 'size' },
	ValidateSpecialCharacters: () => /.*/,
	generateE2eId: (id: string) => id,
	getAttachmentLimitViolation: () => null,
	processFilesForAttachment: jest.fn(),
	readPastedFiles: jest.fn()
}));

jest.mock('mezon-js', () => ({
	ChannelStreamMode: { STREAM_MODE_CHANNEL: 2, STREAM_MODE_THREAD: 6 },
	ChannelType: { CHANNEL_TYPE_THREAD: 7 }
}));

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));

jest.mock('react-redux', () => ({
	useSelector: (selector: (state: unknown) => unknown) => selector({})
}));

jest.mock('react-toastify', () => ({
	toast: Object.assign(jest.fn(), { error: jest.fn(), warning: jest.fn() })
}));

jest.mock('use-debounce', () => ({
	useThrottledCallback: (fn: () => void) => fn
}));

jest.mock('../channel/ChannelMessages', () => ({
	__esModule: true,
	default: function MockChannelMessages({ channelId }: { channelId: string }) {
		const { useEffect } = jest.requireActual('react') as typeof ReactType;
		useEffect(() => {
			return () => {
				mockEvents.push(`unmount:ChannelMessages:${channelId}`);
			};
		}, [channelId]);
		return null;
	}
}));

beforeEach(() => {
	jest.clearAllMocks();
	mockEvents.length = 0;
	mockThreadCurrentChannel = undefined;
});

it('clears manuallyUnreadChannelIds with keepMarker after MemoizedChannelMessages unmounts when closing ThreadBox', () => {
	mockThreadCurrentChannel = { channel_id: 'thread-1', channel_label: 'Thread 1', parent_id: 'parent-1' };

	const { unmount } = render(<ThreadBox />);
	mockEvents.length = 0;

	act(() => {
		unmount();
	});

	expect(mockEvents).toEqual([
		'unmount:ChannelMessages:thread-1',
		'dispatch:channelmeta/setChannelManuallyUnread:{"channelId":"thread-1","messageId":null,"keepMarker":true}'
	]);
});

it('clears manuallyUnreadChannelIds with keepMarker after the outgoing MemoizedChannelMessages unmounts when switching or clearing threadCurrentChannel', () => {
	mockThreadCurrentChannel = { channel_id: 'thread-1', channel_label: 'Thread 1', parent_id: 'parent-1' };
	const { rerender, unmount } = render(<ThreadBox />);
	mockEvents.length = 0;

	mockThreadCurrentChannel = { channel_id: 'thread-2', channel_label: 'Thread 2', parent_id: 'parent-1' };
	rerender(<ThreadBox />);

	expect(mockEvents).toEqual([
		'unmount:ChannelMessages:thread-1',
		'dispatch:channelmeta/setChannelManuallyUnread:{"channelId":"thread-1","messageId":null,"keepMarker":true}'
	]);

	mockEvents.length = 0;
	mockThreadCurrentChannel = undefined;
	rerender(<ThreadBox />);

	expect(mockEvents).toEqual([
		'unmount:ChannelMessages:thread-2',
		'dispatch:channelmeta/setChannelManuallyUnread:{"channelId":"thread-2","messageId":null,"keepMarker":true}'
	]);

	unmount();
});

it('does not dispatch setChannelManuallyUnread on unmount when creating a new thread without threadCurrentChannel', () => {
	mockThreadCurrentChannel = undefined;
	const { unmount } = render(<ThreadBox />);
	mockDispatch.mockClear();

	act(() => {
		unmount();
	});

	expect(mockDispatch).not.toHaveBeenCalledWith(
		expect.objectContaining({
			type: 'channelmeta/setChannelManuallyUnread'
		})
	);
});
