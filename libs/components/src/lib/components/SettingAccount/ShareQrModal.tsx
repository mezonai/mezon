import { mezonAppIcon } from '@mezon/assets';
import { useTheme } from '@mezon/themes';
import { MezonIcon, MzIcons16, MzIcons20, SpinningIcon } from '@mezon/ui';
import { createImgproxyUrl, writePngToClipboard } from '@mezon/utils';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import ModalLayout from '../Modal';
import { AVATAR_SIZE, CARD_WIDTH, LOGO_SIZE, ProfileQrCard, QR_SIZE } from './ProfileQrCard';

const DEFAULT_LOGO = mezonAppIcon;

type ShareQrModalProps = {
	onClose: () => void;
	value: string;
	displayName: string;
	avatarUrl: string;
} & ({ kind: 'profile'; userId: string; username: string } | { kind: 'clan'; memberCount: number; expiryTimeSeconds?: number });

export const formatInviteExpiryTime = (expiryTimeSeconds?: number, locale?: string): string => {
	if (typeof expiryTimeSeconds !== 'number' || !Number.isFinite(expiryTimeSeconds) || expiryTimeSeconds <= 0) {
		return '';
	}
	return new Date(expiryTimeSeconds * 1000).toLocaleString(locale || undefined, {
		year: 'numeric',
		month: 'short',
		day: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit'
	});
};

const drawRoundedRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
	ctx.beginPath();
	ctx.moveTo(x + r, y);
	ctx.lineTo(x + w - r, y);
	ctx.quadraticCurveTo(x + w, y, x + w, y + r);
	ctx.lineTo(x + w, y + h - r);
	ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
	ctx.lineTo(x + r, y + h);
	ctx.quadraticCurveTo(x, y + h, x, y + h - r);
	ctx.lineTo(x, y + r);
	ctx.quadraticCurveTo(x, y, x + r, y);
	ctx.closePath();
};

const drawThemeBackground = (ctx: CanvasRenderingContext2D, cardWidth: number, cardHeight: number, themeName: string, computedBg?: string) => {
	ctx.save();
	drawRoundedRect(ctx, 0, 0, cardWidth, cardHeight, 28);
	ctx.clip();

	switch (themeName) {
		case 'light': {
			ctx.fillStyle = '#f8fafc';
			ctx.fillRect(0, 0, cardWidth, cardHeight);
			break;
		}
		case 'sunrise': {
			const grad = ctx.createLinearGradient(0, 0, cardWidth, cardHeight);
			grad.addColorStop(0, '#e0c3fc');
			grad.addColorStop(0.35, '#fbc2eb');
			grad.addColorStop(0.7, '#fcd5ce');
			grad.addColorStop(1, '#fff1eb');
			ctx.fillStyle = grad;
			ctx.fillRect(0, 0, cardWidth, cardHeight);
			break;
		}
		case 'cisher': {
			const grad = ctx.createLinearGradient(0, 0, cardWidth, cardHeight);
			grad.addColorStop(0, '#fef08a');
			grad.addColorStop(0.5, '#fed7aa');
			grad.addColorStop(1, '#ffedd5');
			ctx.fillStyle = grad;
			ctx.fillRect(0, 0, cardWidth, cardHeight);
			ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
			ctx.fillRect(0, 0, cardWidth, cardHeight);
			break;
		}
		case 'redDark': {
			const grad = ctx.createLinearGradient(0, 0, cardWidth, cardHeight);
			grad.addColorStop(0, '#2a0505');
			grad.addColorStop(0.5, '#450a0a');
			grad.addColorStop(1, '#5c0d11');
			ctx.fillStyle = grad;
			ctx.fillRect(0, 0, cardWidth, cardHeight);
			break;
		}
		case 'purple_haze': {
			const grad = ctx.createLinearGradient(0, 0, cardWidth, cardHeight);
			grad.addColorStop(0, '#190a28');
			grad.addColorStop(0.5, '#2e1065');
			grad.addColorStop(1, '#3b0764');
			ctx.fillStyle = grad;
			ctx.fillRect(0, 0, cardWidth, cardHeight);
			break;
		}
		case 'abyss_dark': {
			const grad = ctx.createLinearGradient(0, 0, cardWidth, cardHeight);
			grad.addColorStop(0, '#0a0e1a');
			grad.addColorStop(0.5, '#172554');
			grad.addColorStop(1, '#311042');
			ctx.fillStyle = grad;
			ctx.fillRect(0, 0, cardWidth, cardHeight);
			break;
		}
		case 'berrynade': {
			const grad = ctx.createLinearGradient(0, 0, cardWidth, cardHeight);
			grad.addColorStop(0, '#2e081f');
			grad.addColorStop(0.5, '#3b1808');
			grad.addColorStop(1, '#4a2b08');
			ctx.fillStyle = grad;
			ctx.fillRect(0, 0, cardWidth, cardHeight);
			break;
		}
		case 'sunset': {
			const grad = ctx.createLinearGradient(0, 0, cardWidth, cardHeight);
			grad.addColorStop(0, '#1c0f33');
			grad.addColorStop(0.5, '#2e1438');
			grad.addColorStop(1, '#451f28');
			ctx.fillStyle = grad;
			ctx.fillRect(0, 0, cardWidth, cardHeight);
			break;
		}
		case 'dark':
		default: {
			if (computedBg && (computedBg.startsWith('#') || computedBg.startsWith('rgb'))) {
				ctx.fillStyle = computedBg;
			} else {
				ctx.fillStyle = '#26272b';
			}
			ctx.fillRect(0, 0, cardWidth, cardHeight);
			break;
		}
	}

	ctx.restore();
};

