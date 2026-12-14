import { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';

interface SfuReconnectModalProps {
	loading: boolean;
	networkLost: boolean;
	onRejoin: () => void;
	onExit: () => void;
}

export function SfuReconnectModal({ loading, networkLost, onRejoin, onExit }: SfuReconnectModalProps) {
	const { t } = useTranslation('channelVoice');
	const dialogRef = useRef<HTMLDivElement>(null);
	const titleId = useId();
	const descriptionId = useId();

	useEffect(() => {
		const dialog = dialogRef.current;
		const previousFocus = dialog?.ownerDocument.activeElement as HTMLElement | null;
		dialog?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
		return () => {
			if (previousFocus?.isConnected) previousFocus.focus();
		};
	}, []);

	return (
		<div className="absolute inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-modal-overlay p-5 backdrop-blur-[2px]">
			<div
				ref={dialogRef}
				role="dialog"
				aria-labelledby={titleId}
				aria-describedby={descriptionId}
				aria-busy={loading}
				onKeyDown={(event) => {
					if (event.key === 'Escape') {
						event.preventDefault();
						event.stopPropagation();
						onExit();
					}
					if (event.key === 'Tab') {
						const buttons = dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
						if (!buttons?.length) return;
						const first = buttons[0];
						const last = buttons[buttons.length - 1];
						if (event.shiftKey && event.target === first) {
							event.preventDefault();
							last.focus();
						} else if (!event.shiftKey && event.target === last) {
							event.preventDefault();
							first.focus();
						}
					}
				}}
				className="my-auto w-[338px] max-w-full shrink-0 rounded-2xl border-theme-primary bg-theme-surface p-5 text-theme-primary-active shadow-xl"
			>
				<h2 id={titleId} className="border-b border-color-primary pb-3 text-center text-lg font-semibold text-theme-primary-active">
					{t(networkLost ? 'reconnectModal.weakNetworkTitle' : 'reconnectModal.title')}
				</h2>
				<p id={descriptionId} className="py-5 text-sm leading-[18px] text-theme-primary">
					{t(networkLost ? 'reconnectModal.weakNetworkDescription' : 'reconnectModal.description')}
				</p>
				<div className="flex flex-col gap-3">
					<button
						type="button"
						disabled={loading}
						onClick={onRejoin}
						className="h-11 rounded-full btn-primary btn-primary-hover text-sm font-semibold disabled:cursor-wait disabled:opacity-60"
					>
						{t(loading ? 'reconnectModal.joining' : 'reconnectModal.rejoin')}
					</button>
					<button
						type="button"
						onClick={onExit}
						className="h-11 rounded-full bg-item-theme border-theme-primary text-theme-primary-active text-sm font-semibold bg-item-hover"
					>
						{t('reconnectModal.exit')}
					</button>
				</div>
			</div>
		</div>
	);
}
