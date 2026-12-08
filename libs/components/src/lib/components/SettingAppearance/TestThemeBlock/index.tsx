import { useAuth } from '@mezon/core';
import { ThemeManager, adaptRoleColor } from '@mezon/themes';
import { createImgproxyUrl } from '@mezon/utils';
import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { AvatarImage } from '../../AvatarImage/AvatarImage';

const TestThemeBlock = () => {
	const { t } = useTranslation('common');
	const { userProfile } = useAuth();
	const surface = useSyncExternalStore(ThemeManager.subscribe, ThemeManager.getActiveSurfaceContext, ThemeManager.getActiveSurfaceContext);

	const avatarUrl = userProfile?.user?.avatar_url;
	const imgproxyUrl = createImgproxyUrl(userProfile?.user?.avatar_url || '', { width: 100, height: 100, resizeType: 'fill-down' });
	const displayName = userProfile?.user?.display_name || userProfile?.user?.username || 'Mezon User';
	const targetContrast = Math.max(surface.targetContrast, 4.7);
	const adaptPreviewColor = (rawHex: string): string => {
		let color = rawHex;
		for (let i = 0; i < 2; i++) {
			color = adaptRoleColor(color, surface.chatHex, targetContrast);
			color = adaptRoleColor(color, surface.mentionBgHex, targetContrast);
		}
		return color;
	};
	const adaptedAuthorColor = adaptPreviewColor('#a855f7');
	const adaptedMentionAuthor = adaptPreviewColor('#f59e0b');

	const realTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

	return (
		<div
			className="rounded-xl border p-3.5 flex flex-col gap-2.5 overflow-hidden shrink-0"
			style={{
				background: 'var(--mz-chat-bg, var(--bg-secondary))',
				borderColor: 'var(--mz-line, var(--border-primary))'
			}}
		>
			<div className="flex items-start gap-3">
				<AvatarImage
					className="aspect-square w-9 h-9 rounded-full object-cover shrink-0"
					src={avatarUrl}
					srcImgProxy={imgproxyUrl}
					alt=""
					username={userProfile?.user?.username}
				/>
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-2 flex-wrap">
						<span className="font-bold text-sm" style={{ color: adaptedAuthorColor }}>
							{displayName}
						</span>
						<span className="text-[11.5px] text-[var(--mz-muted,var(--text-muted))]">
							{t('todayAt')} {realTime}
						</span>
					</div>
					<p className="text-sm text-[var(--mz-t1,var(--text-theme-message))] leading-snug mt-0.5">{t('sampleMessage')}</p>
				</div>
			</div>

			<div className="flex items-center gap-2.5">
				<div className="flex-1 h-[1.5px]" style={{ background: 'var(--mz-orbit, #f355ff)', opacity: 0.85 }} />
				<span
					className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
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
				className="flex items-start gap-3 rounded-lg px-2.5 py-2"
				style={{
					background: 'var(--mz-mention-bg, var(--mention-primary))',
					borderLeft: '3px solid var(--mz-orbit, var(--border-left-highlight))'
				}}
			>
				<div
					className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs text-white shrink-0"
					style={{ background: '#7c2d12' }}
				>
					MZ
				</div>
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-2 flex-wrap">
						<span className="font-bold text-sm" style={{ color: adaptedMentionAuthor }}>
							Mezon Studio
						</span>
						<span className="text-[11.5px] text-[var(--mz-muted,var(--text-muted))]">
							{t('todayAt')} {realTime}
						</span>
					</div>
					<p className="text-sm text-[var(--mz-t1,var(--text-theme-message))] leading-snug mt-0.5">{t('themeStudio.previewMentionText')}</p>
				</div>
			</div>
		</div>
	);
};

export default TestThemeBlock;
