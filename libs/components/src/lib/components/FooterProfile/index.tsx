import { useAuth, useDirect, useSendInviteMessage, useSettingFooter } from '@mezon/core';
import type { ChannelsEntity } from '@mezon/store';
import {
	TOKEN_FAILED_STATUS,
	TOKEN_SUCCESS_STATUS,
	authActions,
	giveCoffeeActions,
	selectAccountCustomStatus,
	selectInfoSendToken,
	selectIsInCall,
	selectIsJoin,
	selectIsLiveActive,
	selectMemberCustomStatusById,
	selectShowModalCustomStatus,
	selectShowModalSendToken,
	selectStatusMenu,
	selectVoiceJoined,
	selectWalletDetail,
	useAppDispatch,
	useAppSelector,
	userClanProfileActions
} from '@mezon/store';
import { useMezon } from '@mezon/transport';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import {
	CURRENCY,
	ESummaryInfo,
	EUserStatus,
	ONE_MINUTE_MS,
	TypeMessage,
	compareBigInt,
	createImgproxyUrl,
	formatBalanceToString,
	formatMoney,
	generateE2eId
} from '@mezon/utils';
import type { ApiTokenSentEvent } from 'mezon-js';
import { ChannelStreamMode } from 'mezon-js';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { AvatarImage } from '../AvatarImage/AvatarImage';
import VerifiedBadge from '../ContactLinkReminder/VerifiedBadge';
import { isContactVerified } from '../ContactLinkReminder/contactLink';
import { UserStatusIconDM } from '../MemberProfile';
import { SfuVoiceInfo } from '../MezonSfuVoiceChannel';
import { NoiseSuppressionStatus } from '../MezonSfuVoiceChannel/NoiseSuppressionStatus';
import ModalCustomStatus from '../ModalUserProfile/StatusProfile/ModalCustomStatus';
import ModalSendToken from '../ModalUserProfile/StatusProfile/ModalSendToken';
import { ProNameBadge, UserAvatarFrame } from '../ProfileBadges';
import StreamInfo from '../StreamInfo';
import { LiveInfo } from '../StreamPlayer';
import TransactionHistory from '../TransactionHistory';
import ModalFooterProfile from './ModalFooterProfile';
export type FooterProfileProps = {
	name: string;
	status?: boolean;
	avatar: string;
	userId?: string;
	channelCurrent?: ChannelsEntity | null;
	isDM: boolean;
	username: string;
};

