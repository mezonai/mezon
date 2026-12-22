import { selectInviteProfile, type RootState } from '@mezon/store';
import type { MezonInviteLink } from '@mezon/utils';
import { safeQrAvatarUrl } from '@mezon/utils';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { ProfileQrCard } from './ProfileQrCard';

type QrLinkPreviewProps = {
	invite: MezonInviteLink;
	title?: string;
	image?: string;
	memberCount?: number;
};

export function QrLinkPreview({ invite, title, image, memberCount }: QrLinkPreviewProps) {
	const { t } = useTranslation('invitation');
	const isClan = invite.kind === 'clan';
	const user = useSelector((state: RootState) => (isClan ? undefined : selectInviteProfile(state, invite.username, invite.profile.id)));
	if (!invite.qrValue) return null;
	const avatar = isClan ? image : user ? user.avatar_url : invite.profile.avatar;
	const clanLabel = t('modal.clanInvite');

	return (
		<a href={invite.qrValue} target="_blank" rel="noopener noreferrer" className="flex w-full justify-center">
			<ProfileQrCard
				value={invite.qrValue}
				userId={user?.id}
				displayName={isClan ? title || clanLabel : (user ? user.display_name : invite.profile.name) || invite.username}
				username={isClan ? undefined : invite.username}
				avatarUrl={safeQrAvatarUrl(avatar)}
				subtitle={isClan ? (memberCount ? t('acceptModal.memberCount', { count: memberCount }) : clanLabel) : undefined}
				qrLabel={isClan ? clanLabel : undefined}
			/>
		</a>
	);
}
