import { useAuth } from '@mezon/core';
import type { CustomThemeSpecV1, DerivedThemeResult } from '@mezon/themes';
import { ThemeManager, adaptRoleColor } from '@mezon/themes';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { createImgproxyUrl } from '@mezon/utils';
import { useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { AvatarImage } from '../../AvatarImage/AvatarImage';
import { ProMarkSvg } from '../../ProfileBadges';

export interface TestThemeBlockProps {
	spec?: CustomThemeSpecV1;
	derived?: DerivedThemeResult;
}

const TestThemeBlock = ({ spec, derived }: TestThemeBlockProps) => {
	const { t } = useTranslation('common');
	const { userProfile } = useAuth();
	const surface = useSyncExternalStore(ThemeManager.subscribe, ThemeManager.getActiveSurfaceContext, ThemeManager.getActiveSurfaceContext);
	const [previewToggleOn, setPreviewToggleOn] = useState(true);
	const [previewChannel, setPreviewChannel] = useState<'general' | 'announcements' | 'design'>('general');

	const avatarUrl = userProfile?.user?.avatar_url;
	const imgproxyUrl = createImgproxyUrl(userProfile?.user?.avatar_url || '', { width: 100, height: 100, resizeType: 'fill-down' });
	const displayName = userProfile?.user?.display_name || userProfile?.user?.username || 'Mezon User';
	const chatBgHex = derived?.worstChatHex ?? surface.chatHex;
	const mentionBgHex = derived?.mentionBgHex ?? surface.mentionBgHex;
	const targetContrast = Math.max(derived?.mode === 'hc' || spec?.chrome?.contrastPolicy === 'aaa' ? 7.0 : surface.targetContrast, 4.7);

	const adaptPreviewColor = (rawHex: string): string => {
		let color = rawHex;
		for (let i = 0; i < 2; i++) {
			color = adaptRoleColor(color, chatBgHex, targetContrast);
			color = adaptRoleColor(color, mentionBgHex, targetContrast);
		}
		return color;
	};

	const adaptedAuthorColor = adaptPreviewColor('#a855f7');
	const adaptedMentionAuthor = adaptPreviewColor('#f59e0b');
	const realTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

	const radiusChip = 'var(--mz-radius-chip, 4px)';
	const radiusRow = 'var(--mz-radius-row, 8px)';
	const radiusCard = 'var(--mz-radius-card, 12px)';
	const radiusShell = 'var(--mz-radius-shell, 14px)';

	const activeRadius = spec?.chrome?.radius ?? 'default';
	const activeDensity = spec?.chrome?.density ?? 'comfortable';
	const activeRail = spec?.seed.railTone ?? 'match';

	const radiusLabel =
		activeRadius === 'sharp'
			? t('themeStudio.radiusSharp')
			: activeRadius === 'soft'
				? t('themeStudio.radiusSoft')
				: t('themeStudio.radiusDefault');
	const densityLabel =
		activeDensity === 'compact'
			? t('themeStudio.densityCompact')
			: activeDensity === 'airy'
				? t('themeStudio.densityAiry')
				: t('themeStudio.densityComfortable');
	const railLabel =
		activeRail === 'dark' ? t('themeStudio.railDark') : activeRail === 'accent' ? t('themeStudio.railAccent') : t('themeStudio.railMatch');

	return (
		<div className="flex flex-col gap-2.5 shrink-0" data-testid="mz-live-theme-preview">
			<div
				className="border overflow-hidden flex flex-col"
				style={{
					borderRadius: radiusShell,
					borderColor: 'var(--mz-line, var(--border-primary))',
					boxShadow: 'var(--mz-shadow-card, none)'
				}}
			>
				<div
					className="px-3 py-1.5 border-b flex items-center justify-between gap-2 flex-wrap text-[11px]"
					style={{
						background: 'var(--mz-raised, var(--bg-modal-theme))',
						borderColor: 'var(--mz-line, var(--border-primary))',
						color: 'var(--mz-muted, var(--text-muted))'
					}}
				>
					<div className="flex items-center gap-2 min-w-0">
						<span className="font-bold text-[var(--mz-t1,var(--text-theme-message))] truncate">{spec?.name || t('appearance')}</span>
						<span
							className="px-1.5 py-0.5 font-mono font-semibold border"
							style={{
								borderRadius: radiusChip,
								borderColor: 'var(--mz-line, var(--border-primary))',
								background: 'var(--mz-hover, var(--bg-hover))',
								color: 'var(--mz-t2, var(--text-theme-primary))'
							}}
						>
							{radiusLabel}
						</span>
						<span
							className="px-1.5 py-0.5 font-mono font-semibold border"
							style={{
								borderRadius: radiusChip,
								borderColor: 'var(--mz-line, var(--border-primary))',
								background: 'var(--mz-hover, var(--bg-hover))',
								color: 'var(--mz-t2, var(--text-theme-primary))'
							}}
						>
							{densityLabel}
						</span>
						<span
							className="hidden sm:inline-block px-1.5 py-0.5 font-mono font-semibold border"
							style={{
								borderRadius: radiusChip,
								borderColor: 'var(--mz-line, var(--border-primary))',
								background: 'var(--mz-hover, var(--bg-hover))',
								color: 'var(--mz-t2, var(--text-theme-primary))'
							}}
						>
							{railLabel}
						</span>
					</div>
					{derived && (
						<span
							className="px-1.5 py-0.5 font-mono font-bold border shrink-0"
							style={{
								borderRadius: radiusChip,
								background:
									derived.report.failCount === 0
										? 'color-mix(in srgb, var(--mz-online, #58cd78) 16%, transparent)'
										: 'color-mix(in srgb, var(--mz-danger, #fa6863) 16%, transparent)',
								borderColor: derived.report.failCount === 0 ? 'var(--mz-online, #58cd78)' : 'var(--mz-danger, #fa6863)',
								color: 'var(--mz-t1, var(--text-theme-message))'
							}}
						>
							WCAG {derived.report.passCount}/{derived.report.total} {derived.report.status}
						</span>
					)}
				</div>

				<div className="flex min-h-[258px]">
					<div
						className="w-12 shrink-0 py-2.5 flex flex-col items-center gap-2 border-r"
						style={{
							background: 'var(--mz-rail-bg, var(--bg-primary))',
							borderColor: 'var(--mz-line, var(--border-primary))',
							color: 'var(--mz-rail-ink, var(--text-theme-primary))'
						}}
					>
						<div className="relative flex items-center justify-center w-full">
							<span
								className="absolute left-0 w-[3px] h-5 rounded-r-full"
								style={{ background: 'var(--mz-accent, var(--button-theme-primary))' }}
							/>
							<div
								className="w-8 h-8 flex items-center justify-center font-bold text-xs"
								style={{
									borderRadius: radiusCard,
									background: 'var(--mz-accent, var(--button-theme-primary))',
									color: 'var(--mz-on-accent, #ffffff)'
								}}
							>
								MZ
							</div>
						</div>

						<div className="relative flex items-center justify-center w-full">
							<span
								className="absolute left-0 w-1.5 h-1.5 rounded-full"
								style={{ background: 'var(--mz-orbit-on-rail, var(--mz-orbit, #f355ff))' }}
							/>
							<div
								className="w-8 h-8 flex items-center justify-center font-bold text-[11px]"
								style={{
									borderRadius: radiusCard,
									background: 'var(--mz-rail-btn, var(--theme-base-color))',
									color: 'var(--mz-rail-ink, var(--text-theme-primary))'
								}}
							>
								UI
							</div>
						</div>

						<div
							className="w-8 h-8 flex items-center justify-center"
							style={{
								borderRadius: radiusCard,
								background: 'var(--mz-rail-btn, var(--theme-base-color))',
								color: 'var(--mz-rail-ink, var(--text-theme-primary))'
							}}
						>
							<MezonIcon icon={MzIcons16.mzPlus} />
						</div>
					</div>

					<div
						className="hidden sm:flex w-[176px] shrink-0 flex-col justify-between border-r"
						style={{
							background: 'var(--mz-side-bg, var(--bg-theme-direct-message))',
							borderColor: 'var(--mz-line, var(--border-primary))'
						}}
					>
						<div className="flex flex-col">
							<div
								className="h-9 px-3 border-b flex items-center justify-between text-xs font-semibold"
								style={{
									borderColor: 'var(--mz-line, var(--border-primary))',
									color: 'var(--mz-t1, var(--text-theme-message))'
								}}
							>
								<span className="truncate">Mezon Studio</span>
								<MezonIcon icon={MzIcons16.mzChevronDown} className="text-[var(--mz-icon)] shrink-0" />
							</div>

							<div className="p-2 flex flex-col gap-0.5">
								<div
									className="px-1.5 pb-1 text-[10px] font-bold uppercase tracking-wider"
									style={{ color: 'var(--mz-muted, var(--text-muted))' }}
								>
									Channels
								</div>

								{(
									[
										{ id: 'general', label: 'general', unread: false },
										{ id: 'announcements', label: 'announcements', unread: true },
										{ id: 'design', label: 'design-system', unread: false }
									] as const
								).map((ch) => {
									const isActive = previewChannel === ch.id;
									return (
										<button
											key={ch.id}
											type="button"
											onClick={() => setPreviewChannel(ch.id)}
											className="relative flex items-center gap-1.5 px-2 text-xs text-left cursor-pointer transition-colors"
											style={{
												minHeight: 'var(--mz-row-h, 30px)',
												borderRadius: radiusRow,
												background: isActive ? 'var(--mz-active, var(--bg-active-button))' : 'transparent',
												color:
													isActive || ch.unread
														? 'var(--mz-t1, var(--text-theme-message))'
														: 'var(--mz-t2, var(--text-theme-primary))',
												fontWeight: isActive || ch.unread ? 600 : 500
											}}
										>
											{isActive && (
												<span
													className="absolute left-0 top-1 bottom-1 w-[3px] rounded-r-full"
													style={{ background: 'var(--mz-accent, var(--button-theme-primary))' }}
												/>
											)}
											{ch.unread && !isActive && (
												<span
													className="w-1.5 h-1.5 rounded-full shrink-0"
													style={{ background: 'var(--mz-orbit, #f355ff)' }}
												/>
											)}
											<MezonIcon
												icon={MzIcons16.mzChannel}
												className={
													isActive || ch.unread
														? 'shrink-0 text-[var(--mz-icon-selected)]'
														: 'shrink-0 text-[var(--mz-icon)]'
												}
											/>
											<span className="truncate">{ch.label}</span>
										</button>
									);
								})}

								<div
									className="flex items-center justify-between gap-1.5 px-2 text-xs"
									style={{
										minHeight: 'var(--mz-row-h, 30px)',
										borderRadius: radiusRow,
										color: 'var(--mz-t2, var(--text-theme-primary))'
									}}
								>
									<span className="flex items-center gap-1.5 min-w-0">
										<MezonIcon icon={MzIcons16.mzSpeaker} className="text-[var(--mz-icon)] shrink-0" />
										<span className="truncate">Voice Lounge</span>
									</span>
									<span className="w-2 h-2 rounded-full shrink-0" style={{ background: 'var(--mz-online, #58cd78)' }} />
								</div>
							</div>
						</div>

						<div className="p-2">
							<div
								className="px-2 py-1.5 border flex items-center justify-between gap-1.5"
								style={{
									borderRadius: radiusCard,
									background: 'var(--mz-raised, var(--bg-modal-theme))',
									borderColor: 'var(--mz-line, var(--border-primary))'
								}}
							>
								<div className="flex items-center gap-1.5 min-w-0">
									<div className="relative shrink-0">
										<AvatarImage
											className="w-6 h-6 rounded-full object-cover"
											src={avatarUrl}
											srcImgProxy={imgproxyUrl}
											alt=""
											username={userProfile?.user?.username}
										/>
										<span
											className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2"
											style={{
												background: 'var(--mz-online, #58cd78)',
												borderColor: 'var(--mz-raised, var(--bg-modal-theme))'
											}}
										/>
									</div>
									<span className="text-[11px] font-semibold truncate text-[var(--mz-t1,var(--text-theme-message))]">
										{displayName}
									</span>
								</div>
								<MezonIcon icon={MzIcons16.mzSettings} className="text-[var(--mz-icon)] shrink-0" />
							</div>
						</div>
					</div>

					<div
						className="flex-1 min-w-0 flex flex-col justify-between"
						style={{
							background: 'var(--mz-chat-bg, var(--bg-secondary))'
						}}
					>
						<div
							className="h-9 px-3 border-b flex items-center justify-between gap-2"
							style={{
								borderColor: 'var(--mz-line, var(--border-primary))'
							}}
						>
							<div className="flex items-center gap-1.5 min-w-0 text-xs font-semibold text-[var(--mz-t1,var(--text-theme-message))]">
								<MezonIcon icon={MzIcons16.mzChannel} className="text-[var(--mz-icon)] shrink-0" />
								<span className="truncate">{previewChannel}</span>
							</div>
							<div
								className="hidden md:flex items-center gap-1.5 px-2 py-1 border text-[11px]"
								style={{
									borderRadius: radiusRow,
									background: 'var(--mz-hover, var(--bg-hover))',
									borderColor: 'var(--mz-line, var(--border-primary))',
									color: 'var(--mz-muted, var(--text-muted))'
								}}
							>
								<MezonIcon icon={MzIcons16.mzSearch} className="text-[var(--mz-icon)]" />
								<span>Search...</span>
							</div>
						</div>

						<div
							className="px-3.5 py-2.5 flex flex-col"
							style={{ gap: 'var(--mz-msg-gap, 10px)', fontSize: 'var(--mz-font-size, 14px)' }}
						>
							<div className="flex items-start gap-2.5" style={{ paddingBlock: 'var(--mz-msg-pad-y, 4px)' }}>
								<AvatarImage
									className="aspect-square w-8 h-8 rounded-full object-cover shrink-0"
									src={avatarUrl}
									srcImgProxy={imgproxyUrl}
									alt=""
									username={userProfile?.user?.username}
								/>
								<div className="min-w-0 flex-1">
									<div className="flex items-center gap-1.5 flex-wrap">
										<span className="font-bold text-[13px]" style={{ color: adaptedAuthorColor }}>
											{displayName}
										</span>
										<ProMarkSvg compact />
										<span className="text-[11px] text-[var(--mz-muted,var(--text-muted))]">
											{t('todayAt')} {realTime}
										</span>
									</div>
									<p className="text-[var(--mz-t1,var(--text-theme-message))] leading-snug mt-0.5">
										{t('sampleMessage')}{' '}
										<span className="font-medium underline" style={{ color: 'var(--mz-link, var(--mention-color))' }}>
											mezon.ai/themes
										</span>{' '}
										<code
											className="px-1.5 py-0.5 text-[11.5px] font-mono border"
											style={{
												borderRadius: radiusChip,
												background: 'var(--mz-raised, var(--bg-markdown-code))',
												borderColor: 'var(--mz-line, var(--border-primary))',
												color: 'var(--mz-t1, var(--text-theme-message))'
											}}
										>
											OKLCH
										</code>
									</p>
									<div className="flex items-center gap-1.5 mt-1.5">
										<span
											className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-semibold border"
											style={{
												borderRadius: radiusChip,
												background: 'var(--mz-active, var(--bg-highlight-react-theme))',
												borderColor: 'var(--mz-accent, var(--border-highlight-react-theme))',
												color: 'var(--mz-t1, var(--text-theme-message))'
											}}
										>
											<span>🔥</span>
											<span>12</span>
										</span>
										<span
											className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-medium border"
											style={{
												borderRadius: radiusChip,
												background: 'var(--mz-hover, var(--bg-hover))',
												borderColor: 'var(--mz-line, var(--border-primary))',
												color: 'var(--mz-t2, var(--text-theme-primary))'
											}}
										>
											<span>✨</span>
											<span>4</span>
										</span>
									</div>
								</div>
							</div>

							<div className="flex items-center gap-2">
								<div className="flex-1 h-[1.5px]" style={{ background: 'var(--mz-orbit, #f355ff)', opacity: 0.85 }} />
								<span
									className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
									style={{
										background: 'var(--mz-orbit-pill-bg, var(--mz-orbit, #f355ff))',
										color: 'var(--mz-on-orbit, #ffffff)'
									}}
								>
									{t('themeStudio.previewNewDivider')}
								</span>
								<div className="flex-1 h-[1.5px]" style={{ background: 'var(--mz-orbit, #f355ff)', opacity: 0.85 }} />
							</div>

							<div
								className="flex items-start gap-2.5 px-2.5"
								style={{
									paddingBlock: 'var(--mz-msg-pad-y, 6px)',
									borderRadius: radiusRow,
									background: 'var(--mz-mention-bg, var(--mention-primary))',
									borderLeft: '3px solid var(--mz-orbit, var(--border-left-highlight))'
								}}
							>
								<div
									className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs text-white shrink-0"
									style={{ background: '#7c2d12' }}
								>
									MZ
								</div>
								<div className="min-w-0 flex-1">
									<div className="flex items-center gap-1.5 flex-wrap">
										<span className="font-bold text-[13px]" style={{ color: adaptedMentionAuthor }}>
											Mezon Studio
										</span>
										<span className="text-[11px] text-[var(--mz-muted,var(--text-muted))]">
											{t('todayAt')} {realTime}
										</span>
									</div>
									<p className="text-[var(--mz-t1,var(--text-theme-message))] leading-snug mt-0.5">
										{t('themeStudio.previewMentionText')
											.split(/(@everyone)/g)
											.map((part, idx) =>
												part === '@everyone' ? (
													<span
														key={idx}
														className="px-1 py-0.5 font-semibold"
														style={{
															borderRadius: radiusChip,
															background: 'var(--mz-everyone-bg, var(--bg-mention-evryone))',
															color: 'var(--mz-t1, var(--text-theme-message))'
														}}
													>
														@everyone
													</span>
												) : (
													<span key={idx}>{part}</span>
												)
											)}{' '}
										<span
											className="px-1 py-0.5 font-semibold"
											style={{
												borderRadius: radiusChip,
												background: 'var(--mz-mention-bg, var(--mention-primary))',
												color: 'var(--mz-link, var(--mention-color))'
											}}
										>
											@{displayName.split(' ')[0]}
										</span>
									</p>
								</div>
							</div>
						</div>

						<div className="px-3.5 pb-3 pt-1">
							<div
								className="px-2.5 py-1.5 border flex items-center justify-between gap-2"
								style={{
									borderRadius: radiusCard,
									background: 'var(--mz-raised, var(--bg-theme-input-primary))',
									borderColor: 'var(--mz-line, var(--border-primary))'
								}}
							>
								<div className="flex items-center gap-2 min-w-0">
									<MezonIcon icon={MzIcons20.mzPlusCircle} className="text-[var(--mz-icon)] shrink-0" />
									<span className="text-xs truncate text-[var(--mz-muted,var(--text-muted))]">Message #{previewChannel}</span>
								</div>
								<span
									className="w-7 h-7 flex items-center justify-center shrink-0"
									style={{
										borderRadius: radiusRow,
										background: 'var(--mz-accent, var(--button-theme-primary))',
										color: 'var(--mz-on-accent, #ffffff)'
									}}
								>
									<MezonIcon icon={MzIcons16.mzSend} />
								</span>
							</div>
						</div>
					</div>
				</div>
			</div>

			<div
				className="border px-3 py-2.5 flex items-center justify-between gap-2.5 flex-wrap"
				style={{
					borderRadius: radiusCard,
					background: 'var(--mz-raised-bg, var(--bg-modal-theme))',
					borderColor: 'var(--mz-line, var(--border-primary))'
				}}
				data-testid="mz-preview-components-strip"
			>
				<div className="flex items-center gap-1.5 flex-wrap">
					<span
						className="px-2.5 py-1 text-xs font-bold"
						style={{
							borderRadius: radiusRow,
							background: 'var(--mz-accent, var(--button-theme-primary))',
							color: 'var(--mz-on-accent, #ffffff)'
						}}
					>
						Primary
					</span>
					<span
						className="px-2.5 py-1 text-xs font-semibold border"
						style={{
							borderRadius: radiusRow,
							background: 'var(--mz-hover, var(--bg-hover))',
							borderColor: 'var(--mz-line, var(--border-primary))',
							color: 'var(--mz-t1, var(--text-theme-message))'
						}}
					>
						Secondary
					</span>
					<span
						className="px-2.5 py-1 text-xs font-bold"
						style={{
							borderRadius: radiusRow,
							background: 'var(--mz-danger-solid, #da373c)',
							color: 'var(--mz-on-danger-solid, #ffffff)'
						}}
					>
						Danger
					</span>
					<span className="px-2 py-1 text-xs font-semibold" style={{ color: 'var(--mz-accent-ink, var(--mz-accent))' }}>
						Accent Ink
					</span>
				</div>

				<div className="flex items-center gap-2.5 flex-wrap">
					<button
						type="button"
						role="switch"
						aria-checked={previewToggleOn}
						aria-label="Preview switch"
						onClick={() => setPreviewToggleOn((prev) => !prev)}
						className="relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer"
						style={{
							background: previewToggleOn
								? 'var(--mz-accent, var(--button-theme-primary))'
								: 'var(--mz-hover-strong, var(--bg-item-hover))'
						}}
					>
						<span
							className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
								previewToggleOn ? 'translate-x-[18px]' : 'translate-x-[3px]'
							}`}
						/>
					</button>

					<span
						className="px-1.5 py-0.5 text-[10px] font-bold rounded-full"
						style={{
							background: 'var(--mz-danger-solid, #da373c)',
							color: 'var(--mz-on-danger-solid, #ffffff)'
						}}
					>
						9+
					</span>

					<span
						className="px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-full"
						style={{
							background: 'var(--mz-orbit-pill-bg, var(--mz-orbit, #f355ff))',
							color: 'var(--mz-on-orbit, #ffffff)'
						}}
					>
						LIVE
					</span>

					<div className="flex items-center gap-1.5" title="Online / Idle / Do Not Disturb">
						<span className="w-2.5 h-2.5 rounded-full" style={{ background: 'var(--mz-online, #58cd78)' }} />
						<span className="w-2.5 h-2.5 rounded-full" style={{ background: 'var(--mz-idle, #f1bf4e)' }} />
						<span className="w-2.5 h-2.5 rounded-full" style={{ background: 'var(--mz-dnd, #fa6863)' }} />
					</div>
				</div>
			</div>
		</div>
	);
};

export default TestThemeBlock;
