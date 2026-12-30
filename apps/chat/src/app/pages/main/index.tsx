import {
	ClanGroup,
	ClanRailUnreadFloatButton,
	DmCallManager,
	FirstJoinPopup,
	FirstSetupUsername,
	FooterProfile,
	ForwardMessageModal,
	InternetStatusPopover,
	KeyboardShortcutsModal,
	MessageContextMenuProvider,
	MessageModalImage,
	ModalCreateClan,
	ModalUnknowChannel,
	ModalWalletNotAvailable,
	MultiStepModalE2ee,
	NavLinkComponent,
	NotificationPermissionPrompt,
	SearchModal,
	SidebarClanItem,
	SidebarLogoItem,
	Topbar
} from '@mezon/components';
import { useAppParams, useAuth, useClanGroupDragAndDrop, useMenu, useReference } from '@mezon/core';
import type { ClanGroupItem } from '@mezon/store';
import {
	EErrorType,
	accountActions,
	e2eeActions,
	getIsShowPopupForward,
	getStore,
	onboardingActions,
	selectAllClans,
	selectAllSession,
	selectChannelById,
	selectChatStreamWidth,
	selectClanNumber,
	selectClanView,
	selectClansEntities,
	selectClansIds,
	selectClickedOnTopicStatus,
	selectCloseMenu,
	selectCurrentChannelId,
	selectCurrentChannelType,
	selectCurrentClan,
	selectCurrentClanId,
	selectCurrentStreamInfo,
	selectCurrentTopicId,
	selectDirectMessageIds,
	selectDirectsUnreadlist,
	selectHasKeyE2ee,
	selectIsInCall,
	selectIsJoin,
	selectIsLiveActive,
	selectIsShowChatStream,
	selectIsShowPopupQuickMess,
	selectOnboardingMode,
	selectOpenModalAttachment,
	selectOpenModalE2ee,
	selectOrderedClansWithGroups,
	selectPinnedClanItems,
	selectStatusMenu,
	selectTheme,
	selectToastErrors,
	selectVoiceJoined,
	settingActions,
	useAppDispatch
} from '@mezon/store';
import { WINDOW_EVENTS } from '@mezon/transport';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { PLATFORM_ENV, Platform, TIME_OF_SHOWING_FIRST_POPUP, generateE2eId, isRealClanId } from '@mezon/utils';
import { ChannelType } from 'mezon-js';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useDispatch, useSelector } from 'react-redux';
import { useFooterDockHeight, useIsLiquidGlassDesktop } from '../../hooks/useFooterDockHeight';
import ChannelStream from '../channel/ChannelStream';
import { OpenChannelInAppButton } from '../channel/OpenChannelInAppButton';
import { ClanRailSections } from './ClanRailSections';
import { MainContent } from './MainContent';
import PopupQuickMess from './PopupQuickMess';
import DirectUnread from './directUnreads';

