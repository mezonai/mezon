import { useUserByUserId } from '@mezon/core';
import { audioCallActions, DMCallActions, selectIsInCall, selectJoinedCall, useAppDispatch } from '@mezon/store';
import { useMezon } from '@mezon/transport';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { createImgproxyUrl, decompress } from '@mezon/utils';
import type { WebrtcSignalingFwd } from 'mezon-js';
import { safeJSONParse } from 'mezon-js';
import { useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { AvatarImage } from '../AvatarImage/AvatarImage';
import { ProNameBadge, UserAvatarFrame } from '../ProfileBadges';

interface ModalCallProps {
	dataCall: WebrtcSignalingFwd;
	userId: string;
	triggerCall: () => void;
	clearCallState?: () => void;
}
type ICallerInfo = {
	avatar: string;
	name: string;
};

const ModalCall = ({ dataCall, userId, triggerCall, clearCallState }: ModalCallProps) => {
	const user = useUserByUserId(dataCall?.caller_id);
	const [callerInfo, setCallerInfo] = useState<ICallerInfo>({ name: '', avatar: '' });
	const mezon = useMezon();
	const dispatch = useAppDispatch();
	const isJoinedCall = useSelector(selectJoinedCall);
	const isInCall = useSelector(selectIsInCall);

	useEffect(() => {
		const getCallerInfo = async () => {
			try {
				const dataCalDecompress = await decompress(dataCall?.json_data);
				const dataCallObj = safeJSONParse(dataCalDecompress) as { callerName: string; callerAvatar: string };
				setCallerInfo({
					name: (dataCallObj?.callerName as string) || '',
					avatar: dataCallObj?.callerAvatar || ''
				});
			} catch (error) {
				return;
			}
		};
		!!dataCall?.json_data && getCallerInfo();
	}, [dataCall]);

	useEffect(() => {
		if (isJoinedCall && !isInCall) {
			dispatch(DMCallActions.setIsInCall(false));
			dispatch(audioCallActions.setIsRingTone(false));
			dispatch(DMCallActions.removeAll());
		}
	}, [dispatch, isInCall, isJoinedCall]);

	const handleJoinCall = async () => {
		triggerCall();
	};

	const handleCloseCall = async () => {
		if (!mezon.sessionRef.current) {
			return;
		}
		await mezon.clientRef.current?.forwardWebrtcSignaling(
			mezon.sessionRef.current,
			dataCall?.caller_id,
			4,
			'',
			dataCall.channel_id ?? '',
			userId ?? ''
		);

		if (clearCallState) {
			clearCallState();
		} else {
			dispatch(DMCallActions.setIsInCall(false));
			dispatch(audioCallActions.setIsEndTone(true));
			dispatch(audioCallActions.setIsRingTone(false));
			dispatch(DMCallActions.removeAll());
		}
	};

	const callerName = useMemo(() => {
		return callerInfo?.name ?? user?.clan_nick ?? user?.user?.display_name ?? user?.user?.username ?? '';
	}, [callerInfo?.name, user]);

	const callerAvatar = useMemo(() => {
		return callerInfo?.avatar ?? user?.clan_avatar ?? user?.user?.avatar_url;
	}, [callerInfo?.avatar, user]);

	return (
		<div className="fixed top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 z-50">
			<div className="bg-black p-6 rounded-lg shadow-xl flex flex-col gap-6 items-center justify-center w-[232px]">
				<div className="w-16 h-16">
					<UserAvatarFrame userId={dataCall?.caller_id}>
						<AvatarImage
							className="w-16 h-16"
							alt="user avatar"
							username={callerName}
							srcImgProxy={createImgproxyUrl(callerAvatar ?? '', { width: 100, height: 100, resizeType: 'fill-down' })}
							src={callerAvatar}
						/>
					</UserAvatarFrame>
				</div>

				<div className="text-center max-w-full">
					<div className="flex items-center justify-center max-w-full">
						<p className="font-semibold text-xl truncate">{callerName}</p>
						<ProNameBadge userId={dataCall?.caller_id} className="ml-1" onDark />
					</div>
					<p className="text-gray-600">Incoming Call...</p>
				</div>

				<div className="flex gap-4 items-center">
					<div
						onClick={handleCloseCall}
						className={`h-[56px] w-[56px] rounded-full bg-red-500 hover:bg-red-700 flex items-center justify-center cursor-pointer`}
					>
						<MezonIcon icon={MzIcons20.mzClose} />
					</div>
					<div
						className={`h-[56px] w-[56px] rounded-full bg-green-500 hover:bg-green-700 flex items-center justify-center cursor-pointer`}
						onClick={handleJoinCall}
					>
						<MezonIcon icon={MzIcons20.mzCall} className="text-white" />
					</div>
				</div>
			</div>
		</div>
	);
};

export default ModalCall;
