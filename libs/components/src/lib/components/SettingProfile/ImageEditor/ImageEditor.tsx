import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { generateE2eId, type ImageSourceObject } from '@mezon/utils';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface ImageEditorProps {
	imageSource: ImageSourceObject;
	onClose: () => void;
	setImageObject: React.Dispatch<React.SetStateAction<ImageSourceObject | null>>;
	setImageCropped: React.Dispatch<React.SetStateAction<File | null>>;
}

const ImageEditor = React.memo(({ imageSource, onClose, setImageObject, setImageCropped }: ImageEditorProps) => {
	const { t } = useTranslation('profileSetting');
	const [zoom, setZoom] = useState<number>(1);
	const [rotation, setRotation] = useState<number>(0);
	const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
	const [dragging, setDragging] = useState<boolean>(false);
	const [start, setStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

	const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
	const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);

	useEffect(() => {
		const bgCanvas = bgCanvasRef.current;
		const overlayCanvas = overlayCanvasRef.current;
		if (!bgCanvas || !overlayCanvas) return;

		const bgCtx = bgCanvas.getContext('2d');
		const overlayCtx = overlayCanvas.getContext('2d');
		if (!bgCtx || !overlayCtx) return;

		const img = new Image();
		img.src = imageSource?.url;
		img.onload = () => {
			bgCanvas.width = overlayCanvas.width = 450;
			bgCanvas.height = overlayCanvas.height = 450;

			setupCanvases(bgCanvas, overlayCanvas, img, zoom, rotation, offset);
		};
	}, [imageSource, zoom, rotation, offset]);
	const setupCanvases = useCallback(
		(
			bgCanvas: HTMLCanvasElement,
			overlayCanvas: HTMLCanvasElement,
			img: HTMLImageElement,
			zoom: number,
			rotation: number,
			offset: { x: number; y: number }
		) => {
			const bgCtx = bgCanvas.getContext('2d')!;
			const overlayCtx = overlayCanvas.getContext('2d')!;

			// Clear canvas
			bgCtx.clearRect(0, 0, bgCanvas.width, bgCanvas.height);
			bgCtx.save();

			// Zoom & Scale calculations
			const baseZoomFactor = 1;
			const scaleX = (bgCanvas.width / img.width) * baseZoomFactor;
			const scaleY = (bgCanvas.height / img.height) * baseZoomFactor;
			const scaleFactor = Math.min(scaleX, scaleY) * zoom;
			let imgWidth = 0;
			let imgHeight = 0;

			if (img.width > img.height) {
				imgHeight = img.height * scaleFactor <= 400 ? 400 : img.height * scaleFactor;
				imgWidth = img.height * scaleFactor <= 400 ? (imgHeight * img.width) / img.height : img.width * scaleFactor;
			} else {
				imgWidth = img.width * scaleFactor <= 400 ? 400 : img.width * scaleFactor;
				imgHeight = img.width * scaleFactor <= 400 ? (imgWidth * img.height) / img.width : img.height * scaleFactor;
			}

			// Center image
			const centerX = bgCanvas.width / 2;
			const centerY = bgCanvas.height / 2;

			bgCtx.translate(centerX + offset.x, centerY + offset.y);
			bgCtx.rotate((rotation * Math.PI) / 180);
			bgCtx.drawImage(img, -imgWidth / 2, -imgHeight / 2, imgWidth, imgHeight);
			bgCtx.restore();

			// Overlay setup
			overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
			overlayCtx.fillStyle = 'rgba(0, 0, 0, 0.5)';
			overlayCtx.fillRect(0, 0, overlayCanvas.width, overlayCanvas.height);

			// Transparent circular area
			const radius = 200;
			overlayCtx.globalCompositeOperation = 'destination-out';
			overlayCtx.beginPath();
			overlayCtx.arc(overlayCanvas.width / 2, overlayCanvas.height / 2, radius, 0, Math.PI * 2);
			overlayCtx.fill();
			overlayCtx.globalCompositeOperation = 'source-over';

			// White border
			overlayCtx.beginPath();
			overlayCtx.arc(overlayCanvas.width / 2, overlayCanvas.height / 2, radius, 0, Math.PI * 2);
			overlayCtx.strokeStyle = 'white';
			overlayCtx.lineWidth = 3;
			overlayCtx.stroke();
		},
		[zoom, rotation, offset]
	);

	const handleZoom = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
		setZoom(parseFloat(event.target.value));
	}, []);

	const handleWheelZoom = useCallback((event: WheelEvent) => {
		event.preventDefault();
		setZoom((prev) => Math.min(2, Math.max(0.5, prev - event.deltaY * 0.001)));
	}, []);
	useEffect(() => {
		const canvas = bgCanvasRef.current;
		if (canvas) {
			canvas.addEventListener('wheel', handleWheelZoom);
			return () => canvas.removeEventListener('wheel', handleWheelZoom);
		}
	}, []);

	const handleRotate = useCallback(() => {
		setRotation((prev) => prev + 90);
	}, []);

	const handleReset = useCallback(() => {
		setZoom(1);
		setRotation(0);
		setOffset({ x: 0, y: 0 });
	}, []);

	const handleMouseDown = useCallback((e: React.MouseEvent) => {
		setDragging(true);
		setStart({ x: e.clientX, y: e.clientY });
	}, []);

	const handleMouseMove = useCallback(
		(e: React.MouseEvent) => {
			if (!dragging) return;
			setOffset((prev) => ({
				x: prev.x + (e.clientX - start.x),
				y: prev.y + (e.clientY - start.y)
			}));
			setStart({ x: e.clientX, y: e.clientY });
		},
		[dragging, start]
	);

	const handleMouseUp = useCallback(() => {
		setDragging(false);
	}, []);

	const handleClose = useCallback(() => {
		setImageObject(null);
		setDragging(false);
		onClose();
	}, [onClose]);

	const handleApply = useCallback(() => {
		const bgCanvas = bgCanvasRef.current;
		if (!bgCanvas) return;

		const tempCanvas = document.createElement('canvas');
		const ctx = tempCanvas.getContext('2d');
		if (!ctx) return;

		// Size of the cropped canvas
		const radius = 200;
		const diameter = radius * 2;
		tempCanvas.width = diameter;
		tempCanvas.height = diameter;

		// Determine the position of the circle on the original canvas
		const centerX = bgCanvas.width / 2;
		const centerY = bgCanvas.height / 2;

		// Crop the image inside the circle
		ctx.beginPath();
		ctx.arc(radius, radius, radius, 0, Math.PI * 2);
		ctx.closePath();

		// Draw the cropped image onto the temporary canvas
		ctx.drawImage(bgCanvas, centerX - radius, centerY - radius, diameter, diameter, 0, 0, diameter, diameter);

		// Export the cropped image
		tempCanvas.toBlob((blob) => {
			if (!blob) return;
			const file = new File([blob], `${imageSource.filename}`, { type: 'image/png' });
			setImageCropped(file);
			handleClose();
		}, 'image/png');
	}, [imageSource, handleClose]);

	return (
		<div className="fixed inset-0 flex items-center justify-center bg-black bg-opacity-70 z-[99999]">
			<div className="bg-theme-setting-primary border-theme-primary rounded-lg text-theme-primary-active text-center flex flex-col items-center w-[600px] max-w-[95vw] h-fit overflow-hidden">
				<ImageEditorHeader handleClose={handleClose} t={t} />
				<ImageEditorCanvas
					bgCanvasRef={bgCanvasRef}
					overlayCanvasRef={overlayCanvasRef}
					handleMouseDown={handleMouseDown}
					handleMouseMove={handleMouseMove}
					handleMouseUp={handleMouseUp}
					t={t}
				/>
				<ImageControls zoom={zoom} handleZoom={handleZoom} handleRotate={handleRotate} t={t} />
				<ImageEditorFooter handleReset={handleReset} handleClose={handleClose} handleApply={handleApply} t={t} />
			</div>
		</div>
	);
});

