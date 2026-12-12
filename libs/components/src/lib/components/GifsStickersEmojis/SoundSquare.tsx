/* eslint-disable react-hooks/exhaustive-deps */
import { useChatSending, useCurrentInbox, useEscapeKeyClose, useGifsStickersEmoji } from '@mezon/core';
import type { ChannelsEntity } from '@mezon/store';
import {
	MediaType,
	referencesActions,
	selectAllStickerSuggestion,
	selectCurrentClanId,
	selectCurrentClanName,
	selectDataReferences,
	soundEffectActions,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons32 } from '@mezon/ui';
import type { IMessageSendPayload } from '@mezon/utils';
import { SubPanelName, blankReferenceObj, createImgproxyUrl } from '@mezon/utils';
import type { ApiMessageAttachment, ApiMessageMention, ApiMessageRef } from 'mezon-js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type ChannelMessageBoxProps = {
	mode: number;
	onClose: () => void;
	isTopic?: boolean;
	onSoundSelect?: (soundId: string, soundUrl: string) => void;
};

type SoundPanel = {
	type?: string;
	url?: string;
	id?: string;
};

export interface ClanSound {
	category?: string;
	clan_id?: string;
	create_time?: string;
	creator_id?: string;
	id?: string;
	shortname?: string;
	source?: string;
	logo?: string;
	clan_name?: string;
}

const searchSounds = (sounds: ExtendedApiMessageAttachment[], searchTerm: string) => {
	if (!searchTerm) return sounds;
	const lowerCaseSearchTerm = searchTerm.trim().toLowerCase();
	return sounds.filter((item) => item?.filename?.toLowerCase().includes(lowerCaseSearchTerm));
};

