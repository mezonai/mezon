import { useCdnUrlSigner } from '@mezon/core';
import { attachmentActions, useAppDispatch } from '@mezon/store';
import { createImgproxyUrl, generateAttachmentId, isRealClanId } from '@mezon/utils';
import type { ApiMessageAttachment, ChannelStreamMode } from 'mezon-js';

type NotificationImageAttachmentProps = {
	attachment: ApiMessageAttachment;
	channelId?: string;
	clanId?: string;
	messageId?: string;
	topicId?: string;
	senderId?: string;
	createTimeSeconds?: number;
	mode?: ChannelStreamMode;
	isPresignPending?: boolean;
};

export function NotificationImageAttachment({
	attachment,
	channelId,
	clanId,
	messageId,
	topicId,
	senderId,
	createTimeSeconds,
	mode,
	isPresignPending = false
}: NotificationImageAttachmentProps) {
	const dispatch = useAppDispatch();
	const { signCdnUrl } = useCdnUrlSigner([attachment?.url], channelId);
	const imageUrl = createImgproxyUrl(signCdnUrl(attachment?.url || ''), { width: 600, height: 600, resizeType: 'fit' });
	const filetype = attachment.filetype?.split(';', 1)[0].trim().toLowerCase();
	const isSticker = filetype === 'sticker' || filetype?.startsWith('sticker/');
	const imageSizeClass = isSticker ? 'max-h-[150px] max-w-[150px]' : 'max-h-[240px] max-w-[300px]';

	const handleView = () => {
		if (!attachment?.url || isPresignPending) return;
		const resolvedMessageId = messageId || attachment.message_id || '';
		const resolvedCreateTime = attachment.create_time_seconds || createTimeSeconds || Date.now() / 1000;
		const resolvedClanId = isRealClanId(clanId) ? clanId : '0';
		const enhancedAttachment = {
			...attachment,
			id: resolvedMessageId ? generateAttachmentId(attachment, resolvedMessageId) : attachment.url,
			channelId,
			topicId,
			clanId: resolvedClanId,
			message_id: resolvedMessageId,
			uploader: attachment.sender_id || senderId,
			create_time_seconds: resolvedCreateTime
		};

		dispatch(attachmentActions.setMode(mode));
		dispatch(attachmentActions.setCurrentAttachment(enhancedAttachment));
		dispatch(attachmentActions.setMessageId(resolvedMessageId));
		dispatch(attachmentActions.setAttachment(attachment.url));
		dispatch(attachmentActions.setOpenModalAttachment(true));

		if (channelId) {
			const before = resolvedCreateTime + 86400;
			void dispatch(
				attachmentActions.fetchChannelAttachments({
					clanId: resolvedClanId,
					channelId,
					state: undefined,
					limit: 100,
					before
				})
			);
		}
	};

	if (isPresignPending || !imageUrl) {
		return (
			<div
				className={`${isSticker ? 'w-[150px] h-[150px]' : 'w-[300px] h-[180px]'} max-w-full rounded-lg bg-item-theme`}
				aria-label="Image is loading"
			/>
		);
	}

	return (
		<button
			type="button"
			onClick={handleView}
			className="block max-w-full overflow-hidden rounded-lg text-left"
			aria-label={attachment.filename ? `View ${attachment.filename}` : 'View image'}
		>
			<img
				src={imageUrl}
				alt={attachment.filename || 'Image attachment'}
				className={`block ${imageSizeClass} h-auto w-auto rounded-lg object-contain`}
			/>
		</button>
	);
}

export default NotificationImageAttachment;
