import {
	setGifsStickersEmojiPlaceholder,
	useAuth,
	useChatReaction,
	useEmojiSuggestionContext,
	useEscapeKeyClose,
	usePermissionChecker
} from '@mezon/core';
import {
	emojiRecentActions,
	emojiSuggestionActions,
	gifsStickerEmojiActions,
	referencesActions,
	selectAddEmojiState,
	selectCurrentChannelClanId,
	selectCurrentChannelId,
	selectCurrentChannelParentId,
	selectCurrentChannelPrivate,
	selectMessageByMessageId,
	selectModeResponsive,
	selectPendingUnlockMap,
	selectSubPanelActive,
	selectThreadCurrentChannel,
	selectValueInputSearch,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20, MzIcons32, SpinningIcon } from '@mezon/ui';
import type { IEmoji, RequestInput } from '@mezon/utils';
import {
	EEmojiCategory,
	EPermission,
	EmojiPlaces,
	FOR_SALE_CATE,
	ITEM_TYPE,
	MAX_LENGTH_MESSAGE_BUZZ,
	ModeResponsive,
	PREDEFINED_EMOJI_CATEGORIES,
	RECENT_EMOJI_CATEGORY,
	SubPanelName,
	createImgproxyUrl,
	getIdSaleItemFromSource,
	getSrcEmoji,
	isPublicChannel
} from '@mezon/utils';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MentionItem } from 'react-mentions';
import { useModal } from 'react-modal-hook';
import { useDispatch, useSelector } from 'react-redux';
import ModalBuyItem from '../GifsStickersEmojis/ModalBuyItem';

export type EmojiCustomPanelOptions = {
	messageEmojiId?: string | undefined;
	isReaction?: boolean;
	onClickAddButton?: () => void;
	onClose: () => void;
	isFocusTopicBox?: boolean;
	isFocusThreadBox?: boolean;
	emojiAction?: EmojiPlaces;
	currenTopicId?: string;
	directId?: string;
	isClanView: boolean;
	buzzInputRequest?: RequestInput;
	setBuzzInputRequest?: (value: RequestInput) => void;
	toggleEmojiPanel?: () => void;
	isFromTopicView?: boolean;
	onEmojiSelect?: (emoji: string, emojiId: string) => void;
};

const searchEmojis = (emojis: IEmoji[], searchTerm: string) => {
	const lowerCaseSearchTerm = searchTerm.trim().toLowerCase();
	return emojis.filter((emoji) => emoji?.shortname?.toLowerCase().includes(lowerCaseSearchTerm) && emoji?.category !== RECENT_EMOJI_CATEGORY);
};

