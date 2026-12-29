import { describe, expect, it } from '@jest/globals';
import { getUnnamedVoiceParticipantIds, mergeClanMemberEntities, mergeRemotePeerState } from './remoteMediaLifecycle';

describe('getUnnamedVoiceParticipantIds', () => {
	it('requests lookup for a room_snapshot peer with empty metadata so profileCache resolves the name instead of raw ID', () => {
		const peer = mergeRemotePeerState({ id: 'sfu-peer-351' }, { peer_id: 351, user_id: '2080990409206534144', metadata: '', role: 'speaker' });
		const idsToEnsure = getUnnamedVoiceParticipantIds([peer], '2080990410947170304', '999');

		expect(peer.username).toBeUndefined();
		expect(idsToEnsure).toEqual(['2080990409206534144']);

		const voiceClanMembers = mergeClanMemberEntities(
			{ '2080990410947170304': { user: { display_name: 'Self' } } },
			{ [idsToEnsure[0]]: { user: { display_name: 'Dev Stresser 101' } } }
		);
		const resolved = voiceClanMembers[peer.userId ?? '']?.user?.display_name || peer.username || peer.userId;
		expect(resolved).toBe('Dev Stresser 101');
	});

	it('skips self, voice agent, non-numeric guests, and peers whose metadata already carries a name', () => {
		const guestWithMeta = mergeRemotePeerState(
			{ id: 'sfu-peer-999' },
			{ peer_id: 999, user_id: '999999999999999999', metadata: 'Guest Alice;', role: 'speaker' }
		);
		const ids = getUnnamedVoiceParticipantIds(
			[
				{ userId: '2080990410947170304' },
				{ userId: '999' },
				{ userId: 'guest-abc-123' },
				guestWithMeta,
				{ userId: '2080990422222222222', username: 'KOMU Agent' },
				{ userId: '2080990409206534144' }
			],
			'2080990410947170304',
			'999'
		);

		expect(ids).toEqual(['2080990409206534144']);
	});
});

describe('mergeClanMemberEntities', () => {
	it('merges voice-clan profileCache and page-1 entities with entities taking precedence', () => {
		const merged = mergeClanMemberEntities(
			{ u1: { clan_nick: 'Fresh Page1' } },
			{ u1: { clan_nick: 'Stale Cache' }, u2: { clan_nick: 'Dev Stresser 108' } }
		);
		expect(merged['u1']?.clan_nick).toBe('Fresh Page1');
		expect(merged['u2']?.clan_nick).toBe('Dev Stresser 108');
		expect(mergeClanMemberEntities(undefined, undefined)).toEqual({});
	});
});
