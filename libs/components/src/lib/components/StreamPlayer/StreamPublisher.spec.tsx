/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render } from '@testing-library/react';
import { useStreamPublisher } from './StreamPublisher';

let mockPublisher: { user_id: string; user_name?: string; user_avatar?: string } | undefined;
let mockMember:
	| {
			clan_nick?: string;
			clan_avatar?: string;
			user?: { display_name?: string; username?: string; avatar_url?: string };
	  }
	| undefined;
let lastResult: ReturnType<typeof useStreamPublisher> = null;

jest.mock(
	'@mezon/store',
	() => ({
		selectMemberClanByUserId: () => mockMember,
		selectStreamMembersByChannelId: () => (mockPublisher ? [mockPublisher] : []),
		selectStreamViewerCount: () => 0,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: { mzEye: 'eye' } }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		createImgproxyUrl: (url: string) => url,
		getAvatarForPrioritize: (clanAvatar?: string, userAvatar?: string) => clanAvatar || userAvatar,
		getNameForPrioritize: (nick?: string, display?: string, username?: string) => nick || display || username
	}),
	{ virtual: true }
);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
jest.mock('../AvatarImage/AvatarImage', () => ({ AvatarImage: () => null }));
jest.mock('../MezonSfuVoiceChannel/PreJoinVoiceChannel/VoiceChannelUsers/VoiceChannelUsers', () => ({ VoiceChannelUsers: () => null }));
jest.mock('../ProfileBadges', () => ({ UserAvatarFrame: ({ children }: { children?: unknown }) => children ?? null }));

function Probe({ channelId }: { channelId: string }) {
	lastResult = useStreamPublisher(channelId);
	return null;
}

describe('useStreamPublisher member priority', () => {
	beforeEach(() => {
		mockPublisher = undefined;
		mockMember = undefined;
		lastResult = null;
	});

	afterEach(() => {
		cleanup();
	});

	it('prefers known member over stream event fields and falls back to stream event when unknown', () => {
		mockPublisher = { user_id: 'u1', user_name: 'Old Stream Name', user_avatar: 'https://cdn/old.png' };
		mockMember = {
			clan_nick: 'Fresh Publisher',
			clan_avatar: 'https://cdn/fresh.png',
			user: { display_name: 'Pub Display', username: 'pub', avatar_url: 'https://cdn/acc.png' }
		};
		const { rerender } = render(<Probe channelId="ch-1" />);
		expect(lastResult).toEqual({ userId: 'u1', name: 'Fresh Publisher', avatar: 'https://cdn/fresh.png' });

		mockMember = undefined;
		rerender(<Probe channelId="ch-2" />);
		expect(lastResult).toEqual({ userId: 'u1', name: 'Old Stream Name', avatar: 'https://cdn/old.png' });
	});
});