function EmojiCustomPanel(props: EmojiCustomPanelOptions) {
	const { t } = useTranslation('common');
	const { buzzInputRequest, setBuzzInputRequest, toggleEmojiPanel, isFocusThreadBox, isFocusTopicBox, messageEmojiId, currenTopicId } = props;
	const dispatch = useDispatch();
	const currentChannelId = useSelector(selectCurrentChannelId);
	const currentChannelClanId = useSelector(selectCurrentChannelClanId);
	const currentChannelPrivate = useSelector(selectCurrentChannelPrivate);
	const currentChannelParentId = useSelector(selectCurrentChannelParentId);
	const addEmojiState = useSelector(selectAddEmojiState);

	const {
		categoryEmoji,
		categoriesEmoji,
		emojis,
		setAddEmojiActionChatbox,
		shiftPressedState: _shiftPressedState,
		setSuggestionEmojiObjPicked,
		setShiftPressed
	} = useEmojiSuggestionContext();

	const containerRef = useRef<HTMLDivElement>(null);
	const categoryRefs = useRef<{ [key: string]: HTMLDivElement | null }>({});
	const valueInputToCheckHandleSearch = useAppSelector(selectValueInputSearch);
	const subPanelActive = useAppSelector(selectSubPanelActive);
	const [emojisSearch, setEmojiSearch] = useState<IEmoji[]>();
	const modeResponsive = useAppSelector(selectModeResponsive);

	useEffect(() => {
		if (valueInputToCheckHandleSearch !== '') {
			const result = searchEmojis(emojis, valueInputToCheckHandleSearch ?? '');
			setEmojiSearch(result);
		}
	}, [valueInputToCheckHandleSearch, subPanelActive, emojis]);

	const categoryIcons = useMemo(
		() => [
			<MezonIcon icon={MzIcons20.mzShop} />,
			<MezonIcon icon={MzIcons20.mzStar} />,
			<MezonIcon icon={MzIcons20.mzClock} />,
			...categoryEmoji.map((emoji) =>
				emoji.clan_logo !== '' ? (
					<img
						src={createImgproxyUrl(emoji.clan_logo ?? '', { width: 100, height: 100, resizeType: 'fill-down' })}
						className="w-7 h-7 rounded-full aspect-square object-cover border border-theme-primary"
						alt={emoji.clan_name}
					/>
				) : (
					<div className="w-7 h-7 rounded-full aspect-square flex items-center justify-center text-xs font-semibold text-theme-primary-active bg-theme-setting-primary border border-theme-primary">
						{emoji.clan_name?.charAt(0).toUpperCase()}
					</div>
				)
			),
			<MezonIcon icon={MzIcons20.mzEmoji} />,
			<MezonIcon icon={MzIcons20.mzLeaf} />,
			<MezonIcon icon={MzIcons20.mzFood} />,
			<MezonIcon icon={MzIcons20.mzGamepad} />,
			<MezonIcon icon={MzIcons20.mzBicycle} />,
			<MezonIcon icon={MzIcons20.mzLamp} />,
			<MezonIcon icon={MzIcons20.mzHeart} />,
			<MezonIcon icon={MzIcons20.mzFlag} />
		],
		[categoryEmoji]
	);

	const categoriesWithIcons: { name: string; icon: JSX.Element }[] = useMemo(() => {
		const categories = categoriesEmoji.map((category, index) => ({
			name: category,
			icon: categoryIcons[index + 1]
		}));
		categories.splice(0, 0, {
			name: FOR_SALE_CATE,
			icon: categoryIcons[0]
		});

		return categories;
	}, [categoriesEmoji, categoryIcons]);

	const channelID = props.isClanView ? currentChannelId : props.directId;
	const currentThread = useAppSelector(selectThreadCurrentChannel);

	const messageEmoji = useAppSelector((state) =>
		selectMessageByMessageId(
			state,
			isFocusTopicBox ? currenTopicId : isFocusThreadBox ? currentThread?.channel_id : channelID,
			messageEmojiId || ''
		)
	);
	const { reactionMessageDispatch } = useChatReaction();
	const setSubPanelActive = useCallback(
		(panel: SubPanelName) => {
			dispatch(gifsStickerEmojiActions.setSubPanelActive(panel));
		},
		[dispatch]
	);
	const lastHoverRef = useRef<{ id: string; shortname: string }>({ id: '', shortname: '' });
	const hoverListenerRef = useRef<((next: { id: string; shortname: string }) => void) | null>(null);
	const [selectedCategory, setSelectedCategory] = useState<string>('');
	const {
		emojiAction,
		messageEmojiId: propMessageEmojiId,
		isFocusTopicBox: propIsFocusTopicBox,
		isFromTopicView: propIsFromTopicView,
		onEmojiSelect: propOnEmojiSelect
	} = props;

	const handleEmojiSelect = useCallback(
		async (emojiId: string, emojiPicked: string) => {
			if (subPanelActive === SubPanelName.EMOJI_REACTION_RIGHT || subPanelActive === SubPanelName.EMOJI_REACTION_BOTTOM) {
				await reactionMessageDispatch({
					id: emojiId,
					messageId: propMessageEmojiId ?? '',
					emoji_id: emojiId.trim(),
					emoji: emojiPicked.trim(),
					count: 1,
					message_sender_id: messageEmoji?.sender_id ?? '',
					action_delete: false,
					is_public: isPublicChannel({ parent_id: currentChannelParentId, channel_private: currentChannelPrivate }),
					clanId: currentChannelClanId ?? '',
					channelId: propIsFromTopicView ? currentChannelId || '' : (messageEmoji?.channel_id ?? ''),
					isFocusTopicBox: propIsFocusTopicBox,
					channelIdOnMessage: messageEmoji?.channel_id
				});
				setSubPanelActive(SubPanelName.NONE);
				dispatch(referencesActions.setIdReferenceMessageReaction(''));
			} else if (subPanelActive === SubPanelName.EMOJI) {
				dispatch(emojiSuggestionActions.setSuggestionEmojiObjPicked({ shortName: '', id: '', isReset: true }));
				setAddEmojiActionChatbox(!addEmojiState);
				setSuggestionEmojiObjPicked(emojiId, emojiPicked, propIsFromTopicView);
			}
			if (emojiAction === EmojiPlaces.EMOJI_EDITOR_BUZZ) {
				const lastIndexOfInputPlainText = (buzzInputRequest?.content ?? '')?.length;
				if (lastIndexOfInputPlainText > MAX_LENGTH_MESSAGE_BUZZ) return;
				// const buzzInputRequestMentionArr = buzzInputRequest?.mentionRaw ?? [];
				const lastIndexOfInputValue = (buzzInputRequest?.valueTextInput ?? '')?.length;
				const _newEmoji: MentionItem = {
					childIndex: 0,
					display: emojiPicked,
					index: lastIndexOfInputValue > 0 ? lastIndexOfInputValue : 0,
					id: emojiId,
					plainTextIndex: lastIndexOfInputPlainText > 0 ? lastIndexOfInputPlainText : 0
				};
				if (setBuzzInputRequest) {
					setBuzzInputRequest({
						content: (buzzInputRequest?.content ?? '') + emojiPicked,
						// mentionRaw: [...buzzInputRequestMentionArr, newEmoji],
						valueTextInput: `${buzzInputRequest?.valueTextInput ?? ''}::[${emojiPicked}](${emojiId})`
					});
				}
				if (toggleEmojiPanel) {
					toggleEmojiPanel();
				}
			}
			if (propOnEmojiSelect) {
				propOnEmojiSelect(emojiId, emojiPicked);
			}
		},
		[
			subPanelActive,
			emojiAction,
			propMessageEmojiId,
			propIsFocusTopicBox,
			propIsFromTopicView,
			propOnEmojiSelect,
			reactionMessageDispatch,
			messageEmoji?.sender_id,
			messageEmoji?.channel_id,
			setSubPanelActive,
			dispatch,
			setAddEmojiActionChatbox,
			addEmojiState,
			setSuggestionEmojiObjPicked,
			buzzInputRequest?.content,
			buzzInputRequest?.valueTextInput,
			setBuzzInputRequest,
			toggleEmojiPanel,
			currentChannelClanId,
			currentChannelId,
			currentChannelParentId,
			currentChannelPrivate
		]
	);

	const handleOnHover = useCallback((emojiHover: { id?: string; shortname?: string }) => {
		const nextHover = {
			id: emojiHover.id ?? '',
			shortname: emojiHover.shortname ?? ''
		};
		lastHoverRef.current = nextHover;
		hoverListenerRef.current?.(nextHover);
		setGifsStickersEmojiPlaceholder(nextHover.shortname);
	}, []);

	const scrollToCategory = useCallback(
		(event: React.MouseEvent, categoryName: string) => {
			event.stopPropagation();
			if (categoryName !== selectedCategory) {
				setSelectedCategory(categoryName);
				const categoryDiv = categoryRefs.current[categoryName];
				if (categoryDiv && containerRef.current) {
					const containerTop = containerRef.current.getBoundingClientRect().top;
					const categoryTop = categoryDiv.getBoundingClientRect().top;
					const offset = 0;
					const scrollTop = categoryTop - containerTop - offset;
					containerRef.current.scrollTop += scrollTop;
				}
			}
		},
		[selectedCategory]
	);

	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;

		let rafId = 0;
		const updateClosestCategory = () => {
			rafId = 0;
			if (!containerRef.current) return;
			const containerRect = containerRef.current.getBoundingClientRect();
			const containerTop = containerRect.top;
			const containerBottom = containerRect.bottom;

			let closestCategory = '';
			let minDistance = Number.MAX_VALUE;

			Object.keys(categoryRefs.current).forEach((category) => {
				const ref = categoryRefs.current[category];
				if (ref) {
					const refRect = ref.getBoundingClientRect();
					const distanceTop = Math.abs(refRect.top - containerTop);
					const distanceBottom = Math.abs(refRect.bottom - containerBottom);
					const distance = Math.min(distanceTop, distanceBottom);

					if (distance < minDistance) {
						minDistance = distance;
						closestCategory = category;
					}
				}
			});
			setSelectedCategory(closestCategory);
		};

		const handleScroll = () => {
			if (rafId) return;
			if (typeof requestAnimationFrame === 'function') {
				rafId = requestAnimationFrame(updateClosestCategory);
			} else {
				updateClosestCategory();
			}
		};

		container.addEventListener('scroll', handleScroll, { passive: true });
		return () => {
			container.removeEventListener('scroll', handleScroll);
			if (rafId && typeof cancelAnimationFrame === 'function') {
				cancelAnimationFrame(rafId);
			}
		};
	}, []);

	useEffect(() => {
		const handleShiftKeyDown = (event: KeyboardEvent) => {
			if (event.shiftKey) {
				setShiftPressed(true);
			}
		};
		const handleShiftKeyUp = () => {
			setShiftPressed(false);
		};

		window.addEventListener('keydown', handleShiftKeyDown);
		window.addEventListener('keyup', handleShiftKeyUp);
		return () => {
			window.removeEventListener('keydown', handleShiftKeyDown);
			window.removeEventListener('keyup', handleShiftKeyUp);
		};
	}, [setShiftPressed]);

	const modalRef = useRef<HTMLDivElement>(null);
	useEscapeKeyClose(modalRef, props.onClose);

	return (
		<div ref={modalRef} tabIndex={-1} className="outline-none flex h-full w-full overflow-hidden">
			<div className="w-12 shrink-0 h-full overflow-y-auto overflow-x-hidden hide-scrollbar border-r border-color-primary bg-theme-setting-nav py-2 px-1.5 flex flex-col items-center gap-1.5">
				{categoriesWithIcons.map((item, index) => {
					const isActive = selectedCategory === item.name;
					return (
						<button
							type="button"
							key={index}
							title={item.name}
							className={`w-9 h-9 shrink-0 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
								isActive
									? 'bg-[color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_16%,transparent)] text-[var(--mz-accent-ink,var(--mz-accent))] border border-[color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_40%,transparent)]'
									: 'text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] bg-item-hover border border-transparent'
							}`}
							onClick={(e) => scrollToCategory(e, item.name)}
						>
							{item.icon}
						</button>
					);
				})}
			</div>
			{valueInputToCheckHandleSearch !== '' && emojisSearch ? (
				<div className="flex flex-col flex-1 min-w-0 h-full overflow-hidden">
					<div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden hide-scrollbar px-2.5 py-2">
						<EmojisPanel emojisData={emojisSearch} onEmojiSelect={handleEmojiSelect} onEmojiHover={handleOnHover} isSearchMode={true} />
					</div>
					<EmojiHover isReaction={props.isReaction} hoverListenerRef={hoverListenerRef} lastHoverRef={lastHoverRef} />
				</div>
			) : (
				<div className="flex flex-col flex-1 min-w-0 h-full overflow-hidden">
					<div ref={containerRef} className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden hide-scrollbar px-2.5 pb-2">
						{categoriesWithIcons.map((item, index) => {
							return (
								<div className="w-full" key={index} ref={(el) => (categoryRefs.current[item.name] = el)}>
									<DisplayByCategories
										emojisData={emojis}
										onEmojiSelect={handleEmojiSelect}
										onEmojiHover={handleOnHover}
										categoryName={item.name}
										onClickAddButton={props.onClickAddButton}
										showAddButton={modeResponsive === ModeResponsive.MODE_CLAN}
										categoryIcons={categoryIcons[index]}
									/>
								</div>
							);
						})}
					</div>
					<EmojiHover isReaction={props.isReaction} hoverListenerRef={hoverListenerRef} lastHoverRef={lastHoverRef} />
				</div>
			)}
		</div>
	);
}