function SoundSquare({ mode, onClose, isTopic = false, onSoundSelect }: ChannelMessageBoxProps) {
	const dispatch = useAppDispatch();
	const channelOrDirect = useCurrentInbox() as ChannelsEntity;
	const { sendMessage } = useChatSending({
		channelOrDirect,
		mode,
		fromTopic: isTopic
	});
	const currentId = useCurrentInbox()?.channel_id;
	const dataReferences = useAppSelector((state) => selectDataReferences(state, currentId ?? ''));
	const isReplyAction = dataReferences.message_ref_id && dataReferences.message_ref_id !== '';
	const { valueInputToCheckHandleSearch, subPanelActive, setSubPanelActive } = useGifsStickersEmoji();

	const currentClanId = useAppSelector(selectCurrentClanId) || '';

	const allStickersInStore = useAppSelector(selectAllStickerSuggestion);
	const allSoundsInStore = useMemo(
		() => allStickersInStore.filter((sticker) => (sticker as any).media_type === MediaType.AUDIO),
		[allStickersInStore]
	);

	useEffect(() => {
		dispatch(soundEffectActions.fetchSoundByUserId({ noCache: false, clanId: currentClanId }));
	}, [dispatch]);

	const userSounds = useMemo(() => {
		return allSoundsInStore.map((sound) => ({
			clan_name: sound.clan_name || 'MY SOUNDS',
			logo: sound.logo || '',
			clan_id: sound.clan_id || '0',
			id: sound.id || '',
			filename: sound.shortname || 'sound.mp3',
			size: 100000,
			url: sound.source || '',
			filetype: 'audio/mpeg'
		}));
	}, [allSoundsInStore]);

	const [searchedSounds, setSearchSounds] = useState<ExtendedApiMessageAttachment[]>([]);

	useEffect(() => {
		const result = searchSounds(userSounds, valueInputToCheckHandleSearch ?? '');
		setSearchSounds(result);
	}, [valueInputToCheckHandleSearch, subPanelActive, userSounds]);

	const handleSend = useCallback(
		(
			content: IMessageSendPayload,
			mentions?: Array<ApiMessageMention>,
			attachments?: Array<ApiMessageAttachment>,
			references?: Array<ApiMessageRef>
		) => {
			sendMessage(content, mentions, attachments, references);
		},
		[sendMessage]
	);

	// get list clan logo to show on leftside
	const categoryLogo = useMemo(() => {
		return userSounds
			.map((sound) => ({
				id: sound.clan_id,
				type: sound.clan_name,
				url: sound.logo
			}))
			.filter((sound, index, self) => index === self.findIndex((s) => s.id === sound.id));
	}, [userSounds]);

	const [selectedType, setSelectedType] = useState('');
	const categoryRefs = useRef<{ [key: string]: HTMLDivElement | null }>({});
	const containerRef = useRef<HTMLDivElement>(null);

	const modalRef = useRef<HTMLDivElement>(null);
	useEscapeKeyClose(modalRef, onClose);

	const onClickSendSound = useCallback(
		(sound: ExtendedApiMessageAttachment) => {
			if (onSoundSelect) {
				onSoundSelect(sound.id || '', sound.url || '');
				onClose();
				return;
			}

			if (isReplyAction) {
				handleSend({ t: '' }, [], [sound], [dataReferences]);
				dispatch(
					referencesActions.setDataReferences({
						channelId: currentId as string,
						dataReferences: blankReferenceObj as ApiMessageRef
					})
				);
			} else {
				handleSend({ t: '' }, [], [sound], []);
			}
			setSubPanelActive(SubPanelName.NONE);
		},
		[onSoundSelect, onClose, isReplyAction, handleSend, dispatch, currentId, dataReferences, blankReferenceObj, setSubPanelActive]
	);

	const scrollToClanSidebar = useCallback(
		(event: React.MouseEvent, clanName: string) => {
			event.stopPropagation();

			if (clanName === selectedType) return;
			setSelectedType(clanName);
			const categoryDiv = categoryRefs.current[clanName];
			if (!categoryDiv) return;

			categoryDiv.scrollIntoView({
				behavior: 'smooth',
				block: 'start'
			});
		},
		[selectedType]
	);

	return (
		<div ref={modalRef} tabIndex={-1} className="outline-none flex h-full w-full bg-theme-setting-primary text-theme-primary overflow-hidden">
			<div className="w-12 shrink-0 h-full overflow-y-auto overflow-x-hidden hide-scrollbar border-r border-color-primary bg-theme-setting-nav py-2 px-1.5 flex flex-col items-center gap-1.5">
				{categoryLogo.map((cat) => {
					const isActive = selectedType === cat.type;
					return (
						<button
							type="button"
							title={cat.type}
							key={cat.id}
							onClick={(e) => scrollToClanSidebar(e, cat.type)}
							className={`w-9 h-9 shrink-0 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
								isActive
									? 'bg-[color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_16%,transparent)] text-[var(--mz-accent-ink,var(--mz-accent))] border border-[color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_40%,transparent)]'
									: 'text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] bg-item-hover border border-transparent'
							}`}
						>
							{cat.url !== '' ? (
								<img
									src={createImgproxyUrl(cat.url, { width: 100, height: 100, resizeType: 'fill-down' })}
									alt={cat.type}
									className="w-7 h-7 object-cover rounded-full border border-theme-primary"
								/>
							) : (
								<div className="w-7 h-7 rounded-full bg-theme-setting-primary border border-theme-primary flex items-center justify-center text-xs font-semibold text-theme-primary-active">
									{cat?.type?.charAt(0).toUpperCase()}
								</div>
							)}
						</button>
					);
				})}
			</div>

			<div className="flex flex-col flex-1 min-w-0 h-full bg-theme-setting-primary overflow-hidden relative" ref={containerRef}>
				<div className="flex-1 overflow-y-auto hide-scrollbar pb-2.5 px-2.5">
					{valueInputToCheckHandleSearch ? (
						<div className="pt-2.5">
							<SoundPanel soundList={searchedSounds} onClickSendSound={onClickSendSound} />
						</div>
					) : categoryLogo.length === 0 ? (
						<div className="h-full flex items-center justify-center">
							<SoundPanel soundList={[]} onClickSendSound={onClickSendSound} />
						</div>
					) : (
						<div className="flex flex-col gap-2">
							{categoryLogo.map((avt) => (
								<div
									ref={(el) => {
										categoryRefs.current[avt.type || ''] = el;
									}}
									key={avt.id}
									className="scroll-mt-2"
								>
									<CategorizedSounds
										valueInputToCheckHandleSearch={valueInputToCheckHandleSearch}
										soundList={userSounds}
										onClickSendSound={onClickSendSound}
										categoryName={avt.type || ''}
										key={avt.id}
									/>
								</div>
							))}
						</div>
					)}
				</div>
			</div>
		</div>
	);
}
export default SoundSquare;

interface ExtendedApiMessageAttachment extends ApiMessageAttachment, ClanSound {
	filename?: string;
	url?: string;
}

interface ICategorizedSoundProps {
	soundList: ExtendedApiMessageAttachment[];
	categoryName: string;
	onClickSendSound: (sound: ExtendedApiMessageAttachment) => void;
	valueInputToCheckHandleSearch?: string;
}

