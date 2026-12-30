import { useCdnUrlSigner } from '@mezon/core';
import {
	attachmentActions,
	getStore,
	selectCurrentChannel,
	selectCurrentClanId,
	selectCurrentDM,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons32 } from '@mezon/ui';
import type { IMessageWithUser } from '@mezon/utils';
import {
	EMimeTypes,
	ETypeLinkMedia,
	createImgproxyUrl,
	filterExpiredPresignAttachments,
	generateAttachmentId,
	getMessageCreateTimeSeconds,
	hasActivePresignPendingAttachments,
	isAttachmentPresignPendingForMessage,
	isMediaTypeNotSupported,
	isRealClanId,
	isTranscodedVideoContainer
} from '@mezon/utils';

import type { ApiMessageAttachment, ChannelStreamMode } from 'mezon-js';
import { memo, useCallback, useMemo } from 'react';
import { MessageAudio } from './MessageAudio/MessageAudio';
import { usePresignRefresh } from './usePresignRefresh';

type TimelineAttachmentProps = {
	message: IMessageWithUser;
	maxThumbnails?: number;
	mode?: ChannelStreamMode;
};

const classifyAttachments = (attachments: ApiMessageAttachment[]) => {
	const images: ApiMessageAttachment[] = [];
	const videos: ApiMessageAttachment[] = [];
	const audio: ApiMessageAttachment[] = [];
	const others: ApiMessageAttachment[] = [];

	attachments.forEach((attachment) => {
		if (isMediaTypeNotSupported(attachment.filetype, attachment.url)) {
			others.push(attachment);
			return;
		}

		if (
			((attachment.filetype?.includes(EMimeTypes.mp4) || attachment.filetype?.includes(EMimeTypes.mov)) &&
				!attachment.url?.includes(EMimeTypes.tenor)) ||
			(attachment.filetype?.startsWith(ETypeLinkMedia.VIDEO_PREFIX) && !attachment.filetype?.endsWith(ETypeLinkMedia.VIDEO_TS_FILE)) ||
			isTranscodedVideoContainer(attachment.url)
		) {
			videos.push(attachment);
			return;
		}

		if (attachment.filetype?.startsWith(ETypeLinkMedia.IMAGE_PREFIX) || attachment.filetype === EMimeTypes.sticker) {
			images.push(attachment);
			return;
		}

		if (attachment.filetype?.includes(EMimeTypes.audio)) {
			audio.push(attachment);
			return;
		}

		others.push(attachment);
	});

	return { images, videos, audio, others };
};

