import React from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import ButtonLoading from '../Button/ButtonLoading';
import { MezonIcon } from '../mezon-icons';
import { mzLogout, mzTrash } from '../mezon-icons/20';

interface ModalProps {
	onClose: () => void;
	handleLogOut: () => void;
	isDeleting?: boolean;
}

export const LogoutModal: React.FC<ModalProps> = ({ handleLogOut, onClose }) => {
	const { t } = useTranslation('common');
	const modal = (
		<div className="fixed inset-0 flex items-center justify-center z-[60] px-4" onClick={onClose}>
			<div className="fixed inset-0 bg-modal-overlay backdrop-blur-[2px]" />
			<div
				role="dialog"
				aria-modal="true"
				onClick={(e) => e.stopPropagation()}
				className="mz-glass-modal relative z-10 w-full max-w-[440px] rounded-2xl border border-theme-primary bg-theme-setting-primary text-theme-primary [box-shadow:var(--mz-shadow-card,0_20px_48px_rgba(0,0,0,0.42))] overflow-hidden"
			>
				<div className="px-6 pt-6 pb-5">
					<div className="flex items-start gap-4">
						<div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--mz-danger)_14%,transparent)] text-[var(--mz-danger)] border border-[color-mix(in_srgb,var(--mz-danger)_28%,transparent)]">
							<MezonIcon icon={mzLogout} />
						</div>
						<div className="min-w-0 flex-1">
							<h2 className="text-lg font-semibold leading-snug text-theme-primary-active break-words">{t('logOut')}</h2>
							<p className="mt-1.5 text-sm leading-relaxed text-theme-muted break-words">{t('confirmLogOut')}</p>
						</div>
					</div>
				</div>
				<div className="flex items-center justify-end gap-2.5 border-t border-color-primary bg-theme-setting-nav px-6 py-3.5">
					<button
						type="button"
						onClick={onClose}
						className="h-9 px-4 whitespace-nowrap inline-flex items-center justify-center rounded-lg border border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active text-sm font-medium transition-colors cursor-pointer"
					>
						{t('cancel')}
					</button>
					<ButtonLoading
						onClick={handleLogOut}
						className="mz-btn-danger-glass h-9 px-4 whitespace-nowrap inline-flex items-center justify-center rounded-lg bg-[var(--mz-danger-solid,#da373c)] hover:bg-[var(--mz-danger-solid-hover,#a1282c)] text-[var(--mz-on-danger-solid,#ffffff)] text-sm font-semibold transition-all cursor-pointer"
						label={t('logOut')}
					/>
				</div>
			</div>
		</div>
	);
	return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};

export const DeleteAccountModal: React.FC<ModalProps> = ({ handleLogOut, onClose, isDeleting }) => {
	const { t } = useTranslation('common');
	const modal = (
		<div className="fixed inset-0 flex items-center justify-center z-[60] px-4" onClick={onClose}>
			<div className="fixed inset-0 bg-modal-overlay backdrop-blur-[2px]" />
			<div
				role="dialog"
				aria-modal="true"
				onClick={(e) => e.stopPropagation()}
				className="mz-glass-modal relative z-10 w-full max-w-[440px] rounded-2xl border border-theme-primary bg-theme-setting-primary text-theme-primary [box-shadow:var(--mz-shadow-card,0_20px_48px_rgba(0,0,0,0.42))] overflow-hidden"
			>
				<div className="px-6 pt-6 pb-5">
					<div className="flex items-start gap-4">
						<div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--mz-danger)_14%,transparent)] text-[var(--mz-danger)] border border-[color-mix(in_srgb,var(--mz-danger)_28%,transparent)]">
							<MezonIcon icon={mzTrash} />
						</div>
						<div className="min-w-0 flex-1">
							<h2 className="text-lg font-semibold leading-snug text-theme-primary-active break-words">{t('deleteAccount')}</h2>
							<p className="mt-1.5 text-sm leading-relaxed text-theme-muted break-words">{t('confirmDeleteAccount')}</p>
						</div>
					</div>
				</div>
				<div className="flex items-center justify-end gap-2.5 border-t border-color-primary bg-theme-setting-nav px-6 py-3.5">
					<button
						type="button"
						onClick={onClose}
						className="h-9 px-4 whitespace-nowrap inline-flex items-center justify-center rounded-lg border border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active text-sm font-medium transition-colors cursor-pointer"
					>
						{t('cancel')}
					</button>
					<ButtonLoading
						onClick={handleLogOut}
						disabled={isDeleting}
						className="mz-btn-danger-glass h-9 px-4 whitespace-nowrap inline-flex items-center justify-center rounded-lg bg-[var(--mz-danger-solid,#da373c)] hover:bg-[var(--mz-danger-solid-hover,#a1282c)] text-[var(--mz-on-danger-solid,#ffffff)] text-sm font-semibold transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
						label={t('delete')}
					/>
				</div>
			</div>
		</div>
	);
	return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};
