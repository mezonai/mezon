import { useEscapeKeyClose, useMarkAsRead, useOnClickOutside, usePermissionChecker } from '@mezon/core';
import { selectCurrentClanId } from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons24 } from '@mezon/ui';
import { EPermission, generateE2eId } from '@mezon/utils';
import type { RefObject } from 'react';
import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import ItemModal from './ItemModal';

type ModalPanelProps = {
	handleShowCreateCategory: () => void;
	handleShowClanBenefits: () => void;
	showClanBenefits: boolean;
	isClanPro: boolean;
	handleShowInviteClanModal: () => void;
	handleShowServerSettings: () => void;
	handleShowNotificationSetting: () => void;
	toggleShowEmptyCategory: () => void;
	toggleLeaveClanPopup: () => void;
	isShowEmptyCategory: boolean;
	isClanOwner: boolean;
	setIsShowModalPanelClan: (show: boolean) => void;
	rootRef: RefObject<HTMLElement>;
};

const ModalPanel: React.FC<ModalPanelProps> = ({
	handleShowCreateCategory,
	handleShowClanBenefits,
	showClanBenefits,
	isClanPro,
	handleShowInviteClanModal,
	handleShowServerSettings,
	toggleShowEmptyCategory,
	toggleLeaveClanPopup,
	handleShowNotificationSetting,
	isShowEmptyCategory,
	isClanOwner,
	setIsShowModalPanelClan,
	rootRef
}) => {
	const [canManageClan] = usePermissionChecker([EPermission.manageClan]);
	const currentClanId = useSelector(selectCurrentClanId);
	const { t } = useTranslation(['clanMenu']);
	useEscapeKeyClose(rootRef, () => setIsShowModalPanelClan(false));
	useOnClickOutside(rootRef, () => setIsShowModalPanelClan(false));

	const { handleMarkAsReadClan, statusMarkAsReadClan } = useMarkAsRead();
	useEffect(() => {
		if (statusMarkAsReadClan === 'success' || statusMarkAsReadClan === 'error') {
			setIsShowModalPanelClan(false);
		}
	}, [statusMarkAsReadClan]);

	return (
		<div
			onClick={(e) => e.stopPropagation()}
			className="p-2 text-theme-primary rounded-lg w-[250px] border-theme-primary shadow-lg absolute left-1/2 top-[58px] z-[9999] transform translate-x-[-50%] bg-theme-contexify"
		>
			<div className="flex flex-col pb-1 mb-1 border-b-theme-primary last:border-b-0 last:mb-0 last:pb-0 no-divider-last">
				{canManageClan && (
					<ItemModal
						className="text-theme-primary-hover bg-item-theme-hover"
						onClick={handleShowCreateCategory}
						children={t('modalPanel.createCategory')}
						endIcon={
							<MezonIcon
								icon={MzIcons16.mzFolderAdd}
								className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
							/>
						}
					/>
				)}
				<ItemModal
					className="text-theme-primary-hover bg-item-theme-hover"
					onClick={statusMarkAsReadClan === 'pending' ? undefined : () => handleMarkAsReadClan(currentClanId as string)}
					disabled={statusMarkAsReadClan === 'pending'}
					endIcon={
						<MezonIcon icon={MzIcons16.mzMarkRead} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
					}
				>
					{statusMarkAsReadClan === 'pending' ? t('modalPanel.processing') : t('modalPanel.markAsRead')}
				</ItemModal>

				<ItemModal
					className="text-theme-primary-hover bg-item-theme-hover"
					onClick={handleShowInviteClanModal}
					children={t('modalPanel.invitePeople')}
					endIcon={
						<MezonIcon icon={MzIcons16.mzUserPlus} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
					}
				/>
				<ItemModal
					className="text-theme-primary-hover bg-item-theme-hover"
					onClick={handleShowServerSettings}
					children={t('modalPanel.clanSettings')}
					endIcon={
						<MezonIcon icon={MzIcons16.mzSettings} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
					}
				/>
				<ItemModal
					className="text-theme-primary-hover bg-item-theme-hover"
					onClick={handleShowNotificationSetting}
					children={t('modalPanel.notificationSettings')}
					endIcon={<MezonIcon icon={MzIcons16.mzBell} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />}
				/>
				<label
					htmlFor="id-c01"
					className="flex items-center w-full justify-between rounded-sm text-theme-primary-hover bg-item-theme-hover pr-2 cursor-pointer"
					data-e2e={generateE2eId(`clan_page.header.modal_panel.item`)}
				>
					<span className="text-[14px] font-medium flex-1 py-[6px] px-[8px] text-left cursor-pointer">
						{t('modalPanel.showEmptyCategories')}
					</span>
					<input
						className="peer relative h-3 w-6 cursor-pointer appearance-none rounded-lg
                            bg-[var(--mz-line,var(--border-primary))] transition-colors after:absolute after:top-0 after:left-0 after:h-3 after:w-3 after:rounded-full
                            after:bg-[var(--mz-raised,#ffffff)] after:shadow-sm after:transition-all checked:bg-[var(--mz-accent,var(--button-theme-primary))] checked:after:left-3 checked:after:bg-[var(--mz-on-accent,#ffffff)]
                            focus:outline-none focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
						type="checkbox"
						checked={isShowEmptyCategory}
						id="id-c01"
						onChange={toggleShowEmptyCategory}
					/>
				</label>
				{showClanBenefits && (
					<ItemModal
						className={
							isClanPro
								? 'text-theme-secondary'
								: 'rounded-md text-white shadow-sm transition-[filter] duration-150 ease-out hover:brightness-[0.95]'
						}
						style={
							isClanPro
								? undefined
								: {
										backgroundColor: '#6D28D9',
										backgroundImage: 'linear-gradient(90deg, #6D28D9 0%, #BE185D 100%)'
									}
						}
						onClick={isClanPro ? undefined : handleShowClanBenefits}
						hoverTextColor={false}
						disabled={isClanPro}
						children={isClanPro ? t('modalPanel.clanIsPro') : t('modalPanel.clanBenefits')}
						endIcon={
							isClanPro ? (
								<span className="relative inline-flex items-center justify-center w-[24px] h-[16px] shrink-0 text-[var(--mz-accent)]">
									<span
										aria-hidden="true"
										className="pointer-events-none absolute inset-[3px_3px] rounded-[3px] bg-[var(--mz-on-accent,#ffffff)]"
									/>
									<MezonIcon icon={MzIcons24.mzProFill} className="relative z-10 block shrink-0" />
								</span>
							) : (
								<MezonIcon icon={MzIcons24.mzProFill} className="shrink-0 text-white" />
							)
						}
					/>
				)}

				{!isClanOwner && (
					<button
						onClick={toggleLeaveClanPopup}
						className="mz-hover flex items-center w-full justify-between rounded-sm text-[var(--mz-danger,#dc2626)] hover:bg-[var(--mz-danger,#dc2626)] hover:text-[var(--mz-on-danger,#ffffff)] group pr-2"
						data-e2e={generateE2eId(`clan_page.header.modal_panel.item`)}
					>
						<li className="text-[14px]  font-medium w-full py-[6px] px-[8px] text-left cursor-pointer list-none ">
							{t('modalPanel.leaveClan')}
						</li>
						<div className="flex items-center justify-center h-[18px] w-[18px]">
							<MezonIcon icon={MzIcons16.mzLeave} className="text-current" />
						</div>
					</button>
				)}
			</div>
		</div>
	);
};

export default ModalPanel;
