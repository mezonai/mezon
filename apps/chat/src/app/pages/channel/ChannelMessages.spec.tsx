/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import type { ReactElement, Ref, RefObject } from 'react';
import ChannelMessages from './ChannelMessages';

const mockDispatch = jest.fn();
const mockScroll = jest.fn();
const mockViewport = { parent: ['101'], first: ['201'], second: ['301'] };
const mockManuallyUnreadChannels = new Set<string>();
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
	selectScrollPositionByChannelId: () => undefined,
	selectHasMoreBottomByChannelId: () => false,
	selectShowScrollDownButton: () => true,
	selectCurrentUserId: () => 'self',
	selectLatestMessageId: () => '999',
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

it('skips UpdateChannelLastMessage on unmount when the channel is manually unread', async () => {
	mockManuallyUnreadChannels.add('parent');
	const { unmount } = render(view());
	unmount();
	await Promise.resolve();

	const lastMessagePayloads = mockDispatch.mock.calls
		.map(([action]) => action)
		.filter((action) => action.type === 'lastMessage')
		.map((action) => action.payload);

	expect(lastMessagePayloads).toEqual([]);
});
