import { ChannelStreamMode } from 'mezon-js';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { UsePinnedSenderDisplayOptions } from './usePinnedSenderDisplay';
import { usePinnedSenderDisplay } from './usePinnedSenderDisplay';

const mockMembers = [
	{ id: 'other', user: { avatar_url: 'other.jpg' } },
	{ id: 'sender', user: { display_name: 'Sender', avatar_url: 'sender.jpg' } },
	{ id: 'no-avatar', user: { avatar_url: '' } }
];

const mockChannelMembers = {
	'channel-only': { clan_nick: 'Channel Nick', clan_avatar: 'channel-clan.jpg' },
	other: { clan_nick: 'Stale Channel Nick', clan_avatar: 'stale-channel.jpg' },
	anonymous: { clan_nick: 'Hidden Nick', clan_avatar: 'hidden-clan.jpg' }
};

jest.mock(
	'@mezon/store',
	() => ({
		useAppSelector: (selector: (state: unknown) => unknown) => selector({}),
		selectMemberByGroupId: (_state: unknown, channelId: string) => (channelId === 'chat' ? mockMembers : undefined),
		selectMemberClanByUserId: (_state: unknown, senderId: string) =>
			senderId === 'other' ? { clan_nick: 'Current Clan Nick', clan_avatar: 'current-clan.jpg' } : undefined,
		selectChannelMemberEntitiesByChannelId: (_state: unknown, channelId: string) => (channelId === 'chat' ? mockChannelMembers : undefined)
	}),
	{ virtual: true }
);
jest.mock('@mezon/utils', () => ({
	NX_CHAT_APP_ANNONYMOUS_USER_ID: 'anonymous',
	getNameForPrioritize: (nick: string, display: string, username: string) => nick || display || username
}));

describe('usePinnedSenderDisplay', () => {
	let renderer: ReturnType<typeof create> | undefined;
	let sender: ReturnType<typeof usePinnedSenderDisplay>;

	function Pin(props: UsePinnedSenderDisplayOptions) {
		sender = usePinnedSenderDisplay(props);
		return null;
	}

	function renderPin(overrides: Partial<UsePinnedSenderDisplayOptions> = {}) {
		const pin = createElement(Pin, { channelId: 'chat', senderId: 'sender', mode: ChannelStreamMode.STREAM_MODE_GROUP, ...overrides });
		act(() => {
			if (renderer) renderer.update(pin);
			else renderer = create(pin);
		});
		return sender;
	}

	afterEach(() => {
		act(() => renderer?.unmount());
		renderer = undefined;
	});

	it('uses the group sender profile when the pin has no avatar', () => {
		expect(renderPin({ channelId: 'unknown' }).displayAvatar).toBe('');
		expect(renderPin()).toMatchObject({ displayName: 'Sender', displayAvatar: 'sender.jpg' });
	});

	it('prefers the current group avatar over an old pin and updates when the sender changes', () => {
		expect(renderPin({ pinAvatar: 'pin.jpg' }).displayAvatar).toBe('sender.jpg');
		expect(renderPin({ pinAvatar: 'pin.jpg', senderId: 'other' }).displayAvatar).toBe('other.jpg');
	});

	it('keeps the original avatar priority when switching to a one-to-one DM', () => {
		const pin = { mode: ChannelStreamMode.STREAM_MODE_DM, pinAvatar: 'pin.jpg' };
		renderPin({ pinAvatar: pin.pinAvatar });
		expect(renderPin(pin).displayAvatar).toBe('pin.jpg');
		expect(renderPin({ ...pin, message: { avatar: 'user.jpg', clan_avatar: 'clan.jpg' } }).displayAvatar).toBe('user.jpg');
	});

	it.each(['no-avatar', 'left-group'])('falls back to the pin for a sender without a group avatar (%s)', (senderId) => {
		expect(renderPin({ senderId, pinAvatar: 'pin.jpg' }).displayAvatar).toBe('pin.jpg');
	});

	it('does not expose the group avatar for an anonymous pin', () => {
		expect(renderPin({ isAnonymous: true, pinAvatar: 'pin.jpg' }).displayAvatar).toBe('');
	});

	it.each([ChannelStreamMode.STREAM_MODE_CHANNEL, ChannelStreamMode.STREAM_MODE_THREAD])('keeps the clan avatar for mode %i', (mode) => {
		const message = { clan_avatar: 'clan.jpg', avatar: 'user.jpg' };
		expect(renderPin({ mode, message, pinAvatar: 'pin.jpg' }).displayAvatar).toBe('clan.jpg');
		expect(renderPin({ mode, senderId: 'other', pinAvatar: 'pin.jpg' }).displayAvatar).toBe('current-clan.jpg');
	});

	it.each([ChannelStreamMode.STREAM_MODE_CHANNEL, ChannelStreamMode.STREAM_MODE_THREAD, undefined])(
		'uses channel member clan profile when clan member is missing for mode %s',
		(mode) => {
			expect(
				renderPin({
					mode,
					senderId: 'channel-only',
					pinAvatar: 'pin.jpg',
					pinUsername: 'pin-name'
				})
			).toMatchObject({
				displayName: 'Channel Nick',
				displayAvatar: 'channel-clan.jpg'
			});
		}
	);

	it('prefers loaded clan member profile over channel member entity', () => {
		expect(
			renderPin({
				mode: ChannelStreamMode.STREAM_MODE_CHANNEL,
				senderId: 'other',
				pinAvatar: 'pin.jpg',
				pinUsername: 'pin-name'
			})
		).toMatchObject({
			displayName: 'Current Clan Nick',
			displayAvatar: 'current-clan.jpg'
		});
	});

	it('never uses channel member profile for anonymous pins', () => {
		expect(
			renderPin({
				mode: ChannelStreamMode.STREAM_MODE_CHANNEL,
				senderId: 'channel-only',
				isAnonymous: true,
				pinAvatar: 'pin.jpg',
				pinUsername: 'pin-name'
			})
		).toMatchObject({
			displayName: 'pin-name',
			displayAvatar: ''
		});
		expect(
			renderPin({
				mode: ChannelStreamMode.STREAM_MODE_CHANNEL,
				senderId: 'anonymous',
				pinAvatar: 'pin.jpg',
				pinUsername: 'pin-name'
			})
		).toMatchObject({
			displayName: 'Anonymous',
			displayAvatar: ''
		});
	});

	it.each([ChannelStreamMode.STREAM_MODE_DM, ChannelStreamMode.STREAM_MODE_GROUP])(
		'does not use channel member profile in direct mode %i',
		(mode) => {
			expect(
				renderPin({
					mode,
					senderId: 'channel-only',
					pinAvatar: 'pin.jpg',
					pinUsername: 'pin-name'
				})
			).toMatchObject({
				displayName: 'pin-name',
				displayAvatar: 'pin.jpg'
			});
		}
	);

	it('falls back to pin profile when sender is missing from both clan and channel members', () => {
		expect(
			renderPin({
				mode: ChannelStreamMode.STREAM_MODE_CHANNEL,
				senderId: 'left-channel',
				pinAvatar: 'pin.jpg',
				pinUsername: 'pin-name'
			})
		).toMatchObject({
			displayName: 'pin-name',
			displayAvatar: 'pin.jpg'
		});
	});
});
