import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { IMessageWithUser } from '@mezon/utils';
import type { ReactElement } from 'react';
import { memo } from 'react';
import MessageReply from './MessageReply';

type TestRenderer = {
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let messageLineRenderCount = 0;
let latestMessageLineContent: unknown;
let latestAvatarProps: { src?: string; srcImgProxy?: string } | undefined;
const mockDispatch = jest.fn();
const mockSafeJSONParse = jest.fn((raw: string) => JSON.parse(raw));

jest.mock('@mezon/assets', () => ({ mezonAppIcon: 'app-icon.png' }), { virtual: true });

jest.mock(
	'@mezon/core',
	() => ({
		getShowName: (nick: string, display: string, user: string) => nick || display || user
	}),
	{ virtual: true }
);

const mockSelectMemberClanByUserId = jest.fn((..._args: unknown[]) => undefined as unknown);
const mockSelectMemberGroupByUserId = jest.fn((..._args: unknown[]) => undefined as unknown);

jest.mock(
	'@mezon/store',
	() => ({
		getStoreAsync: jest.fn(),
		messagesActions: { jumpToMessage: jest.fn() },
		selectCurrentChannelId: () => 'chan-1',
		selectMemberClanByUserId: (...args: unknown[]) => mockSelectMemberClanByUserId(...args),
		selectMemberGroupByUserId: (...args: unknown[]) => mockSelectMemberGroupByUserId(...args),
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		Icons: { ReplyCorner: () => null },
		MezonIcon: () => null,
		MzIcons20: { mzFileImage: 'fileImage', mzReply: 'reply' }
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		NX_CHAT_APP_ANNONYMOUS_USER_ID: 'anonymous',
		createImgproxyUrl: (url: string) => url,
		generateE2eId: (id: string) => id,
		getAvatarForPrioritize: (clanAvatar?: string, userAvatar?: string) => clanAvatar || userAvatar
	}),
	{ virtual: true }
);

jest.mock(
	'mezon-js',
	() => ({
		ChannelStreamMode: { STREAM_MODE_CHANNEL: 2, STREAM_MODE_THREAD: 3 },
		safeJSONParse: (raw: string) => mockSafeJSONParse(raw)
	}),
	{ virtual: true }
);

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));

jest.mock('../../AvatarImage/AvatarImage', () => ({
	AvatarImage: (props: { src?: string; srcImgProxy?: string }) => {
		latestAvatarProps = props;
		return null;
	}
}));

jest.mock('../../ProfileBadges', () => ({
	ProNameBadge: () => null,
	UserAvatarFrame: ({ children }: { children?: unknown }) => children ?? null
}));

jest.mock('../MessageLine', () => ({
	MessageLine: memo(({ content }: { content: unknown }) => {
		messageLineRenderCount += 1;
		latestMessageLineContent = content;
		return null;
	})
}));

describe('MessageReply memoized parsed reference content', () => {
	beforeEach(() => {
		messageLineRenderCount = 0;
		latestMessageLineContent = undefined;
		latestAvatarProps = undefined;
		mockSafeJSONParse.mockClear();
		mockSelectMemberClanByUserId.mockReset();
		mockSelectMemberGroupByUserId.mockReset();
	});

	it('parses reference content once and avoids re-rendering MessageLine when raw content is unchanged', () => {
		const baseReference = {
			message_ref_id: 'ref-1',
			message_sender_id: 'user-1',
			message_sender_username: 'alice',
			content: '{"t":"hello reply"}'
		};
		const message = {
			id: 'msg-1',
			channel_id: 'chan-1',
			clan_id: 'clan-1',
			references: [baseReference]
		} as unknown as IMessageWithUser;

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MessageReply message={message} mode={2} onClick={jest.fn()} />);
		});

		expect(mockSafeJSONParse).toHaveBeenCalledTimes(1);
		expect(messageLineRenderCount).toBe(1);
		expect(latestMessageLineContent).toEqual({ t: 'hello reply' });

		act(() => {
			renderer.update(<MessageReply message={message} mode={2} onClick={jest.fn()} />);
		});

		expect(mockSafeJSONParse).toHaveBeenCalledTimes(1);
		expect(messageLineRenderCount).toBe(1);

		const updatedMessage = {
			...message,
			references: [
				{
					...baseReference,
					content: '{"t":"updated reply"}'
				}
			]
		} as unknown as IMessageWithUser;

		act(() => {
			renderer.update(<MessageReply message={updatedMessage} mode={2} onClick={jest.fn()} />);
		});

		expect(mockSafeJSONParse).toHaveBeenCalledTimes(2);
		expect(messageLineRenderCount).toBe(2);
		expect(latestMessageLineContent).toEqual({ t: 'updated reply' });

		act(() => {
			renderer.unmount();
		});
	});

	it('prefers known clan member name and avatar over reference fields and falls back to reference when unknown', () => {
		const findName = (renderer: TestRenderer) =>
			(renderer as unknown as { root: { findByProps: (p: Record<string, string>) => { props: { children: string } } } }).root.findByProps({
				'data-e2e': 'replied_message.username'
			}).props.children;

		mockSelectMemberClanByUserId.mockReturnValue({
			clan_nick: 'Live Nick',
			clan_avatar: 'https://cdn/live-clan.png',
			user: { display_name: 'Live Display', username: 'alice', avatar_url: 'https://cdn/live-acc.png' }
		});
		const editedRefMessage = {
			id: 'msg-2',
			channel_id: 'chan-1',
			clan_id: 'clan-1',
			references: [
				{
					message_ref_id: 'ref-2',
					message_sender_id: 'user-2',
					message_sender_username: 'alice',
					message_sender_display_name: 'alice',
					message_sender_clan_nick: '',
					message_sender_avatar: '',
					content: '{"t":"after edit"}'
				}
			]
		} as unknown as IMessageWithUser;

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MessageReply message={editedRefMessage} mode={2} onClick={jest.fn()} />);
		});
		expect(mockSelectMemberClanByUserId).toHaveBeenCalledWith(expect.anything(), 'user-2');
		expect(findName(renderer)).toBe('Live Nick');
		expect(latestAvatarProps?.src).toBe('https://cdn/live-clan.png');

		mockSelectMemberClanByUserId.mockReturnValue({
			clan_nick: '',
			clan_avatar: '',
			user: { display_name: 'Live Display', username: 'alice', avatar_url: 'https://cdn/live-acc.png' }
		});
		const staleNickRefMessage = {
			...editedRefMessage,
			references: [
				{
					message_ref_id: 'ref-2',
					message_sender_id: 'user-2',
					message_sender_clan_nick: 'Stale Server Nick',
					message_sender_avatar: 'https://cdn/stale-ref.png',
					content: '{"t":"stale ref"}'
				}
			]
		} as unknown as IMessageWithUser;
		act(() => {
			renderer.update(<MessageReply message={staleNickRefMessage} mode={2} onClick={jest.fn()} />);
		});
		expect(findName(renderer)).toBe('Live Display');
		expect(latestAvatarProps?.src).toBe('https://cdn/live-acc.png');

		mockSelectMemberClanByUserId.mockReturnValue(undefined);
		act(() => {
			renderer.update(<MessageReply message={staleNickRefMessage} mode={2} onClick={jest.fn()} />);
		});
		expect(findName(renderer)).toBe('Stale Server Nick');
		expect(latestAvatarProps?.src).toBe('https://cdn/stale-ref.png');

		act(() => {
			renderer.unmount();
		});
	});
});
