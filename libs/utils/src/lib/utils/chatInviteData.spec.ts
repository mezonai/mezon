import { describe, expect, it } from '@jest/globals';
import {
	acceptedInvitePath,
	buildProfileQrUrl,
	clanInvitePath,
	decodeChatInviteData,
	isChannelInvite,
	normalizeChatInviteBase64
} from './chatInviteData';

describe('chatInviteData', () => {
	it('requires channel membership for a hidden target even when the clan is already joined', () => {
		const invite = { clan_id: '42', channel_id: '7', channel_label: '' };
		expect(isChannelInvite(invite)).toBe(true);
		expect(acceptedInvitePath(invite, { clan_id: '42', channel_id: '7' })).toBe('/chat/clans/42/channels/7');
		expect(acceptedInvitePath(invite, { clan_id: '42', channel_id: '7' }, '10')).toBe('/chat/clans/42/channels/7');
		expect(acceptedInvitePath(invite, { clan_id: '42', channel_id: '8' })).toBe('/chat/clans/42/member-safety');
		expect(acceptedInvitePath(invite, { clan_id: '44', channel_id: '7' })).toBe('/chat/clans/44/member-safety');
		expect(acceptedInvitePath({ ...invite, channel_label: 'general' }, invite)).toBe('/chat/clans/42/member-safety');
		expect(isChannelInvite({ channel_id: '0' })).toBe(false);
		expect(isChannelInvite(null)).toBe(false);
	});

	it('opens the public welcome channel for clan invites and falls back to member-safety otherwise', () => {
		expect(clanInvitePath('42', '10')).toBe('/chat/clans/42/channels/10');
		expect(clanInvitePath('42', '0')).toBe('/chat/clans/42/member-safety');
		expect(clanInvitePath('42', null)).toBe('/chat/clans/42/member-safety');
		expect(clanInvitePath('42', undefined)).toBe('/chat/clans/42/member-safety');
		expect(acceptedInvitePath(null, { clan_id: '42', channel_id: '0' }, '10')).toBe('/chat/clans/42/channels/10');
		expect(acceptedInvitePath(null, { clan_id: '42', channel_id: '0' }, null)).toBe('/chat/clans/42/member-safety');
		expect(acceptedInvitePath({ clan_id: '42', channel_id: '7', channel_label: 'general' }, { clan_id: '42', channel_id: '7' }, '10')).toBe(
			'/chat/clans/42/channels/10'
		);
	});

	it.each([
		{ name: 'minh.anh', avatar: 'https://profile.mezon.ai/1234567890123456/1234567890123456789_avatar_1234567890123456789.jpg' },
		{ name: 'Nguyễn Ánh 100% 🌿 + "A"', avatar: 'https://cdn.mezon.ai/avatar%20photo.jpg?token=abc+def&n=1#preview' },
		{ name: 'Minh Anh', avatar: '/avatars/photo.jpg' },
		{ name: 'minh.anh', avatar: '' }
	])('encodes the entire profile in data for mobile scanners ($name, $avatar)', ({ name, avatar }) => {
		const username = 'minh.anh';
		const payload = { id: '1840678901234567890', name, avatar };
		const link = new URL(buildProfileQrUrl('https://mezon.ai', username, payload));
		const fullData = btoa(encodeURIComponent(JSON.stringify(payload)));
		expect(link.search).toBe(`?data=${encodeURIComponent(fullData)}`);
		expect(decodeChatInviteData(link.searchParams.get('data'))).toEqual(payload);
	});

	it('uses the username as the required name when the display name is empty', () => {
		const link = new URL(buildProfileQrUrl('https://mezon.ai', 'minh.anh', { id: '123', name: '', avatar: '' }));
		expect(decodeChatInviteData(link.searchParams.get('data'))).toEqual({ id: '123', name: 'minh.anh', avatar: '' });
	});

	it('decodeChatInviteData decodes both URL-encoded and unencoded base64 where + became space', () => {
		const payload = {
			id: '1840678901234567890',
			name: 'Bot~~~',
			avatar: 'https://cdn.mezon.ai/bot.png'
		};
		const rawBase64 = btoa(encodeURIComponent(JSON.stringify(payload)));
		expect(rawBase64).toContain('+');

		const spaceCorrupted = new URLSearchParams(`data=${rawBase64}`).get('data');
		expect(spaceCorrupted).toContain(' ');
		expect(decodeChatInviteData(spaceCorrupted)).toEqual(payload);

		expect(decodeChatInviteData(encodeURIComponent(rawBase64))).toEqual(payload);
	});

	it('decodeChatInviteData decodes legacy base64 without inner encodeURIComponent and handles % and unicode', () => {
		const legacyPayload = {
			id: '123',
			name: '100% Bot',
			avatar: 'https://cdn.mezon.ai/a.png'
		};
		const legacyBase64 = btoa(JSON.stringify(legacyPayload));
		expect(decodeChatInviteData(legacyBase64)).toEqual(legacyPayload);

		const unicodePayload = {
			id: '456',
			name: 'Trợ lý AI',
			avatar: 'https://cdn.mezon.ai/u.png'
		};
		expect(decodeChatInviteData(btoa(encodeURIComponent(JSON.stringify(unicodePayload))))).toEqual(unicodePayload);
	});

	it('decodeChatInviteData returns null for empty, malformed, or non-object inputs', () => {
		expect(decodeChatInviteData(null)).toBeNull();
		expect(decodeChatInviteData(undefined)).toBeNull();
		expect(decodeChatInviteData('')).toBeNull();
		expect(decodeChatInviteData('%%%invalid-base64%%%')).toBeNull();
		expect(decodeChatInviteData(btoa(JSON.stringify('hello')))).toBeNull();
		expect(decodeChatInviteData(btoa(JSON.stringify([1, 2])))).toBeNull();
	});

	it('normalizeChatInviteBase64 restores spaces to + and decodes percent-encoding', () => {
		expect(normalizeChatInviteBase64('abc def%2Bghi%2Fjkl%3D')).toBe('abc+def+ghi/jkl=');
	});
});
