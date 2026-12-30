import type { ApiInviteUserRes } from 'mezon-js';

export type InviteTarget = Pick<ApiInviteUserRes, 'clan_id' | 'channel_id' | 'channel_label'>;

export function isChannelInvite(invite?: InviteTarget | null): boolean {
	return Boolean(invite?.channel_id && invite.channel_id !== '0' && !invite.channel_label);
}

export function clanInvitePath(clanId: string, publicWelcomeChannelId?: string | null): string {
	const clan = `/chat/clans/${clanId}`;
	if (publicWelcomeChannelId && publicWelcomeChannelId !== '0') {
		return `${clan}/channels/${publicWelcomeChannelId}`;
	}
	return `${clan}/member-safety`;
}

export function acceptedInvitePath(invite: InviteTarget | undefined | null, accepted: InviteTarget, publicWelcomeChannelId?: string | null): string {
	const clanId = accepted.clan_id || '';
	if (isChannelInvite(invite) && invite?.clan_id === accepted.clan_id && invite?.channel_id === accepted.channel_id) {
		return `/chat/clans/${clanId}/channels/${accepted.channel_id}`;
	}
	return clanInvitePath(clanId, publicWelcomeChannelId);
}

export type ChatInvitePayload = {
	id: string;
	name: string;
	avatar: string;
};

export function buildProfileQrUrl(origin: string, username: string, { id, name, avatar }: ChatInvitePayload): string {
	// Mobile scanners read the full profile from data and require a name.
	const payload = { id, name: name || username, avatar };
	const data = btoa(encodeURIComponent(JSON.stringify(payload)));
	return `${origin}/chat/${encodeURIComponent(username)}?data=${encodeURIComponent(data)}`;
}

export function normalizeChatInviteBase64(raw: string): string {
	let value = raw.trim();
	if (value.includes('%')) {
		try {
			value = decodeURIComponent(value);
		} catch {
			// Keep raw value when percent-decoding fails
		}
	}
	return value.replace(/ /g, '+');
}

export function decodeChatInviteData(raw: string | null | undefined): ChatInvitePayload | null {
	if (!raw) return null;
	const normalized = normalizeChatInviteBase64(raw);
	if (!normalized) return null;

	try {
		const decoded = atob(normalized);
		let jsonText = decoded;
		try {
			jsonText = decodeURIComponent(decoded);
		} catch {
			jsonText = decoded;
		}
		const parsed: unknown = JSON.parse(jsonText);
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			return null;
		}
		const record = parsed as Record<string, unknown>;
		return {
			id: record.id != null ? String(record.id) : '',
			name: typeof record.name === 'string' ? record.name : '',
			avatar: typeof record.avatar === 'string' ? record.avatar : ''
		};
	} catch {
		return null;
	}
}

export type MezonInviteLink =
	| { kind: 'profile'; username: string; profile: ChatInvitePayload; qrValue: string }
	| { kind: 'clan'; inviteId: string; qrValue?: string };

// Only links copied from the QR modal should replace the standard clan invitation card.
export function buildClanQrShareUrl(inviteUrl: string): string {
	const url = new URL(inviteUrl);
	url.searchParams.set('qr', '1');
	return url.href;
}

export function parseMezonInviteUrl(raw?: string): MezonInviteLink | null {
	if (typeof raw !== 'string' || (!raw.includes('/chat/') && !raw.includes('/invite/'))) return null;

	try {
		const url = new URL(raw);
		const origins = ['https://mezon.ai', process.env.NX_DOMAIN_URL, process.env.NX_CHAT_APP_REDIRECT_URI];
		if (typeof window !== 'undefined') origins.push(window.location.origin);
		if (!/^https?:$/.test(url.protocol) || url.username || url.password || !origins.includes(url.origin)) return null;

		const inviteId = url.pathname.match(/^\/invite\/(\d{19})$/)?.[1];
		if (inviteId) {
			const qrValue = url.searchParams.get('qr') === '1' ? url.origin + url.pathname : undefined;
			return { kind: 'clan', inviteId, qrValue };
		}

		const slug = url.pathname.match(/^\/chat\/([^/]+)$/)?.[1];
		// Keep untrusted chat messages within the QR encoder's byte capacity.
		if (!slug || url.href.length > 2048) return null;
		const username = decodeURIComponent(slug);
		if (!/^[\p{L}\p{N}+_.-]+$/u.test(username)) return null;
		const profile = decodeChatInviteData(url.searchParams.get('data'));
		if (!profile?.id) return null;
		return { kind: 'profile', username, profile, qrValue: url.href };
	} catch {
		return null;
	}
}

export function shortLinkResolveUrl(raw: string): string | null {
	try {
		const url = new URL(raw);
		if (url.username || url.password) return null;
		const origins = ['https://mzlk.me', 'https://s.mezon.ai', 'https://shorten-dev.nccsoft.vn'];
		const code = url.pathname.match(/^\/([\w-]+)$/)?.[1];
		return origins.includes(url.origin) && code ? `${url.origin}/v1/resolve/${code}` : null;
	} catch {
		return null;
	}
}
