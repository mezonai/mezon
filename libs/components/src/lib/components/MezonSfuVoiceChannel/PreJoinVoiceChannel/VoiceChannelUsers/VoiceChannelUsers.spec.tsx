/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render, screen } from '@testing-library/react';
import type { DependencyList, EffectCallback } from 'react';
import { useEffect } from 'react';
import { VoiceChannelUsers, VoiceUserItem } from './VoiceChannelUsers';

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
		useSyncEffect: (effect: EffectCallback, deps?: DependencyList) => {
			// eslint-disable-next-line react-hooks/exhaustive-deps
			useEffect(effect, deps);
		},
		useWindowSize: jest.fn()
	}),
	{ virtual: true }
);
jest.mock('../../../AvatarImage/AvatarImage', () => ({
	AvatarImage: (props: { src?: string; username?: string }) => {
		lastAvatarProps = props;
		return <span data-testid="voice-user-avatar">{props.username}</span>;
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

describe('VoiceChannelUsers row keys', () => {
	beforeEach(() => {
		mockMember = undefined;
		lastAvatarProps = undefined;
	});

	afterEach(() => {
		cleanup();
		jest.restoreAllMocks();
	});

	it('renders stream viewers with id "0" without duplicate React key warnings', () => {
		const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const streamMembers = [
			{ id: 'row-pub', user_id: 'pub-1', user_name: 'Publisher', user_avatar: '', streaming_channel_id: 'ch-stream' },
			{ id: '0', user_id: 'viewer-1', user_name: 'Viewer One', user_avatar: '', streaming_channel_id: 'ch-stream' },
			{ id: '0', user_id: 'viewer-2', user_name: 'Viewer Two', user_avatar: '', streaming_channel_id: 'ch-stream' }
		];

		render(<VoiceChannelUsers voiceChannelMembers={streamMembers as never} total={streamMembers.length} />);

		expect(screen.getAllByTestId('voice-user-avatar').map((node) => node.textContent)).toEqual(['Publisher', 'Viewer One', 'Viewer Two']);
		const duplicateKeyErrors = errorSpy.mock.calls.filter((call) =>
			call.some((arg) => typeof arg === 'string' && arg.includes('Encountered two children with the same key'))
		);
		expect(duplicateKeyErrors).toEqual([]);
	});

	it('renders multi-device voice sessions for the same user without duplicate React key warnings', () => {
		const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const voiceMembers = [
			{ id: 'u1:desktop', user_id: 'u1', user_name: 'Alice Desktop', user_avatar: '', device_type: 'desktop' },
			{ id: 'u1:mobile', user_id: 'u1', user_name: 'Alice Mobile', user_avatar: '', device_type: 'mobile' }
		];

		render(<VoiceChannelUsers voiceChannelMembers={voiceMembers} total={voiceMembers.length} />);

		expect(screen.getAllByTestId('voice-user-avatar').map((node) => node.textContent)).toEqual(['Alice Desktop', 'Alice Mobile']);
		const duplicateKeyErrors = errorSpy.mock.calls.filter((call) =>
			call.some((arg) => typeof arg === 'string' && arg.includes('Encountered two children with the same key'))
		);
		expect(duplicateKeyErrors).toEqual([]);
	});
});
