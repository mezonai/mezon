import { selectCurrentClanName } from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

interface DeleteClanModalProps {
	onClose: () => void;
	title: string;
	buttonLabel: string;
	onClick?: () => void;
}

const DeleteClanModal: React.FC<DeleteClanModalProps> = ({ onClose, title, buttonLabel, onClick }) => {
	const { t } = useTranslation('deleteClan');
	const currentClanName = useSelector(selectCurrentClanName);
	const [inputValue, setInputValue] = useState('');
	const [inputValueIsMatchClanName, setInputValueIsMatchClanName] = useState<boolean | null>(null);

	const handleOnchange = (e: React.ChangeEvent<HTMLInputElement>) => {
		setInputValue(e.target.value);
		if (e.target.value === currentClanName) {
			setInputValueIsMatchClanName(true);
		} else if (
			((currentClanName || '').length < e.target.value.length && e.target.value !== currentClanName) ||
			((currentClanName || '').length > e.target.value.length && inputValueIsMatchClanName)
		) {
			setInputValueIsMatchClanName(false);
		}
	};

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		if (inputValue.length === (currentClanName || '').length && inputValueIsMatchClanName && onClick) {
			onClick();
			onClose();
			return;
		}
	};

	const canConfirm = Boolean(inputValueIsMatchClanName && inputValue.length === (currentClanName || '').length);

	return (
		<div className="fixed inset-0 flex items-center justify-center z-50 px-4" onClick={onClose}>
			<div className="fixed inset-0 bg-modal-overlay backdrop-blur-[2px]" />
			<form
				role="dialog"
				aria-modal="true"
				onClick={(e) => e.stopPropagation()}
				className="relative z-10 w-full max-w-[460px] rounded-2xl border border-theme-primary bg-theme-setting-primary text-theme-primary [box-shadow:var(--mz-shadow-card,0_20px_48px_rgba(0,0,0,0.42))] overflow-hidden"
				onSubmit={handleSubmit}
			>
				<div className="px-6 pt-6 pb-5 flex flex-col gap-4">
					<div className="flex items-start gap-4">
						<div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--mz-danger)_14%,transparent)] text-[var(--mz-danger)] border border-[color-mix(in_srgb,var(--mz-danger)_28%,transparent)]">
							<MezonIcon icon={MzIcons20.mzTrash} />
						</div>
						<div className="min-w-0 flex-1 pt-1">
							<h2 className="text-lg font-semibold leading-snug text-theme-primary-active break-words">{title}</h2>
						</div>
					</div>
					<div className="flex items-start gap-2.5 rounded-xl border border-[color-mix(in_srgb,var(--mz-idle)_35%,transparent)] bg-[color-mix(in_srgb,var(--mz-idle)_12%,transparent)] px-3.5 py-3 text-sm leading-relaxed text-theme-primary-active">
						<MezonIcon icon={MzIcons20.mzWarning} className="mt-0.5 shrink-0 text-[var(--mz-idle)]" />
						<span>{t('confirmMessage')}</span>
					</div>
					<div>
						<label className="block text-xs font-semibold uppercase tracking-wider text-theme-muted mb-1.5">{t('enterClanName')}</label>
						<input
							type="text"
							placeholder={currentClanName || ''}
							className="w-full h-10 rounded-lg border border-theme-primary bg-theme-input px-3.5 text-sm text-theme-primary-active placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--mz-danger)] transition-colors"
							value={inputValue}
							onChange={handleOnchange}
							data-e2e={generateE2eId('clan_page.settings.modal.delete_clan.input')}
						/>
						{inputValueIsMatchClanName === false && (
							<div className="mt-1.5 text-xs font-medium text-[var(--mz-danger)]">{t('incorrectName')}</div>
						)}
					</div>
				</div>
				<div className="flex items-center justify-end gap-2.5 border-t border-color-primary bg-theme-setting-nav px-6 py-3.5">
					<button
						type="button"
						onClick={onClose}
						className="h-9 px-4 inline-flex items-center justify-center rounded-lg border border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active text-sm font-medium transition-colors cursor-pointer"
						data-e2e={generateE2eId('clan_page.settings.modal.delete_clan.cancel')}
					>
						{t('cancel')}
					</button>
					<button
						type="submit"
						disabled={!canConfirm}
						className="h-9 px-4 inline-flex items-center justify-center rounded-lg bg-[var(--mz-danger-solid,#da373c)] hover:bg-[var(--mz-danger-solid-hover,#a1282c)] text-[var(--mz-on-danger-solid,#ffffff)] text-sm font-semibold transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
						data-e2e={generateE2eId('clan_page.settings.modal.delete_clan.confirm')}
					>
						{buttonLabel}
					</button>
				</div>
			</form>
		</div>
	);
};

export default DeleteClanModal;
