import type {
	CustomThemeSpecV1,
	CustomThemeSurfaceOverrides,
	DerivedThemeResult,
	ThemeBaseMode,
	ThemeContrastPolicy,
	ThemeDensityPreset,
	ThemeRadiusPreset,
	ThemeRailTone
} from '@mezon/themes';
import { MAX_CUSTOM_THEMES, SAMPLE_PRO_MODS, deriveCustomTheme, sanitizeThemeName } from '@mezon/themes';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import ContrastAuditPanel from './ContrastAuditPanel';
import ImportExportModal from './ImportExportModal';

const ACCENT_SWATCHES = ['#882bda', '#5c0f97', '#1f7a6b', '#f0a46a', '#c8421b', '#2563eb', '#db2777', '#0f766e', '#4f6d2f', '#9333ea'];

const OVERRIDE_FIELDS: Array<{ key: keyof CustomThemeSurfaceOverrides; i18nKey: string }> = [
	{ key: 'rail', i18nKey: 'overrideRail' },
	{ key: 'side', i18nKey: 'overrideSide' },
	{ key: 'chat', i18nKey: 'overrideChat' },
	{ key: 'raised', i18nKey: 'overrideRaised' },
	{ key: 'link', i18nKey: 'overrideLink' },
	{ key: 'author', i18nKey: 'overrideAuthor' }
];

type EditorSubTab = 'quick' | 'advanced' | 'contrast';

interface HexInputProps {
	id?: string;
	value: string;
	allowEmpty?: boolean;
	placeholder?: string;
	style?: CSSProperties;
	className?: string;
	onCommit: (nextHex: string) => void;
}

const HexInput = ({ id, value, allowEmpty = false, placeholder, style, className, onCommit }: HexInputProps) => {
	const [draft, setDraft] = useState(value);

	useEffect(() => {
		setDraft(value);
	}, [value]);

	return (
		<input
			id={id}
			type="text"
			maxLength={7}
			value={draft}
			placeholder={placeholder}
			onChange={(e) => {
				const raw = e.target.value;
				setDraft(raw);
				const trimmed = raw.trim().toLowerCase();
				if (allowEmpty && !trimmed) {
					onCommit('');
				} else if (/^#[0-9a-f]{6}$/i.test(trimmed)) {
					onCommit(trimmed);
				}
			}}
			onBlur={() => {
				const trimmed = draft.trim().toLowerCase();
				if (allowEmpty && !trimmed) {
					setDraft('');
					if (value !== '') onCommit('');
				} else if (/^#[0-9a-f]{6}$/i.test(trimmed)) {
					setDraft(trimmed);
					if (value !== trimmed) onCommit(trimmed);
				} else {
					setDraft(value);
				}
			}}
			className={className}
			style={style}
		/>
	);
};

export interface ProModStudioProps {
	isPro: boolean;
	activeThemeId: string;
	savedThemes: CustomThemeSpecV1[];
	editingSpec: CustomThemeSpecV1;
	isDirtyDraft: boolean;
	onEditSpec: (mutator: (draft: CustomThemeSpecV1) => void) => void;
	onCreateNewDraft: (template?: CustomThemeSpecV1) => void;
	onDuplicateDraft: () => void;
	onDiscardDraft: () => void;
	onSelectSavedSlot: (mod: CustomThemeSpecV1) => void;
	onSaveApply: () => void;
	onDeleteSaved: (modId: string) => void;
	onImportSpec: (spec: CustomThemeSpecV1) => void;
	onRequestProUpgrade: () => void;
	onNotify: (message: string) => void;
	showUnsavedBar?: boolean;
	unsavedAlertTick?: number;
	isUnsavedAlerting?: boolean;
}

export interface UnsavedChangesBarProps {
	isPro: boolean;
	alertTick?: number;
	isAlerting?: boolean;
	onDiscard: () => void;
	onSave: () => void;
}

