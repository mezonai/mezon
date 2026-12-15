import { useAuth } from '@mezon/core';
import { accountActions, authActions, selectRegisteringStatus, useAppDispatch } from '@mezon/store';
import { MezonIcon, MzIcons24 } from '@mezon/ui';
import { createImgproxyUrl, generateE2eId } from '@mezon/utils';
import type { CSSProperties } from 'react';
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

const isLuminousGlassBannerColor = (hex: string): boolean => {
	const normalized = hex.trim().replace(/^#/, '');
	const full =
		normalized.length === 3
			? normalized
					.split('')
					.map((ch) => ch + ch)
					.join('')
			: normalized;
	if (!/^[0-9a-fA-F]{6}$/.test(full)) return false;
	const r = parseInt(full.slice(0, 2), 16);
	const g = parseInt(full.slice(2, 4), 16);
	const b = parseInt(full.slice(4, 6), 16);
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const chroma = max - min;
	return max >= 84 && (chroma >= 28 || max >= 150);
};

const SettingAccount = ({ onSettingProfile, menuIsOpen }: SettingAccountProps) => {
	const dispatch = useAppDispatch();
	const { userProfile } = useAuth();
	const { t } = useTranslation('accountSetting');
	const urlImg = userProfile?.user?.avatar_url;
	const checkUrl = urlImg === undefined || urlImg === '';
	const isLoadingUpdatePassword = useSelector(selectRegisteringStatus);
	const [color, setColor] = useState<string>('#323232');
	const [hasAvatarColor, setHasAvatarColor] = useState<boolean>(false);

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
		let active = true;
		const getColor = async () => {
			if (!checkUrl) {
				const colorImg = await getColorAverageFromURL(urlImg);
				if (active) {
					if (colorImg) {
						setColor(colorImg);
						setHasAvatarColor(isLuminousGlassBannerColor(colorImg));
					} else {
						setColor('#323232');
						setHasAvatarColor(false);
					}
				}
			} else {
				setColor('#323232');
				setHasAvatarColor(false);
			}
		};

		getColor();
		return () => {
			active = false;
		};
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
		<div
			className={`overflow-y-auto flex flex-col flex-1 shrink min-w-0 w-full pt-[94px] pb-7 pr-[10px] sbm:pl-5 md:pl-8 lg:pl-[40px] pl-[10px] overflow-x-hidden ${menuIsOpen === true ? 'lg:min-w-[700px]' : ''} 2xl:min-w-[900px] max-w-[740px] hide-scrollbar text-sm`}
		>
			<h1 className="text-xl font-semibold tracking-wider text-theme-primary-active  mb-8">{t('myAccount')}</h1>
			<div className="mz-account-card relative w-full rounded-lg bg-theme-setting-nav">
				<div
					style={{ backgroundColor: color, '--mz-account-banner-color': color } as CSSProperties}
					data-mz-banner-fallback={hasAvatarColor ? undefined : 'true'}
					className="mz-account-banner relative h-[100px] rounded-t-lg overflow-hidden"
				></div>
				<div className="flex justify-between gap-3 relative -top-5 px-4 flex-col lg:flex-row lg:items-center">
					<div className="flex items-center gap-x-4 min-w-0" data-e2e={generateE2eId(`user_setting.account.info`)}>
						<UserAvatarFrame userId={userProfile?.user?.id}>
							<AvatarImage
								alt={userProfile?.user?.username || ''}
								username={userProfile?.user?.username}
								className="w-[90px] h-[90px] xl:w-[100px] xl:h-[100px] shrink-0 rounded-[50px] border-[6px] border-solid border-user object-cover"
								srcImgProxy={createImgproxyUrl(urlImg ?? '', { width: 300, height: 300, resizeType: 'fill-down' })}
								src={urlImg}
								classNameText="!text-5xl"
							/>
						</UserAvatarFrame>
						<div className="flex items-center font-semibold text-lg min-w-0 break-words">
							{userProfile?.user?.display_name}
							<ProNameBadge userId={userProfile?.user?.id} className="ml-1 shrink-0" />
						</div>
					</div>
					<div className="flex gap-2 shrink-0 flex-wrap">
						<div
							onClick={openQR}
							className="mz-account-qr-btn flex items-center justify-center p-2 bg-white mt-4 lg:mt-8 h-fit rounded-md cursor-pointer"
						>
							<MezonIcon icon={MzIcons24.mzQr} className="text-black" />
						</div>
						<div
							className="mt-4 lg:mt-8 btn-primary btn-primary-hover h-fit px-4 py-2 rounded-lg cursor-pointer w-fit text-center whitespace-nowrap"
							onClick={handleClick}
							data-e2e={generateE2eId(`user_setting.account.edit_profile`)}
						>
							{t('editUserProfile')}
						</div>
					</div>
				</div>
				<div className="mz-account-section relative rounded-md bg-theme-setting-primary shadow  m-4 p-4">
					<div className="flex justify-between items-center mb-4">
						<div>
							<h4 className="uppercase font-bold text-xs  mb-1">{t('displayName')}</h4>
							<p>{userProfile?.user?.display_name || t('noDisplayName')}</p>
						</div>
						<div
							className="mz-glass-pill-btn h-fit rounded-lg px-6 py-1 cursor-pointer border-theme-primary bg-theme-input text-theme-primary-hover bg-secondary-button-hover"
							onClick={handleClick}
							data-e2e={generateE2eId(`user_setting.account.edit_display_name`)}
						>
							{t('edit')}
						</div>
					</div>
					<div className="flex justify-between items-center">
						<div>
							<h4 className="uppercase font-bold text-xs  mb-1">{t('username')}</h4>
							<p>{userProfile?.user?.username}</p>
						</div>
					</div>
				</div>
				<div className="mz-account-section relative rounded-md bg-theme-setting-primary shadow  m-4 p-4">
					<div className="flex justify-between items-center">
						<div>
							<h4 className="uppercase font-bold text-xs mb-1">{t('email')}</h4>
							<p>{userProfile?.email ? `***************@${userProfile.email.split('@')[1] || ''}` : t('email')}</p>
						</div>
						{!userProfile?.email ? (
							<div
								className="mz-glass-pill-btn h-fit rounded-lg px-6 py-1 cursor-pointer border-theme-primary bg-theme-input text-theme-primary-hover bg-secondary-button-hover "
								onClick={handleOpenSetEmail}
								data-e2e={generateE2eId(`user_setting.account.set_email`)}
							>
								{t('setEmail')}
							</div>
						) : null}
					</div>
				</div>
				<div className="mz-account-section relative rounded-md bg-theme-setting-primary shadow  m-4 p-4">
					<div className="flex justify-between items-center">
						<div>
							<h4 className="uppercase font-bold text-xs mb-1">{t('password')}</h4>
							<p>{userProfile?.password_setted ? '*********' : t('password')}</p>
						</div>
						<div
							className="mz-glass-pill-btn h-fit rounded-lg px-6 py-1 cursor-pointer border-theme-primary bg-theme-input text-theme-primary-hover bg-secondary-button-hover "
							onClick={handleOpenSetPassword}
							data-e2e={generateE2eId(`user_setting.account.set_password`)}
						>
							{t('setPassword')}
						</div>
					</div>
				</div>

				<div className="mz-account-section relative rounded-md bg-theme-setting-primary shadow  m-4 p-4">
					<div className="flex justify-between items-center">
						<div>
							<h4 className="uppercase font-bold text-xs mb-1">{t('phoneNumber')}</h4>
							<p>{userProfile?.user?.phone_number ? `********${userProfile?.user?.phone_number.slice(-4)}` : t('phoneNumber')}</p>
						</div>
						<div
							className="mz-glass-pill-btn h-fit rounded-lg px-6 py-1 cursor-pointer border-theme-primary bg-theme-input text-theme-primary-hover bg-secondary-button-hover "
							onClick={openSetPhoneModal}
						>
							{t('setPhoneNumber')}
						</div>
					</div>
				</div>
			</div>
		</div>
	);
};

export default SettingAccount;
