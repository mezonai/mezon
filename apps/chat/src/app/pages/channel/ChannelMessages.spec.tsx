/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import type { ReactElement, Ref, RefObject } from 'react';
import ChannelMessages, { getQuickReactionCandidateId, isOwnMessage, resolveShouldShowUnreadBreak } from './ChannelMessages';

const mockDispatch = jest.fn();
const mockScroll = jest.fn();
const mockViewport = { parent: ['101'], first: ['201'], second: ['301'] };
const mockManuallyUnreadChannels = new Set<string>();
const mockManualUnreadMarkers = new Map<string, string>();
let mockScrollUpdateRef: RefObject<boolean>;
let mockWrapPaddingBottom = '0px';

jest.mock('@mezon/chat-scroll', () => ({}));
jest.mock('@mezon/core', () => ({}));
jest.mock('@mezon/components', () => ({
	MessageContextMenuProvider: ({
		children
	}: {
		children: ReactElement<{ chatRef: Ref<HTMLDivElement>; isScrollTopJustUpdatedRef: RefObject<boolean> }>;
	}) => {
		mockScrollUpdateRef = children.props.isScrollTopJustUpdatedRef;
		return (
			<div ref={children.props.chatRef}>
				<div className="messages-wrap" style={{ paddingBottom: mockWrapPaddingBottom }}>
					<div className="message-list-item" />
				</div>
			</div>
		);
	}
}));
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons20: {} }));
jest.mock('@mezon/utils', () => ({
	...jest.requireActual('../../../../../../libs/utils/src/lib/hooks/useSyncEffect'),
	useLastCallback: jest.requireActual('../../../../../../libs/utils/src/lib/hooks/useLastCallback').default,
	TypeMessage: {
		Chat: 0,
		Indicator: 4,
		Welcome: 5,
		CreateThread: 6,
		CreatePin: 7,
		AuditLog: 10,
		SendToken: 11,
		Ephemeral: 12,
		UpcomingEvent: 13,
		Poll: 18,
		DeleteThread: 19
	},
	debounce: jest.fn(),
	animateScroll: (...args: unknown[]) => mockScroll(...args)
}));
jest.mock('@mezon/store', () => ({
	getStore: () => ({ getState: () => ({}) }),
	useAppDispatch: () => mockDispatch,
	useAppSelector: (select: (state: unknown) => unknown) => select({}),
	selectMessageViewportIdsByChannelId: (_state: unknown, channelId: keyof typeof mockViewport) => mockViewport[channelId],
	selectChannelMessageCache: () => undefined,
	selectDataReferences: () => undefined,
	selectLastSentMessageStateByChannelId: () => undefined,
	selectUnreadMessageIdByChannelId: () => undefined,
	selectIsChannelManuallyUnread: (_state: unknown, channelId: string) => mockManuallyUnreadChannels.has(channelId),
	selectManualUnreadMessageId: (_state: unknown, channelId: string) => mockManualUnreadMarkers.get(channelId),
	selectScrollPositionByChannelId: () => undefined,
	selectHasMoreBottomByChannelId: () => false,
	selectShowScrollDownButton: () => true,
	selectCurrentUserId: () => 'self',
	selectLatestMessageId: () => '999',
	channelMetaActions: {
		clearManualUnreadMarker: (payload: unknown) => ({ type: 'clearManualUnreadMarker', payload })
	},
	channelsActions: { setScrollPosition: (payload: unknown) => ({ type: 'scrollPosition', payload }) },
	messagesActions: {
		UpdateChannelLastMessage: (payload: unknown) => ({ type: 'lastMessage', payload }),
		jumToPresent: (payload: unknown) => ({ type: 'jump', payload })
	}
}));
jest.mock('react-redux', () => ({ useSelector: () => undefined }));
jest.mock('./ChannelMessage', () => ({}));
jest.mock('./NotiTopicButton', () => ({ NotiTopicButton: () => null }));

const view = (topicId?: string) => (
	<ChannelMessages
		clanId="clan"
		channelId="parent"
		type={ChannelType.CHANNEL_TYPE_CHANNEL}
		mode={ChannelStreamMode.STREAM_MODE_CHANNEL}
		topicId={topicId}
		isTopicBox={!!topicId}
	/>
);

