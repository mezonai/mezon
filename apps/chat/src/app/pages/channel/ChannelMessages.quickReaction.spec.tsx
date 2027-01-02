/** @jest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import type { ReactNode } from 'react';
import ChannelMessages from './ChannelMessages';

let mockBanned = false;
const mockMessages = { '101': { id: '101', code: 0, sender_id: 'other', create_time_seconds: 1 } };
const mockMessageIds = ['101'];

jest.mock('@mezon/chat-scroll', () => ({}));
jest.mock('@mezon/core', () => ({
	useMessageObservers: () => ({}),
	usePermissionChecker: (permissions: string[]) => permissions.map(() => false),
	useQuickReactionEmoji: () => ({ id: 'heart' })
}));
jest.mock('@mezon/components', () => ({
	MessageContextMenuProvider: ({ children }: { children: ReactNode }) => children,
	useMessageContextMenu: () => ({})
}));
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons20: {} }));
jest.mock('@mezon/utils', () => {
	const known: Record<string, unknown> = {
		...jest.requireActual('../../../../../../libs/utils/src/lib/hooks/useSyncEffect'),
		EOverriddenPermission: { sendMessage: 'send-message' },
		LoadMoreDirection: {},
		TypeMessage: {},
		debounce: () => jest.fn(),
		useContainerHeight: () => [() => 0, { current: 0 }],
		useLastCallback: jest.requireActual('../../../../../../libs/utils/src/lib/hooks/useLastCallback').default,
		useScrollHooks: () => ({}),
		useStateRef: (value: unknown) => ({ current: value })
	};
	return new Proxy(known, { get: (target, key: string) => (key in target ? target[key] : () => undefined) });
});
jest.mock('@mezon/store', () => {
	const mockActions = new Proxy({}, { get: () => () => undefined });
	const known: Record<string, unknown> = {
		channelsActions: mockActions,
		messagesActions: mockActions,
		getStore: () => ({ getState: () => ({}) }),
		selectAllAccount: () => ({ user: { id: 'me' } }),
		selectBanMeInChannel: () => mockBanned,
		selectIsQuickReactionEnabled: () => true,
		selectMessageEntitiesByChannelId: () => mockMessages,
		selectMessageViewportIdsByChannelId: () => mockMessageIds,
		useAppDispatch: () => () => undefined,
		useAppSelector: (select: (state: unknown) => unknown) => select({ messages: { isJumpingToPresent: {} } })
	};
	return new Proxy(known, { get: (target, key: string) => (key in target ? target[key] : () => undefined) });
});
jest.mock('react-redux', () => ({ useSelector: (select: (state: unknown) => unknown) => select({}) }));
jest.mock('./ChannelMessage', () => ({
	MemorizedChannelMessage: ({ isQuickReactionTarget }: { isQuickReactionTarget: boolean }) => <p>{isQuickReactionTarget ? 'quick' : 'plain'}</p>
}));
jest.mock('./NotiTopicButton', () => ({ NotiTopicButton: () => null }));

it.each([
	['a member of a read-only channel', false, false, 'quick'],
	['a banned member', true, false, 'plain'],
	['a blocked direct message', false, true, 'plain']
])('quick reaction under the newest message: %s', (_name, isBanned, isBlocked, expected) => {
	mockBanned = isBanned;
	render(
		<ChannelMessages
			clanId="clan"
			channelId="channel"
			type={isBlocked ? ChannelType.CHANNEL_TYPE_DM : ChannelType.CHANNEL_TYPE_CHANNEL}
			mode={isBlocked ? ChannelStreamMode.STREAM_MODE_DM : ChannelStreamMode.STREAM_MODE_CHANNEL}
			isDM={isBlocked}
			isBlocked={isBlocked}
		/>
	);
	expect(screen.getByText(expected)).toBeTruthy();
});
