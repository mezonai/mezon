import { describe, expect, it, jest } from '@jest/globals';
import type { IMessageWithUser } from '@mezon/utils';
import { TypeMessage } from '@mezon/utils';
import { ChannelStreamMode } from 'mezon-js';
import { renderToStaticMarkup } from 'react-dom/server';
import MessageHead from './MessageHead';

jest.mock(
	'@mezon/store',
	() => ({
		useAppSelector: (selector: (state: unknown) => unknown) => selector({}),
		selectMemberByIdAndClanId: (_state: unknown, clanId: string, id: string) => {
			if (clanId !== 'clan') return undefined;
			return { clan_nick: id === 'sender' ? 'Clan nickname' : '', user: { display_name: 'Display name' } };
		},
		selectMemberClanByUserId: () => ({ clan_nick: 'Other clan' }),
		selectAllAccount: () => ({ user: { id: 'me', display_name: 'My name' } }),
		selectMemberGroupByUserId: (_state: unknown, channelId: string, id: string) =>
			channelId === 'group' && id === 'sender' ? { user: { display_name: 'Group member' } } : undefined,
		selectDirectById: (_state: unknown, channelId: string) =>
			channelId === 'dm' ? { user_ids: ['other', 'sender'], display_names: ['Other person', 'DM peer'] } : undefined
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/core',
	() => ({
		getShowName: (nick: string, display: string, username: string) => nick || display || username,
		useColorsRoleById: () => undefined
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		TypeMessage: { Chat: 0, Ephemeral: 12 },
		convertTimeStringI18n: () => '',
		generateE2eId: (id: string) => id,
		isRealClanId: (id: string) => !!id && id !== '0'
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({}), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: 'en' } }) }));
jest.mock('../ProfileBadges', () => ({ ProNameBadge: () => null, UserMessageClanBadge: () => null }));

const renderName = (mode: ChannelStreamMode, overrides: Partial<IMessageWithUser> = {}) => {
	const message = {
		code: TypeMessage.Ephemeral,
		sender_id: 'sender',
		clan_id: 'clan',
		channel_id: 'dm',
		username: 'username',
		clan_nick: '',
		display_name: '',
		...overrides
	} as IMessageWithUser;
	return renderToStaticMarkup(<MessageHead message={message} mode={mode} />);
};

describe('MessageHead sender name', () => {
	it.each([ChannelStreamMode.STREAM_MODE_CHANNEL, ChannelStreamMode.STREAM_MODE_THREAD])(
		'uses the nickname in the message clan for mode %i',
		(mode) => {
			expect(renderName(mode)).toContain('>Clan nickname<');
		}
	);

	it('uses the member display name when there is no clan nickname', () => {
		expect(renderName(ChannelStreamMode.STREAM_MODE_CHANNEL, { sender_id: 'no-nick' })).toContain('>Display name<');
	});

	it('matches the DM peer by sender ID and ignores clan nicknames', () => {
		expect(renderName(ChannelStreamMode.STREAM_MODE_DM)).toContain('>DM peer<');
	});

	it('uses the current account for an outgoing ephemeral DM', () => {
		expect(renderName(ChannelStreamMode.STREAM_MODE_DM, { sender_id: 'me' })).toContain('>My name<');
	});

	it('uses the group member profile', () => {
		expect(renderName(ChannelStreamMode.STREAM_MODE_GROUP, { channel_id: 'group' })).toContain('>Group member<');
	});

	it('falls back to the message when the sender is missing from the store', () => {
		expect(renderName(ChannelStreamMode.STREAM_MODE_CHANNEL, { clan_id: 'unknown', display_name: 'From message' })).toContain('>From message<');
		expect(renderName(ChannelStreamMode.STREAM_MODE_DM, { sender_id: 'unknown' })).toContain('>username<');
	});

	it('keeps anonymous senders anonymous', () => {
		expect(renderName(ChannelStreamMode.STREAM_MODE_CHANNEL, { isAnonymous: true, username: 'Anonymous' })).toContain('>Anonymous<');
	});

	it.each([ChannelStreamMode.STREAM_MODE_CHANNEL, ChannelStreamMode.STREAM_MODE_DM])('leaves ordinary messages unchanged for mode %i', (mode) => {
		expect(renderName(mode, { code: TypeMessage.Chat, display_name: 'Original name' })).toContain('>Original name<');
	});
});
