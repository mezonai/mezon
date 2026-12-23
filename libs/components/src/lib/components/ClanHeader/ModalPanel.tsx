import { useEscapeKeyClose, useMarkAsRead, useOnClickOutside, usePermissionChecker } from '@mezon/core';
import { selectCurrentClanId } from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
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
			className="mz-glass-elevated p-2 text-theme-primary rounded-xl w-[250px] shadow-shadowBorder absolute left-1/2 top-[58px] z-[9999] transform translate-x-[-50%] bg-theme-contexify"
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
				<button
					onClick={toggleShowEmptyCategory}
					className="flex items-center w-full justify-between rounded-sm  text-theme-primary-hover bg-item-hover pr-2"
					data-e2e={generateE2eId(`clan_page.header.modal_panel.item`)}
				>
					<li className="text-[14px] font-medium flex-1 py-[6px] px-[8px] text-left cursor-pointer list-none">
						{t('modalPanel.showEmptyCategories')}
					</li>
					<input
						className="peer relative h-3 w-6 cursor-pointer appearance-none rounded-lg
                            bg-slate-300 transition-colors after:absolute after:top-0 after:left-0 after:h-3 after:w-3 after:rounded-full
                            after:bg-slate-500 after:transition-all checked:bg-blue-200 checked:after:left-3 checked:after:bg-blue-500
                            hover:bg-slate-400 after:hover:bg-slate-600 checked:hover:bg-blue-300 checked:after:hover:bg-blue-600
                            focus:outline-none checked:focus:bg-blue-400 checked:after:focus:bg-blue-700 focus-visible:outline-none disabled:cursor-not-allowed
                            disabled:bg-slate-200 disabled:after:bg-slate-300"
						type="checkbox"
						checked={isShowEmptyCategory}
						id="id-c01"
						onChange={toggleShowEmptyCategory}
					/>
				</button>
				{showClanBenefits && (
					<ItemModal
						className={
							isClanPro
								? 'text-theme-secondary'
								: 'rounded-md text-white shadow-sm transition-[filter] duration-150 ease-out hover:brightness-[1.03]'
						}
						style={
							isClanPro
								? undefined
								: {
										background:
											'linear-gradient(90deg, #7C3AED 0%, #853EE2 10%, #8F41D6 20%, #9843CB 30%, #A143C0 40%, #AB42B4 50%, #B540A8 60%, #BE3D9D 70%, #C83890 80%, #D13184 90%, #DB2777 100%)',
										backgroundImage: 'linear-gradient(90deg in oklab, #7C3AED 0%, #DB2777 100%)'
									}
						}
						onClick={isClanPro ? undefined : handleShowClanBenefits}
						hoverTextColor={false}
						disabled={isClanPro}
						children={isClanPro ? t('modalPanel.clanIsPro') : t('modalPanel.clanBenefits')}
						endIcon={<MezonIcon icon={MzIcons16.mzLock} className={isClanPro ? 'text-theme-secondary' : 'text-white'} />}
					/>
				)}

				{!isClanOwner && (
					<button
						onClick={toggleLeaveClanPopup}
						className="mz-hover flex items-center w-full justify-between rounded-sm hover:bg-red-600 text-red-600 hover:text-white group pr-2"
						data-e2e={generateE2eId(`clan_page.header.modal_panel.item`)}
					>
						<li className="text-[14px]  font-medium w-full py-[6px] px-[8px] text-left cursor-pointer list-none ">
							{t('modalPanel.leaveClan')}
						</li>
						<div className="flex items-center justify-center h-[18px] w-[18px]">
							<MezonIcon icon={MzIcons16.mzLeave} className="text-red-600 group-hover:text-white" />
						</div>
					</button>
				)}
			</div>
		</div>
	);
};

export default ModalPanel;
