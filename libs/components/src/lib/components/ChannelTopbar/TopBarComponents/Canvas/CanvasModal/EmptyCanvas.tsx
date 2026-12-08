import { usePermissionChecker } from '@mezon/core';
import { selectCurrentChannelId } from '@mezon/store';
import { MezonIcon, MzIcons24 } from '@mezon/ui';
import { EOverriddenPermission, EPermission } from '@mezon/utils';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

type EmptyCanvasProps = {
	onClick: () => void;
};

const EmptyCanvas = ({ onClick }: EmptyCanvasProps) => {
	const { t } = useTranslation('channelTopbar');
	const currentChannelId = useSelector(selectCurrentChannelId);
	const [canManageThread] = usePermissionChecker([EOverriddenPermission.manageThread, EPermission.viewChannel], currentChannelId ?? '');
	const handleCreateCanvas = () => {
		onClick();
	};

	return (
		<div className="flex flex-1 flex-col items-center justify-center min-h-[340px] px-8 py-10 text-center">
			<div
				className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-theme-primary bg-theme-setting-nav text-[var(--mz-accent-ink,var(--mz-accent))]"
				aria-hidden
			>
				<MezonIcon icon={MzIcons24.mzCanvas} />
			</div>
			<h2 className="text-lg font-semibold text-theme-primary-active mb-1.5">{t('canvas.emptyTitle')}</h2>
			<p className="text-sm leading-relaxed text-theme-muted max-w-[320px]">{t('canvas.emptyDescription')}</p>
			{canManageThread && (
				<button
					type="button"
					onClick={handleCreateCanvas}
					className="mt-5 h-9 px-4 inline-flex items-center justify-center font-semibold text-sm rounded-lg focus:ring-transparent btn-primary btn-primary-hover transition-colors cursor-pointer"
				>
					{t('canvas.createCanvas')}
				</button>
			)}
		</div>
	);
};

export default EmptyCanvas;
