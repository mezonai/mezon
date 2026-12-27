import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

const ScrollToTop = () => {
	const { pathname, hash } = useLocation();

	useEffect(() => {
		const target = hash ? document.getElementById(hash.slice(1)) : null;
		if (target) {
			target.scrollIntoView();
			return;
		}

		window.scrollTo(0, 0);
	}, [pathname, hash]);

	return null;
};

export default ScrollToTop;
