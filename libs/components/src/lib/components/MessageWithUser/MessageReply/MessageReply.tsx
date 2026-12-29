import { mezonAppIcon } from '@mezon/assets';
import { getShowName } from '@mezon/core';
import {
	getStoreAsync,
	messagesActions,
	selectCurrentChannelId,
	selectMemberClanByUserId,
	selectMemberGroupByUserId,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { Icons, MezonIcon, MzIcons20 } from '@mezon/ui';
import type { IMessageWithUser } from '@mezon/utils';
import { NX_CHAT_APP_ANNONYMOUS_USER_ID, createImgproxyUrl, generateE2eId, getAvatarForPrioritize } from '@mezon/utils';

import { useCallback, useMemo, useRef } from 'react';
import { AvatarImage } from '../../AvatarImage/AvatarImage';

import { ChannelStreamMode, safeJSONParse } from 'mezon-js';
import { useTranslation } from 'react-i18next';
import { ProNameBadge, UserAvatarFrame } from '../../ProfileBadges';
import { MessageLine } from '../MessageLine';
type MessageReplyProps = {
	message: IMessageWithUser;
	mode?: number;
	onClick?: (e: React.MouseEvent<HTMLImageElement, MouseEvent>) => void;
	isAnonymousReplied?: boolean;
	isTopic?: boolean;
};

const MessageReply: React.FC<MessageReplyProps> = ({ message, mode, onClick, isTopic, isAnonymousReplied }) => {
	const { t } = useTranslation('message');
	const ref = message?.references?.[0];
	const senderIdMessageRef = ref?.message_sender_id as string;
	const messageIdRef = ref?.message_ref_id;
	const refClanNick = ref?.message_sender_clan_nick?.trim() || '';
	const refDisplayName = ref?.message_sender_display_name?.trim() || '';
	const messageUsernameSenderRef = ref?.message_sender_username ?? '';
	const refUsername = messageUsernameSenderRef.trim();
	const hasServerRefName = Boolean(refClanNick || refDisplayName || refUsername);
	const isChannelMode = mode === ChannelStreamMode.STREAM_MODE_CHANNEL || mode === ChannelStreamMode.STREAM_MODE_THREAD;
	const messageSender = useAppSelector((state) => {
		if (!senderIdMessageRef || hasServerRefName) return undefined;
		if (isChannelMode) {
			return selectMemberClanByUserId(state, senderIdMessageRef);
		}
		const dmChannelId = message.channel_id;
		if (!dmChannelId) return undefined;
		return selectMemberGroupByUserId(state, dmChannelId, senderIdMessageRef);
	});
	const rawRefContent = ref?.content;
	const content = useMemo(() => safeJSONParse(rawRefContent ?? '{}'), [rawRefContent]);
	const hasAttachmentInMessageRef = ref?.has_attachment;
	const isEmbedMessage = !content?.t && content?.embed;
	const isPollMessageRef = !!(content?.poll_id || (content?.question && content?.answers));

	const dispatch = useAppDispatch();

	const getIdMessageToJump = useCallback(
		async (e: React.MouseEvent<HTMLDivElement | HTMLSpanElement>) => {
			e.stopPropagation();
			if (messageIdRef) {
				const store = await getStoreAsync();
				const currentChannelId = selectCurrentChannelId(store.getState());
				dispatch(
					messagesActions.jumpToMessage({
						clanId: message?.clan_id || '0',
						messageId: messageIdRef,
						channelId: currentChannelId || message?.channel_id || '0',
						topicId: isTopic ? message?.channel_id || '0' : undefined
					})
				);
			}
		},
		[dispatch, message?.channel_id, message?.clan_id, messageIdRef, isTopic]
	);

	const markUpOnReplyParent = useRef<HTMLDivElement | null>(null);

	const nameShowed = getShowName(
		refClanNick || messageSender?.clan_nick || '',
		refDisplayName || messageSender?.user?.display_name || '',
		refUsername || messageSender?.user?.username || '',
		senderIdMessageRef ?? ''
	);

	const priorityDisplayName = refDisplayName || messageSender?.user?.display_name || messageUsernameSenderRef || messageSender?.user?.username;

	const getAvatarProps = () => {
		if (senderIdMessageRef === '0') {
			return {
				srcImgProxy: mezonAppIcon,
				src: mezonAppIcon
			};
		}

		const messageRefAvatar = ref?.message_sender_avatar ?? '';
		if (hasServerRefName) {
			return {
				srcImgProxy: createImgproxyUrl(messageRefAvatar, { width: 100, height: 100, resizeType: 'fill-down' }),
				src: messageRefAvatar
			};
		}
		const userAvatar = getAvatarForPrioritize(messageSender?.clan_avatar, messageSender?.user?.avatar_url) || '';

		const finalAvatar = isChannelMode ? userAvatar || messageRefAvatar : messageRefAvatar;
		return {
			srcImgProxy: createImgproxyUrl(finalAvatar, { width: 100, height: 100, resizeType: 'fill-down' }),
			src: finalAvatar
		};
	};

	const avatarProps = getAvatarProps();

	return (
		<div
			className="overflow-x-clip overflow-y-visible max-w-[97%] h-[24px]"
			ref={markUpOnReplyParent}
			data-e2e={generateE2eId('replied_message.item')}
		>
			{message.references?.[0].message_ref_id && message.references?.[0].message_ref_id !== '0' ? (
				<div className="rounded flex flex-row gap-1 items-center justify-start w-fit text-[14px] ml-9 mb-[-5px] replyMessage">
					<Icons.ReplyCorner />
					<div className="flex flex-row gap-1 pr-12 items-center w-full h-[33px] pb-[4px]">
						<div onClick={onClick} className="w-5 h-5">
							<UserAvatarFrame userId={senderIdMessageRef} anonymous={isAnonymousReplied}>
								<AvatarImage
									className="w-5 h-5"
									alt="user avatar"
									username={messageUsernameSenderRef}
									srcImgProxy={avatarProps.srcImgProxy}
									src={avatarProps.src}
									isAnonymous={isAnonymousReplied}
									useUserPlaceholder={isChannelMode}
								/>
							</UserAvatarFrame>
						</div>

						<div className="gap-1 flex flex-row items-center w-full">
							<span
								onClick={onClick}
								className="h-6 text-theme-link font-bold hover:underline cursor-pointer tracking-wide whitespace-nowrap"
								data-e2e={generateE2eId('replied_message.username')}
							>
								{isChannelMode ? nameShowed : priorityDisplayName}
							</span>
							<ProNameBadge userId={senderIdMessageRef} anonymous={isAnonymousReplied} />
							{hasAttachmentInMessageRef || isEmbedMessage ? (
								<div className=" flex flex-row items-center text-theme-primary">
									<div
										onClick={getIdMessageToJump}
										className="text-[14px] pr-1  cursor-pointer italic   w-fit one-line break-all pt-0"
									>
										{t('clickToSeeAttachment')}
									</div>
									<MezonIcon icon={MzIcons20.mzFileImage} className="text-[var(--mz-icon)]" />
								</div>
							) : isPollMessageRef ? (
								<div
									onClick={getIdMessageToJump}
									className="flex flex-row items-center gap-1 text-theme-primary opacity-60 cursor-pointer italic text-[14px]"
								>
									<span>📊</span>
									<span>{t('poll.pollLabel', { defaultValue: '[Poll]' })}</span>
								</div>
							) : (
								<div className="h-6 overflow-hidden flex-1">
									<MessageLine
										isEditted={false}
										isTokenClickAble={false}
										isJumMessageEnabled={true}
										onClickToMessage={getIdMessageToJump}
										content={content}
										isAnonymous={senderIdMessageRef === NX_CHAT_APP_ANNONYMOUS_USER_ID}
										messageId={message.id}
										isReply={true}
									/>
								</div>
							)}
						</div>
					</div>
				</div>
			) : (
				<div className="rounded flex flex-row gap-1 items-center justify-start w-fit text-[14px] ml-9 mb-[-5px] mt-1 replyMessage h-[24px]">
					<Icons.ReplyCorner />
					<div className="flex flex-row gap-1 mb-2 pr-12 items-center">
						<div className="rounded-full flex items-center justify-center text-theme-primary-active size-6 bg-item-theme">
							<MezonIcon icon={MzIcons20.mzReply} className="text-[var(--mz-icon)]" />
						</div>
						<i className="text-theme-primary text-[13px]">{t('messageDeleteReply')}</i>
					</div>
				</div>
			)}
		</div>
	);
};

export default MessageReply;