export const UnsavedChangesBar = ({ isPro, alertTick = 0, isAlerting = false, onDiscard, onSave }: UnsavedChangesBarProps) => {
	const { t } = useTranslation(['common', 'clanSettings']);

	return (
		<div className="fixed bottom-[20px] left-1/2 -translate-x-1/2 z-50 w-fit min-w-[min(700px,calc(100vw-32px))] max-w-[calc(100vw-32px)]">
			<div
				key={alertTick}
				data-testid="mz-unsaved-changes-bar"
				data-alerting={isAlerting ? 'true' : 'false'}
				className={`mz-glass-elevated rounded-xl border bg-theme-setting-primary text-theme-primary-active py-2.5 pl-4 pr-2.5 text-sm font-medium transition-colors duration-200 ${
					isAlerting
						? 'mz-unsaved-shake mz-unsaved-alert'
						: 'border-theme-primary [box-shadow:var(--mz-shadow-card,0_8px_24px_rgba(0,0,0,0.28))]'
				}`}
			>
				<div className="flex flex-row items-center justify-between gap-4">
					<span className="truncate">
						{t('clanSettings:modalSaveChanges.title', { defaultValue: 'Careful — you have unsaved changes!' })}
					</span>
					<div className="flex shrink-0 flex-row items-center justify-end gap-3">
						<button
							type="button"
							data-testid="mz-discard-draft-btn"
							onClick={onDiscard}
							className="rounded px-3 py-1.5 text-theme-primary hover:underline cursor-pointer"
						>
							{t('clanSettings:modalSaveChanges.reset', { defaultValue: 'Reset' })}
						</button>
						<button
							type="button"
							data-testid="mz-floating-save-btn"
							onClick={onSave}
							className="btn-primary btn-primary-hover rounded-lg px-4 py-1.5 text-nowrap font-semibold inline-flex items-center gap-1.5 cursor-pointer"
						>
							<MezonIcon icon={isPro ? MzIcons16.mzCheck : MzIcons16.mzSparkles} />
							<span>{isPro ? t('themeStudio.saveApply') : t('themeStudio.unlockProToSave')}</span>
						</button>
					</div>
				</div>
			</div>
		</div>
	);
};

