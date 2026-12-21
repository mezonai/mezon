import { useEscapeKeyClose } from '@mezon/core';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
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
	buttonColor = 'bg-red-600 hover:bg-red-700',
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
	useEffect(() => {
		if (disableEnterKey) return;

		const handleEnterKey = (event: KeyboardEvent) => {
			if (event.key === 'Enter') {
				handleConfirm();
			}
		};

		document.addEventListener('keydown', handleEnterKey);
		return () => {
			document.removeEventListener('keydown', handleEnterKey);
		};
	}, [disableEnterKey, handleConfirm]);

	const modalRef = useRef<HTMLDivElement>(null);
	useEscapeKeyClose(modalRef, handleCancel);
	const isDangerButton = /\bbg-red-|\bbg-colorDanger|\bbg-danger/.test(buttonColor);
	const isPrimaryButton =
		!isDangerButton &&
		/\bbg-indigo-|\bbg-blue-|\bbg-primary\b|\bbtn-primary|\bbg-button-primary|\bbg-buttonPrimary|\bbg-\[#5865f2\]|\bbg-\[#5265ec\]/i.test(
			buttonColor
		);
	const confirmGlassClass = isDangerButton ? 'mz-btn-danger-glass ' : isPrimaryButton ? 'mz-btn-primary-glass ' : '';

	const modal = (
		<div
			ref={modalRef}
			tabIndex={-1}
			data-mz-portal-modal="true"
			className="fixed inset-0 flex items-center justify-center z-[150]"
			onMouseDown={(e) => e.stopPropagation()}
			onClick={(e) => {
				e.stopPropagation();
				handleCancel();
			}}
		>
			<div className={`fixed inset-0 ${variant === 'premium' ? 'bg-[#08050d]/75 backdrop-blur-sm' : 'bg-modal-overlay'}`} />
			<div
				className={`relative z-10 w-[440px] max-w-full px-4 md:px-0 ${variant === 'premium' ? 'sm:w-[480px]' : ''}`}
				onClick={(e) => e.stopPropagation()}
			>
				{variant === 'premium' ? (
					<div className="relative overflow-hidden rounded-[24px] border border-purple-300/20 bg-[#100b18] shadow-[0_28px_90px_rgba(0,0,0,.72),0_0_48px_rgba(168,85,247,.18)]">
						<div className="pointer-events-none absolute -top-28 left-1/2 h-56 w-80 -translate-x-1/2 rounded-full bg-fuchsia-500/20 blur-3xl" />
						<div className="relative px-6 pb-6 pt-7 sm:px-7 sm:pb-7">
							<div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-fuchsia-300/30 bg-gradient-to-br from-fuchsia-500/25 to-indigo-500/20 text-fuchsia-200 shadow-[0_8px_28px_rgba(192,38,211,.2)]">
								<MezonIcon icon={MzIcons20.mzSparkles} className="!h-6 !w-6" />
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
								className="rounded-xl border border-white/10 px-5 py-2.5 text-sm font-semibold text-slate-300 transition hover:border-white/20 hover:bg-white/[0.06] hover:text-white"
								data-e2e={generateE2eId('modal.confirm_modal.button.cancel')}
							>
								{t('cancel')}
							</button>
							<button
								type="button"
								onClick={handleConfirm}
								className="rounded-xl bg-gradient-to-r from-purple-600 via-fuchsia-600 to-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-[0_8px_24px_rgba(168,85,247,.3)] transition hover:-translate-y-0.5 hover:from-purple-500 hover:via-fuchsia-500 hover:to-indigo-500 hover:shadow-[0_12px_30px_rgba(168,85,247,.4)] active:translate-y-0"
								data-e2e={generateE2eId('modal.confirm_modal.button.confirm')}
							>
								{defaultButtonName}
							</button>
						</div>
					</div>
				) : (
					<div className="mz-glass-modal bg-theme-setting-primary rounded-xl overflow-hidden">
						<div className="px-[16px] pt-[16px]">
							<div className="break-words pb-[16px] text-[20px] font-semibold text-theme-primary-active">
								<span className="mr-1 capitalize">{defaultTitle}</span>
								{customModalName ? customModalName : modalName}
							</div>
							<div className="break-words pb-[20px] text-theme-primary">
								{customTitle !== '' ? <span>{customTitle}</span> : <span>{defaultMessage && ` ${defaultMessage}`}</span>}
							</div>
						</div>
						<div className="flex items-center justify-end gap-4 rounded-b-xl bg-theme-setting-nav p-[16px] text-[14px] font-medium">
							<div
								onClick={handleCancel}
								className="cursor-pointer rounded-lg px-4 text-theme-primary text-theme-primary-hover hover:underline"
								data-e2e={generateE2eId('modal.confirm_modal.button.cancel')}
							>
								{t('cancel')}
							</div>
							<div
								className={`${confirmGlassClass}${buttonColor} cursor-pointer rounded-lg px-[25px] py-[8px] text-white`}
								onClick={handleConfirm}
								data-e2e={generateE2eId('modal.confirm_modal.button.confirm')}
							>
								{defaultButtonName}
							</div>
						</div>
					</div>
				)}
			</div>
		</div>
	);
	return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};

export default ModalConfirm;
