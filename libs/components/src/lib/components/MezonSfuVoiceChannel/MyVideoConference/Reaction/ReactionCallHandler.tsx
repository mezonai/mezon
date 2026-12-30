import {
	getStore,
	getStoreAsync,
	selectCurrentClanId,
	selectMemberByIdAndClanId,
	selectMemberClanByUserId,
	selectVoiceCallEffects,
	selectVoiceInfo,
	usersClanActions
} from '@mezon/store';
import { useMezon } from '@mezon/transport';
import { MezonIcon, MzIcons20, MzIcons24 } from '@mezon/ui';
import { createImgproxyUrl, getSrcEmoji, isMezonMediaUrl, isRealClanId, sinkIdForHtmlMediaElement } from '@mezon/utils';
import type { VoiceReactionSend } from 'mezon-js';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { isStreamCommentToken, subscribeVoiceReaction } from '../../../LiveComments';
import { ProNameBadge, UserAvatarFrame } from '../../../ProfileBadges';
import { soundReactionsService } from './soundReactionsService';
import type { DisplayedEmoji, DisplayedHand } from './types';

const MAX_EMOJIS_DISPLAYED = 20;
const EMOJI_RATE_LIMIT_MS = 150;
const STALE_EMOJI_MS = 500;

type AudioWithSink = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

interface ReactionCallHandlerProps {
	sinkId?: string;
	channelId?: string;
	clanId?: string;
	emojiOnly?: boolean;
}

const applyOutputSink = async (audio: HTMLAudioElement, sinkId?: string) => {
	if (sinkId === undefined) return;
	const el = audio as AudioWithSink;
	if (typeof el.setSinkId !== 'function') return;
	const targetSinkId = sinkIdForHtmlMediaElement(sinkId);
	try {
		await el.setSinkId(targetSinkId);
	} catch (err) {
		console.warn('[ReactionCallHandler] failed to setSinkId', err);
		if (targetSinkId !== '') {
			try {
				await el.setSinkId('');
			} catch (fallbackErr) {
				console.warn('[ReactionCallHandler] fallback to default speaker failed', fallbackErr);
			}
		}
	}
};

