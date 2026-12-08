import type { CustomThemeSpecV1 } from '@mezon/themes';
import { decodeShareCode, encodeShareCode, slugifyThemeName } from '@mezon/themes';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface ImportExportModalProps {
	open: boolean;
	spec: CustomThemeSpecV1;
	onClose: () => void;
	onImport: (spec: CustomThemeSpecV1) => void;
	onNotify: (message: string) => void;
}

const ImportExportModal = ({ open, spec, onClose, onImport, onNotify }: ImportExportModalProps) => {
	const { t } = useTranslation('common');
	const shareCode = useMemo(() => (open ? encodeShareCode(spec) : ''), [open, spec]);
	const [inputText, setInputText] = useState<string>('');
	const [errorMsg, setErrorMsg] = useState<string>('');
	const dialogRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!open) return;
		setInputText(JSON.stringify(spec, null, 2));
		setErrorMsg('');
		const firstFocusable = dialogRef.current?.querySelector<HTMLElement>('button, input, textarea, select');
		firstFocusable?.focus();
	}, [open, spec]);

	useEffect(() => {
		if (!open) return;
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				event.stopPropagation();
				onClose();
				return;
			}
			if (event.key === 'Tab' && dialogRef.current) {
				const focusables = Array.from(
					dialogRef.current.querySelectorAll<HTMLElement>(
						'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])'
					)
				);
				if (!focusables.length) return;
				const first = focusables[0];
				const last = focusables[focusables.length - 1];
				if (event.shiftKey && document.activeElement === first) {
					event.preventDefault();
					last.focus();
				} else if (!event.shiftKey && document.activeElement === last) {
					event.preventDefault();
					first.focus();
				}
			}
		};
		window.addEventListener('keydown', handleKeyDown, true);
		return () => window.removeEventListener('keydown', handleKeyDown, true);
	}, [open, onClose]);

	if (!open) return null;

	const handleCopyCode = async () => {
		try {
			await navigator.clipboard.writeText(shareCode);
			onNotify(t('themeStudio.copiedCode'));
		} catch {
			onNotify(shareCode);
		}
	};

	const handleDownloadJson = () => {
		const blob = new Blob([JSON.stringify(spec, null, 2)], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = `${slugifyThemeName(spec.name)}.mezon-theme.json`;
		a.click();
		URL.revokeObjectURL(url);
	};

	const handleImportSubmit = () => {
		const res = decodeShareCode(inputText);
		if (!res.ok || !res.spec) {
			setErrorMsg(t('themeStudio.importRejected', { reason: res.errors.join(' ') }));
			return;
		}
		setErrorMsg('');
		onImport(res.spec);
		onClose();
	};

	return (
		<div
			className="fixed inset-0 z-[100] flex items-center justify-center p-4"
			style={{ background: 'rgba(8, 6, 14, 0.72)', backdropFilter: 'blur(4px)' }}
			onClick={(e) => {
				if (e.target === e.currentTarget) onClose();
			}}
		>
			<div
				ref={dialogRef}
				role="dialog"
				aria-modal="true"
				aria-labelledby="mz-io-modal-title"
				className="w-full max-w-[520px] rounded-2xl border p-5 flex flex-col gap-3.5"
				style={{
					background: 'var(--mz-raised, var(--bg-modal-theme))',
					borderColor: 'var(--mz-line, var(--border-primary))',
					color: 'var(--mz-t1, var(--text-theme-message))'
				}}
			>
				<div className="flex items-center justify-between gap-2">
					<h3 id="mz-io-modal-title" className="text-base font-bold flex items-center gap-2">
						<MezonIcon icon={MzIcons20.mzShare} className="text-[var(--mz-accent-ink,var(--mz-accent))]" />
						<span>{t('themeStudio.importModalTitle')}</span>
					</h3>
					<button
						type="button"
						onClick={onClose}
						aria-label={t('close', { defaultValue: 'Close' })}
						className="w-8 h-8 rounded-lg flex items-center justify-center hover:opacity-80 cursor-pointer"
						style={{ background: 'var(--mz-hover, var(--bg-hover))' }}
					>
						<MezonIcon icon={MzIcons16.mzClose} className="text-[var(--mz-icon)]" />
					</button>
				</div>

				<div className="flex flex-col gap-1.5">
					<label htmlFor="mz-share-code-input" className="text-xs font-bold text-[var(--mz-t2,var(--text-theme-primary))]">
						{t('themeStudio.shareCodeLabel')}
					</label>
					<div className="flex gap-2">
						<input
							id="mz-share-code-input"
							type="text"
							readOnly
							value={shareCode}
							className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border font-mono text-xs"
							style={{
								background: 'var(--mz-chat, var(--theme-setting-primary))',
								borderColor: 'var(--mz-line, var(--border-primary))',
								color: 'var(--mz-t1, var(--text-theme-message))'
							}}
						/>
						<button
							type="button"
							onClick={handleCopyCode}
							className="px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
							style={{
								background: 'var(--mz-accent, var(--button-theme-primary))',
								color: 'var(--mz-on-accent, #ffffff)'
							}}
						>
							<MezonIcon icon={MzIcons16.mzCopy} />
							<span>{t('themeStudio.copyCode')}</span>
						</button>
					</div>
				</div>

				<div className="flex flex-col gap-1.5">
					<label htmlFor="mz-json-io-textarea" className="text-xs font-bold text-[var(--mz-t2,var(--text-theme-primary))]">
						{t('themeStudio.jsonConfigLabel')}
					</label>
					<textarea
						id="mz-json-io-textarea"
						rows={7}
						value={inputText}
						onChange={(e) => setInputText(e.target.value)}
						className="w-full px-2.5 py-2 rounded-lg border font-mono text-xs resize-y"
						style={{
							background: 'var(--mz-chat, var(--theme-setting-primary))',
							borderColor: 'var(--mz-line, var(--border-primary))',
							color: 'var(--mz-t1, var(--text-theme-message))'
						}}
					/>
				</div>

				{errorMsg && (
					<div
						role="alert"
						data-testid="mz-import-error"
						className="px-3 py-2 rounded-lg border text-xs font-semibold"
						style={{
							background: 'color-mix(in srgb, var(--mz-danger, #fa6863) 12%, var(--mz-raised, var(--bg-modal-theme)))',
							borderColor: 'var(--mz-danger, #fa6863)',
							color: 'var(--mz-danger, #fa6863)'
						}}
					>
						{errorMsg}
					</div>
				)}

				<div className="flex items-center justify-between gap-2 flex-wrap pt-1">
					<button
						type="button"
						onClick={handleDownloadJson}
						className="px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
						style={{
							background: 'var(--mz-hover, var(--bg-hover))',
							borderColor: 'var(--mz-line, var(--border-primary))',
							color: 'var(--mz-t1, var(--text-theme-message))'
						}}
					>
						<MezonIcon icon={MzIcons16.mzDownload} />
						<span>{t('themeStudio.downloadJson')}</span>
					</button>
					<button
						type="button"
						data-testid="mz-apply-import-btn"
						onClick={handleImportSubmit}
						className="px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
						style={{
							background: 'var(--mz-accent, var(--button-theme-primary))',
							color: 'var(--mz-on-accent, #ffffff)'
						}}
					>
						{t('themeStudio.applyImport')}
					</button>
				</div>
			</div>
		</div>
	);
};

export default ImportExportModal;
