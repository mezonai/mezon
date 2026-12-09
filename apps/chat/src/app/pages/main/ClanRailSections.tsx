import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import './ClanRailSections.css';

export function ClanRailSections({ items, pinnedCount }: { items: ReactNode[]; pinnedCount: number }) {
	const { t } = useTranslation('clan');
	const pinnedLabel = t('sidebar.pinned', 'Pinned');
	return (
		<>
			{pinnedCount > 0 && (
				<section className="clan-rail-pins" aria-label={pinnedLabel}>
					<h2
						className="clan-rail-pins-label"
						title={`${pinnedLabel}: ${t('sidebar.pinnedHint', 'Drag to reorder. Right-click to unpin.')}`}
					>
						{pinnedLabel}
					</h2>
					<div className="flex flex-col">{items.slice(0, pinnedCount)}</div>
				</section>
			)}
			{pinnedCount < items.length && <div className={`flex flex-col gap-1 ${pinnedCount > 0 ? 'mt-4' : ''}`}>{items.slice(pinnedCount)}</div>}
		</>
	);
}
