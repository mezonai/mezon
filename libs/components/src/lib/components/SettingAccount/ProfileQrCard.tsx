import { mezonAppIcon } from '@mezon/assets';
import { createImgproxyUrl, toQrUrl } from '@mezon/utils';
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { AvatarImage } from '../AvatarImage/AvatarImage';
import { ProNameBadge, UserAvatarFrame } from '../ProfileBadges';
import { DottedQrCode } from './DottedQrCode';

export const QR_SIZE = 216;
export const LOGO_SIZE = 38;
export const AVATAR_SIZE = 64;
export const CARD_WIDTH = 312;

const LOGO_PERCENT = `${(LOGO_SIZE / QR_SIZE) * 100}%`;

type ProfileQrCardProps = {
	value: string;
	userId?: string;
	displayName: string;
	username?: string;
	subtitle?: string;
	qrLabel?: string;
	avatarUrl: string;
	qrRef?: Ref<HTMLDivElement>;
};

export function ProfileQrCard({
	value,
	userId,
	displayName,
	username,
	subtitle = username && `@${username}`,
	qrLabel,
	avatarUrl,
	qrRef
}: ProfileQrCardProps) {
	const { t } = useTranslation('profile');
	const avatarProxy = createImgproxyUrl(avatarUrl, { width: 160, height: 160, resizeType: 'fill-down' });
	const initial = (username || displayName).charAt(0).toUpperCase();

	return (
		<div
			className="flex w-full flex-col items-center rounded-2xl bg-white px-3 pb-8 text-center shadow-xl sm:px-5"
			style={{ maxWidth: CARD_WIDTH, marginTop: AVATAR_SIZE / 2 }}
		>
			<div style={{ marginTop: -AVATAR_SIZE / 2, width: AVATAR_SIZE, height: AVATAR_SIZE }}>
				<UserAvatarFrame userId={userId}>
					{avatarUrl ? (
						<AvatarImage
							alt={displayName}
							username={username}
							src={avatarUrl}
							srcImgProxy={avatarProxy}
							className="rounded-full border-[3px] border-white bg-white object-cover"
							style={{ width: AVATAR_SIZE, height: AVATAR_SIZE }}
						/>
					) : (
						<div
							className="grid place-items-center rounded-full border-[3px] border-white bg-indigo-600 text-xl font-bold text-white"
							style={{ width: AVATAR_SIZE, height: AVATAR_SIZE }}
						>
							{initial}
						</div>
					)}
				</UserAvatarFrame>
			</div>

			<div className="mt-3 flex max-w-full items-center justify-center gap-1">
				<h2 className="truncate text-lg font-bold leading-6 text-slate-900">{displayName}</h2>
				{userId && <ProNameBadge userId={userId} />}
			</div>
			{subtitle && <p className="max-w-full truncate text-sm leading-5 text-slate-500">{subtitle}</p>}

			<div ref={qrRef} className="relative mt-7 grid aspect-square w-full place-items-center" style={{ maxWidth: QR_SIZE }}>
				<DottedQrCode value={toQrUrl(value)} size={QR_SIZE} label={qrLabel || t('qr_profile')} />
				<div
					className="absolute overflow-hidden rounded-lg border-2 border-white bg-white"
					style={{ width: LOGO_PERCENT, height: LOGO_PERCENT }}
				>
					<img src={mezonAppIcon} alt="Mezon" className="size-full object-cover" />
				</div>
			</div>
		</div>
	);
}
