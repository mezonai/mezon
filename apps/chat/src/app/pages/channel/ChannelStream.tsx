import {
	GoLiveModal,
	LivePublisherStage,
	StreamLiveBadge,
	StreamPublisherAvatar,
	StreamStage,
	StreamViewerCount,
	StreamViewers,
	useStreamPublisher
} from '@mezon/components';
import type { ChannelsEntity } from '@mezon/store';
import {
	appActions,
	fetchStreamPlayback,
	selectCurrentClanId,
	selectCurrentClanName,
	selectIsJoin,
	selectIsLiveActive,
	selectIsLiveInChannel,
	selectStatusStream,
	selectStreamMembersByChannelId,
	toastActions,
	useAppDispatch,
	useAppSelector,
	videoStreamActions,
	watchStream
} from '@mezon/store';
import { MezonIcon, MzIcons20, MzIcons40 } from '@mezon/ui';
import type { IStreamInfo } from '@mezon/utils';
import { ChannelType } from 'mezon-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

type ChannelStreamProps = {
	currentStreamInfo: IStreamInfo | null;
	currentChannel: ChannelsEntity | null;
};

export default function ChannelStream({ currentStreamInfo, currentChannel }: ChannelStreamProps) {
	const { t } = useTranslation(['channelStream', 'common']);
	const dispatch = useAppDispatch();
	const channelId = currentChannel?.channel_id || '0';
	const publisher = useStreamPublisher(channelId);
	const listedViewers = useAppSelector((state) => Math.max(0, selectStreamMembersByChannelId(state, channelId).length - 1));
	const [showMembers, setShowMembers] = useState(true);
	const streamPlay = useSelector(selectStatusStream);
	const isJoin = useSelector(selectIsJoin);
	const currentClanId = useSelector(selectCurrentClanId);
	const currentClanName = useSelector(selectCurrentClanName);
	const streamClanId = currentChannel?.clan_id || currentClanId || '';
	const [isJoining, setIsJoining] = useState(false);
	const [showGoLiveModal, setShowGoLiveModal] = useState(false);
	const joinRequestRef = useRef(0);
	const currentChannelIdRef = useRef(currentChannel?.channel_id);
	const isLiveHere = useAppSelector((state) => selectIsLiveInChannel(state, channelId));
	const isLiveActive = useSelector(selectIsLiveActive);
	const isLiveElsewhere = isLiveActive && !isLiveHere;
	const isWatching = isJoin && currentStreamInfo?.streamId === currentChannel?.channel_id;
	const streamPoster =
		currentChannel?.channel_avatar && currentChannel.channel_avatar !== '0' ? currentChannel.channel_avatar : '/assets/images/flahstream.png';

	useEffect(() => {
		currentChannelIdRef.current = currentChannel?.channel_id;
		joinRequestRef.current += 1;
		setIsJoining(false);
		setShowGoLiveModal(false);

		return () => {
			joinRequestRef.current += 1;
		};
	}, [currentChannel?.channel_id]);

	useEffect(() => {
		if (!currentChannel || !currentClanId || !currentStreamInfo) return;
		if (currentChannel.type !== ChannelType.CHANNEL_TYPE_STREAMING) return;
		if (currentStreamInfo.streamId !== currentChannel.id || (!streamPlay && currentStreamInfo?.streamId === currentChannel.id)) {
			dispatch(appActions.setIsShowChatStream(false));
		}
	}, [currentChannel?.id, currentChannel?.type, currentStreamInfo?.streamId, currentClanId, dispatch, streamPlay]);

	const handleLeaveChannel = useCallback(() => {
		joinRequestRef.current += 1;
		setIsJoining(false);
		if (isJoin && currentStreamInfo) void dispatch(watchStream({ channelId: currentStreamInfo.streamId, watching: false }));
		dispatch(videoStreamActions.resetPlayback());
		dispatch(appActions.setIsShowChatStream(false));
	}, [currentStreamInfo, dispatch, isJoin]);

	const handleJoinChannel = async () => {
		if (!currentChannel || !currentClanId) return;
		if (currentChannel.type !== ChannelType.CHANNEL_TYPE_STREAMING) return;
		if (!publisher || isJoining) return;

		const watchedId = isJoin ? currentStreamInfo?.streamId : undefined;
		const requestId = ++joinRequestRef.current;
		setIsJoining(true);
		const playback = await dispatch(fetchStreamPlayback({ channelId })).unwrap();
		if (requestId !== joinRequestRef.current || currentChannelIdRef.current !== channelId) return;
		setIsJoining(false);
		if (!playback) {
			dispatch(toastActions.addToast({ message: t('videoError'), type: 'error', autoClose: 5000 }));
			return;
		}
		dispatch(videoStreamActions.setPlayback(playback));
		dispatch(
			videoStreamActions.startStream({
				clanId: currentClanId,
				clanName: currentClanName as string,
				streamId: channelId,
				streamName: currentChannel.channel_label as string,
				parentId: currentChannel.parent_id as string
			})
		);
		dispatch(videoStreamActions.setIsJoin(true));
		if (watchedId && watchedId !== channelId) void dispatch(watchStream({ channelId: watchedId, watching: false }));
		void dispatch(watchStream({ channelId, watching: true }));
	};

	const goLiveTitle = isLiveElsewhere ? t('liveElsewhere') : undefined;

	const handleOpenGoLive = useCallback(() => {
		if (isLiveActive || publisher) return;
		setShowGoLiveModal(true);
	}, [isLiveActive, publisher]);

	const handleCloseGoLive = useCallback(() => {
		setShowGoLiveModal(false);
	}, []);

	if (isLiveHere) {
		return <LivePublisherStage channelId={channelId} clanId={streamClanId} />;
	}

	if (isWatching) {
		const membersLabel = showMembers ? t('hideMembers') : t('showMembers');
		return (
			<div className="flex h-full w-full flex-col p-4 bg-theme-setting-primary max-md:p-2">
				<div className="min-h-0 flex-1">
					<StreamStage channelId={channelId} clanId={streamClanId} poster={streamPoster} onLeave={handleLeaveChannel} />
				</div>
				{listedViewers > 0 && (
					<div className="flex shrink-0 flex-col items-center gap-2 pt-2">
						<button
							type="button"
							title={membersLabel}
							aria-label={membersLabel}
							aria-expanded={showMembers}
							onClick={() => setShowMembers((shown) => !shown)}
							className="flex items-center gap-1 rounded-3xl bg-theme-surface border-theme-primary text-theme-primary-active px-2 py-[6px] bg-item-hover"
						>
							<MezonIcon icon={MzIcons20.mzChevronDown} className={`transition-all duration-300 ${showMembers ? '' : '-rotate-180'}`} />
							<MezonIcon icon={MzIcons20.mzMembers} />
						</button>
						{showMembers && <StreamViewers channelId={channelId} />}
					</div>
				)}
			</div>
		);
	}

	return (
		<div className="flex h-full w-full items-center justify-center bg-theme-setting-primary">
			<div className="flex w-full max-w-xl flex-col items-center gap-4 px-4 text-center">
				{publisher ? (
					<StreamPublisherAvatar publisher={publisher} className="!size-20 shrink-0" classNameText="font-semibold !text-3xl" />
				) : (
					<div className="flex size-20 items-center justify-center rounded-full bg-item-theme text-theme-primary-active">
						<MezonIcon icon={MzIcons40.mzLive} />
					</div>
				)}
				<div className="flex max-w-full items-center gap-2">
					<span className="truncate text-3xl font-bold text-theme-primary-active">{currentChannel?.channel_label}</span>
					{publisher && <StreamLiveBadge />}
				</div>
				<p className="text-theme-primary">{publisher ? t('isLive', { name: publisher.name }) : t('noOneInStream')}</p>
				{publisher && <StreamViewerCount channelId={channelId} className="text-theme-muted" />}
				{publisher && <StreamViewers channelId={channelId} />}
				{publisher && listedViewers > 0 && <p className="text-theme-primary">{t('everyoneWaiting')}</p>}
				{publisher ? (
					<button
						type="button"
						disabled={isJoining}
						className="w-64 max-w-full rounded-3xl btn-primary btn-primary-hover px-4 py-2 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50"
						onClick={handleJoinChannel}
					>
						{isJoining ? t('common:joining') : t('joinStream')}
					</button>
				) : (
					<div className="flex flex-wrap items-center justify-center gap-3">
						<button
							type="button"
							disabled
							className="w-64 max-w-full rounded-3xl bg-item-theme text-theme-muted border-theme-primary px-4 py-2 text-sm font-semibold opacity-60 cursor-not-allowed"
						>
							{t('joinStream')}
						</button>
						<button
							type="button"
							aria-disabled={isLiveElsewhere}
							title={goLiveTitle}
							className={`w-64 max-w-full rounded-3xl btn-primary px-4 py-2 text-sm font-semibold transition-colors ${
								isLiveElsewhere ? 'cursor-not-allowed opacity-50' : 'btn-primary-hover'
							}`}
							onClick={handleOpenGoLive}
						>
							{t('goLive')}
						</button>
					</div>
				)}
			</div>
			<GoLiveModal
				showModal={showGoLiveModal && !publisher && !isLiveActive}
				onClose={handleCloseGoLive}
				clanId={currentClanId || ''}
				clanName={currentClanName || ''}
				channelId={channelId}
				channelLabel={currentChannel?.channel_label || ''}
				parentId={currentChannel?.parent_id || '0'}
			/>
		</div>
	);
}
