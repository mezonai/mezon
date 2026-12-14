import { useAppNavigation } from '@mezon/core';
import type { ChannelsEntity, ThreadsEntity } from '@mezon/store';
import {
	appActions,
	channelMetaActions,
	channelsActions,
	selectAllChannelMembers,
	selectLastMessageIdByChannelId,
	selectMemberClanByUserId,
	selectMessageEntityById,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import type { IChannelMember } from '@mezon/utils';
import { convertTimeMessage, createImgproxyUrl, generateE2eId } from '@mezon/utils';
import type { MutableRefObject } from 'react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import AvatarGroup, { AvatarCount } from '../../../../Avatar/AvatarGroup';
import { AvatarImage } from '../../../../AvatarImage/AvatarImage';
import { useMessageSender } from '../../../../MessageWithUser/useMessageSender';
import { ProNameBadge, UserAvatarFrame } from '../../../../ProfileBadges';
import ThreadModalContent from './ThreadModalContent';

type ThreadItemProps = {
	thread: ThreadsEntity;
	isPublicThread?: boolean;
	preventClosePannel: MutableRefObject<boolean>;
};

const ThreadItem = ({ thread, isPublicThread = false, preventClosePannel }: ThreadItemProps) => {
	const { i18n } = useTranslation();
	const navigate = useNavigate();
	const { toChannelPage } = useAppNavigation();
	const dispatch = useAppDispatch();
	const threadMembers = useSelector((state) => selectAllChannelMembers(state, thread?.channel_id || '0'));

	const messageId = useAppSelector((state) => selectLastMessageIdByChannelId(state, thread.channel_id as string));
	const message = useAppSelector((state) =>
		selectMessageEntityById(state, thread.channel_id as string, messageId || thread?.last_sent_message?.id)
	);
	const senderId = (message?.user?.id || thread?.last_sent_message?.sender_id || thread?.creator_id) as string;
	const user = useAppSelector((state) => selectMemberClanByUserId(state, senderId)) as IChannelMember;
	const { avatarImg, username } = useMessageSender(user);
	const senderDisplayName = user?.clan_nick || user?.user?.display_name || username || user?.user?.username || '';
	const senderAvatarUrl = user?.clan_avatar || user?.user?.avatar_url || avatarImg || '';

	const previewAvatarList = useMemo(() => {
		if (threadMembers && threadMembers.length > 0) {
			return threadMembers.slice(0, 5);
		}
		return [];
	}, [threadMembers]);

	const timeMessage = useMemo(() => {
		if (message && message.create_time_seconds) {
			const lastTime = convertTimeMessage(message.create_time_seconds, i18n.language);
			return lastTime;
		} else {
			if (thread && thread.last_sent_message && thread.last_sent_message.timestamp_seconds) {
				const lastTime = convertTimeMessage(thread.last_sent_message.timestamp_seconds, i18n.language);
				return lastTime;
			}
		}
	}, [message, thread, i18n.language]);

	const handleLinkThread = (channelId: string, clanId: string) => {
		preventClosePannel.current = false;
		dispatch(channelsActions.upsertOne({ clanId, channel: thread as ChannelsEntity }));
		dispatch(
			channelMetaActions.upsertOne({
				clanId,
				id: thread.id,
				isMute: false,
				lastSeenTimestamp: thread.last_seen_message?.timestamp_seconds || 0,
				senderId: '0',
				lastSentTimestamp: thread.last_sent_message?.timestamp_seconds || 0
			})
		);
		dispatch(appActions.setIsShowCanvas(false));
		navigate(toChannelPage(channelId, clanId));
	};

	return (
		<div
			onClick={() => handleLinkThread(thread.channel_id as string, thread.clan_id || '0')}
			className="relative overflow-hidden p-4 mb-2 cursor-pointer rounded-lg h-[72px] bg-item-theme"
			role="button"
			data-e2e={generateE2eId('chat.channel_message.header.button.thread.item')}
		>
			<div className="flex flex-row justify-between items-center gap-3">
				<div className="flex flex-col gap-1 flex-1 min-w-0">
					<p className="text-base font-semibold leading-5 one-line">{thread?.channel_label}</p>
					<div className="flex flex-row items-center h-6 min-w-0">
						<div className="mr-2 shrink-0">
							<UserAvatarFrame userId={senderId}>
								<AvatarImage
									alt={`${senderDisplayName}'s avatar`}
									username={senderDisplayName}
									className="size-4 rounded-md object-cover"
									srcImgProxy={createImgproxyUrl(senderAvatarUrl, { width: 100, height: 100, resizeType: 'fill-down' })}
									src={senderAvatarUrl}
								/>
							</UserAvatarFrame>
						</div>
						<div className="inline-flex items-center shrink-0">
							<span className="max-w-[150px] overflow-hidden text-ellipsis whitespace-nowrap text-[var(--mz-author,var(--text-theme-primary-active))] text-sm font-semibold leading-4">
								{senderDisplayName}
							</span>
							<ProNameBadge userId={senderId} className="ml-1" />
							<span className="text-[var(--mz-author,var(--text-theme-primary-active))] text-sm font-semibold leading-4">:&nbsp;</span>
						</div>
						<div className="min-w-0 flex-1">
							<ThreadModalContent message={message} thread={thread as ChannelsEntity} />
						</div>
						{!!timeMessage && (
							<div className="overflow-x-hidden shrink-0">
								<p className="text-xs font-medium leading-4 ml-2">
									<span className="truncate text-theme-primary">•&nbsp;{timeMessage}</span>
								</p>
							</div>
						)}
					</div>
				</div>
				<div className="w-[120px] shrink-0">
					{threadMembers && (
						<AvatarGroup className="flex justify-end items-center">
							{previewAvatarList?.map((avatar, index) => (
								<UserAvatarFrame
									key={(avatar.clan_avatar || avatar.user?.avatar_url || avatar.id) + index}
									userId={avatar?.user?.id || avatar?.id}
								>
									<AvatarImage
										alt={avatar?.clan_nick || avatar?.user?.display_name || avatar?.user?.username || 'avatar'}
										username={avatar?.clan_nick || avatar?.user?.display_name || avatar?.user?.username || ''}
										src={avatar.clan_avatar || avatar.user?.avatar_url || ''}
										srcImgProxy={createImgproxyUrl(avatar.clan_avatar || avatar.user?.avatar_url || '', {
											width: 100,
											height: 100,
											resizeType: 'fill-down'
										})}
										className="object-cover h-6 w-6 min-w-6 min-h-6 max-w-6 max-h-6 rounded-full"
									/>
								</UserAvatarFrame>
							))}
							{threadMembers && threadMembers.length > 5 && (
								<AvatarCount number={threadMembers?.length - 5 > 50 ? 50 : threadMembers?.length - 5} />
							)}
						</AvatarGroup>
					)}
				</div>
			</div>
		</div>
	);
};

export default ThreadItem;