type DisplayByCategoriesProps = {
	readonly categoryName?: string;
	readonly onEmojiSelect: (emoji_id: string, emoji: string) => void;
	readonly onEmojiHover: (item: IEmoji) => void;
	readonly emojisData: IEmoji[];
	onClickAddButton?: () => void;
	showAddButton?: boolean;
	categoryIcons?: JSX.Element;
	isSearchMode?: boolean;
};

const getEmojisByCategories = (emojis: IEmoji[], categoryParam: string) => {
	if (categoryParam === FOR_SALE_CATE) {
		return emojis.filter((emoji) => emoji?.is_for_sale);
	}
	return emojis
		.filter((emoji) => !!emoji.id && emoji?.category?.includes(categoryParam) && !emoji?.is_for_sale)
		.map((emoji) => ({
			...emoji,
			category: emoji.category
		}));
};

const DisplayByCategories = React.memo(function DisplayByCategories({
	emojisData,
	categoryName,
	onEmojiSelect,
	onEmojiHover,
	onClickAddButton,
	showAddButton,
	categoryIcons
}: DisplayByCategoriesProps) {
	const { t } = useTranslation('common');

	const shouldTranslate = categoryName && PREDEFINED_EMOJI_CATEGORIES.includes(categoryName);
	const emojisByCategoryName = useMemo(() => getEmojisByCategories(emojisData, categoryName ?? ''), [emojisData, categoryName]);

	const [emojisPanel, setEmojisPanelStatus] = useState<boolean>(categoryName === FOR_SALE_CATE ? false : true);
	return (
		<div className="mb-1.5">
			<button
				type="button"
				onClick={() => setEmojisPanelStatus(!emojisPanel)}
				className="mz-hover w-full h-8 flex flex-row justify-start items-center gap-2 px-1 sticky top-0 z-10 bg-theme-setting-primary text-theme-muted hover:text-theme-primary-active cursor-pointer transition-colors"
			>
				<div className="w-5 h-5 flex items-center justify-center shrink-0 [&>img]:w-4 [&>img]:h-4 [&>div]:w-4 [&>div]:h-4 [&>div]:text-[10px]">
					{categoryIcons}
				</div>
				<p className="uppercase text-left truncate text-[11px] font-semibold tracking-wider">
					{shouldTranslate ? t(`emojiCategories.${categoryName}`) || categoryName : categoryName}
				</p>
				<span className={`transition-transform duration-150 ${emojisPanel ? 'rotate-90' : ''}`}>
					<MezonIcon icon={MzIcons16.mzChevronRight} className="text-[var(--mz-icon)]" />
				</span>
			</button>
			{emojisPanel && (
				<EmojisPanel
					emojisData={emojisByCategoryName}
					onEmojiSelect={onEmojiSelect}
					onEmojiHover={onEmojiHover}
					categoryName={categoryName}
					onClickAddButton={onClickAddButton}
					showAddButton={showAddButton}
					isSearchMode={false}
				/>
			)}
		</div>
	);
});

