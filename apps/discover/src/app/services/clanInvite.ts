import type { Client } from 'mezon-js';

const INVITE_CACHE_MS = 30_000;

export function createInviteChecker(getLinkInvite: Client['getLinkInvite']) {
	const verified = new Map<string, { clanId: string; validUntil: number }>();
	const pending = new Map<string, ReturnType<Client['getLinkInvite']>>();

	const isVerified = (inviteId: string, clanId?: string) => {
		const cached = verified.get(inviteId);
		return Boolean(cached && cached.validUntil > Date.now() && (!clanId || cached.clanId === clanId));
	};

	const check = async (inviteId: string, clanId?: string) => {
		if (isVerified(inviteId, clanId)) return true;

		try {
			let request = pending.get(inviteId);
			if (!request) {
				request = getLinkInvite(inviteId).finally(() => pending.delete(inviteId));
				pending.set(inviteId, request);
			}

			const invite = await request;
			if (!invite?.clan_id || invite.clan_id === '0' || (clanId && invite.clan_id !== clanId)) return false;

			const now = Date.now();
			const expiresAt = invite.expiry_time_seconds ? invite.expiry_time_seconds * 1000 : Infinity;
			if (expiresAt <= now) return false;

			for (const [id, entry] of verified) {
				if (entry.validUntil <= now) verified.delete(id);
			}
			verified.set(inviteId, { clanId: invite.clan_id, validUntil: Math.min(now + INVITE_CACHE_MS, expiresAt) });
			return true;
		} catch {
			return false;
		}
	};

	return { isVerified, check };
}
