import { useFriends, useMenu } from '@mezon/core';
import type { FriendsEntity, requestAddFriendParam } from '@mezon/store';
import {
	EStateFriend,
	channelsActions,
	friendsActions,
	selectApiOrderedDirectMessages,
	selectBlockedUsers,
	selectCloseMenu,
	selectCurrentTabStatus,
	selectCurrentUserId,
	selectOrderedDirectMessages,
	selectStatusMenu,
	useAppDispatch
} from '@mezon/store';
import { Button, Image, InputField, MezonIcon, MzIcons16, MzIcons20, MzIcons24 } from '@mezon/ui';
import { EUserStatus, createImgproxyUrl, generateE2eId } from '@mezon/utils';
import type { ChangeEvent } from 'react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useDebouncedCallback } from 'use-debounce';
import ActivityList from './ActivityList';
import FriendSort from './FriendSort';
import FriendList from './FriendsList';
import type { FriendListRow, FriendSortOrder } from './friendSorting';
import { buildFriendRows, getDmFriendIds } from './friendSorting';

const SEARCH_DEBOUNCE_MS = 180;

type FriendSearchInputProps = {
	initialValue: string;
	onSearchChange: (value: string) => void;
	placeholder: string;
	clearLabel: string;
};

const FriendSearchInput = memo(({ initialValue, onSearchChange, placeholder, clearLabel }: FriendSearchInputProps) => {
	const [inputValue, setInputValue] = useState(initialValue);
	const applySearch = useDebouncedCallback(onSearchChange, SEARCH_DEBOUNCE_MS);

	const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
		const nextValue = e.target.value;
		setInputValue(nextValue);
		applySearch(nextValue);
	};

	const handleClear = () => {
		setInputValue('');
		applySearch.cancel();
		onSearchChange('');
	};

	return (
		<div className="relative flex-1 min-w-0 mb-6">
			<InputField
				type="text"
				value={inputValue}
				onChange={handleInputChange}
				placeholder={placeholder}
				needOutline={true}
				className={`py-[10px] rounded-lg border-theme-primary bg-input-secondary placeholder:text-[var(--text-muted)] text-[16px] font-normal h-[44px] focus:border-[var(--border-focus)] ${inputValue ? 'pr-20' : 'pr-12'}`}
				data-e2e={generateE2eId('friend_page.input.search')}
			/>
			{Boolean(inputValue) && (
				<button
					type="button"
					className="absolute top-1/2 -translate-y-1/2 right-11 text-theme-primary cursor-pointer select-none text-[22px] w-7 h-7 flex items-center justify-center rounded leading-none hover:text-[var(--mz-danger)] transition-colors"
					onClick={handleClear}
					aria-label={clearLabel}
					title={clearLabel}
				>
					×
				</button>
			)}
			<div className="pointer-events-none absolute top-1/2 -translate-y-1/2 right-4 text-theme-primary flex items-center">
				<MezonIcon icon={MzIcons20.mzSearch} className="text-[var(--mz-icon)]" />
			</div>
		</div>
	);
});

