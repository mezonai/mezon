import { useEmojiConverted } from '@mezon/core';
import {
	getActiveMode,
	getStore,
	quickMenuActions,
	selectAllAccount,
	selectClickedOnTopicStatus,
	selectCurrentChannelClanId,
	selectCurrentChannelParentId,
	selectCurrentChannelPrivate,
	selectCurrentTopicId,
	selectMemberClanByUserId,
	selectQuickMenusByChannelId,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { Menu as Dropdown, MezonIcon, MzIcons16 } from '@mezon/ui';
import type { ContextMenuItem, IEmoji, IMessageWithUser } from '@mezon/utils';
import { QUICK_MENU_TYPE, SHOW_POSITION, TypeMessage, generateE2eId, isPublicChannel } from '@mezon/utils';
import React, { useCallback, useMemo, useState } from 'react';
import { Item, Menu, Separator, Submenu } from 'react-contexify';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useMessageContextMenu } from './MessageContextMenuContext';
import ReactionItem from './ReactionItem';
import { SearchableCommandList } from './SearchableCommandList';

interface QuickMenu {
	id: string;
	display: string;
	action_msg?: string;
	description?: string;
	menu_id?: string;
	menu_type?: number;
	menu_name?: string;
	isBuiltIn?: boolean;
}

interface CommandOption {
	value: string;
	label: string;
	command: QuickMenu;
}

type Props = {
	menuId: string;
	items: ContextMenuItem[];
	messageId: string;
	message: IMessageWithUser;
	isTopic?: boolean;
	onQuickMenuExecute?: (command: QuickMenu) => void;
	currentChannelId?: string;
};

const HIDDEN_CALL_LOG_MENU_ITEM_IDS = new Set([
	'reply',
	'forwardMessage',
	'forwardAll',
	'copyText',
	'copyWithFormatting',
	'copyMessageLink',
	'copyTopicLink',
	'translateMessage',
	'addToInbox'
]);

const MENU_ROW_HEIGHT_CLASS = 'h-8 max-[500px]:h-11 [@media(pointer:coarse)]:h-11';

const MENU_GROUP_BY_ID: Record<string, number> = {
	resendMessage: 0,
	addReaction: 0,
	giveAcoffee: 0,
	editMessage: 1,
	reply: 1,
	forwardMessage: 1,
	forwardAll: 1,
	createThread: 1,
	topicDiscussion: 1,
	endPollNow: 1,
	copyText: 2,
	copyWithFormatting: 2,
	copyMessageLink: 2,
	copyTopicLink: 2,
	copyLink: 2,
	copyImage: 2,
	openLink: 2,
	saveImage: 2,
	translateMessage: 3,
	pinMessage: 3,
	unPinMessage: 3,
	markUnread: 3,
	addToInbox: 3,
	quickMenus: 3,
	reportMessage: 4,
	deleteMessage: 4
};

const quickMenuWrapperStyle = {
	'--contexify-activeItem-bgColor': 'transparent',
	'--contexify-itemContent-padding': '0'
} as React.CSSProperties;

const contextSubmenuAlign = {
	points: ['tl', 'tr'] as [string, string],
	offset: [8, 0] as [number, number],
	overflow: { adjustX: 1, adjustY: 1 }
};

