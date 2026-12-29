import { useInvite } from '@mezon/core';
import {
	clansActions,
	ensureCdnSignature,
	fetchOgpPreview,
	getProfileOgpPreview,
	getStore,
	referencesActions,
	resolveAcceptedInvitePath,
	selectCurrentChannelId,
	selectCurrentDmId,
	selectOgpPreview,
	useAppDispatch
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { createImgproxyUrl, isTikTokLink, isValidCdnChannelId, isYouTubeLink, parseMezonInviteUrl } from '@mezon/utils';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { QrLinkPreview } from '../SettingAccount/QrLinkPreview';
import type { PreviewData } from './types';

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
	const location = useLocation();
	const navigate = useNavigate();
	const { inviteUser } = useInvite();
	const [loading, setLoading] = useState(false);
	const mountedRef = useRef(true);
	const viewGenRef = useRef(0);
	const joinSeqRef = useRef(0);
	const joiningRef = useRef(false);
	const [joiningInvite, setJoiningInvite] = useState(false);
	const [joinPending, setJoinPending] = useState(false);

	const [data, setData] = useState<PreviewData | null>(null);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);

	useEffect(() => {
		viewGenRef.current += 1;
		joinSeqRef.current += 1;
		joiningRef.current = false;
		setJoiningInvite(false);
	}, [location.pathname, location.search, contextId, currentChannelId, currentDmId]);

	useEffect(() => {
		setJoinPending(false);
		if (!ogpLink || !ogpLink.url) {
			setData(null);
			dispatch(referencesActions.clearOgpData());
			setLoading(false);
			return;
		}

		if (inviteLink?.kind === 'profile') {
			const preview = getProfileOgpPreview(ogpLink, inviteLink);
			setData(preview);
			dispatch(referencesActions.setOgpData(preview));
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
		let cancelled = false;

		const previewDelay = inviteLink?.qrValue ? 0 : 300;
		const timeoutId = setTimeout(async () => {
			try {
				const fallbackChannelId = isValidCdnChannelId(currentChannelId)
					? currentChannelId
					: isValidCdnChannelId(currentDmId)
						? currentDmId
						: undefined;
				const primaryChannelId = isValidCdnChannelId(ogpLink.channel_id) ? ogpLink.channel_id : fallbackChannelId;
				const previewData = await fetchOgpPreview(
					{ url: ogpLink.url, index: ogpLink.index, channel_id: ogpLink.channel_id },
					{
						unknownClanName: t('unknownClan'),
						formatMemberCount: (count) => t('memberCount', { count }),
						signingChannelId: primaryChannelId,
						fallbackSigningChannelId: fallbackChannelId,
						getHmacSignature: (chId, failedSignature) =>
							ensureCdnSignature(dispatch, () => getStore().getState(), chId, { failedSignature })
					}
				);
				if (cancelled) return;
				if (!previewData) {
					setLoading(false);
					return;
				}
				setData(previewData);
				setLoading(false);
				dispatch(referencesActions.setOgpData(previewData));
			} catch (error: unknown) {
				if (cancelled) return;
				console.error('Fetch OGP failed:', error);
				setLoading(false);
			}
		}, previewDelay);

		return () => {
			cancelled = true;
			clearTimeout(timeoutId);
		};
	}, [currentChannelId, currentDmId, dispatch, inviteLink, ogpLink, t]);

	const clearOgpData = useCallback(() => {
		dispatch(referencesActions.clearOgpData());
	}, [dispatch]);

	const handleDismissOgp = useCallback(() => {
		viewGenRef.current += 1;
		joinSeqRef.current += 1;
		joiningRef.current = false;
		setJoiningInvite(false);
		clearOgpData();
	}, [clearOgpData]);

	const handleJoinInvite = useCallback(async () => {
		if (joiningRef.current) return;

		const inviteId = inviteLink?.kind === 'clan' ? inviteLink.inviteId : undefined;

		if (!inviteId) {
			toast.error(t('invalidInviteLink'));
			return;
		}

		const viewGen = viewGenRef.current;
		const joinId = ++joinSeqRef.current;
		const isActiveView = () => mountedRef.current && viewGenRef.current === viewGen;

		joiningRef.current = true;
		setJoiningInvite(true);
		try {
			const result = await inviteUser(inviteId);
			if (!isActiveView()) {
				if (result?.clan_id && result.clan_id !== '0') {
					void dispatch(clansActions.fetchClans({ noCache: true }));
				}
				return;
			}
			if (result?.join_pending) {
				setJoinPending(true);
				toast.info(t('requestSentDesc'));
				return;
			}
			if (result?.clan_id && result.clan_id !== '0') {
				const inviteTarget = data
					? {
							clan_id: data.clan_id,
							channel_id: data.invite_channel_id,
							channel_label: data.invite_channel_label
						}
					: null;
				const path = await dispatch(resolveAcceptedInvitePath({ invite: inviteTarget, accepted: result })).unwrap();
				if (!isActiveView()) return;
				navigate(path);
				clearOgpData();
				toast.success(t('joinedSuccessfully'));
			}
		} catch (error) {
			console.error('Failed to join invite:', error);
			if (isActiveView()) {
				toast.error(t('failedToJoin'));
			}
		} finally {
			if (mountedRef.current && joinSeqRef.current === joinId) {
				joiningRef.current = false;
				setJoiningInvite(false);
			}
		}
	}, [clearOgpData, data, dispatch, inviteUser, navigate, inviteLink, t]);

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
						onClick={handleDismissOgp}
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
					<div className="absolute top-2 right-2 p-1 cursor-pointer rounded-full hover:bg-red-400" onClick={handleDismissOgp}>
						<MezonIcon icon={MzIcons20.mzClose} />
					</div>
				</div>
			</div>
		);
	}
	return (
		<div className="px-3 pb-2 pt-2 flex bg-theme-input text-theme-primary h-20 items-center gap-2 relative">
			<div className="absolute top-2 right-2 p-1 cursor-pointer rounded-full hover:bg-red-400" onClick={handleDismissOgp}>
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