function MyApp() {
	const dispatch = useAppDispatch();
	useFooterDockHeight();
	const currentClanId = useSelector(selectCurrentClanId);
	const [openCreateClanModal, closeCreateClanModal] = useModal(() => <ModalCreateClan open={true} onClose={closeCreateClanModal} />);
	const isSearchModalOpenRef = useRef(false);
	const closeSearchModalRef = useRef<() => void>(() => undefined);
	const [openSearchModal, closeSearchModalBase] = useModal(() => <SearchModal onClose={() => closeSearchModalRef.current()} />);
	const closeSearchModal = useCallback(() => {
		isSearchModalOpenRef.current = false;
		closeSearchModalBase();
	}, [closeSearchModalBase]);
	closeSearchModalRef.current = closeSearchModal;
	const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false);
	const openShortcutsModal = useCallback(() => setIsShortcutsModalOpen(true), []);
	const closeShortcutsModal = useCallback(() => setIsShortcutsModalOpen(false), []);
	const openModalAttachment = useSelector(selectOpenModalAttachment);
	const closeMenu = useSelector(selectCloseMenu);
	const statusMenu = useSelector(selectStatusMenu);
	const { userProfile } = useAuth();
	const session = useSelector(selectAllSession);
	const createTimeMs = userProfile?.user?.create_time_seconds ? Number(userProfile.user.create_time_seconds) * 1000 : 0;
	const calculateJoinedTime = createTimeMs > 0 ? new Date().getTime() - createTimeMs : Infinity;
	const isNewGuy = calculateJoinedTime <= TIME_OF_SHOWING_FIRST_POPUP;
	const numberOfClanJoined = useSelector(selectClanNumber);
	const isShowFirstJoinPopup = isNewGuy && numberOfClanJoined === 0;

	const { currentURL, directId } = useAppParams();
	const memberPath = `/chat/clans/${currentClanId}/member-safety`;

	const handleOpenSearchModal = useCallback(() => {
		if (isSearchModalOpenRef.current) {
			closeSearchModal();
		} else {
			isSearchModalOpenRef.current = true;
			openSearchModal();
		}
	}, [openSearchModal, closeSearchModal]);

	const handleKeyDown = useCallback(
		(event: KeyboardEvent) => {
			const prefixKey = PLATFORM_ENV === Platform.MACOS ? 'metaKey' : 'ctrlKey';
			if (event[prefixKey] && (event.key === 'k' || event.key === 'K')) {
				event.preventDefault();
				handleOpenSearchModal();
			}
			if (event.key === 'F1' || (event[prefixKey] && event.key === '/')) {
				event.preventDefault();
				if (!event.repeat) setIsShortcutsModalOpen((open) => !open);
			}
			if (event[prefixKey] && event.shiftKey && event.key === 'Enter' && !directId) {
				const store = getStore();
				const currentClan = selectCurrentClan(store.getState());
				const isFocusTopicBox = selectClickedOnTopicStatus(store.getState());
				const currentTopicId = selectCurrentTopicId(store.getState());

				if (currentClan?.prevent_anonymous) return;
				if (isFocusTopicBox && currentTopicId) {
					dispatch(accountActions.setTopicAnonymousMode());
					return;
				}
				if (isFocusTopicBox && !currentTopicId) {
					return;
				}
				if (!currentClanId) return;
				const currentChannelId = selectCurrentChannelId(store.getState());
				if (!currentChannelId) return;
				dispatch(accountActions.setAnonymousMode(currentChannelId));
			}
		},
		[handleOpenSearchModal, currentURL]
	);

	useEffect(() => {
		window.addEventListener('keydown', handleKeyDown);
		window.addEventListener('open-search-modal', handleOpenSearchModal as EventListener);
		window.addEventListener('open-shortcuts-modal', openShortcutsModal);
		return () => {
			window.removeEventListener('keydown', handleKeyDown);
			window.removeEventListener('open-search-modal', handleOpenSearchModal as EventListener);
			window.removeEventListener('open-shortcuts-modal', openShortcutsModal);
		};
	}, [handleKeyDown, handleOpenSearchModal, openShortcutsModal]);

	const openPopupForward = useSelector(getIsShowPopupForward);

	const appearanceTheme = useSelector(selectTheme);
	useEffect(() => {
		switch (appearanceTheme) {
			case 'dark':
				document.documentElement.classList.add('dark');
				break;
			case 'light':
				document.documentElement.classList.remove('dark');
				break;
			default:
				break;
		}
	}, [appearanceTheme]);

	const { setOpenOptionMessageState } = useReference();

	const handleClick = useCallback(() => {
		setOpenOptionMessageState(false);
	}, []);

	const currentChannelId = useSelector(selectCurrentChannelId);
	const currentChannel = useSelector((state) => selectChannelById(state, currentChannelId || ''));
	const currentChannelType = useSelector(selectCurrentChannelType);
	const currentStreamInfo = useSelector(selectCurrentStreamInfo);
	const isShowChatStream = useSelector(selectIsShowChatStream);
	const chatStreamWidth = useSelector(selectChatStreamWidth);
	const openModalE2ee = useSelector(selectOpenModalE2ee);
	const hasKeyE2ee = useSelector(selectHasKeyE2ee);

	const isShowPopupQuickMess = useSelector(selectIsShowPopupQuickMess);

	const streamStyle = isShowChatStream
		? {
				width: `calc(100vw - ${chatStreamWidth}px - 344px - var(--mz-island-pad, 0px) * 2 - var(--mz-island-gap, 0px) * 3)`,
				left: `calc(344px + var(--mz-island-pad, 0px) + var(--mz-island-gap, 0px) * 2)`
			}
		: {
				width: closeMenu ? undefined : `calc(100vw - 344px - var(--mz-island-pad, 0px) * 2 - var(--mz-island-gap, 0px) * 2)`,
				right: `var(--mz-island-pad, 0px)`
			};

	const previewMode = useSelector(selectOnboardingMode);

	const handleClose = () => {
		dispatch(e2eeActions.setOpenModalE2ee(false));
	};
	const openDiscoverPage = () => {
		window.open('https://mezon.ai/clans', '_blank', 'noopener,noreferrer');
	};

	return (
		<div className="relative overflow-hidden w-full h-full">
			<MemoizedErrorModals />

			<div
				className={`mz-app-shell flex h-dvh min-[480px]:pl-[72px] ${closeMenu ? (statusMenu ? 'pl-[72px]' : '') : ''} overflow-hidden text-gray-100 relative  `}
				onClick={handleClick}
			>
				{previewMode?.open && previewMode.clanId === currentClanId && <PreviewOnboardingMode />}
				{openPopupForward && <ForwardMessageModal />}
				<SidebarMenu openCreateClanModal={openCreateClanModal} openDiscoverPage={openDiscoverPage} />
				<Topbar isHidden={isRealClanId(currentClanId) ? false : !directId}>
					<OpenChannelInAppButton />
				</Topbar>
				<MainContent />
				<FooterProfile
					username={userProfile?.user?.username || ''}
					name={userProfile?.user?.display_name || userProfile?.user?.username || ''}
					status={userProfile?.user?.online}
					avatar={userProfile?.user?.avatar_url || ''}
					userId={userProfile?.user?.id || ''}
					isDM={!isRealClanId(currentClanId)}
				/>
				<div
					className={`mz-stream-stage-island fixed h-heightWithoutTopBar bottom-0 ${closeMenu ? (statusMenu ? 'hidden' : 'w-full') : isShowChatStream ? 'max-sm:hidden' : 'w-full'} ${currentChannelType === ChannelType.CHANNEL_TYPE_STREAMING && isRealClanId(currentClanId) && memberPath !== currentURL ? 'flex flex-1 justify-center items-center' : 'hidden pointer-events-none'}`}
					style={streamStyle}
				>
					{currentChannelType === ChannelType.CHANNEL_TYPE_STREAMING ? (
						<ChannelStream key={currentStreamInfo?.streamId} currentChannel={currentChannel} currentStreamInfo={currentStreamInfo} />
					) : null}
				</div>
				<DmCallManager userId={userProfile?.user?.id || ''} directId={directId} />
				{openModalE2ee && !hasKeyE2ee && <MultiStepModalE2ee onClose={handleClose} />}
				{openModalAttachment && <MessageModalImageWrapper />}
				{isShowFirstJoinPopup && <FirstJoinPopup openCreateClanModal={openCreateClanModal} />}
				{session?.created && <FirstSetupUsername />}
				{isShowPopupQuickMess && <PopupQuickMess />}
			</div>

			<NotificationPermissionPrompt />
			<InternetStatusPopover />
			{isShortcutsModalOpen && <KeyboardShortcutsModal onClose={closeShortcutsModal} />}
		</div>
	);
}

