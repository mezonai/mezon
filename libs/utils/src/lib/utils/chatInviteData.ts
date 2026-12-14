export type ChatInvitePayload = {
	id: string;
	name: string;
	avatar: string;
};

const PROFILE_IMAGE_ORIGIN = 'https://profile.mezon.ai';

export function encodeChatInviteData(payload: ChatInvitePayload): string {
	return btoa(encodeURIComponent(JSON.stringify(payload)));
}

export function buildProfileQrUrl(origin: string, username: string, { id, name, avatar }: ChatInvitePayload): string {
	const base = `${origin}/chat/${encodeURIComponent(username)}`;
	// Keep the account ID in the existing data field. The QR can reuse the username
	// from the path and carry the image path without a second layer of encoding.
	const identity = name && name !== username ? { id, name } : { id };
	const json = JSON.stringify(identity);
	// The decoder runs decodeURIComponent after atob. Only escape literal percent signs and non-ASCII text.
	const data = btoa(json.replace(/[%\u0080-\u{10ffff}]/gu, encodeURIComponent));
	const params = new URLSearchParams({ data });
	if (avatar.startsWith(`${PROFILE_IMAGE_ORIGIN}/`)) {
		params.set('path', avatar.slice(PROFILE_IMAGE_ORIGIN.length + 1));
	} else {
		params.set('avatar', avatar);
	}
	return `${base}?${params.toString().replace(/%2F/g, '/')}`;
}

export function readProfileInvite(username: string, params: URLSearchParams) {
	const data = params.get('data');
	const profile = decodeChatInviteData(data);
	const path = params.get('path');
	const avatar = params.get('avatar');
	if (!profile?.id || profile.avatar || (path === null && avatar === null)) {
		return { profile, appData: data ? normalizeChatInviteBase64(data) : null };
	}

	const payload = {
		id: profile.id,
		name: profile.name || username,
		avatar: path !== null ? `${PROFILE_IMAGE_ORIGIN}/${path}` : avatar || ''
	};
	return { profile: payload, appData: encodeChatInviteData(payload) };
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
