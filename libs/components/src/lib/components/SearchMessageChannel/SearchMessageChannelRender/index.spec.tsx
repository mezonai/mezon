/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createContext, type ReactNode } from 'react';
import SearchMessageChannelRender from './index';

const mockDispatch = jest.fn();
const mockNavigate = jest.fn();
const mockSetIsSearchMessage = jest.fn((payload: unknown) => ({ type: 'searchMessages/setIsSearchMessage', payload }));
const mockJumpToMessage = jest.fn((payload: unknown) => ({ type: 'messages/jumpToMessage', payload }));
const mockUseEnsureClanMember = jest.fn();
const mockMessageWithUser = jest.fn();

jest.mock(
	'@mezon/core',
	() => ({
		useEnsureClanMember: (...args: unknown[]) => mockUseEnsureClanMember(...args)
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		getStore: () => ({ getState: () => ({}) }),
		messagesActions: { jumpToMessage: (payload: unknown) => mockJumpToMessage(payload) },
		searchMessagesActions: {
			setCurrentPage: jest.fn((payload: unknown) => ({ type: 'searchMessages/setCurrentPage', payload })),
			setIsSearchMessage: (payload: unknown) => mockSetIsSearchMessage(payload),
			fetchMissingAttachments: jest.fn((payload: unknown) => ({ type: 'searchMessages/fetchMissingAttachments', payload }))
		},
		selectAllAccount: () => ({ user: { id: 'u-1' } }),
		selectAllChannels: () => [
			{ id: 'ch-1', channel_id: 'ch-1', channel_label: 'general' },
			{ id: 'ch-2', channel_id: 'ch-2', channel_label: 'random' }
		],
		selectChannelById: () => ({ id: 'ch-1', clan_id: 'clan-1', type: 1 }),
		selectMemberByIdAndClanId: () => null,
		selectMemberClanByUserId: () => ({ id: 'u-1' }),
		selectMessageByMessageId: () => undefined,
		selectSearchedContentByChannelId: () => 'hello',
		selectTheme: () => 'purple_haze',
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ Pagination: () => null }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		SIZE_PAGE_SEARCH: 25,
		TypeMessage: { Poll: 1 },
		getMessageCreateTimeSeconds: () => 0,
		getPresignExpiryDelayMs: () => null,
		getPresignMarkersMaxAgeSec: () => 0,
		isRealClanId: () => true,
		withoutExpiredPresignFinish: (content: unknown) => content
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({
	ChannelStreamMode: { STREAM_MODE_CHANNEL: 2, STREAM_MODE_DM: 4, STREAM_MODE_GROUP: 5, STREAM_MODE_THREAD: 6 },
	ChannelType: { CHANNEL_TYPE_GROUP: 3, CHANNEL_TYPE_THREAD: 2 }
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }));
jest.mock('../../ContextMenu', () => ({ MessageContextMenuProvider: ({ children }: { children: ReactNode }) => <>{children}</> }));
jest.mock('../../MarkdownFormatText/PlainText', () => ({ SearchHighlightContext: createContext<string[]>([]) }));
jest.mock('../../MessageWithUser', () => ({
	__esModule: true,
	default: (props: unknown) => {
		mockMessageWithUser(props);
		return <div data-testid="search-msg" />;
	}
}));
jest.mock('./EmptySearch', () => ({ __esModule: true, default: () => null }));

const makeMessage = (channelId: string) =>
	({
		id: 'msg-1',
		message_id: 'msg-1',
		clan_id: 'clan-1',
		channel_id: channelId,
		sender_id: 'u-1',
		username: 'alice',
		content: { t: 'hello world' }
	}) as never;

describe('SearchMessageChannelRender jump behavior', () => {
	beforeEach(() => {
		mockDispatch.mockClear();
		mockNavigate.mockClear();
		mockSetIsSearchMessage.mockClear();
		mockJumpToMessage.mockClear();
		mockUseEnsureClanMember.mockReset();
		mockUseEnsureClanMember.mockReturnValue(null);
		mockMessageWithUser.mockClear();
		document.documentElement.removeAttribute('data-mz-material');
		Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
	});

	afterEach(() => {
		cleanup();
		document.documentElement.removeAttribute('data-mz-material');
	});

	it('closes search before jumping at 1024px in liquid-glass mode', () => {
		document.documentElement.setAttribute('data-mz-material', 'liquid-glass');
		Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1024 });

		render(<SearchMessageChannelRender searchMessages={[makeMessage('ch-2')]} currentPage={1} totalResult={1} channelId="ch-1" />);
		fireEvent.click(screen.getByText('jump'));

		expect(mockDispatch.mock.calls.map(([action]) => action)).toEqual([
			{ type: 'searchMessages/setIsSearchMessage', payload: { channelId: 'ch-1', isSearchMessage: false } },
			{ type: 'searchMessages/setIsSearchMessage', payload: { channelId: 'ch-2', isSearchMessage: false } },
			{
				type: 'messages/jumpToMessage',
				payload: { clanId: 'clan-1', messageId: 'msg-1', channelId: 'ch-2', navigate: mockNavigate }
			}
		]);
	});

	it('keeps search open when jumping in liquid-glass at 1440px or in standard mode', () => {
		document.documentElement.setAttribute('data-mz-material', 'liquid-glass');
		Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });

		const view = render(<SearchMessageChannelRender searchMessages={[makeMessage('ch-1')]} currentPage={1} totalResult={1} channelId="ch-1" />);
		fireEvent.click(screen.getByText('jump'));

		expect(mockSetIsSearchMessage).not.toHaveBeenCalled();
		expect(mockJumpToMessage).toHaveBeenCalledTimes(1);

		mockDispatch.mockClear();
		mockJumpToMessage.mockClear();
		document.documentElement.removeAttribute('data-mz-material');
		Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1024 });
		view.rerender(<SearchMessageChannelRender searchMessages={[makeMessage('ch-1')]} currentPage={1} totalResult={1} channelId="ch-1" />);
		fireEvent.click(screen.getByText('jump'));

		expect(mockSetIsSearchMessage).not.toHaveBeenCalled();
		expect(mockJumpToMessage).toHaveBeenCalledTimes(1);
	});

	it('dispatches jumpToMessage without navigate when isDm is true', () => {
		render(
			<SearchMessageChannelRender
				searchMessages={[{ ...(makeMessage('dm-1') as object), clan_id: '0' } as never]}
				currentPage={1}
				totalResult={1}
				channelId="dm-1"
				isDm
			/>
		);
		fireEvent.click(screen.getByText('jump'));

		expect(mockJumpToMessage).toHaveBeenCalledWith({
			clanId: '0',
			messageId: 'msg-1',
			channelId: 'dm-1'
		});
	});

	it('looks up missing clan sender profile for search results and skips lookup in DMs', () => {
		mockUseEnsureClanMember.mockImplementation((_clanId: unknown, _userId: unknown, enabled: unknown) =>
			enabled ? { clan_nick: 'Biet Danh 3601', clan_avatar: 'https://cdn.example/clan.png' } : null
		);

		const msg = { ...(makeMessage('ch-1') as object), sender_id: 'u-3601' } as never;
		render(<SearchMessageChannelRender searchMessages={[msg]} currentPage={1} totalResult={1} channelId="ch-1" />);

		expect(mockUseEnsureClanMember).toHaveBeenCalledWith('clan-1', 'u-3601', true);
		expect((mockMessageWithUser.mock.calls[0]?.[0] as { message?: { clan_nick?: string; clan_avatar?: string } })?.message).toMatchObject({
			clan_nick: 'Biet Danh 3601',
			clan_avatar: 'https://cdn.example/clan.png'
		});

		cleanup();
		mockUseEnsureClanMember.mockClear();
		mockMessageWithUser.mockClear();

		render(
			<SearchMessageChannelRender
				searchMessages={[{ ...(makeMessage('dm-1') as object), clan_id: '0', sender_id: 'u-3601' } as never]}
				currentPage={1}
				totalResult={1}
				channelId="dm-1"
				isDm
			/>
		);

		expect(mockUseEnsureClanMember).toHaveBeenCalledWith('0', 'u-3601', false);
		expect(
			(mockMessageWithUser.mock.calls[0]?.[0] as { message?: { clan_nick?: string; clan_avatar?: string } })?.message?.clan_nick
		).toBeUndefined();
	});
});
