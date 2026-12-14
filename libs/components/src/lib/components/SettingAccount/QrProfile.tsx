import { useAuth } from '@mezon/core';
import { buildProfileQrUrl, encodeChatInviteData } from '@mezon/utils';
import { ShareQrModal } from './ShareQrModal';

const PROFILE_ORIGIN = 'https://mezon.ai';

const QrProfile = ({ onClose }: { onClose: () => void }) => {
	const { userProfile } = useAuth();
	const user = userProfile?.user;
	const username = user?.username || '';
	const profile = {
		id: user?.id || '',
		name: user?.display_name || username || 'Mezon User',
		avatar: user?.avatar_url || ''
	};

	return (
		<ShareQrModal
			kind="profile"
			onClose={onClose}
			userId={profile.id}
			username={username}
			displayName={profile.name}
			avatarUrl={profile.avatar}
			value={buildProfileQrUrl(PROFILE_ORIGIN, username, profile)}
			copyLink={`${PROFILE_ORIGIN}/chat/${username}?data=${encodeChatInviteData(profile)}`}
		/>
	);
};

export default QrProfile;
