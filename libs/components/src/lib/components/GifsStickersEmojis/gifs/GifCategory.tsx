import { useGifs, useGifsStickersEmoji } from '@mezon/core';
import type { IGifCategory } from '@mezon/utils';
import { createImgproxyUrl, generateE2eId } from '@mezon/utils';

type GifCategoryProps = {
	gifCategory: IGifCategory;
};

function GifCategory({ gifCategory }: GifCategoryProps) {
	const { setButtonArrowBack, setShowCategories, setClickedTrendingGif, fetchGifsDataSearch } = useGifs();
	const { setValueInputSearch } = useGifsStickersEmoji();
	const clickedCategory = () => {
		fetchGifsDataSearch(gifCategory.category);
		setValueInputSearch(gifCategory.category);
		setShowCategories(false);
		setClickedTrendingGif(false);
		setButtonArrowBack(true);
	};

	return (
		<div
			className="relative h-28 rounded-xl border border-theme-primary cursor-pointer overflow-hidden group"
			onClick={clickedCategory}
			role="button"
			data-e2e={generateE2eId('mention.popover.gifs.category')}
		>
			<div className="absolute inset-0 bg-black/60 z-20 transition-opacity group-hover:bg-black/45"></div>
			<div className="absolute inset-0 flex items-center justify-center z-30 pointer-events-none px-2">
				<span className="text-white text-sm font-semibold tracking-wide truncate">{gifCategory.category}</span>
			</div>
			<img
				className="w-full h-full object-cover brightness-100"
				src={createImgproxyUrl(gifCategory.preview_url || '')}
				alt={gifCategory.preview_url}
			/>
			<div className="absolute inset-0 border-2 border-[var(--mz-accent,var(--button-theme-primary))] opacity-0 group-hover:opacity-100 transition-opacity rounded-xl z-30 pointer-events-none"></div>
		</div>
	);
}

export default GifCategory;