export default MyApp;

type ShowModal = () => void;

const DirectUnreadList = memo(() => {
	const listUnreadDM = useSelector(selectDirectsUnreadlist);
	const listDirectId = useSelector(selectDirectMessageIds);
	const directIdSet = useMemo(() => new Set(listDirectId), [listDirectId]);
	const [listDmRender, setListDmRender] = useState(() => [...listUnreadDM]);
	const previousIdsRef = useRef(listDmRender.map((channel) => channel.id));

	const timerRef = useRef<NodeJS.Timeout | null>(null);

	useEffect(() => {
		if (timerRef.current) {
			clearTimeout(timerRef.current);
			timerRef.current = null;
		}

		const currentIds = previousIdsRef.current;
		const newIds = listUnreadDM.map((channel) => channel.id);

		if (listUnreadDM.length > currentIds.length) {
			setListDmRender([...listUnreadDM]);
			previousIdsRef.current = newIds;
		} else {
			timerRef.current = setTimeout(() => {
				setListDmRender([...listUnreadDM]);
				previousIdsRef.current = listUnreadDM.map((channel) => channel.id);
			}, 200);
		}
	}, [listUnreadDM]);

	const validIdsSet = useMemo(() => new Set(listUnreadDM.map((channel) => channel.id)), [listUnreadDM]);

	const renderItems = useMemo(() => {
		return listDmRender.map((dmGroupChatUnread) => {
			if (!directIdSet.has(dmGroupChatUnread.id)) return null;

			const shouldAnimateOut = !validIdsSet.has(dmGroupChatUnread.id);

			return <DirectUnread key={dmGroupChatUnread.id} directMessage={dmGroupChatUnread} shouldAnimateOut={shouldAnimateOut} />;
		});
	}, [listDmRender, validIdsSet, directIdSet]);

	if (!listDmRender?.length) return null;

	return <div className="max-h-64 overflow-y-scroll hide-scrollbar p-[2px]">{renderItems}</div>;
});

