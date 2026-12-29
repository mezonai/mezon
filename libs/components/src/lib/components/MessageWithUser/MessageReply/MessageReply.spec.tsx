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
const mockDispatch = jest.fn();
const mockSafeJSONParse = jest.fn((raw: string) => JSON.parse(raw));

jest.mock('@mezon/assets', () => ({ mezonAppIcon: 'app-icon.png' }), { virtual: true });

jest.mock(
	'@mezon/core',
	() => ({
		getShowName: (_nick: string, display: string, user: string) => display || user
	}),
	{ virtual: true }
);

const mockSelectMemberClanByUserId = jest.fn((..._args: unknown[]) => undefined);
const mockSelectMemberGroupByUserId = jest.fn((..._args: unknown[]) => undefined);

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
	AvatarImage: () => null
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
		mockSafeJSONParse.mockClear();
		mockSelectMemberClanByUserId.mockClear();
		mockSelectMemberGroupByUserId.mockClear();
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

	it('skips clan/group store selection when server reference sender name is provided', () => {
		const message = {
			id: 'msg-2',
			channel_id: 'chan-1',
			clan_id: 'clan-1',
			references: [
				{
					message_ref_id: 'ref-2',
					message_sender_id: 'user-2',
					message_sender_clan_nick: 'Server Nick',
					message_sender_avatar: 'https://cdn/server-ref.png',
					content: '{"t":"from server"}'
				}
			]
		} as unknown as IMessageWithUser;

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MessageReply message={message} mode={2} onClick={jest.fn()} />);
		});

		expect(mockSelectMemberClanByUserId).not.toHaveBeenCalled();
		expect(mockSelectMemberGroupByUserId).not.toHaveBeenCalled();

		act(() => {
			renderer.unmount();
		});
	});
});
