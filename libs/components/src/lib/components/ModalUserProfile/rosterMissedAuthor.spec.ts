import { describe, expect, it } from '@jest/globals';
import { getRosterMissedAuthorDmMeta, isRosterMissedMessageAuthor } from './rosterMissedAuthor';

const baseInput = {
	isFooterProfile: false,
	isDM: false,
	hasRosterMember: false,
	isRosterCapped: true,
	userId: 'user-author-1',
	messageSenderId: 'user-author-1',
	checkAnonymous: false,
	isUserRemoved: false,
	isBlocked: false,
	currentUserId: 'user-me-99'
};

describe('rosterMissedAuthor', () => {
	describe('isRosterMissedMessageAuthor', () => {
		it('returns true when all conditions hold for an out-of-roster author in a capped clan', () => {
			expect(isRosterMissedMessageAuthor(baseInput)).toBe(true);
		});

		it('returns false when clan roster is not capped (departed member of uncapped clan)', () => {
			expect(isRosterMissedMessageAuthor({ ...baseInput, isRosterCapped: false })).toBe(false);
		});

		it('returns false for footer profile', () => {
			expect(isRosterMissedMessageAuthor({ ...baseInput, isFooterProfile: true })).toBe(false);
		});

		it('returns false for DM/group popovers', () => {
			expect(isRosterMissedMessageAuthor({ ...baseInput, isDM: true })).toBe(false);
		});

		it('returns false when the user is already in the clan roster', () => {
			expect(isRosterMissedMessageAuthor({ ...baseInput, hasRosterMember: true })).toBe(false);
		});

		it('returns false when message sender_id is missing or userId is a reply/mention target', () => {
			expect(isRosterMissedMessageAuthor({ ...baseInput, messageSenderId: undefined })).toBe(false);
			expect(isRosterMissedMessageAuthor({ ...baseInput, messageSenderId: '' })).toBe(false);
			expect(isRosterMissedMessageAuthor({ ...baseInput, userId: 'reply-target-2' })).toBe(false);
		});

		it('returns false when userId is empty or "0"', () => {
			expect(isRosterMissedMessageAuthor({ ...baseInput, userId: undefined, messageSenderId: undefined })).toBe(false);
			expect(isRosterMissedMessageAuthor({ ...baseInput, userId: '', messageSenderId: '' })).toBe(false);
			expect(isRosterMissedMessageAuthor({ ...baseInput, userId: '0', messageSenderId: '0' })).toBe(false);
		});

		it('returns false for anonymous, removed, or blocked users', () => {
			expect(isRosterMissedMessageAuthor({ ...baseInput, checkAnonymous: true })).toBe(false);
			expect(isRosterMissedMessageAuthor({ ...baseInput, isUserRemoved: true })).toBe(false);
			expect(isRosterMissedMessageAuthor({ ...baseInput, isBlocked: true })).toBe(false);
		});

		it('returns false for the current user (own message)', () => {
			expect(isRosterMissedMessageAuthor({ ...baseInput, userId: 'user-me-99', messageSenderId: 'user-me-99' })).toBe(false);
		});
	});

	describe('getRosterMissedAuthorDmMeta', () => {
		it('resolves displayName as clan_nick > display_name > username and avatar as clan_avatar > avatar without username field', () => {
			const meta = getRosterMissedAuthorDmMeta({
				clan_nick: 'Bee Nick',
				display_name: 'Bee Display',
				username: 'streamv61',
				clan_avatar: 'https://cdn/clan-avt.png',
				avatar: 'https://cdn/user-avt.png'
			});

			expect(meta).toEqual({
				displayName: 'Bee Nick',
				avatar: 'https://cdn/clan-avt.png'
			});
			expect('username' in meta).toBe(false);
		});

		it('falls back through display_name, username, and avatar when earlier fields are empty', () => {
			expect(
				getRosterMissedAuthorDmMeta({
					clan_nick: '',
					display_name: 'Bee Display',
					username: 'streamv61',
					clan_avatar: '',
					avatar: 'https://cdn/user-avt.png'
				})
			).toEqual({
				displayName: 'Bee Display',
				avatar: 'https://cdn/user-avt.png'
			});

			expect(
				getRosterMissedAuthorDmMeta({
					clan_nick: '',
					display_name: '',
					username: 'streamv61'
				})
			).toEqual({
				displayName: 'streamv61',
				avatar: undefined
			});
		});

		it('returns undefined displayName and avatar when message is absent or empty', () => {
			expect(getRosterMissedAuthorDmMeta(undefined)).toEqual({ displayName: undefined, avatar: undefined });
			expect(getRosterMissedAuthorDmMeta({ clan_nick: '', display_name: '', username: '', clan_avatar: '', avatar: '' })).toEqual({
				displayName: undefined,
				avatar: undefined
			});
		});
	});
});
