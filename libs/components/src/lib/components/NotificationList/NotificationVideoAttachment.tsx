import { useCdnUrlSigner } from '@mezon/core';
import { useAppLayout } from '@mezon/utils';
import type { ApiMessageAttachment } from 'mezon-js';
import { useMemo } from 'react';
import MessageVideo from '../MessageWithUser/MessageVideo';

type NotificationVideoAttachmentProps = {
	attachment: ApiMessageAttachment;
	channelId?: string;
	isPresignPending?: boolean;
	isIngest?: boolean;
};

export function NotificationVideoAttachment({ attachment, channelId, isPresignPending = false, isIngest = false }: NotificationVideoAttachmentProps) {
	const { isMobile } = useAppLayout();
	const { signCdnUrl, isAwaitingSignature } = useCdnUrlSigner([attachment?.url, attachment?.thumbnail], channelId);
	const isCdnSignaturePending = isAwaitingSignature(attachment?.url);
	const signedAttachment = useMemo<ApiMessageAttachment>(
		() => ({
			...attachment,
			url: signCdnUrl(attachment?.url),
			thumbnail: isAwaitingSignature(attachment?.thumbnail) ? undefined : signCdnUrl(attachment?.thumbnail)
		}),
		[attachment, signCdnUrl, isAwaitingSignature]
	);

	return (
		<MessageVideo
			attachmentData={signedAttachment}
			isMobile={isMobile}
			isPresignPending={isPresignPending}
			isIngest={isIngest}
			isCdnSignaturePending={isCdnSignaturePending}
		/>
	);
}

export default NotificationVideoAttachment;