const FriendsPage = () => {
	const { t } = useTranslation('friendsPage');
	const dispatch = useAppDispatch();
	const tabData = [
		{ title: t('tabs.all'), value: 'all' },
		{ title: t('tabs.online'), value: 'online' },
		{ title: t('tabs.pending'), value: 'pending' },
		{ title: t('tabs.block'), value: 'block' }
	];

	const getTranslatedTabName = (tabValue: string) => {
		const tab = tabData.find((tab) => tab.value === tabValue);
		return tab ? tab.title.toUpperCase() : tabValue.toUpperCase();
	};
	const { friends, quantityPendingRequest, addFriend, acceptFriend, isAddingFriend } = useFriends();
	const [isAlreadyFriend, setIsAlreadyFriend] = useState<boolean | null>(null);
	const [openModalAddFriend, setOpenModalAddFriend] = useState(false);
	const [textSearch, setTextSearch] = useState('');
	const [isInvalidInput, setIsInvalidInput] = useState(false);
	const [isBlockedUser, setIsBlockedUser] = useState(false);
	const currentTabStatus = useSelector(selectCurrentTabStatus);
	const blockedUsers = useSelector(selectBlockedUsers);
	const [sortOrder, setSortOrder] = useState<FriendSortOrder>('recent');
	const directMessages = useSelector(selectOrderedDirectMessages);
	const apiDirectMessages = useSelector(selectApiOrderedDirectMessages);
	const currentUserId = useSelector(selectCurrentUserId);
	const recentFriendIds = useMemo(() => getDmFriendIds(directMessages, currentUserId), [directMessages, currentUserId]);
	const dmFriendIds = useMemo(() => getDmFriendIds(apiDirectMessages, currentUserId), [apiDirectMessages, currentUserId]);

	const handleChangeTab = (valueTab: string) => {
		dispatch(friendsActions.changeCurrentStatusTab(valueTab));
		setOpenModalAddFriend(false);
	};

	const handleOpenRequestFriend = () => {
		setOpenModalAddFriend(true);
	};

	const [requestAddFriend, setRequestAddFriend] = useState<requestAddFriendParam>({
		usernames: '',
		ids: ''
	});

	useEffect(() => {
		dispatch(channelsActions.setCurrentChannelId({ clanId: '0', channelId: '' }));
	}, [dispatch]);

	const handleChange = (key: string, value: string) => {
		const limitedValue = (value || '').slice(0, 40);
		const isValidInput = limitedValue.length > 0 && /^[\p{L}0-9+_.-]+$/u.test(limitedValue);

		setIsInvalidInput(!isValidInput && value !== '');

		switch (key) {
			case 'username':
				if (limitedValue) {
					setRequestAddFriend({ ...requestAddFriend, usernames: limitedValue });
					const blocked = blockedUsers.some((u) => u.user?.username === limitedValue);
					setIsBlockedUser(blocked);
				} else {
					setRequestAddFriend({ ...requestAddFriend, usernames: '' });
					setIsBlockedUser(false);
				}
				break;
			case 'id':
				setRequestAddFriend({ ...requestAddFriend, ids: value });
				break;
			default:
				return;
		}
		setIsAlreadyFriend(null);
	};

	const resetField = () => {
		setRequestAddFriend({
			usernames: '',
			ids: ''
		});
		setIsInvalidInput(false);
		setIsAlreadyFriend(null);
		setIsBlockedUser(false);
	};

	const handleAddFriend = async () => {
		const rawUsernames = requestAddFriend?.usernames;
		const username = (Array.isArray(rawUsernames) ? rawUsernames[0] : rawUsernames)?.trim().toLowerCase();
		if (!username || isInvalidInput) return;

		const isBlocked = blockedUsers.some((u) => u.user?.username === requestAddFriend.usernames);
		if (isBlocked) {
			setIsBlockedUser(true);
			return;
		}

		const friend = friends?.find((u) => u?.user?.username?.toLowerCase() === username.toLowerCase());

		if (friend) {
			if (friend.state === EStateFriend.MY_PENDING) {
				await acceptFriend(friend.user?.username || '', friend.user?.id || '');
			} else {
				setIsAlreadyFriend(friend.state === EStateFriend.OTHER_PENDING);
			}
			return;
		}

		const payload: requestAddFriendParam =
			requestAddFriend.ids && requestAddFriend.ids.length > 0 ? { ids: requestAddFriend.ids } : { usernames: requestAddFriend.usernames };

		await addFriend(payload);
		resetField();
	};

	const filterStatus = useCallback(
		(listFriends: FriendsEntity[]) => {
			switch (currentTabStatus) {
				case 'online':
					return listFriends.filter((item) => item.state === 0 && item.user?.online && item.user?.status !== EUserStatus.INVISIBLE);
				case 'all':
					return listFriends.filter((item) => item.state === 0);
				case 'pending':
					return listFriends.filter((item) => item.state === 1 || item.state === 2);
				case 'block':
					return blockedUsers;
				default:
					return listFriends;
			}
		},
		[blockedUsers, currentTabStatus]
	);

	const isSortableTab = currentTabStatus === 'all' || currentTabStatus === 'online';

	const listFriendFilter = useMemo(() => {
		return filterStatus(friends).filter((obj) => {
			const normalizedUsername = (obj.user?.username || '').toLowerCase();
			const normalizedDisplayName = (obj.user?.display_name || '').toLowerCase();
			const normalizedSearchText = textSearch.toLowerCase();

			return normalizedUsername.includes(normalizedSearchText) || normalizedDisplayName.includes(normalizedSearchText);
		});
	}, [filterStatus, friends, textSearch]);

	const friendRows = useMemo(() => {
		if (isSortableTab) {
			return buildFriendRows({
				friends: listFriendFilter,
				sortOrder,
				dmFriendIds,
				recentFriendIds,
				withRecentLayer: !textSearch.trim()
			});
		}

		return [...listFriendFilter]
			.sort((start, next) => {
				if (currentTabStatus === 'pending') {
					return (next?.state || 0) - (start?.state || 0);
				}
				const nameStart = (start.user?.display_name || start.user?.username) ?? '';
				const nameNext = (next.user?.display_name || next.user?.username) ?? '';
				return nameStart.localeCompare(nameNext);
			})
			.map((friend): FriendListRow => ({ type: 'friend', friend }));
	}, [currentTabStatus, dmFriendIds, isSortableTab, listFriendFilter, recentFriendIds, sortOrder, textSearch]);

	const getEmptyStateMessage = (tab: string) => {
		if (textSearch.trim()) {
			switch (tab) {
				case 'all':
					return t('statusTapSearchFriends.all');
				case 'online':
					return t('statusTapSearchFriends.online');
				case 'pending':
					return t('statusTapSearchFriends.pending');
				case 'block':
					return t('statusTapSearchFriends.block');
				default:
					return t('statusTapSearchFriends.all');
			}
		}
		switch (tab) {
			case 'all':
				return t('statusTapListFriends.all');
			case 'online':
				return t('statusTapListFriends.online');
			case 'pending':
				return t('statusTapListFriends.pending');
			case 'block':
				return t('statusTapListFriends.block');
			default:
				return t('statusTapListFriends.all');
		}
	};

	const { setStatusMenu } = useMenu();
	const closeMenu = useSelector(selectCloseMenu);
	const statusMenu = useSelector(selectStatusMenu);

	const closeMenuMobile = closeMenu && !statusMenu;
	const hasAddFriendError = isAlreadyFriend !== null || isInvalidInput || isBlockedUser;
	return (
		<div className="mz-chat-island flex flex-col flex-1 shrink min-w-0 h-[100%]">
			<div className="flex min-w-0 items-center bg-theme-chat px-6 justify-start h-heightHeader border-b-theme-primary">
				{closeMenuMobile && (
					<button type="button" className="text-theme-primary flex items-center justify-center" onClick={() => setStatusMenu(true)}>
						<MezonIcon icon={MzIcons24.mzMenu} className="text-[var(--mz-icon)]" />
					</button>
				)}
				<div className={`gap-3 flex items-center h-full py-1.5 px-1 -mx-1 overflow-x-auto hide-scrollbar ${closeMenuMobile ? 'ml-7' : ''}`}>
					<div className="flex flex-row gap-2 items-center text-theme-primary-active font-medium shrink-0">
						<MezonIcon icon={MzIcons20.mzFriends} className="text-[var(--mz-icon-selected)]" />
						{t('friends')}
					</div>
					<div className="flex flex-row gap-2 items-center text-theme-primary shrink-0">
						<MezonIcon icon={MzIcons16.mzDot} className="text-[var(--mz-icon)]" />
					</div>
					<div className="flex flex-row gap-4 pr-4 items-center">
						{tabData.map((tab) => {
							const isTabActive = currentTabStatus === tab.value && !openModalAddFriend;
							return (
								<div key={tab.value} className="relative flex items-center justify-center">
									<button
										type="button"
										data-mz-active={isTabActive ? 'true' : undefined}
										className={`whitespace-nowrap px-3 py-1.5 font-medium rounded-lg border transition-colors ${isTabActive ? '[background:var(--bg-active-button)] text-theme-primary-active border-color-primary' : 'border-transparent text-theme-primary text-theme-primary-hover bg-item-hover'} ${tab.value === 'pending' && quantityPendingRequest !== 0 ? 'pr-[34px]' : ''}`}
										onClick={() => handleChangeTab(tab.value)}
										data-e2e={generateE2eId(`friend_page.tab`)}
									>
										{tab.title}
									</button>
									{tab.value === 'pending' && quantityPendingRequest !== 0 && (
										<div
											className="pointer-events-none absolute top-1/2 -translate-y-1/2 right-2 grid place-items-center min-w-[20px] h-[20px] px-1 rounded-full bg-[var(--mz-danger-solid,#da373c)] text-[var(--mz-on-danger-solid,#ffffff)] text-[10px] font-semibold leading-none"
											data-e2e={generateE2eId('badge.friend_pending')}
										>
											{quantityPendingRequest}
										</div>
									)}
								</div>
							);
						})}
					</div>
					<Button
						type="button"
						onClick={handleOpenRequestFriend}
						className={`whitespace-nowrap normal-case px-3 py-1.5 rounded-lg font-medium border ${openModalAddFriend ? 'cursor-not-allowed button-add-friend-active [background:var(--bg-button-add-friend-active)] border-color-primary' : 'border-transparent btn-primary btn-primary-hover'}`}
					>
						{t('addFriend')}
					</Button>
				</div>
			</div>
			<div className={`contain-strict flex-1 flex w-full h-full `}>
				<div className=" flex-1 flex flex-col bg-theme-chat">
					{!openModalAddFriend && (
						<>
							<div className="flex flex-col text-theme-primary px-8 pt-6">
								<div className="flex gap-3 items-start">
									<FriendSearchInput
										initialValue={textSearch}
										onSearchChange={setTextSearch}
										placeholder={t('search')}
										clearLabel={t('clearSearch')}
									/>
									{isSortableTab && <FriendSort value={sortOrder} onChange={setSortOrder} />}
								</div>
								<span className="text-[14px]  mb-4 font-bold px-[14px]">
									{getTranslatedTabName(currentTabStatus)} - {listFriendFilter.length}
								</span>
							</div>
							<div className="px-8 overflow-hidden flex flex-1 pb-4">
								{listFriendFilter.length > 0 ? (
									<FriendList rows={friendRows} />
								) : (
									<div className="flex w-full text-theme-primary flex-col items-center justify-center h-full">
										<div className="flex w-2/3 text-center justify-center mb-[120px]">
											{getEmptyStateMessage(currentTabStatus)}
										</div>
									</div>
								)}
							</div>
						</>
					)}
					{openModalAddFriend && (
						<div className="p-8">
							<div className="w-full flex flex-col gap-3 border-b-theme-primary">
								<span className="font-[700] text-theme-primary-active">{t('addFriendModal.title')}</span>
								<span className="font-[400] text-theme-primary text-[14px]">{t('addFriendModal.description')}</span>
								<div className="relative group">
									<InputField
										onChange={(e) => handleChange('username', e.target.value)}
										onKeyDown={(e) => {
											if (e.key === 'Enter' && requestAddFriend.usernames?.length) {
												handleAddFriend();
											}
										}}
										type="text"
										className={`mb-2 bg-input-secondary placeholder:text-[var(--text-muted)] rounded-lg mt-1 py-3 pr-[96px] md:pr-[148px] ${hasAddFriendError ? 'border border-[var(--mz-danger)]' : 'border-theme-primary focus:border-[var(--border-focus)]'}`}
										value={requestAddFriend.usernames}
										placeholder={t('addFriendModal.placeholder')}
										needOutline={true}
										data-e2e={generateE2eId('friend_page.input.add_friend')}
									/>
									{isAlreadyFriend !== null && (
										<div className="text-[var(--mz-danger)] text-[14px] pb-5" data-e2e={generateE2eId('friend_page.input.error')}>
											{isAlreadyFriend ? t('addFriendModal.waitAccept') : t('addFriendModal.alreadyFriends')}
										</div>
									)}
									{isInvalidInput && (
										<div className="text-[var(--mz-danger)] text-[14px] pb-5" data-e2e={generateE2eId('friend_page.input.error')}>
											{t('addFriendModal.invalidInput')}
										</div>
									)}
									{isBlockedUser && (
										<div className="text-[var(--mz-danger)] text-[14px] pb-5" data-e2e={generateE2eId('friend_page.input.error')}>
											{t('addFriendModal.blockedUser')}
										</div>
									)}
									<Button
										className="absolute normal-case btn-primary btn-primary-hover rounded-lg px-3 top-3 right-2 text-[14px] py-[5px] min-w-[80px] md:min-w-[130px]"
										disabled={
											!requestAddFriend.usernames?.length ||
											isInvalidInput ||
											isBlockedUser ||
											isAlreadyFriend !== null ||
											isAddingFriend
										}
										onClick={handleAddFriend}
										data-e2e={generateE2eId('friend_page.button.send_friend_request')}
									>
										<span className="hidden md:inline">{t('addFriendModal.sendRequest')}</span>
										<span className="md:hidden">{t('addFriendModal.add')}</span>
									</Button>
								</div>
							</div>
							<div className="flex flex-col items-center gap-7">
								<Image
									src={createImgproxyUrl('https://cdn.komu.vn/landing-page-mezon/addfriends.webp', {
										width: 0,
										height: 0,
										resizeType: 'force'
									})}
									width={100}
									height={100}
									className="object-cover w-[646px] opacity-45"
								/>
								<div className="text-theme-primary">{t('addFriendModal.waitingMessage')}</div>
							</div>
						</div>
					)}
				</div>
				<div className="contain-strict w-[416px] max-w-2/5 lg:flex hidden bg-active-friend-list border-left-theme-primary">
					<ActivityList listFriend={friends} />
				</div>
			</div>
		</div>
	);
};

export default memo(FriendsPage);
