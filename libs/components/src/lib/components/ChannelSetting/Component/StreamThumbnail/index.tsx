'use client';
import {
	channelsActions,
	selectChannelById,
	selectCurrentChannelCategoryId,
	selectCurrentChannelClanId,
	selectCurrentChannelLabel,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { handleUploadPublicFile, useMezon } from '@mezon/transport';
import { Button, MezonIcon, MzIcons16, MzIcons20, MzIcons24, MzIcons48 } from '@mezon/ui';
import { createImgproxyUrl, fileTypeImage, type IChannel } from '@mezon/utils';
import type { ChangeEvent } from 'react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ELimitSize } from '../../../ModalValidateFile';
import { ModalErrorTypeUpload, ModalOverData } from '../../../ModalValidateFile/ModalOverData';
import { StreamKey } from './StreamKey';
const MAX_FILE_SIZE_10MB = 10 * 1024 * 1024;

export type StreamThumbnailChannelProps = {
	channel: IChannel;
};

const StreamThumbnailChannel = (props: StreamThumbnailChannelProps) => {
	const { channel } = props;
	const { t } = useTranslation(['streamThumbnail', 'channelSetting']);
	const dispatch = useAppDispatch();

	const channelId = (channel?.channel_id ?? channel?.id ?? '') as string;
	const currentChannel = useAppSelector((state) => selectChannelById(state, channelId));

	const clanIdState = useAppSelector(selectCurrentChannelClanId);
	const channelLabelState = useAppSelector(selectCurrentChannelLabel);
	const categoryIdState = useAppSelector(selectCurrentChannelCategoryId);

	const clanId = currentChannel?.clan_id ?? channel?.clan_id ?? clanIdState;
	const channelLabel = currentChannel?.channel_label ?? channel?.channel_label ?? channelLabelState;
	const categoryId = currentChannel?.category_id ?? channel?.category_id ?? categoryIdState;
	const thumbnail = currentChannel?.channel_avatar && currentChannel.channel_avatar !== '0' ? currentChannel.channel_avatar : null;

	const { sessionRef, clientRef } = useMezon();

	const [isUploading, setIsUploading] = useState(false);
	const fileInputRef = useRef<HTMLInputElement>(null);

	const [showUploadModal, setShowUploadModal] = useState(false);
	const [showRemoveModal, setShowRemoveModal] = useState(false);
	const [previewImage, setPreviewImage] = useState<string | null>(null);
	const [pendingFile, setPendingFile] = useState<File | null>(null);
	const [openModalOverSize, setOpenModalOverSize] = useState(false);
	const [openModalType, setOpenModalType] = useState(false);

	const handleChooseFile = (e: ChangeEvent<HTMLInputElement>) => {
		if (e.target.files && e.target.files[0]) {
			const file = e.target.files[0];

			if (!fileTypeImage.includes(file.type)) {
				setOpenModalType(true);
				return;
			}

			if (file.size > MAX_FILE_SIZE_10MB) {
				setOpenModalOverSize(true);
				return;
			}

			const reader = new FileReader();
			reader.onloadend = () => {
				setPreviewImage(reader.result as string);
				setPendingFile(file);
				setShowUploadModal(true);
			};
			reader.readAsDataURL(file);
		}
	};

	const handleCloseTypeModal = () => {
		setOpenModalType(false);
		if (fileInputRef.current) {
			fileInputRef.current.value = '';
		}
	};

	const handleCloseOverSizeModal = () => {
		setOpenModalOverSize(false);
		if (fileInputRef.current) {
			fileInputRef.current.value = '';
		}
	};

	const handleConfirmUpload = () => {
		if (pendingFile) {
			handleUpload(pendingFile);
			setShowUploadModal(false);
			setPreviewImage(null);
			setPendingFile(null);
		}
	};

	const handleCancelUpload = () => {
		setShowUploadModal(false);
		setPreviewImage(null);
		setPendingFile(null);
		if (fileInputRef.current) {
			fileInputRef.current.value = '';
		}
	};

	const handleUpload = async (file: File) => {
		if (!channelId || !clanId) {
			alert('Channel not found');
			return;
		}

		const client = clientRef.current;
		const session = sessionRef.current;

		if (!client || !session) {
			alert(t('errors.clientNotReady'));
			return;
		}

		setIsUploading(true);
		try {
			const ext = file.name.split('.').pop() || 'jpg';
			const unique = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
			const path = `channel-thumbnail/${channelId}/${unique}.${ext}`;

			const attachment = await handleUploadPublicFile(client, session, path, file);

			if (!attachment || !attachment.url) {
				throw new Error(t('errors.uploadFailed'));
			}

			await dispatch(
				channelsActions.updateChannel({
					channel_id: channelId,
					channel_label: channelLabel,
					category_id: categoryId,
					app_id: '0',
					channel_avatar: attachment.url
				})
			);

			setIsUploading(false);
		} catch (error) {
			console.error('Failed to upload thumbnail:', error);
			alert(t('errors.uploadFailed'));
			setIsUploading(false);
		}
	};

	const handleRemoveThumbnail = async () => {
		setShowRemoveModal(true);
	};

	const handleConfirmRemove = async () => {
		if (!channelId) return;

		setIsUploading(true);
		setShowRemoveModal(false);
		try {
			await dispatch(
				channelsActions.updateChannel({
					channel_id: channelId,
					channel_label: channelLabel,
					category_id: categoryId,
					app_id: '0',
					channel_avatar: {
						value: ''
					} as unknown as string
				})
			);

			setIsUploading(false);
		} catch (error) {
			console.error('Failed to remove thumbnail:', error);
			alert(t('errors.removeFailed'));
			setIsUploading(false);
		}
	};

	const handleCancelRemove = () => {
		setShowRemoveModal(false);
	};

	return (
		<div className="overflow-y-auto flex flex-col flex-1 shrink bg-theme-setting-primary w-1/2 lg:pt-[94px] sbm:pb-7 pr-[10px] sbm:pr-[10px] pl-[10px] sbm:pl-[40px] overflow-x-hidden min-w-full sbm:min-w-[700px] 2xl:min-w-[900px] max-w-[740px] hide-scrollbar">
			<h2 className="font-semibold text-xl text-theme-primary-active">{t('channelSetting:tabs.streaming')}</h2>
			<div className="w-full mx-auto px-6 py-12">
				<div className="max-w-[650px] flex flex-col gap-6">
					<section className="rounded-lg bg-theme-setting-nav p-6 flex flex-col gap-4">
						<h2 className="text-lg font-bold text-theme-primary-active tracking-wide">{t('title')}</h2>
						<div className="lg:col-span-2 space-y-6">
							{thumbnail ? (
								<div className="space-y-3">
									<div className="relative group rounded-2xl overflow-hidden border-theme-primary shadow-2xl bg-theme-setting-primary">
										<div className="relative w-full pb-[56.25%]">
											<img
												src={createImgproxyUrl(thumbnail || '/placeholder.svg', { width: 0, height: 0, resizeType: 'force' })}
												alt="Stream Thumbnail"
												className="absolute top-0 left-0 w-full h-full object-cover"
											/>
											<div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-end justify-center gap-3 p-6">
												<Button
													className="px-6 py-2.5 btn-primary btn-primary-hover rounded-lg font-medium text-sm flex items-center gap-2 transition-all hover:scale-105 shadow-lg"
													onClick={() => fileInputRef.current?.click()}
													disabled={isUploading}
												>
													<MezonIcon icon={MzIcons16.mzEdit} />
													{t('buttons.change')}
												</Button>
												<Button
													className="px-6 py-2.5 bg-[var(--mz-danger)] text-[var(--mz-on-danger)] hover:opacity-90 rounded-lg font-medium text-sm flex items-center gap-2 transition-all hover:scale-105 shadow-lg"
													onClick={handleRemoveThumbnail}
													disabled={isUploading}
												>
													<MezonIcon icon={MzIcons16.mzTrash} />
													{t('buttons.remove')}
												</Button>
											</div>
										</div>
									</div>
								</div>
							) : (
								<div className="space-y-3">
									<div
										className="relative overflow-hidden rounded-2xl border-2 border-dashed border-color-primary hover:border-[var(--mz-accent)] bg-theme-setting-primary hover:bg-[var(--bg-item-hover)] transition-all duration-300 cursor-pointer group mz-hover"
										onClick={() => fileInputRef.current?.click()}
									>
										<div className="h-80 flex flex-col items-center justify-center gap-4 p-8">
											<div className="p-4 bg-[var(--mz-active)] rounded-full transition-colors">
												<MezonIcon icon={MzIcons48.mzCamera} className="text-[var(--mz-accent-ink,var(--mz-accent))]" />
											</div>
											<div className="text-center space-y-2">
												<h3 className="text-lg font-semibold text-theme-primary-active">{t('upload.title')}</h3>
												<p className="text-sm text-theme-primary-active">{t('upload.description')}</p>
											</div>
											<Button
												className="px-6 py-2.5 btn-primary btn-primary-hover rounded-lg font-medium text-sm flex items-center gap-2 mt-2 transition-all hover:scale-105"
												disabled={isUploading}
											>
												<MezonIcon icon={MzIcons16.mzCamera} />
												{isUploading ? t('buttons.uploading') : t('buttons.selectFile')}
											</Button>
										</div>
									</div>
								</div>
							)}

							<input
								className="hidden"
								type="file"
								accept=".jpg,.jpeg,.png,.gif,.webp"
								onChange={handleChooseFile}
								ref={fileInputRef}
							/>
						</div>

						<div className="space-y-6">
							<div className="space-y-3">
								<h3 className="text-sm font-semibold text-theme-primary-active">{t('requirementsTitle')}</h3>
								<div className="space-y-3">
									<div className="p-4 rounded-xl bg-theme-setting-primary border-theme-primary">
										<div className="flex gap-3">
											<div className="w-10 h-10 rounded-lg bg-item-theme flex items-center justify-center flex-shrink-0 text-theme-primary">
												<MezonIcon icon={MzIcons20.mzFileImage} className="text-[var(--mz-icon)]" />
											</div>
											<div className="min-w-0">
												<p className="text-xs font-semibold text-theme-primary-active uppercase tracking-wide">
													{t('requirements.format.title')}
												</p>
												<p className="text-sm text-theme-primary-active mt-1">{t('requirements.format.value')}</p>
											</div>
										</div>
									</div>

									<div className="p-4 rounded-xl bg-theme-setting-primary border-theme-primary">
										<div className="flex gap-3">
											<div className="w-10 h-10 rounded-lg bg-item-theme flex items-center justify-center flex-shrink-0 text-theme-primary">
												<MezonIcon icon={MzIcons20.mzImageAdd} className="text-[var(--mz-icon)]" />
											</div>
											<div className="min-w-0">
												<p className="text-xs font-semibold text-theme-primary-active uppercase tracking-wide">
													{t('requirements.resolution.title')}
												</p>
												<p className="text-sm text-theme-primary-active mt-1">{t('requirements.resolution.value')}</p>
											</div>
										</div>
									</div>

									<div className="p-4 rounded-xl bg-theme-setting-primary border-theme-primary">
										<div className="flex gap-3">
											<div className="w-10 h-10 rounded-lg bg-item-theme flex items-center justify-center flex-shrink-0 text-theme-primary">
												<MezonIcon icon={MzIcons20.mzFile} className="text-[var(--mz-icon)]" />
											</div>
											<div className="min-w-0">
												<p className="text-xs font-semibold text-theme-primary-active uppercase tracking-wide">
													{t('requirements.sizeLimit.title')}
												</p>
												<p className="text-sm text-theme-primary-active mt-1">{t('requirements.sizeLimit.value')}</p>
											</div>
										</div>
									</div>
								</div>
							</div>
						</div>
					</section>
					<StreamKey channelId={channelId} />
				</div>
			</div>
			{showUploadModal && (
				<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
					<div className=" rounded-2xl bg-theme-setting-primary border-theme-primary shadow-2xl max-w-2xl w-full mx-4 overflow-hidden">
						<div className="bg-theme-setting-nav">
							<div className="flex items-center gap-3 p-2 ">
								<div className="w-10 h-10 rounded-lg bg-[var(--mz-active)] flex items-center justify-center">
									<MezonIcon icon={MzIcons24.mzCamera} className="text-[var(--mz-accent-ink,var(--mz-accent))]" />
								</div>
								<div>
									<h2 className="text-xl font-bold text-theme-primary-active">{t('confirmModal.uploadTitle')}</h2>
									<p className="text-sm text-theme-primary-active">{t('confirmModal.uploadDescription')}</p>
								</div>
							</div>
						</div>
						<div className="p-6">
							{previewImage && (
								<div className="rounded-xl overflow-hidden border-theme-primary mb-4 bg-theme-setting-nav">
									<div className="relative w-full pb-[56.25%]">
										<img src={previewImage} alt="Preview" className="absolute top-0 left-0 w-full h-full object-cover" />
									</div>
								</div>
							)}
							<p className="text-sm text-theme-primary-active mb-4">{t('confirmModal.uploadMessage')}</p>
						</div>
						<div className="p-6 bg-theme-setting-nav border-t-theme-primary flex justify-end gap-3">
							<Button
								className="px-6 py-2.5 border-theme-primary bg-theme-input text-theme-primary-active bg-secondary-button-hover rounded-lg font-medium text-sm transition-all"
								onClick={handleCancelUpload}
								disabled={isUploading}
							>
								{t('buttons.cancel')}
							</Button>
							<Button
								className="px-6 py-2.5 btn-primary btn-primary-hover rounded-lg font-medium text-sm flex items-center gap-2 transition-all"
								onClick={handleConfirmUpload}
								disabled={isUploading}
							>
								{isUploading ? t('buttons.uploading') : t('buttons.confirmUpload')}
							</Button>
						</div>
					</div>
				</div>
			)}

			{showRemoveModal && (
				<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
					<div className="bg-theme-setting-primary rounded-2xl border-theme-primary shadow-2xl max-w-md w-full mx-4 overflow-hidden">
						<div className="bg-theme-setting-nav">
							<div className="flex items-center gap-3 p-2">
								<div>
									<h2 className="text-xl font-bold text-theme-primary-active">{t('confirmModal.removeTitle')}</h2>
									<p className="text-sm text-theme-primary-active">{t('confirmModal.removeQuestion')}</p>
								</div>
							</div>
						</div>
						<div className="p-6">
							<p className="text-sm text-theme-primary-active mb-4">{t('confirmModal.removeMessage')}</p>
							<div className="p-3 rounded-lg bg-item-theme border-theme-primary ">
								<p className="text-xs text-theme-primary-active">{t('confirmModal.removeWarning')}</p>
							</div>
						</div>
						<div className="p-6 bg-theme-setting-nav border-t-theme-primary flex justify-end gap-3">
							<Button
								className="px-6 py-2.5 border-theme-primary bg-theme-input text-theme-primary-active bg-secondary-button-hover rounded-lg font-medium text-sm transition-all"
								onClick={handleCancelRemove}
								disabled={isUploading}
							>
								{t('buttons.cancel')}
							</Button>
							<Button
								className="px-6 py-2.5 bg-[var(--mz-danger)] text-[var(--mz-on-danger)] hover:opacity-90 rounded-lg font-medium text-sm flex items-center gap-2 transition-all"
								onClick={handleConfirmRemove}
								disabled={isUploading}
							>
								<MezonIcon icon={MzIcons16.mzTrash} />
								{isUploading ? t('buttons.removing') : t('buttons.removeThumbnail')}
							</Button>
						</div>
					</div>
				</div>
			)}

			<ModalErrorTypeUpload open={openModalType} onClose={handleCloseTypeModal} />

			<ModalOverData open={openModalOverSize} onClose={handleCloseOverSizeModal} size={ELimitSize.MB_10} />
		</div>
	);
};

export default StreamThumbnailChannel;
