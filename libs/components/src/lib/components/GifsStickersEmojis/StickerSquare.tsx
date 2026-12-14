import { setGifsStickersEmojiPlaceholder, useAuth, useChatSending, useCurrentInbox, useEscapeKeyClose } from '@mezon/core';
import {
	MediaType,
	emojiRecentActions,
	gifsStickerEmojiActions,
	referencesActions,
	selectAllStickerSuggestion,
	selectCurrentClanName,
	selectDataReferences,
	selectPendingUnlockMap,
	selectSubPanelActive,
	selectValueInputSearch,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20, MzIcons48, SpinningIcon } from '@mezon/ui';
import {
	EMimeTypes,
	FOR_SALE_CATE,
	ITEM_TYPE,
	PREDEFINED_EMOJI_CATEGORIES,
	SubPanelName,
	blankReferenceObj,
	createImgproxyUrl,
	getSrcSticker
} from '@mezon/utils';
import type { ApiChannelDescription, ApiMessageRef, ClanSticker } from 'mezon-js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import ModalBuyItem from './ModalBuyItem';

type ChannelMessageBoxProps = {
	channel: ApiChannelDescription | undefined;
	mode: number;
	onClose: () => void;
	isTopic?: boolean;
};

interface ICategorizedStickerProps {
	stickerList: {
		id: string | undefined;
		url: string | undefined;
		type: string | undefined;
		clanName: string | undefined;
		clanId: string | undefined;
		forSale: boolean | undefined;
		shortname: string;
	}[];
	categoryName: string;
	logo?: string;
	onClickSticker: (stickerUrl: StickerPanel) => void;
	valueInputToCheckHandleSearch?: string;
	onOpenBuySticker: (sticker: StickerPanel) => void;
}

interface IStickerPanelProps {
	stickerList: StickerPanel[];
	onClickSticker: (stickerUrl: StickerPanel) => void;
	onOpenBuySticker: (sticker: StickerPanel) => void;
}

type StickerPanel = {
	type?: string;
	url?: string;
	id?: string;
	forSale?: boolean;
	clanName?: string;
	clanId?: string;
	creatorId?: string;
	shortname?: string;
};

const searchStickers = (stickers: ClanSticker[], searchTerm: string) => {
	if (!searchTerm) return stickers;
	const lowerCaseSearchTerm = searchTerm.trim().toLowerCase();
	return stickers.filter((item) => item?.shortname?.toLowerCase().includes(lowerCaseSearchTerm));
};

