import { useAppNavigation, useAuth, useMenu, useWebRTCCall } from '@mezon/core';
import {
	DMCallActions,
	audioCallActions,
	categoriesActions,
	directActions,
	selectCloseMenu,
	selectCurrentStreamInfo,
	selectDirectById,
	selectDmGroupById,
	selectGroupCallId,
	selectJoinedCall,
	selectTheme,
	useAppDispatch,
	useAppSelector,
	videoStreamActions,
	watchStream
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { ESummaryInfo, generateE2eId } from '@mezon/utils';
import { ChannelType } from 'mezon-js';
import { useSelector } from 'react-redux';
import { ProNameBadge } from '../ProfileBadges';

interface StreamInfoProps {
	type?: string;
}

const StreamInfo = ({ type }: StreamInfoProps) => {
	const { userProfile } = useAuth();
	const dispatch = useAppDispatch();
	const { toChannelPage, navigate } = useAppNavigation();
	const { setStatusMenu } = useMenu();

	const currentStreamInfo = useSelector(selectCurrentStreamInfo);
	const appearanceTheme = useSelector(selectTheme);
	const closeMenu = useSelector(selectCloseMenu);
	const groupCallId = useSelector(selectGroupCallId);
	const currentDmGroup = useSelector((state) => selectDmGroupById(state, groupCallId ?? ''));
	const dmUserId = currentDmGroup?.user_ids?.[0] || '';
	const direct = useAppSelector((state) => selectDirectById(state, groupCallId)) || {};
	const isJoinedCall = useSelector(selectJoinedCall);
	const { handleEndCall } = useWebRTCCall({
		dmUserId,
		channelId: groupCallId as string,
		userId: userProfile?.user?.id as string,
		callerName: userProfile?.user?.display_name?.trim() || userProfile?.user?.username || '',
		callerAvatar: userProfile?.user?.avatar_url as string,
		isInChannelCalled: false
	});

	const redirectToCall = async () => {
		await dispatch(
			directActions.joinDirectMessage({
				directMessageId: direct.id,
				channelName: '',
				type: direct.type
			})
		);
		navigate(`/chat/direct/message/${direct?.channel_id}/${direct?.type}`);
	};

	const redirectToStream = () => {
		if (currentStreamInfo) {
			const channelUrl = toChannelPage(currentStreamInfo.streamId, currentStreamInfo.clanId);
			dispatch(
				categoriesActions.setCtrlKFocusChannel({
					id: currentStreamInfo.streamId,
					parentId: currentStreamInfo.parentId
				})
			);
			navigate(channelUrl);
		}
	};

	const leaveChannel = async () => {
		if (type === ESummaryInfo.CALL) {
			await handleEndCall();
			dispatch(DMCallActions.setIsInCall(false));
			dispatch(DMCallActions.removeAll());
			muteSound();
			dispatch(audioCallActions.startDmCall(null));
			dispatch(audioCallActions.setUserCallId(''));
		} else if (type === ESummaryInfo.STREAM && currentStreamInfo) {
			void dispatch(watchStream({ channelId: currentStreamInfo.streamId, watching: false }));
			dispatch(videoStreamActions.resetPlayback());
		}
	};

	const muteSound = () => {
		dispatch(audioCallActions.setIsRingTone(false));
		dispatch(audioCallActions.setIsDialTone(false));
	};

	const handleClick = () => {
		if (closeMenu) setStatusMenu(false);
		type === ESummaryInfo.CALL ? redirectToCall() : redirectToStream();
	};

	const streamAddress =
		type === ESummaryInfo.CALL
			? currentDmGroup?.usernames?.toString() || ''
			: type === ESummaryInfo.STREAM
				? `${currentStreamInfo?.streamName} / ${currentStreamInfo?.clanName}`
				: '';

	const isLightMode = appearanceTheme === 'light';
	const callPeerUserId = type === ESummaryInfo.CALL && currentDmGroup?.type !== ChannelType.CHANNEL_TYPE_GROUP ? dmUserId || undefined : undefined;

	return (
		<div
			className={`mz-footer-dock-section border-b dark:border-borderDefault border-gray-300 px-4 py-2 hover:bg-gray-550/[0.16] shadow-sm transition
			bg-item-theme w-full group`}
		>
			<div className="flex justify-between items-center">
				<div className="flex flex-col max-w-[200px]">
					<div className="flex items-center gap-1">
						<MezonIcon icon={type === ESummaryInfo.CALL ? MzIcons16.mzCall : MzIcons16.mzLive} className="shrink-0 text-[green]" />
						<span className={`text-base ${type === ESummaryInfo.CALL ? 'text-green-600 font-medium' : 'text-green-700 font-bold'}`}>
							{type === ESummaryInfo.CALL ? `${isJoinedCall ? 'Call Connected' : 'Calling...'}` : 'Stream Connected'}
						</span>
					</div>
					<button className="w-fit max-w-full" onClick={handleClick}>
						<div className="flex items-center font-medium text-xs text-theme-primary">
							<span className="hover:underline truncate">
								{streamAddress.length > 30 ? `${streamAddress.substring(0, 30)}...` : streamAddress}
							</span>
							<ProNameBadge userId={callPeerUserId} className="ml-1" />
						</div>
					</button>
				</div>
				<button
					className="opacity-80 dark:text-[#AEAEAE] text-black dark:hover:bg-[#5e5e5e] hover:bg-bgLightModeButton p-1 rounded-md"
					onClick={leaveChannel}
					data-e2e={generateE2eId('icon.end_call')}
				>
					<MezonIcon icon={MzIcons20.mzCallEnd} />
				</button>
			</div>
		</div>
	);
};

export default StreamInfo;
