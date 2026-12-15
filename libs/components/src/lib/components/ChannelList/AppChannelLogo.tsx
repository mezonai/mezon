import { MezonIcon, MzIcons24, MzIcons40 } from '@mezon/ui';
import { createImgproxyUrl } from '@mezon/utils';
import { useState } from 'react';

type AppChannelLogoProps = {
	src?: string | null;
	name?: string;
	size: 24 | 40;
};

export const AppChannelLogo = ({ src, name, size }: AppChannelLogoProps) => {
	const [imageFailed, setImageFailed] = useState(false);

	if (!src || imageFailed) {
		return (
			<MezonIcon
				icon={size === 24 ? MzIcons24.mzChannelApp : MzIcons40.mzChannelApp}
				className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
			/>
		);
	}

	return (
		<img
			src={createImgproxyUrl(src, { width: 100, height: 100, resizeType: 'fill-down' })}
			className="w-full h-full"
			alt={name || ''}
			onError={() => setImageFailed(true)}
		/>
	);
};