export default ImageEditor;

// Header
type ImageEditorHeaderProps = {
	handleClose: () => void;
	t: any;
};

const ImageEditorHeader = React.memo(({ handleClose, t }: ImageEditorHeaderProps) => (
	<div className="flex items-center justify-between px-4 py-4 rounded-t-lg w-full font-semibold text-base border-b-theme-primary">
		<span>{t('editImage')}</span>
		<button
			type="button"
			onClick={handleClose}
			className="text-theme-primary text-theme-primary-hover text-base cursor-pointer"
			title={t('close')}
		>
			✕
		</button>
	</div>
));
// Canvas
type ImageEditorCanvasProps = {
	bgCanvasRef: React.RefObject<HTMLCanvasElement>;
	overlayCanvasRef: React.RefObject<HTMLCanvasElement>;
	handleMouseDown: (event: React.MouseEvent<HTMLCanvasElement>) => void;
	handleMouseMove: (event: React.MouseEvent<HTMLCanvasElement>) => void;
	handleMouseUp: (event: React.MouseEvent<HTMLCanvasElement>) => void;
	t: any;
};

const ImageEditorCanvas = React.memo(
	({ bgCanvasRef, overlayCanvasRef, handleMouseDown, handleMouseMove, handleMouseUp, t }: ImageEditorCanvasProps) => (
		<div className="relative flex justify-center items-center w-[450px] h-[450px]">
			<canvas
				ref={bgCanvasRef}
				className="cursor-move absolute"
				onMouseDown={handleMouseDown}
				onMouseMove={handleMouseMove}
				onMouseUp={handleMouseUp}
				title={t('moveImage')}
			></canvas>
			<canvas ref={overlayCanvasRef} className="absolute pointer-events-none"></canvas>
		</div>
	)
);