beforeEach(() => {
	jest.clearAllMocks();
	mockManuallyUnreadChannels.clear();
	mockManualUnreadMarkers.clear();
	mockWrapPaddingBottom = '0px';
});
afterEach(() => {
	jest.useRealTimers();
});

it('saves the outgoing topic on a same-channel switch and keeps the parent viewport separate', async () => {
	const { rerender, unmount } = render(view('first'));
	rerender(view('second'));
	await Promise.resolve();
	rerender(view());
	await Promise.resolve();
	unmount();
	await Promise.resolve();

	const expected = Object.entries({ first: '201', second: '301', parent: '101' }).map(([channelId, messageId]) => ({ channelId, messageId }));
	for (const type of ['lastMessage', 'scrollPosition']) {
		expect(
			mockDispatch.mock.calls
				.map(([action]) => action)
				.filter((action) => action.type === type)
				.map((action) => action.payload)
		).toEqual(expected);
	}
});

it.each([true, false])('runs the pending scroll update only while mounted (unmount before timeout: %s)', (unmountEarly) => {
	jest.useFakeTimers();
	const { unmount } = render(view('first'));
	fireEvent.click(screen.getByRole('button'));
	act(() => {
		jest.advanceTimersByTime(20);
	});
	expect(mockScroll).toHaveBeenCalledTimes(1);
	if (unmountEarly) unmount();
	act(() => {
		jest.advanceTimersByTime(200);
	});

	const delayedScroll = { type: 'scrollPosition', payload: { channelId: 'first', messageId: '999' } };
	if (unmountEarly) expect(mockDispatch).not.toHaveBeenCalledWith(delayedScroll);
	else expect(mockDispatch).toHaveBeenCalledWith(delayedScroll);
});

it('does not queue another timeout when the scroll frame runs after unmount', () => {
	jest.useFakeTimers();
	const { unmount } = render(view('first'));
	fireEvent.click(screen.getByRole('button'));
	unmount();
	act(() => {
		jest.runAllTimers();
	});
	expect(mockScroll).not.toHaveBeenCalled();
});

it('resumes tracking scroll in the new topic when the outgoing scroll timeout is cancelled', () => {
	jest.useFakeTimers();
	const { rerender } = render(view('first'));
	fireEvent.click(screen.getByRole('button'));
	act(() => {
		jest.advanceTimersByTime(20);
	});
	expect(mockScrollUpdateRef.current).toBe(true);
	rerender(view('second'));
	expect(mockScrollUpdateRef.current).toBe(false);
});

it.each([
	['0px', 20],
	['28px', 48]
])('adds messages-wrap paddingBottom (%s) to animateScroll margin (%s)', (padBottom, expectedMargin) => {
	jest.useFakeTimers();
	mockWrapPaddingBottom = padBottom;
	render(view('first'));
	fireEvent.click(screen.getByRole('button'));
	act(() => {
		jest.advanceTimersByTime(20);
	});
	expect(mockScroll).toHaveBeenCalledWith(expect.objectContaining({ margin: expectedMargin }));
});

it('tells an own anonymous message from the anonymous message of someone else', () => {
	const row = { sender_id: 'anonymous', isAnonymous: true, content: { t: 'hi' } };
	const pending = { ...row, isMe: true, isSending: true };
	const picture = { attachments: [{ url: 'a.png' }] };
	const isOwn = (message: object, next?: object) => isOwnMessage({ message, next } as never, ['message', 'next'], 0, 'self');

	expect(isOwn({ sender_id: 'self' })).toBe(true);
	expect(isOwn({ ...row, isMe: true })).toBe(true);
	expect(isOwn(row, pending)).toBe(true);

	expect(isOwn(row)).toBe(false);
	expect(isOwn({ ...row, isAnonymous: false }, pending)).toBe(false);
	expect(isOwn(row, { ...pending, isSending: false })).toBe(false);
	expect(isOwn(row, { ...pending, isAnonymous: false })).toBe(false);
	expect(isOwn(row, { ...pending, content: { t: 'bye' } })).toBe(false);
	expect(isOwn(row, { ...pending, ...picture })).toBe(false);
	expect(isOwn({ ...row, ...picture }, { ...pending, ...picture })).toBe(true);
});

