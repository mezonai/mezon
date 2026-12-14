import { ColorRoleProvider, useChatSending, useCurrentInbox, useDeleteMessage, useEditMessage, useEscapeKeyClose } from '@mezon/core';
import {
	selectAllAccount,
	selectCurrentTopicId,
	selectInitTopicMessageId,
	selectMemberClanByUserId,
	selectOpenEditMessageState,
	topicsActions,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons20, SpinningIcon } from '@mezon/ui';
import type { IMessageWithUser } from '@mezon/utils';
import { TypeMessage, generateE2eId } from '@mezon/utils';
import type { ApiMessageAttachment } from 'mezon-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import MessageWithSystem from '../MessageWithSystem';
import MessageWithUser from '../MessageWithUser';

type ModalDeleteMessProps = {
	mess: IMessageWithUser;
	closeModal: () => void;
	mode: number;
	channelId?: string;
	channelLable?: string;
	isRemoveAttachmentNoContent?: boolean;
	attachmentData?: ApiMessageAttachment;
	isRemoveAttachmentAction?: boolean;
	isTopic?: boolean;
};

const ModalDeleteMess = (props: ModalDeleteMessProps) => {
	const { mess, closeModal, mode, isRemoveAttachmentNoContent, attachmentData, isRemoveAttachmentAction = false, isTopic } = props;
	const { t } = useTranslation('message');
	const userId = useSelector(selectAllAccount)?.user?.id;
	const currentClanUser = useAppSelector((state) => selectMemberClanByUserId(state, userId as string));
	const dispatch = useDispatch();
	const current = useCurrentInbox() || undefined;
	const modalRef = useRef<HTMLDivElement>(null);
	const isEditing = useSelector(selectOpenEditMessageState);
	const currentTopicId = useSelector(selectCurrentTopicId);
	const initTopicMessageId = useSelector(selectInitTopicMessageId);
	const [isInitialRender, setIsInitialRender] = useState(isEditing);
	const hasAttachment = !!mess?.attachments?.length;
	const { deleteSendMessage } = useDeleteMessage({
		channelId: mess.channel_id,
		mode,
		hasAttachment,
		isTopic
	});
	const { handleCancelEdit } = useEditMessage(props.channelId ?? '', props.channelLable ?? '', mode, mess);
	const { editSendMessage } = useChatSending({ channelOrDirect: current, mode });
	const [isLoading, setIsLoading] = useState(false);

	const messagePreviewWithAttachmentRemove = {
		...mess,
		attachments: [attachmentData],
		content: { t: '' }
	};

	const handleDeleteMessage = useCallback(async () => {
		const isTopicRootMessage = mess.code === TypeMessage.Topic;
		const isInitTopicMessage = mess.id === initTopicMessageId;

		if (!isTopicRootMessage && !isInitTopicMessage) {
			await deleteSendMessage(mess.id);
			setIsLoading(false);
			return;
		}

		if (isTopicRootMessage || isInitTopicMessage) {
			await deleteSendMessage(mess.id);
			setIsLoading(false);
			dispatch(topicsActions.setCurrentTopicId(''));
			dispatch(topicsActions.setIsShowCreateTopic(false));
			dispatch(topicsActions.setOpenTopicMessageState(false));
			dispatch(topicsActions.setInitTopicMessageId(''));
		}
	}, [mess, deleteSendMessage, initTopicMessageId, dispatch]);

	const handleAction = useCallback(async () => {
		if (isRemoveAttachmentNoContent) {
			const remainingAttachments =
				attachmentData && mess?.attachments && mess?.attachments.filter((attachment) => attachment.url !== attachmentData.url);
			const topicIdForUpdate =
				(mess.topic_id && mess.topic_id !== '0' && mess.topic_id) ||
				(mess?.content?.tp && mess.content.tp !== '0' && mess.content.tp) ||
				(isTopic && currentTopicId && currentTopicId !== '0' && currentTopicId) ||
				'0';
			await editSendMessage(mess.content, mess.id, mess.mentions ?? [], remainingAttachments, true, topicIdForUpdate, !!isTopic);
		} else {
			setIsLoading(true);
			await handleDeleteMessage();
		}
		handleCancelEdit();
		closeModal();
	}, [
		isRemoveAttachmentNoContent,
		handleCancelEdit,
		closeModal,
		attachmentData,
		mess?.attachments,
		mess.topic_id,
		mess.content,
		mess.id,
		mess.mentions,
		isTopic,
		currentTopicId,
		editSendMessage,
		handleDeleteMessage
	]);

	const handleEnter = async (e: React.KeyboardEvent<HTMLDivElement>) => {
		if (e.key === 'Enter') {
			e.stopPropagation();
			if (isInitialRender) {
				setIsInitialRender(false);
			} else {
				await handleAction();
			}
		}
	};

	useEffect(() => {
		modalRef?.current?.focus();
	}, []);

	useEscapeKeyClose(modalRef, closeModal);

	const isMessageSystem =
		mess?.code === TypeMessage.Welcome ||
		mess?.code === TypeMessage.UpcomingEvent ||
		mess?.code === TypeMessage.CreateThread ||
		mess?.code === TypeMessage.CreatePin ||
		mess?.code === TypeMessage.AuditLog;

	return (
		<div
			className="outline-none fixed inset-0 z-50 bg-modal-overlay backdrop-blur-[2px] flex justify-center items-center px-4"
			ref={modalRef}
			onKeyUp={handleEnter}
			onClick={closeModal}
			tabIndex={0}
		>
			<div
				role="dialog"
				aria-modal="true"
				onClick={(e) => e.stopPropagation()}
				className="w-full max-w-[520px] rounded-2xl border border-theme-primary bg-theme-setting-primary text-theme-primary [box-shadow:var(--mz-shadow-card,0_20px_48px_rgba(0,0,0,0.42))] flex flex-col overflow-hidden"
			>
				<div className="w-full">
					<div className="px-6 pt-6 pb-4">
						<div className="flex items-start gap-4">
							<div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--mz-danger)_14%,transparent)] text-[var(--mz-danger)] border border-[color-mix(in_srgb,var(--mz-danger)_28%,transparent)]">
								<MezonIcon icon={MzIcons20.mzTrash} />
							</div>
							<div className="min-w-0 flex-1">
								<h3 className="text-lg font-semibold leading-snug text-theme-primary-active">
									{isRemoveAttachmentNoContent ? t('deleteMessageModal.removeAttachmentTitle') : t('deleteMessageModal.title')}
								</h3>
								<p className="mt-1 text-sm leading-relaxed text-theme-muted">
									{isRemoveAttachmentNoContent
										? t('deleteMessageModal.removeAttachmentDescription')
										: t('deleteMessageModal.deleteMessageDescription')}
								</p>
							</div>
						</div>
					</div>
					<div className="px-6 pb-5">
						<div className="w-full flex flex-wrap items-start p-3 rounded-xl border border-theme-primary bg-theme-setting-nav max-h-[45vh] overflow-y-auto overflow-x-hidden pointer-events-none break-words break-all thread-scroll whitespace-pre-wrap [&>.message-list-item]:w-full [&_p]:!whitespace-normal [&_span]:!whitespace-normal [&_a]:!whitespace-normal [&_div]:!whitespace-normal [&_p]:break-words [&_span]:break-words [&_a]:break-words [&_code]:break-all [&_.attachment-actions]:!hidden [&_button]:!hidden [&_img]:!object-contain [&_img]:max-w-full">
							<ColorRoleProvider>
								{isMessageSystem ? (
									<MessageWithSystem message={mess as IMessageWithUser} isTopic={!!isTopic} />
								) : (
									<MessageWithUser
										allowDisplayShortProfile={false}
										message={
											isRemoveAttachmentAction && messagePreviewWithAttachmentRemove
												? (messagePreviewWithAttachmentRemove as IMessageWithUser)
												: (mess as IMessageWithUser)
										}
										mode={mode}
										isMention={true}
										isShowFull={true}
										user={currentClanUser}
										isSearchMessage={false}
										isPreview={isRemoveAttachmentAction}
									/>
								)}
							</ColorRoleProvider>
						</div>
					</div>
					<div className="w-full px-6 py-3.5 flex justify-end gap-2.5 border-t border-color-primary bg-theme-setting-nav">
						<button
							type="button"
							onClick={closeModal}
							className="h-9 px-4 inline-flex items-center justify-center rounded-lg border border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active text-sm font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
							disabled={isLoading}
							data-e2e={generateE2eId('chat.message_action_modal.confirm_modal.button.cancel')}
						>
							{t('deleteMessageModal.cancel')}
						</button>
						<button
							type="button"
							onClick={handleAction}
							data-e2e={generateE2eId('chat.message_action_modal.confirm_modal.button.confirm')}
							className="h-9 px-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--mz-danger-solid,#da373c)] hover:bg-[var(--mz-danger-solid-hover,#a1282c)] text-[var(--mz-on-danger-solid,#ffffff)] text-sm font-semibold transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
							disabled={isLoading}
						>
							{isRemoveAttachmentNoContent ? t('deleteMessageModal.remove') : t('deleteMessageModal.delete')}
							{isLoading && <SpinningIcon icon={MzIcons20.mzSpinner} />}
						</button>
					</div>
				</div>
			</div>
		</div>
	);
};

export default ModalDeleteMess;
