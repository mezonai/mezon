import { useInvite } from '@mezon/core';
import { useNavigate, useParams } from 'react-router-dom';

import {
	authActions,
	inviteActions,
	resolveAcceptedInvitePath,
	resolveClanInvitePath,
	selectInviteById,
	selectInviteLoadingById,
	selectIsInviteInvalidById,
	selectIsLogin,
	useAppDispatch
} from '@mezon/store';
import { MzIcons20, SpinningIcon } from '@mezon/ui';
import { createImgproxyUrl, generateE2eId, isChannelInvite, isRealClanId } from '@mezon/utils';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import { isMobileBrowser, openAppDeeplink } from '../../utils/deeplink';

export default function InvitePage() {
	const { t } = useTranslation('common');
	const { inviteId: inviteIdParam } = useParams();
	const selectInvite = useSelector(selectInviteById(inviteIdParam || ''));
	const inviteLoading = useSelector(selectInviteLoadingById(inviteIdParam || ''));
	const isInvalidInviteById = useSelector(selectIsInviteInvalidById(inviteIdParam || ''));
	const isInvalidInvite = isInvalidInviteById || Boolean(selectInvite?.expiry_time_seconds && selectInvite.expiry_time_seconds * 1000 < Date.now());
	const isInviteLoadError = !isInvalidInvite && !selectInvite && inviteLoading === 'error';
	const isInviteResolving = !isInvalidInvite && !isInviteLoadError && (inviteLoading === 'loading' || (!inviteLoading && !selectInvite));
	const navigate = useNavigate();
	const { inviteUser } = useInvite();
	const dispatch = useAppDispatch();
	const isLogin = useSelector(selectIsLogin);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [joinPending, setJoinPending] = useState(Boolean(selectInvite?.join_pending));

	useEffect(() => {
		setJoinPending(Boolean(selectInvite?.join_pending));
		setError(null);
	}, [inviteIdParam, selectInvite?.join_pending]);

	const clanId = useMemo(() => {
		return selectInvite?.clan_id || '0';
	}, [selectInvite]);

	const userJoined = useMemo(() => {
		return selectInvite?.user_joined && !isChannelInvite(selectInvite);
	}, [selectInvite]);

	const mountedRef = useRef(true);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);

	const joinChannel = async () => {
		if (inviteIdParam) {
			setLoading(true);
			setError(null);
			try {
				const res = await inviteUser(inviteIdParam);
				if (!mountedRef.current) return true;
				if (res?.join_pending) {
					setJoinPending(true);
					return true;
				}
				if (res?.clan_id && res.clan_id !== '0') {
					await new Promise((resolve) => setTimeout(resolve, 1000));
					if (!mountedRef.current) return true;
					const path = await dispatch(resolveAcceptedInvitePath({ invite: selectInvite, accepted: res })).unwrap();
					if (!mountedRef.current) return true;
					navigate(path);
				}
				return true;
			} catch (err) {
				if (!mountedRef.current) return true;
				setError(t('invite.failedToJoin'));
				return true;
			} finally {
				if (mountedRef.current) {
					setLoading(false);
				}
			}
		}
		return false;
	};

	const handleJoinChannel = async () => {
		if (!isLogin) {
			if (inviteIdParam) {
				dispatch(authActions.setRedirectUrl(`/invite/${inviteIdParam}`));
			}
			navigate('/mezon');
			return;
		}

		const result = await joinChannel();
		if (!mountedRef.current) return;
		handleBackNavigate();
		if (!result) {
			if (isMobileBrowser() && inviteIdParam) {
				openAppDeeplink(`invite/${encodeURIComponent(inviteIdParam)}`);
			}
			navigate(`/mezon`);
			return;
		}
	};

	const handleBackNavigate = () => {
		dispatch(inviteActions.setIsClickInvite(false));
	};

	const handleRetryLoadInvite = () => {
		if (inviteIdParam) {
			dispatch(inviteActions.getLinkInvite({ inviteId: inviteIdParam }));
		}
	};

	useEffect(() => {
		if (userJoined) {
			let cancelled = false;
			(async () => {
				const path = isRealClanId(clanId)
					? await dispatch(resolveClanInvitePath({ clanId })).unwrap()
					: `/chat/clans/${clanId}/member-safety`;
				if (cancelled) return;
				navigate(path);
				toast.info(t('invite.alreadyMember'));
			})();
			return () => {
				cancelled = true;
			};
		}
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				navigate(`/chat/direct/friends`);
			}
		};

		document.addEventListener('keydown', handleKeyDown);

		return () => {
			document.removeEventListener('keydown', handleKeyDown);
		};
	}, [userJoined, navigate, clanId, dispatch, t]);

	return (
		<div className="min-h-screen relative overflow-hidden flex items-center justify-center bg-cover bg-center bg-theme-primary p-4">
			<div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,color-mix(in_srgb,var(--mz-accent,#5265ec)_22%,transparent),transparent_55%),radial-gradient(ellipse_at_bottom_right,color-mix(in_srgb,var(--mz-orbit,#8b5cf6)_18%,transparent),transparent_55%)]" />
			<div className="mz-glass-modal relative z-10 bg-theme-setting-primary border-theme-primary text-theme-primary rounded-2xl p-6 w-full max-w-[440px] flex flex-col items-center shadow-xl">
				{isInviteResolving ? (
					<div className="w-full py-8 flex flex-col items-center gap-3">
						<SpinningIcon icon={MzIcons20.mzSpinner} />
						<p className="text-sm text-theme-muted">{t('invite.verifyWait')}</p>
					</div>
				) : isInvalidInvite ? (
					<div className="w-full text-center flex flex-col items-center gap-4">
						<h1 className="text-theme-primary-active text-2xl font-semibold">{t('firstJoinPopup.invitationInvalid')}</h1>
						<button
							type="button"
							onClick={() => navigate('/mezon', { state: { skipDesktopApp: true } })}
							className="text-white w-full py-[10px] text-base font-medium rounded-md btn-primary btn-primary-hover cursor-pointer"
						>
							{t('invite.backToMezon')}
						</button>
					</div>
				) : isInviteLoadError ? (
					<div className="w-full text-center flex flex-col items-center gap-3">
						<h1 className="text-theme-primary-active text-2xl font-semibold">{t('failedToLoad')}</h1>
						<p className="text-sm text-theme-muted">{t('errorBoundary.connectionFailed')}</p>
						<button
							type="button"
							onClick={handleRetryLoadInvite}
							className="text-white w-full py-[10px] text-base font-medium rounded-md btn-primary btn-primary-hover cursor-pointer"
						>
							{t('errorBoundary.reload')}
						</button>
						<button
							type="button"
							onClick={() => navigate('/mezon', { state: { skipDesktopApp: true } })}
							className="w-full py-[10px] text-base font-medium rounded-md border border-theme-primary text-theme-primary-active hover:bg-item-theme transition-colors cursor-pointer"
						>
							{t('invite.backToMezon')}
						</button>
					</div>
				) : (
					<>
						<div className="flex items-center justify-center mb-3">
							<div className="relative w-12 h-12 flex items-center justify-center">
								{selectInvite?.clan_logo ? (
									<img
										className="w-full h-full rounded-md object-cover"
										src={createImgproxyUrl(selectInvite.clan_logo, { width: 100, height: 100, resizeType: 'fill-down' })}
										alt=""
									/>
								) : (
									<div className="w-full h-full rounded-md bg-item-theme hover:[background:var(--bg-item-hover)] flex items-center justify-center text-theme-primary text-3xl font-medium select-none">
										{(selectInvite?.clan_name || 'M').charAt(0).toUpperCase()}
									</div>
								)}
							</div>
						</div>

						<div className="text-center mb-4 w-full">
							<p className="text-sm mb-1">{t('invite.invitedToJoin')}</p>
							<h1
								className="truncate text-theme-primary-active text-3xl font-medium mb-3 max-w-full"
								title={selectInvite?.clan_name || t('invite.defaultClanName')}
							>
								{selectInvite?.clan_name || t('invite.defaultClanName')}
							</h1>

							<div className="flex justify-center gap-5 text-sm">
								<div className="flex items-center justify-around w-fit gap-2 p-2 ">
									<div className="flex items-center">
										<div className="w-2 h-2 bg-green-500 rounded-full mr-2"></div>
										<span className="">
											{Number(selectInvite?.member_count || 1).toLocaleString()}{' '}
											{t('invite.member', { count: selectInvite?.member_count || 1 })}
										</span>
									</div>
								</div>
							</div>
						</div>

						{error && <div className="w-full text-center text-red-400 text-sm mb-2">{error}</div>}
						{joinPending ? (
							<div className="w-full flex flex-col items-center gap-3">
								<div className="w-full rounded-md border border-indigo-500/40 bg-indigo-500/10 px-4 py-3 text-center">
									<p className="text-sm font-semibold text-theme-primary-active">{t('invite.requestSentTitle')}</p>
									<p className="text-xs text-theme-primary mt-1">{t('invite.requestSentDesc')}</p>
								</div>
								<button
									type="button"
									onClick={() => navigate('/chat/direct/friends')}
									className="w-full py-[10px] text-base font-medium rounded-md border border-theme-primary text-theme-primary-active hover:bg-item-theme transition-colors"
								>
									{t('invite.backToMezon')}
								</button>
							</div>
						) : (
							<button
								onClick={handleJoinChannel}
								disabled={loading}
								className={`text-white w-full py-[10px] text-base font-medium rounded-md ${loading ? 'bg-gray-500 cursor-not-allowed' : 'btn-primary btn-primary-hover '}`}
								data-e2e={generateE2eId('acceptModal.button.acceptInvite')}
							>
								{loading ? t('invite.joining') : t('invite.acceptInvite')}
							</button>
						)}
					</>
				)}
			</div>
		</div>
	);
}
