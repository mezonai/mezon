import { useFriends } from '@mezon/core';
import { appActions, selectDmSort, selectOrderedDirectMessageIds, selectPinnedDms, useAppDispatch } from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import { memo, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router-dom';
import CreateMessageGroup from './CreateMessageGroup';
import ListDMChannel from './listDMChannel';

export type ChannelListProps = { className?: string };
export type CategoriesState = Record<string, boolean>;

function DirectMessageList() {
	const { t } = useTranslation('directMessage');
	const dmGroupChatList = useSelector(selectOrderedDirectMessageIds);
	// DM metadata is persisted, so it can prevent redirects while direct messages reload.
	const dmSort = useSelector(selectDmSort);
	const { quantityPendingRequest } = useFriends();
	const pinnedDmIds = useSelector(selectPinnedDms);
	const pinnedDmSet = useMemo(() => new Set(pinnedDmIds), [pinnedDmIds]);
	const { pinnedDMs, unpinnedDMs } = useMemo(() => {
		const pinned: string[] = [];
		const unpinned: string[] = [];

		for (const id of dmGroupChatList) {
			if (pinnedDmSet.has(id)) pinned.push(id);
			else unpinned.push(id);
		}

		return { pinnedDMs: pinned, unpinnedDMs: unpinned };
	}, [dmGroupChatList, pinnedDmSet]);

	return (
		<>
			<div className="mt-5 px-2 py-1">
				<div className="w-full flex flex-row items-center">
					<FriendsButton navigateToFriend={dmSort.length === 0 && dmGroupChatList.length === 0} />
					{quantityPendingRequest > 0 ? (
						<div className="absolute w-[16px] h-[16px] rounded-full bg-colorDanger text-[#fff] font-bold flex items-center justify-center right-[25px]">
							<div className="text-[9px] leading-[9px]">{quantityPendingRequest}</div>
						</div>
					) : null}
				</div>

				{pinnedDMs.length > 0 && (
					<>
						<div className="text-xs font-semibold tracking-wide left-sp text-theme-primary mt-6 flex flex-row items-center w-content justify-between px-2 pb-0 h-5 cursor-default text-theme-primary-hover">
							<p>{t('pinned', 'PINNED')}</p>
						</div>
						<div
							className={`messages-scroll font-medium mt-1 max-h-[215px] overflow-y-auto`}
							data-e2e={generateE2eId('chat.direct_message.pin_list_container')}
						>
							<ListDMChannel listDM={pinnedDMs} isPinnedList />
						</div>
					</>
				)}

				<div className="text-xs font-semibold tracking-wide left-sp text-theme-primary mt-2 flex flex-row items-center w-full justify-between px-2 pb-0 h-5 cursor-default text-theme-primary-hover group/mzi">
					<p>{t('directMessages')}</p>
					<CreateMessageGroupModal />
				</div>
			</div>
			<div className={`flex-1 font-medium  px-2`}>
				<div className="flex flex-col gap-1 text-center relative" data-e2e={generateE2eId('chat.direct_message.chat_list_container')}>
					<ListDMChannel listDM={unpinnedDMs} pinnedCount={pinnedDMs.length} />
				</div>
			</div>
		</>
	);
}
const CreateMessageGroupModal = memo(
	() => {
		const { t } = useTranslation('directMessage');
		const buttonPlusRef = useRef<HTMLDivElement | null>(null);

		const [openCreateMessageGroup, closeCreateMessageGroup] = useModal(
			() => (
				<div className="fixed inset-0 flex items-center justify-center z-50">
					<div className="absolute inset-0 bg-black bg-opacity-80 bg-modal-overlay" onClick={closeCreateMessageGroup} />
					<CreateMessageGroup
						onClose={closeCreateMessageGroup}
						isOpen={true}
						rootRef={buttonPlusRef}
						classNames="!relative !top-0 !right-0"
					/>
				</div>
			),
			[]
		);

		return (
			<div
				ref={buttonPlusRef}
				onClick={openCreateMessageGroup}
				className="mz-hover relative cursor-pointer flex flex-row justify-end ml-0 bg-item-theme-hover rounded-full whitespace-nowrap"
				data-e2e={generateE2eId('chat.direct_message.button.button_plus')}
			>
				<span title={t('createDM')}>
					<MezonIcon icon={MzIcons16.mzPlus} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
				</span>
			</div>
		);
	},
	() => true
);

const FriendsButton = memo(({ navigateToFriend }: { navigateToFriend: boolean }) => {
	const { t } = useTranslation('directMessage');
	const navigate = useNavigate();
	const pathname = useLocation().pathname;
	const dispatch = useAppDispatch();
	useEffect(() => {
		if (navigateToFriend) {
			navigate('/chat/direct/friends');
		}
	}, [navigateToFriend, navigate]);

	const handleOpenFriendList = async () => {
		dispatch(appActions.setStatusMenu(false));
		navigate('/chat/direct/friends');
	};

	return (
		<button
			data-mz-active={pathname.includes('friends') ? 'true' : undefined}
			className={`py-2 px-3 rounded-lg font-medium text-theme-primary-hover w-full flex gap-4 items-center ${pathname.includes('friends') ? 'text-theme-secondary bg-button-secondary' : 'text-theme-primary'}`}
			onClick={handleOpenFriendList}
		>
			<MezonIcon icon={MzIcons20.mzFriends} className="text-[var(--mz-icon)]" />
			{t('friends')}
		</button>
	);
});

export default memo(DirectMessageList, () => true);
