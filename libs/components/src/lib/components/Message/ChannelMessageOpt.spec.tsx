/** @jest-environment jsdom */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { IMessageWithUser } from '@mezon/utils';
import { cleanup, render, screen } from '@testing-library/react';
import ChannelMessageOpt from './ChannelMessageOpt';

jest.mock(
	'@mezon/core',
	() => ({
		useAuth: () => ({ userId: 'me' }),
		useChatReaction: () => ({}),
		useDirect: () => ({}),
		useEmojiConverted: () => [],
		useGifs: () => ({}),
		usePermissionChecker: (permissions: string[]) => permissions.map(() => false),
		useQuickReactionEmoji: () => undefined,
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
			selectCurrentChannelId: () => 'read-only-channel',
			selectCurrentClanId: () => 'clan-1',
			selectIsMessageChannelIdMatched: (_state: unknown, id: string) => id === 'topic-1',
			useAppDispatch: () => () => undefined,
			useAppSelector: (selector: (state: unknown) => unknown) => selector({})
		};
		return new Proxy(known, { get: (target, key: string) => (key in target ? target[key] : () => undefined) });
	},
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: {}, MzIcons20: {} }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../utils/src/lib/contextmenu'),
		EMOJI_GIVE_COFFEE: {},
		EOverriddenPermission: { manageThread: 'manage-thread' },
		TypeMessage: { Chat: 0, CreateThread: 6, CreatePin: 7, MessageBuzz: 8, Topic: 9, AuditLog: 10, Welcome: 5, UpcomingEvent: 13, Poll: 18 },
		generateE2eId: (id: string) => id,
		isRealClanId: () => true
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({ ChannelStreamMode: {}, ChannelType: { CHANNEL_TYPE_APP: 8, CHANNEL_TYPE_STREAMING: 6 } }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('../ContextMenu/ReactionPart', () => ({ __esModule: true, default: () => null }));
jest.mock('../MessageWithUser/MessageReaction/MessageReaction', () => ({ QuickReaction: () => null }));

const renderBar = (isTopic: boolean) =>
	render(
		<ChannelMessageOpt
			message={
				{
					id: 'message-1',
					code: 0,
					channel_id: 'read-only-channel',
					topic_id: isTopic ? 'topic-1' : '0',
					sender_id: 'other',
					content: { t: 'hello' }
				} as unknown as IMessageWithUser
			}
			handleContextMenu={() => undefined}
			isCombine={false}
			mode={2}
			isDifferentDay={false}
			hasPermission={true}
			isTopic={isTopic}
		/>
	);

afterEach(cleanup);

describe('message hover bar for a member who cannot send in the channel', () => {
	it('offers reactions and topics, but no thread without Manage Thread', () => {
		renderBar(false);
		expect(screen.queryByTitle('reactions')).not.toBeNull();
		expect(screen.queryByTitle('topic')).not.toBeNull();
		expect(screen.queryByTitle('createThread')).toBeNull();
	});

	it('does not offer a topic on a message that is already inside a topic', () => {
		renderBar(true);
		expect(screen.queryByTitle('reactions')).not.toBeNull();
		expect(screen.queryByTitle('topic')).toBeNull();
	});
});
