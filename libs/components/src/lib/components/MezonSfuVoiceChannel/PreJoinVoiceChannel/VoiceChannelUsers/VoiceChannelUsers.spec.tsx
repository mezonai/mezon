/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render } from '@testing-library/react';
import { VoiceUserItem } from './VoiceChannelUsers';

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
		selectMemberClanByUserId: () => mockMember,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		createImgproxyUrl: (url: string) => url,
		getAvatarForPrioritize: (clanAvatar?: string, userAvatar?: string) => clanAvatar || userAvatar,
		getNameForPrioritize: (nick?: string, display?: string, username?: string) => nick || display || username,
		useSyncEffect: jest.fn(),
		useWindowSize: jest.fn()
	}),
	{ virtual: true }
);
jest.mock('../../../AvatarImage/AvatarImage', () => ({
	AvatarImage: (props: { src?: string; username?: string }) => {
		lastAvatarProps = props;
		return null;
	}
}));
jest.mock('../../../ProfileBadges', () => ({
	UserAvatarFrame: ({ children }: { children?: unknown }) => children ?? null
}));

describe('VoiceUserItem member priority', () => {
	beforeEach(() => {
		mockMember = undefined;
		lastAvatarProps = undefined;
	});

	afterEach(() => {
		cleanup();
	});

	it('prefers known member name and avatar over voice props and falls back when unknown', () => {
		mockMember = {
			clan_nick: 'Fresh Voice Nick',
			clan_avatar: 'https://cdn/fresh-voice.png',
			user: { display_name: 'Display', username: 'uname', avatar_url: 'https://cdn/acc.png' }
		};
		const { rerender } = render(<VoiceUserItem userId="u1" userName="Stale Voice" userAvatar="https://cdn/stale.png" />);
		expect(lastAvatarProps?.username).toBe('Fresh Voice Nick');
		expect(lastAvatarProps?.src).toBe('https://cdn/fresh-voice.png');

		mockMember = undefined;
		rerender(<VoiceUserItem userId="u2" userName="Server Voice" userAvatar="https://cdn/server.png" />);
		expect(lastAvatarProps?.username).toBe('Server Voice');
		expect(lastAvatarProps?.src).toBe('https://cdn/server.png');
	});
});
