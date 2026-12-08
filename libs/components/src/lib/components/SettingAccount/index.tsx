import { useAuth } from '@mezon/core';
import { accountActions, authActions, selectRegisteringStatus, useAppDispatch } from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { createImgproxyUrl, generateE2eId } from '@mezon/utils';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { AvatarImage } from '../AvatarImage/AvatarImage';
import { ProNameBadge, UserAvatarFrame } from '../ProfileBadges';
import { getColorAverageFromURL } from '../SettingProfile/AverageColor';
import QrProfile from './QrProfile';
import SetEmail from './SettingEmail';
import SetPassword from './SettingPassword';
import SettingPhone from './SettingPhone';

type SettingAccountProps = {
	onSettingProfile: (value: string) => void;
	menuIsOpen: boolean;
};

const SettingAccount = ({ onSettingProfile }: SettingAccountProps) => {
	const dispatch = useAppDispatch();
	const { userProfile } = useAuth();
	const { t } = useTranslation('accountSetting');
	const urlImg = userProfile?.user?.avatar_url;
	const checkUrl = urlImg === undefined || urlImg === '';
	const isLoadingUpdatePassword = useSelector(selectRegisteringStatus);
	const [color, setColor] = useState<string>('');

	const qrCodeProfile = useMemo(() => {
		const qrData = {
			id: userProfile?.user?.id || '',
			name: userProfile?.user?.display_name || userProfile?.user?.username || '',
			avatar: userProfile?.user?.avatar_url || ''
		};
		const endcodeData = btoa(encodeURIComponent(JSON.stringify(qrData)));
		const qrDataLink = `https://mezon.ai/chat/${userProfile?.user?.username}?data=${endcodeData}`;

		return qrDataLink;
	}, [userProfile]);

	const handleClick = () => {
		onSettingProfile('Profiles');
	};

	useEffect(() => {
		const getColor = async () => {
			if (!checkUrl) {
				const colorImg = await getColorAverageFromURL(urlImg);
				if (colorImg) setColor(colorImg);
			}
		};

		getColor();
	}, [checkUrl, urlImg]);

	const email = userProfile?.email;

	const [openSetPassWordModal, closeSetPasswordModal] = useModal(() => {
		return (
			<SetPassword
				onClose={closeSetPasswordModal}
				isLoading={isLoadingUpdatePassword}
				initialEmail={email}
				onSubmit={async (data) => {
					const result = await dispatch(authActions.registrationPassword(data));
					if (result?.payload) {
						dispatch(accountActions.setPasswordSetted(true));
						closeSetPasswordModal();
					}
				}}
				hasPassword={!!userProfile?.password_setted}
			/>
		);
	}, [email, isLoadingUpdatePassword, userProfile?.password_setted]);

	const [openQR, closeQR] = useModal(() => {
		return <QrProfile onClose={closeQR} qrData={qrCodeProfile} />;
	}, [qrCodeProfile]);

	const [openSetPhoneModal, closeSetPhoneModal] = useModal(() => {
		return <SettingPhone onClose={closeSetPhoneModal} />;
	}, [isLoadingUpdatePassword]);

	const handleOpenSetPassword = () => {
		openSetPassWordModal();
	};

	const handleOpenSetEmail = () => {
		openSetEmail();
	};
	const [openSetEmail, closeSetEmail] = useModal(() => {
		return <SetEmail onClose={closeSetEmail} />;
	}, []);
	return (
		<div className="w-full min-w-0 flex flex-col text-theme-primary text-sm">
			<h1 className="text-xl font-semibold tracking-tight text-theme-primary-active mb-6">{t('myAccount')}</h1>
			<div className="w-full rounded-xl overflow-hidden border border-theme-primary bg-theme-setting-nav [box-shadow:var(--mz-shadow-card,0_4px_16px_rgba(0,0,0,0.08))]">
				<div style={{ background: color || 'var(--mz-accent, var(--button-theme-primary))' }} className="h-[104px]" />
				<div className="flex flex-col sbm:flex-row sbm:items-end justify-between gap-4 px-5 pb-5 -mt-10 relative">
					<div className="flex items-end gap-4 min-w-0" data-e2e={generateE2eId(`user_setting.account.info`)}>
						<div className="shrink-0">
							<UserAvatarFrame userId={userProfile?.user?.id}>
								<AvatarImage
									alt={userProfile?.user?.username || ''}
									username={userProfile?.user?.username}
									className="w-[88px] h-[88px] rounded-full border-[5px] border-solid border-[var(--mz-side,var(--theme-setting-nav))] object-cover"
									srcImgProxy={createImgproxyUrl(urlImg ?? '', { width: 300, height: 300, resizeType: 'fill-down' })}
									src={urlImg}
									classNameText="!text-4xl"
								/>
							</UserAvatarFrame>
						</div>
						<div className="flex flex-col min-w-0 pb-1">
							<div className="flex items-center font-semibold text-lg text-theme-primary-active min-w-0">
								<span className="truncate">{userProfile?.user?.display_name || userProfile?.user?.username}</span>
								<ProNameBadge userId={userProfile?.user?.id} compact={false} className="ml-1.5 shrink-0" />
							</div>
							{userProfile?.user?.username && <span className="text-xs text-theme-muted truncate">@{userProfile.user.username}</span>}
						</div>
					</div>
					<div className="flex items-center gap-2 shrink-0 sbm:pb-1">
						<button
							type="button"
							onClick={openQR}
							aria-label={t('qrProfile.title', { defaultValue: 'QR Code' })}
							className="h-9 w-9 shrink-0 flex items-center justify-center rounded-lg cursor-pointer border border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active transition-colors"
						>
							<MezonIcon icon={MzIcons20.mzQr} className="text-[var(--mz-icon-selected,var(--text-secondary))]" />
						</button>
						<button
							type="button"
							className="h-9 px-4 inline-flex items-center justify-center btn-primary btn-primary-hover rounded-lg cursor-pointer text-sm font-medium whitespace-nowrap transition-colors"
							onClick={handleClick}
							data-e2e={generateE2eId(`user_setting.account.edit_profile`)}
						>
							{t('editUserProfile')}
						</button>
					</div>
				</div>
				<div className="rounded-xl bg-theme-setting-primary border border-theme-primary mx-5 mb-5 divide-y divide-[var(--border-theme-primary)] overflow-hidden">
					<div className="flex justify-between items-center gap-4 p-4">
						<div className="min-w-0">
							<h4 className="uppercase font-semibold text-[11px] tracking-wider text-theme-muted mb-0.5">{t('displayName')}</h4>
							<p className="text-theme-primary-active font-medium truncate">{userProfile?.user?.display_name || t('noDisplayName')}</p>
						</div>
						<button
							type="button"
							className="h-8 shrink-0 px-4 rounded-lg cursor-pointer border border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active text-xs font-medium whitespace-nowrap transition-colors"
							onClick={handleClick}
							data-e2e={generateE2eId(`user_setting.account.edit_display_name`)}
						>
							{t('edit')}
						</button>
					</div>
					<div className="flex justify-between items-center gap-4 p-4">
						<div className="min-w-0">
							<h4 className="uppercase font-semibold text-[11px] tracking-wider text-theme-muted mb-0.5">{t('username')}</h4>
							<p className="text-theme-primary-active font-medium truncate">{userProfile?.user?.username}</p>
						</div>
					</div>
					<div className="flex justify-between items-center gap-4 p-4">
						<div className="min-w-0">
							<h4 className="uppercase font-semibold text-[11px] tracking-wider text-theme-muted mb-0.5">{t('email')}</h4>
							<p className="text-theme-primary-active font-medium truncate">
								{userProfile?.email ? `***************@${userProfile.email.split('@')[1] || ''}` : t('email')}
							</p>
						</div>
						{!userProfile?.email ? (
							<button
								type="button"
								className="h-8 shrink-0 px-4 rounded-lg cursor-pointer border border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active text-xs font-medium whitespace-nowrap transition-colors"
								onClick={handleOpenSetEmail}
								data-e2e={generateE2eId(`user_setting.account.set_email`)}
							>
								{t('setEmail')}
							</button>
						) : null}
					</div>
					<div className="flex justify-between items-center gap-4 p-4">
						<div className="min-w-0">
							<h4 className="uppercase font-semibold text-[11px] tracking-wider text-theme-muted mb-0.5">{t('password')}</h4>
							<p className="text-theme-primary-active font-medium">{userProfile?.password_setted ? '*********' : t('password')}</p>
						</div>
						<button
							type="button"
							className="h-8 shrink-0 px-4 rounded-lg cursor-pointer border border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active text-xs font-medium whitespace-nowrap transition-colors"
							onClick={handleOpenSetPassword}
							data-e2e={generateE2eId(`user_setting.account.set_password`)}
						>
							{t('setPassword')}
						</button>
					</div>
					<div className="flex justify-between items-center gap-4 p-4">
						<div className="min-w-0">
							<h4 className="uppercase font-semibold text-[11px] tracking-wider text-theme-muted mb-0.5">{t('phoneNumber')}</h4>
							<p className="text-theme-primary-active font-medium">
								{userProfile?.user?.phone_number ? `********${userProfile?.user?.phone_number.slice(-4)}` : t('phoneNumber')}
							</p>
						</div>
						<button
							type="button"
							className="h-8 shrink-0 px-4 rounded-lg cursor-pointer border border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active text-xs font-medium whitespace-nowrap transition-colors"
							onClick={openSetPhoneModal}
						>
							{t('setPhoneNumber')}
						</button>
					</div>
				</div>
			</div>
		</div>
	);
};

export default SettingAccount;
