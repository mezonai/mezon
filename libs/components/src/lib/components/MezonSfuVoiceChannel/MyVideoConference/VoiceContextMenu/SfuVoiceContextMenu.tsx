import { useAuth, useDirect, useEnsureClanMember, useOnClickOutside, usePermissionChecker, useSendInviteMessage } from '@mezon/core';
import {
	appActions,
	getStore,
	giveCoffeeActions,
	selectCurrentClanId,
	selectMemberByIdAndClanId,
	selectMemberClanByUserId,
	selectVoiceContextMenu,
	selectVoiceInfo,
	selectVoiceUserVolume,
	selectWalletDetail,
	toastActions,
	useAppDispatch,
	useAppSelector,
	usersClanActions,
	voiceActions
} from '@mezon/store';
import { useMezon } from '@mezon/transport';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { EPermission, TypeMessage, compareBigInt, generateE2eId, isRealClanId } from '@mezon/utils';
import { ChannelStreamMode, type ApiTokenSentEvent } from 'mezon-js';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import ButtonCopy from '../../../ButtonSwitchCustom/CopyButtonComponent';
import { USER_VOLUME_MAX } from '../Media/audioVolume';

interface SfuVoiceContextMenuProps {
	channelId: string;
	onParticipantAction: (action: 'mute' | 'kick', participantId: string) => Promise<void>;
}

const TOKEN_SEND_FLOWER = 50000;
const FLOWER_COOLDOWN_MS = 5000;

