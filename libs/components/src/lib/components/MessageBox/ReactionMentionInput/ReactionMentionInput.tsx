import { useEmojiSuggestionContext, useReference } from '@mezon/core';
import type { ChannelsEntity } from '@mezon/store';
import {
	channelMembersActions,
	emojiSuggestionActions,
	getStore,
	gifsStickerEmojiActions,
	quickMenuActions,
	referencesActions,
	selectAddEmojiState,
	selectAllAccount,
	selectAllRolesClan,
	selectAnonymousMode,
	selectAttachmentByChannelId,
	selectChannelMetaById,
	selectClanRosterCapped,
	selectCloseMenu,
	selectCurrentTopicId,
	selectDataMentions,
	selectDataReferences,
	selectEmojiObjSuggestion,
	selectIdMessageRefEdit,
	selectIsProUser,
	selectMemberIdsByChannelId,
	selectOpenEditMessageState,
	selectOpenThreadMessageState,
	selectQuickMenuByChannelId,
	selectReactionRightState,
	selectStatusMenu,
	selectTopicAnonymousMode,
	threadsActions,
	toastActions,
	useAppDispatch,
	useAppSelector,
	usersClanActions
} from '@mezon/store';
import { MzIcons16, SpinningIcon } from '@mezon/ui';
import type {
	ChannelMembersEntity,
	IEmojiOnMessage,
	IHashtagOnMessage,
	ILongPressType,
	IMarkdownOnMessage,
	IMentionOnMessage,
	IMessageWithUser,
	MentionReactInputProps,
	RequestInput
} from '@mezon/utils';
import {
	ApiMessageEntityTypes,
	CHANNEL_INPUT_ID,
	CREATING_TOPIC,
	GENERAL_INPUT_ID,
	ID_MENTION_HERE,
	IS_SAFARI,
	MAX_FILE_ATTACHMENTS,
	MESSAGE_FILE_LIMIT_MULTIPLIER,
	QUICK_MENU_TYPE,
	RECENT_EMOJI_CATEGORY,
	SubPanelName,
	THREAD_ARCHIVE_DURATION_SECONDS,
	TITLE_MENTION_HERE,
	ThreadStatus,
	blankReferenceObj,
	checkIsThread,
	countMessageChars,
	extractCanvasIdsFromText,
	filterEmptyArrays,
	getMessageCharLimit,
	isRealClanId,
	parseHtmlAsFormattedText,
	processEntitiesDirectly,
	searchMentionsHashtag
} from '@mezon/utils';
import type { ApiMessageMention, ApiMessageRef } from 'mezon-js';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import type { ReactElement, RefObject } from 'react';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import { CommandSuggestion } from './CommandSuggestion';
import LongMessageModal from './LongMessageModal';
import Mention, { type MentionData } from './Mention';
import MentionsInput, { type FormattedText, type MentionsInputHandle } from './MentionsInput';
import SuggestItem from './SuggestItem';
import { ChatBoxToolbarWrapper } from './components';
import {
	appendRemoteMembers,
	hasLocalUserMentionMatch,
	mentionScopeChannelId,
	useClickUpToEditMessage,
	useEmojiPicker,
	useFocusEditor,
	useFocusManager,
	useKeyboardHandler,
	useRemoteMentionSearch
} from './hooks';
import { sendMessageInParts } from './sendLongMessage';
import { getCanvasTitles } from './utils/canvas';

interface SlashCommand extends MentionData {
	description: string;
	action_msg?: string;
}

// This needs to be a function that accepts t function to be dynamic
const createSlashCommands = (t: (key: string) => string): SlashCommand[] => [
	{
		id: 'ephemeral',
		display: 'ephemeral',
		description: t('slashCommands.ephemeral.description')
	}
];

/**
 * Custom hook to search and filter emojis based on user input
 */

interface EntityWithMention {
	type: string;
	offset: number;
	length: number;
	userId?: string;
}

export interface MentionReactBaseProps extends MentionReactInputProps {
	mentionWidth: string;
	handleSearchHashtag?: (search: string, callback: (data: MentionData[]) => void) => void;
	addMemberToThread?: (channel: ChannelsEntity, users: string[]) => void;
	joinningToThread?: (channel: ChannelsEntity, users: string[]) => void;
	threadCurrentChannel?: ChannelsEntity;
	currentChannel?: ChannelsEntity;
	setOpenThreadMessageState?: (state: boolean) => void;
	checkAttachment?: boolean;
	draftRequest?: RequestInput | null;
	updateDraft?: (request: RequestInput) => void;
	openThreadMessageState?: boolean;
	isShowCreateThread?: boolean;
	nameValueThread: string;
	valueThread?: IMessageWithUser | null;
	isPrivate: number;
	membersOfChild?: ChannelMembersEntity[] | null;
	membersOfParent?: ChannelMembersEntity[] | null;
	dataReferences?: ApiMessageRef;
	dataReferencesTopic?: ApiMessageRef;
	currentDmGroupId?: string;
}