function StickerSquare({ channel, mode, onClose, isTopic = false }: ChannelMessageBoxProps) {
	const { userProfile } = useAuth();
	const allStickers = useAppSelector(selectAllStickerSuggestion);
	const clanStickers = useMemo(
		() => allStickers.filter((sticker) => (sticker as any).media_type === undefined || (sticker as any).media_type === MediaType.STICKER),
		[allStickers]
	);

	const { sendMessage } = useChatSending({
		channelOrDirect: channel,
		mode,
		fromTopic: isTopic
	});
	const valueInputToCheckHandleSearch = useAppSelector(selectValueInputSearch);
	const subPanelActive = useAppSelector(selectSubPanelActive);
	const [searchedStickers, setSearchStickers] = useState<ClanSticker[]>([]);
	const currentId = useCurrentInbox()?.channel_id;
	const dataReferences = useAppSelector((state) => selectDataReferences(state, currentId ?? ''));
	const isReplyAction = dataReferences.message_ref_id && dataReferences.message_ref_id !== '';
	const dispatch = useAppDispatch();

	useEffect(() => {
		const result = searchStickers(clanStickers, valueInputToCheckHandleSearch ?? '');
		setSearchStickers(result);
	}, [valueInputToCheckHandleSearch, subPanelActive, clanStickers]);

	const categoryLogo = useMemo(() => {
		const categorizedStickers = clanStickers
			.filter((sticker) => !sticker.is_for_sale)
			.reduce((acc: { id?: string; type?: string; url?: string }[], sticker) => {
				if (!acc.some((item) => item.id === sticker.clan_id)) {
					acc.push({
						id: sticker.clan_id,
						type: sticker.clan_name,
						url: sticker.logo
					});
				}
				return acc;
			}, []);
		return [{ id: FOR_SALE_CATE, type: FOR_SALE_CATE, url: FOR_SALE_CATE }, ...categorizedStickers];
	}, [clanStickers]);
	const stickers = useMemo(() => {
		return [
			...searchedStickers.map((sticker) => ({
				id: sticker.id,
				url: sticker.source,
				type: sticker.clan_name,
				clanName: sticker.category,
				clanId: sticker.clan_id,
				forSale: sticker.is_for_sale,
				creatorId: sticker.creator_id,
				shortname: sticker.shortname || ''
			}))
		].filter(Boolean);
	}, [searchedStickers]);

	const [selectedType, setSelectedType] = useState('');
	const categoryRefs = useRef<{ [key: string]: HTMLDivElement | null }>({});
	const containerRef = useRef<HTMLDivElement>(null);

	const handleClickImage = useCallback(
		(image: StickerPanel) => {
			const imageUrl = image.url ? image.url : getSrcSticker(image.id || '');
			if (isReplyAction) {
				sendMessage({ t: '' }, [], [{ url: imageUrl, filetype: EMimeTypes.sticker, filename: image.id }], [dataReferences], undefined);

				dispatch(
					referencesActions.setDataReferences({
						channelId: currentId as string,
						dataReferences: blankReferenceObj as ApiMessageRef
					})
				);
			} else {
				sendMessage({ t: '' }, [], [{ url: imageUrl, filetype: EMimeTypes.sticker, filename: image.id }], [], undefined);
			}
			dispatch(gifsStickerEmojiActions.setSubPanelActive(SubPanelName.NONE));
		},
		[currentId, dataReferences, dispatch, isReplyAction, sendMessage]
	);
	const scrollToCategory = (event: React.MouseEvent, categoryName: string) => {
		event.stopPropagation();
		if (categoryName !== selectedType) {
			setSelectedType(categoryName);
			const categoryDiv = categoryRefs.current[categoryName];
			if (categoryDiv && containerRef.current) {
				const containerTop = containerRef.current.getBoundingClientRect().top;
				const categoryTop = categoryDiv.getBoundingClientRect().top;
				const offset = 0;
				const scrollTop = categoryTop - containerTop - offset;
				containerRef.current.scrollTop += scrollTop;
			}
		}
	};

	const modalRef = useRef<HTMLDivElement>(null);
	useEscapeKeyClose(modalRef, onClose);

	const [stickerBuy, setStickerBuy] = useState<StickerPanel | null>(null);
	const [openModalListBuy, closeModalListBuy] = useModal(() => {
		const handleConfirmBuyItem = async () => {
			if (stickerBuy) {
				await dispatch(
					emojiRecentActions.buyItemForSale({
						id: stickerBuy.id,
						type: ITEM_TYPE.STICKER,
						creatorId: stickerBuy.creatorId,
						senderId: userProfile?.user?.id,
						username: userProfile?.user?.username
					})
				);
			}
		};
		return <ModalBuyItem onConfirm={handleConfirmBuyItem} onCancel={closeModalListBuy} />;
	}, [stickerBuy, userProfile?.user?.id]);
	const handleOpenBuySticker = useCallback(
		(sticker: StickerPanel) => {
			setStickerBuy(sticker);
			openModalListBuy();
		},
		[openModalListBuy]
	);

	return (
		<div ref={modalRef} tabIndex={-1} className="outline-none flex h-full w-full overflow-hidden">
			<div className="w-12 shrink-0 h-full overflow-y-auto overflow-x-hidden hide-scrollbar border-r border-color-primary bg-theme-setting-nav py-2 px-1.5 flex flex-col items-center gap-1.5">
				{categoryLogo.map((avt) => {
					const isActive = avt.type === selectedType;
					return (
						<button
							type="button"
							key={avt.id}
							title={avt.type}
							onClick={(e) => scrollToCategory(e, avt.type || '')}
							className={`w-9 h-9 shrink-0 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
								isActive
									? 'bg-[color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_16%,transparent)] text-[var(--mz-accent-ink,var(--mz-accent))] border border-[color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_40%,transparent)]'
									: 'text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] bg-item-hover border border-transparent'
							}`}
						>
							{avt.type === FOR_SALE_CATE ? (
								<MezonIcon icon={MzIcons20.mzShop} />
							) : avt.url !== '' ? (
								<img
									src={createImgproxyUrl(avt.url || '', { width: 100, height: 100, resizeType: 'fill-down' })}
									alt={`avt ${avt.id}`}
									className="w-7 h-7 object-cover aspect-square rounded-full border border-theme-primary"
								/>
							) : (
								<div className="w-7 h-7 rounded-full bg-theme-setting-primary border border-theme-primary flex items-center justify-center text-xs font-semibold text-theme-primary-active">
									{avt?.type?.charAt(0).toUpperCase()}
								</div>
							)}
						</button>
					);
				})}
			</div>
			<div className="flex flex-col h-full min-w-0 flex-1 overflow-y-auto hide-scrollbar px-2.5 pb-2.5" ref={containerRef}>
				{valueInputToCheckHandleSearch ? (
					<div className="pt-2.5">
						<StickerPanel stickerList={stickers} onClickSticker={handleClickImage} onOpenBuySticker={handleOpenBuySticker} />
					</div>
				) : (
					<>
						{categoryLogo.map((avt) => (
							<div ref={(el) => (categoryRefs.current[avt.type || ''] = el)} key={avt.id}>
								<CategorizedStickers
									valueInputToCheckHandleSearch={valueInputToCheckHandleSearch}
									stickerList={stickers}
									onClickSticker={handleClickImage}
									categoryName={avt.type || ''}
									logo={avt.url}
									onOpenBuySticker={handleOpenBuySticker}
								/>
							</div>
						))}
					</>
				)}
			</div>
		</div>
	);
}
export default StickerSquare;