it('skips UpdateChannelLastMessage on channel switch while leaving non-manually-unread channels intact', async () => {
	mockManuallyUnreadChannels.add('first');
	const { rerender, unmount } = render(view('first'));
	rerender(view('second'));
	await Promise.resolve();
	unmount();
	await Promise.resolve();

	const lastMessagePayloads = mockDispatch.mock.calls
		.map(([action]) => action)
		.filter((action) => action.type === 'lastMessage')
		.map((action) => action.payload);

	expect(lastMessagePayloads).toEqual([{ channelId: 'second', messageId: '301' }]);
});

it('skips UpdateChannelLastMessage and clearManualUnreadMarker on unmount when the channel is manually unread', async () => {
	mockManuallyUnreadChannels.add('parent');
	mockManualUnreadMarkers.set('parent', '101');
	const { unmount } = render(view());
	unmount();
	await Promise.resolve();

	const dispatchedTypes = mockDispatch.mock.calls.map(([action]) => action.type);
	expect(dispatchedTypes).not.toContain('lastMessage');
	expect(dispatchedTypes).not.toContain('clearManualUnreadMarker');
});

it('dispatches UpdateChannelLastMessage and clearManualUnreadMarker on unmount after returning to a marked-unread channel', async () => {
	mockManualUnreadMarkers.set('parent', '101');
	const { unmount } = render(view());
	unmount();
	await Promise.resolve();

	const dispatched = mockDispatch.mock.calls.map(([action]) => action);
	expect(dispatched).toContainEqual({ type: 'lastMessage', payload: { channelId: 'parent', messageId: '101' } });
	expect(dispatched).toContainEqual({ type: 'clearManualUnreadMarker', payload: { channelId: 'parent' } });
});

it.each([
	['a message from another person', { sender_id: 'other' }, true],
	['an own message', { sender_id: 'self' }, false],
	['an own anonymous message', { sender_id: 'anonymous', isMe: true }, false],
	['a message that is being sent', { sender_id: 'other', isSending: true }, false],
	['a failed message', { sender_id: 'other', isError: true }, false],
	['a poll', { sender_id: 'other', code: 18 }, false],
	['a token or coffee message', { sender_id: 'other', code: 11 }, false],
	['a message only the user can see', { sender_id: 'other', code: 12 }, false],
	['a system message', { sender_id: 'other', code: 7 }, false],
	['a call log', { sender_id: 'other', content: { callLog: { callLogType: 1 } } }, false]
])('offers the quick reaction under the newest message only when allowed: %s', (_name, newest, isOffered) => {
	const entities = { first: { id: 'first', code: 0, sender_id: 'other' }, last: { id: 'last', code: 0, ...newest } };
	expect(getQuickReactionCandidateId(entities as never, ['first', 'last'], 'self')).toBe(isOffered ? 'last' : undefined);
	expect(getQuickReactionCandidateId(entities as never, ['first', 'last'])).toBeUndefined();
	expect(getQuickReactionCandidateId(entities as never, [], 'self')).toBeUndefined();
});

it('shows NEW divider for the first message and own messages when manualUnreadMessageId matches, and hides it once cleared', () => {
	expect(
		resolveShouldShowUnreadBreak({
			manualUnreadMessageId: 'msg-1',
			messageId: 'msg-1',
			previousMessageId: undefined,
			baseUnreadMessageId: '',
			lastMessageId: 'msg-2',
			senderId: 'other',
			currentUserId: 'self'
		})
	).toBe(true);

	expect(
		resolveShouldShowUnreadBreak({
			manualUnreadMessageId: 'msg-own',
			messageId: 'msg-own',
			previousMessageId: 'msg-1',
			baseUnreadMessageId: 'msg-1',
			lastMessageId: 'msg-own',
			senderId: 'self',
			currentUserId: 'self'
		})
	).toBe(true);

	expect(
		resolveShouldShowUnreadBreak({
			manualUnreadMessageId: undefined,
			messageId: 'msg-own',
			previousMessageId: 'msg-1',
			baseUnreadMessageId: 'msg-1',
			lastMessageId: 'msg-own',
			senderId: 'self',
			currentUserId: 'self'
		})
	).toBe(false);
});
