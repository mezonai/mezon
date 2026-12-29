/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render, screen } from '@testing-library/react';
import UserListItem from './UserListItemVoiceChannel';

let mockMember:
	| {
			clan_nick?: string;
			clan_avatar?: string;
			user?: { display_name?: string; username?: string; avatar_url?: string };
	  }
	| undefined;
let lastAvatarProps: { src?: string; username?: string } | undefined;

jest.mock(
	'@mezon/store',
	() => ({
		EInvoice: { SHARING_SCREEN: 1 },
		selectMemberClanByUserId: () => mockMember,
		selectStatusInVoice: () => undefined,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: () => null,
		MzIcons16: { mzScreenShare: 'screen' },
		MzIcons20: { mzUserCircle: 'user' },
		NameComponent: ({ name }: { name?: string }) => <span>{name}</span>
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		createImgproxyUrl: (url: string) => url,
		generateE2eId: (id: string) => id,
		getAvatarForPrioritize: (clanAvatar?: string, userAvatar?: string) => clanAvatar || userAvatar,
		getNameForPrioritize: (nick?: string, display?: string, username?: string) => nick || display || username
	}),
	{ virtual: true }
);
jest.mock('../../components', () => ({
	AvatarImage: (props: { src?: string; username?: string }) => {
		lastAvatarProps = props;
		return null;
	}
}));
jest.mock('../ProfileBadges', () => ({
	ProNameBadge: () => null,
	UserAvatarFrame: ({ children }: { children?: unknown }) => children ?? null
}));

describe('UserListItemVoiceChannel member priority', () => {
	beforeEach(() => {
		mockMember = undefined;
		lastAvatarProps = undefined;
	});

	afterEach(() => {
		cleanup();
	});

	it('prefers known member nickname, display name, and avatar over voice props and falls back when unknown', () => {
		mockMember = {
			clan_nick: 'Fresh Nick',
			clan_avatar: 'https://cdn/fresh.png',
			user: { display_name: 'Display Name', username: 'uname', avatar_url: 'https://cdn/acc.png' }
		};
		const { rerender } = render(<UserListItem id="u1" user_name="Stale Server Name" user_avatar="https://cdn/stale.png" />);
		expect(screen.getByText('Fresh Nick')).toBeTruthy();
		expect(lastAvatarProps?.src).toBe('https://cdn/fresh.png');

		mockMember = {
			clan_nick: '',
			clan_avatar: '',
			user: { display_name: 'Display Name', username: 'uname', avatar_url: 'https://cdn/acc.png' }
		};
		rerender(<UserListItem id="u1" user_name="Stale Server Name" user_avatar="https://cdn/stale.png" showScreenShareIcon={false} />);
		expect(screen.getByText('Display Name')).toBeTruthy();
		expect(lastAvatarProps?.src).toBe('https://cdn/acc.png');

		mockMember = undefined;
		rerender(<UserListItem id="u2" user_name="Server Only" user_avatar="https://cdn/server.png" />);
		expect(screen.getByText('Server Only')).toBeTruthy();
		expect(lastAvatarProps?.src).toBe('https://cdn/server.png');
	});
});
