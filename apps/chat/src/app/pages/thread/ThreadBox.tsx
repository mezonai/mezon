import {
	AttachmentOptionsMenu,
	AttachmentPreviewThumbnail,
	ChannelMessageThread,
	FileSelectionButton,
	MentionReactInput,
	PreviewOgp,
	PrivateThread,
	ThreadNameTextField,
	UserMentionList
} from '@mezon/components';
import { useChannelMembers, useDragAndDrop, useReference, useThreadMessage, useThreads } from '@mezon/core';
import {
	channelMetaActions,
	channelsActions,
	checkDuplicateThread,
	composeActions,
	createNewChannel,
	referencesActions,
	selectAllChannelMembers,
	selectCurrentChannelCategoryId,
	selectCurrentChannelId,
	selectCurrentChannelParentId,
	selectCurrentClanId,
	selectMemberClanByUserId,
	selectOpenThreadMessageState,
	selectSession,
	selectThreadCurrentChannel,
	threadsActions,
	useAppDispatch,
	useAppSelector,
	type ChannelsEntity
} from '@mezon/store';
import { MezonIcon, MzIcons20, MzIcons32 } from '@mezon/ui';
import type { IMessageSendPayload, ThreadValue } from '@mezon/utils';
import {
	CHANNEL_INPUT_ID,
	CREATING_THREAD,
	IMAGE_MAX_FILE_SIZE,
	MAX_FILE_ATTACHMENTS,
	MAX_FILE_SIZE,
	UploadLimitReason,
	ValidateSpecialCharacters,
	generateE2eId,
	getAttachmentLimitViolation,
	processFilesForAttachment,
	readPastedFiles
} from '@mezon/utils';
import type { ApiChannelDescription, ApiMessageAttachment, ApiMessageMention, ApiMessageRef } from 'mezon-js';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import React, { Fragment, memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import { useThrottledCallback } from 'use-debounce';
import MemoizedChannelMessages from '../channel/ChannelMessages';
import { CONSTANT } from './constant';

const ThreadManualUnreadCleanup = memo(({ channelId }: { channelId: string }) => {
	const dispatch = useAppDispatch();

	useEffect(() => {
		return () => {
			dispatch(channelMetaActions.setChannelManuallyUnread({ channelId, messageId: null, keepMarker: true }));
		};
	}, [channelId, dispatch]);

	return null;
});

const ThreadBox = () => {
	const { t } = useTranslation('channelTopbar');
	const dispatch = useAppDispatch();
	const currentChannelId = useSelector(selectCurrentChannelId);
	const currentChannelParentId = useSelector(selectCurrentChannelParentId);
	const currentChannelCategoryId = useSelector(selectCurrentChannelCategoryId);
	const currentClanId = useSelector(selectCurrentClanId);
	const sessionUser = useSelector(selectSession);
	const currentClanUser = useAppSelector((state) => selectMemberClanByUserId(state, sessionUser?.user_id as string));
	const threadCurrentChannel = useSelector(selectThreadCurrentChannel);
	const currentInputChannelId = threadCurrentChannel?.channel_id || CREATING_THREAD;
	const { removeAttachmentByIndex, checkAttachment, attachmentFilteredByChannelId } = useReference(currentInputChannelId);
	const { setOverUploadingState } = useDragAndDrop();
	const { messageThreadError, isPrivate, nameValueThread, valueThread, setNameValueThread } = useThreads();
	const openThreadMessageState = useSelector(selectOpenThreadMessageState);
	const { addMemberToThread } = useChannelMembers({
		channelId: currentChannelId,
		mode: ChannelStreamMode.STREAM_MODE_CHANNEL ?? 0
	});
	const membersOfParent = useAppSelector((state) =>
		threadCurrentChannel?.parent_id ? selectAllChannelMembers(state, threadCurrentChannel?.parent_id as string) : null
	);
	const attachmentData = useMemo(() => {
		if (attachmentFilteredByChannelId === null) {
			return [];
		} else {
			return attachmentFilteredByChannelId.files;
		}
	}, [attachmentFilteredByChannelId]);

	const { sendMessageThread, sendMessageTyping } = useThreadMessage({
		channelId: threadCurrentChannel?.channel_id || '',
		mode: ChannelStreamMode.STREAM_MODE_THREAD,
		username: sessionUser?.username
	});

	const mapToMemberIds = useMemo(() => {
		return membersOfParent?.map((item) => item.id);
	}, [membersOfParent]);

	const isCreatingThreadRef = useRef(false);

	const createThread = useCallback(
		async (value: ThreadValue, messageContent?: IMessageSendPayload, attachments?: Array<ApiMessageAttachment>) => {
			const idParent = currentChannelParentId !== '0' ? currentChannelParentId : (currentChannelId as string);

			if (!value.nameValueThread || !value.nameValueThread.trim()) {
				return;
			}
			if (value.nameValueThread.length <= CONSTANT.MINIMUM_CHAT_NAME_LENGTH) {
				toast(t('createThread.toast.threadNameTooShort'));
				return;
			}

			const regex = ValidateSpecialCharacters().test(value.nameValueThread);
			if (!regex) {
				return;
			}

			const isDuplicate = await dispatch(
				checkDuplicateThread({ thread_name: value.nameValueThread, channel_id: idParent as string, clan_id: currentClanId as string })
			);
			if (isDuplicate?.payload) {
				toast(t('createThread.toast.threadNameExists'));
				return;
			}

			const hasAttachments = (attachments?.length ?? 0) > 0;
			if (!messageContent?.t && !hasAttachments) {
				toast.warning(t('createThread.toast.initialMessageRequired'));
				return;
			}

			const timestamp = Date.now() / 1000;
			const body: Record<string, unknown> = {
				clan_id: currentClanId?.toString(),
				channel_label: value.nameValueThread,
				channel_private: value.isPrivate,
				parent_id: idParent,
				category_id: currentChannelCategoryId,
				type: ChannelType.CHANNEL_TYPE_THREAD,
				lastSeenTimestamp: timestamp,
				lastSentTimestamp: timestamp
			};

			try {
				return await dispatch(createNewChannel(body)).unwrap();
			} catch {
				return;
			}
		},
		[currentChannelCategoryId, currentChannelParentId, currentChannelId, currentClanId, dispatch, t]
	);

	const handleSend = useCallback(
		async (
			content: IMessageSendPayload,
			mentions?: Array<ApiMessageMention>,
			attachments?: Array<ApiMessageAttachment>,
			references?: Array<ApiMessageRef>,
			value?: ThreadValue,
			anonymousMessage?: boolean,
			mentionEveryone?: boolean,
			displayName?: string,
			clanNick?: string,
			ephemeralReceiverId?: string,
			usersNotExistingInThread?: string[]
		) => {
			if (sessionUser) {
				if (value?.nameValueThread && !threadCurrentChannel) {
					if (isCreatingThreadRef.current) {
						return false;
					}
					const shouldSeedStarterFromValueThread = Boolean(valueThread);
					const hasUserMessage = Boolean(content?.t && content.t.trim().length > 0) || (attachments?.length ?? 0) > 0;

					const createThreadMessageContent = shouldSeedStarterFromValueThread
						? valueThread?.content
						: hasUserMessage
							? content
							: valueThread?.content;
					const createThreadAttachments = shouldSeedStarterFromValueThread
						? valueThread?.attachments
						: hasUserMessage
							? attachments
							: valueThread?.attachments;

					isCreatingThreadRef.current = true;
					const thread = (await createThread(value, createThreadMessageContent, createThreadAttachments).finally(() => {
						isCreatingThreadRef.current = false;
					})) as ApiChannelDescription;
					if (!thread) {
						return false;
					}
					try {
						await dispatch(
							channelsActions.joinChat({
								clanId: currentClanId as string,
								channelId: thread.channel_id as string,
								channelType: ChannelType.CHANNEL_TYPE_THREAD,
								isPublic: false
							})
						);

						if (usersNotExistingInThread && usersNotExistingInThread.length > 0) {
							await addMemberToThread(thread as ChannelsEntity, usersNotExistingInThread);
						}

						if (shouldSeedStarterFromValueThread && valueThread) {
							await sendMessageThread(
								valueThread.content,
								valueThread.mentions,
								valueThread.attachments,
								valueThread.references,
								thread
							);
						}

						if (hasUserMessage) {
							await sendMessageThread(content, mentions, attachments, references, thread);
						}
					} catch (error) {
						console.error('Failed to send message to new thread', error);
					}
					dispatch(referencesActions.clearAttachmentDraftAfterSend(currentInputChannelId));
					dispatch(composeActions.clearComposeInput({ channelId: `${currentChannelId}true` }));
					setNameValueThread('');
				} else {
					if (usersNotExistingInThread && usersNotExistingInThread.length > 0) {
						await addMemberToThread(threadCurrentChannel as ChannelsEntity, usersNotExistingInThread);
					}
					return sendMessageThread(content, mentions, attachments, references, threadCurrentChannel);
				}
			} else {
				console.error('Session is not available');
				return false;
			}
		},
		[
			createThread,
			currentChannelId,
			currentClanId,
			dispatch,
			sendMessageThread,
			threadCurrentChannel,
			sessionUser,
			currentInputChannelId,
			setNameValueThread,
			addMemberToThread,
			valueThread,
			openThreadMessageState
		]
	);
	const handleSendWithLimitCheck = useCallback(
		async (
			content: IMessageSendPayload,
			mentions?: Array<ApiMessageMention>,
			attachments?: Array<ApiMessageAttachment>,
			references?: Array<ApiMessageRef>,
			value?: ThreadValue,
			anonymousMessage?: boolean,
			mentionEveryone?: boolean,
			displayName?: string,
			clanNick?: string,
			ephemeralReceiverId?: string,
			usersNotExistingInThread?: string[]
		): Promise<boolean> => {
			if (!threadCurrentChannel && valueThread && openThreadMessageState) {
				if (valueThread.content?.t && valueThread.content.t.length > CONSTANT.LIMIT_CHARACTER_REACTION_INPUT_LENGTH) {
					toast.error(t('createThread.toast.messageTooLong'));
					return false;
				}
				if (content?.t && content.t.length > CONSTANT.LIMIT_CHARACTER_REACTION_INPUT_LENGTH) {
					toast.error(t('createThread.toast.messageTooLong'));
					return false;
				}

				const combinedAttachments = attachments ?? attachmentData;
				if (combinedAttachments.length > MAX_FILE_ATTACHMENTS) {
					setOverUploadingState(true, UploadLimitReason.COUNT);
					return false;
				}

				const getLimit = (attachment: ApiMessageAttachment) =>
					attachment?.filetype?.startsWith('image/') ? IMAGE_MAX_FILE_SIZE : MAX_FILE_SIZE;
				const oversizedAttachment = combinedAttachments.find((attachment) => (attachment?.size ?? 0) > getLimit(attachment));
				if (oversizedAttachment) {
					setOverUploadingState(true, UploadLimitReason.SIZE, getLimit(oversizedAttachment));
					return false;
				}

				const hasUserText = Boolean(content?.t && content.t.trim().length > 0);
				const userMentions = hasUserText ? (mentions ?? []) : [];
				const sent = await handleSend(
					content,
					userMentions,
					combinedAttachments,
					valueThread?.references,
					{
						nameValueThread: nameValueThread ?? (hasUserText ? content.t : valueThread?.content.t),
						isPrivate
					},
					anonymousMessage,
					mentionEveryone,
					displayName,
					clanNick,
					ephemeralReceiverId,
					usersNotExistingInThread
				);
				return sent !== false;
			}

			if (content?.t && content.t.length > CONSTANT.LIMIT_CHARACTER_REACTION_INPUT_LENGTH) {
				toast.error(t('createThread.toast.messageTooLong'));
				return false;
			}

			if ((attachments?.length ?? 0) > MAX_FILE_ATTACHMENTS) {
				setOverUploadingState(true, UploadLimitReason.COUNT);
				return false;
			}

			const getAttachmentLimit = (attachment: ApiMessageAttachment) =>
				attachment?.filetype?.startsWith('image/') ? IMAGE_MAX_FILE_SIZE : MAX_FILE_SIZE;
			const oversizedAttachment = (attachments ?? []).find((attachment) => (attachment?.size ?? 0) > getAttachmentLimit(attachment));
			if (oversizedAttachment) {
				setOverUploadingState(true, UploadLimitReason.SIZE, getAttachmentLimit(oversizedAttachment));
				return false;
			}

			const sent = await handleSend(
				content,
				mentions,
				attachments,
				references,
				value,
				anonymousMessage,
				mentionEveryone,
				displayName,
				clanNick,
				ephemeralReceiverId,
				usersNotExistingInThread
			);
			return sent !== false;
		},
		[handleSend, t, threadCurrentChannel, valueThread, attachmentData, nameValueThread, isPrivate, openThreadMessageState, setOverUploadingState]
	);

	const handleTyping = useCallback(() => {
		if (messageThreadError) {
			dispatch(threadsActions.setMessageThreadError(''));
		}

		sendMessageTyping();
	}, [dispatch, messageThreadError, sendMessageTyping]);

	const handleTypingDebounced = useThrottledCallback(handleTyping, 1000);

	useEffect(() => {
		dispatch(threadsActions.setMessageThreadError(''));
		dispatch(threadsActions.setNameThreadError(''));
	}, [dispatch]);

	const handleChildContextMenu = (event: React.MouseEvent) => {
		event.stopPropagation();
	};

	const onPastedFiles = useCallback(
		async (event: React.ClipboardEvent<HTMLDivElement>) => {
			const files = await readPastedFiles(event.clipboardData);
			if (!files.length) {
				return;
			}
			const violation = getAttachmentLimitViolation(files, attachmentFilteredByChannelId?.files?.length || 0);
			if (violation) {
				setOverUploadingState(true, violation.reason, violation.limit);
				return;
			}
			const updatedFiles = await processFilesForAttachment(files);
			dispatch(
				referencesActions.setAtachmentAfterUpload({
					channelId: currentInputChannelId,
					files: updatedFiles
				})
			);
		},
		[attachmentFilteredByChannelId?.files?.length, currentInputChannelId, dispatch, setOverUploadingState]
	);

	const handleChangeNameThread = useCallback(
		(nameThread: string) => {
			dispatch(threadsActions.setNameValueThread({ channelId: currentChannelId as string, nameValue: nameThread }));
		},
		[currentChannelId, dispatch]
	);

	const threadBoxRef = useRef<HTMLDivElement | null>(null);

	const handleThreadNameKeyDown = useCallback(
		async (event: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
			if (event.key !== 'Enter') {
				return;
			}

			event.preventDefault();

			const mentionInput = threadBoxRef.current?.querySelector<HTMLElement>(`#${CHANNEL_INPUT_ID}`);

			if (!mentionInput?.innerText?.trim()) {
				dispatch(threadsActions.setMessageThreadError(t('createThread.validation.starterMessageRequired')));
				return;
			}

			mentionInput.focus();
			mentionInput.dispatchEvent(
				new KeyboardEvent('keydown', {
					key: 'Enter',
					code: 'Enter',
					bubbles: true
				})
			);
		},
		[dispatch, t]
	);

	return (
		<div
			ref={threadBoxRef}
			className="flex min-h-0 min-w-0 flex-col flex-1 justify-end border-l border-color-primary bg-theme-chat"
			data-e2e={generateE2eId('discussion.box.thread')}
		>
			{threadCurrentChannel && (
				<div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
					<MemoizedChannelMessages
						isThreadBox={true}
						userIdsFromThreadBox={mapToMemberIds}
						key={threadCurrentChannel.channel_id}
						clanId={currentClanId || ''}
						channelId={threadCurrentChannel.channel_id as string}
						channelLabel={threadCurrentChannel.channel_label}
						type={ChannelType.CHANNEL_TYPE_THREAD}
						mode={ChannelStreamMode.STREAM_MODE_THREAD}
						isPrivate={threadCurrentChannel.channel_private}
					/>
				</div>
			)}
			{threadCurrentChannel?.channel_id && <ThreadManualUnreadCleanup channelId={threadCurrentChannel.channel_id} />}
			{!threadCurrentChannel && (
				<div className="flex min-h-0 min-w-0 flex-col overflow-y-auto w-full px-3" onPaste={onPastedFiles}>
					<div className="flex flex-col justify-end flex-grow">
						{!threadCurrentChannel && (
							<div className="relative flex text-theme-primary-active items-center justify-center mx-4 mt-4 w-16 h-16 bg-item-theme rounded-full pointer-events-none">
								{isPrivate === 1 ? (
									<MezonIcon icon={MzIcons32.mzThreadPrivate} className="text-[var(--mz-icon)]" />
								) : (
									<MezonIcon icon={MzIcons32.mzThread} className="text-[var(--mz-icon)]" />
								)}
							</div>
						)}
						<ThreadNameTextField
							onChange={handleChangeNameThread}
							onKeyDown={handleThreadNameKeyDown}
							value={nameValueThread ?? ''}
							label={t('createThread.threadName')}
							placeholder={t('createThread.enterThreadName')}
							className="h-10 p-[10px] bg-item-theme text-theme-message border-theme-primary text-base outline-none rounded-lg placeholder:text-sm"
						/>
						<PrivateThread title={t('createThread.privateThread')} label={t('createThread.privateThreadDescription')} />
						{valueThread && (
							<div className="max-h-[60vh] overflow-y-auto overflow-x-hidden  thread-scroll ">
								<div className="px-3">
									<ChannelMessageThread user={currentClanUser} message={valueThread} />
								</div>
							</div>
						)}
					</div>
				</div>
			)}

			{messageThreadError && !threadCurrentChannel && (
				<div className="mx-4 mb-2">
					<div className="flex items-center gap-2 text-white px-3 py-2 rounded-md">
						<div className="flex-shrink-0 w-5 h-5 flex items-center justify-center">
							<MezonIcon icon={MzIcons20.mzError} className="text-[#e44141]" />
						</div>
						<span className="text-sm font-medium text-[#e44141]">{messageThreadError}</span>
					</div>
				</div>
			)}

			{checkAttachment && (
				<div
					className={`${
						checkAttachment ? 'px-3 mx-4 pb-1 pt-5 rounded-t-lg border-b-[1px] border-color-primary' : ''
					} bg-item-theme max-h-full`}
				>
					<div className={`max-h-full flex gap-6 overflow-y-hidden overflow-x-auto thread-scroll`}>
						{attachmentFilteredByChannelId?.files?.map((item: ApiMessageAttachment, index: number) => {
							return (
								<Fragment key={index}>
									<AttachmentPreviewThumbnail
										attachment={item}
										channelId={currentInputChannelId}
										onRemove={removeAttachmentByIndex}
										indexOfItem={index}
									/>
								</Fragment>
							);
						})}
						<AttachmentOptionsMenu attachments={attachmentFilteredByChannelId?.files} channelId={currentInputChannelId} />
					</div>
				</div>
			)}
			<PreviewOgp contextId={currentInputChannelId} />
			<div className="relative shrink-0 px-3 pb-4">
				<div
					className={`flex w-full min-w-0 items-start gap-2 rounded-lg border-theme-primary bg-theme-surface ${checkAttachment ? 'rounded-t-none' : ''} ${messageThreadError && !threadCurrentChannel ? 'border-[#B91C1C]' : ''}`}
					onContextMenu={handleChildContextMenu}
				>
					<FileSelectionButton currentChannelId={currentInputChannelId} />
					<div className="min-w-0 flex-1">
						<MentionReactInput
							key={currentInputChannelId}
							currentChannelId={currentInputChannelId}
							mode={ChannelStreamMode.STREAM_MODE_THREAD}
							handlePaste={onPastedFiles}
							onSend={handleSendWithLimitCheck}
							onTyping={handleTypingDebounced}
							listMentions={UserMentionList({
								channelID: currentChannelId as string,
								channelMode: ChannelStreamMode.STREAM_MODE_CHANNEL
							})}
							isThread={!threadCurrentChannel}
							isThreadbox
							allowEmptySend={!threadCurrentChannel}
						/>
					</div>
				</div>
			</div>
		</div>
	);
};

export default ThreadBox;
