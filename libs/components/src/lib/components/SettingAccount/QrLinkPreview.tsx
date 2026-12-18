import type { MezonInviteLink } from '@mezon/utils';
import { isHttpOrHttpsUrl } from '@mezon/utils';
import { useTranslation } from 'react-i18next';
import { ProfileQrCard } from './ProfileQrCard';

type QrLinkPreviewProps = {
	invite: MezonInviteLink;
	title?: string;
	image?: string;
	memberCount?: number;
};

export function QrLinkPreview({ invite, title, image, memberCount }: QrLinkPreviewProps) {
	const { t } = useTranslation('invitation');
	if (!invite.qrValue) return null;
	const isClan = invite.kind === 'clan';
	const avatar = isClan ? image : invite.profile.avatar;
	const clanLabel = t('modal.clanInvite');

	return (
		<a href={invite.qrValue} target="_blank" rel="noopener noreferrer" className="flex w-full justify-center">
			<ProfileQrCard
				value={invite.qrValue}
				userId={isClan ? undefined : invite.profile.id}
				displayName={isClan ? title || clanLabel : invite.profile.name || invite.username}
				username={isClan ? undefined : invite.username}
				avatarUrl={isHttpOrHttpsUrl(avatar) ? avatar : ''}
				subtitle={isClan ? (memberCount ? t('acceptModal.memberCount', { count: memberCount }) : clanLabel) : undefined}
				qrLabel={isClan ? clanLabel : undefined}
			/>
		</a>
	);
}
