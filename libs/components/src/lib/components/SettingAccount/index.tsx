import { useAuth } from '@mezon/core';
import { accountActions, authActions, selectRegisteringStatus, useAppDispatch } from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { createImgproxyUrl, generateE2eId } from '@mezon/utils';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { AvatarImage } from '../AvatarImage/AvatarImage';
import { ProNameBadge, UserAvatarFrame } from '../ProfileBadges';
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
	const isLoadingUpdatePassword = useSelector(selectRegisteringStatus);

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
		<div className="w-full min-w-0 flex flex-col gap-6 text-theme-primary text-sm">
			<div>
				<h1 className="text-xl font-semibold tracking-tight text-theme-primary-active">{t('myAccount')}</h1>
			</div>

			<div className="w-full rounded-xl bg-theme-setting-nav border border-[var(--border-color-primary)] px-5 py-4 flex flex-col sbm:flex-row sbm:items-center justify-between gap-4">
				<div className="flex items-center gap-4 min-w-0" data-e2e={generateE2eId(`user_setting.account.info`)}>
					<div className="shrink-0">
						<UserAvatarFrame userId={userProfile?.user?.id}>
							<AvatarImage
								alt={userProfile?.user?.username || ''}
								username={userProfile?.user?.username}
								className="w-16 h-16 rounded-full object-cover"
								srcImgProxy={createImgproxyUrl(urlImg ?? '', { width: 300, height: 300, resizeType: 'fill-down' })}
								src={urlImg}
								classNameText="!text-2xl"
							/>
						</UserAvatarFrame>
					</div>
					<div className="flex flex-col min-w-0 gap-0.5">
						<div className="flex items-center font-semibold text-base text-theme-primary-active min-w-0">
							<span className="truncate">{userProfile?.user?.display_name || userProfile?.user?.username}</span>
							<ProNameBadge userId={userProfile?.user?.id} compact={false} className="ml-2 shrink-0" />
						</div>
						{userProfile?.user?.username && <span className="text-xs text-theme-muted truncate">@{userProfile.user.username}</span>}
					</div>
				</div>
				<div className="flex items-center gap-2 shrink-0">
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

			<div className="w-full rounded-xl bg-theme-setting-nav border border-[var(--border-color-primary)] divide-y divide-[var(--border-color-primary)] overflow-hidden">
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
	);
};

export default SettingAccount;