const ProModStudio = ({
	isPro,
	activeThemeId,
	savedThemes,
	editingSpec,
	isDirtyDraft,
	onEditSpec,
	onCreateNewDraft,
	onDuplicateDraft,
	onDiscardDraft,
	onSelectSavedSlot,
	onSaveApply,
	onDeleteSaved,
	onImportSpec,
	onRequestProUpgrade,
	onNotify,
	showUnsavedBar = true,
	unsavedAlertTick = 0,
	isUnsavedAlerting = false
}: ProModStudioProps) => {
	const { t } = useTranslation(['common', 'clanSettings']);
	const [subTab, setSubTab] = useState<EditorSubTab>('quick');
	const [ioModalOpen, setIoModalOpen] = useState(false);

	const derived: DerivedThemeResult = useMemo(() => deriveCustomTheme(editingSpec), [editingSpec]);
	const isSavedCustom = useMemo(() => savedThemes.some((s) => s.id === editingSpec.id), [savedThemes, editingSpec.id]);

	const handleSaveClick = () => {
		if (!isPro) {
			onRequestProUpgrade();
			return;
		}
		onSaveApply();
	};

	const inputStyle = {
		background: 'var(--mz-chat, var(--theme-setting-primary))',
		borderColor: 'var(--mz-line, var(--border-primary))',
		color: 'var(--mz-t1, var(--text-theme-message))'
	};

	return (
		<div
			className="rounded-xl border p-4 flex flex-col gap-3.5"
			style={{
				background: 'var(--mz-raised, var(--bg-modal-theme))',
				borderColor: 'var(--mz-line, var(--border-primary))'
			}}
			data-testid="pro-mod-studio-panel"
		>
			<div className="flex items-center justify-between gap-2">
				<span className="min-w-0 truncate text-xs font-bold uppercase tracking-wider text-[var(--mz-t2,var(--text-theme-primary))]">
					{t('themeStudio.savedSlots')} ({savedThemes.length}/{MAX_CUSTOM_THEMES})
				</span>
				<div className="flex shrink-0 items-center gap-2">
					<button
						type="button"
						data-testid="mz-open-io-btn"
						onClick={() => setIoModalOpen(true)}
						className="px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
						style={{
							background: 'var(--mz-hover, var(--bg-hover))',
							borderColor: 'var(--mz-line, var(--border-primary))',
							color: 'var(--mz-t1, var(--text-theme-message))'
						}}
					>
						<MezonIcon icon={MzIcons16.mzShare} />
						<span>{t('themeStudio.importExport')}</span>
					</button>
					<button
						type="button"
						data-testid="mz-new-mod-btn"
						onClick={() => onCreateNewDraft()}
						className="px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
						style={{
							background: 'var(--mz-accent, var(--button-theme-primary))',
							color: 'var(--mz-on-accent, #ffffff)'
						}}
					>
						<MezonIcon icon={MzIcons16.mzPlus} />
						<span>{t('themeStudio.newMod')}</span>
					</button>
				</div>
			</div>

			<div className="flex flex-wrap items-center gap-2">
				{savedThemes.map((mod) => {
					const modDerived = deriveCustomTheme(mod);
					const isEditing = editingSpec.id === mod.id;
					const isApplied = activeThemeId === `custom:${mod.id}`;
					return (
						<button
							key={mod.id}
							type="button"
							aria-pressed={isEditing}
							data-testid={`mz-slot-${mod.id}`}
							onClick={() => onSelectSavedSlot(mod)}
							className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors"
							style={{
								background: isEditing ? 'var(--mz-active, var(--bg-active-button))' : 'var(--mz-hover, var(--bg-hover))',
								borderColor: isEditing ? 'var(--mz-accent-ink, var(--mz-accent))' : 'var(--mz-line, var(--border-primary))',
								color: 'var(--mz-t1, var(--text-theme-message))'
							}}
						>
							<span
								className="w-3 h-3 rounded-full shrink-0 border border-[var(--mz-line,var(--border-primary))]"
								style={{ background: modDerived.tokens.accent }}
							/>
							<span>{mod.name}</span>
							{isApplied && (
								<span
									className="w-1.5 h-1.5 rounded-full shrink-0"
									style={{ background: 'var(--mz-online, #58cd78)' }}
									title={t('themeStudio.appliedBadge', { defaultValue: 'Active' })}
								/>
							)}
							{!isPro && <MezonIcon icon={MzIcons16.mzLock} className="text-[var(--mz-muted,var(--text-muted))]" />}
						</button>
					);
				})}

				{savedThemes.length === 0 && (
					<div className="flex items-center gap-2 flex-wrap">
						<span className="text-xs text-[var(--mz-muted,var(--text-muted))]">{t('themeStudio.starterHint')}</span>
						{SAMPLE_PRO_MODS.map((tpl) => {
							const tplDerived = deriveCustomTheme(tpl);
							return (
								<button
									key={tpl.id}
									type="button"
									data-testid={`mz-starter-${tpl.id}`}
									onClick={() => onCreateNewDraft(tpl)}
									className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer"
									style={{
										background: 'var(--mz-hover, var(--bg-hover))',
										borderColor: 'var(--mz-line, var(--border-primary))',
										color: 'var(--mz-t1, var(--text-theme-message))'
									}}
								>
									<span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: tplDerived.tokens.accent }} />
									<span>{tpl.name}</span>
								</button>
							);
						})}
					</div>
				)}
			</div>

			<div className="flex items-center gap-1.5 pb-2 border-b" role="tablist" style={{ borderColor: 'var(--mz-line, var(--border-primary))' }}>
				{(
					[
						{ id: 'quick', label: t('themeStudio.subTabQuick'), icon: MzIcons16.mzSliders },
						{ id: 'advanced', label: t('themeStudio.subTabAdvanced'), icon: MzIcons16.mzTools },
						{
							id: 'contrast',
							label: `${t('themeStudio.subTabWcag')} (${derived.report.passCount}/${derived.report.total})`,
							icon: MzIcons16.mzShield
						}
					] as const
				).map((tab) => {
					const active = subTab === tab.id;
					return (
						<button
							key={tab.id}
							type="button"
							role="tab"
							aria-selected={active}
							data-testid={`mz-edtab-${tab.id}`}
							onClick={() => setSubTab(tab.id)}
							className="px-2.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
							style={{
								background: active ? 'var(--mz-active, var(--bg-active-button))' : 'transparent',
								color: active ? 'var(--mz-t1, var(--text-theme-message))' : 'var(--mz-muted, var(--text-muted))'
							}}
						>
							<MezonIcon icon={tab.icon} />
							<span>{tab.label}</span>
						</button>
					);
				})}
			</div>

			{subTab === 'quick' && (
				<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
					<div className="flex flex-col gap-1">
						<label htmlFor="mz-mod-name-input" className="text-xs font-bold text-[var(--mz-t2,var(--text-theme-primary))]">
							{t('themeStudio.modName')}
						</label>
						<input
							id="mz-mod-name-input"
							type="text"
							maxLength={32}
							value={editingSpec.name}
							placeholder={t('themeStudio.modNamePlaceholder')}
							onChange={(e) => {
								const clean = Array.from(e.target.value)
									.filter((ch) => ch.charCodeAt(0) >= 32 && !'<>`"\''.includes(ch))
									.join('')
									.slice(0, 32);
								onEditSpec((draft) => {
									draft.name = clean;
								});
							}}
							onBlur={() => {
								const clean = sanitizeThemeName(editingSpec.name) || t('themeStudio.modNamePlaceholder');
								if (clean !== editingSpec.name) {
									onEditSpec((draft) => {
										draft.name = clean;
									});
								}
							}}
							className="px-2.5 py-1.5 rounded-lg border text-xs"
							style={inputStyle}
						/>
					</div>

					<div className="flex flex-col gap-1">
						<label htmlFor="mz-base-mode-select" className="text-xs font-bold text-[var(--mz-t2,var(--text-theme-primary))]">
							{t('themeStudio.baseMode')}
						</label>
						<select
							id="mz-base-mode-select"
							value={editingSpec.baseMode}
							onChange={(e) => {
								const nextMode = e.target.value as ThemeBaseMode;
								onEditSpec((draft) => {
									const prevMode = draft.baseMode;
									draft.baseMode = nextMode;
									draft.surfaceOverrides = {};
									if (nextMode === 'hc') {
										if (draft.backdrop) draft.backdrop.enabled = false;
										draft.chrome = {
											radius: draft.chrome?.radius ?? 'default',
											density: draft.chrome?.density ?? 'comfortable',
											contrastPolicy: 'aaa',
											autoFixContrast: draft.chrome?.autoFixContrast !== false
										};
									} else if (prevMode === 'hc') {
										draft.chrome = {
											radius: draft.chrome?.radius ?? 'default',
											density: draft.chrome?.density ?? 'comfortable',
											contrastPolicy: 'aa',
											autoFixContrast: draft.chrome?.autoFixContrast !== false
										};
									}
								});
							}}
							className="px-2.5 py-1.5 rounded-lg border text-xs"
							style={inputStyle}
						>
							<option value="dark">{t('themeStudio.modeDark')}</option>
							<option value="light">{t('themeStudio.modeLight')}</option>
							<option value="hc">{t('themeStudio.modeHc')}</option>
						</select>
					</div>

					<div className="flex flex-col gap-1.5">
						<label htmlFor="mz-accent-hex-input" className="text-xs font-bold text-[var(--mz-t2,var(--text-theme-primary))]">
							{t('themeStudio.accentColor')}
						</label>
						<div className="flex items-center gap-2 min-w-0">
							<input
								type="color"
								aria-label={t('themeStudio.accentColor')}
								value={editingSpec.seed.accentHex}
								onChange={(e) =>
									onEditSpec((draft) => {
										draft.seed.accentHex = e.target.value.toLowerCase();
									})
								}
								className="w-8 h-[30px] shrink-0 rounded-md border cursor-pointer bg-transparent p-0"
								style={{ borderColor: 'var(--mz-line, var(--border-primary))' }}
							/>
							<HexInput
								id="mz-accent-hex-input"
								value={editingSpec.seed.accentHex}
								onCommit={(v) => {
									onEditSpec((draft) => {
										draft.seed.accentHex = v;
									});
								}}
								className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border font-mono text-xs"
								style={inputStyle}
							/>
						</div>
						<div className="grid grid-cols-5 gap-1.5 w-fit">
							{ACCENT_SWATCHES.map((hex) => {
								const isSelected = editingSpec.seed.accentHex.toLowerCase() === hex;
								return (
									<button
										key={hex}
										type="button"
										title={hex}
										aria-label={`${t('themeStudio.accentColor')} ${hex}`}
										aria-pressed={isSelected}
										onClick={() =>
											onEditSpec((draft) => {
												draft.seed.accentHex = hex;
											})
										}
										className={`w-6 h-[22px] rounded-md border border-[var(--mz-line,var(--border-primary))] cursor-pointer ${
											isSelected
												? 'ring-2 ring-offset-1 ring-[var(--mz-t1,var(--text-theme-message))] ring-offset-[var(--mz-raised,var(--bg-modal-theme))]'
												: ''
										}`}
										style={{ background: hex }}
									/>
								);
							})}
						</div>
					</div>

					<div className="flex flex-col gap-1.5">
						<div className="flex items-center justify-between">
							<label htmlFor="mz-orbit-hex-input" className="text-xs font-bold text-[var(--mz-t2,var(--text-theme-primary))]">
								{t('themeStudio.orbitColor')}
							</label>
							<button
								type="button"
								onClick={() => {
									if (!editingSpec.seed.orbitHex) return;
									onEditSpec((draft) => {
										draft.seed.orbitHex = '';
									});
								}}
								className="text-[11px] font-bold cursor-pointer"
								style={{ color: 'var(--mz-link, var(--mention-color))' }}
							>
								{t('themeStudio.auto')}
							</button>
						</div>
						<div className="flex items-center gap-2 min-w-0">
							<input
								type="color"
								aria-label={t('themeStudio.orbitColor')}
								value={editingSpec.seed.orbitHex || derived.tokens.orbit}
								onChange={(e) =>
									onEditSpec((draft) => {
										draft.seed.orbitHex = e.target.value.toLowerCase();
									})
								}
								className="w-8 h-[30px] shrink-0 rounded-md border cursor-pointer bg-transparent p-0"
								style={{ borderColor: 'var(--mz-line, var(--border-primary))' }}
							/>
							<HexInput
								id="mz-orbit-hex-input"
								value={editingSpec.seed.orbitHex || ''}
								allowEmpty
								placeholder={t('themeStudio.orbitPlaceholder')}
								onCommit={(v) => {
									onEditSpec((draft) => {
										draft.seed.orbitHex = v;
									});
								}}
								className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border font-mono text-xs"
								style={inputStyle}
							/>
						</div>
					</div>

					<div className="flex flex-col gap-1">
						<label
							htmlFor="mz-hue-slider"
							className="text-xs font-bold text-[var(--mz-t2,var(--text-theme-primary))] flex justify-between"
						>
							<span>{t('themeStudio.surfaceHue')}</span>
							<span className="font-mono">{editingSpec.seed.surfaceHue}°</span>
						</label>
						<input
							id="mz-hue-slider"
							type="range"
							min={0}
							max={360}
							step={1}
							value={editingSpec.seed.surfaceHue}
							onChange={(e) =>
								onEditSpec((draft) => {
									draft.seed.surfaceHue = Number(e.target.value);
									if (draft.surfaceOverrides) {
										delete draft.surfaceOverrides.rail;
										delete draft.surfaceOverrides.side;
										delete draft.surfaceOverrides.chat;
										delete draft.surfaceOverrides.raised;
									}
								})
							}
							className="w-full"
							style={{ accentColor: 'var(--mz-accent-ink, var(--mz-accent))' }}
						/>
					</div>

					<div className="flex flex-col gap-1">
						<label
							htmlFor="mz-chroma-slider"
							className="text-xs font-bold text-[var(--mz-t2,var(--text-theme-primary))] flex justify-between"
						>
							<span>{t('themeStudio.surfaceChroma')}</span>
							<span className="font-mono">{Number(editingSpec.seed.surfaceChroma).toFixed(3)}</span>
						</label>
						<input
							id="mz-chroma-slider"
							type="range"
							min={0}
							max={0.08}
							step={0.002}
							value={editingSpec.seed.surfaceChroma}
							onChange={(e) =>
								onEditSpec((draft) => {
									draft.seed.surfaceChroma = Number(e.target.value);
									if (draft.surfaceOverrides) {
										delete draft.surfaceOverrides.rail;
										delete draft.surfaceOverrides.side;
										delete draft.surfaceOverrides.chat;
										delete draft.surfaceOverrides.raised;
									}
								})
							}
							className="w-full"
							style={{ accentColor: 'var(--mz-accent-ink, var(--mz-accent))' }}
						/>
					</div>

					<div className="flex flex-col gap-1">
						<label htmlFor="mz-rail-tone-select" className="text-xs font-bold text-[var(--mz-t2,var(--text-theme-primary))]">
							{t('themeStudio.railStyle')}
						</label>
						<select
							id="mz-rail-tone-select"
							value={editingSpec.seed.railTone || 'match'}
							onChange={(e) =>
								onEditSpec((draft) => {
									draft.seed.railTone = e.target.value as ThemeRailTone;
									if (draft.surfaceOverrides) delete draft.surfaceOverrides.rail;
								})
							}
							className="px-2.5 py-1.5 rounded-lg border text-xs"
							style={inputStyle}
						>
							<option value="match">{t('themeStudio.railMatch')}</option>
							<option value="dark">{t('themeStudio.railDark')}</option>
							<option value="accent">{t('themeStudio.railAccent')}</option>
						</select>
					</div>

					<div className="flex flex-col gap-1">
						<span className="text-xs font-bold text-[var(--mz-t2,var(--text-theme-primary))]">{t('themeStudio.radiusAndDensity')}</span>
						<div className="flex gap-1.5">
							<select
								aria-label={t('themeStudio.radiusLabel', { defaultValue: 'Corner radius' })}
								value={editingSpec.chrome?.radius ?? 'default'}
								onChange={(e) =>
									onEditSpec((draft) => {
										draft.chrome = {
											radius: e.target.value as ThemeRadiusPreset,
											density: draft.chrome?.density ?? 'comfortable',
											contrastPolicy: draft.chrome?.contrastPolicy ?? 'aa',
											autoFixContrast: draft.chrome?.autoFixContrast !== false
										};
									})
								}
								className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border text-xs"
								style={inputStyle}
							>
								<option value="sharp">{t('themeStudio.radiusSharp')}</option>
								<option value="default">{t('themeStudio.radiusDefault')}</option>
								<option value="soft">{t('themeStudio.radiusSoft')}</option>
							</select>
							<select
								aria-label={t('themeStudio.densityLabel', { defaultValue: 'UI density' })}
								value={editingSpec.chrome?.density ?? 'comfortable'}
								onChange={(e) =>
									onEditSpec((draft) => {
										draft.chrome = {
											radius: draft.chrome?.radius ?? 'default',
											density: e.target.value as ThemeDensityPreset,
											contrastPolicy: draft.chrome?.contrastPolicy ?? 'aa',
											autoFixContrast: draft.chrome?.autoFixContrast !== false
										};
									})
								}
								className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border text-xs"
								style={inputStyle}
							>
								<option value="compact">{t('themeStudio.densityCompact')}</option>
								<option value="comfortable">{t('themeStudio.densityComfortable')}</option>
								<option value="airy">{t('themeStudio.densityAiry')}</option>
							</select>
						</div>
					</div>

					<div className="sm:col-span-2">
						<div
							className={`flex items-center justify-between gap-3 px-3 py-2 rounded-lg ${editingSpec.baseMode === 'hc' ? 'opacity-60' : ''}`}
							style={{ background: 'var(--mz-hover, var(--bg-hover))' }}
						>
							<div>
								<div className="text-xs font-bold text-[var(--mz-t1,var(--text-theme-message))]">
									{t('themeStudio.ambientGradient')}
								</div>
								<div className="text-[11px] text-[var(--mz-muted,var(--text-muted))]">
									{editingSpec.baseMode === 'hc'
										? t('themeStudio.ambientGradientDisabledHc', {
												defaultValue: 'Disabled in High Contrast (AAA 7:1) mode'
											})
										: t('themeStudio.ambientGradientDesc')}
								</div>
							</div>
							<input
								type="checkbox"
								aria-label={t('themeStudio.ambientGradient')}
								disabled={editingSpec.baseMode === 'hc'}
								checked={editingSpec.baseMode !== 'hc' && Boolean(editingSpec.backdrop?.enabled)}
								onChange={(e) =>
									onEditSpec((draft) => {
										draft.backdrop = draft.backdrop ?? {
											enabled: false,
											angle: 154,
											stops: ['#0eb4be', '#4b0cdf', '#a208a6'],
											intensity: 35
										};
										draft.backdrop.enabled = e.target.checked;
									})
								}
								className="w-4 h-4 cursor-pointer disabled:cursor-not-allowed"
								style={{ accentColor: 'var(--mz-accent, var(--button-theme-primary))' }}
							/>
						</div>
					</div>

					{editingSpec.baseMode !== 'hc' && editingSpec.backdrop?.enabled && (
						<div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
							<div className="flex flex-col gap-1">
								<span className="text-xs font-bold text-[var(--mz-t2,var(--text-theme-primary))]">
									{t('themeStudio.gradientStops')}
								</span>
								<div className="flex items-center gap-2">
									{[0, 1, 2].map((idx) => (
										<input
											key={idx}
											type="color"
											aria-label={`${t('themeStudio.gradientStops')} ${idx + 1}`}
											value={editingSpec.backdrop?.stops?.[idx] || editingSpec.backdrop?.stops?.[1] || '#4b0cdf'}
											onChange={(e) =>
												onEditSpec((draft) => {
													const prev = draft.backdrop?.stops ?? ['#0eb4be', '#4b0cdf', '#a208a6'];
													const nextStops = [prev[0] || '#0eb4be', prev[1] || '#4b0cdf', prev[2] || prev[1] || '#a208a6'];
													nextStops[idx] = e.target.value.toLowerCase();
													draft.backdrop = {
														enabled: true,
														angle: draft.backdrop?.angle ?? 154,
														intensity: draft.backdrop?.intensity ?? 35,
														stops: nextStops
													};
												})
											}
											className="w-8 h-[30px] shrink-0 rounded-md border cursor-pointer bg-transparent p-0"
											style={{ borderColor: 'var(--mz-line, var(--border-primary))' }}
										/>
									))}
								</div>
							</div>
							<div className="flex flex-col gap-1">
								<label
									htmlFor="mz-gradient-angle-slider"
									className="text-xs font-bold text-[var(--mz-t2,var(--text-theme-primary))] flex justify-between"
								>
									<span>{t('themeStudio.gradientAngle')}</span>
									<span className="font-mono">{editingSpec.backdrop.angle}°</span>
								</label>
								<input
									id="mz-gradient-angle-slider"
									type="range"
									min={0}
									max={360}
									value={editingSpec.backdrop.angle}
									onChange={(e) =>
										onEditSpec((draft) => {
											if (draft.backdrop) draft.backdrop.angle = Number(e.target.value);
										})
									}
									className="w-full"
									style={{ accentColor: 'var(--mz-accent-ink, var(--mz-accent))' }}
								/>
							</div>
							<div className="sm:col-span-2 flex flex-col gap-1">
								<label
									htmlFor="mz-gradient-intensity-slider"
									className="text-xs font-bold text-[var(--mz-t2,var(--text-theme-primary))] flex justify-between"
								>
									<span>{t('themeStudio.gradientIntensity')}</span>
									<span className="font-mono">{editingSpec.backdrop.intensity}%</span>
								</label>
								<input
									id="mz-gradient-intensity-slider"
									type="range"
									min={0}
									max={100}
									value={editingSpec.backdrop.intensity}
									onChange={(e) =>
										onEditSpec((draft) => {
											if (draft.backdrop) draft.backdrop.intensity = Number(e.target.value);
										})
									}
									className="w-full"
									style={{ accentColor: 'var(--mz-accent-ink, var(--mz-accent))' }}
								/>
							</div>
						</div>
					)}
				</div>
			)}

			{subTab === 'advanced' && (
				<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
					<div className="sm:col-span-2">
						<div
							className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg"
							style={{ background: 'var(--mz-hover, var(--bg-hover))' }}
						>
							<div>
								<div className="text-xs font-bold text-[var(--mz-t1,var(--text-theme-message))]">{t('themeStudio.autoFixTitle')}</div>
								<div className="text-[11px] text-[var(--mz-muted,var(--text-muted))]">{t('themeStudio.autoFixDesc')}</div>
							</div>
							<input
								type="checkbox"
								aria-label={t('themeStudio.autoFixTitle')}
								checked={editingSpec.chrome?.autoFixContrast !== false}
								onChange={(e) =>
									onEditSpec((draft) => {
										draft.chrome = {
											radius: draft.chrome?.radius ?? 'default',
											density: draft.chrome?.density ?? 'comfortable',
											contrastPolicy: draft.chrome?.contrastPolicy ?? 'aa',
											autoFixContrast: e.target.checked
										};
									})
								}
								className="w-4 h-4 cursor-pointer"
								style={{ accentColor: 'var(--mz-accent, var(--button-theme-primary))' }}
							/>
						</div>
					</div>

					<div className="sm:col-span-2 flex flex-col gap-1">
						<label htmlFor="mz-policy-select" className="text-xs font-bold text-[var(--mz-t2,var(--text-theme-primary))]">
							{t('themeStudio.wcagPolicy')}
						</label>
						<select
							id="mz-policy-select"
							value={editingSpec.chrome?.contrastPolicy ?? 'aa'}
							onChange={(e) =>
								onEditSpec((draft) => {
									draft.chrome = {
										radius: draft.chrome?.radius ?? 'default',
										density: draft.chrome?.density ?? 'comfortable',
										contrastPolicy: e.target.value as ThemeContrastPolicy,
										autoFixContrast: draft.chrome?.autoFixContrast !== false
									};
								})
							}
							className="px-2.5 py-1.5 rounded-lg border text-xs"
							style={inputStyle}
						>
							<option value="aa">{t('themeStudio.policyAa')}</option>
							<option value="aaa">{t('themeStudio.policyAaa')}</option>
						</select>
					</div>

					{OVERRIDE_FIELDS.map(({ key, i18nKey }) => {
						const ovHex = editingSpec.surfaceOverrides?.[key] ?? '';
						const derivedHex = derived.tokens[key];
						return (
							<div key={key} className="flex flex-col gap-1">
								<div className="flex items-center justify-between">
									<label
										htmlFor={`mz-override-${key}-input`}
										className="text-xs font-bold text-[var(--mz-t2,var(--text-theme-primary))]"
									>
										{t(`themeStudio.${i18nKey}`)}
									</label>
									<button
										type="button"
										onClick={() => {
											if (!ovHex) return;
											onEditSpec((draft) => {
												if (draft.surfaceOverrides) delete draft.surfaceOverrides[key];
											});
										}}
										className="text-[11px] font-bold cursor-pointer"
										style={{ color: 'var(--mz-link, var(--mention-color))' }}
									>
										{t('themeStudio.auto')}
									</button>
								</div>
								<div className="flex items-center gap-2 min-w-0">
									<input
										type="color"
										aria-label={t(`themeStudio.${i18nKey}`)}
										value={ovHex || derivedHex}
										onChange={(e) =>
											onEditSpec((draft) => {
												draft.surfaceOverrides = { ...(draft.surfaceOverrides ?? {}), [key]: e.target.value.toLowerCase() };
											})
										}
										className="w-8 h-[30px] shrink-0 rounded-md border cursor-pointer bg-transparent p-0"
										style={{ borderColor: 'var(--mz-line, var(--border-primary))' }}
									/>
									<HexInput
										id={`mz-override-${key}-input`}
										value={ovHex}
										allowEmpty
										placeholder={t('themeStudio.autoOklchPlaceholder')}
										onCommit={(v) => {
											if (!v) {
												onEditSpec((draft) => {
													if (draft.surfaceOverrides) delete draft.surfaceOverrides[key];
												});
											} else {
												onEditSpec((draft) => {
													draft.surfaceOverrides = { ...(draft.surfaceOverrides ?? {}), [key]: v };
												});
											}
										}}
										className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border font-mono text-xs"
										style={inputStyle}
									/>
								</div>
							</div>
						);
					})}
				</div>
			)}

			{subTab === 'contrast' && (
				<ContrastAuditPanel
					derived={derived}
					onAutoFix={() =>
						onEditSpec((draft) => {
							draft.chrome = {
								radius: draft.chrome?.radius ?? 'default',
								density: draft.chrome?.density ?? 'comfortable',
								contrastPolicy: draft.chrome?.contrastPolicy ?? 'aa',
								autoFixContrast: true
							};
						})
					}
				/>
			)}

			<div
				className="flex items-center justify-between gap-2 pt-3 border-t flex-wrap"
				style={{ borderColor: 'var(--mz-line, var(--border-primary))' }}
			>
				<div className="flex items-center gap-2 flex-wrap">
					<button
						type="button"
						onClick={onDuplicateDraft}
						className="px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
						style={{
							background: 'var(--mz-hover, var(--bg-hover))',
							borderColor: 'var(--mz-line, var(--border-primary))',
							color: 'var(--mz-t1, var(--text-theme-message))'
						}}
					>
						<MezonIcon icon={MzIcons16.mzCopy} />
						<span>{t('themeStudio.duplicate')}</span>
					</button>
					<button
						type="button"
						data-testid="mz-delete-mod-btn"
						disabled={!isPro || !isSavedCustom}
						onClick={() => onDeleteSaved(editingSpec.id)}
						className="px-3 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
						style={{
							background: 'color-mix(in srgb, var(--mz-danger, #fa6863) 14%, transparent)',
							borderColor: 'color-mix(in srgb, var(--mz-danger, #fa6863) 55%, transparent)',
							color: 'var(--mz-t1, var(--text-theme-message))'
						}}
					>
						<MezonIcon icon={MzIcons16.mzTrash} className="text-[var(--mz-danger,#fa6863)]" />
						<span>{t('themeStudio.delete')}</span>
					</button>
				</div>

				<button
					type="button"
					data-testid="mz-save-apply-btn"
					onClick={handleSaveClick}
					className="px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
					style={{
						background: 'var(--mz-accent, var(--button-theme-primary))',
						color: 'var(--mz-on-accent, #ffffff)'
					}}
				>
					<MezonIcon icon={isPro ? MzIcons16.mzCheck : MzIcons16.mzSparkles} />
					<span>{isPro ? t('themeStudio.saveApply') : t('themeStudio.unlockProToSave')}</span>
				</button>
			</div>

			{showUnsavedBar && isDirtyDraft && (
				<UnsavedChangesBar
					isPro={isPro}
					alertTick={unsavedAlertTick}
					isAlerting={isUnsavedAlerting}
					onDiscard={onDiscardDraft}
					onSave={handleSaveClick}
				/>
			)}

			<ImportExportModal
				open={ioModalOpen}
				spec={editingSpec}
				onClose={() => setIoModalOpen(false)}
				onImport={onImportSpec}
				onNotify={onNotify}
			/>
		</div>
	);
};

export default ProModStudio;