const SidebarMenu = memo(
	({ openCreateClanModal, openDiscoverPage }: { openCreateClanModal: ShowModal; openDiscoverPage: ShowModal }) => {
		const { t } = useTranslation('common');
		const closeMenu = useSelector(selectCloseMenu);
		const statusMenu = useSelector(selectStatusMenu);
		const { setCloseMenu, setStatusMenu } = useMenu();
		const [isAtTop, setIsAtTop] = useState(true);
		const clanRailScrollRef = useRef<HTMLDivElement>(null);
		const isVoiceJoined = useSelector(selectVoiceJoined);
		const isInCall = useSelector(selectIsInCall);
		const isJoin = useSelector(selectIsJoin);
		const isLiveActive = useSelector(selectIsLiveActive);
		const isFooterExpanded = Boolean(isVoiceJoined || isInCall || isJoin || isLiveActive);
		const isLiquidGlassDesktop = useIsLiquidGlassDesktop();

		useEffect(() => {
			const handleSizeWidth = () => {
				if (window.innerWidth < 480) {
					setCloseMenu(true);
				} else {
					setCloseMenu(false);
				}
			};

			handleSizeWidth();

			if (closeMenu) {
				setStatusMenu(false);
			}

			const handleResize = () => {
				handleSizeWidth();
			};

			window.addEventListener(WINDOW_EVENTS.resize, handleResize);

			return () => {
				window.removeEventListener(WINDOW_EVENTS.resize, handleResize);
			};
		}, []);

		const handleMenu = (event: MouseEvent) => {
			const elementClick = event.target as HTMLDivElement;
			const wrapElement = document.querySelector('#menu');
			if (!closeMenu) {
				return;
			}
			if (elementClick.classList.contains('clan')) {
				if (elementClick.classList.contains('choose')) {
					setStatusMenu(false);
					elementClick.classList.remove('choose');
				} else {
					setStatusMenu(true);
					const elementOld = wrapElement?.querySelector('.choose');
					if (elementOld) {
						elementOld.classList.remove('choose');
					}
					elementClick.classList.add('choose');
				}
			}
		};

		return (
			<div
				className={`contain-strict h-dvh fixed z-10 left-0 top-0 w-[72px] ${closeMenu ? (statusMenu ? '' : 'max-sm:hidden') : ''}`}
				onClick={() => handleMenu}
				id="menu"
			>
				<div className="relative h-full w-full overflow-hidden">
					<div
						ref={clanRailScrollRef}
						className={`mz-clan-rail-scroll top-0 left-0 right-0 flex flex-col items-center pt-0 ${isFooterExpanded ? 'pb-[196px]' : 'pb-[92px]'} overflow-y-auto hide-scrollbar h-full `}
						onScroll={(e) => setIsAtTop(e.currentTarget.scrollTop === 0)}
					>
						<div className={`flex flex-col items-center sticky top-0 z-50 bg-theme-primary w-full ${isAtTop ? 'pt-3' : 'py-3'}`}>
							<SidebarLogoItem />
							<DirectUnreadList />
							{isAtTop && <div className="w-10 border-b border-color-theme mx-auto mt-3" />}
						</div>

						<div className="mz-clan-rail-list pb-12">
							<ClansList />
							<div>
								<NavLinkComponent>
									<div
										className="mz-hover flex items-center justify-between text-theme-primary group"
										onClick={openDiscoverPage}
										title={t('discover')}
									>
										<div className="w-[40px] h-[40px] rounded-xl theme-base-color flex justify-center items-center  cursor-pointer transition-all bg-add-clan-hover duration-200 size-12">
											<MezonIcon icon={MzIcons20.mzDiscover} className="text-[var(--mz-icon)] group-hover:text-white" />
										</div>
									</div>
								</NavLinkComponent>
							</div>
							<div className="mt-3">
								<NavLinkComponent>
									<div
										className="flex items-center justify-between text-theme-primary group"
										onClick={openCreateClanModal}
										title={t('createClan')}
										data-e2e={generateE2eId('clan_page.side_bar.button.add_clan')}
									>
										<div className="w-[40px] h-[40px] rounded-xl theme-base-color flex justify-center items-center  cursor-pointer transition-all bg-add-clan-hover duration-200 size-12">
											<p className="text-2xl font-semibold ">+</p>
										</div>
									</div>
								</NavLinkComponent>
							</div>
						</div>
					</div>
					<ClanRailUnreadFloatButton
						scrollContainerRef={clanRailScrollRef}
						bottomReservePx={isLiquidGlassDesktop ? 12 : isFooterExpanded ? 196 : 92}
					/>
				</div>
			</div>
		);
	},
	() => true
);