export const MentionReactBase = memo((props: MentionReactBaseProps): ReactElement => {
	const { t } = useTranslation('messageBox');
	const { t: tMessage } = useTranslation('message');
	const editorRef = useRef<MentionsInputHandle | null>(null);
	const editorElementRef = useRef<HTMLDivElement | null>(null); // For legacy hooks compatibility
	const containerRef = useRef<HTMLDivElement | null>(null);
	const {
		currentChannel,
		addMemberToThread,
		joinningToThread,
		threadCurrentChannel,
		isPrivate,
		nameValueThread,
		valueThread,
		draftRequest,
		updateDraft
	} = props;

	const inputId = props.isTopic ? GENERAL_INPUT_ID : CHANNEL_INPUT_ID;
	const isCreatingThread = props.isThread && !props.isTopic && !threadCurrentChannel;

	const dispatch = useAppDispatch();
	const openThreadMessageState = useSelector(selectOpenThreadMessageState);
	const anonymousMode = useSelector((state) => selectAnonymousMode(state, currentChannel?.id as string));
	const topicAnonymousMode = useSelector(selectTopicAnonymousMode);
	const [mentionEveryone, setMentionEveryone] = useState(false);
	const addEmojiState = useSelector(selectAddEmojiState);
	const emojiPicked = useSelector(selectEmojiObjSuggestion);

	const { emojis } = useEmojiSuggestionContext();

	const queryEmojis = useCallback(
		(query: string) => {
			if (!query || emojis.length === 0) return [];
			const q = query.toLowerCase();
			const matches: { id: string; display: string; src?: string }[] = [];

			for (const { id, shortname, category, src } of emojis) {
				if (category === RECENT_EMOJI_CATEGORY || !shortname || !shortname.includes(q)) continue;
				if (!id) continue;
				matches.push({ id, display: shortname, src });
				if (matches.length === 20) break;
			}

			return matches;
		},
		[emojis]
	);

	const [isEphemeralMode, setIsEphemeralMode] = useState(false);
	const [ephemeralTargetUserId, setEphemeralTargetUserId] = useState<string | null>(null);
	const [ephemeralTargetUserDisplay, setEphemeralTargetUserDisplay] = useState<string | null>(null);

	const reactionRightState = useSelector(selectReactionRightState);
	const isShowEmojiPicker = !props.isThread;

	const currTopicId = useSelector(selectCurrentTopicId);
	const dataReferences = useAppSelector((state) => selectDataReferences(state, props.currentChannelId ?? ''));
	const dataReferencesTopic = useAppSelector((state) => selectDataReferences(state, currTopicId ?? ''));

	const scopeId = props.isTopic ? currTopicId || CREATING_TOPIC : props.currentChannelId!;

	const attachmentFiltered = useAppSelector((state) => selectAttachmentByChannelId(state, scopeId || ''));
	const isDm = props.mode === ChannelStreamMode.STREAM_MODE_DM || props.mode === ChannelStreamMode.STREAM_MODE_GROUP;

	const userProfile = useSelector(selectAllAccount);
	const isProUser = useAppSelector((state) => selectIsProUser(state, userProfile?.user?.id));
	const messageCharLimit = getMessageCharLimit({ isPro: isProUser });
	const fileCharLimit = messageCharLimit * MESSAGE_FILE_LIMIT_MULTIPLIER;

	const pendingLongMessageRef = useRef<{ text: string; charCount: number; clearDraft: boolean } | null>(null);
	const [openLongMessageModal, closeLongMessageModal] = useModal(() => {
		const pending = pendingLongMessageRef.current;
		if (!pending) return null;
		const sizeLabel = `${(new Blob([pending.text]).size / 1024).toFixed(1)} KB`;
		const handleCancel = () => {
			pendingLongMessageRef.current = null;
			closeLongMessageModal();
		};
		const handleConfirm = () => {
			const current = pendingLongMessageRef.current;
			pendingLongMessageRef.current = null;
			closeLongMessageModal();
			if (!current || !props.handleConvertToFile) {
				return;
			}
			const atAttachmentLimit = (attachmentFiltered?.files?.length ?? 0) >= MAX_FILE_ATTACHMENTS;
			props.handleConvertToFile(current.text);
			if (current.clearDraft && !atAttachmentLimit) {
				updateDraft?.({
					valueTextInput: '',
					content: '',
					mentionRaw: [],
					entities: []
				});
			}
		};
		return (
			<LongMessageModal
				charCount={pending.charCount}
				limit={messageCharLimit}
				sizeLabel={sizeLabel}
				onConfirm={handleConfirm}
				onCancel={handleCancel}
			/>
		);
	}, [attachmentFiltered?.files?.length, messageCharLimit, props.handleConvertToFile, updateDraft]);

	const openLongMessageConfirm = useCallback(
		(text: string, charCount: number, clearDraft: boolean) => {
			pendingLongMessageRef.current = { text, charCount, clearDraft };
			openLongMessageModal();
		},
		[openLongMessageModal]
	);
	const idMessageRefEdit = useSelector(selectIdMessageRefEdit);
	const allChannels = useAppSelector((state) => selectDataMentions(state, isDm));
	const { setOpenThreadMessageState, checkAttachment } = useReference(scopeId || '');
	const [mentionData, setMentionData] = useState<ApiMessageMention[]>([]);
	const [displayPlaintext, setDisplayPlaintext] = useState<string>('');
	const [displayMarkup, setDisplayMarkup] = useState<string>('');
	const [mentionUpdated, setMentionUpdated] = useState<IMentionOnMessage[]>([]);
	const [isPasteMulti, setIsPasteMulti] = useState<boolean>(false);

	const mentionClanId = currentChannel?.clan_id ?? '';
	const isAnonymousSend =
		!isDm && isRealClanId(mentionClanId || props.currentClanId) && (props.isTopic ? Boolean(currTopicId) && topicAnonymousMode : anonymousMode);
	const clanRosterCapped = useAppSelector((state) => selectClanRosterCapped(state, mentionClanId));
	const {
		searchMembers: searchRemoteMembers,
		isRemoteMember,
		getRemoteMember,
		cancelSearch: cancelRemoteMentionSearch,
		isSearching: isSearchingRemoteMembers,
		lateAnswers: remoteMentionAnswers
	} = useRemoteMentionSearch({
		clanId: mentionClanId,
		channelId: mentionScopeChannelId(currentChannel),
		enabled: !isDm && clanRosterCapped && isRealClanId(mentionClanId)
	});

	useEffect(() => {
		if (editorRef.current) {
			editorElementRef.current = editorRef.current.getElement();
		}
	}, [editorRef.current]);

	useFocusEditor({
		editorRef: editorElementRef,
		isTopic: props.isTopic
	});

	const setSubPanelActive = useCallback(
		(panel: SubPanelName) => {
			dispatch(gifsStickerEmojiActions.setSubPanelActive(panel));
		},
		[dispatch]
	);

	useFocusManager({
		editorRef: editorElementRef as RefObject<HTMLDivElement>,
		isTopic: props.isTopic || false,
		isMenuClosed: useSelector(selectCloseMenu),
		isStatusMenuOpen: useSelector(selectStatusMenu),
		messageRefId: dataReferences.message_ref_id,
		isEmojiPickerActive: !!emojiPicked?.shortName,
		isReactionRightActive: reactionRightState,
		isEditMessageOpen: useSelector(selectOpenEditMessageState),
		editMessageId: idMessageRefEdit,
		currentChannelId: props.currentChannelId,
		currentDmGroupId: props.currentDmGroupId,
		hasAttachments: attachmentFiltered?.files?.length > 0
	});

	const handleSendWithFormattedText = useCallback(
		(formattedText: FormattedText, anonymousMessage?: boolean) => {
			const checkedRequest: RequestInput = {
				content: formattedText.text,
				valueTextInput: formattedText.text,
				entities: formattedText.entities || []
			};

			return handleSendInternal(checkedRequest, anonymousMessage);
		},
		[
			props,
			nameValueThread,
			threadCurrentChannel,
			dataReferences,
			dispatch,
			isPrivate,
			mentionEveryone,
			addMemberToThread,
			currentChannel,
			setOpenThreadMessageState,
			updateDraft,
			setSubPanelActive,
			messageCharLimit,
			fileCharLimit,
			isCreatingThread,
			currTopicId,
			openLongMessageConfirm
		]
	);

	const handleThreadActivation = useCallback(
		async (channel: ChannelsEntity | null | undefined) => {
			if (!checkIsThread(channel as ChannelsEntity) || !channel) {
				return;
			}

			const store = getStore();
			const userIds = selectMemberIdsByChannelId(store.getState(), channel.id as string);
			const threadMeta = selectChannelMetaById(store.getState(), channel.id);
			const needsJoin = !userProfile?.user?.id ? false : !userIds?.includes(userProfile?.user?.id);
			const currentTime = Math.floor(Date.now() / 1000);
			const lastMessageTimestamp = threadMeta?.lastSentTimestamp;
			const isArchived = lastMessageTimestamp && currentTime - Number(lastMessageTimestamp) > THREAD_ARCHIVE_DURATION_SECONDS;
			try {
				if (isArchived || !channel.active) {
					await dispatch(
						threadsActions.writeActiveArchivedThread({
							clanId: channel.clan_id ?? '',
							channelId: channel.channel_id ?? ''
						})
					).unwrap();
				}
			} catch (e) {
				// Unarchive failed, but message send will continue
			}
			if (needsJoin && joinningToThread) {
				dispatch(threadsActions.updateActiveCodeThread({ channelId: channel.id, activeCode: ThreadStatus.joined }));
				joinningToThread(channel, [userProfile?.user?.id ?? '']);
			}
		},
		[dispatch, joinningToThread, userProfile?.user?.id]
	);

	const handleSendInternal = useCallback(
		async (checkedRequest: RequestInput, anonymousMessage?: boolean) => {
			//TODO: break logic send width thread box, channel, topic box, dm
			if (props.isThread && !nameValueThread?.trim() && !props.isTopic && !threadCurrentChannel) {
				dispatch(threadsActions.setNameThreadError(t('channelTopbar:createThread.validation.threadNameRequired')));
				const hasContent = checkedRequest.content?.trim() || checkedRequest.valueTextInput?.trim();
				const hasValueThreadMedia = (valueThread?.attachments?.length ?? 0) > 0 || (valueThread?.content?.t ?? '').trim().length > 0;
				if (!hasContent && !checkAttachment && !hasValueThreadMedia) {
					dispatch(threadsActions.setMessageThreadError(t('channelTopbar:createThread.validation.starterMessageRequired')));
				}
				return;
			}

			if (props.isThread && !threadCurrentChannel) {
				const hasContent = checkedRequest.content?.trim() || checkedRequest.valueTextInput?.trim();
				// Khi openThreadMessageState: valueThread luôn có content (message gốc) nên KHÔNG tính vào check
				// → bắt buộc user phải tự nhập vào field starter message
				const hasValueThreadMedia =
					!isSendMessageOnThreadBox && ((valueThread?.attachments?.length ?? 0) > 0 || (valueThread?.content?.t ?? '').trim().length > 0);
				if (!hasContent && !checkAttachment && !hasValueThreadMedia) {
					dispatch(threadsActions.setMessageThreadError(t('channelTopbar:createThread.validation.starterMessageRequired')));
					return;
				}
			}

			const store = getStore();
			const rolesClan = selectAllRolesClan(store.getState());
			if (checkedRequest.entities && checkedRequest.entities.length > 0) {
				const {
					mentions: mentionList,
					hashtags: hashtagList,
					emojis: emojiList,
					markdown: markdownList
				} = processEntitiesDirectly(checkedRequest.entities, checkedRequest.content, rolesClan);

				const usersNotExistingInThreadSet = new Set<string>();
				// add member to thread
				if (props.membersOfChild && props.membersOfParent) {
					mentionList.forEach((mention) => {
						if (mention.user_id) {
							const existsInChild = props.membersOfChild?.some((member) => member.user?.id === mention.user_id);
							const existsInParent =
								props.membersOfParent?.some((member) => member.user?.id === mention.user_id) || isRemoteMember(mention.user_id);

							if ((!existsInChild || props.isThreadbox) && existsInParent && mention?.user_id) {
								usersNotExistingInThreadSet.add(mention.user_id);
							}
						} else if (mention?.role_id) {
							const role = rolesClan?.find((r) => r.id === mention.role_id);
							if (role?.role_user_list?.role_users) {
								role.role_user_list.role_users.forEach((roleUser: any) => {
									if (roleUser?.id) {
										const existsInChild = props.membersOfChild?.some((member) => member.user?.id === roleUser.id);
										const existsInParent = props.membersOfParent?.some((member) => member.user?.id === roleUser.id);
										if (!existsInChild && existsInParent && roleUser.id) {
											usersNotExistingInThreadSet.add(roleUser.id);
										}
									}
								});
							}
						}
					});
				}

				const usersNotExistingInThread = Array.from(usersNotExistingInThreadSet);

				const text = checkedRequest.content;

				const payload: {
					t: string;
					hg: IHashtagOnMessage[];
					ej: IEmojiOnMessage[];
					mk: IMarkdownOnMessage[];
					cvtt?: Record<string, string>;
				} = {
					t: text,
					hg: hashtagList as IHashtagOnMessage[],
					ej: emojiList as IEmojiOnMessage[],
					mk: markdownList
				};

				const canvasLinks = extractCanvasIdsFromText(text || '');
				const canvasTitles = getCanvasTitles(canvasLinks);
				if (Object.keys(canvasTitles).length > 0) {
					payload.cvtt = canvasTitles;
				}

				const charCount = countMessageChars(payload.t ?? '');

				if (charCount > fileCharLimit) {
					if (props.handleConvertToFile) {
						openLongMessageConfirm(payload.t ?? '', charCount, true);
						return;
					}
					if (!isCreatingThread && !(props.isTopic && !currTopicId)) {
						toast.error(t('channelTopbar:createThread.toast.messageLimitExceeded', { limit: fileCharLimit }));
						return;
					}
				}

				if (charCount > messageCharLimit && (isCreatingThread || (props.isTopic && !currTopicId))) {
					toast.error(t('channelTopbar:createThread.toast.messageLimitExceeded', { limit: messageCharLimit }));
					return;
				}

				const attachmentData = attachmentFiltered?.files || [];

				if (checkIsThread(currentChannel as ChannelsEntity) && usersNotExistingInThread.length > 0 && addMemberToThread) {
					await addMemberToThread(currentChannel!, usersNotExistingInThread);
				}

				if (isReplyOnChannel) {
					sendMessageInParts(
						props.onSend,
						[
							filterEmptyArrays(payload),
							mentionList,
							attachmentData,
							[dataReferences],
							{ nameValueThread, isPrivate },
							anonymousMessage,
							mentionEveryone,
							undefined,
							undefined,
							ephemeralTargetUserId || undefined,
							usersNotExistingInThread
						],
						messageCharLimit
					);
					setMentionEveryone(false);
					dispatch(referencesActions.resetAfterReply(props.currentChannelId ?? ''));
				} else if (isSendMessageOnThreadBox) {
					const sent = sendMessageInParts(
						props.onSend,
						[
							filterEmptyArrays(payload),
							mentionList,
							attachmentData,
							valueThread?.references,
							{ nameValueThread, isPrivate },
							anonymousMessage,
							mentionEveryone,
							undefined,
							undefined,
							ephemeralTargetUserId || undefined,
							usersNotExistingInThread
						],
						messageCharLimit
					);
					if (isCreatingThread && (await sent) === false) {
						return;
					}
				} else if (isReplyOnTopic) {
					sendMessageInParts(
						props.onSend,
						[
							filterEmptyArrays(payload),
							mentionList,
							attachmentData,
							[dataReferencesTopic],
							{ nameValueThread, isPrivate },
							anonymousMessage,
							mentionEveryone,
							undefined,
							undefined,
							ephemeralTargetUserId || undefined,
							usersNotExistingInThread
						],
						messageCharLimit
					);
					setMentionEveryone(false);
					dispatch(
						referencesActions.setDataReferences({
							channelId: currTopicId ?? '',
							dataReferences: blankReferenceObj
						})
					);
				} else {
					const sent = sendMessageInParts(
						props.onSend,
						[
							filterEmptyArrays(payload),
							mentionList,
							attachmentData,
							undefined,
							{ nameValueThread, isPrivate },
							anonymousMessage,
							mentionEveryone,
							undefined,
							undefined,
							ephemeralTargetUserId || undefined,
							usersNotExistingInThread
						],
						messageCharLimit
					);
					if (isCreatingThread && (await sent) === false) {
						return;
					}
					setMentionEveryone(false);
				}
				updateDraft?.({
					valueTextInput: '',
					content: '',
					mentionRaw: [],
					entities: []
				});

				dispatch(
					emojiSuggestionActions.setSuggestionEmojiObjPicked({
						shortName: '',
						id: '',
						isReset: true
					})
				);

				dispatch(referencesActions.clearAttachmentDraftAfterSend(props.currentChannelId ?? ''));

				setMentionUpdated([]);
				setDisplayPlaintext('');
				setDisplayMarkup('');
				setIsPasteMulti(false);
				setSubPanelActive(SubPanelName.NONE);

				await handleThreadActivation(currentChannel);
				if (ephemeralTargetUserId) {
					setEphemeralTargetUserId(null);
					setEphemeralTargetUserDisplay(null);
				}

				return;
			}

			const { content: text } = checkedRequest;
			const payload: {
				t: string;
				hg: IHashtagOnMessage[];
				ej: IEmojiOnMessage[];
				mk: IMarkdownOnMessage[];
				cvtt?: Record<string, string>;
			} = {
				t: text,
				hg: [],
				ej: [],
				mk: []
			};

			const canvasLinks = extractCanvasIdsFromText(text || '');
			const canvasTitles = getCanvasTitles(canvasLinks);
			if (Object.keys(canvasTitles).length > 0) {
				payload.cvtt = canvasTitles;
			}

			const charCount = countMessageChars(payload.t ?? '');

			if (charCount > fileCharLimit) {
				if (props.handleConvertToFile) {
					openLongMessageConfirm(payload.t ?? '', charCount, true);
					return;
				}
				if (!isCreatingThread && !(props.isTopic && !currTopicId)) {
					toast.error(t('channelTopbar:createThread.toast.messageLimitExceeded', { limit: fileCharLimit }));
					return;
				}
			}

			if (charCount > messageCharLimit && (isCreatingThread || (props.isTopic && !currTopicId))) {
				toast.error(t('channelTopbar:createThread.toast.messageLimitExceeded', { limit: messageCharLimit }));
				return;
			}

			if (
				!isSendMessageOnThreadBox &&
				((!text && !checkAttachment) || ((draftRequest?.valueTextInput || '').trim() === '' && !checkAttachment))
			) {
				return;
			}
			if (props.isTopic && !text && checkAttachment) {
				payload.t = '';
			}
			if (
				!isSendMessageOnThreadBox &&
				draftRequest?.valueTextInput &&
				typeof draftRequest?.valueTextInput === 'string' &&
				!(draftRequest?.valueTextInput || '').trim() &&
				!checkAttachment &&
				mentionData?.length === 0
			) {
				if (!nameValueThread?.trim() && props.isThread && !threadCurrentChannel) {
					dispatch(threadsActions.setMessageThreadError(t('channelTopbar:createThread.validation.starterMessageRequired')));
					dispatch(threadsActions.setNameThreadError(t('channelTopbar:createThread.validation.threadNameRequired')));
					return;
				}
				if (props.isThread && !threadCurrentChannel) {
					dispatch(threadsActions.setMessageThreadError(t('channelTopbar:createThread.validation.starterMessageRequired')));
				}
				return;
			}
			if (!nameValueThread?.trim() && props.isThread && !props.isTopic && !threadCurrentChannel && !openThreadMessageState) {
				dispatch(threadsActions.setNameThreadError(t('channelTopbar:createThread.validation.threadNameRequired')));
				return;
			}

			if (props.isTopic && !currTopicId && anonymousMode) {
				dispatch(
					toastActions.addToast({
						message: tMessage('turnOffAnonymousToCreateTopic'),
						type: 'error'
					})
				);
				return;
			}

			if (isReplyOnChannel) {
				sendMessageInParts(
					props.onSend,
					[
						filterEmptyArrays(payload),
						isPasteMulti ? mentionUpdated : [],
						attachmentData,
						[dataReferences],
						{ nameValueThread, isPrivate },
						anonymousMessage,
						mentionEveryone,
						undefined,
						undefined,
						ephemeralTargetUserId || undefined
					],
					messageCharLimit
				);

				setMentionEveryone(false);
				dispatch(referencesActions.resetAfterReply(props.currentChannelId ?? ''));
				dispatch(threadsActions.setNameValueThread({ channelId: props.currentChannelId as string, nameValue: '' }));
				setMentionData([]);
				dispatch(threadsActions.setIsPrivate(0));
			} else if (isSendMessageOnThreadBox) {
				const sent = sendMessageInParts(
					props.onSend,
					[
						filterEmptyArrays(payload),
						isPasteMulti ? mentionUpdated : [],
						attachmentData,
						valueThread?.references,
						{ nameValueThread, isPrivate },
						anonymousMessage,
						mentionEveryone,
						undefined,
						undefined,
						ephemeralTargetUserId || undefined
					],
					messageCharLimit
				);
				if (isCreatingThread && (await sent) === false) {
					return;
				}
				setMentionEveryone(false);
				dispatch(referencesActions.clearAttachmentDraftAfterSend(props.currentChannelId ?? ''));
				updateDraft?.({
					valueTextInput: '',
					content: '',
					mentionRaw: [],
					entities: []
				});
				if (threadCurrentChannel) {
					setOpenThreadMessageState(false);
				}
				setMentionData([]);
				dispatch(threadsActions.setIsPrivate(0));
			} else if (isReplyOnTopic) {
				sendMessageInParts(
					props.onSend,
					[
						filterEmptyArrays(payload),
						[],
						attachmentData,
						[dataReferencesTopic],
						{ nameValueThread, isPrivate },
						anonymousMessage,
						mentionEveryone,
						undefined,
						undefined,
						ephemeralTargetUserId || undefined
					],
					messageCharLimit
				);
				setMentionEveryone(false);
				dispatch(
					referencesActions.setDataReferences({
						channelId: currTopicId ?? '',
						dataReferences: blankReferenceObj
					})
				);
				dispatch(threadsActions.setNameValueThread({ channelId: currTopicId as string, nameValue: '' }));
				setMentionData([]);
				dispatch(threadsActions.setIsPrivate(0));
			} else {
				const sent = sendMessageInParts(
					props.onSend,
					[
						filterEmptyArrays(payload),
						isPasteMulti ? mentionUpdated : [],
						attachmentData,
						undefined,
						{ nameValueThread, isPrivate },
						anonymousMessage,
						mentionEveryone,
						undefined,
						undefined,
						ephemeralTargetUserId || undefined
					],
					messageCharLimit
				);
				if (isCreatingThread && (await sent) === false) {
					return;
				}
				setMentionEveryone(false);
				dispatch(threadsActions.setNameValueThread({ channelId: props.currentChannelId as string, nameValue: '' }));
				setMentionData([]);
				dispatch(threadsActions.setIsPrivate(0));
			}

			if (ephemeralTargetUserId) {
				setEphemeralTargetUserId(null);
				setEphemeralTargetUserDisplay(null);
			}

			updateDraft?.({
				valueTextInput: '',
				content: '',
				mentionRaw: [],
				entities: []
			});

			dispatch(
				emojiSuggestionActions.setSuggestionEmojiObjPicked({
					shortName: '',
					id: '',
					isReset: true
				})
			);
			dispatch(referencesActions.clearAttachmentDraftAfterSend(props.currentChannelId ?? ''));
			setMentionUpdated([]);
			setDisplayPlaintext('');
			setIsPasteMulti(false);
			setSubPanelActive(SubPanelName.NONE);
			await handleThreadActivation(currentChannel);
		},
		[
			mentionData,
			nameValueThread,
			props,
			threadCurrentChannel,
			openThreadMessageState,
			dataReferences,
			dispatch,
			isPrivate,
			mentionEveryone,
			addMemberToThread,
			currentChannel,
			setOpenThreadMessageState,
			updateDraft,
			setSubPanelActive,
			handleThreadActivation,
			checkAttachment,
			valueThread,
			isRemoteMember,
			currTopicId,
			anonymousMode,
			tMessage,
			fileCharLimit,
			messageCharLimit,
			isCreatingThread,
			openLongMessageConfirm,
			t
		]
	);
	const attachmentData = useMemo(() => {
		if (!attachmentFiltered) {
			return [];
		} else {
			return attachmentFiltered.files;
		}
	}, [attachmentFiltered?.files]);

	const { onKeyDown } = useKeyboardHandler({
		editorRef: editorElementRef as RefObject<HTMLDivElement>,
		updateDraft:
			updateDraft ||
			(() => {
				/* no-op */
			}),
		anonymousMode,
		isEphemeralMode,
		setIsEphemeralMode,
		setEphemeralTargetUserId,
		setEphemeralTargetUserDisplay,
		ephemeralTargetUserId,
		channelId: props.isTopic ? scopeId : currentChannel?.id || props.currentDmGroupId
	});

	const hashtagData = useMemo(() => {
		return allChannels.reduce<Array<MentionData>>((acc, item) => {
			const id = item?.channel_id ?? item?.id ?? '';
			const display = item?.channel_label ?? '';
			const subText = ((item as ChannelsEntity)?.category_name || item?.clan_name) ?? '';

			if (id || display || subText) {
				acc.push({
					id,
					display,
					subText,
					type: item.type,
					parent_id: item.parent_id,
					channel_private: item.channel_private
				});
			}

			return acc;
		}, []);
	}, [props.mode, allChannels]);

	const isReplyOnChannel = dataReferences.message_ref_id && !props.isTopic ? true : false;
	const isReplyOnTopic = dataReferencesTopic.message_ref_id && props.isTopic ? true : false;
	const isSendMessageOnThreadBox = openThreadMessageState && !props.isTopic ? true : false;

	const [pastedContent, setPastedContent] = useState<string>('');
	const prevValueRef = useRef('');
	const prevPlainTextRef = useRef('');

	useEffect(() => {
		if (draftRequest?.valueTextInput !== undefined) {
			prevValueRef.current = draftRequest.valueTextInput;
		}
	}, [draftRequest?.valueTextInput]);

	useEffect(() => {
		if (draftRequest?.content !== undefined) {
			prevPlainTextRef.current = draftRequest.content;
		}
	}, [draftRequest?.content]);

	const cachedLinkOgp = useRef<string>('');
	const handleLongTextPaste = useCallback(
		(pastedText: string, event: React.ClipboardEvent<HTMLDivElement>) => {
			const pastedCharCount = countMessageChars(pastedText);
			if (!draftRequest?.content?.trim() && pastedCharCount > fileCharLimit && props.handleConvertToFile) {
				event.preventDefault();
				openLongMessageConfirm(pastedText, pastedCharCount, false);
				return true;
			}
			return false;
		},
		[draftRequest?.content, fileCharLimit, props.handleConvertToFile, openLongMessageConfirm]
	);

	const onChangeMentionInput = (html: string) => {
		const { text: newPlainTextValue, entities, linkPreview } = parseHtmlAsFormattedText(html);

		if (cachedLinkOgp.current !== linkPreview.url) {
			dispatch(referencesActions.setOgpPreview(linkPreview.url ? { ...linkPreview, channel_id: props.currentChannelId || '' } : null));
			cachedLinkOgp.current = linkPreview.url;
		}

		const newValue = html;
		const previousValue = prevValueRef.current;
		const previousPlainText = prevPlainTextRef.current;
		const newMentions = entities?.filter((item) => item.type === ApiMessageEntityTypes.MentionName) || [];

		if (isEphemeralMode && newMentions.length > 0) {
			const selectedUser = newMentions[0] as { userId?: string; offset: number; length: number };
			if (selectedUser) {
				const displayName = newPlainTextValue.substring(selectedUser.offset, selectedUser.offset + selectedUser.length);
				setEphemeralTargetUserId(String(selectedUser?.userId));
				setEphemeralTargetUserDisplay(displayName);
				setIsEphemeralMode(false);
				updateDraft?.({
					valueTextInput: '',
					content: '',
					mentionRaw: [],
					entities: []
				});
				return;
			}
		}

		updateDraft?.({
			valueTextInput: newValue,
			content: newPlainTextValue,
			entities: entities || []
		});

		if (newMentions?.some((mention) => (mention as { userId?: string }).userId === ID_MENTION_HERE)) {
			setMentionEveryone(true);
		} else {
			setMentionEveryone(false);
		}
		if (typeof props.onTyping === 'function') {
			props.onTyping();
		}
		setMentionUpdated(mentionUpdated);

		if (!isPasteMulti) {
			setMentionUpdated(mentionUpdated);
		} else {
			setDisplayPlaintext(newPlainTextValue);
			setDisplayMarkup(newValue);
			updateDraft?.({
				valueTextInput: newValue,
				content: newPlainTextValue,
				mentionRaw: (newMentions as any[]) || [],
				entities: entities || []
			});
			setIsPasteMulti(false);
		}

		if (props.handleConvertToFile !== undefined && pastedContent.length > fileCharLimit && (newPlainTextValue?.length ?? 0) > fileCharLimit) {
			const pastedCharCount = countMessageChars(pastedContent);
			if (countMessageChars(newPlainTextValue || '') > fileCharLimit && pastedCharCount > fileCharLimit) {
				openLongMessageConfirm(pastedContent, pastedCharCount, false);
				updateDraft?.({
					valueTextInput: previousValue || '',
					content: previousPlainText || '',
					entities: draftRequest?.entities || []
				});
				setPastedContent('');
			}
		}
	};

	const { insertEmojiDirectly } = useEmojiPicker({
		editorRef,
		emojiPicked,
		addEmojiState,
		dispatch,
		focusEditorIfMatch: (_element: HTMLElement | null, _targetInputId?: string) => {
			editorRef.current?.focus();
		},
		onDirectEmojiInsert: (_emojiId, _emojiShortname) => {}
	});

	const searchLocalUserMentions = useCallback(
		(search: string): MentionData[] => {
			if (isAnonymousSend) {
				return [];
			}
			const filteredMentions = !isEphemeralMode
				? props.listMentions || []
				: props.listMentions?.filter((item) => item.display !== TITLE_MENTION_HERE && item.id !== userProfile?.user?.id) || [];

			return searchMentionsHashtag(search, filteredMentions) as MentionData[];
		},
		[isAnonymousSend, props.listMentions, isEphemeralMode, userProfile?.user?.id]
	);

	const handleSearchUserMention = useCallback(
		async (search: string): Promise<MentionData[]> => {
			if (isAnonymousSend) {
				return [];
			}
			if (!props.listMentions?.length && isRealClanId(props.currentClanId)) {
				dispatch(
					channelMembersActions.fetchChannelMembers({
						clanId: props.currentClanId as string,
						channelId: props.currentChannelId as string,
						channelType: ChannelType.CHANNEL_TYPE_CHANNEL
					})
				);
			}

			const localMentions = searchLocalUserMentions(search);
			if (!search.trim() || hasLocalUserMentionMatch(localMentions)) {
				cancelRemoteMentionSearch();
				return localMentions;
			}
			return appendRemoteMembers(localMentions, await searchRemoteMembers(search), isEphemeralMode ? userProfile?.user?.id : undefined);
		},
		[
			isAnonymousSend,
			props.listMentions,
			props.currentClanId,
			props.currentChannelId,
			dispatch,
			searchLocalUserMentions,
			cancelRemoteMentionSearch,
			searchRemoteMembers,
			isEphemeralMode,
			userProfile?.user?.id
		]
	);

	const handleMentionUserAdd = useCallback(
		(userId: string) => {
			if (isDm || !isRealClanId(mentionClanId)) return;
			const remoteUser = getRemoteMember(userId);
			if (!remoteUser) return;
			dispatch(usersClanActions.upsertMentionUsers({ clanId: mentionClanId, users: [remoteUser] }));
		},
		[dispatch, getRemoteMember, isDm, mentionClanId]
	);

	const generateCommandsList = useCallback(
		(search: string): SlashCommand[] => {
			const store = getStore();
			const channelQuickMenuItems = selectQuickMenuByChannelId(store.getState(), props.currentChannelId || '');
			const builtInCommands = createSlashCommands(t).filter((cmd) => cmd.display.toLowerCase().includes(search.toLowerCase()));

			const quickMenuCommands: SlashCommand[] = channelQuickMenuItems
				.filter((item) => item.menu_name?.toLowerCase().includes(search.toLowerCase()) && item.menu_type === QUICK_MENU_TYPE.FLASH_MESSAGE)
				.map((item) => ({
					id: `quick_menu_${item.id}`,
					display: item.menu_name || '',
					description: item.action_msg || '',
					action_msg: item.action_msg || ''
				}));

			return [...builtInCommands, ...quickMenuCommands];
		},
		[props.currentChannelId]
	);

	const handleSearchSlashCommands = useCallback(
		async (search: string): Promise<SlashCommand[]> => {
			const channelId = props.currentChannelId;

			if (channelId === currTopicId) {
				return [];
			}
			if (!channelId) {
				return generateCommandsList(search);
			}

			const store = getStore();
			const channelQuickMenuItems = selectQuickMenuByChannelId(store.getState(), channelId);
			const hasExistingData = !!channelQuickMenuItems?.length;
			const commands = generateCommandsList(search);
			if (hasExistingData) {
				return commands;
			}

			try {
				await dispatch(
					quickMenuActions.listQuickMenuAccess({
						channelId,
						menuType: QUICK_MENU_TYPE.FLASH_MESSAGE
					})
				);

				return generateCommandsList(search);
			} catch (error) {
				console.error('Error fetching commands:', error);

				return hasExistingData ? commands : createSlashCommands(t).filter((cmd) => cmd.display.toLowerCase().includes(search.toLowerCase()));
			}
		},
		[props.currentChannelId, currTopicId, generateCommandsList, dispatch, t]
	);

	const handleSlashCommandSelect = useCallback(
		(commandId: string, _suggestion?: any) => {
			if (commandId === 'ephemeral') {
				setIsEphemeralMode(true);
				editorRef.current?.insertMentionCommand('@', true);
			} else if (commandId.startsWith('quick_menu_')) {
				const quickMenuItemId = commandId.replace('quick_menu_', '');
				const store = getStore();

				const channelQuickMenuItems = selectQuickMenuByChannelId(store.getState(), props.currentChannelId || '');

				const quickMenuItem = channelQuickMenuItems.find((item) => item.id === quickMenuItemId);

				if (quickMenuItem && quickMenuItem.action_msg) {
					editorRef.current?.insertMentionCommand(quickMenuItem.action_msg, true);
				}
			}
		},
		[props.currentChannelId]
	);

	useClickUpToEditMessage({
		editorRef: editorElementRef as RefObject<HTMLDivElement>,
		currentChannelId: props.currentChannelId,
		userId: userProfile?.user?.id,
		draftRequest,
		dispatch
	});

	const isCreatingTopic = Boolean(props.isTopic && !currTopicId);
	const draftContent = draftRequest?.content ?? '';
	const isOverFileLimit = draftContent.length > fileCharLimit && countMessageChars(draftContent) > fileCharLimit;
	const isTopicOverLimit = isCreatingTopic && draftContent.length > messageCharLimit && countMessageChars(draftContent) > messageCharLimit;
	const keepTextOnSend = Boolean(isCreatingThread || isOverFileLimit || isTopicOverLimit);

	return (
		<div
			className={`contain-layout relative bg-theme-surface rounded-lg ${props.isThread && !props.isThreadbox ? 'border-theme-primary' : ''}`}
			ref={containerRef}
		>
			<div className="relative">
				<span
					className={`absolute left-2 top-1/2 transform -translate-y-1/2 text-theme-primary pointer-events-none z-10 truncate transition-opacity duration-300 ${
						draftRequest?.valueTextInput ? 'hidden' : 'opacity-100'
					} sm:opacity-100 max-sm:opacity-100 whitespace-nowrap overflow-hidden text-ellipsis max-w-[calc(100%-120px)] pr-2`}
				>
					{ephemeralTargetUserId ? t('ephemeralMessage', { username: ephemeralTargetUserDisplay }) : t('placeholder')}
				</span>
				<MentionsInput
					id={inputId}
					ref={editorRef}
					value={draftRequest?.valueTextInput ?? ''}
					onChange={onChangeMentionInput}
					onKeyDown={onKeyDown}
					placeholder={ephemeralTargetUserId ? t('ephemeralMessage', { username: ephemeralTargetUserDisplay }) : t('placeholder')}
					className={`mentions min-h-11 text-theme-message rounded-lg border-none max-h-[350px] overflow-auto ${
						IS_SAFARI ? '' : 'thread-scroll '
					}${props.isThread && !threadCurrentChannel ? 'p-2.5' : 'py-[9px] pr-[120px] pl-[9px]'}`}
					onSend={(formattedText: FormattedText) => {
						handleSendWithFormattedText(formattedText, anonymousMode);
						cachedLinkOgp.current = '';
					}}
					onHandlePaste={props.handlePaste}
					onLongTextPaste={handleLongTextPaste}
					enableUndoRedo={true}
					maxHistorySize={50}
					hasFilesToSend={attachmentData.length > 0}
					currentChannelId={props.currentChannelId}
					mentionUsers={props.listMentions}
					allowEmptySend={props.allowEmptySend}
					keepTextOnSend={keepTextOnSend}
				>
					<Mention
						trigger="@"
						title={t('mentionCategories.members')}
						data={handleSearchUserMention}
						getImmediateSuggestions={searchLocalUserMentions}
						refreshKey={remoteMentionAnswers}
						isSearching={isSearchingRemoteMembers}
						searchingLabel={t('searchMessageChannel:searching')}
						onAdd={handleMentionUserAdd}
						allowSpaceInQuery={true}
						allowedCharacters="._-"
						renderSuggestion={(
							suggestion: any,
							search: string,
							_highlightedDisplay: React.ReactNode,
							_index: number,
							focused: boolean
						) => {
							return (
								<div
									className={`bg-item-theme-hover flex items-center px-3 py-2 cursor-pointer rounded-lg ${
										focused ? 'bg-item-theme text-white' : ''
									}`}
								>
									<SuggestItem
										avatarUrl={suggestion.avatarUrl}
										valueHightLight={search}
										wrapSuggestItemStyle="justify-between w-full"
										subText={
											suggestion.display === TITLE_MENTION_HERE ? t('suggestions.notifyEveryone') : (suggestion.username ?? '')
										}
										subTextStyle={`${suggestion.display === TITLE_MENTION_HERE ? 'normal-case' : 'lowercase'} text-xs`}
										showAvatar={suggestion.display !== TITLE_MENTION_HERE}
										display={suggestion.display}
										color={suggestion.color}
										userId={!suggestion.isRole && suggestion.display !== TITLE_MENTION_HERE ? suggestion.id : undefined}
									/>
								</div>
							);
						}}
						markup="@[__display__](__id__)"
						displayPrefix="@"
					/>
					<Mention
						trigger="#"
						title={t('mentionCategories.textChannels')}
						displayPrefix="#"
						data={hashtagData}
						allowSpaceInQuery={true}
						allowedCharacters="._-"
						renderSuggestion={(suggestion, search, _highlightedDisplay, _index, focused) => (
							<div
								key={suggestion.id}
								className={`bg-item-theme-hover flex items-center px-3 py-2 cursor-pointer rounded-lg ${
									focused ? 'bg-item-theme text-white' : ''
								}`}
							>
								<SuggestItem
									valueHightLight={search}
									display={suggestion.display}
									symbol="#"
									subText={suggestion.subText as string}
									channelId={suggestion.id}
									channel={suggestion}
								/>
							</div>
						)}
						markup="#[__display__](__id__)"
					/>
					<Mention
						title={t('mentionCategories.emojiMatching')}
						trigger=":"
						markup="::[__display__](__id__)"
						data={queryEmojis}
						allowSpaceInQuery={false}
						allowedCharacters="?!+_-"
						displayTransform={(_id: any, display: any) => {
							return `${display}`;
						}}
						renderSuggestion={(
							suggestion: any,
							search: string,
							_highlightedDisplay: React.ReactNode,
							_index: number,
							focused: boolean
						) => {
							return (
								<div
									className={`bg-item-theme-hover flex items-center px-3 py-2 cursor-pointer rounded-lg ${
										focused ? 'bg-item-theme text-white' : ''
									}`}
								>
									<SuggestItem
										emojiId={suggestion.id}
										display={suggestion.display}
										valueHightLight={search}
										symbol={(suggestion as any).emoji}
									/>
								</div>
							);
						}}
						appendSpaceOnAdd={true}
					/>
					<Mention
						trigger="/"
						title={t('mentionCategories.commands')}
						data={handleSearchSlashCommands}
						allowSpaceInQuery={true}
						displayTransform={(_id: any, display: any) => {
							return `/${display}`;
						}}
						onAdd={(id: string, _display: string, _startPos: number, _endPos: number) => {
							handleSlashCommandSelect(id);
						}}
						renderSuggestion={(
							suggestion: any,
							search: string,
							_highlightedDisplay: React.ReactNode,
							_index: number,
							focused: boolean
						) => {
							if (suggestion.isLoading || suggestion.display === 'loading') {
								return (
									<div className="flex items-center gap-2 p-3 text-gray-400">
										<SpinningIcon icon={MzIcons16.mzSpinner} />
										<span>{t('suggestions.loadingCommands')}</span>
									</div>
								);
							}
							return (
								<CommandSuggestion
									key={suggestion.id}
									display={suggestion.display}
									description={suggestion.description}
									search={search}
									focused={focused}
								/>
							);
						}}
						appendSpaceOnAdd={false}
					/>
				</MentionsInput>
			</div>
			<ChatBoxToolbarWrapper
				isShowEmojiPicker={isShowEmojiPicker}
				hasPermissionEdit={props.hasPermissionEdit || true}
				voiceLongPress={props.voiceLongPress || ({} as ILongPressType)}
				isRecording={!!props.isRecording}
				mode={props.mode || ChannelStreamMode.STREAM_MODE_CHANNEL}
				isTopic={props.isTopic || false}
				isThreadbox={props.isThreadbox || false}
				onEmojiSelect={insertEmojiDirectly}
			/>
		</div>
	);
});

MentionReactBase.displayName = 'MentionReactBase';
