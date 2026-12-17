import { checkInviteLinkValid } from '@mezon/utils';
import { fetchLinkInviteById } from '../invite/linkInviteApi';
import type { OgpEntity } from './references.slice';

export type OgpPreviewTarget = Pick<OgpEntity, 'url' | 'index' | 'channel_id'>;

export type OgpPreviewOptions = {
	unknownClanName?: string;
	formatMemberCount?: (count: number) => string;
};

const inFlightPreviews = new Map<string, Promise<OgpEntity | null>>();

const loadOgpPreview = async (target: OgpPreviewTarget, options: OgpPreviewOptions): Promise<OgpEntity | null> => {
	if (checkInviteLinkValid(target.url)) {
		const inviteId = target.url.slice(-19);

		try {
			const invite = await fetchLinkInviteById(inviteId);
			if (!invite) return null;
			const memberCount = Number(invite.member_count || 0);
			return {
				...target,
				image: invite.clan_logo || '',
				title: invite.clan_name || options.unknownClanName || '',
				description: options.formatMemberCount?.(memberCount) ?? String(memberCount),
				type: 'invite',
				clan_id: invite.clan_id,
				member_count: invite.member_count,
				banner: invite.banner || invite.community_banner || '',
				is_community: Boolean(invite.is_community)
			};
		} catch {
			return null;
		}
	}

	try {
		const response = await fetch(`${process.env.NX_OGP_URL}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ url: target.url })
		});
		if (!response.ok) return null;
		const data = (await response.json()) as Partial<OgpEntity>;
		return {
			...target,
			image: typeof data.image === 'string' ? data.image : '',
			title: typeof data.title === 'string' ? data.title : '',
			description: typeof data.description === 'string' ? data.description : '',
			type: data.type,
			clan_id: data.clan_id,
			member_count: data.member_count,
			banner: data.banner,
			is_community: data.is_community
		};
	} catch {
		return null;
	}
};

export const fetchOgpPreview = (target: OgpPreviewTarget, options: OgpPreviewOptions = {}): Promise<OgpEntity | null> => {
	const requestKey = `${target.channel_id}:${target.index}:${target.url}`;
	const existing = inFlightPreviews.get(requestKey);
	if (existing) return existing;

	const request = loadOgpPreview(target, options);
	inFlightPreviews.set(requestKey, request);
	void request.then(() => {
		if (inFlightPreviews.get(requestKey) === request) inFlightPreviews.delete(requestKey);
	});
	return request;
};