const ClansList = memo(() => {
	const dispatch = useAppDispatch();
	const allClans = useSelector(selectAllClans);
	const orderedClansWithGroups = useSelector((state) => selectOrderedClansWithGroups(state, allClans));
	const currentClanId = useSelector(selectCurrentClanId);
	const isClanView = useSelector(selectClanView);
	const allClansEntities = useSelector(selectClansEntities);
	const allClanIds = useSelector(selectClansIds);
	const pinnedItems = useSelector(selectPinnedClanItems);
	const pinnedKeys = new Set(pinnedItems.map((item) => `${item.type}:${item.id}`));
	const visibleItems = orderedClansWithGroups.filter((item): item is NonNullable<typeof item> => item != null);
	const pinnedCount = visibleItems.filter((item) => pinnedKeys.has(`${item.type}:${item.id}`)).length;

	const [items, setItems] = useState<ClanGroupItem[]>([]);
	const { draggingState, handleMouseDown, handleMouseEnter } = useClanGroupDragAndDrop(items, setItems, allClanIds);

	useEffect(() => {
		dispatch(settingActions.initializeClanGroupOrder(allClanIds));
	}, [dispatch, allClanIds]);

	useEffect(() => {
		setItems(
			orderedClansWithGroups
				.filter((item): item is NonNullable<typeof item> => item != null)
				.map((item) => ({
					type: item.type,
					id: item.id,
					clanId: item.type === 'clan' ? item.clan?.id : undefined,
					groupId: item.type === 'group' && 'group' in item ? item.group?.id : undefined
				}))
		);
	}, [orderedClansWithGroups]);

	const { isDragging, draggedItem, dragPosition, dragOffset, overItem, dropZone, groupIntent, draggedFromGroup } = draggingState;

	const isActive = (clanId: string) => isClanView && currentClanId === clanId;

	const handleItemMouseEnter = (e: React.MouseEvent<HTMLDivElement>, id: string) => {
		if (isDragging) {
			const rect = e.currentTarget.getBoundingClientRect();
			const mouseY = e.pageY || e.clientY;
			handleMouseEnter(id, mouseY, rect);
		}
	};

	const handleClanMouseDown = (e: React.MouseEvent<HTMLDivElement>, clanId: string, fromGroup: { groupId: string; clanId: string }) => {
		handleMouseDown(e, clanId, fromGroup);
	};

	return (
		<div className="flex flex-col pb-3 relative">
			<ClanRailSections
				pinnedCount={pinnedCount}
				items={visibleItems.map((item, index) => {
					const draggingThis = isDragging && draggedItem === item.id;
					const isOverThis = isDragging && overItem === item.id;
					const isGroupIntentTarget = groupIntent?.targetId === item.id;

					let hoverEffect = '';
					let dropIndicator = null;

					if (isOverThis && dropZone) {
						switch (dropZone) {
							case 'top':
								hoverEffect = 'border-t-4 border-blue-500';
								dropIndicator = (
									<div className="absolute -top-2 left-0 right-0 h-1 bg-blue-500 rounded-full animate-pulse shadow-md" />
								);
								break;
							case 'bottom':
								hoverEffect = 'border-b-4 border-blue-500';
								dropIndicator = (
									<div className="absolute -bottom-2 left-0 right-0 h-1 bg-blue-500 rounded-full animate-pulse shadow-md" />
								);
								break;
							case 'center':
								if (isGroupIntentTarget) {
									hoverEffect = 'ring-4 ring-green-400 ring-opacity-90 bg-green-200 dark:bg-green-700/50 transform scale-105';
								} else {
									hoverEffect = 'ring-2 ring-green-300 ring-opacity-70 bg-green-100 dark:bg-green-800/30';
								}
								break;
						}
					}

					const gapId = `gap-${index}`;
					const isOverGap = isDragging && overItem === gapId;

					const draggedFromGroupStyling = draggedFromGroup && draggedFromGroup.clanId === item.id ? 'opacity-50 transform scale-95' : '';

					return (
						<div key={item.id}>
							{index === 0 && (
								<div
									className={`${pinnedCount > 0 ? 'h-2' : 'h-3'} w-full relative transition-all duration-200 ${isOverGap ? 'bg-blue-100 dark:bg-blue-900/30' : ''}`}
									onMouseEnter={(e) => {
										if (isDragging) {
											const rect = e.currentTarget.getBoundingClientRect();
											const mouseY = e.pageY || e.clientY;
											handleMouseEnter(gapId, mouseY, rect);
										}
									}}
									onMouseMove={(e) => {
										if (isDragging) {
											const rect = e.currentTarget.getBoundingClientRect();
											const mouseY = e.pageY || e.clientY;
											handleMouseEnter(gapId, mouseY, rect);
										}
									}}
								>
									{isOverGap && (
										<div className="absolute top-1/2 left-0 right-0 h-1 bg-blue-500 rounded-full animate-pulse shadow-md transform -translate-y-1/2" />
									)}
								</div>
							)}

							<div
								className={`${item.type === 'group' && item.group.isExpanded ? '' : 'px-2'} relative transition-all duration-200 ${draggedFromGroupStyling}`}
								data-clan-rail-item={item.type === 'clan' ? `clan:${item.id}` : undefined}
								onMouseEnter={(e) => handleItemMouseEnter(e, item.id)}
								onMouseMove={(e) => handleItemMouseEnter(e, item.id)}
								onMouseDown={item.type === 'clan' ? (e) => handleMouseDown(e, item.id) : undefined}
							>
								{item.type === 'clan' && item.clan ? (
									<SidebarClanItem
										option={item.clan}
										active={isActive(item.clan.clan_id || '0')}
										className={`transition-all duration-200 ${draggingThis ? 'opacity-30' : ''} ${
											isGroupIntentTarget && dropZone === 'center' ? 'animate-pulse' : ''
										}`}
									/>
								) : item.type === 'group' && 'group' in item && item.group ? (
									<div
										data-clan-rail-item={`group:${item.group.id}`}
										onMouseEnter={(e) => handleItemMouseEnter(e, item.id)}
										onMouseMove={(e) => handleItemMouseEnter(e, item.id)}
									>
										<ClanGroup
											group={item.group}
											className={`transition-all duration-200 ${draggingThis ? 'opacity-30' : ''} ${
												isGroupIntentTarget ? 'animate-pulse' : ''
											}`}
											isGroupIntent={isGroupIntentTarget}
											onMouseDown={(e) => handleMouseDown(e, item.id)}
											onClanMouseDown={handleClanMouseDown}
										/>
									</div>
								) : null}

								{dropIndicator}

								{isOverThis && dropZone === 'center' && isGroupIntentTarget && (
									<div className="absolute inset-0 pointer-events-none">
										<div className="absolute top-[15%] bottom-[15%] left-0 right-0 border-2 border-dashed border-green-400 rounded bg-green-200/20 dark:bg-green-400/10" />
									</div>
								)}
							</div>

							{(() => {
								const nextGapId = `gap-${index + 1}`;
								const isOverNextGap = isDragging && overItem === nextGapId;

								return (
									<div
										className={`h-3 w-full relative transition-all duration-200 ${isOverNextGap ? 'bg-blue-100 dark:bg-blue-900/30' : ''}`}
										onMouseEnter={(e) => {
											if (isDragging) {
												const rect = e.currentTarget.getBoundingClientRect();
												const mouseY = e.pageY || e.clientY;
												handleMouseEnter(nextGapId, mouseY, rect);
											}
										}}
										onMouseMove={(e) => {
											if (isDragging) {
												const rect = e.currentTarget.getBoundingClientRect();
												const mouseY = e.pageY || e.clientY;
												handleMouseEnter(nextGapId, mouseY, rect);
											}
										}}
									>
										{isOverNextGap && (
											<div className="absolute top-1/2 left-0 right-0 h-1 bg-blue-500 rounded-full animate-pulse shadow-md transform -translate-y-1/2" />
										)}
									</div>
								);
							})()}
						</div>
					);
				})}
			/>

			{isDragging && draggedItem && dragPosition && (
				<div
					className="fixed pointer-events-none z-50 w-[40px] h-[40px] transform rotate-3 shadow-lg"
					style={{
						left: `${dragPosition.x - dragOffset.x}px`,
						top: `${dragPosition.y - dragOffset.y}px`
					}}
				>
					{(() => {
						if (draggedFromGroup) {
							const draggedClan = orderedClansWithGroups
								.filter((item): item is NonNullable<typeof item> => item != null)
								.find((item) => item.type === 'group' && 'group' in item && item.group?.clanIds.includes(draggedFromGroup.clanId));

							if (draggedClan && draggedClan.type === 'group' && 'group' in draggedClan) {
								const clan = allClansEntities[draggedFromGroup.clanId];
								if (clan) {
									return <SidebarClanItem option={clan} active={false} className="opacity-80" />;
								}
							}
						} else {
							const draggedItemData = orderedClansWithGroups
								.filter((item): item is NonNullable<typeof item> => item != null)
								.find((item) => item.id === draggedItem);
							if (draggedItemData?.type === 'clan' && draggedItemData.clan) {
								return <SidebarClanItem option={draggedItemData.clan} active={false} className="opacity-80" />;
							} else if (draggedItemData?.type === 'group' && 'group' in draggedItemData && draggedItemData.group) {
								return <ClanGroup group={draggedItemData.group} className="opacity-80" />;
							}
						}
						return null;
					})()}
				</div>
			)}
		</div>
	);
});

