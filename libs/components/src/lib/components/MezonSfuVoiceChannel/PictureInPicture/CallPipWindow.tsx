import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { createImgproxyUrl } from '@mezon/utils';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { AvatarImage } from '../../AvatarImage/AvatarImage';
import { LeaveButton } from '../ControlBar/LeaveButton';
import { SfuRaisingHandControl } from '../ControlBar/RaisingHandControl';
import { SFU_CONTROL_BUTTON_CLASS } from '../ControlBar/controlStyles';
import { ScreenShareFocusContext, ScreenShareInPipContext } from '../MyVideoConference/ParticipantTile/SfuScreenShareTile';
import { SFU_VIEWPORT_SCROLL_DEBOUNCE_MS, collectRemoteCameraPeerIds, collectVisibleScrollTileIds } from '../MyVideoConference/sfuCameraViewport';
import { initialPipFocus, pinPipTile, sortPipTiles, stablePipOrder, syncPipFocus, type PipSpeaker, type PipTile } from './pipTiles';

const STRIP_TILE_WIDTH = 149;
const STRIP_TILE_HEIGHT = 93;
const STRIP_GAP = 8;
// Strip tiles are laid out at the size the main room uses and scaled down, so avatar and name shrink with them.
const STRIP_TILE_ZOOM = 0.7;
const TILE_FILL_CLASS = '[&>div]:!h-full [&>div]:!w-full [&>div]:!aspect-auto';

interface CallPipWindowProps {
	pipWindow: Window;
	tiles: PipTile[];
	speakers: ReadonlyMap<string, PipSpeaker>;
	chosenScreenId?: string;
	isAudience: boolean;
	microphoneEnabled: boolean;
	cameraEnabled: boolean;
	showCaptureWarning: boolean;
	raisingHand?: { active: boolean; onToggle: () => void };
	onMicrophoneToggle: () => void;
	onCameraToggle: () => void;
	onLeave: () => void;
	onVisibleCameraPeerIdsChange?: (peerIds: string[]) => void;
}

const usePipWidth = (pipWindow: Window) => {
	const [width, setWidth] = useState(pipWindow.innerWidth);
	useEffect(() => {
		const onResize = () => setWidth(pipWindow.innerWidth);
		onResize();
		pipWindow.addEventListener('resize', onResize);
		return () => pipWindow.removeEventListener('resize', onResize);
	}, [pipWindow]);
	return width;
};

