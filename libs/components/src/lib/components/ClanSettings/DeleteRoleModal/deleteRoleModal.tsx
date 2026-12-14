import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import { useTranslation } from 'react-i18next';

interface ModalProps {
	onClose: () => void;
	handleDelete: () => void;
}

export const DeleteModal: React.FC<ModalProps> = ({ handleDelete, onClose }) => {
	const { t } = useTranslation('confirmations');

	return (
		<div className="fixed inset-0 flex items-center justify-center z-50 px-4" onClick={onClose}>
			<div className="fixed inset-0 bg-modal-overlay backdrop-blur-[2px]" />

			<div
				role="dialog"
				aria-modal="true"
				className="relative z-10 w-full max-w-[440px] rounded-2xl border border-theme-primary bg-theme-setting-primary text-theme-primary [box-shadow:var(--mz-shadow-card,0_20px_48px_rgba(0,0,0,0.42))] overflow-hidden"
				onClick={(e) => e.stopPropagation()}
			>
				<div className="px-6 pt-6 pb-5">
					<div className="flex items-start gap-4">
						<div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--mz-danger)_14%,transparent)] text-[var(--mz-danger)] border border-[color-mix(in_srgb,var(--mz-danger)_28%,transparent)]">
							<MezonIcon icon={MzIcons20.mzTrash} />
						</div>
						<div className="min-w-0 flex-1">
							<h2 className="text-lg font-semibold leading-snug text-theme-primary-active break-words">{t('deleteRole.title')}</h2>
							<p className="mt-1.5 text-sm leading-relaxed text-theme-muted whitespace-pre-line break-words">
								{t('deleteRole.message')}
							</p>
						</div>
					</div>
				</div>

				<div className="flex items-center justify-end gap-2.5 border-t border-color-primary bg-theme-setting-nav px-6 py-3.5">
					<button
						type="button"
						onClick={onClose}
						className="h-9 px-4 inline-flex items-center justify-center rounded-lg border border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active text-sm font-medium transition-colors cursor-pointer"
						data-e2e={generateE2eId('clan_page.settings.role.item.button.cancel')}
					>
						{t('deleteRole.cancel')}
					</button>
					<button
						type="button"
						onClick={() => {
							handleDelete();
							onClose();
						}}
						className="h-9 px-4 inline-flex items-center justify-center rounded-lg bg-[var(--mz-danger-solid,#da373c)] hover:bg-[var(--mz-danger-solid-hover,#a1282c)] text-[var(--mz-on-danger-solid,#ffffff)] text-sm font-semibold transition-all cursor-pointer"
						data-e2e={generateE2eId('clan_page.settings.role.item.button.confirm')}
					>
						{t('deleteRole.confirm')}
					</button>
				</div>
			</div>
		</div>
	);
};
