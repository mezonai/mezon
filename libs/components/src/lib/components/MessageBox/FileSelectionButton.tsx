import { useDragAndDrop } from '@mezon/core';
import {
	createChannelPoll,
	referencesActions,
	selectAnonymousMode,
	selectAttachmentByChannelId,
	selectChannelById,
	selectDirectById,
	selectTopicAnonymousMode,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { useMezon } from '@mezon/transport';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import {
	IMAGE_MAX_FILE_SIZE,
	MAX_FILE_ATTACHMENTS,
	MAX_FILE_SIZE,
	UploadLimitReason,
	generateE2eId,
	processFilesForAttachment,
	startEagerPreUploads
} from '@mezon/utils';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { toast } from 'react-toastify';
import CreatePollModal, { type PollData } from './CreatePollModal';
import FileSelectionModal from './FileSelectionModal';

export type FileSelectionButtonProps = {
	currentChannelId: string;
	parentChannelId?: string;
	mode?: number;
};

function FileSelectionButton({ currentChannelId, parentChannelId, mode }: FileSelectionButtonProps) {
	const { t } = useTranslation('message');
	const dispatch = useAppDispatch();
	const uploadedAttachmentsInChannel = useAppSelector((state) => selectAttachmentByChannelId(state, currentChannelId))?.files || [];
	const currentChannel = useAppSelector((state) => selectChannelById(state, currentChannelId));
	const currentDirect = useAppSelector((state) => selectDirectById(state, currentChannelId));
	const anonymousMode = useAppSelector((state) => selectAnonymousMode(state, currentChannelId));
	const topicAnonymousMode = useAppSelector(selectTopicAnonymousMode);
	const channelType = currentChannel?.type ?? currentDirect?.type;
	const clanId = currentChannel?.clan_id ?? currentDirect?.clan_id ?? '0';
	const isThread = mode === ChannelStreamMode.STREAM_MODE_THREAD || channelType === ChannelType.CHANNEL_TYPE_THREAD;
	const isTopic = Boolean(parentChannelId);
	const uploadChannelId = parentChannelId ?? currentChannelId;
	const hasTargetChannel = isTopic || Boolean(currentChannel || currentDirect);
	const isAnonymous = isTopic ? Boolean(topicAnonymousMode) : Boolean(anonymousMode);
	const canEagerUpload = hasTargetChannel && /^\d+$/.test(uploadChannelId) && uploadChannelId !== '0' && !isAnonymous;
	const isOneToOneDM = channelType === ChannelType.CHANNEL_TYPE_DM;
	const isPollDisabled = !channelType || isOneToOneDM;
	const { setOverUploadingState } = useDragAndDrop();
	const { clientRef, sessionRef } = useMezon();
	const [isModalOpen, setIsModalOpen] = useState(false);
	const fileInputRef = useRef<HTMLInputElement>(null);
	const buttonRef = useRef<HTMLDivElement>(null);

	const handleChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
		if (e.target.files) {
			const fileArr = Array.from(e.target.files);
			if (fileArr.length + uploadedAttachmentsInChannel.length > MAX_FILE_ATTACHMENTS) {
				e.target.value = '';
				setOverUploadingState(true, UploadLimitReason.COUNT);
				return;
			}

			const getLimit = (file: File) => (file.type?.startsWith('image/') ? IMAGE_MAX_FILE_SIZE : MAX_FILE_SIZE);
			const oversizedFile = fileArr.find((file) => file.size > getLimit(file));

			if (oversizedFile) {
				const limit = getLimit(oversizedFile);
				e.target.value = '';
				setOverUploadingState(true, UploadLimitReason.SIZE, limit);
				return;
			}
			const updatedFiles = await processFilesForAttachment(fileArr);
			dispatch(
				referencesActions.setAtachmentAfterUpload({
					channelId: currentChannelId,
					files: updatedFiles
				})
			);
			const client = clientRef.current;
			const session = sessionRef.current;
			if (client && session && canEagerUpload) {
				startEagerPreUploads({
					client,
					session,
					channelId: uploadChannelId,
					attachments: updatedFiles,
					ingest: !isThread && !isTopic,
					finishMultipart: async (uploadId, parts, filename) => {
						const liveClient = clientRef.current ?? client;
						const liveSession = sessionRef.current ?? session;
						await liveClient.multipartUploadAttachmentFileFinish(liveSession, { upload_id: uploadId, parts, filename });
					}
				});
			}
			e.target.value = '';
		}
	};

	const handleUploadFile = () => {
		fileInputRef.current?.click();
	};

	const handleOpenModal = () => {
		setIsModalOpen(true);
	};

	const handleCloseModal = () => {
		setIsModalOpen(false);
	};

	const handleSubmitPoll = async (pollData: PollData) => {
		try {
			if (isPollDisabled || !channelType) {
				console.error('Current channel/direct not found or poll is not allowed');
				toast.error(t('poll.failedToCreatePoll', 'Failed to create poll'));
				return;
			}

			const expireHours = parseInt(pollData.duration, 10);

			await dispatch(
				createChannelPoll({
					channel_id: currentChannelId,
					clan_id: clanId,
					question: pollData.question,
					answers: pollData.answers,
					expire_hours: expireHours,
					type: pollData.allowMultipleAnswers ? 1 : 0
				})
			).unwrap();

			handleClosePollModal();
		} catch (error) {
			console.error('Failed to create poll:', error);
			toast.error(t('poll.failedToCreatePoll', 'Failed to create poll'));
		}
	};

	const [openPollModal, handleClosePollModal] = useModal(() => {
		return <CreatePollModal onClose={handleClosePollModal} onSubmit={handleSubmitPoll} />;
	}, [handleSubmitPoll]);

	const handleOpenPollModal = () => {
		setIsModalOpen(false);
		openPollModal();
	};

	const handleCreatePoll = isPollDisabled ? undefined : handleOpenPollModal;

	return (
		<div className="mz-composer-attach-btn pl-3 flex items-center h-11 relative" data-e2e={generateE2eId('mention.selected_file')}>
			<input
				ref={fileInputRef}
				id="preview_img"
				type="file"
				onChange={handleChange}
				className="w-full hidden"
				multiple
				data-e2e={generateE2eId('user_setting.profile.user_profile.upload.avatar_input')}
			/>
			<div
				ref={buttonRef}
				onClick={handleOpenModal}
				className="flex flex-row h-6 w-6 items-center justify-center cursor-pointer text-theme-primary text-theme-primary-hover group/mzi"
				data-e2e={generateE2eId('poll.button.open_modal')}
			>
				<MezonIcon icon={MzIcons20.mzPlusCircle} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
			</div>

			<FileSelectionModal
				isOpen={isModalOpen}
				onClose={handleCloseModal}
				onUploadFile={handleUploadFile}
				onCreatePoll={handleCreatePoll}
				buttonRef={buttonRef}
			/>
		</div>
	);
}

export default FileSelectionButton;
