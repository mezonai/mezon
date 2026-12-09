export type ChatInvitePayload = {
	id: string;
	name: string;
	avatar: string;
};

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
