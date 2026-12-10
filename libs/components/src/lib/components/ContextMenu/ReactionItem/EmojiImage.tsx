import { getCdnFallbackUrl } from '@mezon/utils';
import type { ComponentProps } from 'react';
import { useState } from 'react';

type EmojiImageProps = Pick<ComponentProps<'img'>, 'src' | 'alt' | 'className' | 'style' | 'onAnimationEnd' | 'draggable'> & {
	emojiShortCode: string;
};

export const EmojiImage = ({ src, emojiShortCode, alt = emojiShortCode || 'emoji', className, ...props }: EmojiImageProps) => {
	const [failedUrls, setFailedUrls] = useState<string[]>([]);
	const imageUrl = src && failedUrls.includes(src) ? getCdnFallbackUrl(src) : src;
	if (imageUrl && !failedUrls.includes(imageUrl)) {
		return <img {...props} className={className} src={imageUrl} alt={alt} onError={() => setFailedUrls((urls) => [...urls, imageUrl])} />;
	}
	return (
		<span
			{...props}
			role={alt ? 'img' : undefined}
			aria-label={alt || undefined}
			aria-hidden={!alt || undefined}
			className={`inline-flex items-center justify-center leading-none ${className || ''}`}
		>
			{emojiShortCode === ':heart:' ? '❤️' : '🙂'}
		</span>
	);
};
