import { useEscapeKeyClose } from '@mezon/core';
import {
	createSticker,
	emojiSuggestionActions,
	planLimitActions,
	selectCurrentClanId,
	selectCurrentClanProPlan,
	selectEmojiByClanId,
	selectStickersByClanIdSelector,
	settingClanStickerActions,
	updateSticker,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { handleUploadEmoticon, useMezon } from '@mezon/transport';

import { Button, ButtonLoading, Checkbox, InputField, MezonIcon, MzIcons20, MzIcons48 } from '@mezon/ui';
import {
	LIMIT_SIZE_UPLOAD_IMG,
	US_CDN_DOMAINS,
	createImgproxyUrl,
	fileNameToItemName,
	fileTypeImage,
	generateE2eId,
	getClanUploadLimits,
	getIdSaleItemFromSource,
	getSrcEmoji,
	getSrcSticker,
	isPlanLimitError,
	resizeFileImage,
	sanitizeUrlSecure,
	uniqueEmojiName
} from '@mezon/utils';
import { Snowflake } from '@theinternetfolks/snowflake';
import type { ApiClanStickerAddRequest, ClanEmoji, ClanSticker, MezonUpdateClanEmojiByIdBody } from 'mezon-js';
import type { ChangeEvent, KeyboardEvent } from 'react';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import { ELimitSize } from '../../ModalValidateFile';
import { ModalErrorTypeUpload, ModalOverData } from '../../ModalValidateFile/ModalOverData';

export enum EGraphicType {
	EMOJI = 'emoji',
	STICKER = 'sticker'
}

type ModalEditStickerProps = {
	handleCloseModal: () => void;
	graphic: ClanSticker | ClanEmoji | null;
	type?: EGraphicType;
};

type EditingGraphic = Pick<ClanSticker, 'source' | 'shortname'> & {
	fileName: string | null;
};

const STICKER_DIMENSION = {
	MAX_HEIGHT: 320,
	MAX_WIDTH: 320
};

const EMOJI_DIMENSION = {
	MAX_HEIGHT: 128,
	MAX_WIDTH: 128
};

const ModalSticker = ({ graphic, handleCloseModal, type }: ModalEditStickerProps) => {
	const isSticker = type === EGraphicType.STICKER;
	const tSticker = useTranslation('clanStickerSetting', { keyPrefix: 'modal' }).t;
	const tEmoji = useTranslation('clanEmojiSetting', { keyPrefix: 'modal' }).t;
	const tStickerNs = useTranslation('clanStickerSetting').t;
	const tEmojiNs = useTranslation('clanEmojiSetting').t;
	const t = isSticker ? tSticker : tEmoji;
	const rawSource = isSticker ? (graphic as ClanSticker)?.source : (graphic as ClanEmoji)?.src;
	const graphicSource = !rawSource && graphic?.id ? (isSticker ? getSrcSticker(graphic.id) : getSrcEmoji(graphic.id)) : rawSource;
	const originalShortName = graphic ? (isSticker ? (graphic.shortname ?? '') : (graphic.shortname?.slice(1, -1) ?? '')) : '';
	const [editingGraphic, setEditingGraphic] = useState<EditingGraphic>({
		fileName: graphicSource?.split('/').pop() ?? null,
		shortname: originalShortName,
		source: graphicSource ?? ''
	});
	const [openModal, setOpenModal] = useState(false);
	const [openModalType, setOpenModalType] = useState(false);
	const [validFile, setValidFile] = useState<File | null>(null);
	const currentClanId = useSelector(selectCurrentClanId) || '';
	const isClanPro = useSelector(selectCurrentClanProPlan);
	const clanItems = useAppSelector((state) =>
		isSticker ? selectStickersByClanIdSelector(state, currentClanId) : selectEmojiByClanId(state, currentClanId)
	);
	const dispatch = useAppDispatch();
	const { sessionRef, clientRef } = useMezon();
	const fileRef = useRef<HTMLInputElement>(null);
	const lastAutoNameRef = useRef<string | null>(null);
	const dimension = {
		maxHeight: isSticker ? STICKER_DIMENSION.MAX_HEIGHT : EMOJI_DIMENSION.MAX_HEIGHT,
		maxWidth: isSticker ? STICKER_DIMENSION.MAX_WIDTH : EMOJI_DIMENSION.MAX_WIDTH
	};
	const limitSizeDisplay = isSticker ? ELimitSize.KB_512 : ELimitSize.KB_256;
	const limitSize = isSticker ? LIMIT_SIZE_UPLOAD_IMG / 2 : LIMIT_SIZE_UPLOAD_IMG / 4;

	const isValidPreview = (url: string): boolean => {
		try {
			const parsedUrl = new URL(url);
			return parsedUrl.protocol === 'blob:' || parsedUrl.protocol === 'data:';
		} catch {
			return false;
		}
	};

	const handleChooseFile = (e: ChangeEvent<HTMLInputElement>) => {
		if (e.target.files) {
			const selectedFile = e.target.files[0];
			if (!selectedFile) return;

			if (!fileTypeImage.includes(selectedFile.type)) {
				setOpenModalType(true);
				if (fileRef.current) {
					fileRef.current.value = '';
				}
				return;
			}

			if (selectedFile.size > limitSize) {
				setOpenModal(true);
				if (fileRef.current) {
					fileRef.current.value = '';
				}
				return;
				return;
			}

			const srcPreview = URL.createObjectURL(selectedFile);
			if (isValidPreview(srcPreview)) {
				setValidFile(selectedFile);
				const shouldFill =
					!graphic?.id &&
					(!editingGraphic.shortname || (lastAutoNameRef.current !== null && editingGraphic.shortname === lastAutoNameRef.current));
				if (shouldFill) {
					const suggestedName = fileNameToItemName(selectedFile.name, /[^a-zA-Z0-9_-]/g, 62);
					const autoName = isSticker
						? suggestedName
						: uniqueEmojiName(
								suggestedName,
								(clanItems ?? []).map((item) => item?.shortname)
							);
					lastAutoNameRef.current = autoName || null;
					setEditingGraphic({
						...editingGraphic,
						source: srcPreview,
						fileName: selectedFile.name,
						shortname: autoName
					});
				} else {
					setEditingGraphic({
						...editingGraphic,
						source: srcPreview,
						fileName: selectedFile.name
					});
				}
			} else {
				console.error('Invalid preview URL.');
				if (fileRef.current) {
					fileRef.current.value = '';
				}
			}
		} else {
			console.error('No files selected.');
		}
	};

	const handleChangeShortName = (e: ChangeEvent<HTMLInputElement>) => {
		const newValue = e.target.value.replace(/[^a-zA-Z0-9_-]/g, '');
		if (newValue.length <= 64) {
			lastAutoNameRef.current = null;
			setEditingGraphic((prev) => ({
				...prev,
				shortname: newValue
			}));
		}
	};

	const onSaveChange = async () => {
		if (graphic && graphic.id && originalShortName !== editingGraphic.shortname) {
			const updateData: MezonUpdateClanEmojiByIdBody = {
				source: (isSticker ? graphicSource : rawSource) || '0',
				shortname: isSticker ? editingGraphic.shortname || '' : `:${editingGraphic.shortname}:`,
				clan_id: currentClanId || '',
				id: graphic.id
			};

			const requestData = {
				...updateData,
				media_type: 0
			};

			isSticker
				? await dispatch(updateSticker({ stickerId: graphic.id, request: requestData }))
				: await dispatch(emojiSuggestionActions.updateEmojiSetting({ request: updateData, emojiId: graphic.id }));
			handleCloseModal();
			return;
		}
		await handleCreateSticker();
	};

	const handleCreateSticker = async () => {
		const checkAvailableCreate = editingGraphic.fileName && editingGraphic.shortname && editingGraphic.source;
		if (!validFile || !checkAvailableCreate) {
			handleCloseModal();
			return;
		}
		const session = sessionRef.current;
		const client = clientRef.current;
		if (!client || !session) {
			throw new Error('Client or file is not initialized');
		}

		const file = validFile;
		const allowedTypes = ['image/jpeg', 'image/png', 'image/gif'];
		if (!allowedTypes.includes(file.type)) {
			setOpenModalType(true);
			return;
		}

		const isForSale = isForSaleRef.current?.checked;
		if (!isForSale) {
			const limits = getClanUploadLimits(isClanPro, false);
			const usedCount = (clanItems ?? []).filter((item) => item?.is_for_sale !== true).length;
			const maxCount = isSticker ? limits.stickers : limits.emojis;
			if (usedCount >= maxCount) {
				dispatch(planLimitActions.show(isSticker ? 'sticker' : 'emoji'));
				return;
			}
		}

		const category = isSticker ? 'Among Us' : 'Custom';
		const id = Snowflake.generate();
		const path = `${(isSticker ? 'stickers/' : 'emojis/') + id}.webp`;
		let resizeFile = file;
		if (!file.name.endsWith('.gif')) {
			resizeFile = (await resizeFileImage(file, dimension.maxWidth, dimension.maxHeight, 'file')) as File;
		}
		const realImage = await handleUploadEmoticon(client, session, path, resizeFile as File);
		const finalId = getIdSaleItemFromSource(realImage?.url || '');
		const request: ApiClanStickerAddRequest = {
			id: finalId,
			category,
			clan_id: currentClanId,
			source: realImage.url,
			shortname: isSticker ? editingGraphic.shortname : `:${editingGraphic.shortname}:`,
			is_for_sale: isForSale
		};
		if (isForSale) {
			const idPreview = Snowflake.generate();
			const fileBlur = await createBlurredWatermarkedImageFile(resizeFile, 'SOLD', 2);
			const pathPreview = `${(isSticker ? 'stickers/' : 'emojis/') + idPreview}.webp`;
			await handleUploadEmoticon(client, session, pathPreview, fileBlur as File);
		}

		const requestData = {
			...request,
			media_type: 0
		};

		if (isSticker) {
			const result = await dispatch(createSticker({ request: requestData, clanId: currentClanId }));
			if (createSticker.rejected.match(result) && isPlanLimitError(result.payload)) {
				return;
			}
			await dispatch(settingClanStickerActions.fetchStickerByUserId({ noCache: true, clanId: currentClanId }));
		} else {
			const result = await dispatch(emojiSuggestionActions.createEmojiSetting({ request, clanId: currentClanId }));
			if (emojiSuggestionActions.createEmojiSetting.rejected.match(result) && isPlanLimitError(result.payload)) {
				return;
			}
			await dispatch(emojiSuggestionActions.fetchEmoji({ noCache: true, clanId: currentClanId }));
		}

		handleCloseModal();
	};

	const handleCloseTypeModal = () => {
		setOpenModalType(false);
	};

	const handleCloseOverModal = () => {
		setOpenModal(false);
	};

	const handleOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
		if (event.key === 'Enter' && !validateSaveChange) {
			event.preventDefault();
			void onSaveChange();
		}
	};

	const validateSaveChange = useMemo(() => {
		const isValidLength = (editingGraphic?.shortname?.length ?? 0) >= 3 && (editingGraphic?.shortname?.length ?? 0) <= 64;
		return !(editingGraphic.fileName && editingGraphic.shortname && editingGraphic.shortname !== originalShortName && isValidLength);
	}, [editingGraphic.fileName, editingGraphic.shortname, originalShortName]);

	const modalRef = useRef<HTMLDivElement>(null);
	useEscapeKeyClose(modalRef, handleCloseModal);

	const isForSaleRef = useRef<HTMLInputElement | null>(null);

	function createBlurredWatermarkedImageFile(originalFile: File, watermarkText = 'SOLD', blurAmount = 2) {
		return new Promise((resolve, reject) => {
			const img = new Image();
			img.src = URL.createObjectURL(originalFile);

			img.onload = () => {
				const canvas = document.createElement('canvas');
				const ctx = canvas.getContext('2d');
				if (!ctx) {
					reject(new Error('Cannot create canvas context.'));
					return;
				}
				canvas.width = img.width;
				canvas.height = img.height;
				ctx.filter = `blur(${blurAmount}px)`;
				ctx.drawImage(img, 0, 0);

				ctx.filter = 'none';
				const fontSize = Math.floor(canvas.width / 2);
				ctx.font = `bold ${fontSize}px sans-serif`;
				ctx.fillStyle = 'rgba(128, 128, 128, 0.35)';
				ctx.textAlign = 'center';
				ctx.textBaseline = 'middle';

				ctx.save();
				ctx.translate(canvas.width / 2, canvas.height / 2);
				ctx.rotate((45 * Math.PI) / 180);

				ctx.fillText(watermarkText, 0, 0);

				ctx.restore();

				canvas.toBlob((blob) => {
					if (blob) {
						const newFile = new File([blob], 'blurred-watermarked.png', { type: 'image/png' });
						resolve(newFile);
					} else {
						reject(new Error('Cannot convert canvas to file'));
					}
				}, 'image/png');
			};

			img.onerror = () => reject(new Error('Cannot load image'));
		});
	}

	return (
		<>
			<div
				ref={modalRef}
				tabIndex={-1}
				className={
					'relative w-[90%] md:w-full flex flex-col max-w-[684px] md:flex-1 bg-theme-setting-primary rounded-lg overflow-hidden mx-auto'
				}
			>
				<div className="flex-1 flex items-center justify-end border-b-theme-primary rounded-t p-4">
					<button
						type="button"
						className="p-2 rounded-md border border-transparent text-theme-primary text-theme-primary-hover hover:border-theme-primary bg-item-theme-hover transition-colors"
						onClick={handleCloseModal}
					>
						<MezonIcon icon={MzIcons20.mzClose} className="text-[var(--mz-icon)]" />
					</button>
				</div>
				<div className={`w-full flex-1 flex flex-col  overflow-y-auto gap-4 relative px-5 py-4 bg-transparent hide-scrollbar`}>
					<div className={`flex flex-col gap-2 items-center select-none `}>
						<p className="text-2xl font-semibold text-theme-primary-active">{t('uploadAFile')}</p>
						<p className="text-base">{t('fileShouldBeAPNGPNGOrGIF256KBMax')}</p>
					</div>
					<div className={'flex flex-col select-none '}>
						<p className="text-xs font-bold h-6 uppercase text-theme-primary-active">{t('preview')}</p>
						<div className={'flex items-center justify-center rounded-lg border-theme-primary overflow-hidden'}>
							<div className={'relative h-56 w-[50%] flex items-center justify-center bg-item-theme '}>
								{editingGraphic.source ? (
									<PreviewStickerBox preview={editingGraphic.source} />
								) : (
									<MezonIcon icon={MzIcons48.mzCamera} className="w-16 h-16 " />
								)}
							</div>
							<div className={'h-56 w-[50%] flex items-center justify-center '}>
								{editingGraphic.source ? (
									<PreviewStickerBox preview={editingGraphic.source} />
								) : (
									<MezonIcon icon={MzIcons48.mzCamera} className="w-16 h-16" />
								)}
							</div>
						</div>
					</div>
					<div className={'flex flex-row gap-4 '}>
						<div className={'w-1/2 flex flex-col gap-2'}>
							<p className={`text-xs font-bold uppercase select-none text-theme-primary-active`}>
								{t('file')}{' '}
								<span title={t('required')} className="text-red-500 cursor-pointer">
									*
								</span>{' '}
								{graphic && ` (${t('thisCannotBeEdited')})`}
							</p>
							<div
								className={` border-theme-primary flex flex-row rounded-lg justify-between items-center py-[6px] px-3  ${editingGraphic.fileName && 'cursor-not-allowed'}`}
							>
								<p className="select-none flex-1 truncate">{editingGraphic.fileName ?? t('chooseAFile')}</p>
								{!graphic && (
									<button className="btn-primary btn-primary-hover rounded-lg py-[2px] px-2 text-nowrap relative select-none overflow-hidden">
										{t('browse')}
										<input
											className="absolute w-full h-full cursor-pointer top-0 right-0 z-10 opacity-0 file:cursor-pointer"
											type="file"
											title=" "
											tabIndex={0}
											accept=".jpg,.jpeg,.png,.gif"
											onChange={handleChooseFile}
											ref={fileRef}
											onKeyDown={handleOnEnter}
											data-e2e={generateE2eId('clan_page.settings.upload.emoji_input')}
										/>
									</button>
								)}
							</div>
						</div>
						<div className={'w-1/2 flex flex-col gap-2'}>
							<p className={`text-xs font-bold uppercase select-none text-theme-primary-active`}>
								{t('stickerName')}{' '}
								<span title={t('characters')} className="text-red-500 cursor-pointer">
									*
								</span>
							</p>{' '}
							<div
								className={
									'border-theme-primary bg-input-secondary flex flex-row rounded-lg justify-between items-center p-2 pl-3  box-border overflow-hidden relative'
								}
							>
								<InputField
									type="string"
									placeholder={t('exCatHug')}
									className={'px-[8px] bg-transparent pr-10 '}
									value={editingGraphic.shortname}
									onChange={handleChangeShortName}
									onKeyDown={handleOnEnter}
									maxLength={62}
									data-e2e={generateE2eId('clan_page.settings.emoji.upload.input.emoji_name')}
								/>
								<div className="absolute right-3 top-1/2 transform -translate-y-1/2">
									<span
										className={`text-xs font-medium ${
											(editingGraphic?.shortname?.length ?? 0) > 40
												? 'text-red-500'
												: (editingGraphic?.shortname?.length ?? 0) > 25
													? 'text-[#faa61a]'
													: ''
										}`}
									>
										{editingGraphic?.shortname?.length ?? 0}/62
									</span>
								</div>
							</div>
						</div>
					</div>
					<div className={`w-full h-[54px] bottom-0 flex items-center justify-end select-none gap-2`}>
						{!graphic && (
							<div className="flex items-center flex-1 h-full gap-2 ">
								<Checkbox ref={isForSaleRef} id="sale_item" className="accent-blue-600 w-4 h-4 cursor-pointer" />
								<label htmlFor="sale_item">{t('thisIsForSale')}</label>
							</div>
						)}
						<Button className="px-2 py-1 border-none hover:underline hover:bg-transparent bg-transparent" onClick={handleCloseModal}>
							{t('neverMind')}
						</Button>
						<ButtonLoading
							className="px-2 py-1 h-9 min-w-fit btn-primary btn-primary-hover rounded-lg"
							label={isSticker ? tStickerNs('btn.upload') : graphic ? tEmojiNs('header.save') : tEmojiNs('button.upload')}
							disabled={validateSaveChange}
							onClick={onSaveChange}
						/>
					</div>
				</div>
			</div>

			<ModalErrorTypeUpload open={openModalType} onClose={handleCloseTypeModal} />

			<ModalOverData open={openModal} onClose={handleCloseOverModal} size={limitSizeDisplay} />
		</>
	);
};

export default ModalSticker;

const PreviewStickerBox = ({ preview }: { preview: string }) => {
	const sanitizedPreview = sanitizeUrlSecure(preview, {
		allowedProtocols: ['https:', 'http:', 'data:', 'blob:'],
		allowedDomains: [
			process.env.NX_MEZON_CDN_URL || 'https://cdn.mezon.ai',
			process.env.NX_CLOUDFLARE_CDN_URL || 'https://cdn.komu.vn',
			process.env.NX_IMGPROXY_BASE_URL || 'https://imgproxy.mezon.ai',
			...US_CDN_DOMAINS,
			...(process.env.NX_US_IMGPROXY_BASE_URL ? [process.env.NX_US_IMGPROXY_BASE_URL] : []),
			'https://tenor.com'
		],
		maxLength: 2048
	});

	return (
		<div className={'m-auto absolute w-40 aspect-square overflow-hidden flex items-center justify-center'}>
			<img className="h-full w-auto object-cover" alt="sticker" src={createImgproxyUrl(sanitizedPreview)} />
		</div>
	);
};