const PreviewOnboardingMode = () => {
	const { t } = useTranslation('common');
	const dispatch = useDispatch();
	const handleClosePreview = () => {
		dispatch(onboardingActions.closeOnboardingPreviewMode());
	};
	return (
		<div className="fixed z-50 top-0 md:top-[var(--mz-audio-bar-bottom,0px)] left-0 w-screen  bg-theme-setting-primary flex px-4 py-2 h-12 items-center justify-center ">
			<div className="absolute cursor-pointer bg-item-theme-hover left-6 px-2 flex gap-1 border-2 py-1 items-center justify-center  border-theme-primary rounded bg-transparent">
				<MezonIcon icon={MzIcons20.mzArrowLeft} className="text-[var(--mz-icon)]" />
				<p
					className="text-theme-primary-active text-xs font-medium"
					onClick={handleClosePreview}
					data-e2e={generateE2eId('clan_page.settings.onboarding.button.close_preview_mode')}
				>
					{t('closePreviewMode')}
				</p>
			</div>
			<div className="text-base text-theme-primary-active font-semibold">{t('previewModeDescription')}</div>
		</div>
	);
};

const MessageModalImageWrapper = () => {
	return (
		<MessageContextMenuProvider>
			<MessageModalImage />
		</MessageContextMenuProvider>
	);
};

const MemoizedErrorModals: React.FC = React.memo(() => {
	const toastError = useSelector(selectToastErrors);

	const error = toastError[0];
	const [openError, closeError] = useModal(
		() =>
			error?.errType === EErrorType.WALLET ? (
				<ModalWalletNotAvailable isError={true} errMessage={error?.message || ''} idErr={error?.id || ''} />
			) : (
				<ModalUnknowChannel
					isError={true}
					errMessage={toastError?.[0]?.message || ''}
					code={toastError?.[0]?.code}
					idErr={toastError?.[0]?.id || ''}
				/>
			),
		[error]
	);

	useEffect(() => {
		if (toastError && toastError?.length > 0) {
			openError();
		} else {
			closeError();
		}
	}, [toastError]);
	return null;
});