const loadImage = (src: string): Promise<HTMLImageElement | null> => {
	if (!src) return Promise.resolve(null);
	return new Promise((resolve) => {
		const img = new Image();
		img.crossOrigin = 'anonymous';
		img.onload = () => resolve(img);
		img.onerror = () => {
			if (src.startsWith('data:')) {
				const img2 = new Image();
				img2.onload = () => resolve(img2);
				img2.onerror = () => resolve(null);
				img2.src = src;
			} else {
				resolve(null);
			}
		};
		img.src = src;
	});
};

const drawSquareImage = (ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, size: number) => {
	const side = Math.min(img.naturalWidth, img.naturalHeight);
	ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, x, y, size, size);
};

const loadAvatarImage = async (url: string): Promise<HTMLImageElement | null> => {
	if (!url) return null;
	const proxyUrl = createImgproxyUrl(url, { width: 160, height: 160, resizeType: 'fill-down' });
	let img = await loadImage(proxyUrl);
	if (!img) {
		img = await loadImage(url);
	}
	return img;
};

export const ShareQrModal = (props: ShareQrModalProps) => {
	const { value, displayName, avatarUrl, onClose } = props;
	const { currentTheme } = useTheme();
	const { t, i18n } = useTranslation(['accountSetting', 'invitation']);
	const isClan = props.kind === 'clan';
	const username = isClan ? '' : props.username;
	const downloadName = isClan ? `mezon-clan-qr-${displayName}.png` : `mezon-qr-${username || 'profile'}.png`;
	const subtitle = isClan
		? props.memberCount > 0
			? t('invitation:acceptModal.memberCount', { count: props.memberCount })
			: t('invitation:modal.clanInvite')
		: username && `@${username}`;
	const formattedExpiryTime = formatInviteExpiryTime(isClan ? props.expiryTimeSeconds : undefined, i18n?.language);

	const containerRef = useRef<HTMLDivElement | null>(null);
	const modalCardRef = useRef<HTMLDivElement | null>(null);
	const fileInputRef = useRef<HTMLInputElement | null>(null);
	const menuRef = useRef<HTMLDivElement | null>(null);

	const [customCenterLogo, setCustomCenterLogo] = useState<string | null>(DEFAULT_LOGO);
	const [isMenuOpen, setIsMenuOpen] = useState(false);
	const [isCopiedImg, setIsCopiedImg] = useState(false);
	const [isCopiedLink, setIsCopiedLink] = useState(false);
	const [isDownloading, setIsDownloading] = useState(false);

	useEffect(() => {
		if (!isMenuOpen) return;
		const handleOutsideClick = (e: MouseEvent | TouchEvent) => {
			if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
				setIsMenuOpen(false);
			}
		};

		document.addEventListener('mousedown', handleOutsideClick, true);
		document.addEventListener('touchstart', handleOutsideClick, true);

		return () => {
			document.removeEventListener('mousedown', handleOutsideClick, true);
			document.removeEventListener('touchstart', handleOutsideClick, true);
		};
	}, [isMenuOpen]);

	const handleSelectLogo = useCallback(() => {
		setIsMenuOpen(false);
		fileInputRef.current?.click();
	}, []);

	const handleFileChange = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => {
			const file = e.target.files?.[0];
			if (!file) return;
			const reader = new FileReader();
			reader.onload = (ev) => {
				const result = ev.target?.result;
				if (typeof result === 'string') {
					setCustomCenterLogo(result);
					toast.success(t('qrProfile.logoUpdatedSuccess'));
				}
			};
			reader.readAsDataURL(file);
			e.target.value = '';
		},
		[t]
	);

	const handleUseDefaultMezonLogo = useCallback(() => {
		setIsMenuOpen(false);
		setCustomCenterLogo(DEFAULT_LOGO);
		toast.success(t('qrProfile.logoResetDefault'));
	}, [t]);

	const handleUseAvatar = useCallback(() => {
		setIsMenuOpen(false);
		setCustomCenterLogo(null);
		toast.info(isClan ? t('qrProfile.logoUpdatedSuccess') : t('qrProfile.avatarAppliedSuccess'));
	}, [isClan, t]);

	const buildCanvas = useCallback(async (): Promise<HTMLCanvasElement | null> => {
		if (!containerRef.current) return null;
		const svg = containerRef.current.querySelector('svg');
		if (!svg) return null;

		const serializer = new XMLSerializer();
		const svgString = serializer.serializeToString(svg);
		const svgBase64 = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svgString)))}`;

		const [qrImg, centerLogoImg, avatarImg] = await Promise.all([
			loadImage(svgBase64),
			customCenterLogo ? loadImage(customCenterLogo) : null,
			loadAvatarImage(avatarUrl)
		]);

		if (!qrImg) return null;

		const cardWidth = CARD_WIDTH + 48;
		const centerX = cardWidth / 2;
		const avatarY = 24;
		const cardTop = avatarY + AVATAR_SIZE / 2;
		const nameY = avatarY + AVATAR_SIZE + 12;
		const subtitleY = nameY + 24;
		const qrY = subtitleY + (subtitle ? 20 : 0) + 28;
		const cardBottom = qrY + QR_SIZE + 32;
		const cardHeight = cardBottom + 24;

		const scale = 3;
		const canvas = document.createElement('canvas');
		canvas.width = cardWidth * scale;
		canvas.height = cardHeight * scale;

		const ctx = canvas.getContext('2d');
		if (!ctx) return null;
		ctx.scale(scale, scale);

		let domBgColor = '';
		if (modalCardRef.current) {
			const comp = window.getComputedStyle(modalCardRef.current);
			if (comp.backgroundColor && comp.backgroundColor !== 'transparent' && comp.backgroundColor !== 'rgba(0, 0, 0, 0)') {
				domBgColor = comp.backgroundColor;
			}
		}

		drawThemeBackground(ctx, cardWidth, cardHeight, currentTheme || 'dark', domBgColor);

		ctx.save();
		ctx.shadowColor = 'rgba(0, 0, 0, 0.18)';
		ctx.shadowBlur = 18;
		ctx.shadowOffsetY = 6;
		drawRoundedRect(ctx, (cardWidth - CARD_WIDTH) / 2, cardTop, CARD_WIDTH, cardBottom - cardTop, 16);
		ctx.fillStyle = '#ffffff';
		ctx.fill();
		ctx.restore();

		const initial = (username || displayName).charAt(0).toUpperCase();
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.save();
		ctx.beginPath();
		ctx.arc(centerX, cardTop, AVATAR_SIZE / 2, 0, Math.PI * 2);
		ctx.fillStyle = '#ffffff';
		ctx.fill();
		ctx.beginPath();
		ctx.arc(centerX, cardTop, AVATAR_SIZE / 2 - 3, 0, Math.PI * 2);
		ctx.clip();
		if (avatarImg) {
			drawSquareImage(ctx, avatarImg, centerX - AVATAR_SIZE / 2 + 3, avatarY + 3, AVATAR_SIZE - 6);
		} else {
			ctx.fillStyle = '#4f46e5';
			ctx.fill();
			ctx.fillStyle = '#ffffff';
			ctx.font = 'bold 20px system-ui, sans-serif';
			ctx.fillText(initial, centerX, cardTop);
		}
		ctx.restore();

		ctx.fillStyle = '#0f172a';
		ctx.font = 'bold 18px system-ui, sans-serif';
		ctx.fillText(displayName, centerX, nameY + 12, CARD_WIDTH - 40);
		if (subtitle) {
			ctx.fillStyle = '#64748b';
			ctx.font = '14px system-ui, sans-serif';
			ctx.fillText(subtitle, centerX, subtitleY + 10, CARD_WIDTH - 40);
		}

		ctx.drawImage(qrImg, centerX - QR_SIZE / 2, qrY, QR_SIZE, QR_SIZE);
		const logo = customCenterLogo ? centerLogoImg : avatarImg;
		if (logo) {
			const x = centerX - LOGO_SIZE / 2;
			const y = qrY + (QR_SIZE - LOGO_SIZE) / 2;
			drawRoundedRect(ctx, x, y, LOGO_SIZE, LOGO_SIZE, 8);
			ctx.fillStyle = '#ffffff';
			ctx.fill();
			ctx.save();
			drawRoundedRect(ctx, x + 2, y + 2, LOGO_SIZE - 4, LOGO_SIZE - 4, 6);
			ctx.clip();
			drawSquareImage(ctx, logo, x + 2, y + 2, LOGO_SIZE - 4);
			ctx.restore();
		}

		return canvas;
	}, [avatarUrl, customCenterLogo, currentTheme, displayName, username, subtitle]);

	const handleCopyQR = useCallback(async () => {
		if (isCopiedImg || !containerRef.current?.querySelector('svg')) return;
		const copied = await writePngToClipboard(async () => {
			const canvas = await buildCanvas();
			return canvas ? new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png')) : null;
		});
		if (!copied) return;
		toast.success(t('qrProfile.qrCopiedSuccess'));
		setIsCopiedImg(true);
		setTimeout(() => setIsCopiedImg(false), 2000);
	}, [buildCanvas, isCopiedImg, t]);

	const handleCopyLink = useCallback(async () => {
		if (isCopiedLink) return;
		try {
			await navigator.clipboard.writeText(value);
			toast.success(isClan ? t('qrProfile.copiedLink') : t('qrProfile.profileLinkCopied'));
			setIsCopiedLink(true);
			setTimeout(() => setIsCopiedLink(false), 2000);
		} catch (err) {
			console.error(err);
		}
	}, [value, isClan, isCopiedLink, t]);

	const handleDownloadQR = useCallback(async () => {
		if (isDownloading) return;
		setIsDownloading(true);
		const canvas = await buildCanvas();
		if (!canvas) {
			setIsDownloading(false);
			return;
		}
		canvas.toBlob((blob) => {
			if (!blob) {
				setIsDownloading(false);
				return;
			}
			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = url;
			a.download = downloadName;
			a.click();
			URL.revokeObjectURL(url);
			setIsDownloading(false);
			toast.success(t('qrProfile.qrDownloaded'));
		});
	}, [buildCanvas, downloadName, isDownloading, t]);

	return (
		<ModalLayout onClose={onClose}>
			<div
				ref={modalCardRef}
				className="mz-glass-modal relative flex flex-col items-center rounded-2xl overflow-hidden shadow-2xl select-none bg-theme-primary text-theme-primary border-theme-primary"
				style={{
					width: 380
				}}
			>
				<div className="w-full flex items-center justify-between px-5 pt-5 pb-1 z-20">
					<button
						type="button"
						onClick={onClose}
						className="w-9 h-9 flex items-center justify-center rounded-full bg-theme-setting-nav bg-item-theme-hover text-theme-primary transition-colors cursor-pointer border-theme-primary"
						aria-label={t('qrProfile.close')}
					>
						<MezonIcon icon={MzIcons16.mzClose} className="text-[var(--mz-icon)]" />
					</button>

					<div className="relative" ref={menuRef}>
						<button
							type="button"
							onClick={() => setIsMenuOpen((prev) => !prev)}
							className={`w-9 h-9 flex items-center justify-center rounded-full transition-colors cursor-pointer border-theme-primary ${
								isMenuOpen ? 'bg-indigo-600 text-white shadow-md' : 'bg-theme-setting-nav bg-item-theme-hover text-theme-primary'
							}`}
							title={t('qrProfile.customizeLogo')}
							aria-label={t('qrProfile.customizeLogo')}
						>
							<MezonIcon icon={MzIcons16.mzEdit} className={isMenuOpen ? '' : 'text-[var(--mz-icon)]'} />
						</button>

						{isMenuOpen && (
							<div
								className="absolute right-0 mt-2 w-56 rounded-xl bg-theme-setting-nav border-theme-primary shadow-2xl p-1.5 z-50 flex flex-col gap-1 text-theme-primary"
								style={{ boxShadow: '0 8px 24px rgba(0,0,0,0.4)' }}
							>
								<div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-theme-secondary">
									{t('qrProfile.centerLogo')}
								</div>

								<button
									type="button"
									onClick={handleSelectLogo}
									className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-theme-primary bg-item-theme-hover transition-colors text-left w-full cursor-pointer mz-hover"
								>
									<div className="w-5 h-5 flex items-center justify-center shrink-0">
										<MezonIcon icon={MzIcons16.mzCamera} className="text-[var(--mz-icon)]" />
									</div>
									<span className="truncate">{t('qrProfile.chooseFromDevice')}</span>
								</button>

								{customCenterLogo !== DEFAULT_LOGO && (
									<button
										type="button"
										onClick={handleUseDefaultMezonLogo}
										className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-theme-primary bg-item-theme-hover transition-colors text-left w-full cursor-pointer mz-hover"
									>
										<div className="w-5 h-5 flex items-center justify-center shrink-0">
											<img src={DEFAULT_LOGO} className="w-4 h-4 object-contain rounded" alt="Mezon Logo" />
										</div>
										<span className="truncate">{t('qrProfile.resetDefaultLogo')}</span>
									</button>
								)}

								{avatarUrl && customCenterLogo !== null && (
									<button
										type="button"
										onClick={handleUseAvatar}
										className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-theme-primary bg-item-theme-hover transition-colors text-left w-full cursor-pointer mz-hover"
									>
										<div className="w-5 h-5 flex items-center justify-center shrink-0">
											<MezonIcon icon={MzIcons16.mzUserCircle} className="text-[var(--mz-icon)]" />
										</div>
										<span className="truncate">{isClan ? t('invitation:qrClan.useClanLogo') : t('qrProfile.useMyAvatar')}</span>
									</button>
								)}
							</div>
						)}
					</div>
				</div>

				<div className="flex w-full justify-center px-6 pt-2">
					<ProfileQrCard
						value={value}
						userId={isClan ? undefined : props.userId}
						subtitle={subtitle}
						qrLabel={isClan ? t('invitation:modal.clanInvite') : undefined}
						displayName={displayName}
						username={username}
						avatarUrl={avatarUrl}
						centerLogo={customCenterLogo}
						qrRef={containerRef}
					/>
				</div>

				{formattedExpiryTime && (
					<p className="w-full px-6 pt-3 text-center text-xs text-theme-secondary">
						{t('invitation:modal.expiresAt', { time: formattedExpiryTime })}
					</p>
				)}

				<div className="grid grid-cols-3 gap-3 w-full px-6 pb-5 pt-3.5">
					<button
						type="button"
						onClick={handleCopyQR}
						className={`flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-2xl transition-colors cursor-pointer border-theme-primary ${
							isCopiedImg
								? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
								: 'bg-theme-setting-nav bg-item-theme-hover text-theme-primary'
						}`}
						title={t('qrProfile.copyImage')}
					>
						{isCopiedImg ? (
							<MezonIcon icon={MzIcons20.mzCheck} />
						) : (
							<MezonIcon icon={MzIcons20.mzCopy} className="text-[var(--mz-icon)]" />
						)}
						<span className="text-[11px] font-medium tracking-wide">
							{isCopiedImg ? t('qrProfile.copied') : t('qrProfile.copyImage')}
						</span>
					</button>

					<button
						type="button"
						onClick={handleDownloadQR}
						className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-2xl bg-theme-setting-nav bg-item-theme-hover text-theme-primary border-theme-primary transition-colors cursor-pointer"
						title={t('qrProfile.download')}
					>
						{isDownloading ? (
							<SpinningIcon icon={MzIcons20.mzSpinner} className="text-[var(--mz-icon)]" />
						) : (
							<MezonIcon icon={MzIcons20.mzDownload} className="text-[var(--mz-icon)]" />
						)}
						<span className="text-[11px] font-medium tracking-wide">{t('qrProfile.download')}</span>
					</button>

					<button
						type="button"
						onClick={handleCopyLink}
						className={`flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-2xl transition-colors cursor-pointer border-theme-primary ${
							isCopiedLink
								? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
								: 'bg-theme-setting-nav bg-item-theme-hover text-theme-primary'
						}`}
						title={t('qrProfile.copyLink')}
					>
						{isCopiedLink ? (
							<MezonIcon icon={MzIcons20.mzCheck} />
						) : (
							<MezonIcon icon={MzIcons20.mzLink} className="text-[var(--mz-icon)]" />
						)}
						<span className="text-[11px] font-medium tracking-wide">
							{isCopiedLink ? t('qrProfile.copiedLink') : t('qrProfile.copyLink')}
						</span>
					</button>
				</div>

				<input
					ref={fileInputRef}
					type="file"
					accept="image/*"
					className="hidden"
					onChange={handleFileChange}
					aria-label={t('qrProfile.chooseFromDevice')}
				/>
			</div>
		</ModalLayout>
	);
};