const CategorizedSounds: React.FC<ICategorizedSoundProps> = React.memo(
	({ soundList, categoryName, onClickSendSound, valueInputToCheckHandleSearch }) => {
		const soundListByCategoryName = useMemo(() => soundList.filter((sound) => sound.clan_name === categoryName), [soundList, categoryName]);
		const [isShowSoundList, setIsShowSoundList] = useState(true);
		const currentClanName = useAppSelector(selectCurrentClanName);
		const categoryLogo = useMemo(() => soundListByCategoryName[0]?.logo || '', [soundListByCategoryName]);

		const handleToggleButton = useCallback(() => {
			setIsShowSoundList((prev) => !prev);
		}, []);

		return (
			<div className="flex flex-col gap-1.5">
				<button
					type="button"
					onClick={handleToggleButton}
					className="mz-hover flex flex-row items-center gap-2 w-full h-8 px-1 text-left group/mzi sticky top-0 z-10 bg-theme-setting-primary text-theme-muted hover:text-theme-primary-active cursor-pointer transition-colors"
				>
					{categoryLogo ? (
						<img
							src={createImgproxyUrl(categoryLogo, { width: 100, height: 100, resizeType: 'fill-down' })}
							alt={categoryName}
							className="w-4 h-4 rounded-full object-cover flex-shrink-0"
						/>
					) : (
						<div className="w-4 h-4 rounded-full bg-theme-setting-nav border border-theme-primary flex items-center justify-center flex-shrink-0">
							<span className="text-[10px] font-bold text-theme-primary-active">{categoryName.charAt(0).toUpperCase()}</span>
						</div>
					)}
					<p className="uppercase font-semibold text-[11px] tracking-wider truncate overflow-hidden max-w-[300px]">
						{categoryName !== 'custom' ? categoryName : currentClanName}
					</p>
					<span className={`transition-transform duration-150 ${isShowSoundList ? 'rotate-90' : ''}`}>
						<MezonIcon icon={MzIcons16.mzChevronRight} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
					</span>
				</button>

				{isShowSoundList && (
					<div className="animate-fade-in">
						<SoundPanel soundList={soundListByCategoryName} onClickSendSound={onClickSendSound} />
					</div>
				)}
			</div>
		);
	}
);

interface ISoundPanelProps {
	soundList: ExtendedApiMessageAttachment[];
	onClickSendSound: (sound: ExtendedApiMessageAttachment) => void;
}

export const SoundPanel: React.FC<ISoundPanelProps> = React.memo(({ soundList, onClickSendSound }) => {
	const [playingPreview, setPlayingPreview] = useState<string | null>(null);
	const audioRef = useRef<HTMLAudioElement | null>(null);

	const handlePreview = useCallback(
		(e: React.MouseEvent, sound: ExtendedApiMessageAttachment) => {
			e.stopPropagation();
			if (!sound.url) return;

			if (playingPreview === sound.id && audioRef.current) {
				if (audioRef.current.paused) {
					audioRef.current.play().catch(console.error);
				} else {
					audioRef.current.pause();
					setPlayingPreview(null);
				}
				return;
			}

			if (audioRef.current) {
				audioRef.current.pause();
			}

			const audio = new Audio(sound.url);
			audio.onended = () => setPlayingPreview(null);
			audio.play().catch(console.error);
			audioRef.current = audio;
			setPlayingPreview(sound.id || null);
		},
		[playingPreview]
	);

	useEffect(() => {
		return () => {
			if (audioRef.current) audioRef.current.pause();
		};
	}, []);

	return (
		<div className="grid grid-cols-2 gap-2.5 w-full">
			{soundList.length === 0 && (
				<div className="col-span-full flex flex-col items-center justify-center py-10 px-4 border border-dashed border-theme-primary bg-theme-setting-nav/40 rounded-xl gap-2">
					<div className="h-12 w-12 rounded-2xl bg-theme-setting-nav border border-theme-primary flex items-center justify-center text-[var(--mz-icon)]">
						<MezonIcon icon={MzIcons32.mzSpeaker} />
					</div>
					<p className="text-xs text-theme-muted font-medium">No sounds available</p>
				</div>
			)}
			{soundList.map((sound) => (
				<div
					key={sound.id}
					className="group relative flex items-center gap-2.5 px-2.5 h-11 rounded-xl bg-theme-setting-nav border border-theme-primary hover:border-[var(--mz-accent,var(--button-theme-primary))] hover:bg-[color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_10%,var(--theme-setting-nav))] transition-colors"
					title={sound.filename}
				>
					<button
						type="button"
						onClick={(e) => handlePreview(e, sound)}
						className={`group/mzi flex-shrink-0 flex items-center justify-center w-7 h-7 rounded-lg transition-colors cursor-pointer ${
							playingPreview === sound.id
								? 'text-[var(--mz-online)] bg-[color-mix(in_srgb,var(--mz-online)_16%,transparent)]'
								: 'text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] bg-item-hover'
						}`}
						title="Preview sound"
					>
						{playingPreview === sound.id ? (
							<MezonIcon icon={MzIcons16.mzPause} />
						) : (
							<MezonIcon icon={MzIcons16.mzSpeaker} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
						)}
					</button>
					<span className="flex-1 text-xs font-semibold text-theme-primary-active truncate select-none text-left">{sound.filename}</span>
					<button
						type="button"
						onClick={() => onClickSendSound(sound)}
						className="flex-shrink-0 flex items-center justify-center w-7 h-7 rounded-lg text-[var(--mz-icon)] hover:text-[var(--mz-accent-ink,var(--mz-accent))] bg-item-hover transition-colors cursor-pointer"
						title="Send sound"
					>
						<MezonIcon icon={MzIcons16.mzSend} />
					</button>
				</div>
			))}
		</div>
	);
});
