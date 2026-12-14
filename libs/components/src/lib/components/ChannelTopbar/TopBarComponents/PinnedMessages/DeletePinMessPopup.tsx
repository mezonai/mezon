import { usePinnedSenderDisplay } from '@mezon/core';
import type { PinMessageEntity } from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import type { IMessageWithUser } from '@mezon/utils';
import { NX_CHAT_APP_ANNONYMOUS_USER_ID, TOPBARS_MAX_WIDTH, generateE2eId, getShareContactInfo } from '@mezon/utils';
import type { ApiMessageAttachment } from 'mezon-js';
import { ChannelStreamMode, safeJSONParse } from 'mezon-js';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import BaseProfile from '../../../MemberProfile/BaseProfile';
import MessageAttachment from '../../../MessageWithUser/MessageAttachment';
import { MessageLine } from '../../../MessageWithUser/MessageLine';
import { ProNameBadge } from '../../../ProfileBadges';
import ShareContactCard from '../../../ShareContact/ShareContactCard';
type ModalDeletePinMessProps = {
	pinMessage: PinMessageEntity;
	contentString: string | undefined;
	closeModal: () => void;
	handlePinMessage: () => void;
	attachments: ApiMessageAttachment[];
	modalref?: React.MutableRefObject<HTMLDivElement | null>;
	mode?: number;
};
export const ModalDeletePinMess = (props: ModalDeletePinMessProps) => {
	const { pinMessage, contentString, closeModal, handlePinMessage, attachments, modalref, mode } = props;
	const { t } = useTranslation('channelTopbar');
	const senderId = String(pinMessage.sender_id || '');
	const checkAnonymous = pinMessage?.sender_id === NX_CHAT_APP_ANNONYMOUS_USER_ID;
	const { displayName: nameToShow, displayAvatar: avatarToShow } = usePinnedSenderDisplay({
		senderId,
		channelId: String(pinMessage.channel_id || ''),
		mode,
		pinAvatar: pinMessage.avatar,
		pinUsername: pinMessage.username,
		isAnonymous: checkAnonymous
	});

	const messageContentObject = useMemo(() => {
		return safeJSONParse(pinMessage.content || '{}') || {};
	}, [pinMessage.content]);

	const { isShareContact, shareContactEmbed } = useMemo(() => {
		return getShareContactInfo(messageContentObject?.embed);
	}, [messageContentObject]);

	return (
		<div
			ref={modalref}
			onClick={closeModal}
			className="outline-none fixed inset-0 z-50 bg-modal-overlay backdrop-blur-[2px] flex justify-center items-center px-4"
		>
			<div
				role="dialog"
				aria-modal="true"
				onClick={(e) => e.stopPropagation()}
				className="mz-glass-modal w-full max-w-[440px] rounded-2xl border border-theme-primary bg-theme-setting-primary text-theme-primary [box-shadow:var(--mz-shadow-card,0_20px_48px_rgba(0,0,0,0.42))] flex flex-col overflow-hidden"
			>
				<div className="px-6 pt-6 pb-4">
					<div className="flex items-start gap-4">
						<div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--mz-danger)_14%,transparent)] text-[var(--mz-danger)] border border-[color-mix(in_srgb,var(--mz-danger)_28%,transparent)]">
							<MezonIcon icon={MzIcons20.mzPinOff} />
						</div>
						<div className="min-w-0 flex-1">
							<h3 className="text-lg font-semibold leading-snug text-theme-primary-active">{t('pinnedMessages.unpinMessage')}</h3>
							<p className="mt-1 text-sm leading-relaxed text-theme-muted">{t('pinnedMessages.unpinConfirmation')}</p>
						</div>
					</div>
				</div>
				<div className="px-6 pb-5 max-h-[50vh] overflow-y-auto hide-scrollbar w-full">
					<div className="flex items-start gap-2.5 p-3 rounded-xl border border-theme-primary bg-theme-setting-nav">
						<div className="flex-shrink-0">
							<BaseProfile
								avatar={avatarToShow}
								name={nameToShow}
								hideIcon={true}
								hideName={true}
								isAnonymous={checkAnonymous}
								userId={senderId}
							/>
						</div>
						<div className="flex text-sm flex-col gap-1 text-left flex-1 min-w-0">
							<div className="font-medium flex items-center">
								{nameToShow}
								<ProNameBadge userId={senderId} anonymous={checkAnonymous} className="ml-1" />
							</div>
							{isShareContact && shareContactEmbed ? (
								<ShareContactCard embed={shareContactEmbed} />
							) : (
								<div className="pointer-events-none [&_.attachment-actions]:!hidden [&_button]:!hidden">
									{contentString && (
										<MessageLine
											isEditted={false}
											isJumMessageEnabled={false}
											isTokenClickAble={false}
											content={messageContentObject}
											isAnonymous={checkAnonymous}
											isInPinMsg={true}
											messageId={pinMessage.message_id}
											isSearchMessage={true}
										/>
									)}

									{attachments && (
										<MessageAttachment
											mode={ChannelStreamMode.STREAM_MODE_CHANNEL}
											message={{ ...pinMessage, attachments } as IMessageWithUser}
											defaultMaxWidth={TOPBARS_MAX_WIDTH}
										/>
									)}
								</div>
							)}
						</div>
					</div>
				</div>
				<div className="w-full border-t border-color-primary bg-theme-setting-nav px-6 py-3.5 flex justify-end gap-2.5">
					<button
						type="button"
						onClick={closeModal}
						data-e2e={generateE2eId('modal.unpin_message.button.cancel')}
						className="h-9 px-4 inline-flex items-center justify-center rounded-lg border border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active text-sm font-medium transition-colors cursor-pointer"
					>
						{t('pinnedMessages.cancel')}
					</button>
					<button
						type="button"
						onClick={() => {
							handlePinMessage();
							closeModal();
						}}
						data-e2e={generateE2eId('modal.unpin_message.button.unpin')}
						className="mz-btn-danger-glass h-9 px-4 inline-flex items-center justify-center rounded-lg bg-[var(--mz-danger-solid,#da373c)] hover:bg-[var(--mz-danger-solid-hover,#a1282c)] text-[var(--mz-on-danger-solid,#ffffff)] text-sm font-semibold transition-all cursor-pointer"
					>
						{t('pinnedMessages.unpinIt')}
					</button>
				</div>
			</div>
		</div>
	);
};