export const SfuVoiceContextMenu = ({ onParticipantAction }: SfuVoiceContextMenuProps) => {
	const { t } = useTranslation(['contextMenu', 'token']);
	const dispatch = useAppDispatch();
	const contextMenu = useAppSelector(selectVoiceContextMenu);
	const { sendInviteMessage } = useSendInviteMessage();
	const { createDirectMessageWithUser } = useDirect({ suppressDeniedToast: true });
	const myProfile = useAuth();
	const { mmnRef } = useMezon();
	const userWallet = useSelector(selectWalletDetail);
	const [canManageVoice] = usePermissionChecker([EPermission.manageChannel]);

	const menuRef = useRef<HTMLDivElement>(null);
	const isMutingRef = useRef(false);
	const isKickingRef = useRef(false);
	const flowerCooldownUntilRef = useRef(0);
	const [isMuting, setIsMuting] = useState(false);
	const [isKicking, setIsKicking] = useState(false);

	const participantId = contextMenu?.openedParticipantId;
	const voiceInfo = useAppSelector(selectVoiceInfo);
	const currentClanId = useAppSelector(selectCurrentClanId);
	const clanId = voiceInfo?.clanId || currentClanId || '';
	const volume = useAppSelector((state) => selectVoiceUserVolume(state, participantId ?? ''));
	const ensuredMember = useEnsureClanMember(clanId, participantId, Boolean(contextMenu && participantId));
	const fallbackMember = useAppSelector((state) => (participantId ? selectMemberClanByUserId(state, participantId) : undefined));
	const member = ensuredMember ?? fallbackMember;

	useOnClickOutside(menuRef, () => {
		if (contextMenu) dispatch(voiceActions.closeVoiceContextMenu());
	});

	const handleMute = useCallback(async () => {
		if (!participantId || isMutingRef.current) return;
		isMutingRef.current = true;
		setIsMuting(true);
		dispatch(voiceActions.closeVoiceContextMenu());
		try {
			await onParticipantAction('mute', member?.user?.id || participantId);
		} catch (error) {
			console.error('Failed to mute SFU member:', error);
			dispatch(
				toastActions.addToast({
					message: error instanceof Error ? error.message : 'Failed to mute participant',
					type: 'error',
					autoClose: 3000
				})
			);
		} finally {
			isMutingRef.current = false;
			setIsMuting(false);
		}
	}, [dispatch, member?.user?.id, onParticipantAction, participantId]);

	const handleKick = useCallback(async () => {
		if (!participantId || isKickingRef.current) return;
		isKickingRef.current = true;
		setIsKicking(true);
		dispatch(voiceActions.closeVoiceContextMenu());
		try {
			await onParticipantAction('kick', member?.user?.id || participantId);
		} catch (error) {
			console.error('Failed to kick SFU member:', error);
			dispatch(
				toastActions.addToast({
					message: error instanceof Error ? error.message : 'Failed to kick participant',
					type: 'error',
					autoClose: 3000
				})
			);
		} finally {
			isKickingRef.current = false;
			setIsKicking(false);
		}
	}, [dispatch, member?.user?.id, onParticipantAction, participantId]);

	const handleGiveFlowers = useCallback(async () => {
		if (Date.now() < flowerCooldownUntilRef.current) {
			return;
		}

		dispatch(voiceActions.closeVoiceContextMenu());

		try {
			const mmnClient = mmnRef.current;

			if (!mmnClient) {
				return;
			}

			if (compareBigInt(userWallet?.balance || '', mmnClient.scaleAmountToDecimals(TOKEN_SEND_FLOWER)) < 0) {
				dispatch(
					toastActions.addToast({
						message: t('token:toast.error.exceedWallet'),
						type: 'error'
					})
				);
				return;
			}

			const receiverId = member?.user?.id || participantId;
			if (!receiverId) {
				return;
			}

			let resolvedMember = member;
			if (!resolvedMember && isRealClanId(clanId)) {
				try {
					const fetched = await dispatch(usersClanActions.fetchClanUserById({ clanId, userId: receiverId })).unwrap();
					resolvedMember = fetched?.member ?? selectMemberByIdAndClanId(getStore().getState(), clanId, receiverId) ?? undefined;
				} catch {
					// proceed with fallback identity
				}
			}

			flowerCooldownUntilRef.current = Date.now() + FLOWER_COOLDOWN_MS;

			const tokenEvent: ApiTokenSentEvent = {
				sender_id: myProfile.userId as string,
				sender_name: myProfile?.userProfile?.user?.username as string,
				receiver_id: receiverId,
				amount: TOKEN_SEND_FLOWER,
				note: t('giveFlowers')
			};

			await dispatch(
				giveCoffeeActions.sendToken({
					tokenEvent: {
						...tokenEvent,
						receiver_name: resolvedMember?.user?.username || ''
					}
				})
			).unwrap();
			await dispatch(voiceActions.giveFlowers({ receiver_id: receiverId })).unwrap();

			const response = await createDirectMessageWithUser(
				receiverId,
				resolvedMember?.user?.display_name || '',
				resolvedMember?.user?.username || '',
				resolvedMember?.user?.avatar_url
			);
			if (response?.channel_id) {
				const channelMode = ChannelStreamMode.STREAM_MODE_DM;
				await sendInviteMessage(
					`Funds Transferred: ${TOKEN_SEND_FLOWER}₫ | ${tokenEvent.note}`,
					response.channel_id,
					channelMode,
					TypeMessage.SendToken
				);
			}
		} catch (error) {
			console.error('Failed to send flower:', error);
		}
	}, [
		clanId,
		createDirectMessageWithUser,
		dispatch,
		member,
		mmnRef,
		myProfile.userId,
		myProfile?.userProfile?.user?.username,
		participantId,
		sendInviteMessage,
		t,
		userWallet?.balance
	]);

	if (!contextMenu || !participantId) return null;

	return (
		<div
			ref={menuRef}
			className="mz-voice-context-menu contexify fixed z-30 flex min-w-[220px] flex-col rounded-md border border-border bg-theme-setting-nav p-1.5 text-sm text-theme-primary !bg-theme-contexify !opacity-100"
			style={{ top: contextMenu.position.y, left: contextMenu.position.x }}
		>
			<div className="flex flex-col gap-1.5 px-2.5 py-1.5">
				<div className="flex items-center justify-between">
					<span className="text-theme-primary-active">{t('userVolume')}</span>
					<span className="text-xs text-theme-primary-hover">{volume}%</span>
				</div>
				<input
					type="range"
					min={0}
					max={USER_VOLUME_MAX}
					step={1}
					value={volume}
					onChange={(e) => dispatch(appActions.setVoiceUserVolume({ userId: participantId, percent: Number(e.target.value) }))}
					className="h-1 w-full cursor-pointer accent-buttonPrimary"
					data-e2e={generateE2eId('clan_page.screen.voice_room.input.user_volume')}
				/>
			</div>
			<div className="contexify_separator" />
			<button
				className="flex w-full cursor-pointer items-center justify-between rounded px-2.5 py-2 text-theme-primary-active hover:bg-item-hover"
				onClick={handleGiveFlowers}
				data-e2e={generateE2eId('clan_page.screen.voice_room.button.send_flower')}
			>
				<span>{t('giveFlowers')}</span>
				<MezonIcon icon={MzIcons16.mzGift} className="text-[var(--mz-icon)]" />
			</button>
			{canManageVoice && (
				<button
					disabled={isMuting}
					className="flex w-full cursor-pointer items-center justify-between rounded px-2.5 py-2 text-[#E13542] hover:bg-[#f67e882a] disabled:cursor-not-allowed disabled:opacity-50"
					onClick={() => void handleMute()}
					data-e2e={generateE2eId('clan_page.screen.voice_room.button.mute_mic')}
				>
					<span>{t('muteMic')}</span>
					{isMuting ? (
						<div className="h-4 w-4 animate-spin rounded-full border-2 border-[#E13542] border-t-transparent" />
					) : (
						<MezonIcon icon={MzIcons16.mzMicOff} />
					)}
				</button>
			)}
			{canManageVoice && (
				<button
					disabled={isKicking}
					className="flex w-full cursor-pointer items-center justify-between rounded px-2.5 py-2 text-[#E13542] hover:bg-[#f67e882a] disabled:cursor-not-allowed disabled:opacity-50"
					onClick={() => void handleKick()}
					data-e2e={generateE2eId('clan_page.screen.voice_room.button.kick')}
				>
					<span>{t('member.kick')}</span>
					{isKicking ? (
						<div className="h-4 w-4 animate-spin rounded-full border-2 border-[#E13542] border-t-transparent" />
					) : (
						<MezonIcon icon={MzIcons16.mzCloseCircle} />
					)}
				</button>
			)}
			<div className="contexify_separator" />
			<ButtonCopy
				className="flex w-full flex-row-reverse justify-between rounded !px-2.5 !py-2"
				title={t('copyUserId')}
				copyText={member?.id || participantId}
			/>
		</div>
	);
};
