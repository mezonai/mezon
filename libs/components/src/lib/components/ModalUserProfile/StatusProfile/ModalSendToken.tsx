import type { FriendsEntity, ISendTokenDetailType } from '@mezon/store';
import { selectAllCtrlK, selectAllFriends, selectWalletDetail, useAppDispatch, userChannelsActions } from '@mezon/store';
import { useMezon } from '@mezon/transport';
import { ButtonLoading, Input, MezonIcon, MzIcons20 } from '@mezon/ui';
import type { SearchItemProps } from '@mezon/utils';
import { compareBigInt, createImgproxyUrl, formatNumber, generateE2eId } from '@mezon/utils';
import Dropdown from 'rc-dropdown';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useDebouncedCallback } from 'use-debounce';
import { AvatarImage, ModalLayout } from '../../../components';
import { ProNameBadge, UserAvatarFrame } from '../../ProfileBadges';
import { presetReceiver } from './presetReceiver';

type ModalSendTokenProps = {
	onClose: () => void;
	token: number;
	setToken: (token: number) => void;
	setSelectedUserId: (id: string) => void;
	handleSaveSendToken: (id?: string, username?: string, avatar?: string, display_name?: string) => void;
	setNote: (note: string) => void;
	error: string | null;
	userSearchError: string | null;
	userId: string;
	selectedUserId: string;
	note: string;
	sendTokenInputsState: {
		isSendTokenInputDisabled: boolean;
		isUserSelectionDisabled: boolean;
	};
	infoSendToken?: ISendTokenDetailType | null;
	isButtonDisabled: boolean;
};

type User = {
	id: string;
	username: string;
	avatar_url: string;
	search_key?: string;
	display_name?: string;
};

