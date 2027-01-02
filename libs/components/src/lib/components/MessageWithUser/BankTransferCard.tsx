import { MezonIcon, MzIcons20 } from '@mezon/ui';
import type { IBankTransferOnMessage } from '@mezon/utils';
import { extractBankTransfer, findAccountUtf16Range, generateVietQr, getVietnamBankByBin } from '@mezon/utils';
import type { CSSProperties, MouseEvent } from 'react';
import { memo, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import QRCode from 'react-qr-code';
import ModalLayout from '../Modal';

const CARD_QR_SIZE = 99;
const MODAL_QR_SIZE = 264;
const IMAGES_URL = `${process.env.NODE_ENV === 'production' ? '/chat' : ''}/assets/images`;
const CARD_BACKGROUND: CSSProperties = {
	backgroundColor: '#1c1d21',
	backgroundImage: `url("${IMAGES_URL}/bank-card-pattern.svg"), linear-gradient(135deg, #35373d, #1c1d21)`,
	backgroundOrigin: 'border-box',
	backgroundRepeat: 'no-repeat',
	backgroundSize: 'cover'
};

type BankTransferProps = {
	transfer: IBankTransferOnMessage;
};

const BankTitle = ({ transfer, className }: BankTransferProps & { className: string }) => {
	const { t } = useTranslation('message');
	const bank = getVietnamBankByBin(transfer.bin);
	const title = bank ? t('bankTransfer.bankName', { name: bank.shortName }) : t('bankTransfer.unknownBank', { bin: transfer.bin });

	return (
		<div className="flex items-center gap-2 flex-1 min-w-0">
			{bank ? (
				<img
					src={`${IMAGES_URL}/banks/${bank.bin}.png`}
					alt=""
					draggable={false}
					className="size-8 shrink-0 rounded-lg bg-white object-cover select-none"
				/>
			) : (
				<div className="size-8 shrink-0 rounded-lg bg-white flex items-center justify-center text-[9px] font-bold text-[#1c1d21] select-none">
					BANK
				</div>
			)}
			<span className={`truncate text-sm ${className}`}>{title}</span>
		</div>
	);
};

const BankTransferQrModal = ({ transfer, onClose }: BankTransferProps & { onClose: () => void }) => {
	const { t } = useTranslation('message');

	return (
		<ModalLayout onClose={onClose}>
			<div aria-hidden="true" className="fixed inset-0 bg-black/30 backdrop-blur-md pointer-events-none" />
			<div
				data-mz-portal-modal="true"
				className="relative w-[340px] max-w-full flex flex-col items-center gap-4 p-4 rounded-xl bg-theme-setting-primary shadow-lg"
			>
				<div className="flex items-center gap-2 w-full min-w-0">
					<BankTitle transfer={transfer} className="text-theme-primary" />
					<button
						type="button"
						onClick={onClose}
						aria-label={t('bankTransfer.close')}
						className="shrink-0 size-6 flex items-center justify-center rounded-md text-theme-primary bg-item-theme-hover"
					>
						<MezonIcon icon={MzIcons20.mzClose} />
					</button>
				</div>
				<div className="p-5 rounded-xl bg-white max-w-full">
					<QRCode value={generateVietQr(transfer)} size={MODAL_QR_SIZE} level="L" className="block max-w-full h-auto" />
				</div>
				<div className="flex flex-col items-center gap-1 w-full min-w-0">
					<span className="max-w-full truncate text-xl font-bold text-theme-primary-active">{transfer.acc}</span>
					<span className="max-w-full truncate text-sm text-theme-primary">{transfer.name ?? t('bankTransfer.scanToTransfer')}</span>
				</div>
			</div>
		</ModalLayout>
	);
};

const BankCard = ({ transfer }: BankTransferProps) => {
	const { t } = useTranslation('message');
	const [openQrModal, closeQrModal] = useModal(() => <BankTransferQrModal transfer={transfer} onClose={closeQrModal} />, [transfer]);

	const handleQrClick = useCallback(
		(event: MouseEvent<HTMLButtonElement>) => {
			event.stopPropagation();
			openQrModal();
		},
		[openQrModal]
	);

	return (
		<div className="w-full min-w-0 mt-1">
			<div
				style={CARD_BACKGROUND}
				className="w-[330px] max-w-full flex flex-col gap-2 p-3 rounded-xl border border-solid border-white/10 overflow-hidden"
			>
				<BankTitle transfer={transfer} className="text-white/85" />
				<div className="flex items-end gap-3 min-w-0">
					<div className="flex flex-col gap-0.5 flex-1 min-w-0">
						<span className="truncate text-base font-bold text-white">{transfer.acc}</span>
						<span className="truncate text-[13px] text-white/70">{transfer.name ?? t('bankTransfer.scanToTransfer')}</span>
					</div>
					<button
						type="button"
						onClick={handleQrClick}
						aria-label={t('bankTransfer.scanToTransfer')}
						className="shrink-0 p-2 rounded-md bg-white cursor-pointer"
					>
						<QRCode value={generateVietQr(transfer)} size={CARD_QR_SIZE} level="L" className="block" />
					</button>
				</div>
			</div>
		</div>
	);
};

type BankTransferCardProps = {
	content: unknown;
	text?: string;
};

const BankTransferCard = ({ content, text }: BankTransferCardProps) => {
	const transfer = useMemo(() => {
		const metadata = extractBankTransfer(content);
		return metadata && text && findAccountUtf16Range(text, metadata.acc) ? metadata : undefined;
	}, [content, text]);

	return transfer ? <BankCard transfer={transfer} /> : null;
};

export default memo(BankTransferCard);
