import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const ScrollToTop = () => {
	const { pathname, hash } = useLocation();

	useEffect(() => {
		const target = hash ? document.getElementById(hash.slice(1)) : null;
		if (target) {
			let active = true;
			target.scrollIntoView();
			const arrivedAt = window.scrollY;
			document.fonts?.ready.then(() => {
				if (active && window.scrollY === arrivedAt) target.scrollIntoView();
			});
			return () => {
				active = false;
			};
		}

		window.scrollTo(0, 0);
		return undefined;
	}, [pathname, hash]);

	return null;
};

export default ScrollToTop;
