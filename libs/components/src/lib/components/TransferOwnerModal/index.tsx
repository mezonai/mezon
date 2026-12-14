import { useAuth } from '@mezon/core';
import { clansActions, selectCurrentClanId, selectCurrentClanName, selectMemberClanByUserId, useAppDispatch, useAppSelector } from '@mezon/store';
import { Button, ButtonLoading, MezonIcon, Modal, MzIcons16, MzIcons48 } from '@mezon/ui';
import { generateE2eId, type ChannelMembersEntity, type UsersClanEntity } from '@mezon/utils';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { AvatarImage } from '../AvatarImage/AvatarImage';
import { ProNameBadge, UserAvatarFrame } from '../ProfileBadges';

export type TransferOwnerModalProps = {
	onClose: () => void;
	member: ChannelMembersEntity | UsersClanEntity;
};

const TransferOwnerModal = ({ onClose, member }: TransferOwnerModalProps) => {
	const { t } = useTranslation('transferOwner');
	const { t: tCommon } = useTranslation('common');
	const { t: tClanOverview } = useTranslation('clanOverviewSetting');
	const dispatch = useAppDispatch();
	const { userProfile } = useAuth();
	const dataInClan = useAppSelector((state) => selectMemberClanByUserId(state, userProfile?.user?.id || ''));
	const currentClanId = useAppSelector(selectCurrentClanId);
	const currentClanName = useAppSelector(selectCurrentClanName);
	const [checkedTransfer, setCheckedTransfer] = useState(false);

	const currentOwnerId = dataInClan?.user?.id || userProfile?.user?.id;
	const newOwnerId = member?.user?.id || member?.id;
	const currentOwnerName = dataInClan?.clan_nick || dataInClan?.user?.display_name || dataInClan?.user?.username;
	const newOwnerName = member?.clan_nick || member?.user?.display_name || member?.user?.username;

	const handleCheckInput = (e: React.ChangeEvent<HTMLInputElement>) => {
		setCheckedTransfer(e.target.checked);
	};

	const handleOnTransferOwner = async () => {
		if (!checkedTransfer) {
			return;
		}
		try {
			const result = await dispatch(clansActions.transferClan({ clanId: currentClanId || '', new_clan_owner: newOwnerId || '' })).unwrap();
			if (!result) {
				throw new Error('transfer ownership was not accepted');
			}
			toast.success(tCommon('transferredSuccessfully'));
			onClose();
		} catch {
			toast.error(tClanOverview('permissions.toast.transferOwnershipFailed'));
		}
	};

	return (
		<Modal onClose={onClose} showModal title={t('title')}>
			<div
				className="flex flex-col gap-6 p-3 items-center text-theme-primary"
				data-e2e={generateE2eId('clan_page.member_list.transfer_owner_modal')}
			>
				<div className=" text-base ">
					{t('description', {
						clanName: currentClanName,
						memberName: newOwnerName
					})}
				</div>
				<div className="flex gap-3">
					<div className="flex flex-col items-center justify-center gap-3 w-40 opacity-75">
						<UserAvatarFrame userId={currentOwnerId}>
							<AvatarImage
								username={currentOwnerName}
								srcImgProxy={dataInClan?.clan_avatar || dataInClan?.user?.avatar_url}
								src={dataInClan?.clan_avatar || dataInClan?.user?.avatar_url}
								alt="Avatar"
								className="w-20 h-20 rounded-full"
							/>
						</UserAvatarFrame>
						<div className="flex items-center justify-center max-w-full min-w-0">
							<p className="text-lg font-semibold truncate">{currentOwnerName}</p>
							<ProNameBadge userId={currentOwnerId} className="ml-1" />
						</div>
					</div>
					<div className="font-extrabold text-[var(--mz-icon)] text-3xl mt-6">
						<IconTransfer />
					</div>
					<div className="flex flex-col items-center justify-center gap-3 w-40 relative">
						<UserAvatarFrame userId={newOwnerId}>
							<AvatarImage
								username={newOwnerName}
								srcImgProxy={member?.clan_avatar || member?.user?.avatar_url}
								src={member?.clan_avatar || member?.user?.avatar_url}
								alt="Avatar"
								className="w-20 h-20 rounded-full"
							/>
						</UserAvatarFrame>
						<div className="flex items-center justify-center max-w-full min-w-0">
							<p className="text-lg font-semibold truncate">{newOwnerName}</p>
							<ProNameBadge userId={newOwnerId} className="ml-1" />
						</div>
						<MezonIcon icon={MzIcons16.mzOwner} className="absolute -top-6 text-[var(--mz-idle)]" />
					</div>
				</div>

				<div className="text-sm text-center text-theme-primary">
					<input
						id="confirm-transfer"
						type="checkbox"
						checked={checkedTransfer}
						className="w-3 h-3 rounded-md pr-4"
						onChange={handleCheckInput}
						data-e2e={generateE2eId('clan_page.member_list.transfer_owner_modal.input.confirm_transfer')}
					/>
					<label htmlFor="confirm-transfer" className="ml-2">
						{t('confirmation', { memberName: newOwnerName })}
					</label>
				</div>

				<div className="flex gap-4">
					<ButtonLoading
						className="bg-[var(--mz-danger-solid,#da373c)] hover:bg-[var(--mz-danger-solid-hover,#a1282c)] text-[var(--mz-on-danger-solid,#ffffff)] rounded-md px-4 py-2 cursor-pointer transition-colors"
						onClick={handleOnTransferOwner}
						label={t('buttons.transfer')}
						disabled={!checkedTransfer}
					></ButtonLoading>
					<Button
						onClick={onClose}
						className="border-theme-primary bg-theme-input text-theme-primary-active bg-secondary-button-hover px-4 py-2 rounded-md"
					>
						{t('buttons.cancel')}
					</Button>
				</div>
			</div>
		</Modal>
	);
};

export default TransferOwnerModal;

const IconTransfer = () => {
	return <MezonIcon icon={MzIcons48.mzOwnerTransfer} className="!w-[60px] !h-[60px]" />;
};
