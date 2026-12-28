import type { AudioTrack, RootState } from '@mezon/store';
import { selectChannelById, selectCurrentChannelId, selectDirectById, selectMemberClanByUserId, selectMemberGroupByUserId } from '@mezon/store';

const getSenderName = (state: RootState, { channelId, senderId, senderName }: AudioTrack) => {
	if (senderName || !senderId) return senderName;
	const member = selectMemberClanByUserId(state, senderId) ?? selectMemberGroupByUserId(state, channelId as string, senderId);
	return member?.clan_nick || member?.user?.display_name || member?.user?.username;
};

export const withAudioTrackOrigin = (state: RootState, track: AudioTrack): AudioTrack => {
	const { channelId, topicId, messageId } = track;
	if (!channelId || !messageId) return track;
	const senderName = getSenderName(state, track);
	const direct = selectDirectById(state, channelId);
	if (direct) return { ...track, senderName, place: direct.channel_label || direct.usernames?.join(', ') };
	const channel = selectChannelById(state, channelId === topicId ? (selectCurrentChannelId(state) as string) : channelId);
	if (!channel) return { ...track, senderName };
	return {
		...track,
		senderName,
		clanId: channel.clan_id,
		channelIds: [channel.id, channel.parent_id].filter((id): id is string => !!id && id !== '0'),
		place: `# ${channel.channel_label}`
	};
};
