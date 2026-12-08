import { useTranslation } from 'react-i18next';

interface ILeaveClanPopupProps {
	handleCancel: () => void;
	handleLeave: () => void;
	leaveName?: string;
	leaveTitle: string;
}

const LeaveClanPopup = ({ handleCancel, handleLeave, leaveTitle, leaveName }: ILeaveClanPopupProps) => {
	const { t } = useTranslation('clan');
	return (
		<div className="fixed inset-0 flex items-center justify-center z-50" onClick={(e) => e.stopPropagation()}>
			<div className="fixed inset-0 bg-modal-overlay" />
			<div className="relative z-10 w-[440px] border-theme-primary rounded-md overflow-hidden">
				<div className="bg-theme-setting-primary text-theme-primary pt-[16px] px-[16px]">
					<div className="text-[20px] font-semibold pb-[16px] text-theme-primary-active">
						{t('leaveClanModal.title', { clanName: leaveName })}
					</div>
					<div className="pb-[20px]">{t('leaveClanModal.description', { clanName: leaveName })}</div>
				</div>
				<div className="bg-theme-setting-nav text-theme-primary flex justify-end items-center gap-4 p-[16px] text-[14px] font-medium">
					<div onClick={handleCancel} className="hover:underline cursor-pointer">
						{t('leaveClanModal.cancel')}
					</div>
					<div
						className="bg-[var(--mz-danger,#dc2626)] hover:brightness-95 text-[var(--mz-on-danger,#ffffff)] rounded-sm px-[25px] py-[8px] cursor-pointer"
						onClick={handleLeave}
					>
						{leaveTitle}
					</div>
				</div>
			</div>
		</div>
	);
};

export default LeaveClanPopup;