const EmojisPanel = React.memo(function EmojisPanel({
	emojisData,
	onEmojiSelect,
	onEmojiHover,
	categoryName,
	onClickAddButton,
	showAddButton,
	isSearchMode = false
}: DisplayByCategoriesProps) {
	const { userProfile } = useAuth();
	const { shiftPressedState } = useEmojiSuggestionContext();
	const [hasClanPermission] = usePermissionChecker([EPermission.manageClan]);
	const isShowAddButton = useMemo(() => {
		return hasClanPermission && showAddButton && categoryName === EEmojiCategory.CUSTOM;
	}, [hasClanPermission, categoryName, showAddButton]);

	const [itemUnlock, setItemUnlock] = useState<IEmoji | null>(null);
	const dispatch = useAppDispatch();
	const handleConfirmBuyItem = async () => {
		if (itemUnlock) {
			await dispatch(
				emojiRecentActions.buyItemForSale({
					id: itemUnlock.id || '',
					type: ITEM_TYPE.EMOJI,
					creatorId: itemUnlock.creator_id,
					senderId: userProfile?.user?.id,
					username: userProfile?.user?.username
				})
			);
		}
	};
	const [openModalBuy, closeModalBuy] = useModal(() => {
		return <ModalBuyItem onCancel={closeModalBuy} onConfirm={handleConfirmBuyItem} />;
	}, [itemUnlock]);

	const handleOpenUnlockItem = useCallback(
		(item: IEmoji) => {
			setItemUnlock(item);
			openModalBuy();
		},
		[openModalBuy]
	);

	const onClickEmoji = useCallback(
		(item: IEmoji) => {
			const { is_for_sale, src, shortname, id } = item;
			if (!id || !shortname) return;

			if (is_for_sale) {
				return src ? onEmojiSelect(getIdSaleItemFromSource(src), shortname || '') : handleOpenUnlockItem(item);
			}

			onEmojiSelect(id, shortname);
		},
		[onEmojiSelect, handleOpenUnlockItem]
	);

	const pendingUnlockItemMap = useAppSelector(selectPendingUnlockMap);

	return (
		<div className={`grid grid-cols-9 gap-1 pt-0.5 ${isSearchMode ? 'overflow-y-auto overflow-x-hidden hide-scrollbar' : ''}`}>
			{emojisData.map((item, index) => {
				const isItemPendingUnlock = !!(item.id && pendingUnlockItemMap[item.id]);
				return (
					<button
						key={index}
						className={` relative ${shiftPressedState ? 'border-none outline-none' : ''} text-2xl  emoji-button  rounded-md bg-item-hover hover:rounded-md  p-1 flex items-center justify-center w-full aspect-square`}
						onClick={() => {
							if (!isItemPendingUnlock) onClickEmoji(item);
						}}
						onMouseEnter={() => {
							if (!isItemPendingUnlock) onEmojiHover(item);
						}}
						disabled={isItemPendingUnlock}
					>
						<img
							draggable="false"
							loading="lazy"
							src={!item.src ? getSrcEmoji(item?.id || '') : createImgproxyUrl(item.src)}
							alt={item.shortname}
							className={'max-h-full max-w-full'}
						/>
						{item.is_for_sale && !item.src && (
							<div className="absolute left-3 flex items-center justify-center aspect-square pointer-events-none">
								{isItemPendingUnlock ? (
									<SpinningIcon icon={MzIcons20.mzSpinner} />
								) : (
									<MezonIcon icon={MzIcons16.mzLock} className="text-white block group-hover:hidden" />
								)}
							</div>
						)}
					</button>
				);
			})}
			{isShowAddButton && (
				<button
					className={`${shiftPressedState ? 'border-none outline-none' : ''} text-2xl  emoji-button  rounded-md  bg-item-hover hover:rounded-md  p-1 flex items-center justify-center w-full`}
					onMouseEnter={() =>
						onEmojiHover({
							id: '',
							shortname: 'Upload a custom emoji'
						})
					}
				>
					<div onClick={onClickAddButton}>
						<MezonIcon icon={MzIcons32.mzPlusCircle} />
					</div>
				</button>
			)}
		</div>
	);
});

type EmojiHoverProps = {
	isReaction: boolean | undefined;
	hoverListenerRef: React.MutableRefObject<((next: { id: string; shortname: string }) => void) | null>;
	lastHoverRef: React.MutableRefObject<{ id: string; shortname: string }>;
};

const EmojiHover = React.memo(function EmojiHover({ hoverListenerRef, lastHoverRef }: EmojiHoverProps) {
	const [hover, setHover] = useState(() => lastHoverRef.current);

	useEffect(() => {
		setHover(lastHoverRef.current);
		hoverListenerRef.current = setHover;
		return () => {
			if (hoverListenerRef.current === setHover) {
				hoverListenerRef.current = null;
			}
		};
	}, [hoverListenerRef, lastHoverRef]);

	return (
		<div className="w-full h-11 shrink-0 border-t border-color-primary bg-theme-setting-nav flex flex-row items-center px-3 gap-2.5 justify-start">
			{hover.id ? (
				<img draggable="false" className="w-7 h-7 object-contain shrink-0" src={getSrcEmoji(hover.id)} alt={hover.shortname} />
			) : null}
			<span className="truncate text-xs font-semibold text-theme-primary-active">{hover.shortname}</span>
		</div>
	);
});

export default React.memo(EmojiCustomPanel);