const ModalSendToken = ({
	onClose,
	token,
	setToken,
	setSelectedUserId,
	handleSaveSendToken,
	setNote,
	error,
	userSearchError,
	userId,
	selectedUserId,
	note,
	sendTokenInputsState,
	infoSendToken,
	isButtonDisabled
}: ModalSendTokenProps) => {
	const { t, i18n } = useTranslation(['userProfile', 'message'], { keyPrefix: 'statusProfile.sendTokenModal' });
	const friends = useSelector(selectAllFriends);
	const walletDetail = useSelector(selectWalletDetail);
	const { mmnRef } = useMezon();
	const searchCtrlK = useSelector(selectAllCtrlK);
	const [searchTerm, setSearchTerm] = useState(infoSendToken?.receiver_name || '');
	const [isDropdownOpen, setIsDropdownOpen] = useState(false);
	const [tokenNumber, setTokenNumber] = useState('');
	const [noteSendToken, setNoteSendToken] = useState(note || '');
	const dispatch = useAppDispatch();
	const mmnClient = mmnRef.current;
	const isValidToken = Number.isSafeInteger(token) && token > 0;
	const walletBalanceError =
		isValidToken && mmnClient && compareBigInt(walletDetail?.balance || '0', mmnClient.scaleAmountToDecimals(token)) < 0
			? t('errors.exceedWalletBalance')
			: null;
	const isSendDisabled = isButtonDisabled || !selectedUserId || !isValidToken || !mmnClient || !!walletBalanceError;

	useEffect(() => {
		return () => {
			setSearchTerm('');
			setToken(0);
		};
	}, [setToken]);

	const searchAbortRef = useRef<AbortController | null>(null);

	useEffect(() => {
		return () => {
			searchAbortRef.current?.abort();
		};
	}, []);

	const handleChangeSearchTerm = (e: React.ChangeEvent<HTMLInputElement>) => {
		const value = e.target.value;
		setSearchTerm(value);
		setSelectedUserId('');
		setIsDropdownOpen(true);
		searchAbortRef.current?.abort();
		debouncedSearch(value);
	};
	const debouncedSearch = useDebouncedCallback((value: string) => {
		searchAbortRef.current?.abort();
		const controller = new AbortController();
		searchAbortRef.current = controller;
		dispatch(userChannelsActions.fetchSearchCtrlK({ textSearch: `${value}`, signal: controller.signal }));
	}, 500);
	const handleSelectUser = useCallback(
		(id: string, name: string) => {
			setSearchTerm(name);
			setIsDropdownOpen(false);
			setSelectedUserId(id);
			if (amountRef.current) {
				amountRef.current.focus();
			}
		},
		[setSelectedUserId]
	);

	const handleChangeSendToken = (e: React.ChangeEvent<HTMLInputElement>) => {
		const rawValue = e.target.value;
		const cleanedValue = rawValue.replace(/[^0-9]/g, '');
		const numericValue = Number(cleanedValue);

		setTokenNumber(formatNumber(numericValue, i18n.language === 'vi' ? 'vi-VN' : 'en-US'));
		setToken(numericValue);
	};

	const handleChangeNote = (e: React.ChangeEvent<HTMLInputElement>) => {
		const value = e.target.value;
		setNote(value);
		setNoteSendToken(value);
	};

	const mergeUniqueUsers = (usersClan: SearchItemProps[], directMessages: FriendsEntity[]) => {
		const userMap: Map<string, User> = new Map();
		directMessages.forEach((itemDM: FriendsEntity) => {
			const userId = itemDM?.user?.id ?? '';
			if (userId && itemDM.user?.username && !userMap.has(userId)) {
				userMap.set(userId, {
					id: userId,
					username: itemDM?.user?.username ?? '',
					avatar_url: itemDM?.user?.avatar_url ?? '',
					display_name: (itemDM?.user?.display_name || itemDM?.user?.username) ?? ''
				});
			}
		});

		usersClan.forEach((user: SearchItemProps) => {
			const userId = user?.idDM ?? '';
			if (userId && !userMap.has(userId)) {
				userMap.set(userId, {
					id: userId,
					username: user?.subText ?? '',
					avatar_url: user?.avatarUser ?? '',
					display_name: (user?.prioritizeName || user?.displayName) ?? ''
				});
			}
		});

		return Array.from(userMap.values());
	};

	const mergedUsers = useMemo(() => mergeUniqueUsers(searchCtrlK, friends), [searchCtrlK, friends]);

	const filteredUsers = useMemo(
		() =>
			mergedUsers.filter((user) =>
				searchTerm.length === 0
					? user.id !== userId
					: (user.username?.toLowerCase().includes(searchTerm.toLowerCase()) ||
							user.search_key?.toLowerCase().includes(searchTerm.toLowerCase()) ||
							user.display_name?.toLowerCase().includes(searchTerm.toLowerCase())) &&
						user.id !== userId
			),
		[mergedUsers, searchTerm, userId]
	);

	const dropdownMenu = useMemo(
		() => (
			<div className="bg-theme-surface rounded-xl shadow-lg max-h-48 overflow-y-auto thread-scroll text-theme-primary w-full">
				{filteredUsers.length > 0 ? (
					filteredUsers.map((user) => (
						<div
							key={user.id}
							onClick={() => handleSelectUser(user.id, user.username)}
							className="flex items-center gap-3 p-3 bg-item-theme-hover cursor-pointer transition-colors h-12 w-full min-w-0"
							data-e2e={generateE2eId('send_token.modal.send.select.item')}
						>
							<UserAvatarFrame userId={user.id}>
								<AvatarImage
									alt={user?.username ?? ''}
									username={user?.username ?? ''}
									srcImgProxy={createImgproxyUrl(user.avatar_url ?? '', { width: 100, height: 100, resizeType: 'fill-down' })}
									src={user.avatar_url}
									className="w-8 h-8 flex-shrink-0"
									classNameText="text-xs w-8 h-8"
								/>
							</UserAvatarFrame>
							<div className="flex items-center flex-1 min-w-0">
								<span className="font-medium truncate">{user.username}</span>
								<ProNameBadge userId={user.id} className="ml-1" />
							</div>
						</div>
					))
				) : (
					<div className="p-4 text-center">{t('noUsersFound')}</div>
				)}
			</div>
		),
		[filteredUsers, handleSelectUser, t]
	);

	useEffect(() => {
		const user = filteredUsers.find((user) => user.id === selectedUserId);
		if (user) {
			handleSelectUser(user.id, user.username);
		}

		setTokenNumber(formatNumber(Number(token), i18n.language === 'vi' ? 'vi-VN' : 'en-US'));
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [token, i18n.language]);

	const handleSendToken = () => {
		if (isSendDisabled) return;
		const userData = mergedUsers.find((user) => user.id === selectedUserId) ?? presetReceiver(infoSendToken, selectedUserId);
		handleSaveSendToken(userData?.id, userData?.username, userData?.avatar_url, userData?.display_name);
	};

	const amountRef = useRef<HTMLInputElement | null>(null);

	return (
		<ModalLayout onClose={onClose}>
			<div className="bg-theme-chat rounded-xl overflow-hidden w-[90%] md:w-[480px]">
				<div className="flex items-center justify-between p-6 border-b dark:border-gray-700 border-gray-200">
					<div className="flex items-center gap-3">
						<div className="w-10 h-10 rounded-full btn-primary text-theme-primary-hover flex items-center justify-center">
							<MezonIcon icon={MzIcons20.mzCoin} />
						</div>
						<div>
							<h1 className="text-theme-primary text-lg font-semibold">{t('title')}</h1>
							<p className="text-theme-secondary">{t('description')}</p>
						</div>
					</div>
					<button
						onClick={onClose}
						className="text-theme-primary text-theme-primary-hover transition-colors group/mzi"
						data-e2e={generateE2eId('send_token.modal.send.button.close')}
					>
						<MezonIcon icon={MzIcons20.mzClose} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
					</button>
				</div>

				<div className="p-6 space-y-6 border-t-theme-primary">
					{/* ALWAYS SHOW SEND TOKEN UI */}
					<div className="space-y-3">
						<p className="text-theme-primary  text-sm font-medium flex items-center gap-2">{t('fields.to')}</p>
						<div className="relative">
							<Dropdown
								overlay={dropdownMenu}
								trigger={['click']}
								placement="bottomLeft"
								visible={isDropdownOpen}
								onVisibleChange={(visible) => setIsDropdownOpen(visible)}
								minOverlayWidthMatchTrigger={true}
								overlayStyle={{ maxWidth: 'calc(100vw - 32px)' }}
							>
								<input
									type="text"
									placeholder={t('placeholders.searchUsers')}
									className="w-full h-12 px-4 pr-10 bg-input-theme border-theme-primary rounded-xl outline-none focus:ring-2 transition-all text-base"
									value={searchTerm}
									onClick={() => setIsDropdownOpen(true)}
									onChange={handleChangeSearchTerm}
									disabled={sendTokenInputsState.isUserSelectionDisabled}
									autoFocus={!searchTerm}
									data-e2e={generateE2eId('send_token.modal.send.input.search_user')}
								/>
							</Dropdown>
							{userSearchError && <p className="text-red-500 text-sm mt-2">{userSearchError}</p>}
						</div>
					</div>

					<div className="space-y-3">
						<p className="text-theme-primary  text-sm font-medium">{t('fields.amount')}</p>
						<div className="relative">
							<input
								ref={amountRef}
								type="text"
								value={tokenNumber}
								className="w-full h-12 px-4 bg-input-theme border-theme-primary rounded-xl outline-none focus:ring-2 transition-all pr-20 text-base"
								placeholder={t('placeholders.amountPlaceholder')}
								onChange={handleChangeSendToken}
								disabled={sendTokenInputsState.isSendTokenInputDisabled}
								data-e2e={generateE2eId('send_token.modal.send.input.amount')}
							/>
							<span className="absolute right-4 top-1/2 transform -translate-y-1/2 text-theme-primary font-medium">
								{t('currency')}
							</span>
						</div>
						{error && <p className="text-red-500 text-sm">{error}</p>}
						{walletBalanceError && <p className="text-red-500 text-sm">{walletBalanceError}</p>}
					</div>

					<div className="space-y-3">
						<p className="text-theme-primary text-sm font-medium">{t('fields.note')}</p>
						<Input
							type="text"
							defaultValue={noteSendToken}
							className="w-full h-12 px-4 bg-input-theme border-theme-primary rounded-xl outline-none focus:ring-2 transition-all pr-10 text-base"
							placeholder={t('placeholders.notePlaceholder')}
							onChange={handleChangeNote}
							data-e2e={generateE2eId('send_token.modal.send.input.note')}
						/>
					</div>
				</div>

				<div className="p-6 border-t-theme-primary flex gap-3">
					<button
						className="flex-1 h-12 px-4 rounded-xl text-theme-primary bg-item-theme-hover border-theme-primary font-medium transition-all"
						type="button"
						onClick={onClose}
						data-e2e={generateE2eId('send_token.modal.send.button.cancel')}
					>
						{t('buttons.cancel')}
					</button>

					<ButtonLoading
						className="flex-1 h-12 px-4 rounded-xl bg-indigo-500 hover:bg-indigo-600 hover:text-white text-white font-medium"
						onClick={handleSendToken}
						disabled={isSendDisabled}
						label={t('buttons.sendTokens')}
						data-e2e={generateE2eId('send_token.modal.send.button.send')}
					/>
				</div>
			</div>
		</ModalLayout>
	);
};

export default ModalSendToken;
