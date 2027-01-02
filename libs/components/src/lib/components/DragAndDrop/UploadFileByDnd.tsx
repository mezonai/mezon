import { useDragAndDrop } from '@mezon/core';
import { referencesActions, selectAnonymousMode, selectAttachmentByChannelId, selectChannelById, useAppDispatch, useAppSelector } from '@mezon/store';
import { useMezon } from '@mezon/transport';
import {
	IMAGE_MAX_FILE_SIZE,
	MAX_FILE_ATTACHMENTS,
	MAX_FILE_SIZE,
	UploadLimitReason,
	processFilesForAttachment,
	startEagerPreUploads
} from '@mezon/utils';
import { ChannelType } from 'mezon-js';
import type { DragEvent } from 'react';
import DragAndDropUI from './DragAndDropUI';

type FileUploadByDnDOpt = {
	currentId: string;
};

function FileUploadByDnD({ currentId }: FileUploadByDnDOpt) {
	const dispatch = useAppDispatch();
	const uploadedAttachmentsInChannel = useAppSelector((state) => selectAttachmentByChannelId(state, currentId))?.files || [];
	const currentChannel = useAppSelector((state) => selectChannelById(state, currentId));
	const anonymousMode = useAppSelector((state) => selectAnonymousMode(state, currentId));
	const isThread = currentChannel?.type === ChannelType.CHANNEL_TYPE_THREAD;
	const canEagerUpload = /^\d+$/.test(currentId) && currentId !== '0' && !anonymousMode;

	const { setDraggingState, setOverUploadingState } = useDragAndDrop();
	const { clientRef, sessionRef } = useMezon();

	const handleDragEnter = (e: DragEvent<HTMLElement>) => {
		e.preventDefault();
		e.stopPropagation();
		setDraggingState(true);
	};

	const handleDragOver = (e: DragEvent<HTMLElement>) => {
		e.preventDefault();
		e.stopPropagation();
	};

	const handleDragLeave = (e: DragEvent<HTMLElement>) => {
		e.preventDefault();
		e.stopPropagation();
		setDraggingState(false);
	};

	const handleDrop = async (e: DragEvent<HTMLElement>) => {
		e.preventDefault();
		e.stopPropagation();
		setDraggingState(false);
		const files = e.dataTransfer.files;
		const filesArray = Array.from(files);
		if (filesArray.length + uploadedAttachmentsInChannel.length > MAX_FILE_ATTACHMENTS) {
			setOverUploadingState(true, UploadLimitReason.COUNT);
			return;
		}

		const getLimit = (file: File) => (file.type?.startsWith('image/') ? IMAGE_MAX_FILE_SIZE : MAX_FILE_SIZE);
		const oversizedFile = filesArray.find((file) => file.size > getLimit(file));

		if (oversizedFile) {
			const limit = getLimit(oversizedFile as File);
			setOverUploadingState(true, UploadLimitReason.SIZE, limit);
			return;
		}

		const updatedFiles = await processFilesForAttachment(filesArray);
		dispatch(
			referencesActions.setAtachmentAfterUpload({
				channelId: currentId,
				files: updatedFiles
			})
		);
		const client = clientRef.current;
		const session = sessionRef.current;
		if (client && session && canEagerUpload) {
			startEagerPreUploads({
				client,
				session,
				channelId: currentId,
				attachments: updatedFiles,
				ingest: !isThread,
				finishMultipart: async (uploadId, parts, filename) => {
					const liveClient = clientRef.current ?? client;
					const liveSession = sessionRef.current ?? session;
					await liveClient.multipartUploadAttachmentFileFinish(liveSession, { upload_id: uploadId, parts, filename });
				}
			});
		}
	};
	return <DragAndDropUI onDragEnter={handleDragEnter} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop} />;
}

export default FileUploadByDnD;
