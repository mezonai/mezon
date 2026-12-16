import type { ISendTokenDetailType } from '@mezon/store';

type SendTokenReceiver = {
	id: string;
	username: string;
	avatar_url: string;
	display_name?: string;
};

export const presetReceiver = (info: ISendTokenDetailType | null | undefined, selectedUserId: string): SendTokenReceiver | undefined =>
	info?.receiver_id && info.receiver_id === selectedUserId && info.receiver_username
		? {
				id: info.receiver_id,
				username: info.receiver_username,
				avatar_url: info.receiver_avatar ?? '',
				display_name: info.receiver_display_name || info.receiver_username
			}
		: undefined;
