import { useEscapeKeyClose, useOnClickOutside } from '@mezon/core';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

export type FileSelectionModalProps = {
	isOpen: boolean;
	onClose: () => void;
	onUploadFile: () => void;
	onCreatePoll?: () => void;
	buttonRef?: React.RefObject<HTMLDivElement>;
};

function FileSelectionModalContent({ onClose, onUploadFile, onCreatePoll, buttonRef }: Omit<FileSelectionModalProps, 'isOpen'>) {
	const { t } = useTranslation('message');
	const modalRef = useRef<HTMLDivElement>(null);
	const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
	useEscapeKeyClose(modalRef, onClose);
	useOnClickOutside(modalRef, onClose, buttonRef);

	const menuItems = [
		{
			icon: <MezonIcon icon={MzIcons20.mzImageAdd} />,
			label: t('fileSelection.uploadFile'),
			onClick: () => {
				onUploadFile();
				onClose();
			}
		},
		...(onCreatePoll
			? [
					{
						icon: <MezonIcon icon={MzIcons20.mzListCheck} className="text-[rgba(7,151,7,1)]" />,
						label: t('fileSelection.createPoll'),
						onClick: () => {
							onCreatePoll();
							onClose();
						}
					}
				]
			: [])
	];

	return (
		<div
			ref={modalRef}
			tabIndex={-1}
			className="mz-glass-elevated absolute bottom-full mb-2 left-0 z-50 bg-theme-setting-primary rounded-xl shadow-xl min-w-[200px] outline-none focus:outline-none"
			onClick={(e) => e.stopPropagation()}
		>
			<div className="p-2 rounded-xl">
				{menuItems.map((item, index) => (
					<button
						key={index}
						onClick={item.onClick}
						onMouseEnter={() => setHoveredIndex(index)}
						onMouseLeave={() => setHoveredIndex(null)}
						className={`mz-hover w-full px-4 py-3 flex items-center gap-3 transition-colors text-left rounded-md ${
							hoveredIndex === index ? 'bg-theme-input text-theme-primary-active' : 'text-theme-primary'
						}`}
						data-e2e={generateE2eId('poll.button.option')}
					>
						<span className={hoveredIndex === index ? 'text-[var(--mz-icon-selected)]' : 'text-[var(--mz-icon)]'}>{item.icon}</span>
						<span className="font-medium text-[15px]">{item.label}</span>
					</button>
				))}
			</div>
		</div>
	);
}

function FileSelectionModal({ isOpen, onClose, onUploadFile, onCreatePoll, buttonRef }: FileSelectionModalProps) {
	if (!isOpen) return null;

	return <FileSelectionModalContent onClose={onClose} onUploadFile={onUploadFile} onCreatePoll={onCreatePoll} buttonRef={buttonRef} />;
}

export default FileSelectionModal;
