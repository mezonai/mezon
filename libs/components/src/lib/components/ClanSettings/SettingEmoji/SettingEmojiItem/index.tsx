import { usePermissionChecker } from '@mezon/core';
import {
	emojiSuggestionActions,
	selectCurrentClanId,
	selectCurrentUserId,
	selectMemberClanByUserId,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { EPermission, MAX_FILE_NAME_EMOJI, createImgproxyUrl, generateE2eId, getSrcEmoji } from '@mezon/utils';
import type { ClanEmoji, MezonUpdateClanEmojiByIdBody } from 'mezon-js';
import type { ChangeEvent } from 'react';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import ModalConfirm from '../../../ModalConfirm';
import { ProNameBadge, UserAvatarFrame } from '../../../ProfileBadges';

type SettingEmojiItemProp = {
	emoji: ClanEmoji;
	onUpdateEmoji: (emoji: ClanEmoji) => void;
};

const SettingEmojiItem = ({ emoji, onUpdateEmoji: _onUpdateEmoji }: SettingEmojiItemProp) => {
	const { t } = useTranslation('clanEmojiSetting');
	const inputRef = useRef<HTMLInputElement>(null);
	const isUpdatingRef = useRef<boolean>(false);
	const [showDelete, setShowDelete] = useState<boolean>(false);
	const dispatch = useAppDispatch();
	const clanId = useSelector(selectCurrentClanId);
	const [nameEmoji, setNameEmoji] = useState<string>(emoji.shortname?.slice(1, -1) || '');
	const [originalNameEmoji] = useState<string>(emoji.shortname?.slice(1, -1) || '');
	const [isInputFocused, setIsInputFocused] = useState<boolean>(false);
	const dataAuthor = useAppSelector((state) => selectMemberClanByUserId(state, emoji.creator_id ?? ''));
	const [hasManageClanPermission] = usePermissionChecker([EPermission.manageClan]);
	const currentUserId = useAppSelector(selectCurrentUserId);
	const hasDeleteOrEditPermission = useMemo(() => {
		return hasManageClanPermission || currentUserId === emoji.creator_id;
	}, [hasManageClanPermission, currentUserId, emoji.creator_id]);

	const handleDelete = async () => {
		closeDeleteModal();
		const result = await dispatch(
			emojiSuggestionActions.deleteEmojiSetting({ emoji, clan_id: clanId as string, label: emoji.shortname as string })
		);
		if (emojiSuggestionActions.deleteEmojiSetting.fulfilled.match(result)) {
			toast.success(t('deleteModal.success', { name: emoji.shortname }));
		}
	};
	const [openDeleteModal, closeDeleteModal] = useModal(
		() => (
			<ModalConfirm
				handleCancel={closeDeleteModal}
				handleConfirm={handleDelete}
				title={t('deleteModal.title')}
				buttonName={t('emojiList.delete')}
				message={t('deleteModal.message', { name: emoji.shortname })}
			/>
		),
		[emoji, clanId]
	);
	const handleOnMouseLeave = () => {
		setShowDelete(false);
	};

	const handleHoverEmoji = () => {
		setShowDelete(true);
	};
	const handleChangeEmojiName = (e: ChangeEvent<HTMLInputElement>) => {
		setNameEmoji(e.target.value.replace(/\s/g, ''));
	};

	const handleUpdateEmoji = async () => {
		const cleanName = nameEmoji.replace(/\s/g, '');
		const cleanOriginalName = originalNameEmoji.replace(/\s/g, '');
		if (cleanName !== emoji.shortname && cleanName !== '' && cleanName !== cleanOriginalName) {
			const request: MezonUpdateClanEmojiByIdBody = {
				source: emoji.src || '',
				shortname: `:${cleanName}:`,
				clan_id: clanId as string,
				id: emoji.id || ''
			};
			try {
				await dispatch(emojiSuggestionActions.updateEmojiSetting({ request, emojiId: emoji.id || '' }));
			} finally {
				isUpdatingRef.current = true;
				inputRef.current?.blur();
			}
		}
	};

	const handleInputBlur = () => {
		setIsInputFocused(false);
		if (isUpdatingRef.current) {
			isUpdatingRef.current = false;
			return;
		}
		const cleanName = nameEmoji.replace(/\s/g, '');
		const cleanOriginalName = originalNameEmoji.replace(/\s/g, '');
		if (!cleanName || nameEmoji === cleanOriginalName) {
			setNameEmoji(originalNameEmoji);
		} else {
			handleUpdateEmoji();
		}
	};
	const avatarUrl = dataAuthor?.clan_avatar || dataAuthor?.user?.avatar_url;
	const handleInputFocus = () => {
		setIsInputFocused(true);
	};
	return (
		<div
			className={'flex flex-row w-full max-w-[700px] pr-5 relative h-[65px]  '}
			onMouseOver={handleHoverEmoji}
			onMouseLeave={handleOnMouseLeave}
			onBlur={handleOnMouseLeave}
		>
			<div className={`w-full h-full flex flex-row gap-1 border-b-theme-primary items-center`}>
				<div className={'w-14 h-8'}>
					<div className={'w-8 h-8 overflow-hidden flex items-center justify-center select-none '}>
						<img className={'w-auto max-h-full object-cover'} src={getSrcEmoji(emoji.id as string)} alt={emoji.shortname} />
					</div>
				</div>

				<div className={'md:flex-1 relative max-md:w-[40%] max-[400px]:w-[30%]'}>
					<div
						className={`h-[26px] hover:border px-1 w-fit max-md:w-full rounded-md flex items-center py-1 ${hasDeleteOrEditPermission ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'} ${isInputFocused ? 'border' : ''}`}
						tabIndex={hasDeleteOrEditPermission ? 0 : -1}
						onClick={() => {
							if (hasDeleteOrEditPermission) {
								inputRef.current?.focus();
							}
						}}
						onKeyDown={(e) => {
							if (hasDeleteOrEditPermission && (e.key === 'Enter' || e.key === ' ')) {
								inputRef.current?.focus();
							}
						}}
					>
						<span>:</span>
						<input
							ref={inputRef}
							className={`bg-transparent max-w-[200px] animate-faded_input h-[26px] top-0 outline-none ${!hasDeleteOrEditPermission ? 'cursor-not-allowed' : ''}`}
							value={nameEmoji}
							onChange={handleChangeEmojiName}
							onFocus={handleInputFocus}
							onBlur={handleInputBlur}
							onKeyDown={(e) => {
								if (hasDeleteOrEditPermission && e.key === 'Enter') {
									const cleanName = nameEmoji.replace(/\s/g, '');
									const cleanOriginalName = originalNameEmoji.replace(/\s/g, '');
									if (!cleanName || nameEmoji === cleanOriginalName) {
										setNameEmoji(originalNameEmoji);
									} else {
										handleUpdateEmoji();
									}
								}
							}}
							maxLength={MAX_FILE_NAME_EMOJI}
							disabled={!hasDeleteOrEditPermission}
							style={{
								width: `${Math.max(nameEmoji.length * 8)}px`
							}}
							data-e2e={generateE2eId('clan_page.settings.emoji.item.name_input')}
						/>
						<span>:</span>
					</div>
				</div>

				<div className={'flex-1 flex items-center gap-[6px]  select-none max-md:min-w-[40%]'}>
					<UserAvatarFrame userId={emoji.creator_id}>
						<div className={'w-6 h-6 rounded-[50%] overflow-hidden flex items-center justify-center'}>
							{avatarUrl ? (
								<img
									className={'w-full h-auto object-cover'}
									src={createImgproxyUrl(avatarUrl, { width: 100, height: 100, resizeType: 'fill-down' })}
									alt="User avatar"
								/>
							) : (
								<div className="w-full h-full bg-bgDisable flex items-center justify-center">
									<MezonIcon icon={MzIcons16.mzUser} className="text-[var(--mz-icon)]" />
								</div>
							)}
						</div>
					</UserAvatarFrame>
					<div className="flex items-center min-w-0">
						<p className={'text-sm h-auto leading-6 truncate'} data-e2e={generateE2eId('clan_page.settings.emoji.item.created_by')}>
							{dataAuthor?.clan_nick || dataAuthor?.user?.username}
						</p>
						<ProNameBadge userId={emoji.creator_id} className="ml-1" />
					</div>
				</div>

				{showDelete && (
					<div className={'absolute text-xs font-bold w-6 top-[-12px] right-[-12px]'}>
						<button
							onClick={openDeleteModal}
							className="border-theme-primary text-red-600 shadow-emoji_item-delete  text-xs font-bold w-6 h-6 flex items-center justify-center rounded-[50%]"
							data-e2e={generateE2eId('clan_page.settings.emoji.item.actions.delete')}
						>
							X
						</button>
					</div>
				)}
			</div>
			{emoji.is_for_sale && <MezonIcon icon={MzIcons16.mzShop} className="absolute top-6 right-6 text-yellow-300" />}
		</div>
	);
};

export default SettingEmojiItem;