export const CallPipWindow = ({
	pipWindow,
	tiles,
	speakers,
	chosenScreenId,
	isAudience,
	microphoneEnabled,
	cameraEnabled,
	showCaptureWarning,
	raisingHand,
	onMicrophoneToggle,
	onCameraToggle,
	onLeave,
	onVisibleCameraPeerIdsChange
}: CallPipWindowProps) => {
	const { t } = useTranslation('channelVoice');
	const width = usePipWidth(pipWindow);
	const [showMembers, setShowMembers] = useState(true);
	const orderRef = useRef<string[]>([]);
	const stripRef = useRef<HTMLDivElement>(null);
	const lastReportedPeersRef = useRef<string>();

	const visibleCount = Math.max(1, Math.floor((width - STRIP_GAP) / (STRIP_TILE_WIDTH + STRIP_GAP))) + 1;
	const targetOrder = sortPipTiles(tiles, speakers).map((tile) => tile.id);
	orderRef.current = stablePipOrder(orderRef.current, targetOrder, visibleCount);
	const tilesById = new Map(tiles.map((tile) => [tile.id, tile]));
	const orderedTiles = orderRef.current.map((id) => tilesById.get(id)).filter((tile): tile is PipTile => Boolean(tile));

	const [focus, setFocus] = useState(() => initialPipFocus(chosenScreenId, orderedTiles));
	const syncedFocus = syncPipFocus(focus, orderedTiles);
	if (syncedFocus !== focus) setFocus(syncedFocus);

	const pinnedTile = syncedFocus.pinnedId ? tilesById.get(syncedFocus.pinnedId) : undefined;
	const presenter = syncedFocus.screenId ? tilesById.get(syncedFocus.screenId) : undefined;
	const stripTiles = orderedTiles.filter((tile) => tile.id !== pinnedTile?.id);
	const memberCount = tiles.filter((tile) => !tile.isScreen).length;
	const stripVisible = showMembers && stripTiles.length > 0;

	const reportVisibleCameras = useCallback(() => {
		if (!onVisibleCameraPeerIdsChange) return;
		const visibleTiles: PipTile[] = [];
		if (pinnedTile) visibleTiles.push(pinnedTile);
		if (stripVisible) {
			const visibleIds = collectVisibleScrollTileIds(stripRef.current);
			if (visibleIds) {
				visibleTiles.push(...stripTiles.filter((tile) => visibleIds.has(tile.id)));
			} else {
				visibleTiles.push(...stripTiles.slice(0, visibleCount));
			}
		}
		const next = collectRemoteCameraPeerIds(visibleTiles);
		const key = next.join(',');
		if (lastReportedPeersRef.current === key) return;
		lastReportedPeersRef.current = key;
		onVisibleCameraPeerIdsChange(next);
	}, [onVisibleCameraPeerIdsChange, pinnedTile, stripTiles, stripVisible, visibleCount]);

	const reportVisibleCamerasRef = useRef(reportVisibleCameras);
	reportVisibleCamerasRef.current = reportVisibleCameras;
	const scrollReportTimerRef = useRef<number | undefined>(undefined);

	const clearScrollReportTimer = useCallback(() => {
		if (scrollReportTimerRef.current !== undefined) {
			window.clearTimeout(scrollReportTimerRef.current);
			scrollReportTimerRef.current = undefined;
		}
	}, []);

	const scheduleScrollReport = useCallback(() => {
		clearScrollReportTimer();
		scrollReportTimerRef.current = window.setTimeout(() => {
			scrollReportTimerRef.current = undefined;
			reportVisibleCamerasRef.current();
		}, SFU_VIEWPORT_SCROLL_DEBOUNCE_MS);
	}, [clearScrollReportTimer]);

	useEffect(() => clearScrollReportTimer, [clearScrollReportTimer]);

	useEffect(() => {
		clearScrollReportTimer();
		reportVisibleCameras();
	}, [clearScrollReportTimer, reportVisibleCameras]);

	useEffect(() => {
		if (!onVisibleCameraPeerIdsChange || !stripVisible) return;
		const container = stripRef.current;
		const ObserverCtor =
			(pipWindow as Window & { ResizeObserver?: typeof ResizeObserver }).ResizeObserver ??
			(typeof ResizeObserver !== 'undefined' ? ResizeObserver : undefined);
		if (!container || !ObserverCtor) return;
		const observer = new ObserverCtor(() => reportVisibleCamerasRef.current());
		observer.observe(container);
		return () => observer.disconnect();
	}, [onVisibleCameraPeerIdsChange, pipWindow, stripVisible]);
	const microphoneLabel = t(microphoneEnabled ? 'turnOffMicrophone' : 'turnOnMicrophone');
	const cameraLabel = t(cameraEnabled ? 'turnOffCamera' : 'turnOnCamera');
	const membersLabel = t(showMembers ? 'pip.hideMembers' : 'pip.showMembers');

	return createPortal(
		<div className="flex h-screen w-screen flex-col overflow-hidden bg-[#11111b] text-white">
			{presenter && (
				<div className="flex h-9 shrink-0 items-center gap-2 border-b border-white/10 bg-theme-setting-nav px-3 text-sm text-theme-primary-active">
					<AvatarImage
						username={presenter.displayName}
						alt={presenter.displayName}
						src={presenter.avatar}
						srcImgProxy={
							presenter.avatar ? createImgproxyUrl(presenter.avatar, { width: 100, height: 100, resizeType: 'fill-down' }) : undefined
						}
						className="!h-7 !w-7 !min-h-7 !min-w-7"
					/>
					<span className="truncate">{t('pip.presenter', { name: presenter.displayName })}</span>
				</div>
			)}
			<ScreenShareInPipContext.Provider value={true}>
				<div className="relative flex min-h-0 flex-1 flex-col gap-2">
					{pinnedTile && (
						<div className={`group relative min-h-0 flex-1 ${TILE_FILL_CLASS}`}>
							<ScreenShareFocusContext.Provider value={true}>{pinnedTile.content}</ScreenShareFocusContext.Provider>
							<span className="pointer-events-none absolute right-1 top-1 z-10 !h-auto !w-auto rounded-md bg-black/60 p-1">
								<MezonIcon icon={MzIcons16.mzPin} className="text-white" />
							</span>
						</div>
					)}
					{stripVisible && (
						<div
							ref={stripRef}
							onScroll={scheduleScrollReport}
							className="flex shrink-0 gap-2 overflow-x-auto px-2 [&::-webkit-scrollbar]:h-[6px] [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#6d6f77]"
							onWheel={(event) => {
								event.currentTarget.scrollLeft += event.deltaY;
							}}
						>
							{stripTiles.map((tile) => (
								<button
									key={tile.id}
									data-tile-id={tile.id}
									type="button"
									title={t('pip.pin', { name: tile.displayName })}
									className="group relative shrink-0 overflow-hidden rounded-xl text-left first:ml-auto last:mr-auto"
									style={{ width: STRIP_TILE_WIDTH, height: STRIP_TILE_HEIGHT }}
									onClick={() => setFocus((current) => pinPipTile(current, tile))}
								>
									<div
										className={TILE_FILL_CLASS}
										style={{
											zoom: STRIP_TILE_ZOOM,
											width: STRIP_TILE_WIDTH / STRIP_TILE_ZOOM,
											height: STRIP_TILE_HEIGHT / STRIP_TILE_ZOOM
										}}
									>
										{tile.content}
									</div>
									<span className="pointer-events-none absolute right-1 top-1 z-10 rounded-md bg-black/60 p-1 opacity-0 group-hover:opacity-100">
										<MezonIcon icon={MzIcons16.mzPinOff} className="text-white" />
									</span>
								</button>
							))}
						</div>
					)}
					{stripTiles.length > 0 && (
						<button
							type="button"
							title={membersLabel}
							aria-label={membersLabel}
							className="absolute left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-full bg-[#2b2b2b] p-0.5 pr-2 text-sm text-white"
							style={{ bottom: stripVisible ? STRIP_TILE_HEIGHT + 2 * STRIP_GAP : STRIP_GAP }}
							onClick={() => setShowMembers((visible) => !visible)}
						>
							<MezonIcon icon={showMembers ? MzIcons20.mzChevronDown : MzIcons20.mzChevronUp} />
							<MezonIcon icon={MzIcons20.mzMembers} />
							<span>{memberCount}</span>
						</button>
					)}
				</div>
			</ScreenShareInPipContext.Provider>
			{showCaptureWarning && (
				<p className="shrink-0 border-t border-white/10 bg-theme-setting-nav px-2 py-1 text-xs text-theme-primary">
					{t('pip.captureWarning')}
				</p>
			)}
			<footer className="flex h-14 shrink-0 items-center justify-center gap-3 border-t border-white/10 bg-theme-setting-nav px-2">
				{!isAudience && (
					<>
						<button
							type="button"
							title={microphoneLabel}
							aria-label={microphoneLabel}
							className={SFU_CONTROL_BUTTON_CLASS}
							onClick={onMicrophoneToggle}
						>
							<MezonIcon icon={microphoneEnabled ? MzIcons20.mzMic : MzIcons20.mzMicOff} className="text-white" />
						</button>
						<button
							type="button"
							title={cameraLabel}
							aria-label={cameraLabel}
							className={SFU_CONTROL_BUTTON_CLASS}
							onClick={onCameraToggle}
						>
							<MezonIcon icon={cameraEnabled ? MzIcons20.mzVideo : MzIcons20.mzVideoOff} className="text-white" />
						</button>
					</>
				)}
				{raisingHand && <SfuRaisingHandControl active={raisingHand.active} onToggle={raisingHand.onToggle} />}
				<LeaveButton onLeave={onLeave} />
			</footer>
		</div>,
		pipWindow.document.body
	) as ReactNode;
};
