import { useDragAndDrop, useEscapeKey, usePermissionChecker, useReference } from '@mezon/core';
import {
	referencesActions,
	selectAnonymousMode,
	selectCloseMenu,
	selectDataReferences,
	selectIsQuickReply,
	selectStatusMenu,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { useMezon } from '@mezon/transport';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import type { ILongPressType, IMessageSendPayload, MentionDataProps, RequestInput, ThreadValue } from '@mezon/utils';
import {
	EOverriddenPermission,
	MAX_FILE_ATTACHMENTS,
	UploadLimitReason,
	blankReferenceObj,
	getAttachmentLimitViolation,
	processFilesForAttachment,
	readPastedFiles,
	startEagerPreUploads,
	useLongPress
} from '@mezon/utils';
import type { ApiMessageAttachment, ApiMessageMention, ApiMessageRef } from 'mezon-js';
import { ChannelStreamMode } from 'mezon-js';
import type { ReactElement } from 'react';
import { Fragment, Suspense, lazy, memo, useCallback, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { ReplyMessageBox } from '../ReplyMessageBox';
import AttachmentPreviewThumbnail from './AttachmentPreviewThumbnail';
import AudioRecorderControl from './AudioRecorder/AudioRecorderControl';
import FileSelectionButton from './FileSelectionButton';
import PreviewOgp from './PreviewOgp';
import { MentionReactInput } from './ReactionMentionInput';
const Spelling = lazy(() => import('../Spelling'));

export type MessageBoxProps = {
	readonly onSend: (
		content: IMessageSendPayload,
		mentions?: Array<ApiMessageMention>,
		attachments?: Array<ApiMessageAttachment>,
		references?: Array<ApiMessageRef>,
		value?: ThreadValue,
		anonymous?: boolean,
		mentionEveryone?: boolean,
		displayName?: string,
		clanNick?: string,
		ephemeralReceiverId?: string,
		usersNotExistingInThread?: string[]
	) => void;
	readonly onTyping?: () => void;
	readonly listMentions?: MentionDataProps[];
	readonly currentChannelId?: string;
	readonly currentClanId?: string;
	readonly mode?: number;
	readonly wrapQuickReplies?: boolean;
};

const MessageBox = (props: MessageBoxProps): ReactElement => {
	const dispatch = useAppDispatch();
	const { currentChannelId, currentClanId } = props;

	const [canSendMessage] = usePermissionChecker([EOverriddenPermission.sendMessage], currentChannelId ?? '');
	const { removeAttachmentByIndex, checkAttachment, attachmentFilteredByChannelId } = useReference(props.currentChannelId);
	const hasReplyMessage = useSelector((state) => {
		const dataRefs = selectDataReferences(state, currentChannelId ?? '');
		return !!dataRefs?.message_ref_id;
	});

	const { setOverUploadingState } = useDragAndDrop();
	const { clientRef, sessionRef } = useMezon();
	const anonymousMode = useAppSelector((state) => selectAnonymousMode(state, currentChannelId ?? ''));
	const isThread = props.mode === ChannelStreamMode.STREAM_MODE_THREAD;
	const isNumericChannelId = Boolean(currentChannelId && /^\d+$/.test(currentChannelId) && currentChannelId !== '0');

	const onConvertToFiles = useCallback(
		async (content: string, anonymousMessage?: boolean) => {
			const fileContent = new Blob([content], { type: 'text/plain' });
			const now = Date.now();
			const filename = `${now}.txt`;
			const file = new File([fileContent], filename, { type: 'text/plain' });

			if (attachmentFilteredByChannelId?.files?.length + 1 > MAX_FILE_ATTACHMENTS) {
				setOverUploadingState(true, UploadLimitReason.COUNT);
				return;
			}

			const updatedFiles = await processFilesForAttachment([file]);

			dispatch(
				referencesActions.setAtachmentAfterUpload({
					channelId: currentChannelId,
					files: updatedFiles
				})
			);
			const client = clientRef.current;
			const session = sessionRef.current;
			if (client && session && isNumericChannelId && currentChannelId && !anonymousMessage && !anonymousMode) {
				startEagerPreUploads({
					client,
					session,
					channelId: currentChannelId,
					attachments: updatedFiles,
					ingest: !isThread,
					finishMultipart: async (uploadId, parts, filename) => {
						const liveClient = clientRef.current ?? client;
						const liveSession = sessionRef.current ?? session;
						await liveClient.multipartUploadAttachmentFileFinish(liveSession, { upload_id: uploadId, parts, filename });
					}
				});
			}
		},
		[
			attachmentFilteredByChannelId?.files?.length,
			currentChannelId,
			isNumericChannelId,
			anonymousMode,
			isThread,
			clientRef,
			sessionRef,
			dispatch,
			setOverUploadingState
		]
	);

	const onPastedFiles = useCallback(
		async (event: React.ClipboardEvent<HTMLDivElement>, anonymousMessage?: boolean) => {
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
					channelId: currentChannelId,
					files: updatedFiles
				})
			);
			const client = clientRef.current;
			const session = sessionRef.current;
			if (client && session && isNumericChannelId && currentChannelId && !anonymousMessage && !anonymousMode) {
				startEagerPreUploads({
					client,
					session,
					channelId: currentChannelId,
					attachments: updatedFiles,
					ingest: !isThread,
					finishMultipart: async (uploadId, parts, filename) => {
						const liveClient = clientRef.current ?? client;
						const liveSession = sessionRef.current ?? session;
						await liveClient.multipartUploadAttachmentFileFinish(liveSession, { upload_id: uploadId, parts, filename });
					}
				});
			}
		},
		[
			currentChannelId,
			isNumericChannelId,
			anonymousMode,
			isThread,
			attachmentFilteredByChannelId?.files?.length,
			dispatch,
			setOverUploadingState,
			clientRef,
			sessionRef
		]
	);

	const closeMenu = useSelector(selectCloseMenu);
	const statusMenu = useSelector(selectStatusMenu);
	const handleChildContextMenu = (event: React.MouseEvent) => {
		event.stopPropagation();
	};

	const [isRecording, setIsRecording] = useState(false);

	const handleEndRecording = useCallback(() => {
		setIsRecording(false);
	}, []);

	const voiceLongPressHandlers: ILongPressType = useLongPress<HTMLDivElement>({
		onStart: () => setIsRecording(true),
		onFinish: () => setIsRecording(false)
	});
	const isCheckQuickReply = useSelector(selectIsQuickReply);
	const updateRef = useRef<(input: RequestInput) => void>(null);
	const dataReferences = useAppSelector((state) => selectDataReferences(state, currentChannelId ?? ''));

	const handleCloseReplyMessageBox = useCallback(() => {
		dispatch(
			referencesActions.setDataReferences({
				channelId: currentChannelId ?? '',
				dataReferences: blankReferenceObj
			})
		);
	}, [dataReferences.message_ref_id]);

	useEscapeKey(handleCloseReplyMessageBox, { preventEvent: !dataReferences.message_ref_id });
	return (
		<div className="relative max-sm:-pb-2">
			{isCheckQuickReply && (
				<Suspense fallback={null}>
					<Spelling
						updateDraft={updateRef}
						isQuickReply={isCheckQuickReply}
						channelId={currentChannelId || ''}
						wrap={props.wrapQuickReplies}
					/>
				</Suspense>
			)}
			{dataReferences.message_ref_id && <ReplyMessageBox channelId={currentChannelId ?? ''} dataReferences={dataReferences} />}

			{checkAttachment && (
				<div
					className={`mz-composer-attachment-tray ${checkAttachment ? 'px-3 pb-1 pt-3  bg-theme-input' : ''} text-theme-primary max-h-full `}
				>
					<div className={`max-h-full  flex-nowrap flex gap-6 !overflow-y-hidden !overflow-x-auto thread-scroll relative z-0 `}>
						{attachmentFilteredByChannelId?.files?.map((item: ApiMessageAttachment, index: number) => {
							return (
								<Fragment key={index}>
									<AttachmentPreviewThumbnail
										attachment={item}
										channelId={currentChannelId ?? ''}
										onRemove={removeAttachmentByIndex}
										indexOfItem={index}
									/>
								</Fragment>
							);
						})}
					</div>
				</div>
			)}

			<PreviewOgp />
			<AudioRecorderControl outerRecording={isRecording} onSendRecord={handleEndRecording} />
			<div
				className={`mz-glass-composer mz-glass-surface mz-glass-bar flex flex-inline items-start gap-2 box-content max-sm:mb-0
			bg-theme-surface rounded-lg relative shadow-md border-theme-primary ${checkAttachment || hasReplyMessage ? 'rounded-t-none' : 'rounded-t-lg'}
			${closeMenu && !statusMenu ? 'max-w-wrappBoxChatViewMobile' : 'w-wrappBoxChatView'}`}
			>
				<FileSelectionButton currentChannelId={currentChannelId || ''} mode={props.mode} />
				<div className={`w-[calc(100%_-_50px)] bg-theme-surface gap-3 flex items-center rounded-e-md`}>
					<div className={`w-full rounded-r-lg  gap-3 relative whitespace-pre-wrap`} onContextMenu={handleChildContextMenu}>
						<MentionReactInput
							updateRef={updateRef}
							handlePaste={onPastedFiles}
							listMentions={props.listMentions}
							onSend={props.onSend}
							onTyping={props.onTyping}
							currentChannelId={props.currentChannelId ?? ''}
							handleConvertToFile={onConvertToFiles}
							currentClanId={currentClanId}
							mode={props.mode}
							hasPermissionEdit={canSendMessage}
							voiceLongPress={voiceLongPressHandlers}
							isRecording={isRecording}
						/>
					</div>
				</div>
			</div>
		</div>
	);
};

MessageBox.Skeleton = () => {
	return (
		<div className="self-stretch h-fit px-4 mb-[8px] mt-[8px] flex-col justify-end items-start gap-2 flex overflow-visible">
			<form className="self-stretch p-4 bg-theme-surface rounded-lg justify-start gap-2 inline-flex items-center">
				<div className="flex flex-row h-full items-center">
					<div className="flex flex-row  justify-end h-fit">
						<MezonIcon icon={MzIcons20.mzPlusCircle} />
					</div>
				</div>

				<div className="grow self-stretch justify-start items-center gap-2 flex">
					<div
						contentEditable
						className="grow text-sm placeholder-[#AEAEAE] h-fit border-none focus:border-none outline-none bg-transparent overflow-y-auto resize-none text-theme-primary"
					/>
				</div>
				<div className="flex flex-row h-full items-center gap-1 mr-2 w-12 rounded-r-lg">
					<MezonIcon icon={MzIcons20.mzGif} />
					<MezonIcon icon={MzIcons20.mzHelp} />
				</div>
			</form>
		</div>
	);
};

const MemoizedMessageBox = memo(MessageBox) as unknown as typeof MessageBox & { Skeleton: typeof MessageBox.Skeleton };

export default MemoizedMessageBox;
