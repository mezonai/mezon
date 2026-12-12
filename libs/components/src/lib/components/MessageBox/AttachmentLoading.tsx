import { MzIcons20, SpinningIcon } from '@mezon/ui';

const ThumbnailLoading = () => {
	return (
		<div className="flex justify-center items-center p-2 mb-3 rounded bg-theme-surface border-theme-primary text-theme-primary w-[216px] h-[216px] flex-shrink-0 relative cursor-not-allowed">
			<div className="rounded-md flex flex-col justify-center items-center">
				<SpinningIcon icon={MzIcons20.mzSpinner} />
				loading file...
			</div>
		</div>
	);
};

export default ThumbnailLoading;
