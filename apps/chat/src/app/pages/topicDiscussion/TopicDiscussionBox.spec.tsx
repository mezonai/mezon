/** @jest-environment jsdom */
import { render, screen } from '@testing-library/react';
import TopicDiscussionBox from './TopicDiscussionBox';

let mockBan: { ban_time?: number } | undefined;

jest.mock('@mezon/components', () => ({
	AttachmentPreviewThumbnail: () => null,
	FileSelectionButton: () => null,
	MentionReactInput: () => <div>topic input</div>,
	PreviewOgp: () => null,
	ReplyMessageBox: () => null,
	UserMentionList: () => []
}));
jest.mock('@mezon/core', () => ({
	useChatSending: () => ({ sendMessage: jest.fn(), sendMessageTyping: jest.fn() }),
	useDragAndDrop: () => ({ setOverUploadingState: jest.fn() }),
	usePermissionChecker: () => [false],
	useReference: () => ({ removeAttachmentByIndex: jest.fn(), checkAttachment: false, attachmentFilteredByChannelId: null }),
	useSeenMessagePool: () => ({ markAsReadSeen: jest.fn() })
}));
jest.mock('@mezon/store', () => {
	const known: Record<string, unknown> = {
		__esModule: true,
		fetchMessages: () => ({ type: 'fetchMessages' }),
		selectBanMeInChannel: (_state: unknown, channelId: string) => (channelId === 'read-only-channel' ? mockBan : undefined),
		selectCurrentChannelId: () => 'read-only-channel',
		selectDataReferences: () => ({}),
		useAppDispatch: () => () => undefined,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	};
	return new Proxy(known, { get: (target, key: string) => (key in target ? target[key] : () => undefined) });
});
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons32: {} }));
jest.mock('@mezon/utils', () => ({
	CREATING_TOPIC: 'creating-topic',
	EOverriddenPermission: { sendMessage: 'send-message' },
	generateE2eId: (id: string) => id,
	isBackgroundModeActive: () => false,
	useBackgroundMode: () => undefined
}));
jest.mock('mezon-js', () => ({ ChannelStreamMode: {}, ChannelType: {} }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('use-debounce', () => ({ useThrottledCallback: (fn: () => void) => fn }));
jest.mock('../channel', () => ({ BanCountDown: () => <div>ban notice</div> }));
jest.mock('../channel/ChannelMessages', () => ({ __esModule: true, default: () => null }));
jest.mock('../channel/ChannelTyping', () => ({ ChannelTyping: () => null }));

describe('topic of a channel where the member cannot send', () => {
	it.each(['topic-1', ''])('lets the member write in the topic (topic id: "%s")', (topicId) => {
		mockBan = undefined;
		render(<TopicDiscussionBox currentTopicId={topicId} />);
		expect(screen.queryByText('topic input')).not.toBeNull();
	});

	it('shows the ban notice in place of the input to a banned member', () => {
		mockBan = {};
		render(<TopicDiscussionBox currentTopicId="topic-1" />);
		expect(screen.queryByText('ban notice')).not.toBeNull();
		expect(screen.queryByText('topic input')).toBeNull();
	});
});
