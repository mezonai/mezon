import { mezonAppIcon } from '@mezon/assets';
import { ProNameBadge, UserAvatarFrame } from '@mezon/components';
import { useAuth } from '@mezon/core';
import { checkMutableRelationship, selectAddFriendRequestLoading, sendRequestAddFriend, useAppDispatch } from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20, SpinningIcon } from '@mezon/ui';
import { createImgproxyUrl, decodeChatInviteData, normalizeChatInviteBase64 } from '@mezon/utils';
import type { ApiIsFollowerResponse } from 'mezon-js';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import QRCode from 'react-qr-code';
import { useSelector } from 'react-redux';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import { isMobileBrowser, openAppDeeplink } from '../../utils/deeplink';

const DEFAULT_LOGO = mezonAppIcon;
const QR_SIZE = 175;
const LOGO_SIZE = 36;

enum ErrorTypeMutable {
	NOT_MUTABLE = 'not_mutable',
	MUTABLE = 'mutable'
}

export default function AddFriendPage() {
	const { t } = useTranslation('common');
	const [searchParams] = useSearchParams();
	const { username } = useParams();
	const data = searchParams.get('data');
	const { userProfile } = useAuth();
	const [error, setError] = useState<ErrorTypeMutable | null>(null);
	const [loading, setLoading] = useState(true);
	const dataEncode = useMemo(() => decodeChatInviteData(data), [data]);
	const normalizedData = useMemo(() => (data ? normalizeChatInviteBase64(data) : data), [data]);

	const profilePath = useMemo(() => {
		const query = normalizedData ? `?data=${encodeURIComponent(normalizedData)}` : '';
		return `chat/${encodeURIComponent(username || '')}${query}`;
	}, [username, normalizedData]);
	const qrValue = `${process.env.NX_CHAT_APP_REDIRECT_URI || window.location.origin}/${profilePath}`;

	const dispatch = useAppDispatch();
	const navigate = useNavigate();
	const isAddingFriend = useSelector(selectAddFriendRequestLoading);

	useEffect(() => {
		const fetchData = async () => {
			if (!username || !userProfile?.user?.id) return;
			try {
				const result: ApiIsFollowerResponse = await dispatch(checkMutableRelationship({ userId: dataEncode?.id || username || '' })).unwrap();

				if (result.is_follower) {
					toast.success(t('invite.canChatNow'));
					setError(ErrorTypeMutable.MUTABLE);
				} else if (dataEncode?.id) {
					setError(ErrorTypeMutable.NOT_MUTABLE);
				}
				setLoading(false);
			} catch (error) {
				setLoading(false);
				console.error('Error:', error);
			}
		};
		if (dataEncode?.id || username) {
			fetchData();
		} else {
			setLoading(false);
		}
	}, [dispatch, dataEncode?.id, userProfile]);

	const navigateDeeplinkMobile = () => {
		if (isMobileBrowser() && username) {
			openAppDeeplink(`invite/${profilePath}`);
		}
	};

	useEffect(() => {
		navigateDeeplinkMobile();
	}, []);

	const handleAddFriend = async () => {
		if (!userProfile?.user?.id || !username || isAddingFriend) return;

		await dispatch(
			sendRequestAddFriend({
				usernames: username
			})
		);
		navigate('/chat/direct/friends');
	};

	const displayName = dataEncode?.name || username || '';
	const avatarUrl = dataEncode?.avatar || '';
	const initials = (username || displayName || 'U').charAt(0).toUpperCase();

	return (
		<div className="bg-theme-primary text-theme-primary h-screen w-screen overflow-hidden flex items-center justify-center relative select-none">
			<div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,color-mix(in_srgb,var(--mz-accent,#5265ec)_22%,transparent),transparent_55%),radial-gradient(ellipse_at_bottom_right,color-mix(in_srgb,var(--mz-orbit,#8b5cf6)_18%,transparent),transparent_55%)]" />
			<div
				className="absolute inset-0 opacity-[0.04] pointer-events-none"
				style={{ backgroundImage: 'radial-gradient(circle, currentColor 1px, transparent 1px)', backgroundSize: '32px 32px' }}
			/>

			<div className="relative z-10 w-full max-w-[380px] mx-4 flex flex-col items-center">
				<div className="mz-glass-modal w-full bg-theme-setting-primary border border-theme-primary rounded-2xl shadow-2xl overflow-hidden flex flex-col items-center">
					{username && (
						<>
							<div className="w-full flex flex-col items-center px-6 pt-6 pb-3 text-center">
								<div className="flex items-center gap-2.5">
									<UserAvatarFrame userId={dataEncode?.id}>
										{avatarUrl ? (
											<img
												src={createImgproxyUrl(avatarUrl, { width: 100, height: 100, resizeType: 'fill-down' })}
												alt={displayName}
												className="w-8 h-8 rounded-full border-2 border-[var(--mz-accent,var(--button-theme-primary))] object-cover"
											/>
										) : (
											<div className="w-8 h-8 rounded-full border-2 border-theme-primary bg-button-primary flex items-center justify-center font-bold text-xs text-white">
												{initials}
											</div>
										)}
									</UserAvatarFrame>
									<div className="flex items-center min-w-0">
										<h2 className="text-lg font-bold text-theme-primary-active tracking-tight uppercase line-clamp-1">{displayName}</h2>
										<ProNameBadge userId={dataEncode?.id} className="ml-1" />
									</div>
								</div>

								{dataEncode?.name && username && (
									<div className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-theme-setting-nav border border-theme-primary">
										<span className="text-[var(--mz-link,var(--color-theme-link))] text-xs font-semibold">@{username}</span>
									</div>
								)}
							</div>

							<div className="px-6 w-full flex flex-col items-center">
								<div
									className="relative rounded-2xl bg-white px-[30px] py-2 flex flex-col items-center shadow-2xl"
									style={{
										boxShadow: '0 20px 40px -15px rgba(0,0,0,0.45), 0 0 25px rgba(99,102,241,0.18)'
									}}
								>
									<div className="flex items-center justify-between w-full pb-2 border-b border-slate-100 mb-2 px-0.5">
										<div className="flex items-center gap-1.5">
											<img src={DEFAULT_LOGO} className="w-4 h-4 object-contain rounded-md" alt="Mezon Logo" />
											<span className="font-extrabold text-xs tracking-wider text-slate-800">MEZON</span>
										</div>
										<span className="text-[9px] font-bold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded-full uppercase tracking-wider">
											Profile QR
										</span>
									</div>

									<div className="relative flex items-center justify-center bg-white" style={{ width: QR_SIZE, height: QR_SIZE }}>
										<QRCode
											level="L"
											value={qrValue}
											size={QR_SIZE}
											style={{ width: '100%', height: '100%' }}
											bgColor="#ffffff"
											fgColor="#0f172a"
										/>

										<div
											className="absolute rounded-xl overflow-hidden flex items-center justify-center bg-white shadow-md"
											style={{
												width: LOGO_SIZE,
												height: LOGO_SIZE,
												top: '50%',
												left: '50%',
												transform: 'translate(-50%, -50%)',
												padding: 2,
												border: '2px solid #ffffff',
												boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
											}}
										>
											{avatarUrl ? (
												<img
													src={createImgproxyUrl(avatarUrl, { width: 100, height: 100, resizeType: 'fill-down' })}
													className="w-full h-full object-cover rounded-lg pointer-events-none"
													alt="Center Logo"
												/>
											) : (
												<div className="w-full h-full rounded-lg bg-indigo-600 flex items-center justify-center font-bold text-white text-xs select-none">
													{initials}
												</div>
											)}
										</div>
									</div>

									<div className="flex items-center justify-center w-full pt-1.5 mt-2 border-t border-slate-100 px-0.5">
										<div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-100">
											<MezonIcon icon={MzIcons16.mzVerified} className="text-[#2563eb] shrink-0" />
											<span className="text-[9px] font-bold tracking-wider text-indigo-600 uppercase">VERIFIED BY MEZON</span>
										</div>
									</div>
								</div>
							</div>
						</>
					)}

					<div className="w-full px-6 pt-5 pb-6">
						{loading ? (
							<div className="flex flex-col items-center gap-2.5 py-2">
								<SpinningIcon icon={MzIcons20.mzSpinner} />
								<p className="text-xs text-theme-muted">{t('invite.verifyWait')}</p>
							</div>
						) : (
							!!userProfile && (
								<div className="flex flex-col gap-3 w-full">
									{error === ErrorTypeMutable.NOT_MUTABLE && (
										<button
											onClick={handleAddFriend}
											disabled={isAddingFriend}
											className="w-full py-3 px-6 btn-primary btn-primary-hover text-white font-semibold rounded-2xl transition-all duration-200 shadow-lg active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer text-sm"
										>
											{t('invite.addFriend')}
										</button>
									)}
								</div>
							)
						)}
					</div>
				</div>

				<div className="flex items-center justify-center gap-2 mt-6 opacity-60">
					<img src={DEFAULT_LOGO} alt="Mezon" className="w-4 h-4 object-contain rounded" />
					<span className="text-xs text-theme-muted font-medium tracking-wider uppercase">mezon.ai</span>
				</div>
			</div>
		</div>
	);
}