const TimelineAttachment = memo(({ message, maxThumbnails = 3, mode }: TimelineAttachmentProps) => {
	const dispatch = useAppDispatch();
	const messageCreateTimeSeconds = useMemo(() => getMessageCreateTimeSeconds(message), [message]);
	const validateAttachment = useMemo(() => {
		const rawAttachments = (message.attachments || []).filter((attachment) => Object.keys(attachment).length !== 0);
		return filterExpiredPresignAttachments(rawAttachments, message.content, messageCreateTimeSeconds);
	}, [message.attachments, message.content, messageCreateTimeSeconds]);

	const isPresignPendingForUrl = useCallback((url?: string) => isAttachmentPresignPendingForMessage(url, message), [message]);
	const cdnUrls = useMemo(() => validateAttachment.flatMap((attachment) => [attachment.url, attachment.thumbnail]), [validateAttachment]);
	const { signCdnUrl } = useCdnUrlSigner(cdnUrls, message.channel_id);

	// Topic rows are the ones users reported stuck: the presign update lands on the
	// parent channel copy and the topic copy never hears about it.
	const hasPresignPending = useMemo(
		() => hasActivePresignPendingAttachments(message.attachments, message.content),
		[message.attachments, message.content]
	);
	const parentChannelId = useAppSelector((state) => selectCurrentChannel(state)?.channel_id);
	usePresignRefresh({
		hasPresignPending,
		clanId: message.clan_id,
		bucketId: message.channel_id,
		parentChannelId,
		messageId: message.id,
		createTimeSeconds: messageCreateTimeSeconds,
		attachments: message.attachments,
		content: message.content
	});

	const { images, videos, audio } = useMemo(() => classifyAttachments(validateAttachment), [validateAttachment]);

	const mediaItems = useMemo(() => [...images, ...videos], [images, videos]);

	const visibleItems = useMemo(() => mediaItems.slice(0, maxThumbnails), [mediaItems, maxThumbnails]);
	const remainingCount = mediaItems.length - maxThumbnails;

	const handleClick = useCallback(
		async (attachmentData: ApiMessageAttachment) => {
			if (isPresignPendingForUrl(attachmentData.url)) return;

			const state = getStore()?.getState();
			const currentClanId = selectCurrentClanId(state);
			const currentDm = selectCurrentDM(state);
			const currentChannel = selectCurrentChannel(state);
			const currentChannelId = currentChannel?.id;
			const currentDmGroupId = currentDm?.id;

			if (!attachmentData) return;

			const enhancedAttachmentData = {
				...attachmentData,
				create_time_seconds: attachmentData?.create_time_seconds || message.create_time_seconds || Date.now() / 1000
			};

			dispatch(attachmentActions.setMode(mode));

			dispatch(
				attachmentActions.setCurrentAttachment({
					...enhancedAttachmentData,
					id: generateAttachmentId(attachmentData, message.id),
					uploader: enhancedAttachmentData.sender_id || message.sender_id,
					create_time_seconds: enhancedAttachmentData.create_time_seconds
				})
			);

			dispatch(attachmentActions.setOpenModalAttachment(true));
			dispatch(attachmentActions.setAttachment(enhancedAttachmentData.url));

			if ((currentClanId && currentChannelId) || currentDmGroupId) {
				const isRealClan = isRealClanId(currentClanId);
				const clanId = isRealClan ? currentClanId : '0';
				const channelId = isRealClan ? (currentChannelId as string) : (currentDmGroupId as string);
				const messageTimestamp = message.create_time_seconds ? message.create_time_seconds : undefined;
				const beforeTimestamp = messageTimestamp ? messageTimestamp + 86400 : undefined;
				dispatch(
					attachmentActions.fetchChannelAttachments({
						clanId,
						channelId,
						state: undefined,
						limit: 100,
						before: beforeTimestamp
					})
				).unwrap();
			}

			dispatch(attachmentActions.setMessageId(message.id));
		},
		[message, mode, dispatch, isPresignPendingForUrl]
	);

	if (mediaItems.length === 0 && audio.length === 0) return null;

	return (
		<div className="flex flex-col gap-2 mt-3">
			{mediaItems.length > 0 && (
				<div className="flex gap-2">
					{visibleItems.map((item, index) => {
						const isVideo =
							(item.filetype?.startsWith(ETypeLinkMedia.VIDEO_PREFIX) && !item.filetype?.endsWith(ETypeLinkMedia.VIDEO_TS_FILE)) ||
							item.filetype?.includes(EMimeTypes.mp4) ||
							item.filetype?.includes(EMimeTypes.mov) ||
							isTranscodedVideoContainer(item.url);
						const isPresignPending = isPresignPendingForUrl(item.url);

						const thumbnailUrl = isPresignPending
							? undefined
							: isVideo
								? item.thumbnail
									? createImgproxyUrl(signCdnUrl(item.thumbnail), {
											width: 120,
											height: 120,
											resizeType: 'fill'
										})
									: item.url
										? createImgproxyUrl(signCdnUrl(item.url), {
												width: 120,
												height: 120,
												resizeType: 'fill'
											})
										: undefined
								: createImgproxyUrl(signCdnUrl(item.url || ''), {
										width: 120,
										height: 120,
										resizeType: 'fill'
									});

						return (
							<div
								key={`${item.url}-${index}`}
								className={`relative w-[50px] h-[50px] rounded-lg overflow-hidden transition-opacity ${
									isPresignPending ? 'cursor-default' : 'cursor-pointer hover:opacity-90'
								}`}
								onClick={() => handleClick(item)}
							>
								{thumbnailUrl ? (
									<img src={thumbnailUrl} alt="" className="w-full h-full object-cover" />
								) : isVideo && item.url && !isPresignPending ? (
									<video src={signCdnUrl(item.url)} className="w-full h-full object-cover" muted playsInline preload="none" />
								) : (
									<div className="w-full h-full bg-bgLightSecondary dark:bg-bgSecondary" />
								)}
								{isVideo && (
									<div className="absolute inset-0 flex items-center justify-center bg-black bg-opacity-30">
										<MezonIcon icon={MzIcons32.mzPlay} className="text-white" />
									</div>
								)}
								{index === maxThumbnails - 1 && remainingCount > 0 && (
									<div className="absolute inset-0 flex items-center justify-center bg-black bg-opacity-60">
										<span className="text-white text-2xl font-bold">+{remainingCount}</span>
									</div>
								)}
							</div>
						);
					})}
				</div>
			)}
			{audio.length > 0 &&
				audio
					.filter((audioItem) => !isPresignPendingForUrl(audioItem.url))
					.map((audioItem, index) => (
						<MessageAudio
							key={`${index}_${audioItem.url}`}
							attachment={audioItem}
							src={signCdnUrl(audioItem.url || '')}
							channelId={message.channel_id}
							topicId={message.topic_id}
							messageId={message.id}
							senderName={message.clan_nick || message.display_name || message.username}
						/>
					))}
		</div>
	);
});

TimelineAttachment.displayName = 'TimelineAttachment';

export default TimelineAttachment;
