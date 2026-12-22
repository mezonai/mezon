import type { Client } from 'mezon-js';

const INVITE_CACHE_MS = 30_000;

export interface VerifiedInvite {
	clanId: string;
	validUntil: number;
	shortUrl?: string;
}

export function createInviteChecker(getLinkInvite: Client['getLinkInvite']) {
	const verified = new Map<string, VerifiedInvite>();
	const pending = new Map<string, ReturnType<Client['getLinkInvite']>>();

	const getVerified = (inviteId: string, clanId?: string) => {
		const cached = verified.get(inviteId);
		if (cached && cached.validUntil > Date.now() && (!clanId || cached.clanId === clanId)) return cached;
	};

	const check = async (inviteId: string, clanId?: string): Promise<VerifiedInvite | null> => {
		const cached = getVerified(inviteId, clanId);
		if (cached) return cached;

		try {
			let request = pending.get(inviteId);
			if (!request) {
				request = getLinkInvite(inviteId).finally(() => pending.delete(inviteId));
				pending.set(inviteId, request);
			}

			const invite = await request;
			if (!invite?.clan_id || invite.clan_id === '0' || (clanId && invite.clan_id !== clanId)) return null;

			const now = Date.now();
			const expiresAt = invite.expiry_time_seconds ? invite.expiry_time_seconds * 1000 : Infinity;
			if (expiresAt <= now) return null;

			for (const [id, entry] of verified) {
				if (entry.validUntil <= now) verified.delete(id);
			}
			const entry = { clanId: invite.clan_id, validUntil: Math.min(now + INVITE_CACHE_MS, expiresAt), shortUrl: invite.short_url };
			verified.set(inviteId, entry);
			return entry;
		} catch {
			return null;
		}
	};

	return { getVerified, check };
}
