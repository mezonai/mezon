import { auditLogFilterActions, useAppDispatch } from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { UserAuditLog, generateE2eId } from '@mezon/utils';

export type ModalExitProps = {
	onClose: () => void;
};
const ExitSetting = (props: ModalExitProps) => {
	const dispatch = useAppDispatch();
	const { onClose } = props;
	const handleClose = () => {
		dispatch(auditLogFilterActions.setAction(''));
		dispatch(
			auditLogFilterActions.setUser({
				userId: '',
				username: UserAuditLog.ALL_USER_AUDIT
			})
		);
		onClose();
	};

	return (
		<div className="sticky top-0 self-start shrink-0 hidden sbm:flex flex-col items-center pr-6 pt-[84px] z-20">
			<div className="w-fit flex flex-col items-center gap-1.5 text-theme-primary text-theme-primary-hover group/mzi">
				<button
					type="button"
					onClick={handleClose}
					aria-label="Close settings"
					className="rounded-full p-[10px] border border-theme-primary bg-button-secondary bg-secondary-button-hover cursor-pointer transition-colors"
					data-e2e={generateE2eId('user_setting.account.exit_setting')}
				>
					<MezonIcon icon={MzIcons20.mzClose} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
				</button>
				<div className="font-semibold text-[12px] text-theme-muted">ESC</div>
			</div>
		</div>
	);
};

export default ExitSetting;
