import { useAuth } from '@mezon/core';
import { buildProfileQrUrl, safeShareUrl } from '@mezon/utils';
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
			value={safeShareUrl(userProfile?.short_url) || buildProfileQrUrl(PROFILE_ORIGIN, username, profile)}
		/>
	);
};

export default QrProfile;