export const ReactionCallHandler = memo((props: ReactionCallHandlerProps = {}) => {
	const { sinkId, channelId: channelIdProp, clanId: clanIdProp, emojiOnly = false } = props;
	const [displayedEmojis, setDisplayedEmojis] = useState<DisplayedEmoji[]>([]);
	const [raisingList, setRaisingList] = useState<DisplayedHand[]>([]);
	const timeoutsRef = useRef<Map<string, number>>(new Map());

	const { clientRef } = useMezon();
	const audioRefs = useRef<Map<string, HTMLAudioElement>>(new Map());
	const emojiQueueRef = useRef<DisplayedEmoji[]>([]);
	const lastEmojiTimestampRef = useRef<number>(0);
	const voiceInfo = useSelector(selectVoiceInfo);
	const currentClanId = useSelector(selectCurrentClanId);
	const clanId = clanIdProp || (channelIdProp ? currentClanId : voiceInfo?.clanId || currentClanId) || '';
	const clanIdRef = useRef(clanId);
	clanIdRef.current = clanId;
	const activeRaisedIdsRef = useRef<Set<string>>(new Set());
	const channelId = channelIdProp ?? voiceInfo?.channelId;
	const rafRef = useRef<number>();
	const audioRef = useRef<HTMLAudioElement>(null);
	const callEffects = useSelector(selectVoiceCallEffects);
	const showRaisedHands = emojiOnly || callEffects.showRaisedHands;
	const raiseHandSound = emojiOnly || callEffects.raiseHandSound;
	const showEmojiReactions = emojiOnly || callEffects.showEmojiReactions;
	const reactionSound = emojiOnly || callEffects.reactionSound;
	const raiseHandSoundRef = useRef(raiseHandSound);
	const showEmojiReactionsRef = useRef(showEmojiReactions);
	const reactionSoundRef = useRef(reactionSound);

	useEffect(() => {
		raiseHandSoundRef.current = raiseHandSound;
		if (raiseHandSound || !audioRef.current) return;
		audioRef.current.pause();
		audioRef.current.currentTime = 0;
	}, [raiseHandSound]);

	useEffect(() => {
		showEmojiReactionsRef.current = showEmojiReactions;
		if (showEmojiReactions) return;
		emojiQueueRef.current = [];
		setDisplayedEmojis([]);
	}, [showEmojiReactions]);

	useEffect(() => {
		reactionSoundRef.current = reactionSound;
		if (reactionSound) return;
		audioRefs.current.forEach((audio) => {
			audio.pause();
			audio.currentTime = 0;
		});
		soundReactionsService.clearAllSound();
	}, [reactionSound]);

	useEffect(() => {
		if (sinkId === undefined) return;
		const elements: HTMLAudioElement[] = [];
		if (audioRef.current) elements.push(audioRef.current);
		audioRefs.current.forEach((audio) => elements.push(audio));
		elements.forEach((audio) => {
			void applyOutputSink(audio, sinkId);
		});
	}, [sinkId]);

	const generatePosition = useCallback(() => {
		const horizontalOffset = (Math.random() - 0.5) * 40;
		const baseLeft = 50;

		const animationVariant = Math.floor(Math.random() * 6) + 1;
		const animationName = `reactionFloatCurve${animationVariant}`;

		const duration = 2.5 + Math.random() * 3.5;

		return {
			left: `${baseLeft + horizontalOffset}%`,
			bottom: '15%',
			duration: `${duration.toFixed(1)}s`,
			animationName
		};
	}, []);

	const playSound = useCallback(
		(soundUrl: string, soundId: string, senderId: string) => {
			try {
				let audio = audioRefs.current.get(soundId);
				const isNewAudio = !audio;
				if (audio) {
					audio.pause();
					audio.currentTime = 0;
				} else {
					audio = new Audio(soundUrl);
					audio.volume = 0.3;
					audioRefs.current.set(soundId, audio);
					audio.onended = () => {
						soundReactionsService.removeActiveSoundParticipant(senderId);
					};
				}

				const triggerPlay = () => {
					audio.play().catch((error) => {
						console.error('Failed to play sound reaction:', error);
					});
				};

				if (isNewAudio) {
					void applyOutputSink(audio, sinkId).finally(triggerPlay);
				} else {
					triggerPlay();
				}
			} catch (error) {
				console.error('Error playing sound reaction:', error);
			}
		},
		[sinkId]
	);

	useEffect(() => {
		const handleAnimationFrame = () => {
			if (emojiQueueRef.current.length) {
				const now = Date.now();
				const freshEmojis = emojiQueueRef.current.filter((item) => now - item.timestamp < STALE_EMOJI_MS);
				emojiQueueRef.current = [];
				if (freshEmojis.length) {
					setDisplayedEmojis((prev) => [...prev, ...freshEmojis].slice(-MAX_EMOJIS_DISPLAYED));
				}
			}
			rafRef.current = requestAnimationFrame(handleAnimationFrame);
		};

		rafRef.current = requestAnimationFrame(handleAnimationFrame);

		return () => {
			if (rafRef.current) {
				cancelAnimationFrame(rafRef.current);
			}
		};
	}, []);

	useEffect(() => {
		if (!clientRef.current || !channelId) return;

		const currentSocket = clientRef.current;
		const audioMap = audioRefs.current;
		const timeouts = timeoutsRef.current;
		const activeRaised = activeRaisedIdsRef.current;
		let active = true;

		const unsubscribe = subscribeVoiceReaction(currentSocket, (message: VoiceReactionSend) => {
			if (channelId === message.channel_id) {
				try {
					const emojis = message.emojis || [];
					const firstEmojiId = emojis[0];
					const senderId = message.sender_id;

					if (firstEmojiId) {
						if (
							emojiOnly &&
							(firstEmojiId.startsWith('sound:') ||
								firstEmojiId.startsWith('raising-') ||
								firstEmojiId.startsWith('rec-') ||
								isStreamCommentToken(firstEmojiId))
						) {
							return;
						}
						if (firstEmojiId.startsWith('sound:')) {
							if (!reactionSoundRef.current) return;
							const soundUrl = firstEmojiId.replace('sound:', '');
							if (!isMezonMediaUrl(soundUrl)) return;

							playSound(soundUrl, soundUrl, senderId);
							if (senderId) {
								soundReactionsService.handleSoundReaction(senderId, soundUrl);
							}
							return;
						}
						if (firstEmojiId.startsWith('raising-up:')) {
							const state = getStore().getState();
							const targetClanId = clanIdRef.current || selectCurrentClanId(state) || '';
							const localMember = targetClanId
								? selectMemberByIdAndClanId(state, targetClanId, senderId)
								: selectMemberClanByUserId(state, senderId);
							activeRaisedIdsRef.current.add(senderId);

							const applyRaising = (members: ReturnType<typeof selectMemberClanByUserId> | null | undefined) => {
								if (!active || !activeRaised.has(senderId)) return;
								const prevTimeout = timeouts.get(senderId);
								if (prevTimeout) clearTimeout(prevTimeout);
								setRaisingList((prev) => [
									...prev.filter((i) => i.id !== senderId),
									{
										id: senderId,
										avatar: members?.clan_avatar || members?.user?.avatar_url || '',
										name: members?.clan_nick || members?.user?.display_name || members?.user?.username || ''
									}
								]);

								const timeoutId = window.setTimeout(() => {
									activeRaised.delete(senderId);
									setRaisingList((list) => list.filter((i) => i.id !== senderId));
									timeouts.delete(senderId);
								}, 10000);

								timeouts.set(senderId, timeoutId);
								if (audioRef.current && raiseHandSoundRef.current) {
									audioRef.current.play().catch((error) => {
										console.error(error);
									});
								}
							};

							if (localMember || !isRealClanId(targetClanId)) {
								applyRaising(localMember);
								return;
							}

							(async () => {
								const store = await getStoreAsync();
								try {
									await store.dispatch(usersClanActions.fetchClanUserById({ clanId: targetClanId, userId: senderId }));
								} catch {
									// render fallback
								}
								if (!active) return;
								const nextState = store.getState();
								applyRaising(selectMemberByIdAndClanId(nextState, targetClanId, senderId));
							})();

							return;
						}
						if (firstEmojiId.startsWith('raising-down:')) {
							activeRaisedIdsRef.current.delete(senderId);
							const timeoutId = timeoutsRef.current.get(senderId);

							if (timeoutId) {
								clearTimeout(timeoutId);
								timeoutsRef.current.delete(senderId);
							}

							setRaisingList((list) => list.filter((i) => i.id !== senderId));

							return;
						}
						if (isStreamCommentToken(firstEmojiId)) {
							return;
						}
						if (!showEmojiReactionsRef.current) {
							return;
						}
						const now = Date.now();
						if (now - lastEmojiTimestampRef.current < EMOJI_RATE_LIMIT_MS) {
							return;
						}
						lastEmojiTimestampRef.current = now;

						(async () => {
							const position = generatePosition();
							const store = await getStoreAsync();
							let state = store.getState();
							const targetClanId = clanIdRef.current || selectCurrentClanId(state) || '';
							let members = targetClanId
								? selectMemberByIdAndClanId(state, targetClanId, senderId)
								: selectMemberClanByUserId(state, senderId);
							if (!members && isRealClanId(targetClanId)) {
								try {
									await store.dispatch(usersClanActions.fetchClanUserById({ clanId: targetClanId, userId: senderId }));
									state = store.getState();
									members = selectMemberByIdAndClanId(state, targetClanId, senderId);
								} catch {
									// render emoji without sender label
								}
							}
							if (!active || !showEmojiReactionsRef.current) return;
							const newEmoji: DisplayedEmoji = {
								id: `${now}-${firstEmojiId}-${Math.random()}`,
								emoji: '',
								emojiId: firstEmojiId,
								timestamp: Date.now(),
								displayName: members?.clan_nick || members?.user?.display_name || members?.user?.username || '',
								position
							};

							emojiQueueRef.current.push(newEmoji);

							const durationMs = parseFloat(position.duration) * 1000 + 500;
							setTimeout(() => {
								setDisplayedEmojis((prev) => prev.filter((item) => item.id !== newEmoji.id));
							}, durationMs);
						})();
					}
				} catch (error) {
					console.error(error);
				}
			}
		});

		return () => {
			active = false;
			unsubscribe();
			timeouts.forEach((timeoutId) => clearTimeout(timeoutId));
			timeouts.clear();
			activeRaised.clear();
			if (!emojiOnly) {
				audioMap.forEach((audio) => {
					audio.pause();
				});
				soundReactionsService.clearAllSound();
				audioMap.clear();
			}
		};
	}, [clientRef, channelId, emojiOnly, generatePosition, playSound]);

	const visibleRaisingList = showRaisedHands ? raisingList : [];
	const shouldRender = displayedEmojis.length !== 0 || visibleRaisingList.length !== 0;
	return (
		<>
			{!emojiOnly && <audio ref={audioRef} src="/assets/audio/raising-hand.mp3" preload="auto" className="hidden" />}
			{shouldRender && (
				<>
					<div className="absolute z-30 flex items-center justify-center inset-0 pointer-events-none ">
						{displayedEmojis &&
							displayedEmojis.map((item) => (
								<div
									key={item.id}
									className="text-5xl flex flex-col gap-2 items-center absolute h-[60px] origin-center will-change-[transform,opacity] backface-hidden contain-[layout_style_paint]"
									style={{
										bottom: item.position?.bottom || '15%',
										left: item.position?.left || '50%',
										animation: `${item.position?.animationName || 'reactionFloatCurve1'} ${item.position?.duration || '3.5s'} linear forwards`,
										animationDelay: item.position?.delay || '0ms'
									}}
								>
									<img
										src={getSrcEmoji(item.emojiId)}
										alt={''}
										className="w-10 h-10 object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.25)] will-change-transform backface-hidden"
									/>
									{item.displayName && (
										<div className="w-full rounded-full h-3 text-theme-primary-active bg-theme-setting-nav text-[10px] flex items-center justify-center px-2 py-1">
											{item.displayName}
										</div>
									)}
								</div>
							))}
					</div>
					{!!visibleRaisingList.length && (
						<div className="absolute z-30 inset-x-2 top-[var(--mz-raised-hands-top,70px)] flex flex-col gap-1 items-end pointer-events-none">
							{visibleRaisingList.map((item) => (
								<div
									className="min-w-40 max-w-full h-10 bg-white rounded-full flex gap-2 items-center pl-1 pr-2.5 pointer-events-auto"
									key={item.id}
								>
									<UserAvatarFrame userId={item.id}>
										{item.avatar ? (
											<img
												src={createImgproxyUrl(item.avatar, { width: 100, height: 100, resizeType: 'fill-down' })}
												className="w-8 h-8 shrink-0 rounded-full"
												alt={item.name}
											/>
										) : (
											<div className="size-8 shrink-0 rounded-full bg-bgDisable flex items-center justify-center">
												<MezonIcon icon={MzIcons20.mzUser} className="text-[var(--mz-icon)]" />
											</div>
										)}
									</UserAvatarFrame>
									<div className="flex flex-auto min-w-0 items-center">
										<div className="text-sm text-black truncate font-semibold">{item.name}</div>
										<ProNameBadge userId={item.id} className="ml-1" onDark />
									</div>
									<MezonIcon icon={MzIcons24.mzHandRaise} className="shrink-0 text-[#efbc39] drop-shadow-lg" />
								</div>
							))}
						</div>
					)}
				</>
			)}
		</>
	);
});
