import { useInvite } from '@mezon/core';
import {
	clansActions,
	inviteActions,
	referencesActions,
	selectCurrentChannelId,
	selectCurrentDmId,
	selectOgpPreview,
	useAppDispatch
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import type { IInvite } from '@mezon/utils';
import { createImgproxyUrl, isTikTokLink, isYouTubeLink, parseMezonInviteUrl, safeQrAvatarUrl } from '@mezon/utils';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { useFetchClanBanner } from '../../hooks';
import { QrLinkPreview } from '../SettingAccount/QrLinkPreview';
import type { InviteBannerData, PreviewData } from './types';

type PreviewOgpProps = {
	contextId?: string;
};

function PreviewOgp({ contextId }: PreviewOgpProps) {
	const { t } = useTranslation('linkMessageInvite');
	const ogpLink = useSelector(selectOgpPreview);
	const inviteLink = useMemo(() => parseMezonInviteUrl(ogpLink?.url), [ogpLink?.url]);
	const currentChannelId = useSelector(selectCurrentChannelId);
	const currentDmId = useSelector(selectCurrentDmId);
	const dispatch = useAppDispatch();
	const navigate = useNavigate();
	const { inviteUser } = useInvite();
	const [loading, setLoading] = useState(false);
	const joiningRef = useRef(false);
	const [joiningInvite, setJoiningInvite] = useState(false);
	const [joinPending, setJoinPending] = useState(false);

	const [data, setData] = useState<PreviewData | null>(null);
	const { fetchClanBannerById } = useFetchClanBanner();

	const resolveInviteBanner = useCallback((invite: InviteBannerData | IInvite | null | undefined): string => {
		const b = invite && typeof invite === 'object' ? (invite as InviteBannerData) : null;
		return b?.banner || b?.clan_banner || '';
	}, []);

	useEffect(() => {
		setJoinPending(false);
		if (!ogpLink || !ogpLink.url) {
			setData(null);
			dispatch(referencesActions.clearOgpData());
			setLoading(false);
			return;
		}

		if (inviteLink?.kind === 'profile') {
			const { username, profile } = inviteLink;
			const preview = { title: profile.name || username, description: `@${username}`, image: safeQrAvatarUrl(profile.avatar), type: 'profile' };
			setData(preview);
			dispatch(referencesActions.setOgpData({ ...ogpLink, ...preview }));
			return;
		}

		const isSocialMediaLink = isYouTubeLink(ogpLink.url) || isTikTokLink(ogpLink.url);
		if (isSocialMediaLink) {
			setData(null);
			dispatch(referencesActions.clearOgpData());
			setLoading(false);
			return;
		}

		setData(null);
		dispatch(referencesActions.setOgpData(null));
		const controller = new AbortController();
		const { signal } = controller;

		const previewDelay = inviteLink?.qrValue ? 0 : 300;
		const timeoutId = setTimeout(async () => {
			try {
				let previewData: PreviewData;

				if (inviteLink?.kind === 'clan') {
					const resultAction = await dispatch(inviteActions.getLinkInvite({ inviteId: inviteLink.inviteId }));
					if (signal.aborted || !resultAction?.payload || resultAction.meta.requestStatus === 'rejected') {
						setLoading(false);
						return;
					}
					const invite = resultAction.payload as IInvite;
					let resolvedBanner = resolveInviteBanner(invite);
					if (!inviteLink.qrValue && !resolvedBanner && invite?.clan_id) {
						resolvedBanner = await fetchClanBannerById(invite.clan_id);
					}
					previewData = {
						title: invite?.clan_name || t('unknownClan'),
						description: t('memberCount', { count: Number(invite?.member_count || 0) }),
						image: inviteLink.qrValue ? safeQrAvatarUrl(invite.clan_logo) : invite.clan_logo || '',
						banner: resolvedBanner,
						is_community: Boolean((invite as InviteBannerData)?.is_community),
						type: 'invite',
						clan_id: invite?.clan_id,
						member_count: invite?.member_count
					};
				} else {
					const res = await fetch(`${process.env.NX_OGP_URL}`, {
						method: 'POST',
						headers: {
							'Content-Type': 'application/json'
						},
						body: JSON.stringify({
							url: ogpLink.url
						}),
						signal
					});

					if (!res.ok) {
						setLoading(false);
						return;
					}
					previewData = await res.json();
				}
				if (signal.aborted) return;
				setData(previewData);
				setLoading(false);
				dispatch(
					referencesActions.setOgpData({
						...ogpLink,
						image: previewData?.image || '',
						title: previewData?.title || '',
						description: previewData?.description || '',
						type: previewData?.type || '',
						member_count: previewData?.member_count,
						clan_id: previewData?.clan_id,
						banner: previewData?.banner,
						is_community: previewData?.is_community
					})
				);
			} catch (error: unknown) {
				if (error instanceof Error && error.name === 'AbortError') {
					console.warn('Fetch OGP aborted');
					return;
				}
				console.error('Fetch OGP failed:', error);
				setLoading(false);
			}
		}, previewDelay);

		return () => {
			clearTimeout(timeoutId);
			controller.abort();
		};
	}, [dispatch, fetchClanBannerById, inviteLink, ogpLink, resolveInviteBanner, t]);

	const clearOgpData = useCallback(() => {
		dispatch(referencesActions.clearOgpData());
	}, [dispatch]);

	const handleJoinInvite = useCallback(async () => {
		if (joiningRef.current) return;

		const inviteId = inviteLink?.kind === 'clan' ? inviteLink.inviteId : undefined;

		if (!inviteId) {
			toast.error(t('invalidInviteLink'));
			return;
		}

		joiningRef.current = true;
		setJoiningInvite(true);
		try {
			const result = await inviteUser(inviteId);
			if (result?.join_pending) {
				setJoinPending(true);
				toast.info(t('requestSentDesc'));
				return;
			}
			if (result?.channel_id && result?.clan_id) {
				dispatch(clansActions.fetchClans({ noCache: true }));
				navigate(`/chat/clans/${result.clan_id}/channels/${result.channel_id}`);
				clearOgpData();
				toast.success(t('joinedSuccessfully'));
			}
		} catch (error) {
			console.error('Failed to join invite:', error);
			toast.error(t('failedToJoin'));
		} finally {
			joiningRef.current = false;
			setJoiningInvite(false);
		}
	}, [clearOgpData, dispatch, inviteUser, navigate, inviteLink, t]);

	const handleErrorImage = (_e: SyntheticEvent<HTMLImageElement, Event>) => {
		if (!data?.title?.trim() && !data?.description?.trim()) {
			dispatch(referencesActions.clearOgpData());
		}
	};

	if (loading) {
		if (inviteLink?.kind === 'clan') {
			return (
				<div className="px-3 pb-2 pt-2 bg-theme-input text-theme-primary relative animate-pulse">
					<div className="relative w-full max-w-[320px] rounded-2xl overflow-hidden border dark:border-borderDivider border-borderDividerLight bg-bgLightSecondary dark:bg-bgTertiary">
						<div className="h-[72px] bg-bgLightTertiary dark:bg-bgTertiary"></div>
						<div className="px-4 pb-4 pt-10">
							<div className="flex items-center gap-2">
								<div className="h-7 bg-bgLightTertiary dark:bg-bgTertiary rounded w-32"></div>
							</div>
							<div className="mt-2 flex items-center gap-2">
								<div className="h-4 bg-bgLightTertiary dark:bg-bgTertiary rounded w-24"></div>
							</div>
							<div className="mt-4 h-10 bg-bgLightTertiary dark:bg-bgTertiary rounded"></div>
						</div>
						<div className="absolute top-[40px] left-4 w-[72px] h-[72px] rounded-[22px] bg-bgLightTertiary dark:bg-bgTertiary border-4 dark:border-bgPrimary border-bgLightTertiary"></div>
					</div>
				</div>
			);
		}

		return (
			<div className="space-y-4 animate-pulse pb-2 pt-2 flex bg-theme-input text-theme-primary h-20 items-center gap-2">
				<div className="bg-item-theme rounded-lg border-theme-primary p-4 h-[84px] w-full">
					<div className="flex items-center gap-4 h-full">
						<div className="w-8 h-8 rounded-full bg-bgLightTertiary dark:bg-bgTertiary"></div>
						<div className="flex-1 space-y-2">
							<div className="h-4 bg-bgLightTertiary dark:bg-bgTertiary rounded w-3/4"></div>
							<div className="h-3 bg-bgLightTertiary dark:bg-bgTertiary rounded w-1/2"></div>
						</div>
					</div>
				</div>
			</div>
		);
	}

	const matchIds = contextId ? [contextId] : [currentChannelId, currentDmId].filter(Boolean);
	if (!ogpLink || !data || !matchIds.includes(ogpLink?.channel_id)) return null;
	const memberCount = Number((data.description || '').match(/\d+/)?.[0] || 0);
	const memberLabel = t('memberCount', { count: memberCount });
	const isCommunityEnabled = Boolean(data?.is_community);

	const joinControls = inviteLink?.kind === 'clan' && (
		<>
			{joinPending ? <p className="mt-2 text-xs text-indigo-400">{t('requestSentDesc')}</p> : null}
			<button
				onClick={handleJoinInvite}
				disabled={joiningInvite || joinPending}
				className={`mt-4 w-full h-10 rounded-lg text-white font-semibold text-base transition-colors ${
					joiningInvite || joinPending ? 'bg-gray-500 cursor-not-allowed' : 'bg-[#0a7c45] hover:bg-[#08693b]'
				}`}
			>
				{joiningInvite ? t('joining') : joinPending ? t('requestSent') : t('join')}
			</button>
		</>
	);

	if (inviteLink?.qrValue) {
		return (
			<div className="max-h-[50vh] overflow-y-auto bg-theme-input px-3 py-2 text-theme-primary">
				<div className="relative w-full max-w-[320px]">
					<QrLinkPreview invite={inviteLink} title={data.title} image={data.image} memberCount={data.member_count} />
					{joinControls}
					<button
						type="button"
						className="absolute right-0 top-0 rounded-full p-1 hover:bg-red-400"
						onClick={clearOgpData}
						aria-label={t('common:close')}
					>
						<MezonIcon icon={MzIcons20.mzClose} />
					</button>
				</div>
			</div>
		);
	}

	if (inviteLink?.kind === 'clan') {
		return (
			<div className="px-3 pb-2 pt-2 bg-theme-input text-theme-primary relative">
				<div className="mz-glass-surface relative w-full max-w-[320px] rounded-2xl overflow-hidden border dark:border-borderDivider border-borderDividerLight bg-bgLightSecondary dark:bg-bgTertiary">
					<div className="h-[72px] relative overflow-hidden" style={{ background: 'var(--bg-primary)' }}>
						{data.banner ? (
							<img
								src={createImgproxyUrl(data.banner, { width: 0, height: 0, resizeType: 'force' })}
								className="absolute inset-0 w-full h-full object-cover"
								alt=""
								onError={(e) => {
									e.currentTarget.style.display = 'none';
								}}
							/>
						) : null}
					</div>
					<div className="absolute top-[40px] left-4 w-[72px] h-[72px] rounded-[22px] overflow-hidden border-4 dark:border-bgPrimary border-bgLightTertiary bg-bgLightMode dark:bg-bgSecondary shadow-lg">
						<div className="w-full h-full">
							{data.image ? (
								<img
									src={createImgproxyUrl(data.image, { width: 100, height: 100, resizeType: 'fill-down' })}
									className="w-full h-full object-cover"
									alt="Clan logo"
								/>
							) : null}
						</div>
					</div>
					<div className="px-4 pb-4 pt-10">
						<div className="flex items-center gap-2 min-w-0">
							<p className="text-textPrimaryLight dark:text-contentPrimary text-[29px] font-extrabold leading-none uppercase tracking-tight truncate">
								{data.title}
							</p>
							{isCommunityEnabled ? (
								<span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-green-500 text-white">
									<MezonIcon icon={MzIcons16.mzCheck} />
								</span>
							) : null}
						</div>
						<div className="mt-2 flex items-center gap-2 dark:text-textSecondary text-textSecondary800 text-sm">
							<span className="inline-flex items-center gap-1">
								<span className="w-2 h-2 rounded-full dark:bg-bgIconDark bg-bgIconLight" />
								{memberLabel}
							</span>
						</div>
						{joinControls}
					</div>
					<div className="absolute top-2 right-2 p-1 cursor-pointer rounded-full hover:bg-red-400" onClick={clearOgpData}>
						<MezonIcon icon={MzIcons20.mzClose} />
					</div>
				</div>
			</div>
		);
	}
	return (
		<div className="px-3 pb-2 pt-2 flex bg-theme-input text-theme-primary h-20 items-center gap-2 relative">
			<div className="absolute top-2 right-2 p-1 cursor-pointer rounded-full hover:bg-red-400" onClick={clearOgpData}>
				<MezonIcon icon={MzIcons20.mzClose} className="text-[var(--mz-icon)]" />
			</div>
			<div className="aspect-square rounded-md h-full flex items-center">
				<img
					src={createImgproxyUrl(data.image ?? '', { width: 300, height: 300, resizeType: 'fit' })}
					alt={data.title || ''}
					className="h-full aspect-square object-cover rounded-md"
					onError={handleErrorImage}
				/>
			</div>
			<div className="flex flex-col justify-center gap-2 flex-1 overflow-hidden">
				<h5 className="text-sm truncate font-semibold">{data.title}</h5>
				<p className="text-xs truncate">{data.description}</p>
			</div>
		</div>
	);
}

export default memo(PreviewOgp);
