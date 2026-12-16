import { getShowName, useColorsRoleById } from '@mezon/core';
import {
	selectAllAccount,
	selectDirectById,
	selectMemberByIdAndClanId,
	selectMemberClanByUserId,
	selectMemberGroupByUserId,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import type { IMessageWithUser } from '@mezon/utils';
import {
	DEFAULT_MESSAGE_CREATOR_NAME_DISPLAY_COLOR,
	TypeMessage,
	convertTimeStringI18n,
	convertUnixSecondsToTimeString,
	createImgproxyUrl,
	generateE2eId,
	isRealClanId
} from '@mezon/utils';
import { ChannelStreamMode } from 'mezon-js';
import { useTranslation } from 'react-i18next';
import { ProNameBadge, UserMessageClanBadge } from '../ProfileBadges';
import getPendingNames from './usePendingNames';

type IMessageHeadProps = {
	message: IMessageWithUser;
	mode?: number;
	onClick?: (e: React.MouseEvent<HTMLImageElement, MouseEvent>) => void;
	isDM?: boolean;
	isSearchMessage?: boolean;
};

const EphemeralSenderName = ({ message, isDM }: Pick<IMessageHeadProps, 'message' | 'isDM'>) => {
	const { sender_id: senderId, clan_id: clanId, channel_id: channelId } = message;
	return useAppSelector((state) => {
		if (!isDM) {
			const member = isRealClanId(clanId) ? selectMemberByIdAndClanId(state, clanId, senderId) : selectMemberClanByUserId(state, senderId);
			return getShowName(
				member?.clan_nick || message.clan_nick || '',
				member?.user?.display_name || message.display_name || '',
				member?.user?.username || message.username || '',
				senderId
			);
		}

		const account = selectAllAccount(state)?.user;
		const user = account?.id === senderId ? account : selectMemberGroupByUserId(state, channelId, senderId)?.user;
		if (user?.display_name) return user.display_name;

		const direct = selectDirectById(state, channelId);
		const index = direct?.user_ids?.indexOf(senderId) ?? -1;
		return direct?.display_names?.[index] || message.display_name || user?.username || message.username || null;
	});
};

const BaseMessageHead = ({
	message,
	mode,
	onClick,
	isDM,
	isSearchMessage,
	userRolesClan,
	clanNickFromStore
}: IMessageHeadProps & { userRolesClan?: ReturnType<typeof useColorsRoleById>; clanNickFromStore?: string }) => {
	const { t, i18n } = useTranslation('common');
	const messageTime = message?.create_time_seconds
		? convertUnixSecondsToTimeString(message.create_time_seconds, t, i18n.language)
		: convertTimeStringI18n((message as any)?.create_time || '', t, i18n.language);
	const usernameSender = message?.username;
	const clanNick = message?.clan_nick || clanNickFromStore || '';
	const displayName = message?.display_name;

	const { pendingClannick, pendingDisplayName, pendingUserName } = getPendingNames(
		message,
		clanNick ?? '',
		displayName ?? '',
		usernameSender ?? '',
		clanNick ?? '',
		message?.display_name ?? '',
		message?.username ?? ''
	);

	const nameShowed = getShowName(
		clanNick ? clanNick : (pendingClannick ?? ''),
		displayName ? displayName : (pendingDisplayName ?? ''),
		usernameSender ? usernameSender : (pendingUserName ?? ''),
		message?.sender_id ?? '',
		message.isSending
	);

	const priorityName = message.display_name ? message.display_name : message.username;
	const isAnonymous = message.sender_id === process.env.NX_CHAT_APP_ANNONYMOUS_USER_ID;
	const senderName = mode === ChannelStreamMode.STREAM_MODE_CHANNEL || mode === ChannelStreamMode.STREAM_MODE_THREAD ? nameShowed : priorityName;
	const shouldResolveEphemeralName = message.code === TypeMessage.Ephemeral && message.sender_id && !message.isAnonymous;

	return (
		<>
			<div
				className={`text-base font-medium tracking-normal break-all username text-theme-primary-active flex items-center ${onClick ? 'mz-hover cursor-pointer' : ''}`}
				onClick={onClick}
				role={onClick ? 'button' : undefined}
				style={{
					letterSpacing: '-0.01rem',
					color:
						mode === ChannelStreamMode.STREAM_MODE_CHANNEL || mode === ChannelStreamMode.STREAM_MODE_THREAD
							? (userRolesClan?.highestPermissionRoleColor ?? DEFAULT_MESSAGE_CREATOR_NAME_DISPLAY_COLOR)
							: DEFAULT_MESSAGE_CREATOR_NAME_DISPLAY_COLOR
				}}
				data-e2e={generateE2eId('base_profile.display_name')}
			>
				{shouldResolveEphemeralName ? <EphemeralSenderName message={message} isDM={isDM} /> : senderName}
				{isAnonymous && !message.isSending ? (
					<div className="rounded-full flex items-center justify-center ml-1">
						<MezonIcon icon={MzIcons16.mzAnonymous} className="text-[var(--mz-icon)]" />
					</div>
				) : (
					<>
						{isSearchMessage ? (
							<ProNameBadge userId={message.sender_id} anonymous={isAnonymous || Boolean(message.isAnonymous)} className="ml-1" />
						) : (
							<UserMessageClanBadge
								userId={message.sender_id}
								anonymous={isAnonymous || Boolean(message.isAnonymous)}
								className="ml-1"
							/>
						)}
						{userRolesClan?.highestPermissionRoleIcon &&
							mode !== ChannelStreamMode.STREAM_MODE_DM &&
							mode !== ChannelStreamMode.STREAM_MODE_GROUP && (
								<img
									loading="lazy"
									src={createImgproxyUrl(userRolesClan.highestPermissionRoleIcon)}
									alt=""
									data-ignore-on-paste="true"
									className="'w-5 h-5 ml-1"
								/>
							)}
					</>
				)}
			</div>
			<div className="pl-1 pt-[5px] text-theme-primary text-[12px] font-medium">{messageTime}</div>
		</>
	);
};

export const DMMessageHead = (props: Omit<IMessageHeadProps, 'isDM'>) => {
	return <BaseMessageHead {...props} isDM={true} />;
};

export const ClanMessageHead = (props: Omit<IMessageHeadProps, 'isDM' | 'isSearchMessage'>) => {
	const userRolesClan = useColorsRoleById(props.message?.sender_id);
	return <BaseMessageHead {...props} isDM={false} userRolesClan={userRolesClan} />;
};

export const SearchClanMessageHead = (props: Omit<IMessageHeadProps, 'isDM' | 'isSearchMessage'>) => {
	const userRolesClan = useColorsRoleById(props.message?.sender_id);
	const userClan = useAppSelector((state) => selectMemberClanByUserId(state, props.message?.sender_id || ''));
	const clanNickFromStore = userClan?.clan_nick;
	return <BaseMessageHead {...props} isDM={false} isSearchMessage={true} userRolesClan={userRolesClan} clanNickFromStore={clanNickFromStore} />;
};

const MessageHead = (props: IMessageHeadProps) => {
	const { isSearchMessage, ...headProps } = props;

	if (headProps.isDM || headProps.mode === ChannelStreamMode.STREAM_MODE_DM || headProps.mode === ChannelStreamMode.STREAM_MODE_GROUP) {
		return <DMMessageHead {...headProps} isSearchMessage={isSearchMessage} />;
	}

	if (isSearchMessage) {
		return <SearchClanMessageHead {...headProps} />;
	}

	return <ClanMessageHead {...headProps} />;
};

export default MessageHead;
