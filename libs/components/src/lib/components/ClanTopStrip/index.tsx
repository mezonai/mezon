import { toChannelPage, useAppNavigation, useEventManagementQuantity, usePathMatch, usePermissionChecker } from '@mezon/core';
import {
	channelsActions,
	clansActions,
	eventManagementActions,
	selectCurrentChannelChannelId,
	selectCurrentChannelClanId,
	selectCurrentChannelId,
	selectCurrentChannelType,
	selectCurrentClanId,
	selectCurrentClanIsOnboarding,
	selectEventLoading,
	selectIsShowChatStream,
	selectIsShowCreateThread,
	selectIsShowCreateTopic,
	selectMissionDone,
	selectMissionSum,
	selectVoiceFullScreen,
	selectVoiceInfo,
	selectVoiceJoined,
	threadsActions,
	topicsActions,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { EPermission, generateE2eId, isRealClanId } from '@mezon/utils';
import { ChannelType } from 'mezon-js';
import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import EventModal from '../ChannelList/EventChannelModal';

const ClanTopStrip = memo(() => {
	const { t } = useTranslation('channelList');
	const dispatch = useAppDispatch();
	const { navigate } = useAppNavigation();

	const currentClanId = useSelector(selectCurrentClanId);
	const currentChannelId = useSelector(selectCurrentChannelId);
	const currentChannelClanId = useSelector(selectCurrentChannelClanId);
	const currentChannelChannelId = useSelector(selectCurrentChannelChannelId);
	const currentChannelType = useSelector(selectCurrentChannelType);
	const currentClanIsOnboarding = useSelector(selectCurrentClanIsOnboarding);
	const isVoiceFullScreen = useSelector(selectVoiceFullScreen);
	const isVoiceJoined = useSelector(selectVoiceJoined);
	const voiceInfo = useSelector(selectVoiceInfo);
	const isShowChatStream = useSelector(selectIsShowChatStream);
	const isShowCreateTopic = useSelector(selectIsShowCreateTopic);
	const eventLoading = useSelector(selectEventLoading);

	const channelIdForThreadPanel = currentChannelId ?? currentChannelChannelId ?? '';
	const isShowCreateThread = useAppSelector((state) => selectIsShowCreateThread(state, channelIdForThreadPanel));

	const missionDone = useAppSelector((state) => selectMissionDone(state, currentClanId || ''));
	const missionSum = useAppSelector((state) => selectMissionSum(state, currentClanId || ''));
	const [checkAdminPermission] = usePermissionChecker([EPermission.administrator]);
	const { numberEventManagement, numberEventUpcoming } = useEventManagementQuantity();

	const lastChannelByClanRef = useRef<Record<string, string>>({});
	useEffect(() => {
		if (currentClanId && currentChannelId) {
			lastChannelByClanRef.current[currentClanId] = currentChannelId;
		}
	}, [currentClanId, currentChannelId]);

	const memberPath = `/chat/clans/${currentClanId}/member-safety`;
	const channelSettingPath = `/chat/clans/${currentClanId}/channel-setting`;
	const serverGuidePath = `/chat/clans/${currentClanId}/guide`;
	const { isMemberPath, isSettingPath, isGuidePath } = usePathMatch({
		isMemberPath: memberPath,
		isSettingPath: channelSettingPath,
		isGuidePath: serverGuidePath
	});

	const isChatTabActive = !isMemberPath && !isSettingPath && !isGuidePath;

	const isThreadPanelOpen = isRealClanId(currentClanId) && isShowCreateThread && !isShowCreateTopic;
	const isTopicPanelOpen =
		isRealClanId(currentClanId) &&
		isShowCreateTopic &&
		!isShowCreateThread &&
		currentChannelType !== ChannelType.CHANNEL_TYPE_STREAMING &&
		currentChannelType !== ChannelType.CHANNEL_TYPE_MEZON_VOICE;
	const isSidePanelOpen = isThreadPanelOpen || isTopicPanelOpen;
	const isStreamChatOpen = isShowChatStream && currentChannelType === ChannelType.CHANNEL_TYPE_STREAMING && !isMemberPath;

	const isInCurrentVoiceChannel = useMemo(() => {
		return isVoiceJoined && voiceInfo?.clanId === currentChannelClanId && voiceInfo?.channelId === currentChannelChannelId;
	}, [isVoiceJoined, voiceInfo, currentChannelClanId, currentChannelChannelId]);

	const setClanShowNumEvent = useCallback(
		async (status: boolean) => {
			await dispatch(clansActions.setClanShowNumEvent({ clanId: currentClanId || '', status }));
		},
		[currentClanId, dispatch]
	);

	const [openEventModal, closeEventModal] = useModal(() => {
		return (
			<EventModal
				onClose={() => {
					closeEventModal();
					dispatch(eventManagementActions.showModalEvent(false));
				}}
			/>
		);
	}, [dispatch]);

	const handleOpenEvents = useCallback(() => {
		openEventModal();
		setClanShowNumEvent(false);
		dispatch(eventManagementActions.showModalEvent(true));
	}, [dispatch, openEventModal, setClanShowNumEvent]);

	const handleLeaveChannelSubPage = useCallback(() => {
		dispatch(topicsActions.setIsShowCreateTopic(false));
		dispatch(threadsActions.setIsShowCreateThread({ channelId: currentChannelId as string, isShowCreateThread: false }));
		dispatch(
			channelsActions.setCurrentChannelId({
				clanId: currentClanId as string,
				channelId: ''
			})
		);
	}, [currentChannelId, currentClanId, dispatch]);

	const handleGoToChat = useCallback(() => {
		if (!currentClanId || isChatTabActive) return;
		const rememberedChannelId = lastChannelByClanRef.current[currentClanId];
		if (rememberedChannelId) {
			navigate(toChannelPage(rememberedChannelId, currentClanId));
		} else {
			navigate(`/chat/clans/${currentClanId}`);
		}
	}, [currentClanId, isChatTabActive, navigate]);

	if (!isRealClanId(currentClanId) || isVoiceFullScreen || isInCurrentVoiceChannel) {
		return null;
	}

	const onboardingPct = missionSum > 0 ? Math.min(100, Math.max(0, Math.round((missionDone / missionSum) * 100))) : 0;

	const tabBaseClass =
		'group mz-hover relative h-full px-3 inline-flex items-center gap-1.5 text-[13px] font-semibold transition-colors whitespace-nowrap cursor-pointer select-none focus-visible:outline-none';

	return (
		<nav
			aria-label={t('navigation.chat', { defaultValue: 'Clan navigation' })}
			data-testid="clan-top-strip"
			className={`hidden sbm:flex fixed top-0 h-[50px] z-[15] items-center justify-between px-4 bg-theme-chat border-b-theme-primary text-theme-primary ${
				isSidePanelOpen
					? `sbm:left-[344px] ${isTopicPanelOpen ? 'sbm:right-[500px]' : 'sbm:right-[510px]'} sbm:w-auto`
					: `sbm:left-[344px] sbm:right-0 ${isStreamChatOpen ? 'xl:right-[500px]' : ''}`
			}`}
		>
			<div className="flex items-center h-full gap-1 min-w-0 overflow-x-auto hide-scrollbar">
				<button
					type="button"
					data-testid="clan-strip-tab-chat"
					aria-current={isChatTabActive ? 'page' : undefined}
					onClick={handleGoToChat}
					className={`${tabBaseClass} ${
						isChatTabActive
							? 'text-[var(--mz-t1,var(--text-theme-message))]'
							: 'text-[var(--mz-t2,var(--text-theme-primary))] hover:text-[var(--mz-t1,var(--text-theme-message))]'
					}`}
				>
					<MezonIcon
						icon={MzIcons16.mzChat}
						className={
							isChatTabActive
								? 'text-[var(--mz-accent-ink,var(--mz-accent))]'
								: 'text-[var(--mz-icon)] group-hover:text-[var(--mz-icon-selected)]'
						}
					/>
					<span>{t('navigation.chat', { defaultValue: 'Chat' })}</span>
					{isChatTabActive && (
						<span
							className="absolute bottom-0 left-2 right-2 h-[2px] rounded-full"
							style={{ background: 'var(--mz-accent-ink, var(--mz-accent))' }}
						/>
					)}
				</button>

				<button
					type="button"
					data-testid="clan-strip-tab-events"
					data-e2e={generateE2eId('clan_page.side_bar.button.events')}
					onClick={handleOpenEvents}
					className={`${tabBaseClass} text-[var(--mz-t2,var(--text-theme-primary))] hover:text-[var(--mz-t1,var(--text-theme-message))]`}
				>
					<MezonIcon icon={MzIcons16.mzEvent} className="text-[var(--mz-icon)] group-hover:text-[var(--mz-icon-selected)]" />
					<span>
						{numberEventManagement === 0
							? t('navigation.events')
							: numberEventManagement === 1
								? t('navigation.events_one', { count: numberEventManagement })
								: t('navigation.events_other', { count: numberEventManagement })}
					</span>
					{eventLoading === 'loaded' && numberEventUpcoming > 0 && (
						<span
							className="min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-bold inline-flex items-center justify-center leading-none"
							style={{
								background: 'var(--mz-danger, #fa6863)',
								color: 'var(--mz-on-danger, #ffffff)'
							}}
						>
							{numberEventUpcoming}
						</span>
					)}
				</button>

				{checkAdminPermission && (
					<Link
						to={channelSettingPath}
						onClick={handleLeaveChannelSubPage}
						data-testid="clan-strip-tab-channels"
						data-e2e={generateE2eId('clan_page.side_bar.button.channels')}
						aria-current={isSettingPath ? 'page' : undefined}
						className={`${tabBaseClass} ${
							isSettingPath
								? 'text-[var(--mz-t1,var(--text-theme-message))]'
								: 'text-[var(--mz-t2,var(--text-theme-primary))] hover:text-[var(--mz-t1,var(--text-theme-message))]'
						}`}
					>
						<MezonIcon
							icon={MzIcons16.mzChannelBrowse}
							className={
								isSettingPath
									? 'text-[var(--mz-accent-ink,var(--mz-accent))]'
									: 'text-[var(--mz-icon)] group-hover:text-[var(--mz-icon-selected)]'
							}
						/>
						<span>{t('navigation.channels')}</span>
						{isSettingPath && (
							<span
								className="absolute bottom-0 left-2 right-2 h-[2px] rounded-full"
								style={{ background: 'var(--mz-accent-ink, var(--mz-accent))' }}
							/>
						)}
					</Link>
				)}

				<Link
					to={memberPath}
					onClick={handleLeaveChannelSubPage}
					data-testid="clan-strip-tab-members"
					data-e2e={generateE2eId('clan_page.side_bar.button.members')}
					aria-current={isMemberPath ? 'page' : undefined}
					className={`${tabBaseClass} ${
						isMemberPath
							? 'text-[var(--mz-t1,var(--text-theme-message))]'
							: 'text-[var(--mz-t2,var(--text-theme-primary))] hover:text-[var(--mz-t1,var(--text-theme-message))]'
					}`}
				>
					<MezonIcon
						icon={MzIcons16.mzMembers}
						className={
							isMemberPath
								? 'text-[var(--mz-accent-ink,var(--mz-accent))]'
								: 'text-[var(--mz-icon)] group-hover:text-[var(--mz-icon-selected)]'
						}
					/>
					<span>{t('navigation.members')}</span>
					{isMemberPath && (
						<span
							className="absolute bottom-0 left-2 right-2 h-[2px] rounded-full"
							style={{ background: 'var(--mz-accent-ink, var(--mz-accent))' }}
						/>
					)}
				</Link>
			</div>

			{currentClanIsOnboarding && (
				<Link
					to={serverGuidePath}
					onClick={handleLeaveChannelSubPage}
					data-testid="clan-strip-tab-guide"
					data-e2e={generateE2eId('clan_page.side_bar.button.clan_guide')}
					aria-current={isGuidePath ? 'page' : undefined}
					className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full border text-xs font-semibold shrink-0 transition-colors"
					style={{
						background: isGuidePath ? 'var(--mz-active, var(--bg-active-button))' : 'var(--mz-hover, var(--bg-hover))',
						borderColor: isGuidePath ? 'var(--mz-accent-ink, var(--mz-accent))' : 'var(--mz-line, var(--border-primary))',
						color: 'var(--mz-t1, var(--text-theme-message))'
					}}
				>
					<MezonIcon icon={MzIcons16.mzGuide} className="text-[var(--mz-accent-ink,var(--mz-accent))]" />
					<span>{t('navigation.clanGuide')}</span>
					{missionSum > 0 && (
						<>
							<span className="text-[11px] font-mono text-[var(--mz-t2,var(--text-theme-primary))]">
								{missionDone}/{missionSum}
							</span>
							<span
								className="w-10 h-1.5 rounded-full overflow-hidden hidden md:inline-block"
								style={{ background: 'var(--mz-line, var(--border-primary))' }}
							>
								<span
									className="block h-full rounded-full"
									style={{
										width: `${onboardingPct}%`,
										background: 'var(--mz-accent, var(--button-theme-primary))'
									}}
								/>
							</span>
						</>
					)}
				</Link>
			)}
		</nav>
	);
});

ClanTopStrip.displayName = 'ClanTopStrip';

export default ClanTopStrip;
