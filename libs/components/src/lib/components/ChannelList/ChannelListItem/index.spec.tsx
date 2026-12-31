/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import ChannelLinkContent from './index';

type MemberEntry = {
	id?: string;
	user_id: string;
	user_name: string;
	user_avatar: string;
	streaming_channel_id?: string;
	sharing_screen?: boolean;
};

let mockCategoryExpanded = true;
let mockVoiceMembers: MemberEntry[] = [];
let mockStreamMembers: MemberEntry[] = [];

jest.mock(
	'@mezon/store',
	() => ({
		selectCategoryExpandStateByCategoryId: () => mockCategoryExpanded,
		selectCurrentChannelId: () => 'other-ch',
		selectCurrentChannelParentId: () => undefined,
		selectIsUnreadChannelById: () => false,
		selectIsUnreadThreadInChannel: () => false,
		selectStreamMembersByChannelId: () => mockStreamMembers,
		selectVoiceChannelMembersByChannelId: () => mockVoiceMembers,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock('@mezon/utils', () => ({}), { virtual: true });

jest.mock('react-redux', () => ({
	useSelector: (selector: (state: unknown) => unknown) => selector({})
}));

jest.mock('mezon-js', () => ({
	ChannelType: {
		CHANNEL_TYPE_MEZON_VOICE: 4,
		CHANNEL_TYPE_STREAMING: 5,
		CHANNEL_TYPE_APP: 6
	}
}));

jest.mock('../../Avatar/AvatarGroup', () => ({
	__esModule: true,
	default: ({ children }: { children?: ReactNode }) => <div data-testid="avatar-group">{children}</div>,
	AvatarCount: ({ number }: { number: number }) => <span data-testid="avatar-count">+{number}</span>
}));

jest.mock('../../ChannelLink', () => ({
	ChannelLink: ({ channel }: { channel: { channel_id?: string } }) => <div data-testid="channel-link">{channel.channel_id}</div>
}));

jest.mock('../../ClanSettings/SettingChannel', () => ({
	AvatarUserShort: ({ name }: { name?: string }) => <span data-testid="collapsed-avatar">{name}</span>
}));

jest.mock('../../UserListVoiceChannel/UserListItemVoiceChannel', () => ({
	__esModule: true,
	default: ({ user_name }: { user_name: string }) => <span data-testid="expanded-user">{user_name}</span>
}));

const permissions = {} as never;

describe('ChannelLinkContent voice and stream member keys', () => {
	beforeEach(() => {
		mockCategoryExpanded = true;
		mockVoiceMembers = [];
		mockStreamMembers = [];
	});

	afterEach(() => {
		cleanup();
		jest.restoreAllMocks();
	});

	it('renders expanded and collapsed stream viewers with id "0" without duplicate React key warnings', () => {
		const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		mockStreamMembers = [
			{ id: 'row-pub', user_id: 'pub-1', user_name: 'Publisher', user_avatar: '', streaming_channel_id: 'ch-stream' },
			{ id: '0', user_id: 'v1', user_name: 'Viewer 1', user_avatar: '', streaming_channel_id: 'ch-stream' },
			{ id: '0', user_id: 'v2', user_name: 'Viewer 2', user_avatar: '', streaming_channel_id: 'ch-stream' }
		];
		const channel = { id: 'ch-stream', channel_id: 'ch-stream', clan_id: 'clan-1', category_id: 'cat-1', type: 5 };

		const { rerender } = render(<ChannelLinkContent channel={channel as never} isActive={false} permissions={permissions} />);
		expect(screen.getAllByTestId('expanded-user').map((node) => node.textContent)).toEqual(['Publisher', 'Viewer 1', 'Viewer 2']);

		mockCategoryExpanded = false;
		rerender(<ChannelLinkContent channel={{ ...channel } as never} isActive={false} permissions={permissions} />);
		expect(screen.getAllByTestId('collapsed-avatar').map((node) => node.textContent)).toEqual(['Publisher', 'Viewer 1', 'Viewer 2']);

		const duplicateKeyErrors = errorSpy.mock.calls.filter((call) =>
			call.some((arg) => typeof arg === 'string' && arg.includes('Encountered two children with the same key'))
		);
		expect(duplicateKeyErrors).toEqual([]);
	});

	it('renders expanded and collapsed multi-device voice sessions without duplicate React key warnings', () => {
		const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		mockVoiceMembers = [
			{ id: 'u1:desktop', user_id: 'u1', user_name: 'Alice Desktop', user_avatar: '' },
			{ id: 'u1:mobile', user_id: 'u1', user_name: 'Alice Mobile', user_avatar: '' }
		];
		const channel = { id: 'ch-voice', channel_id: 'ch-voice', clan_id: 'clan-1', category_id: 'cat-1', type: 4 };

		const { rerender } = render(<ChannelLinkContent channel={channel as never} isActive={false} permissions={permissions} />);
		expect(screen.getAllByTestId('expanded-user').map((node) => node.textContent)).toEqual(['Alice Desktop', 'Alice Mobile']);

		mockCategoryExpanded = false;
		rerender(<ChannelLinkContent channel={{ ...channel } as never} isActive={false} permissions={permissions} />);
		expect(screen.getAllByTestId('collapsed-avatar').map((node) => node.textContent)).toEqual(['Alice Desktop', 'Alice Mobile']);

		const duplicateKeyErrors = errorSpy.mock.calls.filter((call) =>
			call.some((arg) => typeof arg === 'string' && arg.includes('Encountered two children with the same key'))
		);
		expect(duplicateKeyErrors).toEqual([]);
	});
});
