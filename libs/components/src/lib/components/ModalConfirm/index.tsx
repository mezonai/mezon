import { useEscapeKeyClose } from '@mezon/core';
import { MezonIcon, MzIcons20, MzIcons24 } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

interface ModalConfirmProps {
	handleCancel: () => void;
	handleConfirm: () => void;
	/**  Recommend lowercase */
	title?: string;
	modalName?: string;
	buttonName?: string;
	buttonColor?: string;
	message?: string;
	customModalName?: string;
	customTitle?: string;
	customTitleHighlights?: string[];
	disableEnterKey?: boolean;
	variant?: 'default' | 'premium';
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const renderHighlightedText = (text: string, terms: string[]): ReactNode => {
	const uniqueTerms = [...new Set(terms.filter(Boolean))].sort((a, b) => b.length - a.length);
	if (uniqueTerms.length === 0) return text;

	const pattern = new RegExp(`(${uniqueTerms.map(escapeRegExp).join('|')})`, 'gi');
	const termSet = new Set(uniqueTerms.map((term) => term.toLowerCase()));

	return text.split(pattern).map((part, index) =>
		termSet.has(part.toLowerCase()) ? (
			<span
				key={`${index}-${part}`}
				className="rounded-md border border-fuchsia-300/25 bg-fuchsia-400/10 px-1.5 py-0.5 font-semibold text-fuchsia-100 shadow-[0_0_16px_rgba(217,70,239,.12)]"
			>
				{part}
			</span>
		) : (
			part
		)
	);
};

const ModalConfirm = ({
	handleCancel,
	title,
	buttonName,
	modalName,
	handleConfirm,
	buttonColor,
	message,
	customModalName,
	customTitle = '',
	customTitleHighlights = [],
	disableEnterKey = false,
	variant = 'default'
}: ModalConfirmProps) => {
	const { t } = useTranslation('common');

	const defaultTitle = title || t('modalConfirm.defaultTitle');
	const defaultButtonName = buttonName || t('modalConfirm.defaultButtonName');
	const defaultMessage = message || t('modalConfirm.defaultMessage');
	const isPrimaryAction = Boolean(buttonColor && /\bbtn-primary\b/.test(buttonColor));
	const confirmButtonClass = isPrimaryAction
		? `${buttonColor}`
		: buttonColor
			? `${buttonColor}${/\btext-/.test(buttonColor) ? '' : ' text-[var(--mz-on-danger-solid,#ffffff)]'}`
			: 'mz-btn-danger-glass bg-[var(--mz-danger-solid,#da373c)] hover:bg-[var(--mz-danger-solid-hover,#a1282c)] text-[var(--mz-on-danger-solid,#ffffff)]';
	const actionHint = `${defaultTitle} ${defaultButtonName}`.toLowerCase();
	const confirmIcon = isPrimaryAction
		? MzIcons20.mzSparkles
		: /leave|rời|out|thoát/.test(actionHint)
			? MzIcons20.mzLeave
			: /delete|remove|xóa|xoá|kick|ban/.test(actionHint)
				? MzIcons20.mzTrash
				: MzIcons20.mzWarning;
	useEffect(() => {
		if (disableEnterKey) return;

		const handleEnterKey = (event: KeyboardEvent) => {
			if (event.key !== 'Enter') return;
			const target = event.target as HTMLElement | null;
			if (target?.closest('button, a, [role="button"]')) return;
			handleConfirm();
		};

		document.addEventListener('keydown', handleEnterKey);
		return () => {
			document.removeEventListener('keydown', handleEnterKey);
		};
	}, [disableEnterKey, handleConfirm]);

	const modalRef = useRef<HTMLDivElement>(null);
	useEscapeKeyClose(modalRef, handleCancel);

	const modal = (
		<div ref={modalRef} tabIndex={-1} className="fixed inset-0 flex items-center justify-center z-[60]" onClick={handleCancel}>
			<div className={`fixed inset-0 ${variant === 'premium' ? 'bg-[#08050d]/75 backdrop-blur-sm' : 'bg-modal-overlay'}`} />
			<div
				className={`relative z-10 w-[440px] max-w-full px-4 md:px-0 ${variant === 'premium' ? 'sm:w-[480px]' : ''}`}
				onClick={(e) => e.stopPropagation()}
			>
				{variant === 'premium' ? (
					<div className="mz-glass-modal relative overflow-hidden rounded-[24px] border border-purple-300/20 bg-[#100b18] shadow-[0_28px_90px_rgba(0,0,0,.72),0_0_48px_rgba(168,85,247,.18)]">
						<div className="pointer-events-none absolute -top-28 left-1/2 h-56 w-80 -translate-x-1/2 rounded-full bg-fuchsia-500/20 blur-3xl" />
						<div className="relative px-6 pb-6 pt-7 sm:px-7 sm:pb-7">
							<div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-fuchsia-300/30 bg-gradient-to-br from-fuchsia-500/25 to-indigo-500/20 text-fuchsia-200 shadow-[0_8px_28px_rgba(192,38,211,.2)]">
								<MezonIcon icon={MzIcons24.mzSparkles} />
							</div>
							<h2 className="break-words text-xl font-bold leading-tight tracking-tight text-white sm:text-2xl">
								{defaultTitle} {customModalName ? customModalName : modalName}
							</h2>
							<div className="mt-3 break-words text-sm leading-relaxed text-slate-300">
								{customTitle !== '' ? (
									<span>{renderHighlightedText(customTitle, customTitleHighlights)}</span>
								) : (
									<span>{defaultMessage && ` ${defaultMessage}`}</span>
								)}
							</div>
						</div>
						<div className="relative flex flex-col-reverse gap-3 border-t border-white/10 bg-white/[0.025] px-6 py-4 sm:flex-row sm:justify-end sm:px-7">
							<button
								type="button"
								onClick={handleCancel}
								className="whitespace-nowrap rounded-xl border border-white/10 px-5 py-2.5 text-sm font-semibold text-slate-300 transition hover:border-white/20 hover:bg-white/[0.06] hover:text-white"
								data-e2e={generateE2eId('modal.confirm_modal.button.cancel')}
							>
								{t('cancel')}
							</button>
							<button
								type="button"
								onClick={handleConfirm}
								className="whitespace-nowrap rounded-xl bg-gradient-to-r from-purple-600 via-fuchsia-600 to-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-[0_8px_24px_rgba(168,85,247,.3)] transition hover:-translate-y-0.5 hover:from-purple-500 hover:via-fuchsia-500 hover:to-indigo-500 hover:shadow-[0_12px_30px_rgba(168,85,247,.4)] active:translate-y-0"
								data-e2e={generateE2eId('modal.confirm_modal.button.confirm')}
							>
								{defaultButtonName}
							</button>
						</div>
					</div>
				) : (
					<div
						role="dialog"
						aria-modal="true"
						className="mz-glass-modal overflow-hidden rounded-2xl border border-theme-primary bg-theme-setting-primary text-theme-primary [box-shadow:var(--mz-shadow-card,0_20px_48px_rgba(0,0,0,0.42))]"
					>
						<div className="px-6 pt-6 pb-5">
							<div className="flex items-start gap-4">
								<div
									className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
										isPrimaryAction
											? 'bg-[color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_14%,transparent)] text-[var(--mz-accent-ink,var(--mz-accent))] border-[color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_28%,transparent)]'
											: 'bg-[color-mix(in_srgb,var(--mz-danger)_14%,transparent)] text-[var(--mz-danger)] border-[color-mix(in_srgb,var(--mz-danger)_28%,transparent)]'
									}`}
								>
									<MezonIcon icon={confirmIcon} />
								</div>
								<div className="min-w-0 flex-1">
									<h2 className="break-words text-lg font-semibold leading-snug text-theme-primary-active">
										<span className="mr-1 capitalize">{defaultTitle}</span>
										{customModalName ? customModalName : modalName}
									</h2>
									<div className="mt-1.5 break-words text-sm leading-relaxed text-theme-muted">
										{customTitle !== '' ? <span>{customTitle}</span> : <span>{defaultMessage && ` ${defaultMessage}`}</span>}
									</div>
								</div>
							</div>
						</div>
						<div className="flex items-center justify-end gap-2.5 border-t border-color-primary bg-theme-setting-nav px-6 py-3.5">
							<button
								type="button"
								onClick={handleCancel}
								className="h-9 px-4 whitespace-nowrap inline-flex items-center justify-center rounded-lg border border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active text-sm font-medium transition-colors cursor-pointer"
								data-e2e={generateE2eId('modal.confirm_modal.button.cancel')}
							>
								{t('cancel')}
							</button>
							<button
								type="button"
								className={`${confirmButtonClass} h-9 px-4 whitespace-nowrap inline-flex items-center justify-center rounded-lg text-sm font-semibold transition-all cursor-pointer`}
								onClick={handleConfirm}
								data-e2e={generateE2eId('modal.confirm_modal.button.confirm')}
							>
								{defaultButtonName}
							</button>
						</div>
					</div>
				)}
			</div>
		</div>
	);
	return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};

export default ModalConfirm;
