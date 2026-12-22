import { createClient } from '@mezon/transport';
import type { ApiInviteUserRes } from 'mezon-js';

export const fetchLinkInviteById = async (inviteId: string): Promise<ApiInviteUserRes | null> => {
	const gw_login = {
		host: process.env.NX_CHAT_APP_API_GW_HOST as string,
		port: process.env.NX_CHAT_APP_API_GW_PORT as string,
		key: process.env.NX_CHAT_APP_API_KEY as string,
		ssl: process.env.NX_CHAT_APP_API_SECURE === 'true'
	};

	const mezon = createClient(gw_login);
	return (await mezon.getLinkInvite(inviteId)) ?? null;
};
