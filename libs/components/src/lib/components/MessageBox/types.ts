export type PreviewData = {
	title?: string;
	description?: string;
	image?: string;
	banner?: string;
	is_community?: boolean;
	type?: string;
	clan_id?: string;
	member_count?: number;
	invite_channel_id?: string;
	invite_channel_label?: string;
};

export type InviteBannerData = {
	banner?: string;
	clan_banner?: string;
	is_community?: boolean;
};
