/** @jest-environment jsdom */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { ContextMenuItem } from '@mezon/utils';
import { cleanup, render } from '@testing-library/react';
import MessageContextMenu from './MessageContextMenu';

const CHANNEL_MODE = 2;
const DM_MODE = 4;
const THREAD_MODE = 6;
let mockItemIds: Array<string | undefined> = [];

jest.mock(
	'@mezon/core',
	() => ({
		useAppParams: () => ({}),
		useAuth: () => ({ userId: 'me' }),
		useCdnUrlSigner: () => ({ signCdnUrl: (url: string) => url }),
		useChatReaction: () => ({}),
		useChatSending: () => ({}),
		useDirect: () => ({}),
		usePermissionChecker: (permissions: string[]) => permissions.map(() => false),
		useReference: () => ({}),
		useSendInviteMessage: () => ({}),
		useTopics: () => ({})
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/store',
	() => {
		const known: Record<string, unknown> = {
			__esModule: true,
			getStore: () => ({ getState: () => ({}) }),
			maskRichTextForTranslation: () => ({}),
			selectAllDirectMessages: () => [],
			selectClanView: () => true,
			selectCurrentChannelId: () => 'read-only-channel',
			selectMessageByMessageId: () => ({ id: 'message-1', code: 0, sender_id: 'other', content: { t: 'hello' } }),
			selectMessageIdsByChannelId: () => ['message-1'],
			useAppDispatch: () => () => undefined,
			useAppSelector: (selector: (state: unknown) => unknown) => selector({})
		};
		return new Proxy(known, { get: (target, key: string) => (key in target ? target[key] : () => undefined) });
	},
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: {} }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => {
		const known: Record<string, unknown> = {
			__esModule: true,
			...jest.requireActual<object>('../../../../../utils/src/lib/contextmenu'),
			EBacktickType: {},
			EOverriddenPermission: { manageThread: 'manage-thread', deleteMessage: 'delete-message', sendMessage: 'send-message' },
			ModeResponsive: {},
			SHOW_POSITION: { NONE: 'NONE' },
			TypeMessage: { CreateThread: 6, CreatePin: 7, MessageBuzz: 8, Topic: 9, AuditLog: 10, Welcome: 5, UpcomingEvent: 13, Poll: 18 }
		};
		return new Proxy(known, { get: (target, key: string) => (key in target ? target[key] : () => undefined) });
	},
	{ virtual: true }
);
jest.mock(
	'mezon-js',
	() => ({
		ChannelStreamMode: { STREAM_MODE_CHANNEL: 2, STREAM_MODE_GROUP: 3, STREAM_MODE_DM: 4, STREAM_MODE_THREAD: 6 },
		ChannelType: { CHANNEL_TYPE_APP: 8, CHANNEL_TYPE_MEZON_VOICE: 10, CHANNEL_TYPE_STREAMING: 6 }
	}),
	{ virtual: true }
);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('react-toastify', () => ({ toast: {} }));
jest.mock('../MessageBox/ReactionMentionInput/utils/cleanHtml', () => ({}));
jest.mock('../MessageWithUser/messageCopy', () => ({}));
jest.mock('./MessageContextMenuContext', () => ({ useMessageContextMenu: () => ({ posShowMenu: 'NONE' }) }));
jest.mock('./markUnread', () => ({}));
jest.mock('./DynamicContextMenu', () => ({
	__esModule: true,
	default: ({ items }: { items: ContextMenuItem[] }) => {
		mockItemIds = items.map(({ id }) => id);
		return null;
	}
}));

const menuItemIds = (activeMode: number, isTopic = false) => {
	render(
		<MessageContextMenu
			id="menu"
			messageId="message-1"
			activeMode={activeMode}
			isTopic={isTopic}
			openDeleteMessageModal={() => undefined}
			openPinMessageModal={() => undefined}
			openReportMessageModal={() => undefined}
		/>
	);
	return mockItemIds;
};

afterEach(cleanup);

describe('message context menu for a member who cannot send in the channel', () => {
	it.each([CHANNEL_MODE, THREAD_MODE])('offers reactions and topics in mode %s, but no reply and no thread', (activeMode) => {
		const itemIds = menuItemIds(activeMode);
		expect(itemIds).toEqual(expect.arrayContaining(['addReaction', 'topicDiscussion']));
		expect(itemIds).not.toContain('reply');
		expect(itemIds).not.toContain('createThread');
	});

	it('does not offer a topic in a direct message or inside a topic', () => {
		expect(menuItemIds(DM_MODE)).not.toContain('topicDiscussion');
		expect(menuItemIds(CHANNEL_MODE, true)).not.toContain('topicDiscussion');
	});
});
