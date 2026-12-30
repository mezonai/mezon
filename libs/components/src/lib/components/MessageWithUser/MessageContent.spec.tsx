/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { IMessageWithUser } from '@mezon/utils';
import { cleanup, render } from '@testing-library/react';
import { TopicViewButton } from './MessageContent';

let mockStoreMember:
	| {
			id?: string;
			clan_nick?: string;
			clan_avatar?: string;
			user?: { id?: string; display_name?: string; username?: string; avatar_url?: string };
	  }
	| undefined;
let mockEnsuredMember: typeof mockStoreMember | null = null;
let mockClanOverPageSize = true;
const mockUseEnsureClanMember = jest.fn((..._args: unknown[]) => mockEnsuredMember);
let lastAvatarProps: { src?: string; username?: string } | undefined;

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
		badgeService: { getTopicBadge: () => 0, on: jest.fn(), off: jest.fn() },
		EventName: { INCREASE_BADGE_TOPIC: 'INCREASE_BADGE_TOPIC' },
		selectClanOverPageSize: () => mockClanOverPageSize,
		selectIsShowCreateThread: () => false,
		selectIsShowCreateTopic: () => false,
		selectMemberClanByUserId: () => mockStoreMember,
		selectTopicMetaById: () => ({ rpl: 2 }),
		threadsActions: { setIsShowCreateThread: jest.fn() },
		topicsActions: { setIsShowCreateTopic: jest.fn(), setCurrentTopicId: jest.fn(), setInitTopicMessageId: jest.fn() },
		useAppDispatch: () => jest.fn(),
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons20: { mzChevronRight: 'chevron' } }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		addMention: (c: unknown) => c,
		convertTimeMessage: () => '',
		createImgproxyUrl: (url: string) => url,
		EBacktickType: { LINK: 'lk' },
		EMimeTypes: { sticker: 'sticker' },
		ETypeLinkMedia: { IMAGE_PREFIX: 'image/' },
		generateE2eId: (id: string) => id,
		isValidEmojiData: () => false,
		patchLinkTokens: (c: unknown) => c,
		TypeMessage: { Poll: 9 }
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({ safeJSONParse: (v: string) => JSON.parse(v) }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }) }));
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('../AvatarImage/AvatarImage', () => ({
	AvatarImage: (props: { src?: string; username?: string }) => {
		lastAvatarProps = props;
		return null;
	}
}));
jest.mock('../ProfileBadges', () => ({ UserAvatarFrame: ({ children }: { children?: unknown }) => children ?? null }));
jest.mock('./MessageLine', () => ({ MessageLine: () => null }));

describe('TopicViewButton creator resolution', () => {
	beforeEach(() => {
		mockStoreMember = undefined;
		mockEnsuredMember = null;
		mockClanOverPageSize = true;
		mockUseEnsureClanMember.mockClear();
		lastAvatarProps = undefined;
	});

	afterEach(() => {
		cleanup();
	});

	it('prefers known member over message fields, uses message fields for unknown sender, and looks up unknown other creators', () => {
		const sameSenderMsg = {
			id: 'm1',
			clan_id: 'clan-1',
			channel_id: 'ch-1',
			sender_id: 'u1',
			clan_nick: 'Stale Msg Nick',
			clan_avatar: 'https://cdn/stale-msg.png',
			content: { tp: 't1', cid: 'u1' }
		} as unknown as IMessageWithUser;

		mockStoreMember = {
			id: 'u1',
			clan_nick: 'Live Store Nick',
			clan_avatar: 'https://cdn/live-store.png',
			user: { id: 'u1', display_name: 'Display', username: 'u1', avatar_url: 'https://cdn/acc.png' }
		};
		const { rerender } = render(<TopicViewButton message={sameSenderMsg} />);
		expect(lastAvatarProps?.src).toBe('https://cdn/live-store.png');
		expect(lastAvatarProps?.username).toBe('Live Store Nick');
		expect(mockUseEnsureClanMember).toHaveBeenLastCalledWith('clan-1', 'u1', false);

		mockStoreMember = undefined;
		rerender(<TopicViewButton message={sameSenderMsg} />);
		expect(lastAvatarProps?.src).toBe('https://cdn/stale-msg.png');
		expect(lastAvatarProps?.username).toBe('Stale Msg Nick');
		expect(mockUseEnsureClanMember).toHaveBeenLastCalledWith('clan-1', 'u1', false);

		const otherCreatorMsg = {
			id: 'm2',
			clan_id: 'clan-1',
			channel_id: 'ch-1',
			sender_id: 'u1',
			clan_nick: 'Sender Nick',
			clan_avatar: 'https://cdn/sender.png',
			content: { tp: 't2', cid: 'u2' }
		} as unknown as IMessageWithUser;
		mockEnsuredMember = {
			id: 'u2',
			clan_nick: 'Other Creator',
			clan_avatar: 'https://cdn/other-creator.png',
			user: { id: 'u2', display_name: 'Other', username: 'u2' }
		};
		rerender(<TopicViewButton message={otherCreatorMsg} />);
		expect(mockUseEnsureClanMember).toHaveBeenLastCalledWith('clan-1', 'u2', true);
		expect(lastAvatarProps?.src).toBe('https://cdn/other-creator.png');
		expect(lastAvatarProps?.username).toBe('Other Creator');

		mockClanOverPageSize = false;
		mockEnsuredMember = null;
		rerender(<TopicViewButton message={otherCreatorMsg} />);
		expect(mockUseEnsureClanMember).toHaveBeenLastCalledWith('clan-1', 'u2', false);
	});
});
