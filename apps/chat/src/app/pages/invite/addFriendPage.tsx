import { mezonAppIcon } from '@mezon/assets';
import { ProfileQrCard } from '@mezon/components';
import { useAuth } from '@mezon/core';
import {
	checkMutableRelationship,
	selectAddFriendRequestLoading,
	selectInviteProfile,
	sendRequestAddFriend,
	useAppDispatch,
	type RootState
} from '@mezon/store';
import { MzIcons20, SpinningIcon } from '@mezon/ui';
import { buildProfileQrUrl, decodeChatInviteData, normalizeChatInviteBase64, safeQrAvatarUrl } from '@mezon/utils';
import type { ApiIsFollowerResponse } from 'mezon-js';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import { isMobileBrowser, openAppDeeplink } from '../../utils/deeplink';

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
	const profile = useMemo(() => decodeChatInviteData(data), [data]);
	const user = useSelector((state: RootState) => selectInviteProfile(state, username, profile?.id));

	const profilePath = useMemo(() => {
		const appData = data && normalizeChatInviteBase64(data);
		const query = appData ? `?data=${encodeURIComponent(appData)}` : '';
		return `chat/${encodeURIComponent(username || '')}${query}`;
	}, [username, data]);

	const qrValue = useMemo(() => {
		const origin = process.env.NX_CHAT_APP_REDIRECT_URI || window.location.origin;
		if (username && profile?.id) return buildProfileQrUrl(origin, username, profile);
		return `${origin}/${profilePath}`;
	}, [username, profile, profilePath]);

	const dispatch = useAppDispatch();
	const navigate = useNavigate();
	const isAddingFriend = useSelector(selectAddFriendRequestLoading);

	useEffect(() => {
		const fetchData = async () => {
			if (!username || !userProfile?.user?.id) return;
			try {
				const result: ApiIsFollowerResponse = await dispatch(checkMutableRelationship({ userId: profile?.id || username })).unwrap();

				if (result.is_follower) {
					toast.success(t('invite.canChatNow'));
					setError(ErrorTypeMutable.MUTABLE);
				} else if (profile?.id) {
					setError(ErrorTypeMutable.NOT_MUTABLE);
				}
				setLoading(false);
			} catch (error) {
				setLoading(false);
				console.error('Error:', error);
			}
		};
		if (profile?.id || username) {
			fetchData();
		} else {
			setLoading(false);
		}
	}, [dispatch, profile?.id, username, userProfile?.user?.id, t]);

	useEffect(() => {
		if (username && isMobileBrowser()) {
			openAppDeeplink(`invite/${profilePath}`);
		}
	}, [username, profilePath]);

	const handleAddFriend = async () => {
		if (!userProfile?.user?.id || !username || isAddingFriend) return;

		await dispatch(
			sendRequestAddFriend({
				usernames: username
			})
		);
		navigate('/chat/direct/friends');
	};

	const displayName = (user ? user.display_name : profile?.name) || username || '';
	const avatarUrl = safeQrAvatarUrl(user ? user.avatar_url : profile?.avatar);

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
						<div className="flex w-full justify-center px-6 pt-6">
							<ProfileQrCard
								value={qrValue}
								userId={user?.id}
								displayName={displayName}
								username={profile?.name ? username : undefined}
								avatarUrl={avatarUrl}
							/>
						</div>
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
					<img src={mezonAppIcon} alt="Mezon" className="w-4 h-4 object-contain rounded" />
					<span className="text-xs text-theme-muted font-medium tracking-wider uppercase">mezon.ai</span>
				</div>
			</div>
		</div>
	);
}
