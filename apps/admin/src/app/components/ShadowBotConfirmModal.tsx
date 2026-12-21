import { useId, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

interface ShadowBotConfirmModalProps {
	message: string;
	onCancel: () => void;
	onConfirm: () => void;
}

export default function ShadowBotConfirmModal({ message, onCancel, onConfirm }: ShadowBotConfirmModalProps) {
	const { t } = useTranslation('adminApplication');
	const dialogRef = useRef<HTMLDialogElement>(null);
	const titleId = useId();
	const messageId = useId();

	useLayoutEffect(() => {
		const dialog = dialogRef.current;
		dialog?.showModal();
		return () => dialog?.close();
	}, []);

	return (
		<dialog
			ref={dialogRef}
			aria-labelledby={titleId}
			aria-describedby={messageId}
			onCancel={onCancel}
			className="m-auto w-[480px] rounded-md bg-white p-0 text-inherit backdrop:bg-[#000000e6] dark:bg-[#313338]"
		>
			<div className="flex flex-col gap-5 px-4 pt-4 pb-5">
				<h2 id={titleId} className="text-[20px] font-semibold">
					{t('createPopup.shadowConfirm.title')}
				</h2>
				<p id={messageId} className="text-[14px]">
					{message}
				</p>
			</div>
			<div className="flex justify-end items-center gap-4 p-4 text-[14px] font-medium border-t dark:border-[#1e1f22]">
				<button type="button" className="hover:underline text-zinc-800 dark:text-zinc-200" onClick={onCancel}>
					{t('createPopup.buttons.cancel')}
				</button>
				<button type="button" onClick={onConfirm} className="rounded px-5 py-[9px] text-white bg-blue-600 hover:bg-blue-800">
					{t('createPopup.buttons.confirm')}
				</button>
			</div>
		</dialog>
	);
}
