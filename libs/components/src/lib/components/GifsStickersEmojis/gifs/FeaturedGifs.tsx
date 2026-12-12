import { useGifs } from '@mezon/core';
import { MezonIcon, MzIcons24 } from '@mezon/ui';
import { createImgproxyUrl, generateE2eId } from '@mezon/utils';

type FeaturedGifsProps = {
	channelId: string;
	channelLabel: string;
	controlEmoji?: boolean;
	clanId?: string;
	mode: number;
	onClickToTrending: () => void;
};

function FeaturedGifs({ onClickToTrending }: FeaturedGifsProps) {
	const { dataGifsFeartured } = useGifs();
	return (
		<div
			className="mz-hover relative h-28 rounded-xl border border-theme-primary cursor-pointer overflow-hidden group"
			onClick={onClickToTrending}
			role="button"
			data-e2e={generateE2eId('mention.popover.gifs.trending')}
		>
			<div className="absolute inset-0 flex items-center justify-center z-30 pointer-events-none gap-2 text-white">
				<img
					className="absolute inset-0 w-full h-full object-cover brightness-100 -z-10"
					src={createImgproxyUrl(
						'https://media3.giphy.com/media/v1.Y2lkPTc5MGI3NjExcmpwYWRtdDkzZjBuMXpnZjFwMDJmYzhuaHd6NWVoMzN4Z3p4YnpsMSZlcD12MV9pbnRlcm5hbF9naWZfYnlfaWQmY3Q9Zw/PmUWM1rLqrThe7iBMd/giphy.gif'
					)}
					alt={'Trending gifs alt'}
				/>
				<div className="absolute inset-0 bg-black/65 transition-opacity group-hover:bg-black/50 -z-10"></div>
				<MezonIcon icon={MzIcons24.mzTrending} />
				<span className="text-white text-sm font-semibold tracking-wide">Trending GIFs</span>
			</div>
			{dataGifsFeartured[0]?.url && (
				<img
					className="w-full h-full object-cover brightness-100"
					src={createImgproxyUrl(dataGifsFeartured[0].url)}
					alt={dataGifsFeartured[0].url}
				/>
			)}
			<div className="absolute inset-0 border-2 border-[var(--mz-accent,var(--button-theme-primary))] opacity-0 group-hover:opacity-100 transition-opacity rounded-xl z-30 pointer-events-none"></div>
		</div>
	);
}

export default FeaturedGifs;