const CategorizedStickers: React.FC<ICategorizedStickerProps> = React.memo(function CategorizedStickers({
	stickerList,
	categoryName,
	onClickSticker,
	onOpenBuySticker,
	logo
}) {
	const { t } = useTranslation('common');
	const stickersListByCategoryName = useMemo(
		() => stickerList.filter((sticker) => (categoryName === FOR_SALE_CATE ? sticker.forSale : sticker.type === categoryName && !sticker.forSale)),
		[stickerList, categoryName]
	);
	const [isShowStickerList, setIsShowStickerList] = useState(categoryName === FOR_SALE_CATE ? false : true);
	const currentClanName = useAppSelector(selectCurrentClanName);

	const handleToggleButton = () => {
		setIsShowStickerList(!isShowStickerList);
	};

	const shouldTranslate = categoryName && PREDEFINED_EMOJI_CATEGORIES.includes(categoryName);
	const displayCategoryName = shouldTranslate ? t(`emojiCategories.${categoryName}`) || categoryName : categoryName;

	return (
		<div className="mb-2">
			<button
				type="button"
				onClick={handleToggleButton}
				className="mz-hover w-full h-8 flex flex-row justify-start items-center gap-2 px-1 sticky top-0 z-10 bg-theme-setting-primary text-theme-muted hover:text-theme-primary-active cursor-pointer transition-colors"
			>
				{logo === FOR_SALE_CATE ? (
					<MezonIcon icon={MzIcons16.mzShop} className="shrink-0 text-[var(--mz-icon)]" />
				) : logo !== '' ? (
					<img
						src={createImgproxyUrl(logo || '', { width: 100, height: 100, resizeType: 'fill-down' })}
						alt={categoryName || 'category'}
						className="w-4 h-4 rounded-full object-cover shrink-0"
					/>
				) : (
					<div className="w-4 h-4 rounded-full bg-theme-setting-nav border border-theme-primary flex items-center justify-center text-[10px] font-bold text-theme-primary-active shrink-0">
						{categoryName?.charAt(0).toUpperCase()}
					</div>
				)}

				<p className="uppercase text-left truncate text-[11px] font-semibold tracking-wider">
					{categoryName !== 'custom' ? displayCategoryName : currentClanName}
				</p>
				<span className={`transition-transform duration-150 ${isShowStickerList ? 'rotate-90' : ''}`}>
					<MezonIcon icon={MzIcons16.mzChevronRight} className="text-[var(--mz-icon)]" />
				</span>
			</button>
			{isShowStickerList && (
				<StickerPanel stickerList={stickersListByCategoryName} onClickSticker={onClickSticker} onOpenBuySticker={onOpenBuySticker} />
			)}
		</div>
	);
});

const StickerPanel: React.FC<IStickerPanelProps> = React.memo(function StickerPanel({ stickerList, onClickSticker, onOpenBuySticker }) {
	const pendingUnlockItemMap = useAppSelector(selectPendingUnlockMap);

	return (
		// eslint-disable-next-line react/jsx-no-useless-fragment
		<>
			{stickerList.length > 0 && (
				<div key={stickerList[0].id} className="w-full pt-1 pb-2">
					<div className="grid grid-cols-3 gap-2.5">
						{stickerList.map((sticker: StickerPanel) => {
							const isItemPendingUnlock = !!(sticker.id && pendingUnlockItemMap[sticker.id]);
							return (
								<div
									className="group relative w-full h-full border border-theme-primary hover:border-[var(--mz-accent,var(--button-theme-primary))] aspect-square overflow-hidden flex items-center justify-center rounded-xl cursor-pointer bg-theme-setting-nav bg-item-hover p-1.5 transition-colors"
									key={sticker.id}
									onMouseEnter={() => setGifsStickersEmojiPlaceholder(sticker.shortname || '')}
								>
									<img
										loading="lazy"
										src={sticker.url ? createImgproxyUrl(sticker.url) : getSrcSticker(sticker.id || '', createImgproxyUrl)}
										alt="sticker"
										className={`w-full h-full aspect-square object-contain ${sticker.id === '0' ? 'blur-sm' : ''}`}
										onClick={() => {
											if (!sticker.forSale || sticker.url) {
												onClickSticker(sticker);
											} else if (!isItemPendingUnlock) {
												onOpenBuySticker(sticker);
											}
										}}
										role="button"
									/>
									{sticker.forSale && (
										<>
											{!sticker.url && (
												<div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center aspect-square pointer-events-none group">
													{isItemPendingUnlock ? (
														<SpinningIcon icon={MzIcons20.mzSpinner} />
													) : (
														<>
															<MezonIcon
																icon={MzIcons48.mzLock}
																className="w-16 h-16 text-white block group-hover:hidden"
															/>
															<MezonIcon icon={MzIcons20.mzUnlock} />
														</>
													)}
												</div>
											)}

											<MezonIcon icon={MzIcons16.mzShop} className="absolute top-1 right-1 text-yellow-300" />
										</>
									)}
								</div>
							);
						})}
					</div>
				</div>
			)}
		</>
	);
});
