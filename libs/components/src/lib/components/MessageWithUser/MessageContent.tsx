import {
	badgeService,
	EventName,
	selectIsShowCreateThread,
	selectIsShowCreateTopic,
	selectMemberClanByUserId,
	selectTopicMetaById,
	threadsActions,
	topicsActions,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import type { IExtendedMessage, IMessageWithUser } from '@mezon/utils';
import {
	addMention,
	convertTimeMessage,
	createImgproxyUrl,
	EBacktickType,
	EMimeTypes,
	ETypeLinkMedia,
	generateE2eId,
	isValidEmojiData,
	patchLinkTokens
} from '@mezon/utils';
import { ChannelStreamMode, safeJSONParse } from 'mezon-js';
import React, { memo, useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { AvatarImage } from '../AvatarImage/AvatarImage';
import { UserAvatarFrame } from '../ProfileBadges';
import { MessageLine } from './MessageLine';
import { parsePollData } from './parsePollData';
import { PollMessage } from './PollMessage';

type IMessageContentProps = {
	message: IMessageWithUser;
	isCombine?: boolean;
	newMessage?: string;
	isSending?: boolean;
	isError?: boolean;
	mode?: number;
	content?: IExtendedMessage;
	isSearchMessage?: boolean;
	isInTopic?: boolean;
	isEphemeral?: boolean;
	onContextMenu?: (event: React.MouseEvent<HTMLElement>) => void;
	quickReaction?: React.ReactNode;
};

const MessageContent = ({
	message,
	mode,
	isSearchMessage,
	isInTopic,
	isEphemeral,
	isSending,
	onContextMenu,
	quickReaction
}: IMessageContentProps) => {
	const lines = message?.content?.t;
	const contentUpdatedMention = addMention(message.content, message?.mentions as any);
	const isOnlyContainEmoji = isValidEmojiData(contentUpdatedMention);
	const lineValue = (() => {
		if (lines === undefined && typeof message.content === 'string') {
			return safeJSONParse(message.content).t;
		} else {
			return lines;
		}
	})();

	const handleCopyMessage = (event: React.ClipboardEvent<HTMLDivElement>, startIndex: number, endIndex: number) => {};

	return (
		<MessageText
			isOnlyContainEmoji={isOnlyContainEmoji}
			isSearchMessage={isSearchMessage}
			isInTopic={isInTopic}
			content={contentUpdatedMention}
			message={message}
			lines={lineValue as string}
			mode={mode}
			onCopy={handleCopyMessage}
			isEphemeral={isEphemeral}
			isSending={isSending}
			onContextMenu={onContextMenu}
			quickReaction={quickReaction}
		/>
	);
};

export const TopicViewButton = ({ message, quickReaction }: { message: IMessageWithUser; quickReaction?: React.ReactNode }) => {
	const { t, i18n } = useTranslation('message');
	const dispatch = useAppDispatch();
	const topicMeata = useAppSelector((state) => selectTopicMetaById(state, message.content.tp || ''));
	const rplCount = topicMeata?.rpl || 0;
	const topicCreator = useAppSelector((state) => selectMemberClanByUserId(state, message?.content?.cid as string));
	const avatarToDisplay = topicCreator?.clan_avatar ? topicCreator?.clan_avatar : topicCreator?.user?.avatar_url;
	const topicCreatorId = topicCreator?.user?.id || topicCreator?.id || (message?.content?.cid as string | undefined);
	const handleOpenTopic = useCallback(() => {
		dispatch(topicsActions.setIsShowCreateTopic(true));
		dispatch(threadsActions.setIsShowCreateThread({ channelId: message.channel_id as string, isShowCreateThread: false }));
		dispatch(topicsActions.setCurrentTopicId(message?.content?.tp || ''));
		dispatch(topicsActions.setInitTopicMessageId(message.id));
	}, [dispatch, message]);
	const isShowCreateThread = useSelector((state) => selectIsShowCreateThread(state, message.channel_id as string));
	const isShowCreateTopic = useSelector(selectIsShowCreateTopic);

	return (
		<div
			className={`relative border-theme-primary min-w-250 text-theme-primary bg-item-theme text-theme-primary-hover rounded-lg gap-1 my-1 p-1  flex justify-between items-center cursor-pointer group/view-topic-btn  ${isShowCreateThread || isShowCreateTopic ? '' : 'w-fit'} group/mzi`}
			onClick={handleOpenTopic}
			data-e2e={generateE2eId('chat.topic.button.view_topic')}
		>
			<div className="flex items-center gap-2 text-sm h-fit flex-1 min-w-0">
				<div className="shrink-0">
					<UserAvatarFrame userId={topicCreatorId}>
						<AvatarImage
							alt={`${topicCreator?.user?.username}'s avatar`}
							username={topicCreator?.user?.username}
							className="!size-7 rounded-md object-cover"
							srcImgProxy={createImgproxyUrl(avatarToDisplay ?? '', { width: 100, height: 100, resizeType: 'fill-down' })}
							src={avatarToDisplay}
						/>
					</UserAvatarFrame>
				</div>
				<div className="flex flex-wrap items-center gap-x-2 flex-1 min-w-0">
					<p className="break-words color-mention min-w-0 font-medium" data-e2e={generateE2eId('chat.topic.number_replies')}>
						{rplCount > 0
							? rplCount === 1
								? t('reply', { number: 1 })
								: t('numberReplies', { number: rplCount > 99 ? '99+' : rplCount })
							: t('viewTopic')}
					</p>
					{topicMeata?.lsnt && convertTimeMessage(Number(topicMeata.lsnt) ?? 0, i18n.language)}
					<NumberTopicBadge channel_id={message.content.tp as string} />
				</div>
			</div>
			<MezonIcon
				icon={MzIcons20.mzChevronRight}
				className="flex-shrink-0 text-center text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
			/>
			{quickReaction}
		</div>
	);
};

const NumberTopicBadge = memo(({ channel_id }: { channel_id: string }) => {
	const [value, setValue] = React.useState(badgeService.getTopicBadge(channel_id as string));

	useEffect(() => {
		const onChange = (data: { topicId: string; count: number }) => {
			if (data?.topicId === channel_id) {
				setValue((pre) => {
					return pre + data?.count;
				});
			}
		};

		badgeService.on(EventName.INCREASE_BADGE_TOPIC, onChange);
		return () => {
			badgeService.off(EventName.INCREASE_BADGE_TOPIC, onChange);
		};
	}, []);
	if (!value) return null;
	return <div className="w-4 h-4 text-xs text-white flex items-center justify-center rounded-full bg-red-600"> {value} </div>;
});

export default memo(
	MessageContent,
	(prev, curr) =>
		prev.message === curr.message &&
		prev.mode === curr.mode &&
		prev.isSearchMessage === curr.isSearchMessage &&
		prev.isInTopic === curr.isInTopic &&
		prev.isEphemeral === curr.isEphemeral &&
		prev.isSending === curr.isSending
);

const MessageText = ({
	message,
	lines,
	mode,
	content,
	isOnlyContainEmoji,
	isSearchMessage,
	isInTopic,
	onCopy,
	isEphemeral,
	isSending,
	onContextMenu,
	quickReaction
}: {
	message: IMessageWithUser;
	lines: string;
	mode?: number;
	content?: IExtendedMessage;
	isSearchMessage?: boolean;
	isInTopic?: boolean;
	isOnlyContainEmoji?: boolean;
	onCopy?: (event: React.ClipboardEvent<HTMLDivElement>, startIndex: number, endIndex: number) => void;
	isEphemeral?: boolean;
	isSending?: boolean;
	onContextMenu?: (event: React.MouseEvent<HTMLElement>) => void;
	quickReaction?: React.ReactNode;
}) => {
	const patchedContent = patchLinkTokens(content);

	const attachmentOnMessage = message.attachments;
	const contentToMessage = message.content?.t;
	const checkOneLinkImage =
		attachmentOnMessage?.length === 1 &&
		(attachmentOnMessage[0].filetype?.startsWith(ETypeLinkMedia.IMAGE_PREFIX) || attachmentOnMessage[0].filetype === EMimeTypes.sticker) &&
		attachmentOnMessage[0].url === contentToMessage?.trim();
	const showEditted = !message.hide_editted && !isSearchMessage;

	const linkFromMarkdown = patchedContent?.mk?.find?.((item) => item?.type === EBacktickType.LINK);
	let displayLine = lines;
	if ((!lines || lines.length === 0) && linkFromMarkdown && typeof linkFromMarkdown.s === 'number' && typeof linkFromMarkdown.e === 'number') {
		let linkFromLk = '';
		if (Array.isArray(message?.content?.lk) && typeof message?.content?.lk[0] === 'string') {
			linkFromLk = message?.content?.lk[0];
		}
		displayLine = typeof message?.content?.t === 'string' && message?.content?.t.length > 0 ? message?.content?.t : linkFromLk;
		if (!displayLine && message?.content?.t === '') {
			const raw = message?.content?.t || '';
			displayLine = raw.substring(linkFromMarkdown.s, linkFromMarkdown.e);
		}
	}

	const hasLinkMarkdown = !!linkFromMarkdown;

	const pollData = displayLine ? parsePollData(displayLine) : null;

	return (
		// eslint-disable-next-line react/jsx-no-useless-fragment
		<>
			{pollData ? (
				<PollMessage
					question={pollData.question}
					answers={pollData.answers}
					duration={pollData.duration}
					allowMultipleAnswers={pollData.allowMultipleAnswers}
					messageId={message.id}
					channelId={message.channel_id}
					interactionDisabled={!!isSearchMessage}
					isDirect={mode === ChannelStreamMode.STREAM_MODE_DM || mode === ChannelStreamMode.STREAM_MODE_GROUP}
					quickReaction={quickReaction && <span className="absolute right-4 bottom-0 w-0 h-0">{quickReaction}</span>}
				/>
			) : displayLine?.length > 0 || hasLinkMarkdown ? (
				<MessageLine
					isEditted={showEditted}
					isHideLinkOneImage={checkOneLinkImage}
					isTokenClickAble={!isEphemeral}
					isSearchMessage={isSearchMessage}
					isOnlyContainEmoji={isOnlyContainEmoji}
					isJumMessageEnabled={false}
					content={patchedContent as any} // fix later
					mode={mode}
					code={message.code}
					onCopy={onCopy}
					messageId={message.id}
					isEphemeral={isEphemeral}
					isSending={isSending}
					onContextMenu={onContextMenu}
					senderId={message.sender_id}
					topicId={isInTopic ? message.channel_id : undefined}
					quickReaction={quickReaction}
				/>
			) : null}
		</>
	);
};
