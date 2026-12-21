import type { ApiInviteUserRes } from 'mezon-js';

type InviteTarget = Pick<ApiInviteUserRes, 'clan_id' | 'channel_id' | 'channel_label'>;

export function isChannelInvite(invite?: InviteTarget | null): boolean {
	return Boolean(invite?.channel_id && invite.channel_id !== '0' && !invite.channel_label);
}

export function acceptedInvitePath(invite: InviteTarget | undefined | null, accepted: InviteTarget): string {
	const clan = `/chat/clans/${accepted.clan_id}`;
	if (isChannelInvite(invite) && invite?.clan_id === accepted.clan_id && invite?.channel_id === accepted.channel_id) {
		return `${clan}/channels/${accepted.channel_id}`;
	}
	return `${clan}/member-safety`;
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