// Zoom, rotate
type ImageControlsProps = {
	zoom: number;
	handleZoom: (event: React.ChangeEvent<HTMLInputElement>) => void;
	handleRotate: () => void;
	t: any;
};

const ImageControls = React.memo(({ zoom, handleZoom, handleRotate, t }: ImageControlsProps) => (
	<div className="flex flex-row items-center gap-2 p-0.5">
		<MezonIcon icon={MzIcons16.mzFileImage} className="text-[var(--mz-icon)]" />
		<input
			type="range"
			min="0.5"
			max="2"
			step="0.1"
			value={zoom}
			onChange={handleZoom}
			className="w-[150px] my-4 cursor-pointer"
			style={{ accentColor: 'var(--mz-accent-ink, var(--mz-accent, var(--button-theme-primary)))' }}
			title={t('adjustZoom')}
		/>
		<MezonIcon icon={MzIcons20.mzFileImage} className="text-[var(--mz-icon)]" />
		<button
			type="button"
			onClick={handleRotate}
			className="p-1 rounded cursor-pointer text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)]"
			aria-label={t('rotate', { defaultValue: 'Rotate' })}
		>
			<MezonIcon icon={MzIcons20.mzRotateRight} />
		</button>
	</div>
));
// Footer
type ImageEditorFooterProps = {
	handleReset: () => void;
	handleClose: () => void;
	handleApply: () => void;
	t: any;
};

const ImageEditorFooter = React.memo(({ handleReset, handleClose, handleApply, t }: ImageEditorFooterProps) => (
	<div className="flex items-center justify-between px-4 py-4 bg-theme-setting-nav border-t-theme-primary rounded-b-lg w-full">
		<button
			type="button"
			onClick={handleReset}
			className="text-theme-primary text-theme-primary-hover text-sm cursor-pointer"
			title={t('resetChanges')}
			data-e2e={'button.base'}
		>
			{t('reset')}
		</button>
		<div className="flex gap-2">
			<button
				type="button"
				onClick={handleClose}
				className="text-theme-primary-active text-sm hover:underline cursor-pointer"
				title={t('cancelEditing')}
				data-e2e={'button.base'}
			>
				{t('cancel')}
			</button>
			<button
				type="button"
				onClick={handleApply}
				className="btn-primary btn-primary-hover text-sm px-4 py-2 rounded-md cursor-pointer"
				title={t('applyChanges')}
				data-e2e={generateE2eId('user_setting.profile.user_profile.upload.avatar_input.apply_button')}
			>
				{t('apply')}
			</button>
		</div>
	</div>
));
