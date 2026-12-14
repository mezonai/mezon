import { getStore, selectCurrentChannel, selectCurrentDM, selectCurrentUserId, selectMessageByMessageId } from '@mezon/store';
import { useMezon } from '@mezon/transport';
import { MezonIcon, MzIcons20, SpinningIcon } from '@mezon/ui';
import type { IMessageSendPayload } from '@mezon/utils';
import {
	EBacktickType,
	createImgproxyUrl,
	getMessageCreateTimeSeconds,
	isHttpOrHttpsUrl,
	sanitizeHref,
	withCreateTimeSecondsInUpdateContent
} from '@mezon/utils';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';

interface OgpEmbedProps {
	url: string;
	title?: string;
	description?: string;
	image?: string;
	messageId?: string;
	senderId?: string;
	topicId?: string;
	isSearchMessage?: boolean;
	quickReaction?: React.ReactNode;
}

const OgpEmbed: React.FC<OgpEmbedProps> = ({ url, title, description, image, messageId, senderId, topicId, isSearchMessage, quickReaction }) => {
	const userId = useSelector(selectCurrentUserId);
	return (
		<div className="relative flex flex-col gap-0.5 max-w-[350px]">
			<div
				className="group relative flex flex-col gap-1.5 rounded-lg p-2.5 shadow-lg transition-all bg-highlight-no-hover-left-meta bg-theme-setting-nav cursor-pointer"
				onClick={() => {
					if (isHttpOrHttpsUrl(url)) {
						window.open(url, '_blank', 'noopener,noreferrer');
					}
				}}
			>
				{(!!title || !!description) && (
					<div className="flex flex-col gap-0.5">
						{!!title && (
							<a
								href={sanitizeHref(url) || '#'}
								onClick={(e) => e.preventDefault()}
								className="text-[14px] font-bold text-[var(--mz-link)] hover:underline transition-colors line-clamp-2 leading-snug"
							>
								{title}
							</a>
						)}
						{!!description && <p className="text-[12px] leading-normal text-theme-primary line-clamp-2">{description}</p>}
					</div>
				)}

				<div className="relative mt-1 overflow-hidden rounded border-theme-primary bg-theme-setting-primary">
					<img
						className={`w-full h-auto object-cover max-h-[200px] transition-transform duration-500 group-hover:scale-[1.02] ${
							!image ? 'opacity-30' : ''
						}`}
						src={createImgproxyUrl(image || '/assets/images/warning.svg', { width: 0, height: 0, resizeType: 'force' })}
						alt={title}
						onError={(e) => {
							e.currentTarget.src = '/assets/images/warning.svg';
							e.currentTarget.classList.add('opacity-30');
						}}
					/>
				</div>
				{senderId === userId && !isSearchMessage && <DeleteOgpButton messageId={messageId} topicId={topicId} url={url} />}
			</div>
			{quickReaction}
		</div>
	);
};

const DeleteOgpButton = ({ messageId, topicId, url }: { messageId?: string; topicId?: string; url: string }) => {
	const { clientRef, sessionRef } = useMezon();
	const [loading, setLoading] = useState(false);
	const { t } = useTranslation('message');

	const handleCloseOgp = async (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
		e.preventDefault();
		e.stopPropagation();

		try {
			const state = getStore().getState();
			const currentChannel = selectCurrentChannel(state);
			const currentDM = selectCurrentDM(state);
			const channelOrDirect = currentChannel || currentDM;
			const session = sessionRef.current;
			const client = clientRef.current;

			const isTopic = !!topicId && topicId !== '0';
			const message =
				channelOrDirect && messageId
					? selectMessageByMessageId(state, isTopic ? topicId : (channelOrDirect.channel_id ?? ''), messageId)
					: undefined;
			if (!client || !session || !channelOrDirect || !messageId || !message?.content) {
				toast.error(t('toast.closeOgpFailed'));
				return;
			}
			setLoading(true);

			const mode =
				channelOrDirect?.type === ChannelType.CHANNEL_TYPE_THREAD
					? ChannelStreamMode.STREAM_MODE_THREAD
					: channelOrDirect?.type === ChannelType.CHANNEL_TYPE_DM
						? ChannelStreamMode.STREAM_MODE_DM
						: channelOrDirect?.type === ChannelType.CHANNEL_TYPE_GROUP
							? ChannelStreamMode.STREAM_MODE_GROUP
							: ChannelStreamMode.STREAM_MODE_CHANNEL;

			const currentContent = message.content as IMessageSendPayload;
			let contentWithoutOgp: IMessageSendPayload = {
				...currentContent,
				mk: currentContent.mk?.filter((token) => !(token.type === EBacktickType.OGP_PREVIEW && (token.url || '') === url))
			};
			if (message.attachments?.length) {
				contentWithoutOgp = withCreateTimeSecondsInUpdateContent(contentWithoutOgp, getMessageCreateTimeSeconds(message));
			}

			await client.updateChannelMessage(
				session,
				channelOrDirect.clan_id || '0',
				channelOrDirect.channel_id ?? '0',
				mode,
				!channelOrDirect.channel_private,
				messageId,
				JSON.stringify(contentWithoutOgp),
				message.mentions,
				undefined,
				getMessageCreateTimeSeconds(message),
				message.hide_editted,
				isTopic ? topicId : '0',
				isTopic
			);
			setLoading(false);
		} catch (error) {
			setLoading(false);
			toast.error(t('toast.closeOgpFailed'));
		}
	};

	return (
		<>
			{!loading ? (
				<div
					className="group/close text-[var(--mz-icon)] hover:text-[var(--mz-danger)] absolute top-1 right-1 rounded-full aspect-square p-1 cursor-pointer bg-item-theme-hover"
					onClick={handleCloseOgp}
				>
					<MezonIcon icon={MzIcons20.mzClose} className="text-[var(--mz-icon)] group-hover/close:text-[var(--mz-danger)]" />
				</div>
			) : (
				<SpinningIcon icon={MzIcons20.mzSpinner} />
			)}
		</>
	);
};

export default OgpEmbed;