function FooterProfile({ name, status, avatar, userId, isDM, username }: FooterProfileProps) {
	const dispatch = useAppDispatch();
	const showModalCustomStatus = useSelector(selectShowModalCustomStatus);
	const showModalSendToken = useSelector(selectShowModalSendToken);
	const infoSendToken = useSelector(selectInfoSendToken);
	const userStatusProfile = useSelector(selectAccountCustomStatus);
	const statusMenu = useSelector(selectStatusMenu);
	const userWallet = useSelector(selectWalletDetail);
	const myProfile = useAuth();
	const userMemberStatus = useAppSelector((state) => selectMemberCustomStatusById(state, myProfile.userId as string));
	const resolvedUserId = userId || myProfile.userId;
	const { t } = useTranslation(['setting', 'token']);
	const { t: tUserProfile } = useTranslation('userProfile');
	const { mmnRef } = useMezon();

	const userCustomStatus = useMemo(() => {
		const userCustomStatus = myProfile.userProfile?.user?.user_status;
		return userCustomStatus;
	}, [myProfile, myProfile.userProfile?.user?.user_status]);

	const userStatus = useMemo(() => {
		const userStatus = myProfile.userProfile?.user?.status || EUserStatus.ONLINE;
		return userStatus;
	}, [myProfile, myProfile.userProfile?.user?.status]);

	const presenceStatusLabel = useMemo(() => {
		switch (userStatus) {
			case EUserStatus.IDLE:
				return tUserProfile('statusProfile.statusOptions.idle');
			case EUserStatus.DO_NOT_DISTURB:
				return tUserProfile('statusProfile.statusOptions.doNotDisturb');
			case EUserStatus.INVISIBLE:
				return tUserProfile('statusProfile.statusOptions.invisible');
			case EUserStatus.ONLINE:
			default:
				return tUserProfile('statusProfile.statusOptions.online');
		}
	}, [userStatus, tUserProfile]);

	const isVerified = isContactVerified(myProfile.userProfile?.email, myProfile.userProfile?.user?.phone_number);

	const footerStatusLine = useMemo(() => {
		const custom = userCustomStatus?.trim();
		return custom || presenceStatusLabel;
	}, [userCustomStatus, presenceStatusLabel]);

	const [token, setToken] = useState<number>(0);
	const [selectedUserId, setSelectedUserId] = useState<string>('');
	const [note, setNote] = useState<string>('Transfer funds');
	const [extraAttribute, setExtraAttribute] = useState<string>('');
	const [error, setError] = useState<string | null>(null);
	const [userSearchError, setUserSearchError] = useState<string | null>(null);
	const [sendTokenInputsState, setSendTokenInputsState] = useState<{
		isSendTokenInputDisabled: boolean;
		isUserSelectionDisabled: boolean;
	}>({
		isSendTokenInputDisabled: false,
		isUserSelectionDisabled: false
	});
	const [isButtonDisabled, setIsButtonDisabled] = useState(false);

	const { createDirectMessageWithUser } = useDirect({ suppressDeniedToast: true });
	const { sendInviteMessage } = useSendInviteMessage();

	const handleCloseModalCustomStatus = () => {
		dispatch(userClanProfileActions.setShowModalCustomStatus(false));
		closeSetCustomStatus();
	};

	const { setIsShowSettingFooterStatus, setIsUserProfile } = useSettingFooter();
	const openSetting = () => {
		setIsUserProfile(true);
		setIsShowSettingFooterStatus(true);
	};

	const handleCloseModalSendToken = () => {
		setIsButtonDisabled(false);
		setToken(0);
		setSelectedUserId('');
		setNote('transfer funds');
		setUserSearchError('');
		setError('');
		setSendTokenInputsState({ isSendTokenInputDisabled: false, isUserSelectionDisabled: false });
		dispatch(giveCoffeeActions.setShowModalSendToken(false));
		dispatch(giveCoffeeActions.setInfoSendToken(null));
	};

	const sendNotificationMessage = useCallback(
		async (userId: string, tokenValue: number, note: string, username?: string, avatar?: string, display_name?: string) => {
			const response = await createDirectMessageWithUser(userId, display_name, username, avatar);
			if (response?.channel_id) {
				const channelMode = ChannelStreamMode.STREAM_MODE_DM;
				await sendInviteMessage(
					`Funds Transferred: ${formatMoney(tokenValue)}₫ | ${note}`,
					response.channel_id,
					channelMode,
					TypeMessage.SendToken
				);
			}
		},
		[createDirectMessageWithUser, sendInviteMessage]
	);

	const handleSaveSendToken = async (id?: string, username?: string, avatar?: string, display_name?: string) => {
		const userId = selectedUserId !== '' ? selectedUserId : id;
		if (userId === '') {
			setUserSearchError('Please select a user');
			return;
		}
		if (!Number.isSafeInteger(token) || token <= 0) {
			setError(t('token:toast.error.amountMustThanZero'));
			return;
		}
		const mmnClient = mmnRef.current;
		if (!mmnClient) {
			setError('MmnClient not initialized');
			return;
		}
		if (compareBigInt(userWallet?.balance || '', mmnClient.scaleAmountToDecimals(token)) < 0) {
			setError(`
				${t('token:toast.error.exceedWallet')} (${formatBalanceToString(userWallet?.balance)} ${CURRENCY.SYMBOL})`);
			return;
		}

		const tokenEvent: ApiTokenSentEvent = {
			sender_id: myProfile.userId as string,
			sender_name: myProfile?.userProfile?.user?.username as string,
			receiver_id: userId,
			amount: token,
			note,
			extra_attribute: infoSendToken?.extra_attribute ?? extraAttribute
		};

		setIsButtonDisabled(true);
		try {
			await dispatch(
				giveCoffeeActions.sendToken({
					tokenEvent: {
						...tokenEvent,
						receiver_name: username
					}
				})
			).unwrap();
			dispatch(giveCoffeeActions.setSendTokenEvent({ tokenEvent, status: TOKEN_SUCCESS_STATUS }));
			if (id) {
				await sendNotificationMessage(id, token, note ?? '', username, avatar, display_name).catch((notifyError) =>
					console.error('Failed to send token notification:', notifyError)
				);
			}
		} catch (err) {
			dispatch(giveCoffeeActions.setSendTokenEvent({ tokenEvent, status: TOKEN_FAILED_STATUS }));
		}
		handleCloseModalSendToken();
	};

	const handleClosePopup = () => {
		dispatch(giveCoffeeActions.setSendTokenEvent({ tokenEvent: null, status: TOKEN_FAILED_STATUS }));
		handleCloseModalSendToken();
		closeModalSendToken();
	};

	const loadParamsSendTokenFromURL = () => {
		const params = new URLSearchParams(window.location.search);
		const openPopup = params.get('openPopup') === 'true';
		if (!openPopup) return;

		const tokenParam = params.get('token');
		const userIdParam = params.get('userId');
		const noteParam = params.get('note');

		if (tokenParam) setToken(Number(tokenParam));
		if (userIdParam) setSelectedUserId(userIdParam);
		if (noteParam) setNote(noteParam);

		dispatch(giveCoffeeActions.setShowModalSendToken(true));
	};

	useEffect(() => {
		loadParamsSendTokenFromURL();
		dispatch(authActions.checkFormatSession());
	}, []);

	useEffect(() => {
		if (showModalSendToken && infoSendToken) {
			setToken(infoSendToken.amount ?? 0);
			setSelectedUserId(infoSendToken.receiver_id ?? '');
			setNote(infoSendToken.note ?? 'Transfer funds');
			setExtraAttribute(infoSendToken.extra_attribute ?? '');
			setSendTokenInputsState({
				isSendTokenInputDisabled: infoSendToken.amount !== 0,
				isUserSelectionDisabled: infoSendToken.receiver_id !== ''
			});
			const timer = setTimeout(() => {
				handleClosePopup();
			}, ONE_MINUTE_MS);

			return () => clearTimeout(timer);
		}
	}, [showModalSendToken, infoSendToken]);

	const rootRef = useRef<HTMLDivElement>(null);
	const modalControlRef = useRef<HTMLDivElement>(null);
	const isInCall = useSelector(selectIsInCall);
	const isJoin = useSelector(selectIsJoin);
	const isLiveActive = useSelector(selectIsLiveActive);
	const isVoiceJoined = useSelector(selectVoiceJoined);

	const [showProfile, setShowProfile] = useState(false);

	const [openHistoryModal, closeHistoryModal] = useModal(() => <TransactionHistory onClose={closeHistoryModal} />);

	const [openProfileModal, closeProfileModal] = useModal(() => {
		return (
			<div ref={rootRef}>
				<ModalFooterProfile
					userId={userId ?? ''}
					avatar={avatar}
					name={name}
					isDM={isDM}
					userStatusProfile={userStatusProfile}
					rootRef={rootRef}
					modalControlRef={modalControlRef}
					onCloseModal={() => {
						setShowProfile(false);
						closeProfileModal();
					}}
					onOpenHistory={openHistoryModal}
				/>
			</div>
		);
	}, [userStatusProfile, rootRef.current, avatar, name, modalControlRef]);

	const handleClick = () => {
		if (!showProfile) {
			setShowProfile(true);
			openProfileModal();
		} else {
			setShowProfile(false);
			closeProfileModal();
		}
	};
	const [openSetCustomStatus, closeSetCustomStatus] = useModal(() => {
		return (
			<ModalCustomStatus
				status={userCustomStatus}
				name={name}
				onClose={handleCloseModalCustomStatus}
				time_reset={userMemberStatus?.time_reset}
				no_clear={userMemberStatus?.no_clear}
			/>
		);
	}, [userCustomStatus, userMemberStatus?.time_reset, userMemberStatus?.no_clear]);

	const [openModalSendToken, closeModalSendToken] = useModal(() => {
		return (
			<ModalSendToken
				setToken={setToken}
				token={token}
				selectedUserId={selectedUserId}
				handleSaveSendToken={handleSaveSendToken}
				onClose={handleClosePopup}
				setSelectedUserId={setSelectedUserId}
				setNote={setNote}
				error={error}
				userSearchError={userSearchError}
				userId={myProfile.userId as string}
				note={note}
				sendTokenInputsState={sendTokenInputsState}
				infoSendToken={infoSendToken}
				isButtonDisabled={isButtonDisabled}
			/>
		);
	}, [token, selectedUserId, error, note, infoSendToken, isButtonDisabled, sendTokenInputsState, myProfile.userId]);

	useEffect(() => {
		if (showModalCustomStatus) {
			openSetCustomStatus();
			return;
		}
		if (showModalSendToken) {
			openModalSendToken();
		} else {
			closeModalSendToken();
		}
	}, [closeModalSendToken, openModalSendToken, openSetCustomStatus, showModalCustomStatus, showModalSendToken]);

	return (
		<div
			className={`mz-glass-surface mz-glass-pill fixed md:bottom-3 bottom-3 md:left-[12px] left-2 right-2 border border-theme-primary rounded-xl shadow-lg bg-theme-surface min-h-14 w-auto sbm:w-widthProfile z-10 overflow-hidden  ${
				statusMenu ? 'sbm:!w-widthProfile' : 'hidden'
			} sbm:block `}
			id="clan-footer"
		>
			{isInCall && <StreamInfo type={ESummaryInfo.CALL} />}
			{isJoin && <StreamInfo type={ESummaryInfo.STREAM} />}
			{isLiveActive && <LiveInfo />}
			{isVoiceJoined && <SfuVoiceInfo />}
			<div
				className={`mz-footer-profile-row flex items-center gap-2 pr-4 pl-2 py-2 font-title text-[15px]
			 font-[500]
			  transition
			 w-full group focus-visible:outline-none footer-profile  `}
			>
				<div className={`footer-profile h-10 flex-1 min-w-0 flex pl-2 items-center  text-theme-primary bg-item-hover rounded-md`}>
					<div
						ref={modalControlRef}
						className="cursor-pointer flex items-center gap-3 relative flex-1 min-w-0"
						onClick={handleClick}
						data-e2e={generateE2eId('footer_profile.avatar')}
					>
						<UserAvatarFrame userId={resolvedUserId}>
							<AvatarImage
								alt={''}
								username={username}
								className="min-w-8 min-h-8 max-w-8 max-h-8 flex-shrink-0"
								classNameText="font-semibold"
								srcImgProxy={createImgproxyUrl(avatar ?? '', { width: 100, height: 100, resizeType: 'fill-down' })}
								src={avatar}
							/>
						</UserAvatarFrame>
						<div className="absolute top-5 left-5" data-e2e={generateE2eId('icon.profile_status')}>
							<UserStatusIconDM status={userStatus as EUserStatus} />
						</div>
						<div className="flex flex-col overflow-hidden flex-1">
							<div className="flex items-center min-w-0">
								<p className="text-sm font-medium truncate text-theme-secondary" data-e2e={generateE2eId('footer_profile.name')}>
									{name}
								</p>
								{isVerified && (
									<VerifiedBadge className="w-3.5 h-3.5 ml-1" label={tUserProfile('verifiedAccount')} focusable={false} />
								)}
								<ProNameBadge userId={resolvedUserId} className="ml-1" />
							</div>
							<div
								className="text-[11px] text-left leading-[14px] max-w-[150px] max-sbm:max-w-[100px] text-theme-primary"
								data-e2e={generateE2eId('footer_profile.user_status')}
							>
								<NoiseSuppressionStatus fallback={footerStatusLine} />
							</div>
						</div>
					</div>
				</div>
				<div className="flex items-center gap-2">
					<MezonIcon icon={MzIcons20.mzMicOff} className="ml-auto opacity-80 text-[#f00] bg-item-hover hidden" />
					<MezonIcon icon={MzIcons20.mzHeadphones} className="ml-auto opacity-80 text-[var(--mz-icon)] bg-item-hover hidden" />
					<div
						onClick={openSetting}
						className="cursor-pointer ml-auto p-1 group/setting opacity-80  text-theme-primary bg-item-hover hover:rounded-md "
						data-e2e={generateE2eId(`user_setting.profile.button_setting`)}
						title={t('setting')}
					>
						<MezonIcon icon={MzIcons20.mzSettings} className="group-hover/setting:rotate-180 duration-500 text-[var(--mz-icon)]" />
					</div>
				</div>
			</div>
		</div>
	);
}

export default memo(FooterProfile, (prevProps, nextProps) => {
	return (
		prevProps.name === nextProps.name &&
		prevProps.status === nextProps.status &&
		prevProps.avatar === nextProps.avatar &&
		prevProps.userId === nextProps.userId &&
		prevProps.isDM === nextProps.isDM
	);
});
