import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { createImgproxyUrl } from '@mezon/utils';
import { memo } from 'react';
import { VIRTUAL_BACKGROUNDS, type BackgroundMode } from './mediaPipeBackground';

interface BackgroundSelectorProps {
	selectedMode: BackgroundMode | null;
	onSelectMode: (mode: BackgroundMode | null) => void;
	disabled?: boolean;
}

export const BackgroundSelector = memo(({ selectedMode, onSelectMode, disabled = false }: BackgroundSelectorProps) => {
	return (
		<div className="w-full flex flex-col gap-2 my-2">
			<div className="grid grid-cols-5 gap-1.5 sm:gap-2.5">
				{VIRTUAL_BACKGROUNDS.map((bg) => {
					const isSelected = selectedMode === bg.id;

					return (
						<button
							key={bg.id}
							type="button"
							onClick={() => onSelectMode(isSelected ? null : bg.id)}
							disabled={disabled}
							className={`group relative flex flex-col items-center justify-center rounded-lg overflow-hidden border transition-all aspect-video ${
								isSelected
									? 'border-[var(--mz-accent,var(--button-theme-primary))] ring-2 ring-[var(--mz-accent,var(--button-theme-primary))]/50 shadow-lg scale-[1.02]'
									: 'border-color-primary bg-theme-setting-nav hover:brightness-105'
							} ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
						>
							<img
								src={createImgproxyUrl(bg.url, { width: 300, height: 300, resizeType: 'fit' })}
								alt=""
								className="w-full h-full object-cover pointer-events-none"
								loading="lazy"
							/>
							<div className="absolute inset-0 bg-black/15 group-hover:bg-black/0 transition-colors" />

							{/* Active badge */}
							{isSelected && (
								<div className="absolute top-1 right-1 w-4 h-4 btn-primary rounded-full flex items-center justify-center shadow">
									<MezonIcon icon={MzIcons16.mzCheck} />
								</div>
							)}
						</button>
					);
				})}
			</div>
		</div>
	);
});

export default BackgroundSelector;