export default function DynamicContextMenu({ menuId, items, messageId, message, isTopic, onQuickMenuExecute, currentChannelId }: Props) {
	const emojiConverted = useEmojiConverted();
	const { t } = useTranslation('contextMenu');

	const isFocusTopicBox = useSelector(selectClickedOnTopicStatus);
	const currenTopicId = useSelector(selectCurrentTopicId);
	const currentChannelPrivate = useSelector(selectCurrentChannelPrivate);
	const currentChannelParentId = useSelector(selectCurrentChannelParentId);
	const currentChannelClanId = useSelector(selectCurrentChannelClanId);

	const firstFourElements = useMemo(() => {
		return emojiConverted.slice(0, 4);
	}, [emojiConverted]) as IEmoji[];

	const [warningStatus, setWarningStatus] = useState<string>('var(--bg-item-hover)');
	const dispatch = useAppDispatch();

	const className = useMemo(
		() =>
			({
				'--contexify-menu-bgColor': 'var(--bg-theme-contexify)',
				'--contexify-activeItem-color': 'var(--text-secondary)',
				'--contexify-activeItem-bgColor': warningStatus || 'var(--bg-item-hover)',
				'--contexify-rightSlot-color': 'var(--text-secondary)',
				'--contexify-activeRightSlot-color': 'var(--text-secondary)',
				'--contexify-arrow-color': 'var(--text-theme-primary)',
				'--contexify-activeArrow-color': 'var(--text-secondary)',
				'--contexify-separator-color': 'var(--text-separator-theme-primary)',
				'--contexify-menu-radius': '8px',
				'--contexify-itemContent-padding': '0 8px',
				'--contexify-activeItem-radius': '6px',
				'--contexify-separator-margin': '4px',
				'--contexify-item-color': 'var(--text-theme-primary)',
				border: '1px solid var(--border-primary)'
			}) as React.CSSProperties,
		[warningStatus]
	);

	const { posShowMenu, onVisibilityChange } = useMessageContextMenu();
	const checkPos = useMemo(() => {
		if (posShowMenu === SHOW_POSITION.NONE || posShowMenu === SHOW_POSITION.IN_STICKER || posShowMenu === SHOW_POSITION.IN_EMOJI) {
			return true;
		}
		return false;
	}, [posShowMenu]);

	const handleQuickMenuClick = useCallback(
		async (quickMenu: QuickMenu) => {
			const store = getStore();
			const userProfile = selectAllAccount(store.getState());
			const profileInClan = selectMemberClanByUserId(store.getState(), userProfile?.user?.id ?? '');

			if (quickMenu.menu_type === QUICK_MENU_TYPE.QUICK_MENU) {
				try {
					const channelId = currentChannelId || currentChannelId || '';
					const clanId = currentChannelClanId || '';
					const mode = getActiveMode(channelId);
					const isPublic = isPublicChannel({ parent_id: currentChannelParentId, channel_private: currentChannelPrivate });

					await dispatch(
						quickMenuActions.writeQuickMenuEvent({
							channelId,
							clanId,
							menuName: quickMenu.display || quickMenu.menu_name || '',
							mode,
							isPublic,
							content: message?.content,
							mentions: message?.mentions || [],
							attachments: message?.attachments || [],
							references: message?.references || [],
							anonymousMessage: false,
							mentionEveryone: false,
							avatar: profileInClan?.clan_avatar || userProfile?.user?.avatar_url,
							code: 0,
							topicId: isFocusTopicBox ? currenTopicId : undefined,
							message_id: message?.id || messageId,
							message_sender_id: message?.sender_id
						})
					);
				} catch (error) {
					console.error('Error sending quick menu event:', error);
				}
			} else if (quickMenu.action_msg && onQuickMenuExecute) {
				onQuickMenuExecute(quickMenu);
			}
		},
		[
			onQuickMenuExecute,
			currentChannelId,
			currentChannelClanId,
			currentChannelParentId,
			currentChannelPrivate,
			dispatch,
			message?.content,
			message?.mentions,
			message?.attachments,
			message?.references,
			message?.id,
			message?.sender_id,
			isFocusTopicBox,
			currenTopicId,
			messageId
		]
	);

	const quickMenuItems = useAppSelector((state) => selectQuickMenusByChannelId(state, currentChannelId || ''));

	const quickMenuOptions = useMemo(() => {
		return quickMenuItems.map((item) => ({
			value: `quick_menu_${item.id}`,
			label: `/${item.menu_name || ''}`,
			command: {
				id: `quick_menu_${item.id}`,
				display: item.menu_name || '',
				action_msg: item.action_msg || '',
				menu_id: item.id,
				menu_type: item.menu_type || 1,
				isBuiltIn: false
			}
		}));
	}, [quickMenuItems]);

	const handleQuickMenuSelect = useCallback(
		(selectedOption: CommandOption | null) => {
			if (selectedOption && selectedOption.command) {
				handleQuickMenuClick(selectedOption.command);
			}
		},
		[handleQuickMenuClick]
	);

	const shouldShowQuickMenu = quickMenuItems.length > 0;

	const isCallLogMessage = !!message?.content?.callLog?.callLogType;
	const addReactionItem = items.find((item) => item.id === 'addReaction');

	const dropdownQuickMenus = useMemo(() => {
		if (quickMenuOptions.length === 0) {
			return (
				<div className="w-[240px] p-4 text-center text-gray-500">
					<span>{t('noQuickMenusAvailable')}</span>
				</div>
			);
		}

		return (
			<Item
				style={quickMenuWrapperStyle}
				onKeyDown={(e) => e.stopPropagation()}
				onKeyUp={(e) => e.stopPropagation()}
				onKeyPress={(e) => e.stopPropagation()}
			>
				<SearchableCommandList
					options={quickMenuOptions}
					onChange={handleQuickMenuSelect}
					placeholder={t('typeToSearchQuickMenus')}
					className="w-[240px]"
					autoFocus={true}
				/>
			</Item>
		);
	}, [quickMenuOptions, handleQuickMenuSelect, t]);

	const children = useMemo(() => {
		const elements: React.ReactNode[] = [];
		let lastGroup: number | undefined;
		for (let index = 0; index < items.length; index++) {
			const item = items[index];

			if (item.label === t('deleteMessage') && !isTopic && message?.code === TypeMessage.Topic) {
				continue;
			}
			if (isCallLogMessage && item.id && HIDDEN_CALL_LOG_MENU_ITEM_IDS.has(item.id)) {
				continue;
			}
			const lableItemWarning =
				item.label === t('deleteMessage') ||
				item.label === t('reportMessage') ||
				item.label === t('removeReactions') ||
				item.label === t('removeAllReactions');
			const labelQuickMenus = item.label === t('quickMenus');
			if ((labelQuickMenus && !shouldShowQuickMenu) || item.id === 'addReaction') {
				continue;
			}
			const group = MENU_GROUP_BY_ID[item.id ?? ''] ?? lastGroup;
			if (elements.length > 0 && group !== lastGroup) {
				elements.push(<Separator key={`separator-${index}`} />);
			}
			lastGroup = group;
			if (labelQuickMenus) {
				elements.push(
					<Dropdown
						align={contextSubmenuAlign}
						getPopupContainer={() => document.body}
						menu={dropdownQuickMenus}
						key={item.label}
						trigger="hover"
						className="border-none bg-theme-contexify"
					>
						<div className="w-full block">
							<Item key={index} onClick={item.handleItemClick} disabled={item.disabled}>
								<div
									data-e2e={generateE2eId('chat.message_action_modal.button.base')}
									className={`mz-hover flex justify-between items-center gap-4 w-full font-['gg_sans','Noto_Sans',sans-serif] text-sm font-medium ${MENU_ROW_HEIGHT_CLASS} text-theme-primary text-theme-primary-hover group/mzi`}
								>
									<span>{t('quickMenus')}</span>
									<span>
										<MezonIcon
											icon={MzIcons16.mzChevronRight}
											className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
										/>
									</span>
								</div>
							</Item>
						</div>
					</Dropdown>
				);
			} else if (!labelQuickMenus) {
				const isCreateThreadItem = item.id === 'createThread';
				const threadIconHoverClass = isCreateThreadItem
					? '[--thread-fill-1:var(--mz-icon)] hover:[--thread-fill-1:var(--mz-icon-selected)]'
					: '';

				elements.push(
					<Item
						key={item.label}
						onClick={item.handleItemClick}
						disabled={item.disabled}
						onMouseEnter={() => {
							if (lableItemWarning) {
								setWarningStatus('#f67e882a');
							} else {
								setWarningStatus('var(--bg-item-hover)');
							}
						}}
						onMouseLeave={() => {
							setWarningStatus('var(--bg-item-hover)');
						}}
					>
						<div
							data-e2e={generateE2eId('chat.message_action_modal.button.base')}
							className={`mz-hover flex justify-between items-center gap-4 w-full font-['gg_sans','Noto_Sans',sans-serif] text-sm font-medium ${MENU_ROW_HEIGHT_CLASS} ${lableItemWarning ? ' text-[#E13542]  ' : 'text-theme-primary text-theme-primary-hover'} ${threadIconHoverClass} group/mzi`}
						>
							<span>{item.label}</span>
							<span>
								{isCreateThreadItem ? <MezonIcon icon={MzIcons16.mzThread} className="text-[var(--thread-fill-1)]" /> : item.icon}
							</span>
						</div>
					</Item>
				);
			}

			if (item.hasSubmenu)
				elements.push(
					<Submenu label={item.label}>
						{item.subMenuItems?.map((subMenuItem) => (
							<Item key={subMenuItem.id} onClick={subMenuItem.handleItemClick} disabled={subMenuItem.disabled}>
								{subMenuItem.label}
							</Item>
						))}
					</Submenu>
				);
		}
		return elements;
	}, [items, isTopic, message, shouldShowQuickMenu, dropdownQuickMenus, isCallLogMessage, t]);

	return createPortal(
		<>
			<style>
				{`
					.contexify_submenu {
						padding: 0 !important;
						max-height: 80vh !important;
						overflow-y: auto !important;
						min-width: 200px !important;
						width: auto !important;
					}
					.contexify_submenu .contexify_itemContent {
						padding: 0 !important;
						width: 100% !important;
					}
					.rc-dropdown  {
						margin-left: 15px !important;
					}
					.contexify > .contexify_item + .contexify_item {
						margin-top: 1px;
					}
					.contexify {
						max-width: calc(100vw - 10px) !important;
						min-width: 230px !important;
						overflow: visible !important;
					}
					@media (min-width: 501px) {
						.contexify {
							width: auto !important;
							max-height: calc(100vh - 96px) !important;
							overflow-y: auto !important;
						}
					}
					@media (max-width: 500px) {
						.contexify {
							width: 100% !important;
							max-width: 500px !important;
							max-height: 80vh !important;
							overflow-y: auto !important;
						}
					}
				`}
			</style>
			<Menu
				onVisibilityChange={onVisibilityChange}
				id={menuId}
				style={className}
				className="custom-contexify-menu rounded-lg text-theme-primary text-theme-primary-hover border-theme-primary thread-scroll"
			>
				{checkPos && !message?.isError && (
					<div className="flex gap-1 mb-1">
						{firstFourElements
							.filter((emoji) => !!emoji.id)
							.map((emoji) => (
								<ReactionItem
									key={emoji.id}
									emojiShortCode={emoji.shortname || ''}
									emojiId={emoji.id || ''}
									messageId={messageId}
									isOption={false}
									message={message}
									isTopic={!!isTopic}
									className={`flex-1 ${MENU_ROW_HEIGHT_CLASS} flex items-center justify-center rounded-md bg-item-theme bg-item-hover cursor-pointer`}
								/>
							))}
						{addReactionItem && (
							<Item
								className="flex-1 rounded-md bg-item-theme"
								onClick={addReactionItem.handleItemClick}
								disabled={addReactionItem.disabled}
								aria-label={addReactionItem.label}
							>
								<div
									data-e2e={generateE2eId('chat.message_action_modal.button.base')}
									className={`${MENU_ROW_HEIGHT_CLASS} w-full flex items-center justify-center text-theme-primary group/mzi`}
								>
									<MezonIcon
										icon={MzIcons16.mzPlus}
										className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
									/>
								</div>
							</Item>
						)}
					</div>
				)}
				{children}
			</Menu>
		</>,
		document.body
	) as React.ReactNode;
}
